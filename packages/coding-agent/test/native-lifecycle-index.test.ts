import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import * as fs from "node:fs";
import * as path from "node:path";
import {
	type NativeLifecycleCursor,
	readNativeLifecycle,
	NativeLifecycleUnavailableError,
} from "@oh-my-pi/pi-coding-agent/session/native-lifecycle-index";
import {
	closeSessionIndex,
	type NativeLifecycleFact,
	recordNativeLifecycle,
} from "@oh-my-pi/pi-coding-agent/session/session-index";
import { getHistoryDbPath, setAgentDir, TempDir } from "@oh-my-pi/pi-utils";

let tempDir: TempDir;
let agentDir: string;
let sessionsRoot: string;
const originalAgentDir = process.env.PI_CODING_AGENT_DIR;

function fact(sessionId: string, overrides: Partial<NativeLifecycleFact> = {}): NativeLifecycleFact {
	return {
		sessionId,
		sessionFile: path.join(sessionsRoot, `${sessionId}.jsonl`),
		bootId: "boot-a",
		state: "working",
		stateSince: 1_000,
		source: "owner-start",
		...overrides,
	};
}

beforeEach(() => {
	tempDir = TempDir.createSync("@native-lifecycle-index-");
	agentDir = tempDir.path();
	sessionsRoot = path.join(agentDir, "sessions");
	setAgentDir(agentDir);
	closeSessionIndex();
});

afterEach(() => {
	closeSessionIndex();
	if (originalAgentDir) setAgentDir(originalAgentDir);
	else delete process.env.PI_CODING_AGENT_DIR;
	tempDir.removeSync();
});

describe("native lifecycle index", () => {
	it("returns a cold snapshot ordered by transition and scoped strictly inside the requested root", () => {
		recordNativeLifecycle(fact("alpha", { sessionFile: path.join(sessionsRoot, "project", "alpha.jsonl") }));
		recordNativeLifecycle(fact("beta", { state: "idle", source: "owner-settled", stateSince: 2_000 }));
		recordNativeLifecycle(
			fact("sibling", { sessionFile: path.join(`${sessionsRoot}-other`, "sibling.jsonl"), state: "working" }),
		);
		recordNativeLifecycle(
			fact("outside", { sessionFile: path.join(agentDir, "elsewhere", "outside.jsonl"), state: "stopped" }),
		);

		const frame = readNativeLifecycle(sessionsRoot);

		expect(frame.kind).toBe("snapshot");
		expect(frame.rows.map(row => row.sessionId)).toEqual(["alpha", "beta"]);
		expect(frame.rows.map(row => row.sequence)).toEqual([1, 2]);
		expect(frame.rows[0]).toEqual({
			sessionId: "alpha",
			sessionFile: path.join(path.resolve(sessionsRoot), "project", "alpha.jsonl"),
			bootId: "boot-a",
			state: "working",
			stateSince: 1_000,
			source: "owner-start",
			sequence: 1,
		});
		expect(frame.hasMore).toBe(false);
		expect(frame.cursor.root).toBe(path.resolve(sessionsRoot));
		expect(frame.cursor.sequence).toBe(2);
		expect(frame.cursor.epoch).toBeGreaterThan(0);
	});

	it("answers a consumed cursor with only newer transitions and reports when it has drained", () => {
		recordNativeLifecycle(fact("alpha", { source: "owner-start", state: "working", stateSince: 1_000 }));
		recordNativeLifecycle(fact("beta", { source: "owner-start", state: "idle", stateSince: 1_500 }));
		const cold = readNativeLifecycle(sessionsRoot);

		recordNativeLifecycle(fact("alpha", { source: "owner-settled", state: "idle", stateSince: 2_000 }));
		recordNativeLifecycle(fact("beta", { source: "owner-work", state: "working", stateSince: 3_000 }));

		const resumed = readNativeLifecycle(sessionsRoot, cold.cursor);
		expect(resumed.kind).toBe("events");
		expect(resumed.rows.map(row => [row.sessionId, row.state, row.sequence])).toEqual([
			["alpha", "idle", 3],
			["beta", "working", 4],
		]);
		expect(resumed.hasMore).toBe(false);

		const settled = readNativeLifecycle(sessionsRoot, resumed.cursor);
		expect(settled.kind).toBe("events");
		expect(settled.rows).toEqual([]);
		expect(settled.hasMore).toBe(false);
		expect(settled.cursor).toEqual(resumed.cursor);
	});

	it("resnapshots instead of trusting a cursor it cannot vouch for", () => {
		recordNativeLifecycle(fact("alpha"));
		recordNativeLifecycle(fact("elsewhere", { sessionFile: path.join(`${sessionsRoot}-other`, "elsewhere.jsonl") }));
		const cold = readNativeLifecycle(sessionsRoot);
		const root = path.resolve(sessionsRoot);
		const untrusted = [
			{ root: `${sessionsRoot}-other`, epoch: 0, sequence: 0 },
			{ root: "relative/root", epoch: 0, sequence: 0 },
			{ root, epoch: 1, sequence: cold.cursor.sequence },
			{ root, epoch: 0, sequence: cold.cursor.sequence + 5 },
			{ root, epoch: 0, sequence: -1 },
			{ root, epoch: 0 },
			{},
		];

		for (const cursor of untrusted) {
			const frame = readNativeLifecycle(sessionsRoot, cursor as unknown as NativeLifecycleCursor);
			expect(frame.kind).toBe("reset");
			expect(frame.rows.map(row => row.sessionId)).toEqual(["alpha"]);
			expect(frame.cursor).toEqual({ root, epoch: cold.cursor.epoch, sequence: 1 });
			expect(frame.hasMore).toBe(false);
		}
	});

	it("drains bounded batches by hasMore without waiting for a timer", () => {
		for (const id of ["a1", "a2", "a3", "a4"]) recordNativeLifecycle(fact(id, { state: "idle" }));
		const cold = readNativeLifecycle(sessionsRoot);
		expect(cold.rows).toHaveLength(4);
		for (const id of ["a1", "a2", "a3", "a4"]) {
			recordNativeLifecycle(fact(id, { state: "working", source: "owner-work", stateSince: 2_000 }));
		}

		const first = readNativeLifecycle(sessionsRoot, cold.cursor, { limit: 2 });
		expect(first.kind).toBe("events");
		expect(first.rows.map(row => row.sessionId)).toEqual(["a1", "a2"]);
		expect(first.hasMore).toBe(true);

		const second = readNativeLifecycle(sessionsRoot, first.cursor, { limit: 2 });
		expect(second.rows.map(row => row.sessionId)).toEqual(["a3", "a4"]);
		expect(second.hasMore).toBe(false);

		const drained = readNativeLifecycle(sessionsRoot, second.cursor, { limit: 2 });
		expect(drained.rows).toEqual([]);
		expect(drained.hasMore).toBe(false);
	});

	it("never refreshes a duplicate same-boot fact or moves a reader's cursor", () => {
		recordNativeLifecycle(fact("alpha", { state: "working", stateSince: 1_000 }));
		const cold = readNativeLifecycle(sessionsRoot);

		recordNativeLifecycle(fact("alpha", { state: "working", stateSince: 2_000, source: "owner-work" }));

		const after = readNativeLifecycle(sessionsRoot, cold.cursor);
		expect(after.kind).toBe("events");
		expect(after.rows).toEqual([]);
		expect(after.hasMore).toBe(false);
		expect(after.cursor).toEqual(cold.cursor);
		expect(readNativeLifecycle(sessionsRoot).rows).toEqual([
			{
				sessionId: "alpha",
				sessionFile: path.join(path.resolve(sessionsRoot), "alpha.jsonl"),
				bootId: "boot-a",
				state: "working",
				stateSince: 1_000,
				source: "owner-start",
				sequence: 1,
			},
		]);
	});

	it("resets instead of coalescing transitions a reader never saw", () => {
		recordNativeLifecycle(fact("alpha", { state: "idle", source: "owner-settled" }));
		const cold = readNativeLifecycle(sessionsRoot);

		recordNativeLifecycle(fact("alpha", { state: "working", source: "owner-work", stateSince: 2_000 }));
		recordNativeLifecycle(fact("alpha", { state: "idle", source: "owner-settled", stateSince: 3_000 }));

		const frame = readNativeLifecycle(sessionsRoot, cold.cursor);
		expect(frame.kind).toBe("reset");
		expect(frame.rows).toEqual([expect.objectContaining({ sessionId: "alpha", state: "idle", stateSince: 3_000 })]);
	});

	it("mints a store-local epoch so a cursor cannot survive a replaced index", () => {
		recordNativeLifecycle(fact("alpha"));
		const cold = readNativeLifecycle(sessionsRoot);
		expect(cold.cursor.epoch).toBeGreaterThan(0);
		expect(readNativeLifecycle(sessionsRoot).cursor.epoch).toBe(cold.cursor.epoch);

		closeSessionIndex();
		for (const suffix of ["", "-wal", "-shm"]) fs.rmSync(`${getHistoryDbPath()}${suffix}`, { force: true });
		recordNativeLifecycle(fact("beta"));

		const frame = readNativeLifecycle(sessionsRoot, cold.cursor);
		expect(frame.kind).toBe("reset");
		expect(frame.cursor.epoch).not.toBe(cold.cursor.epoch);
		expect(frame.rows.map(row => row.sessionId)).toEqual(["beta"]);
	});

	it("replaces the owning boot and ignores facts from a boot it superseded", () => {
		recordNativeLifecycle(fact("alpha", { bootId: "boot-a", state: "working", stateSince: 1_000 }));
		const cold = readNativeLifecycle(sessionsRoot);

		recordNativeLifecycle(
			fact("alpha", { bootId: "boot-b", state: "idle", source: "owner-start", stateSince: 5_000 }),
		);

		const replaced = readNativeLifecycle(sessionsRoot, cold.cursor);
		expect(replaced.kind).toBe("reset");
		expect(replaced.cursor.epoch).not.toBe(cold.cursor.epoch);
		expect(replaced.rows).toEqual([
			expect.objectContaining({
				sessionId: "alpha",
				bootId: "boot-b",
				state: "idle",
				source: "owner-start",
				stateSince: 5_000,
			}),
		]);

		recordNativeLifecycle(
			fact("alpha", { bootId: "boot-a", state: "sleeping", source: "owner-sleep", stateSince: 6_000 }),
		);

		expect(readNativeLifecycle(sessionsRoot).rows).toEqual([
			expect.objectContaining({ sessionId: "alpha", bootId: "boot-b", state: "idle", sequence: 2 }),
		]);
	});

	it("throws instead of reporting an empty index when history.db cannot be opened", () => {
		closeSessionIndex();
		const dbPath = getHistoryDbPath();
		for (const suffix of ["", "-wal", "-shm"]) fs.rmSync(`${dbPath}${suffix}`, { force: true, recursive: true });
		fs.mkdirSync(dbPath, { recursive: true });
		closeSessionIndex();

		expect(() => readNativeLifecycle(sessionsRoot)).toThrow(NativeLifecycleUnavailableError);
		expect(() => recordNativeLifecycle(fact("alpha"))).not.toThrow();
	});

	it("rejects a relative sessions root instead of resolving it blindly", () => {
		expect(() => readNativeLifecycle("sessions")).toThrow(NativeLifecycleUnavailableError);
	});

	it("signals only a committed change and carries no rows in the signal", () => {
		const signal = `${getHistoryDbPath()}.lifecycle-changed`;
		recordNativeLifecycle(fact("alpha"));
		expect(fs.existsSync(signal)).toBe(true);

		fs.rmSync(signal, { force: true });
		recordNativeLifecycle(fact("alpha", { source: "owner-work", stateSince: 9_000 }));
		expect(fs.existsSync(signal)).toBe(false);

		recordNativeLifecycle(fact("alpha", { state: "idle", source: "owner-settled", stateSince: 9_100 }));
		expect(fs.readFileSync(signal, "utf8")).toBe("");
	});

	it("keeps an owner that never gave an age without one", () => {
		recordNativeLifecycle(fact("alpha", { source: "owner-work", state: "working", stateSince: null }));

		expect(readNativeLifecycle(sessionsRoot).rows).toEqual([
			expect.objectContaining({ sessionId: "alpha", state: "working", source: "owner-work", stateSince: null }),
		]);
	});

	it("reports a readable but empty index as an empty snapshot", () => {
		const frame = readNativeLifecycle(sessionsRoot);
		expect(frame.kind).toBe("snapshot");
		expect(frame.rows).toEqual([]);
		expect(frame.cursor).toEqual({ root: path.resolve(sessionsRoot), epoch: frame.cursor.epoch, sequence: 0 });
		expect(frame.cursor.epoch).toBeGreaterThan(0);
	});
});
