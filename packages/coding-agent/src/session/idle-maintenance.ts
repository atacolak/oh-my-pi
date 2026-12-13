/**
 * Idle maintenance owned by one session: the idle recap and idle compaction that run once the
 * session has been quiet for a while and its owner does not hold them back.
 *
 * A completed run is recapped from its own `agent_end` snapshot, at once, because waiting for quiet
 * loses the recap whenever another run is already admitted: the episode id captured with the messages
 * addresses the write, so the next run neither cancels it nor receives it. The delayed recap remains for
 * sessions that open no episode (in-memory), armed once a stretch's run has unwound and nothing is
 * admitted, queued or scheduled. Idle compaction waits until no background job or delivery can wake the
 * session. New activity, compaction, a session transition or disposal invalidates everything captured
 * before it: timers, the settling check and an in-flight delayed recap, so a late reply can never be
 * announced.
 */
import type { AgentMessage } from "@oh-my-pi/pi-agent-core";
import { logger, prompt } from "@oh-my-pi/pi-utils";
import { combine } from "../config/registry";
import { cfgRecap } from "../modes/settings";
import idleRecapPrompt from "../prompts/system/recap-user.md" with { type: "text" };
import { nextActionableTask } from "../tools/todo";
import type { AgentSession } from "./agent-session";
import type { AgentSessionEvent } from "./agent-session-events";
import { evaluateIdleCompactionGate } from "./compaction";
import {
	cfgCompaction,
	cfgCompactionIdleEnabled,
	cfgCompactionIdleMethodOrder,
	cfgCompactionIdleThresholdTokens,
	cfgCompactionIdleTimeoutSeconds,
} from "./context-settings";
import { isSessionSettled, type SessionSettleState } from "./session-settle";

/** Probes the owner of the session supplies. Both are re-read whenever work could start. */
export interface IdleMaintenanceOptions {
	/** True while the owner does not want autonomous work (a draft being composed, the view left, startup unfinished). */
	isBlocked?: () => boolean;
	/** True while the owner has decided to start a turn it has not yet admitted (for example a scheduled goal continuation). */
	scheduledTurn?: () => boolean;
	/** Receives each nonblank recap reply, after it has been journaled to the history database. */
	onRecap?: (recap: string) => void;
}

/** The session surface idle maintenance reads and drives. */
export type IdleMaintenanceSession = SessionSettleState &
	Pick<
		AgentSession,
		| "settings"
		| "sessionManager"
		| "isCompacting"
		| "isSessionTransitioning"
		| "model"
		| "messages"
		| "subscribe"
		| "waitForRunEnd"
		| "waitForAdmittedSubmissions"
		| "getContextUsage"
		| "getGoalModeState"
		| "getTodoPhases"
		| "runIdleCompaction"
		| "promptCacheEntry"
		| "isSpotlightCompactionAvailable"
		| "runEphemeralTurn"
	>;

const RECAP_MIN_SECONDS = 1;
const RECAP_MAX_SECONDS = 3600;
/** Earlier chapter recaps the request carries: the trailing ones, oldest first. */
const PRIOR_RECAP_LIMIT = 5;

/** Only the idle-compaction inputs: unrelated `compaction.*` changes must not restart a deadline. */
const cfgIdleCompaction = combine({
	enabled: cfgCompactionIdleEnabled,
	methodOrder: cfgCompactionIdleMethodOrder,
	thresholdTokens: cfgCompactionIdleThresholdTokens,
	timeoutSeconds: cfgCompactionIdleTimeoutSeconds,
});

/** Work the current stretch of activity still owes; each flag drops once its work has been done. */
interface PendingStretch {
	recap: boolean;
	compaction: boolean;
	/** The `agent_end` snapshot: the run's own messages and the row it closed. */
	messages: readonly AgentMessage[];
	episodeId: string | null;
}

export class IdleMaintenance {
	readonly #session: IdleMaintenanceSession;
	readonly #options: IdleMaintenanceOptions;
	readonly #stops: Array<() => void>;
	/** Episode ids whose recap has been requested: an episode takes one, however often it settles. */
	readonly #recappedEpisodes = new Set<string>();
	/** Detached episode recaps: a later turn never cancels them, disposal does. */
	readonly #recapLifetime = new AbortController();
	#pending: PendingStretch | undefined;
	/** Bumped to supersede the settling check that will arm this stretch. */
	#check = 0;
	/** The recap request in flight; aborted when it is no longer wanted. */
	#recapRun: AbortController | undefined;
	#recapTimer: NodeJS.Timeout | undefined;
	#compactionTimer: NodeJS.Timeout | undefined;
	#disposed = false;

	constructor(session: IdleMaintenanceSession, options: IdleMaintenanceOptions) {
		this.#session = session;
		this.#options = options;
		this.#stops = [
			session.subscribe(event => this.#observe(event)),
			cfgRecap.listen(session.settings, () => this.refresh()),
			cfgIdleCompaction.listen(session.settings, () => this.refresh()),
		];
	}

	/**
	 * The owner's inputs may have changed (a setting, the blocker, a scheduled turn that went away): drop
	 * work that is no longer wanted and re-arm whatever the current stretch still owes, with a fresh delay.
	 */
	refresh(): void {
		if (this.#disposed || !this.#pending) return;
		if (this.#recapRun && !this.#recapWanted()) this.#cancelRecap();
		this.#schedule();
	}

	/**
	 * Supersede the current stretch: nothing captured before this call may arm, record or announce
	 * afterwards. Called on new activity, maintenance, at the start of every session transition and on disposal.
	 */
	invalidate(): void {
		this.#pending = undefined;
		this.#clearTimers();
		this.#check++;
		this.#cancelRecap();
	}

	dispose(): void {
		if (this.#disposed) return;
		this.#disposed = true;
		this.#recapLifetime.abort();
		this.invalidate();
		for (const stop of this.#stops.splice(0)) stop();
	}

	#observe(event: AgentSessionEvent): void {
		switch (event.type) {
			case "agent_start":
			case "agent_pause":
			case "auto_compaction_start":
			case "auto_compaction_end":
				this.invalidate();
				break;
			case "agent_end": {
				this.invalidate();
				const messages = [...event.messages];
				const episodeId = this.#session.sessionManager.episodeId;
				const generated = priorMessageWasGenerated(messages);
				const recapped = episodeId !== null && this.#recappedEpisodes.has(episodeId);
				// A completed episode is recapped at once instead of waiting for the session to go
				// quiet: the idle gate is exactly what starves a session whose next run is already
				// admitted, and the captured id keeps the reply on the row it describes.
				const completes =
					generated && !recapped && episodeId !== null && cfgRecap.get(this.#session.settings).enabled;
				this.#pending = {
					// Nothing generated to recap, or already recapped: this stretch owes none,
					// however its blockers change later.
					recap: generated && !recapped && !completes,
					compaction: true,
					messages,
					episodeId,
				};
				if (completes) this.#recapEpisode(episodeId);
				this.#schedule();
				break;
			}
		}
	}

	#clearTimers(): void {
		clearTimeout(this.#recapTimer);
		clearTimeout(this.#compactionTimer);
		this.#recapTimer = undefined;
		this.#compactionTimer = undefined;
	}

	#cancelRecap(): void {
		this.#recapRun?.abort();
		this.#recapRun = undefined;
	}

	/** Compaction or a session transition is under way, or the owner does not want autonomous work. */
	#isBlocked(): boolean {
		const session = this.#session;
		return this.#options.isBlocked?.() === true || session.isCompacting || session.isSessionTransitioning;
	}

	/** No run is open, live, admitted, queued or scheduled. */
	#isSettled(): boolean {
		return isSessionSettled(this.#session, this.#options.scheduledTurn);
	}

	#recapWanted(): boolean {
		return cfgRecap.get(this.#session.settings).enabled && !this.#isBlocked() && this.#isSettled();
	}

	#contextTokens(): number {
		return this.#session.getContextUsage()?.tokens ?? 0;
	}

	/**
	 * Restart the settling check for the current stretch, replacing any earlier one and the armed timers.
	 * The check is launched off the caller's stack: the run's `agent_end` is published while its own
	 * prompt is still admitted, so it must wait for the authoritative barriers before judging the session.
	 */
	#schedule(): void {
		this.#clearTimers();
		const check = ++this.#check;
		if (this.#disposed || !this.#pending) return;
		void this.#armWhenQuiet(() => this.#check === check).catch(error =>
			logger.warn("Idle maintenance check failed", { error: String(error) }),
		);
	}

	async #armWhenQuiet(isCurrent: () => boolean): Promise<void> {
		const session = this.#session;
		for (;;) {
			await session.waitForRunEnd();
			if (!isCurrent()) return;
			if (!session.hasAdmittedSubmission) break;
			await session.waitForAdmittedSubmissions();
			if (!isCurrent()) return;
		}
		if (this.#isBlocked() || !this.#isSettled()) return;
		this.#armRecap();
		this.#armCompaction();
	}

	/** Start the recap delay, if this quiet stretch still owes a recap. */
	#armRecap(): void {
		if (!this.#pending?.recap || this.#recapRun) return;
		const recap = cfgRecap.get(this.#session.settings);
		if (!recap.enabled) return;
		const seconds = Math.max(RECAP_MIN_SECONDS, Math.min(RECAP_MAX_SECONDS, recap.idleSeconds));
		this.#recapTimer = setTimeout(() => this.#onRecapDue(), seconds * 1000);
		this.#recapTimer.unref?.();
	}

	/**
	 * Start the idle compaction delay when the shared idle gate authorizes an
	 * immediate warm-prefix run. Prefix-free methods (`spotlight`, `shake`,
	 * `smolscan`, `snapcompact`) skip the idle timer and run on cold resumption.
	 */
	#armCompaction(): void {
		if (!this.#pending?.compaction) return;
		const decision = evaluateIdleCompactionGate({
			mode: "idle-timer",
			model: this.#session.model,
			settings: cfgCompaction.get(this.#session.settings),
			contextTokens: this.#contextTokens(),
			promptCacheEntry: this.#session.promptCacheEntry,
			spotlightAvailable: this.#session.isSpotlightCompactionAvailable(),
		});
		if (!decision.shouldRun || decision.mode !== "idle-timer") return;
		this.#compactionTimer = setTimeout(() => this.#onCompactionDue(), decision.delayMs);
		this.#compactionTimer.unref?.();
	}

	#onCompactionDue(): void {
		this.#compactionTimer = undefined;
		const pending = this.#pending;
		if (!pending?.compaction) return;
		// Blocked work stays owed: the owner's refresh re-arms it. Busy means the stretch is not over after all.
		if (this.#isBlocked()) return;
		if (!this.#isSettled()) {
			this.#schedule();
			return;
		}
		// Pruning or auth changes since arming may have moved the session out of the gate.
		const decision = evaluateIdleCompactionGate({
			mode: "idle-timer",
			model: this.#session.model,
			settings: cfgCompaction.get(this.#session.settings),
			contextTokens: this.#contextTokens(),
			promptCacheEntry: this.#session.promptCacheEntry,
			spotlightAvailable: this.#session.isSpotlightCompactionAvailable(),
		});
		if (!decision.shouldRun) return;
		this.#complete(pending, "compaction");
		this.#session
			.runIdleCompaction({ methods: decision.methods, trigger: "idle-timer" })
			.catch(error => logger.warn("Idle compaction failed", { error: String(error) }));
	}

	#onRecapDue(): void {
		this.#recapTimer = undefined;
		if (!this.#pending?.recap || this.#recapRun) return;
		if (this.#isBlocked()) return;
		if (!this.#isSettled()) {
			this.#schedule();
			return;
		}
		void this.#runRecap();
	}

	/**
	 * Generate the recap with an ephemeral side-channel turn over the current conversation, journal it to
	 * history.db (`session_recaps`), then hand it to the owner's `onRecap`. Live goal/title and the active todo
	 * task anchor the request because the snapshot only carries conversation history. Quiet and unblocked state is
	 * re-read when the reply lands, so a reply for a stretch that has since ended is never announced.
	 */
	async #runRecap(): Promise<void> {
		const pending = this.#pending;
		const session = this.#session;
		if (!pending) return;
		const run = new AbortController();
		this.#recapRun = run;
		try {
			if (!session.model || !priorMessageWasGenerated(pending.messages)) {
				this.#complete(pending, "recap");
				return;
			}
			const promptText = this.#recapPromptText(pending.episodeId);
			const { replyText } = await session.runEphemeralTurn({ promptText, purpose: "recap", signal: run.signal });
			if (this.#recapRun !== run || run.signal.aborted) return;
			if (this.#isBlocked()) return;
			if (!this.#isSettled()) {
				this.#recapRun = undefined;
				this.#schedule();
				return;
			}
			this.#complete(pending, "recap");
			if (!replyText.trim()) return;
			if (pending.episodeId !== null && !session.sessionManager.recordEpisodeRecap(pending.episodeId, replyText)) {
				return;
			}
			this.#options.onRecap?.(replyText);
		} catch (error) {
			if (run.signal.aborted) return;
			this.#complete(pending, "recap");
			logger.debug("Idle recap turn failed", { error: String(error) });
		} finally {
			if (this.#recapRun === run) this.#recapRun = undefined;
		}
	}

	/** One kind of work is done. A stretch that owes nothing more is dropped, so later refreshes cost nothing. */
	#complete(pending: PendingStretch, work: "recap" | "compaction"): void {
		pending[work] = false;
		if (pending.recap || pending.compaction || this.#pending !== pending) return;
		this.#pending = undefined;
		this.#check++;
	}

	/**
	 * The recap request: the chapter and active task anchor it, and the chapter's own earlier
	 * recaps keep it from restating what is already logged. A new chapter shares no title with
	 * the one before it, so it starts with no earlier lines.
	 */
	#recapPromptText(episodeId: string | null): string {
		const chapter = this.#chapterTitle(episodeId);
		return prompt.render(idleRecapPrompt, {
			goal: chapter,
			priorRecaps: chapter ? this.#session.sessionManager.listChapterRecapLines(chapter, PRIOR_RECAP_LIMIT) : "",
			task: nextActionableTask(this.#session.getTodoPhases())?.content ?? "",
		});
	}

	/**
	 * The chapter this run belongs to, read back from the episode row it closed so the request can
	 * never key on a label the row was not opened under. A goal-mode objective is not a chapter:
	 * it differs from the title the row carries, and a key that disagrees with the row silently
	 * reads no earlier recaps at all. A session with no indexed row (in-memory) falls back to the
	 * live title, which is what a row would have carried.
	 */
	#chapterTitle(episodeId: string | null): string {
		const indexed = episodeId ? this.#session.sessionManager.episodeChapterTitle(episodeId) : null;
		return (indexed ?? this.#session.sessionManager.getSessionName() ?? "").trim();
	}

	/**
	 * Record one completed episode's recap without waiting for the session to go quiet. The episode id
	 * captured at `agent_end` addresses the write, so a run started afterwards neither cancels it nor
	 * receives it. A request that fails is not retried: one episode costs at most one side turn.
	 */
	#recapEpisode(episodeId: string): void {
		this.#recappedEpisodes.add(episodeId);
		void this.#runEpisodeRecap(episodeId).catch(error =>
			logger.debug("Episode recap turn failed", { error: String(error) }),
		);
	}

	async #runEpisodeRecap(episodeId: string): Promise<void> {
		const session = this.#session;
		if (!session.model) return;
		const promptText = this.#recapPromptText(episodeId);
		const { replyText } = await session.runEphemeralTurn({
			promptText,
			purpose: "recap",
			signal: this.#recapLifetime.signal,
		});
		if (this.#disposed || !replyText.trim()) return;
		if (!session.sessionManager.recordEpisodeRecap(episodeId, replyText)) return;
		// Announce only while the owner still points at this session and is not composing; the
		// recorded recap is available either way.
		if (this.#isBlocked()) return;
		this.#options.onRecap?.(replyText);
	}
}

/**
 * Prior message is the last message of `messages`.
 * Generated means that message is an assistant message whose content has
 * non-empty text, non-empty thinking, or a tool call. stopReason is not a
 * veto: an aborted or errored turn that already produced that output still
 * recaps. An empty `messages` array is not generated, and this does not
 * fall back to an older session tail.
 */
function priorMessageWasGenerated(messages: readonly AgentMessage[]): boolean {
	const last = messages.at(-1);
	if (last?.role !== "assistant") return false;
	return last.content.some(block => {
		if (block.type === "text") return block.text.length > 0;
		if (block.type === "thinking") return block.thinking.length > 0;
		return block.type === "toolCall";
	});
}
