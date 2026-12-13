/**
 * Historical lifecycle facts for the native owner of one session journal.
 *
 * This recorder is owned by the process that holds the session's lease and
 * reports only what that owner actually observed: its bare start (with no
 * invented onset), work the session admitted, quiescence the shared settle
 * predicate certified, and release it committed. A fact is a historical
 * observation, never a liveness claim or control authority, and no RPC client
 * or viewer participates in producing it.
 */
import * as path from "node:path";
import { readRuntimeBootIdentity } from "../launch/runtime-generation";
import {
	type NativeLifecycleFact,
	type NativeLifecycleSource,
	type NativeLifecycleState,
	recordNativeLifecycle,
} from "./session-index";

/** Exact incarnation a lifecycle fact may describe. */
export interface NativeLifecycleTarget {
	readonly sessionId: string;
	readonly sessionFile: string;
	readonly bootId: string;
}

/** Session surface that proves this process owns the canonical journal. */
export interface NativeLifecycleSession {
	readonly sessionManager: {
		getSessionId(): string;
		getCanonicalSessionFile(): string | undefined;
		hasSessionOwnership(): boolean;
	};
}

/** Transition edges a settle watcher reports straight through. */
export interface NativeLifecycleTransitions {
	work(): void;
	settled(): void;
	unavailable(): void;
}

export interface NativeLifecycleOwnerOptions {
	session: NativeLifecycleSession;
	/** Index write seam; the real writer is used unless a test supplies another sink. */
	record?: (fact: NativeLifecycleFact) => void;
	now?: () => number;
	/** Process boot identity; certification fails once it stops matching this value. */
	bootId?: () => string;
}

function sameTarget(left: NativeLifecycleTarget, right: NativeLifecycleTarget): boolean {
	return left.sessionId === right.sessionId && left.sessionFile === right.sessionFile && left.bootId === right.bootId;
}

export class NativeLifecycleOwner implements NativeLifecycleTransitions {
	readonly #session: NativeLifecycleSession;
	readonly #record: (fact: NativeLifecycleFact) => void;
	readonly #now: () => number;
	readonly #boot: () => string;
	readonly #bootId: string;
	#target: NativeLifecycleTarget | undefined;
	#last: { target: NativeLifecycleTarget; state: NativeLifecycleState; source: NativeLifecycleSource } | undefined;
	#released = false;

	constructor(options: NativeLifecycleOwnerOptions) {
		this.#session = options.session;
		this.#record = options.record ?? recordNativeLifecycle;
		this.#now = options.now ?? Date.now;
		this.#boot = options.bootId ?? (() => readRuntimeBootIdentity().bootId);
		this.#bootId = this.#boot();
	}

	/**
	 * The target this owner may describe: exact UUID, canonical absolute journal
	 * and its own boot, with a live lease. Ephemeral owners, owners without a
	 * lease, and a process whose boot stopped matching certify nothing.
	 */
	target(): NativeLifecycleTarget | undefined {
		const bootId = this.#boot();
		if (bootId !== this.#bootId) return undefined;
		const manager = this.#session.sessionManager;
		if (!manager.hasSessionOwnership()) return undefined;
		const sessionId = manager.getSessionId();
		if (sessionId.length === 0) return undefined;
		const sessionFile = manager.getCanonicalSessionFile();
		if (!sessionFile || !path.isAbsolute(sessionFile)) return undefined;
		return { sessionId, sessionFile, bootId };
	}

	/** The owner exists: its state onset is unknown, so no timestamp is invented. */
	start(): void {
		this.#emit("idle", "owner-start", null, true);
	}

	/** The session admitted work. */
	work(): void {
		this.#emit("working", "owner-work", this.#now());
	}

	/** The shared settle predicate certified quiescence. */
	settled(): void {
		this.#emit("idle", "owner-settled", this.#now());
	}

	/** The owner committed to release the session by sleeping. */
	sleeping(): void {
		this.#emit("sleeping", "owner-sleep", this.#now());
	}

	/** The owner committed to stopping. */
	stopped(): void {
		this.#emit("stopped", "owner-stop", this.#now());
	}

	/** The owner cannot certify its state; the onset stays unknown. */
	unavailable(): void {
		this.#emit("unknown", "owner-unavailable", null);
	}

	#emit(state: NativeLifecycleState, source: NativeLifecycleSource, stateSince: number | null, fresh = false): void {
		if (this.#released) return;
		const target = this.target();
		if (!target) return;
		if (fresh) {
			if (this.#target && sameTarget(this.#target, target)) return;
		} else if (this.#target === undefined || this.#target.sessionId !== target.sessionId) {
			this.#write(target, "idle", "owner-start", null);
		}
		const last = this.#last;
		if (last && sameTarget(last.target, target) && last.state === state && last.source === source) {
			this.#target = target;
			return;
		}
		this.#write(target, state, source, stateSince);
	}

	#write(
		target: NativeLifecycleTarget,
		state: NativeLifecycleState,
		source: NativeLifecycleSource,
		stateSince: number | null,
	): void {
		this.#target = target;
		this.#last = { target, state, source };
		if (state === "sleeping" || state === "stopped") this.#released = true;
		this.#record({ ...target, state, stateSince, source });
	}
}
