/**
 * Reader for the historical lifecycle facts {@link recordNativeLifecycle}
 * writes to history.db. A row says what an owner last reported about a session;
 * it is never proof that the session is alive now, and it carries no control
 * authority. Journals hold the content; this table holds only the transitions.
 *
 * Reads are scoped by the canonical sessions root: a row is visible only when
 * its journal resolves strictly inside that root. Cursors are bound to the same
 * root and to the index epoch, so a cursor from another root, from before a boot
 * replacement, or ahead of the index resnapshots instead of being trusted.
 */
import * as path from "node:path";
import type { NativeLifecycleSource, NativeLifecycleState } from "./session-index";

export type { NativeLifecycleSource, NativeLifecycleState };

/** One indexed lifecycle transition, as the owning process reported it. */
export interface NativeLifecycleEntry {
	sessionId: string;
	/** Canonical absolute journal path this fact belongs to. */
	sessionFile: string;
	bootId: string;
	state: NativeLifecycleState;
	/** Epoch ms the state began, or null when the owner never gave one. */
	stateSince: number | null;
	source: NativeLifecycleSource;
	/** Monotonic transition order; the replay key. */
	sequence: number;
}

/** Where a reader resumes: consumed transition order of one root at one epoch. */
export interface NativeLifecycleCursor {
	/** Canonical sessions root the cursor was minted for. */
	root: string;
	/** Index epoch; a boot replacement invalidates every older cursor. */
	epoch: number;
	/** Highest transition sequence this reader has consumed. */
	sequence: number;
}

/**
 * One read result. `snapshot` is a cold read, `reset` the answer to a cursor
 * that cannot be trusted (stale, forged, other root, own cursor out of range),
 * and `events` a delta after an accepted cursor. `hasMore` means the same
 * cursor can be passed again immediately to drain the next bounded batch.
 */
export interface NativeLifecycleFrame {
	kind: "snapshot" | "reset" | "events";
	rows: NativeLifecycleEntry[];
	cursor: NativeLifecycleCursor;
	hasMore: boolean;
}

/** Why a read could not consult the index at all; empty is a different answer. */
export type NativeLifecycleUnavailableReason = "db-unavailable" | "invalid-root" | "read-failed";

/** Thrown instead of returning an empty frame: an unreadable index is not a quiet index. */
export class NativeLifecycleUnavailableError extends Error {
	readonly reason: NativeLifecycleUnavailableReason;

	constructor(reason: NativeLifecycleUnavailableReason) {
		super(`Native lifecycle index unavailable: ${reason}`);
		this.name = "NativeLifecycleUnavailableError";
		this.reason = reason;
	}
}

/** Upper bound on one `events` batch; draining passes the returned cursor again. */
export const NATIVE_LIFECYCLE_MAX_BATCH = 256;

export interface NativeLifecycleReadOptions {
	/** Rows per `events` batch, clamped to 1..{@link NATIVE_LIFECYCLE_MAX_BATCH}. */
	limit?: number;
}

const LIFECYCLE_STATES: ReadonlySet<string> = new Set<NativeLifecycleState>([
	"idle",
	"working",
	"sleeping",
	"stopped",
	"unknown",
]);

const LIFECYCLE_SOURCES: ReadonlySet<string> = new Set<NativeLifecycleSource>([
	"owner-start",
	"owner-settled",
	"owner-work",
	"owner-sleep",
	"owner-stop",
	"owner-unavailable",
]);

export const NATIVE_LIFECYCLE_EPOCH_KEY = "native_lifecycle_epoch";
export const LIFECYCLE_SELECT =
	"SELECT session_id, session_file, boot_id, state, state_since, source, sequence, previous_sequence FROM native_session_lifecycle ORDER BY sequence ASC, session_id ASC";

export type LifecycleRow = Readonly<Record<string, unknown>>;

/** One indexed row plus the transition it replaced, which proves replay continuity. */
interface IndexedLifecycle {
	entry: NativeLifecycleEntry;
	previousSequence: number;
}

function toEntry(row: LifecycleRow): NativeLifecycleEntry | undefined {
	if (typeof row.session_id !== "string" || row.session_id.length === 0) return undefined;
	if (typeof row.session_file !== "string" || !path.isAbsolute(row.session_file)) return undefined;
	if (typeof row.boot_id !== "string" || row.boot_id.length === 0) return undefined;
	if (typeof row.state !== "string" || !LIFECYCLE_STATES.has(row.state)) return undefined;
	if (typeof row.source !== "string" || !LIFECYCLE_SOURCES.has(row.source)) return undefined;
	if (typeof row.sequence !== "number" || !Number.isSafeInteger(row.sequence) || row.sequence <= 0) return undefined;
	return {
		sessionId: row.session_id,
		sessionFile: row.session_file,
		bootId: row.boot_id,
		state: row.state as NativeLifecycleState,
		stateSince: typeof row.state_since === "number" && Number.isSafeInteger(row.state_since) ? row.state_since : null,
		source: row.source as NativeLifecycleSource,
		sequence: row.sequence,
	};
}

function toIndexed(row: LifecycleRow): IndexedLifecycle | undefined {
	const entry = toEntry(row);
	if (!entry) return undefined;
	const previous = row.previous_sequence;
	if (typeof previous !== "number" || !Number.isSafeInteger(previous) || previous < 0 || previous >= entry.sequence) {
		return undefined;
	}
	return { entry, previousSequence: previous };
}

/** Separator-safe containment: `/a/sessions` never claims `/a/sessions-other` or the root itself. */
function isJournalWithinRoot(root: string, journal: string): boolean {
	const relative = path.relative(root, journal);
	return (
		relative.length > 0 && relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative)
	);
}

function maxSequenceOf(rows: readonly NativeLifecycleEntry[]): number {
	let max = 0;
	for (const row of rows) if (row.sequence > max) max = row.sequence;
	return max;
}

function isCursorValue(value: unknown): value is number {
	return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

/** An accepted cursor: same canonical root, same epoch, and no further than the index has gone. */
function acceptsCursor(
	cursor: unknown,
	root: string,
	epoch: number,
	indexMax: number,
): cursor is NativeLifecycleCursor {
	if (typeof cursor !== "object" || cursor === null) return false;
	const { root: cursorRoot, epoch: cursorEpoch, sequence } = cursor as Record<string, unknown>;
	if (typeof cursorRoot !== "string" || !path.isAbsolute(cursorRoot)) return false;
	if (path.resolve(cursorRoot) !== root) return false;
	if (!isCursorValue(cursorEpoch) || cursorEpoch !== epoch) return false;
	return isCursorValue(sequence) && sequence <= indexMax;
}

function batchLimit(limit: number | undefined): number {
	const requested = limit === undefined ? NATIVE_LIFECYCLE_MAX_BATCH : Math.floor(limit);
	return Number.isFinite(requested)
		? Math.min(NATIVE_LIFECYCLE_MAX_BATCH, Math.max(1, requested))
		: NATIVE_LIFECYCLE_MAX_BATCH;
}

/**
 * Last-known lifecycle facts of the sessions indexed inside `sessionsRoot`.
 *
 * Without a cursor the answer is a `snapshot`. With a cursor the index answers
 * only the transitions newer than it (`events`), at most one batch at a time;
 * `hasMore` says whether to call again with the returned cursor. A cursor the
 * index cannot vouch for yields `reset` with the full snapshot. Throws
 * {@link NativeLifecycleUnavailableError} when the index itself cannot be read.
 */
export function projectNativeLifecycle(
	epoch: number,
	facts: readonly LifecycleRow[],
	sessionsRoot: string,
	cursor?: NativeLifecycleCursor,
	options: NativeLifecycleReadOptions = {},
): NativeLifecycleFrame {
	if (typeof sessionsRoot !== "string" || !path.isAbsolute(sessionsRoot)) {
		throw new NativeLifecycleUnavailableError("invalid-root");
	}
	const root = path.resolve(sessionsRoot);
	const indexed = facts.map(row => {
		const item = toIndexed(row);
		if (!item) throw new NativeLifecycleUnavailableError("read-failed");
		return item;
	});
	const scoped = indexed.filter(item => isJournalWithinRoot(root, item.entry.sessionFile));
	const entries = scoped.map(item => item.entry);
	const scopedMax = maxSequenceOf(entries);
	if (cursor === undefined) {
		return { kind: "snapshot", rows: entries, cursor: { root, epoch, sequence: scopedMax }, hasMore: false };
	}
	if (!acceptsCursor(cursor, root, epoch, scopedMax)) {
		return { kind: "reset", rows: entries, cursor: { root, epoch, sequence: scopedMax }, hasMore: false };
	}

	const pending = scoped.filter(item => item.entry.sequence > cursor.sequence);
	if (pending.some(item => item.previousSequence > cursor.sequence)) {
		return { kind: "reset", rows: entries, cursor: { root, epoch, sequence: scopedMax }, hasMore: false };
	}
	const rows = pending.slice(0, batchLimit(options.limit)).map(item => item.entry);
	return {
		kind: "events",
		rows,
		cursor: {
			root,
			epoch,
			sequence: rows.length > 0 ? rows[rows.length - 1].sequence : cursor.sequence,
		},
		hasMore: pending.length > rows.length,
	};
}
