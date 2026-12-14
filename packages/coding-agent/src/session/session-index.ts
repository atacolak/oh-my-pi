/**
 * Per-session index tables in history.db, keyed by session id:
 *
 * - `session_titles`: session id → display title, written whenever a title is
 *   created or renamed ({@link SessionManager.setSessionName}) and backfilled by
 *   the recent-session fallback scan and the resume picker's full scan. Lets the
 *   welcome "Recent sessions" list resolve names from a stat + lookup, and the
 *   resume picker show its rows before reading any session file, instead of
 *   content-scanning every session file in the project directory (seconds on
 *   dirs with thousands of sessions). A title has no life beyond its session;
 *   `omp gc` drops rows of archived sessions.
 * - `session_recaps`: append-only journal of idle recaps
 *   ({@link SessionManager.recordRecap}). Recaps are side-channel output that
 *   never enters the session JSONL or LLM context; this table is their only
 *   durable record. `omp gc` drops rows of archived sessions.
 *
 * - `composer_prediction_offers` and `composer_prediction_accepts`: the
 *   alternatives offered after a session turn and the ones the user inserted.
 *
 * Holds its own lazily-opened connection instead of {@link HistoryStorage}'s
 * path-pinned singleton: the db path is re-resolved on every call so
 * `setAgentDir`/profile switches (and test isolation) transparently reopen
 * against the right file. A recap writer or reader that names a db path (the
 * journal of a session rooted in an agent dir of its own) gets that file
 * instead. Never versions the db — `PRAGMA user_version` is
 * owned by HistoryStorage's rebuild pass, which drops only its own tables.
 */
import { Database, type SQLQueryBindings, type Statement } from "bun:sqlite";
import * as fs from "node:fs";
import * as path from "node:path";
import {
	isSqliteBusyError,
	readSalvageableRows,
	sqliteFileIdentity,
	type SqliteFileIdentity,
} from "@oh-my-pi/pi-utils";
import { getHistoryDbPath, isTestOnRealAgentDir } from "@oh-my-pi/pi-utils/dirs";
import { getDbBusyTimeoutMs } from "@oh-my-pi/pi-utils/env";
import { nativeLifecycleChanged } from "./native-lifecycle-notify";
import { NATIVE_LIFECYCLE_EPOCH_KEY } from "./native-lifecycle-projection";
import * as logger from "@oh-my-pi/pi-utils/logger";
import { deriveEpisodeFacts, type EpisodeFacts } from "./episode-facts";
import type { SessionEntry } from "./session-entries";
import type { TimeWindow } from "./time-window";

/** Bumped when a change requires re-deriving and re-indexing every episode row once. */
const EPISODE_FTS_VERSION = "1";
const EPISODE_FTS_META_KEY = "session_episodes_fts_version";

const SESSION_INDEX_DDL = `
CREATE TABLE IF NOT EXISTS session_titles (
	session_id TEXT PRIMARY KEY,
	title TEXT NOT NULL,
	updated_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s','now') AS INTEGER))
);
CREATE TABLE IF NOT EXISTS session_recaps (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	session_id TEXT NOT NULL,
	cwd TEXT NOT NULL,
	recap TEXT NOT NULL,
	created_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s','now') AS INTEGER))
);
CREATE INDEX IF NOT EXISTS idx_session_recaps_session ON session_recaps(session_id, created_at);
CREATE TABLE IF NOT EXISTS session_index_meta (
	key TEXT PRIMARY KEY,
	value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS session_identities (
	session_id TEXT NOT NULL,
	sessions_root TEXT NOT NULL,
	session_file TEXT NOT NULL,
	cwd TEXT NOT NULL,
	root_agent TEXT,
	generation TEXT,
	idle_sleep_seconds INTEGER,
	actor_handle TEXT,
	assignments TEXT NOT NULL,
	entry_id TEXT NOT NULL,
	file_fingerprint TEXT,
	updated_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s','now') AS INTEGER)),
	PRIMARY KEY (sessions_root, session_id),
	UNIQUE (sessions_root, actor_handle)
);
CREATE INDEX IF NOT EXISTS idx_session_identities_root ON session_identities(sessions_root);
CREATE TABLE IF NOT EXISTS native_lifecycle_boots (
	boot_id TEXT PRIMARY KEY,
	ord INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS native_session_lifecycle (
	session_id TEXT PRIMARY KEY,
	session_file TEXT NOT NULL,
	boot_id TEXT NOT NULL,
	boot_ord INTEGER NOT NULL DEFAULT 0,
	state TEXT NOT NULL,
	state_since INTEGER,
	source TEXT NOT NULL,
	sequence INTEGER NOT NULL,
	previous_sequence INTEGER NOT NULL DEFAULT 0,
	updated_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s','now') AS INTEGER))
);
CREATE INDEX IF NOT EXISTS idx_native_lifecycle_sequence ON native_session_lifecycle(sequence);
CREATE TABLE IF NOT EXISTS composer_prediction_offers (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	session_path TEXT NOT NULL,
	session_id TEXT NOT NULL,
	turn_id TEXT NOT NULL,
	text TEXT NOT NULL,
	UNIQUE (session_id, turn_id, text)
);
CREATE INDEX IF NOT EXISTS idx_composer_prediction_offers_path ON composer_prediction_offers(session_path);
CREATE TABLE IF NOT EXISTS composer_prediction_accepts (
	offer_id INTEGER PRIMARY KEY REFERENCES composer_prediction_offers(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS session_episodes (
	episode_id TEXT PRIMARY KEY,
	session_id TEXT NOT NULL,
	cwd TEXT NOT NULL,
	started_at_ms INTEGER NOT NULL,
	ended_at_ms INTEGER,
	focus_title TEXT,
	trigger_kind TEXT,
	trigger_summary TEXT,
	step_count INTEGER NOT NULL DEFAULT 0,
	start_entry_id TEXT,
	end_entry_id TEXT,
	outcome TEXT NOT NULL DEFAULT 'running',
	recap TEXT,
	tool_targets TEXT
);
CREATE INDEX IF NOT EXISTS idx_session_episodes_session ON session_episodes(session_id, started_at_ms);
CREATE TABLE IF NOT EXISTS session_index_meta (
	key TEXT PRIMARY KEY,
	value TEXT NOT NULL
);
CREATE VIRTUAL TABLE IF NOT EXISTS session_episodes_fts USING fts5(
	episode_id UNINDEXED,
	focus_title,
	trigger_summary,
	recap,
	tool_targets,
	tokenize = 'porter unicode61'
);
`;

const UPSERT_PREDICTION_OFFER = `
ON CONFLICT(session_id, turn_id, text) DO UPDATE SET session_path = excluded.session_path
RETURNING id
`;
const ACCEPT_PREDICTION = `
INSERT INTO composer_prediction_accepts (offer_id) VALUES (?)
ON CONFLICT(offer_id) DO NOTHING
`;

interface SessionIndexHandle {
	dbPath: string;
	/** Identity of the file this handle is attached to; the path alone does not identify it after a quarantine. */
	identity: SqliteFileIdentity;
	db: Database;
	upsertTitle: Statement;
	selectTitle: Statement;
	insertRecap: Statement;
	insertEpisode: Statement;
	finishEpisode: Statement;
	attachEpisodeRecap: Statement;
	reapEpisodes: Statement;
	selectEpisode: Statement;
	updateEpisodeFacts: Statement;
	deleteEpisodeFts: Statement;
	insertEpisodeFts: Statement;
	getMeta: Statement;
	setMeta: Statement;
	upsertLifecycle: Statement;
	selectLifecycle: Statement;
	selectBoot: Statement;
	insertBoot: Statement;
}

let handle: SessionIndexHandle | undefined;
/** Db path whose open failed; skip retries (and log spam) until the path changes. */
let failedPath: string | undefined;

function closeHandle(): void {
	if (!handle) return;
	try {
		handle.upsertTitle.finalize();
		handle.selectTitle.finalize();
		handle.insertRecap.finalize();
		handle.insertEpisode.finalize();
		handle.finishEpisode.finalize();
		handle.attachEpisodeRecap.finalize();
		handle.reapEpisodes.finalize();
		handle.selectEpisode.finalize();
		handle.updateEpisodeFacts.finalize();
		handle.deleteEpisodeFts.finalize();
		handle.insertEpisodeFts.finalize();
		handle.getMeta.finalize();
		handle.setMeta.finalize();
		handle.upsertLifecycle.finalize();
		handle.selectLifecycle.finalize();
		handle.selectBoot.finalize();
		handle.insertBoot.finalize();
		handle.db.close();
	} catch {}
	handle = undefined;
}

/** `journalPath`: the history.db to open; omitted, the process agent dir's, resolved now. */
function openSessionIndex(journalPath?: string): SessionIndexHandle | undefined {
	// A test run never writes the user's history.db: under the test runner the
	// index opens only an agent dir the test chose or a db the caller names.
	// Otherwise every test naming a file-backed session leaves a title row
	// behind in the real index.
	if (journalPath === undefined && isTestOnRealAgentDir()) return undefined;
	const dbPath = journalPath ?? getHistoryDbPath();
	// A quarantined history.db is unlinked and recreated at the same path, so
	// the path alone still matches a handle pinned to the dead inode. Reopen
	// unless the file behind the path is still the one this handle was opened
	// on. An `undefined` identity means the stat itself failed: no conclusion
	// is safe there, so treat the handle as stale.
	if (handle?.dbPath === dbPath) {
		const identity = sqliteFileIdentity(dbPath);
		if (identity !== undefined && identity === handle.identity) return handle;
	}

	if (failedPath === dbPath) return undefined;
	closeHandle();
	try {
		fs.mkdirSync(path.dirname(dbPath), { recursive: true });
		const db = new Database(dbPath);
		// Install the busy handler BEFORE any lock-taking statement (see #2421).
		db.run(`PRAGMA busy_timeout = ${getDbBusyTimeoutMs()}`);
		db.run(`PRAGMA journal_mode=WAL;\nPRAGMA synchronous=NORMAL;\nPRAGMA foreign_keys=ON;\n${SESSION_INDEX_DDL}`);
		// The table predates `tool_targets`; CREATE TABLE IF NOT EXISTS leaves an
		// existing store untouched, so the column arrives by migration instead.
		const episodeColumns = db.query("PRAGMA table_info(session_episodes)").all() as Array<{ name: string }>;
		if (!episodeColumns.some(column => column.name === "tool_targets")) {
			db.run("ALTER TABLE session_episodes ADD COLUMN tool_targets TEXT");
		}
		db.transaction(() => {
			const identityColumns = db
				.query<{ name: string; pk: number }, []>("PRAGMA table_info(session_identities)")
				.all();
			if (!identityColumns.some(column => column.name === "sessions_root" && column.pk === 1)) {
				db.run("DROP TABLE IF EXISTS session_identities");
				db.run(SESSION_INDEX_DDL);
			} else {
				if (!identityColumns.some(column => column.name === "file_fingerprint"))
					db.run("ALTER TABLE session_identities ADD COLUMN file_fingerprint TEXT");
				if (!identityColumns.some(column => column.name === "idle_sleep_seconds"))
					db.run("ALTER TABLE session_identities ADD COLUMN idle_sleep_seconds INTEGER");
			}
		}).immediate();
		handle = {
			dbPath,
			identity: sqliteFileIdentity(dbPath),
			db,
			upsertTitle: db.prepare(`
INSERT INTO session_titles (session_id, title, updated_at)
VALUES (?, ?, CAST(strftime('%s','now') AS INTEGER))
ON CONFLICT(session_id) DO UPDATE SET
	title = excluded.title,
	updated_at = excluded.updated_at
			`),
			selectTitle: db.prepare("SELECT title FROM session_titles WHERE session_id = ? AND typeof(title) = 'text'"),
			insertRecap: db.prepare("INSERT INTO session_recaps (session_id, cwd, recap) VALUES (?, ?, ?)"),
			insertEpisode: db.prepare(`
INSERT INTO session_episodes (
	episode_id, session_id, cwd, started_at_ms, focus_title, trigger_kind, trigger_summary, start_entry_id, outcome
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'running')
			`),
			finishEpisode: db.prepare(`
UPDATE session_episodes SET ended_at_ms = ?, step_count = ?, end_entry_id = ?, outcome = ?
WHERE episode_id = ?
			`),
			attachEpisodeRecap: db.prepare("UPDATE session_episodes SET recap = ? WHERE episode_id = ? AND recap IS NULL"),
			// A row still `running` when the next run starts never saw its `agent_end`:
			// the process was killed or crashed. Closing it as `interrupted` with no end
			// keeps the reader honest — it must not invent one.
			reapEpisodes: db.prepare(`
UPDATE session_episodes SET outcome = 'interrupted'
WHERE session_id = ? AND outcome = 'running'
			`),
			selectEpisode: db.prepare("SELECT * FROM session_episodes WHERE episode_id = ?"),
			updateEpisodeFacts: db.prepare(`
UPDATE session_episodes
SET trigger_summary = COALESCE(trigger_summary, ?1), tool_targets = COALESCE(tool_targets, ?2)
WHERE episode_id = ?3
			`),
			deleteEpisodeFts: db.prepare("DELETE FROM session_episodes_fts WHERE episode_id = ?"),
			insertEpisodeFts: db.prepare(`
INSERT INTO session_episodes_fts (episode_id, focus_title, trigger_summary, recap, tool_targets)
VALUES (?, ?, ?, ?, ?)
			`),
			getMeta: db.prepare("SELECT value FROM session_index_meta WHERE key = ?"),
			setMeta: db.prepare(`
INSERT INTO session_index_meta (key, value) VALUES (?, ?)
ON CONFLICT(key) DO UPDATE SET value = excluded.value
			`),
			upsertLifecycle: db.prepare(`
INSERT INTO native_session_lifecycle (session_id, session_file, boot_id, boot_ord, state, state_since, source, sequence, previous_sequence)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
ON CONFLICT(session_id) DO UPDATE SET
	session_file = excluded.session_file,
	boot_id = excluded.boot_id,
	boot_ord = excluded.boot_ord,
	state = excluded.state,
	state_since = excluded.state_since,
	source = excluded.source,
	sequence = excluded.sequence,
	previous_sequence = excluded.previous_sequence,
	updated_at = CAST(strftime('%s','now') AS INTEGER)
			`),
			selectLifecycle: db.prepare(
				"SELECT boot_id, boot_ord, session_file, state, sequence FROM native_session_lifecycle WHERE session_id = ?",
			),
			selectBoot: db.prepare("SELECT ord FROM native_lifecycle_boots WHERE boot_id = ?"),
			insertBoot: db.prepare(
				"INSERT INTO native_lifecycle_boots (boot_id, ord) VALUES (?, ?) ON CONFLICT(boot_id) DO NOTHING",
			),
		};
		failedPath = undefined;
		return handle;
	} catch (error) {
		// A busy store is transient (a peer process holds the lock), so it must
		// not latch the path as unusable for the rest of the session.
		if (isSqliteBusyError(error)) return undefined;
		failedPath = dbPath;
		logger.warn("Session index unavailable", { dbPath, error: String(error) });
		return undefined;
	}
}

/**
 * Record (or replace) the indexed title for a session id. Best-effort: index
 * failures must never break a rename, so errors are logged and swallowed.
 */
export function recordSessionTitle(sessionId: string, title: string): void {
	const index = openSessionIndex();
	if (!index) return;
	try {
		index.upsertTitle.run(sessionId, title);
	} catch (error) {
		logger.debug("Session title index write failed", { sessionId, error: String(error) });
	}
}

/**
 * Record (or replace) many indexed titles in one transaction, so a picker
 * scan backfilling thousands of sessions pays one commit instead of one per
 * row. Best-effort like {@link recordSessionTitle}.
 */
export function recordSessionTitles(titles: ReadonlyMap<string, string>): void {
	if (titles.size === 0) return;
	const index = openSessionIndex();
	if (!index) return;
	try {
		index.db.transaction(() => {
			for (const [sessionId, title] of titles) index.upsertTitle.run(sessionId, title);
		})();
	} catch (error) {
		logger.debug("Session title index write failed", { count: titles.size, error: String(error) });
	}
}

/**
 * Every indexed title by session id, in one query: the resume picker
 * pre-populates its rows from it before any session file is read. Empty when
 * the index is unavailable or unreadable.
 */
export function listSessionTitles(): Map<string, string> {
	const titles = new Map<string, string>();
	const index = openSessionIndex();
	if (!index) return titles;
	try {
		// A damaged page can decode foreign bytes into these columns; never hand them to callers.
		using statement = index.db.prepare<{ session_id: string; title: string }, []>(
			"SELECT session_id, title FROM session_titles WHERE typeof(session_id) = 'text' AND typeof(title) = 'text'",
		);
		for (const row of statement.iterate()) titles.set(row.session_id, row.title);
	} catch (error) {
		logger.debug("Session title index read failed", { error: String(error) });
	}
	return titles;
}

/** Indexed title for a session id, or undefined when unindexed/unavailable. */
export function lookupSessionTitle(sessionId: string): string | undefined {
	const index = openSessionIndex();
	if (!index) return undefined;
	try {
		const row = index.selectTitle.get(sessionId) as { title: string } | null;
		return row?.title ?? undefined;
	} catch (error) {
		logger.debug("Session title index read failed", { sessionId, error: String(error) });
		return undefined;
	}
}

/**
 * Append an idle recap to the session's recap journal: the history.db at
 * `journalPath`, else the process agent dir's. Best-effort: a journal
 * failure must never disturb the recap display, so errors are logged and swallowed.
 */
export function recordSessionRecap(sessionId: string, cwd: string, recap: string, journalPath?: string): void {
	const index = openSessionIndex(journalPath);
	if (!index) return;
	try {
		index.insertRecap.run(sessionId, cwd, recap);
	} catch (error) {
		logger.debug("Session recap journal write failed", { sessionId, error: String(error) });
	}
}

/** Journal the alternatives shown for a turn, returning offer IDs in composer rank order. */
export function recordPredictionOffers(
	sessionPath: string,
	sessionId: string,
	turnId: string,
	choices: readonly string[],
): number[] | undefined {
	const index = openSessionIndex();
	if (!index) return undefined;
	try {
		const insert = index.db.query<{ id: number }, [string, string, string, string]>(`
INSERT INTO composer_prediction_offers (session_path, session_id, turn_id, text) VALUES (?, ?, ?, ?)
${UPSERT_PREDICTION_OFFER}
		`);
		return index.db.transaction(() => choices.map(text => insert.get(sessionPath, sessionId, turnId, text)!.id))();
	} catch (error) {
		logger.debug("Composer prediction offers could not be saved", { sessionId, error: String(error) });
		return undefined;
	}
}

/** Journal an explicit insertion of an offered prediction, once per offer ID. */
export function recordPredictionAcceptance(offerId: number): void {
	const index = openSessionIndex();
	if (!index) return;
	try {
		index.db.query(ACCEPT_PREDICTION).run(offerId);
	} catch (error) {
		logger.debug("Composer prediction acceptance could not be saved", { offerId, error: String(error) });
	}
}

/** Count logged alternatives and accepted offer IDs across the current profile, without creating a history store. */
export function readPredictionCounts(): { offered: number; accepted: number } {
	const dbPath = getHistoryDbPath();
	if (fs.statSync(dbPath, { throwIfNoEntry: false })) {
		using db = new Database(dbPath, { readonly: true });
		db.run(`PRAGMA busy_timeout = ${getDbBusyTimeoutMs()}`);
		if (db.query("SELECT 1 FROM sqlite_master WHERE name = 'composer_prediction_offers'").get()) {
			return db
				.query<{ offered: number; accepted: number }, []>(`
SELECT (SELECT count(*) FROM composer_prediction_offers) AS offered,
       (SELECT count(*) FROM composer_prediction_accepts) AS accepted
			`)
				.get()!;
		}
	}
	return { offered: 0, accepted: 0 };
}

/** One journaled idle recap. */
export interface SessionRecap {
	sessionId: string;
	/** Working directory of the session that produced the recap. */
	cwd: string;
	recap: string;
	/** Unix seconds. */
	createdAt: number;
}

/** Narrows {@link listSessionRecaps}; omitted fields match everything. */
export interface SessionRecapQuery {
	/** Recaps of these sessions only; empty matches nothing. */
	sessionIds?: readonly string[];
	/** Recaps produced in this exact working directory. */
	cwd?: string;
	/** Recaps journaled within this window. */
	window?: TimeWindow;
	/** Maximum rows returned. */
	limit?: number;
}

interface SessionRecapRow {
	session_id: string;
	cwd: string;
	recap: string;
	created_at: number;
}

/**
 * Journaled recaps matching `query` in the history.db at `journalPath`, else
 * the process agent dir's, newest first. Best-effort like the writers: an
 * unavailable index or failed read yields an empty list.
 */
export function listSessionRecaps(query: SessionRecapQuery = {}, journalPath?: string): SessionRecap[] {
	if (query.sessionIds?.length === 0) return [];
	const index = openSessionIndex(journalPath);
	if (!index) return [];
	// A damaged page can decode foreign bytes into these columns; never hand them to callers.
	const where = ["typeof(recap) = 'text'", "typeof(cwd) = 'text'", "typeof(created_at) = 'integer'"];
	const params: SQLQueryBindings[] = [];
	if (query.sessionIds) {
		where.push(`session_id IN (${query.sessionIds.map(() => "?").join(", ")})`);
		params.push(...query.sessionIds);
	}
	if (query.cwd !== undefined) {
		where.push("cwd = ?");
		params.push(query.cwd);
	}
	// Journaled in Unix seconds.
	if (query.window?.since !== undefined) {
		where.push("created_at >= ?");
		params.push(query.window.since / 1000);
	}
	if (query.window?.until !== undefined) {
		where.push("created_at < ?");
		params.push(query.window.until / 1000);
	}
	let sql = "SELECT session_id, cwd, recap, created_at FROM session_recaps";
	if (where.length > 0) sql += ` WHERE ${where.join(" AND ")}`;
	sql += " ORDER BY created_at DESC, id DESC";
	if (query.limit !== undefined) {
		sql += " LIMIT ?";
		params.push(query.limit);
	}
	try {
		// Ad-hoc SQL (the IN list varies), so prepare and finalize per call
		// instead of growing the connection's statement cache.
		using statement = index.db.prepare(sql);
		return (statement.all(...params) as SessionRecapRow[]).map(row => ({
			sessionId: row.session_id,
			cwd: row.cwd,
			recap: row.recap,
			createdAt: row.created_at,
		}));
	} catch (error) {
		logger.debug("Session recap journal read failed", { error: String(error) });
		return [];
	}
}

/** Closes the cached connection; the next call reopens it. History recovery closes it so Windows can replace history.db. */
export interface SessionIdentityProjection {
	/** Catalog scope this row belongs to; reconciliation only rewrites its own scope. */
	sessionsRoot: string;
	sessionId: string;
	sessionFile: string;
	cwd: string;
	rootAgent: string | null;
	generation: string | null;
	idleSleepSeconds?: number | null;
	actorHandle: string | null;
	assignments: readonly { kind: string; target: string }[];
	/** Journal entry the row was derived from; a newer entry supersedes it. */
	entryId: string;
	/** Digest binding this row to its validated journal contents and exact file stat. */
	fileFingerprint?: string | null;
}

interface SessionIdentityRow {
	session_id: string;
	sessions_root: string;
	session_file: string;
	cwd: string;
	root_agent: string | null;
	generation: string | null;
	idle_sleep_seconds: number | null;
	actor_handle: string | null;
	assignments: string;
	entry_id: string;
	file_fingerprint: string | null;
}

function parseProjectedAssignments(value: unknown): { kind: string; target: string }[] {
	if (typeof value !== "string") return [];
	let parsed: unknown;
	try {
		parsed = JSON.parse(value);
	} catch {
		return [];
	}
	if (!Array.isArray(parsed)) return [];
	const assignments: { kind: string; target: string }[] = [];
	for (const item of parsed) {
		if (typeof item !== "object" || item === null) continue;
		const { kind, target } = item as Record<string, unknown>;
		if (typeof kind !== "string" || typeof target !== "string") continue;
		assignments.push({ kind, target });
	}
	return assignments;
}

/**
 * Identity projection rows of one catalog scope. Best-effort like the other
 * readers: an unavailable or damaged index yields nothing, and callers rebuild
 * their decisions from journals.
 */
export function listSessionIdentityProjection(sessionsRoot: string): SessionIdentityProjection[] {
	const index = openSessionIndex();
	if (!index) return [];
	try {
		using statement = index.db.prepare<SessionIdentityRow, [string]>(
			"SELECT session_id, sessions_root, session_file, cwd, root_agent, generation, idle_sleep_seconds, actor_handle, assignments, entry_id, file_fingerprint FROM session_identities WHERE sessions_root = ? AND typeof(session_id) = 'text' AND typeof(session_file) = 'text'",
		);
		const rows: SessionIdentityProjection[] = [];
		for (const row of statement.iterate(sessionsRoot)) {
			rows.push({
				sessionsRoot: row.sessions_root,
				sessionId: row.session_id,
				sessionFile: row.session_file,
				cwd: typeof row.cwd === "string" ? row.cwd : "",
				rootAgent: typeof row.root_agent === "string" ? row.root_agent : null,
				generation: typeof row.generation === "string" ? row.generation : null,
				idleSleepSeconds: typeof row.idle_sleep_seconds === "number" ? row.idle_sleep_seconds : null,
				actorHandle: typeof row.actor_handle === "string" ? row.actor_handle : null,
				assignments: parseProjectedAssignments(row.assignments),
				entryId: typeof row.entry_id === "string" ? row.entry_id : "",
				fileFingerprint: typeof row.file_fingerprint === "string" ? row.file_fingerprint : null,
			});
		}
		return rows;
	} catch (error) {
		logger.debug("Session identity projection read failed", { sessionsRoot, error: String(error) });
		return [];
	}
}

/** Reject rows that would advertise one actor handle for two sessions in a scope. */
function assertUniqueProjectedHandles(sessionsRoot: string, rows: readonly SessionIdentityProjection[]): void {
	const owners = new Map<string, string>();
	for (const row of rows) {
		const handle = row.actorHandle?.toLowerCase();
		if (!handle) continue;
		const existing = owners.get(handle);
		if (existing !== undefined && existing !== row.sessionId) {
			throw new Error(
				`Actor handle "${handle}" cannot be projected for both "${existing}" and "${row.sessionId}" in ${sessionsRoot}.`,
			);
		}
		owners.set(handle, row.sessionId);
	}
}

/**
 * Rewrite one catalog scope's projection to exactly `rows`. Journal identity
 * metadata is the authority, so callers derive these rows from journals and
 * this function only advertises them; rows of other scopes are never touched.
 * Best-effort: projection failures never decide an identity.
 */
export function replaceSessionIdentityProjection(
	sessionsRoot: string,
	rows: readonly SessionIdentityProjection[],
): void {
	const index = openSessionIndex();
	if (!index) return;
	try {
		assertUniqueProjectedHandles(sessionsRoot, rows);
		index.db.transaction(() => {
			const keep = new Set(rows.map(row => row.sessionId));
			const existing = index.db
				.prepare<{ session_id: string }, [string]>(
					"SELECT session_id FROM session_identities WHERE sessions_root = ?",
				)
				.all(sessionsRoot);
			using dropRow = index.db.prepare("DELETE FROM session_identities WHERE sessions_root = ? AND session_id = ?");
			for (const row of existing) if (!keep.has(row.session_id)) dropRow.run(sessionsRoot, row.session_id);
			// Release this scope's handles before re-advertising them: a handle
			// that moved between two rows of the same scope must not collide with
			// its own previous owner mid-rebuild.
			index.db.run("UPDATE session_identities SET actor_handle = NULL WHERE sessions_root = ?", [sessionsRoot]);
			using upsert = index.db.prepare(`
INSERT INTO session_identities (
	session_id, sessions_root, session_file, cwd, root_agent, generation, idle_sleep_seconds, actor_handle, assignments, entry_id, file_fingerprint, updated_at
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CAST(strftime('%s','now') AS INTEGER))
ON CONFLICT(sessions_root, session_id) DO UPDATE SET
	session_file = excluded.session_file,
	cwd = excluded.cwd,
	root_agent = excluded.root_agent,
	generation = excluded.generation,
	idle_sleep_seconds = excluded.idle_sleep_seconds,
	actor_handle = excluded.actor_handle,
	assignments = excluded.assignments,
	entry_id = excluded.entry_id,
	file_fingerprint = excluded.file_fingerprint,
	updated_at = excluded.updated_at
			`);
			for (const row of rows) {
				upsert.run(
					row.sessionId,
					row.sessionsRoot,
					row.sessionFile,
					row.cwd,
					row.rootAgent,
					row.generation,
					row.idleSleepSeconds ?? null,
					row.actorHandle,
					JSON.stringify(row.assignments),
					row.entryId,
					row.fileFingerprint ?? null,
				);
			}
		})();
	} catch (error) {
		logger.debug("Session identity projection write failed", { sessionsRoot, error: String(error) });
	}
}

/** How a session owner last described its run state. Historical: never a liveness claim. */
export type NativeLifecycleState = "idle" | "working" | "sleeping" | "stopped" | "unknown";

/** Which owner observation produced a lifecycle fact. */
export type NativeLifecycleSource =
	| "owner-start"
	| "owner-settled"
	| "owner-work"
	| "owner-sleep"
	| "owner-stop"
	| "owner-unavailable";

/**
 * One lifecycle observation of a native session, as the owning process saw it.
 * Carries no message bodies and no display names: the journal holds those.
 */
export interface NativeLifecycleFact {
	sessionId: string;
	/** Canonical absolute journal path; a relative path is ignored rather than guessed. */
	sessionFile: string;
	/** Boot identity of the observing owner process. */
	bootId: string;
	state: NativeLifecycleState;
	/** Epoch ms the state began, or null when the owner never said. Never synthesized here. */
	stateSince: number | null;
	source: NativeLifecycleSource;
}

/** Monotonic transition counter; a reader's cursor is compared against it. */
const NATIVE_LIFECYCLE_SEQUENCE_KEY = "native_lifecycle_sequence";
/** Registration order of boot identities: the only total order two boots can be compared by. */
const NATIVE_LIFECYCLE_BOOT_ORDER_KEY = "native_lifecycle_boot_order";

function readIndexCounter(index: SessionIndexHandle, key: string): number {
	const row = index.getMeta.get(key) as { value: string } | null;
	const value = row ? Number(row.value) : 0;
	return Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

function bumpIndexCounter(index: SessionIndexHandle, key: string): number {
	const next = readIndexCounter(index, key) + 1;
	index.setMeta.run(key, String(next));
	return next;
}

/** Random on purpose: a cursor minted before the index was replaced must not match the replacement. */
function mintNativeLifecycleEpoch(): number {
	return 1 + Math.floor(Math.random() * 2 ** 48);
}

/**
 * The store's lifecycle epoch, minted on first use and then persisted, so every
 * reader of this index agrees while a rebuilt index starts at a value no older
 * cursor holds.
 */
export function ensureNativeLifecycleEpoch(db: Database): number {
	using select = db.prepare("SELECT value FROM session_index_meta WHERE key = ?");
	const row = select.get(NATIVE_LIFECYCLE_EPOCH_KEY) as { value: unknown } | null;
	const stored = typeof row?.value === "string" ? Number(row.value) : 0;
	if (Number.isSafeInteger(stored) && stored > 0) return stored;
	const minted = mintNativeLifecycleEpoch();
	using write = db.prepare(`
INSERT INTO session_index_meta (key, value) VALUES (?, ?)
ON CONFLICT(key) DO UPDATE SET value = excluded.value
	`);
	write.run(NATIVE_LIFECYCLE_EPOCH_KEY, String(minted));
	return minted;
}

function ensureIndexBootOrder(index: SessionIndexHandle, bootId: string): number {
	const row = index.selectBoot.get(bootId) as { ord: number } | null;
	if (row && Number.isSafeInteger(row.ord) && row.ord > 0) return row.ord;
	const ord = bumpIndexCounter(index, NATIVE_LIFECYCLE_BOOT_ORDER_KEY);
	index.insertBoot.run(bootId, ord);
	return ord;
}

/**
 * Record the last lifecycle fact an owner reported for a session. Best-effort
 * like the other index writers: an unavailable store never breaks the owner.
 *
 * A repeated fact from the same boot leaves the row untouched — a re-read or a
 * duplicate delivery must not refresh the transition or its timestamp. A boot
 * registered later owns the row and bumps the epoch; a boot registered earlier
 * cannot take it back, which is how a late fact from a replaced process is
 * dropped instead of resurrecting a stale owner.
 */
export function recordNativeLifecycle(fact: NativeLifecycleFact): void {
	if (typeof fact.sessionFile !== "string" || !path.isAbsolute(fact.sessionFile)) {
		logger.debug("Native lifecycle fact ignored", { sessionId: fact.sessionId, reason: "non-absolute journal" });
		return;
	}
	const index = openSessionIndex();
	if (!index) return;
	try {
		const committed = index.db
			.transaction(() => {
				const epoch = ensureNativeLifecycleEpoch(index.db);
				const existing = index.selectLifecycle.get(fact.sessionId) as {
					boot_id: string;
					boot_ord: number;
					session_file: string;
					state: string;
					sequence: number;
				} | null;
				const bootOrd = ensureIndexBootOrder(index, fact.bootId);
				if (existing) {
					if (existing.boot_id === fact.bootId) {
						if (existing.session_file !== path.resolve(fact.sessionFile)) {
							// The old root must discard its row; this is not an in-root delta.
							index.setMeta.run(NATIVE_LIFECYCLE_EPOCH_KEY, String(epoch + 1));
						} else if (existing.state === fact.state) return false;
					} else {
						if (bootOrd < existing.boot_ord) return false;
						index.setMeta.run(NATIVE_LIFECYCLE_EPOCH_KEY, String(epoch + 1));
					}
				}
				index.upsertLifecycle.run(
					fact.sessionId,
					path.resolve(fact.sessionFile),
					fact.bootId,
					bootOrd,
					fact.state,
					fact.stateSince,
					fact.source,
					bumpIndexCounter(index, NATIVE_LIFECYCLE_SEQUENCE_KEY),
					existing?.sequence ?? 0,
				);
				return true;
			})
			.immediate();
		if (committed) nativeLifecycleChanged(index.dbPath);
	} catch (error) {
		logger.debug("Native lifecycle index write failed", { sessionId: fact.sessionId, error: String(error) });
	}
}

/**
 * Shared history.db connection for sibling index tables, so a reader reports an
 * unavailable store instead of an empty one. `undefined` when it cannot open.
 */
export function getSessionIndexDatabase(): Database | undefined {
	return openSessionIndex()?.db;
}


export function closeSessionIndex(): void {
	closeHandle();
	failedPath = undefined;
}

interface SalvagedTitle {
	session_id: unknown;
	title: unknown;
	updated_at: unknown;
}

interface SalvagedRecap {
	session_id: unknown;
	cwd: unknown;
	recap: unknown;
	created_at: unknown;
}

function readSalvageable<T extends object>(source: Database, table: string, columns: string): T[] {
	try {
		return readSalvageableRows<T>(source, table, columns);
	} catch (error) {
		logger.warn("Session index salvage could not read table", { table, error: String(error) });
		return [];
	}
}

/**
 * Copies readable titles, recaps, and predictions from a quarantined history.db
 * into the replacement `target`, preserving predictions' acceptance links.
 * Recaps append as-is; a title already rewritten in the replacement keeps the newer value.
 */
export function salvageSessionIndex(
	source: Database,
	target: Database,
): { titles: number; recaps: number; predictionOffers: number; predictionAccepts: number } {
	target.run(SESSION_INDEX_DDL);
	const titles = readSalvageable<SalvagedTitle>(source, "session_titles", "session_id, title, updated_at").filter(
		row =>
			typeof row.session_id === "string" && typeof row.title === "string" && Number.isSafeInteger(row.updated_at),
	);
	const recaps = readSalvageable<SalvagedRecap>(source, "session_recaps", "session_id, cwd, recap, created_at").filter(
		row =>
			typeof row.session_id === "string" &&
			typeof row.cwd === "string" &&
			typeof row.recap === "string" &&
			Number.isSafeInteger(row.created_at),
	);
	using upsertTitle = target.prepare(`
INSERT INTO session_titles (session_id, title, updated_at) VALUES (?, ?, ?)
ON CONFLICT(session_id) DO UPDATE SET title = excluded.title, updated_at = excluded.updated_at
WHERE excluded.updated_at > session_titles.updated_at
	`);
	for (const row of titles) upsertTitle.run(row.session_id as string, row.title as string, row.updated_at as number);
	using insertRecap = target.prepare(
		"INSERT INTO session_recaps (session_id, cwd, recap, created_at) VALUES (?, ?, ?, ?)",
	);
	for (const row of recaps) {
		insertRecap.run(row.session_id as string, row.cwd as string, row.recap as string, row.created_at as number);
	}
	return { titles: titles.length, recaps: recaps.length, ...salvagePredictions(source, target) };
}

function salvagePredictions(
	source: Database,
	target: Database,
): { predictionOffers: number; predictionAccepts: number } {
	using exists = source.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?");
	if (!exists.get("composer_prediction_offers")) return { predictionOffers: 0, predictionAccepts: 0 };

	const offers = readSalvageable<{
		id: unknown;
		session_path: unknown;
		session_id: unknown;
		turn_id: unknown;
		text: unknown;
	}>(source, "composer_prediction_offers", "id, session_path, session_id, turn_id, text");
	const accepts = new Set(
		exists.get("composer_prediction_accepts")
			? readSalvageable<{ offer_id: unknown }>(source, "composer_prediction_accepts", "offer_id").map(
					row => row.offer_id,
				)
			: [],
	);
	using insert = target.prepare<{ id: number }, [number, string, string, string, string]>(`
INSERT INTO composer_prediction_offers (id, session_path, session_id, turn_id, text)
VALUES (CASE WHEN EXISTS (SELECT 1 FROM composer_prediction_offers WHERE id = ?1) THEN NULL ELSE ?1 END, ?2, ?3, ?4, ?5)
${UPSERT_PREDICTION_OFFER}
	`);
	using accept = target.prepare(ACCEPT_PREDICTION);
	let predictionOffers = 0;
	let predictionAccepts = 0;
	for (const { id, session_path, session_id, turn_id, text } of offers) {
		if (
			typeof id !== "number" ||
			!Number.isSafeInteger(id) ||
			typeof session_path !== "string" ||
			typeof session_id !== "string" ||
			typeof turn_id !== "string" ||
			typeof text !== "string"
		) {
			continue;
		}
		const row = insert.get(id, session_path, session_id, turn_id, text)!;
		predictionOffers++;
		if (accepts.has(id)) {
			accept.run(row.id);
			predictionAccepts++;
		}
	}
	return { predictionOffers, predictionAccepts };
}
/** Whether the one-time episode search build has already completed. */
function episodeFtsReady(index: SessionIndexHandle): boolean {
	try {
		const row = index.getMeta.get(EPISODE_FTS_META_KEY) as { value: string } | null;
		return row?.value === EPISODE_FTS_VERSION;
	} catch {
		return false;
	}
}

/**
 * Mirror one row into the search index. The index is built once, so a write
 * after the build must update its row or the new episode stays unsearchable
 * until the next build (which never comes for this version).
 */
function syncEpisodeSearchRow(index: SessionIndexHandle, episodeId: string): void {
	if (!episodeFtsReady(index)) return;
	try {
		const row = index.selectEpisode.get(episodeId) as Record<string, unknown> | null;
		index.deleteEpisodeFts.run(episodeId);
		if (!row) return;
		index.insertEpisodeFts.run(
			String(row.episode_id),
			typeof row.focus_title === "string" ? row.focus_title : null,
			typeof row.trigger_summary === "string" ? row.trigger_summary : null,
			typeof row.recap === "string" ? row.recap : null,
			typeof row.tool_targets === "string" ? row.tool_targets : null,
		);
	} catch (error) {
		logger.debug("Session episode search sync failed", { episodeId, error: String(error) });
	}
}

/** Whether the episode search index has been built for this store. */
export function isEpisodeSearchIndexReady(): boolean {
	const index = openSessionIndex();
	return index ? episodeFtsReady(index) : false;
}

/** Rebuild the episode search index from every row; marks the one-time build done. */
export function rebuildEpisodeSearchIndex(): void {
	const index = openSessionIndex();
	if (!index) return;
	try {
		index.db.run("DELETE FROM session_episodes_fts");
		index.db.run(`
INSERT INTO session_episodes_fts (episode_id, focus_title, trigger_summary, recap, tool_targets)
SELECT episode_id, focus_title, trigger_summary, recap, tool_targets FROM session_episodes
		`);
		index.setMeta.run(EPISODE_FTS_META_KEY, EPISODE_FTS_VERSION);
	} catch (error) {
		logger.warn("Session episode search rebuild failed", { error: String(error) });
	}
}

/** Raw FTS match over one free-text query, as `"token"*` terms joined with AND. */
function episodeFtsMatchQuery(query: string): string | undefined {
	const tokens = query.match(/[\p{L}\p{N}_]+/gu);
	if (!tokens || tokens.length === 0) return undefined;
	return tokens.map(token => `"${token.replaceAll('"', '""')}"*`).join(" ");
}

/** What started an episode. */
export type EpisodeTriggerKind = "user" | "actor_mail" | "async_job" | "system";

/**
 * How an episode ended. `running` means the row is open; `interrupted` means it never
 * closed — the process died before `agent_end`, and there is no end time to invent.
 */
export type EpisodeOutcome = "running" | "ok" | "error" | "aborted" | "interrupted";

export interface SessionEpisodeStart {
	/** Caller-minted id; the same id closes the row at `agent_end`. */
	episodeId: string;
	sessionId: string;
	cwd: string;
	/** Unix milliseconds. */
	startedAtMs: number;
	focusTitle?: string | null;
	triggerKind?: EpisodeTriggerKind | null;
	/** One line: what started this run. */
	triggerSummary?: string | null;
	/** Entry id the run began at, so a reader can anchor back to the transcript. */
	startEntryId?: string | null;
}

/**
 * Open an episode, reaping any row this session left open.
 *
 * The reap is what makes `running` truthful: a previous row still `running` when a new
 * run starts belongs to a process that died, so it is closed as `interrupted` — with no
 * `ended_at_ms` — before the new row is written.
 */
export function startSessionEpisode(input: SessionEpisodeStart): void {
	const index = openSessionIndex();
	if (!index) return;
	try {
		index.reapEpisodes.run(input.sessionId);
		index.insertEpisode.run(
			input.episodeId,
			input.sessionId,
			input.cwd,
			input.startedAtMs,
			input.focusTitle ?? null,
			input.triggerKind ?? null,
			input.triggerSummary ?? null,
			input.startEntryId ?? null,
		);
		syncEpisodeSearchRow(index, input.episodeId);
	} catch (error) {
		logger.debug("Session episode start failed", { sessionId: input.sessionId, error: String(error) });
	}
}

/**
 * Close an open episode with the facts only its end knows.
 *
 * `entries` is the session's entry list at the end of the run. The row's
 * `start_entry_id` anchors the slice, so trigger and tool targets are read
 * from the transcript this run actually produced instead of guessed.
 */
export function finishSessionEpisode(input: {
	episodeId: string;
	endedAtMs: number;
	stepCount: number;
	endEntryId?: string | null;
	outcome: Exclude<EpisodeOutcome, "running" | "interrupted">;
	entries?: readonly SessionEntry[];
}): void {
	const index = openSessionIndex();
	if (!index) return;
	try {
		index.finishEpisode.run(
			input.endedAtMs,
			input.stepCount,
			input.endEntryId ?? null,
			input.outcome,
			input.episodeId,
		);
		if (input.entries && input.entries.length > 0) {
			const row = index.selectEpisode.get(input.episodeId) as Record<string, unknown> | null;
			const startEntryId = typeof row?.start_entry_id === "string" ? row.start_entry_id : null;
			if (startEntryId) {
				const facts = deriveEpisodeFacts(input.entries, startEntryId, input.endEntryId ?? null);
				if (facts.triggerSummary !== null || facts.toolTargets !== null) {
					index.updateEpisodeFacts.run(facts.triggerSummary, facts.toolTargets, input.episodeId);
				}
			}
		}
		syncEpisodeSearchRow(index, input.episodeId);
	} catch (error) {
		logger.debug("Session episode finish failed", { episodeId: input.episodeId, error: String(error) });
	}
}

/** Fill an episode's trigger and tool targets when they are still empty. */
export function updateSessionEpisodeFacts(episodeId: string, facts: EpisodeFacts): void {
	if (facts.triggerSummary === null && facts.toolTargets === null) return;
	const index = openSessionIndex();
	if (!index) return;
	try {
		index.updateEpisodeFacts.run(facts.triggerSummary, facts.toolTargets, episodeId);
		syncEpisodeSearchRow(index, episodeId);
	} catch (error) {
		logger.debug("Session episode facts update failed", { episodeId, error: String(error) });
	}
}

/** Async title generation can finish after the next episode has opened.
 * Update just the originating chapter and its search row, never the latest row. */
export function recordEpisodeTitle(sessionId: string, episodeId: string, title: string): void {
	const index = openSessionIndex();
	if (!index) return;
	try {
		using update = index.db.prepare("UPDATE session_episodes SET focus_title = ? WHERE episode_id = ? AND session_id = ?");
		if (update.run(title, episodeId, sessionId).changes > 0) syncEpisodeSearchRow(index, episodeId);
	} catch (error) {
		logger.debug("Episode title update failed", { episodeId, error: String(error) });
	}
}

/**
 * Attach the idle recap that settled this exact episode. An episode takes one
 * recap: the first reply wins, so a replayed `agent_end` or a reloaded reporter
 * cannot add a second. Returns whether this call is the one that landed it.
 */
export function recordSessionEpisodeRecap(episodeId: string, recap: string): boolean {
	const index = openSessionIndex();
	if (!index) return false;
	try {
		const landed = index.attachEpisodeRecap.run(recap, episodeId).changes > 0;
		if (landed) syncEpisodeSearchRow(index, episodeId);
		return landed;
	} catch (error) {
		logger.debug("Session episode recap failed", { episodeId, error: String(error) });
		return false;
	}
}

/** One indexed episode row. */
export interface SessionEpisode {
	episodeId: string;
	sessionId: string;
	cwd: string;
	startedAtMs: number;
	endedAtMs: number | null;
	focusTitle: string | null;
	triggerKind: string | null;
	triggerSummary: string | null;
	stepCount: number;
	startEntryId: string | null;
	endEntryId: string | null;
	outcome: EpisodeOutcome;
	recap: string | null;
	toolTargets: string | null;
}

function toSessionEpisode(row: Record<string, unknown>): SessionEpisode {
	return {
		episodeId: String(row.episode_id),
		sessionId: String(row.session_id),
		cwd: String(row.cwd),
		startedAtMs: Number(row.started_at_ms),
		endedAtMs: typeof row.ended_at_ms === "number" ? row.ended_at_ms : null,
		focusTitle: typeof row.focus_title === "string" ? row.focus_title : null,
		triggerKind: typeof row.trigger_kind === "string" ? row.trigger_kind : null,
		triggerSummary: typeof row.trigger_summary === "string" ? row.trigger_summary : null,
		stepCount: Number(row.step_count ?? 0),
		startEntryId: typeof row.start_entry_id === "string" ? row.start_entry_id : null,
		endEntryId: typeof row.end_entry_id === "string" ? row.end_entry_id : null,
		outcome: String(row.outcome ?? "running") as EpisodeOutcome,
		recap: typeof row.recap === "string" ? row.recap : null,
		toolTargets: typeof row.tool_targets === "string" ? row.tool_targets : null,
	};
}

/** Episodes of one session, oldest first. Best-effort like the writers. */
export function listSessionEpisodes(sessionId: string): SessionEpisode[] {
	const index = openSessionIndex();
	if (!index) return [];
	try {
		using statement = index.db.prepare(
			`SELECT episode_id, session_id, cwd, started_at_ms, ended_at_ms, focus_title, trigger_kind,
				trigger_summary, step_count, start_entry_id, end_entry_id, outcome, recap, tool_targets
			 FROM session_episodes WHERE session_id = ? ORDER BY started_at_ms ASC`,
		);
		return (statement.all(sessionId) as Array<Record<string, unknown>>).map(toSessionEpisode);
	} catch (error) {
		logger.debug("Session episode read failed", { sessionId, error: String(error) });
		return [];
	}
}

/**
 * Recaps already logged under one chapter title, as `- ` bullet lines oldest
 * first. At most `limit` trailing nonblank recaps; the title is the chapter
 * identity, so a retitled session shares nothing with the chapter it left.
 */
export function listChapterRecapLines(sessionId: string, focusTitle: string, limit: number): string {
	const index = openSessionIndex();
	if (!index) return "";
	const trailing = Math.max(1, Math.floor(limit));
	try {
		using statement = index.db.prepare(`
SELECT recap FROM session_episodes
WHERE session_id = ?1 AND focus_title = ?2 AND typeof(recap) = 'text'
ORDER BY started_at_ms ASC, rowid ASC
		`);
		const rows = statement.all(sessionId, focusTitle) as Array<{ recap: string }>;
		const lines: string[] = [];
		for (const row of rows) {
			const recap = row.recap.replace(/\s+/g, " ").trim();
			if (recap.length > 0) lines.push(`- ${recap}`);
		}
		return lines.slice(-trailing).join("\n");
	} catch (error) {
		logger.debug("Session chapter recap read failed", { sessionId, focusTitle, error: String(error) });
		return "";
	}
}

/** Every indexed episode, oldest first. Used by the one-time search build. */
export function listAllSessionEpisodes(): SessionEpisode[] {
	const index = openSessionIndex();
	if (!index) return [];
	try {
		using statement = index.db.prepare("SELECT * FROM session_episodes ORDER BY started_at_ms ASC");
		return (statement.all() as Array<Record<string, unknown>>).map(toSessionEpisode);
	} catch (error) {
		logger.debug("Session episode scan failed", { error: String(error) });
		return [];
	}
}

/** One episode row by id, or null when unknown/unavailable. */
export function getSessionEpisode(episodeId: string): SessionEpisode | null {
	const index = openSessionIndex();
	if (!index) return null;
	try {
		const row = index.selectEpisode.get(episodeId) as Record<string, unknown> | null;
		return row ? toSessionEpisode(row) : null;
	} catch (error) {
		logger.debug("Session episode read failed", { episodeId, error: String(error) });
		return null;
	}
}

/** FTS hits for `query`, best match first; empty for a term no row carries. */
export function searchEpisodeRows(query: string, limit = 20): SessionEpisode[] {
	const index = openSessionIndex();
	if (!index) return [];
	const match = episodeFtsMatchQuery(query);
	if (!match) return [];
	try {
		using statement = index.db.prepare(`
SELECT e.* FROM session_episodes_fts f
JOIN session_episodes e ON e.episode_id = f.episode_id
WHERE session_episodes_fts MATCH ?1
ORDER BY bm25(session_episodes_fts) ASC
LIMIT ?2
		`);
		return (statement.all(match, Math.max(1, Math.floor(limit))) as Array<Record<string, unknown>>).map(
			toSessionEpisode,
		);
	} catch (error) {
		logger.debug("Session episode search failed", { query, error: String(error) });
		return [];
	}
}
