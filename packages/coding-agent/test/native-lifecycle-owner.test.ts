import { describe, expect, it } from "bun:test";
import { readRuntimeBootIdentity } from "@oh-my-pi/pi-coding-agent/launch/runtime-generation";
import {
	NativeLifecycleOwner,
	type NativeLifecycleSession,
} from "@oh-my-pi/pi-coding-agent/session/native-lifecycle-owner";
import type { NativeLifecycleFact } from "@oh-my-pi/pi-coding-agent/session/session-index";

const BOOT_ID = readRuntimeBootIdentity().bootId;
const SESSION_FILE = "/tmp/omp-lifecycle/session-a.jsonl";

interface Fixture {
	owner: NativeLifecycleOwner;
	facts: NativeLifecycleFact[];
	session: { sessionId: string; sessionFile: string | undefined; owned: boolean };
	setSession: (next: Partial<Fixture["session"]>) => void;
	setBoot: (value: string) => void;
}

function createOwner(initial: Partial<Fixture["session"]> = {}, bootId = BOOT_ID): Fixture {
	const state: Fixture["session"] = {
		sessionId: "session-a",
		sessionFile: SESSION_FILE,
		owned: true,
		...initial,
	};
	let boot = bootId;
	const facts: NativeLifecycleFact[] = [];
	const session: NativeLifecycleSession = {
		sessionManager: {
			getSessionId: () => state.sessionId,
			getCanonicalSessionFile: () => state.sessionFile,
			hasSessionOwnership: () => state.owned,
		},
	};
	const owner = new NativeLifecycleOwner({
		session,
		record: fact => facts.push(fact),
		now: () => 1_700_000_000_000,
		bootId: () => boot,
	});
	return {
		owner,
		facts,
		session: state,
		setSession: next => Object.assign(state, next),
		setBoot: value => {
			boot = value;
		},
	};
}

describe("NativeLifecycleOwner", () => {
	it("records a cold owner start for the exact canonical target with no certified onset", () => {
		const { owner, facts } = createOwner();

		owner.start();

		expect(facts).toEqual([
			{
				sessionId: "session-a",
				sessionFile: SESSION_FILE,
				bootId: BOOT_ID,
				state: "idle",
				stateSince: null,
				source: "owner-start",
			},
		]);
	});

	it("records real work and settlement onsets and never repeats one edge in the same owner", () => {
		const { owner, facts } = createOwner();
		owner.start();

		owner.work();
		owner.work();
		owner.settled();
		owner.settled();

		expect(facts.map(fact => [fact.state, fact.source, fact.stateSince])).toEqual([
			["idle", "owner-start", null],
			["working", "owner-work", 1_700_000_000_000],
			["idle", "owner-settled", 1_700_000_000_000],
		]);
	});

	it("skips owners that hold no lease, no canonical journal, or a relative journal path", () => {
		for (const initial of [
			{ owned: false },
			{ sessionFile: undefined },
			{ sessionFile: "relative/session.jsonl" },
			{ sessionId: "" },
		]) {
			const { owner, facts } = createOwner(initial);
			owner.start();
			owner.work();
			owner.settled();
			owner.sleeping();
			owner.stopped();
			expect(facts).toEqual([]);
		}
	});

	it("stops writing once the owner records a committed sleep or stop", () => {
		for (const release of ["sleeping", "stopped"] as const) {
			const { owner, facts } = createOwner();
			owner.start();
			owner.work();
			owner[release]();
			owner.work();
			owner.settled();
			owner.stopped();

			expect(facts.map(fact => [fact.state, fact.source])).toEqual([
				["idle", "owner-start"],
				["working", "owner-work"],
				[release === "sleeping" ? "sleeping" : "stopped", release === "sleeping" ? "owner-sleep" : "owner-stop"],
			]);
		}
	});

	it("re-certifies a switched session before its next edge and never writes the previous target", () => {
		const { owner, facts, setSession } = createOwner();
		owner.start();

		setSession({ sessionId: "session-b", sessionFile: "/tmp/omp-lifecycle/session-b.jsonl" });
		owner.work();

		expect(facts).toEqual([
			{
				sessionId: "session-a",
				sessionFile: SESSION_FILE,
				bootId: BOOT_ID,
				state: "idle",
				stateSince: null,
				source: "owner-start",
			},
			{
				sessionId: "session-b",
				sessionFile: "/tmp/omp-lifecycle/session-b.jsonl",
				bootId: BOOT_ID,
				state: "idle",
				stateSince: null,
				source: "owner-start",
			},
			{
				sessionId: "session-b",
				sessionFile: "/tmp/omp-lifecycle/session-b.jsonl",
				bootId: BOOT_ID,
				state: "working",
				stateSince: 1_700_000_000_000,
				source: "owner-work",
			},
		]);
	});

	it("writes nothing when the owner is a previous boot rather than this process", () => {
		const { owner, facts, setBoot } = createOwner();
		owner.start();
		setBoot("another-boot");

		owner.work();
		owner.settled();
		owner.sleeping();
		owner.stopped();

		expect(facts.map(fact => fact.source)).toEqual(["owner-start"]);
	});

	it("reports an uncertified state as unknown with no invented onset", () => {
		const { owner, facts } = createOwner();
		owner.start();
		owner.work();

		owner.unavailable();
		owner.settled();

		expect(facts.map(fact => [fact.state, fact.source, fact.stateSince])).toEqual([
			["idle", "owner-start", null],
			["working", "owner-work", 1_700_000_000_000],
			["unknown", "owner-unavailable", null],
			["idle", "owner-settled", 1_700_000_000_000],
		]);
	});
});
