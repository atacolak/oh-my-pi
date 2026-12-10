/**
 * Session quiescence for RPC mode: separates "the agent yielded" (a terminal
 * `agent_end`) from "the session is done" (nothing live, queued, or running in
 * the background that could inject a message and wake it again).
 */
import { logger } from "@oh-my-pi/pi-utils";
import type { AgentSessionEvent } from "../../session/agent-session";
import type { NativeLifecycleTransitions } from "../../session/native-lifecycle-owner";
import { isSessionSettled, type SessionSettleHost, waitForSessionSettlement } from "../../session/session-settle";
import type { RpcSessionSettledFrame } from "./rpc-types";

/**
 * Reports a turn the host side has decided to start but not yet admitted (for
 * example a scheduled goal continuation). Such a session is not settled.
 */
export type RpcScheduledTurnProbe = () => boolean;

/**
 * A scheduled-turn probe whose every "not settled" answer marks `watcher` active,
 * so a stretch reported busy only because of a pending host-scheduled turn still
 * ends with `session_settled` even if that turn is later abandoned.
 */
export function watchedScheduledTurnProbe(
	pending: () => boolean,
	watcher: () => Pick<RpcSessionSettleWatcher, "markActive"> | undefined,
): RpcScheduledTurnProbe {
	return () => {
		const isPending = pending();
		if (isPending) watcher()?.markActive();
		return isPending;
	};
}

async function nextMacrotask(): Promise<void> {
	const { promise, resolve } = Promise.withResolvers<void>();
	setImmediate(resolve);
	await promise;
}

/**
 * Lifecycle ends of a settle stretch. `heldWork` reports accepted host input
 * the settle predicate cannot see (it prepares before admission): while it is
 * true the owner is still working and no idle edge is certified.
 */
export interface RpcSessionSettleLifecycle {
	edges: NativeLifecycleTransitions;
	heldWork?: () => boolean;
}

/**
 * Emits `session_settled` once per stretch of agent activity, after the final
 * run yields and background work that could wake the session has drained.
 * Re-checks on every terminal `agent_end` and after session transitions.
 */
export class RpcSessionSettleWatcher {
	/** Agent activity since the last `session_settled`. */
	#active = false;
	/** Lifecycle stretch still open: an idle edge is owed once nothing is held. */
	#lifecycleActive = false;
	#checking = false;
	#recheck = false;
	readonly #session: SessionSettleHost;
	readonly #output: (frame: RpcSessionSettledFrame) => void;
	readonly #scheduledTurn: RpcScheduledTurnProbe | undefined;
	readonly #lifecycle: RpcSessionSettleLifecycle | undefined;

	constructor(
		session: SessionSettleHost,
		output: (frame: RpcSessionSettledFrame) => void,
		scheduledTurn?: RpcScheduledTurnProbe,
		lifecycle?: RpcSessionSettleLifecycle,
	) {
		this.#session = session;
		this.#output = output;
		this.#scheduledTurn = scheduledTurn;
		this.#lifecycle = lifecycle;
	}

	observe(event: AgentSessionEvent): void {
		if (event.type === "agent_start") {
			if (!this.#active) this.#lifecycle?.edges.work();
			this.#active = true;
			this.#lifecycleActive = true;
		} else if (event.type === "agent_end" && event.isTerminal !== false) void this.check();
	}

	/**
	 * Record activity that no `agent_start` announces (for example a reported pending
	 * goal turn), so the stretch it opens still ends with `session_settled`.
	 */
	markActive(): void {
		this.#lifecycle?.edges.work();
		this.#active = true;
		this.#lifecycleActive = true;
	}

	/**
	 * Settle the current stretch of activity if the session is quiet, waiting out
	 * background work that will wake it. A live run is left alone: its own
	 * terminal `agent_end` triggers the next check.
	 */
	async check(): Promise<void> {
		if (this.#checking) {
			this.#recheck = true;
			return;
		}
		this.#checking = true;
		try {
			do {
				this.#recheck = false;
				// Two hops: prompt_result frames for this yield are written one macrotask
				// after it, and session_settled must follow them.
				await nextMacrotask();
				await nextMacrotask();
				if (this.#active) {
					await waitForSessionSettlement(this.#session, {
						isCurrent: () => this.#active,
						scheduledTurn: this.#scheduledTurn,
					});
				}
			} while (this.#recheck);
			if (!isSessionSettled(this.#session, this.#scheduledTurn)) return;
			// The wire frame keeps its one-per-stretch contract; the lifecycle idle edge is
			// withheld while the transport still holds input that could start another run.
			const emitFrame = this.#active;
			this.#active = false;
			if (emitFrame) this.#output({ type: "session_settled" });
			if (!this.#lifecycleActive || this.#lifecycle?.heldWork?.() === true) return;
			this.#lifecycleActive = false;
			this.#lifecycle?.edges.settled();
		} catch (error) {
			this.#lifecycle?.edges.unavailable();
			logger.warn("RPC session settle check failed", { error: String(error) });
		} finally {
			this.#checking = false;
		}
	}
}
