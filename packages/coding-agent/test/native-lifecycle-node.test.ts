import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { Database } from "bun:sqlite";
import * as fs from "node:fs";
import * as path from "node:path";
import {
	type NativeLifecycleCursor,
	type NativeLifecycleFrame,
	readNativeLifecycle as readOwnerLifecycle,
} from "@oh-my-pi/pi-coding-agent/session/native-lifecycle-index";
import {
	closeSessionIndex,
	type NativeLifecycleFact,
	recordNativeLifecycle,
} from "@oh-my-pi/pi-coding-agent/session/session-index";
import { $which, getHistoryDbPath, readLines, setAgentDir, TempDir } from "@oh-my-pi/pi-utils";

const FIXTURE_PATH = path.join(import.meta.dir, "fixtures/native-lifecycle-node-probe.mjs");
const PACKAGE_ROOT = path.resolve(import.meta.dir, "..");
const BOOT_A = "boot-2026-12-10-alpha";
const ALPHA = "11111111-1111-4111-8111-111111111111";
const BETA = "22222222-2222-4222-8222-222222222222";
const GAMMA = "33333333-3333-4333-8333-333333333333";
const ROW_FIELDS = ["bootId", "sequence", "sessionFile", "sessionId", "source", "state", "stateSince"];

interface NodeSource {
	historyDbPath: string;
	sessionsRoot: string;
}

function supportsNodeSqlite(candidate: string | null): candidate is string {
	if (!candidate) return false;
	try {
		const version = Bun.spawnSync([candidate, "--version"]);
		if (version.exitCode !== 0) return false;
		const major = Number(version.stdout.toString().trim().replace(/^v/, "").split(".")[0]);
		if (!Number.isInteger(major) || major < 24) return false;
		return Bun.spawnSync([candidate, "-e", "require('node:sqlite')"]).exitCode === 0;
	} catch {
		return false;
	}
}

const NODE_CANDIDATE = process.env.OMP_TEST_NODE ?? $which("node");
const NODE = supportsNodeSqlite(NODE_CANDIDATE) ? NODE_CANDIDATE : null;
let tempDir: TempDir;
let agentDir: string;
let sessionsRoot: string;
let historyDbPath: string;
let source: NodeSource;
const originalAgentDir = process.env.PI_CODING_AGENT_DIR;

function fact(sessionId: string, overrides: Partial<NativeLifecycleFact> = {}): NativeLifecycleFact {
	return {
		sessionId,
		sessionFile: path.join(sessionsRoot, `${sessionId}.jsonl`),
		bootId: BOOT_A,
		state: "working",
		stateSince: 1_000,
		source: "owner-work",
		...overrides,
	};
}

function spawnProbe(spec: Record<string, unknown>) {
	if (NODE === null) throw new Error("Node >= 24 with node:sqlite is required");
	const child = Bun.spawn([NODE, FIXTURE_PATH, JSON.stringify(spec)], {
		cwd: PACKAGE_ROOT,
		stdin: "ignore",
		stdout: "pipe",
		stderr: "pipe",
	});
	const stderr = new Response(child.stderr).text();
	const lines = readLines(child.stdout, AbortSignal.timeout(25_000));
	const decoder = new TextDecoder();
	return {
		child,
		async receive(): Promise<Record<string, unknown>> {
			const line = await lines.next();
			if (line.done) throw new Error(`Node child closed before the next record: ${await stderr}`);
			return JSON.parse(decoder.decode(line.value)) as Record<string, unknown>;
		},
		stop(): void {
			if (child.exitCode === null) child.kill();
		},
	};
}

function expectRuntime(record: Record<string, unknown>): void {
	expect(record.type).toBe("runtime");
	expect(record.bun).toBe(false);
	expect(Number(String(record.node).split(".")[0])).toBeGreaterThanOrEqual(24);
}

async function readFromNode(
	overrides: {
		after?: NativeLifecycleCursor;
		source?: NodeSource;
		options?: { limit?: number };
	} = {},
): Promise<Record<string, unknown>> {
	const probe = spawnProbe({
		mode: "read",
		source: overrides.source ?? source,
		after: overrides.after,
		options: overrides.options,
	});
	try {
		expectRuntime(await probe.receive());
		const record = await probe.receive();
		expect(await probe.child.exited).toBe(record.ok === true ? 0 : 1);
		return record;
	} finally {
		probe.stop();
	}
}

async function readFrame(after?: NativeLifecycleCursor, options?: { limit?: number }): Promise<NativeLifecycleFrame> {
	const record = await readFromNode({ after, options });
	expect(record.ok).toBe(true);
	return record.frame as NativeLifecycleFrame;
}

function sqliteStatements(dbPath: string, statements: readonly string[]): void {
	const db = new Database(dbPath);
	try {
		for (const statement of statements) db.run(statement);
	} finally {
		db.close();
	}
}

function schemaOf(dbPath: string): string {
	const db = new Database(dbPath, { readonly: true });
	try {
		return JSON.stringify(db.query("SELECT type, name, sql FROM sqlite_master ORDER BY name").all());
	} finally {
		db.close();
	}
}

function epochOf(dbPath: string): string | null {
	const db = new Database(dbPath, { readonly: true });
	try {
		const row = db.query("SELECT value FROM session_index_meta WHERE key = 'native_lifecycle_epoch'").get() as {
			value?: string;
		} | null;
		return row?.value ?? null;
	} finally {
		db.close();
	}
}

describe.skipIf(NODE === null)("native lifecycle in real Node", () => {
	beforeEach(() => {
		tempDir = TempDir.createSync("@native-lifecycle-node-");
		agentDir = fs.realpathSync(tempDir.path());
		sessionsRoot = path.join(agentDir, "sessions");
		fs.mkdirSync(sessionsRoot, { recursive: true });
		setAgentDir(agentDir);
		closeSessionIndex();
		historyDbPath = getHistoryDbPath();
		source = { historyDbPath, sessionsRoot };
	});

	afterEach(() => {
		closeSessionIndex();
		if (originalAgentDir) setAgentDir(originalAgentDir);
		else delete process.env.PI_CODING_AGENT_DIR;
		tempDir.removeSync();
	});

	it("reads exactly the facts a Bun owner wrote, with no fields beyond the allowlist", async () => {
		recordNativeLifecycle(fact(ALPHA, { state: "working", source: "owner-work", stateSince: 1_000 }));
		recordNativeLifecycle(fact(BETA, { state: "idle", source: "owner-settled", stateSince: 2_000 }));
		recordNativeLifecycle(fact(GAMMA, { sessionFile: path.join(`${sessionsRoot}-other`, `${GAMMA}.jsonl`) }));

		const frame = await readFrame();

		expect(frame).toEqual(readOwnerLifecycle(sessionsRoot));
		expect(frame.rows.map(row => row.sessionId)).toEqual([ALPHA, BETA]);
		expect(frame.rows[0]).toEqual({
			sessionId: ALPHA,
			sessionFile: path.join(sessionsRoot, `${ALPHA}.jsonl`),
			bootId: BOOT_A,
			state: "working",
			stateSince: 1_000,
			source: "owner-work",
			sequence: 1,
		});
		for (const row of frame.rows) expect(Object.keys(row).sort()).toEqual(ROW_FIELDS);
		expect(Object.keys(frame).sort()).toEqual(["cursor", "hasMore", "kind", "rows"]);
		expect(frame.cursor.root).toBe(sessionsRoot);
	});

	it("fails old or missing stores without creating, migrating, or minting anything", async () => {
		const relative = await readFromNode({ source: { historyDbPath, sessionsRoot: "sessions" } });
		expect(relative.error).toEqual(
			expect.objectContaining({ name: "NativeLifecycleUnavailableError", reason: "invalid-root" }),
		);
		expect(fs.existsSync(historyDbPath)).toBe(false);

		const absent = path.join(agentDir, "absent", "history.db");
		const unavailable = await readFromNode({ source: { historyDbPath: absent, sessionsRoot } });
		expect(unavailable.error).toEqual(
			expect.objectContaining({ name: "NativeLifecycleUnavailableError", reason: "db-unavailable" }),
		);
		expect(fs.existsSync(absent)).toBe(false);

		sqliteStatements(historyDbPath, [
			"CREATE TABLE session_index_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)",
			`CREATE TABLE native_session_lifecycle (
				session_id TEXT PRIMARY KEY,
				session_file TEXT NOT NULL,
				boot_id TEXT NOT NULL,
				state TEXT NOT NULL,
				source TEXT NOT NULL,
				sequence INTEGER NOT NULL
			)`,
		]);
		const beforeBytes = fs.readFileSync(historyDbPath);
		const beforeSchema = schemaOf(historyDbPath);
		const beforeEntries = fs.readdirSync(agentDir).sort();
		const beforeMtime = fs.statSync(historyDbPath).mtimeMs;

		const legacy = await readFromNode();

		expect(legacy.error).toEqual(
			expect.objectContaining({ name: "NativeLifecycleUnavailableError", reason: "read-failed" }),
		);
		expect(epochOf(historyDbPath)).toBeNull();
		expect(schemaOf(historyDbPath)).toBe(beforeSchema);
		expect(fs.readFileSync(historyDbPath).equals(beforeBytes)).toBe(true);
		expect(fs.readdirSync(agentDir).sort()).toEqual(beforeEntries);
		expect(fs.statSync(historyDbPath).mtimeMs).toBe(beforeMtime);
	});

	it("streams committed transitions, aborts, and resumes after disconnected changes", async () => {
		recordNativeLifecycle(fact(ALPHA, { state: "working", source: "owner-work", stateSince: 1_000 }));
		const ownerCold = readOwnerLifecycle(sessionsRoot);

		const watcher = spawnProbe({ mode: "watch", source, stopAfterFrames: 2, timeoutMs: 15_000 });
		try {
			expectRuntime(await watcher.receive());
			expect((await watcher.receive()).type).toBe("ready");

			const snapshot = await watcher.receive();
			expect(snapshot.frame).toEqual(ownerCold);
			expect(Number.isSafeInteger(snapshot.observedAt)).toBe(true);
			const snapshotCursor = (snapshot.frame as NativeLifecycleFrame).cursor;

			recordNativeLifecycle(fact(ALPHA, { state: "idle", source: "owner-settled", stateSince: 2_000 }));

			const event = await watcher.receive();
			expect(event.frame).toEqual(readOwnerLifecycle(sessionsRoot, snapshotCursor));
			expect((event.frame as NativeLifecycleFrame).rows).toEqual([
				expect.objectContaining({ sessionId: ALPHA, state: "idle", stateSince: 2_000, sequence: 2 }),
			]);
			expect((await watcher.receive()).type).toBe("end");
			expect(await watcher.child.exited).toBe(0);

			const applied = (event.frame as NativeLifecycleFrame).cursor;
			recordNativeLifecycle(fact(BETA, { state: "working", source: "owner-work", stateSince: 3_000 }));
			recordNativeLifecycle(fact(ALPHA, { state: "working", source: "owner-work", stateSince: 4_000 }));

			const resumed = spawnProbe({ mode: "watch", source, after: applied, stopAfterFrames: 1, timeoutMs: 15_000 });
			try {
				expectRuntime(await resumed.receive());
				expect((await resumed.receive()).type).toBe("ready");
				const missed = await resumed.receive();
				expect(missed.frame).toEqual(readOwnerLifecycle(sessionsRoot, applied));
				expect((missed.frame as NativeLifecycleFrame).rows.map(row => [row.sessionId, row.sequence])).toEqual([
					[BETA, 3],
					[ALPHA, 4],
				]);
				expect((await resumed.receive()).type).toBe("end");
				expect(await resumed.child.exited).toBe(0);

				const cursor = (missed.frame as NativeLifecycleFrame).cursor;
				const drained = await readFrame(cursor);
				expect(drained.rows).toEqual([]);
				expect(drained.cursor).toEqual(cursor);

				recordNativeLifecycle(fact(ALPHA, { state: "idle", source: "owner-settled", stateSince: 5_000 }));
				recordNativeLifecycle(fact(ALPHA, { state: "working", source: "owner-work", stateSince: 6_000 }));
				const reset = await readFrame(cursor);
				expect(reset).toEqual(readOwnerLifecycle(sessionsRoot, cursor));
				expect(reset.kind).toBe("reset");

				recordNativeLifecycle(
					fact(ALPHA, {
						bootId: "boot-2026-12-10-bravo",
						state: "idle",
						source: "owner-start",
						stateSince: 7_000,
					}),
				);
				const reboot = await readFrame(reset.cursor);
				expect(reboot).toEqual(readOwnerLifecycle(sessionsRoot, reset.cursor));
				expect(reboot.cursor.epoch).not.toBe(reset.cursor.epoch);
			} finally {
				resumed.stop();
			}
		} finally {
			watcher.stop();
		}

		expect(await readFrame()).toEqual(readOwnerLifecycle(sessionsRoot));
	}, 30_000);
});
