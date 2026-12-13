import { logger, prompt } from "@oh-my-pi/pi-utils";
import { getAgentDir } from "@oh-my-pi/pi-utils/dirs";
import { shortenPath } from "../utils/render-utils";
import { memoryNoticeErrorText } from "../memory-backend/messages";
import {
	findPersistedRecall,
	MEMORY_RECALL_CONTEXT_MESSAGE_TYPE,
	MEMORY_RECALL_EVIDENCE_ENTRY_TYPE,
	persistRecall,
	type RecalledMemory,
} from "../memory-backend/recall-entry";
import type { MemoryPromptPreparation } from "../memory-backend/types";
import memoriesTemplate from "../prompts/system/hindsight-memories.md" with { type: "text" };
import type { AgentSession, AgentSessionEvent } from "../session/agent-session";
import { type BankScope, ensureBankExists, type HindsightBankSet } from "./bank";
import {
	HindsightRecallDecision,
	type HindsightClientApi,
	RECALL_SCORE_FLOOR,
	RECALL_SCORE_FLOOR_RATIO,
	type UpdateMode,
} from "./client";
import type { HindsightConfig } from "./config";
import {
	composeRecallQuery,
	formatMemories,
	hasSubstantiveContent,
	HINDSIGHT_RECALL_MAX_QUERY_TOKENS,
	type HindsightMessage,
	prepareRetentionTranscript,
	recallMemoryKey,
	sliceLastTurnsByUserBoundary,
	stripMemoryTags,
	truncateRecallQuery,
} from "./content";
import {
	ensureMentalModels,
	MENTAL_MODEL_FIRST_TURN_DEADLINE_MS,
	resolveSeedsForScope,
	tryLoadMentalModelsBlock,
} from "./mental-models";
import { loadRecallCandidates, packByTokens, type RecallCandidatePool } from "./sweep";
import {
	describeRecallCoverage,
	freezeRecallDecision,
	type RecallCoverage,
	type RecallDecisionTrace,
	recallCoverageView,
} from "./recall-coverage";
import {
	type DrainResult,
	HindsightOutbox,
	mergeRetainWriteTags,
	type RetainInput,
	type TranscriptReceipt,
	type TranscriptRetain,
} from "./outbox";
import { countRetainableUserTurns, extractMessages } from "./transcript";

/** `notice` source of Hindsight recall/retain failures; print mode writes these to stderr. */
export const HINDSIGHT_NOTICE_SOURCE = "Hindsight";

const RETAIN_FLUSH_BATCH_SIZE = 16;
const RETAIN_FLUSH_INTERVAL_MS = 5_000;
const RETAIN_RETRY_MAX_MS = 30 * 60 * 1000;
const MENTAL_MODEL_LOAD_TIMED_OUT = Symbol("mental-model-load-timed-out");
/** A prompt this short is an acknowledgement, not a question worth asking the bank. */
const TRIVIAL_ACK_MAX_CHARS = 12;
const TRIVIAL_ACK_MAX_WORDS = 3;

/** A compaction that rewrote the transcript, so the next turn asks its question of a new segment. */
function isCommittedCompaction(event: AgentSessionEvent): boolean {
	if (event.type !== "auto_compaction_end" && event.type !== "manual_compaction_end") return false;
	return event.result !== undefined && !event.aborted && !event.skipped;
}

interface RecallOutcome {
	context: string | null;
	ok: boolean;
	/** Memories this block carries, in the order the model will read them. */
	delivered: RecalledMemory[];
	details?: RecallCoverage;
	decisions?: RecallDecisionTrace[];
}

export interface HindsightConversationTrackingSnapshot {
	lastRetainedTurn: number;
	closeRetainBaselineTurns: number;
	recallDelivered: boolean;
	recallRefreshRequested: boolean;
	recalledMemoryIds: string[];
	lastRetainedMessageIndex: number;
	cachedTranscript: string;
	lastRetainedPrefixKey: string;
	loadedMessageCount: number;
	loadedPrefixKey: string;
}
/**
 * What a subagent alias reads from its parent state: the routing it copies and the
 * snippets the developer prompt shows. A subagent worker holds a remote implementation
 * whose client and bank set are main's live ones.
 */
export interface HindsightSessionStateApi {
	readonly client: HindsightClientApi;
	readonly bankId: string;
	/** Fully resolved deterministic scope tags (no write-only provenance). */
	readonly resolvedTags?: string[];
	readonly retainTags?: string[];
	readonly recallTags?: string[];
	readonly recallTagsMatch?: "any" | "all" | "any_strict" | "all_strict";
	/** Exact deterministic observation consolidation scopes. */
	readonly observationScopes?: string[][];
	readonly config: HindsightConfig;
	readonly banksSet: HindsightBankSet;
	readonly lastRecallSnippet?: string;
	readonly lastRecallCoverage?: RecallCoverage;
	readonly mentalModelsSnippet?: string;
	/** Live primary this state aliases; absent on a primary. */
	readonly aliasOf?: HindsightSessionStateApi;
}

export interface HindsightSessionStateOptions {
	agentDir?: string;
	/** Session id used for retain-queue metadata. */
	sessionId: string;
	client: HindsightClientApi;
	bankId: string;
	/** Fully resolved deterministic scope tags (no write-only provenance). */
	resolvedTags?: string[];
	/** Tags on project-scoped retains (transcripts and tool writes) — non-empty in per-project-tagged mode. Global tool writes omit them; provenance is merged only at write time. */
	retainTags?: string[];
	/**
	 * Write-only provenance tags (actor/role) merged into every retain. Never
	 * applied to recall filters or observation scopes, so provenance cannot
	 * narrow what this session can recall.
	 */
	provenanceTags?: string[] | (() => string[]);
	/** Tag filter applied to every recall/reflect — non-empty in per-project-tagged mode. */
	recallTags?: string[];
	recallTagsMatch?: "any" | "all" | "any_strict" | "all_strict";
	/** Exact deterministic observation consolidation scopes applied to every retain. */
	observationScopes?: string[][];
	config: HindsightConfig;
	session: AgentSession;
	banksSet: HindsightBankSet;
	lastRetainedTurn?: number;
	/** A recall was already delivered for the transcript this state belongs to. */
	recallDelivered?: boolean;
	/** Target-generation alias for {@link recallDelivered}. */
	hasRecalledForFirstTurn?: boolean;
	/** User turns loaded before this process added new activity. */
	closeRetainBaselineTurns?: number;
	/** Retainable messages present at delayed-startup baseline capture. */
	loadedMessageCount?: number;
	/**
	 * Resolves the session episode that backs recall links. Absent unless the
	 * episode substrate is composed into this runtime; a state without it stamps
	 * no `episode_id` and renders no `ep:` footer, never a guessed one.
	 */
	episodeIdFor?: (sessionId: string) => string | null;
	/**
	 * When set, this entry is a subagent alias that reuses the parent's bank,
	 * scope, config, client, and banksSet. Aliases skip auto-recall and
	 * auto-retain — those run on the parent only — but the recall/retain/reflect
	 * tools resolve via the alias so they persist to the same bank as the parent.
	 */
	aliasOf?: HindsightSessionStateApi;
}

/**
 * Debounced delivery of tool-initiated `retain` calls owned by one Hindsight
 * session state. Items are persisted in the {@link HindsightOutbox} before
 * `enqueue` resolves; flushes deliver every pending event for the banks this
 * state wrote to and for the live destination, including ones earlier processes
 * left behind, so a rebuild cannot strand or reroute a queued memory.
 *
 * Auto-retain (`HindsightSessionState.retainSession`) is intentionally not
 * routed through this queue — it submits a full transcript as one large item
 * and waits for server-side processing (`async: false`) so the local cursor
 * only advances after that retain is durable.
 */
export class HindsightRetainQueue {
	readonly #state: HindsightSessionState;
	readonly #agentDir: string;
	/** One outbox per bank this queue has written to, so a rebuild cannot reroute queued memories. */
	readonly #outboxes = new Map<string, HindsightOutbox>();
	#timer?: NodeJS.Timeout;
	/** The in-flight drain; resolves `true` when it ended without a retryable failure or contention. */
	#flushing?: Promise<boolean>;
	#closed = false;
	/** Events this queue published since its last drain started. */
	#pending = 0;
	/** Consecutive drains stopped by a retryable failure; drives the retry backoff. */
	#failures = 0;

	constructor(state: HindsightSessionState, agentDir: string) {
		this.#state = state;
		this.#agentDir = agentDir;
	}

	/** Created on first use: states that never retain touch no disk. */
	#outboxFor(apiUrl: string, bankId: string): HindsightOutbox {
		const key = `${apiUrl}\u0000${bankId}`;
		const cached = this.#outboxes.get(key);
		if (cached) return cached;
		const state = this.#state;
		const outbox = new HindsightOutbox({
			agentDir: this.#agentDir,
			apiUrl,
			bankId,
			apiToken: state.config.hindsightApiToken,
			client: state.client,
			ensureBank: () => ensureBankExists(state.client, bankId, state.config, state.banksSet),
		});
		this.#outboxes.set(key, outbox);
		return outbox;
	}

	#getOutbox(): HindsightOutbox {
		return this.#outboxFor(this.#state.config.hindsightApiUrl!, this.#state.bankId);
	}

	/** Resolves once every item is durable; rejects, queueing nothing, when it cannot be. */
	async enqueue(toolCallId: string, items: RetainInput[]): Promise<void> {
		if (this.#closed) {
			throw new Error("Hindsight retain queue is closed.");
		}
		// A recalled block is context the model was given, not something it learned.
		// Storing it would let the next recall retrieve and re-deliver the block.
		const clean: RetainInput[] = [];
		for (const item of items) {
			const stripped = stripMemoryTags(item.content).trim();
			if (!hasSubstantiveContent(stripped)) continue;
			clean.push({ ...item, content: stripped });
		}
		if (clean.length === 0) return;
		const state = this.#state;
		if (clean.some(item => item.scope === "global")) state.assertGlobalRetainAvailable();
		// Keep scope and provenance separate until the outbox decides each item's
		// scope: globals drop project tags but retain this writer's provenance.
		// The destination is fixed at enqueue time: a later bank rebuild must neither
		// reroute this memory nor strand it behind the old routing.
		this.#pending += await this.#outboxFor(state.config.hindsightApiUrl!, state.bankId).enqueue(
			{
				sessionId: state.sessionId,
				toolCallId,
				context: state.config.retainContext,
				tags: state.retainTags,
				provenanceTags: state.provenanceTags,
				metadata: state.buildRetainMetadata(),
				strategy: state.config.retainStrategy || undefined,
				observationScopes: state.observationScopes,
			},
			clean,
		);
		if (this.#pending >= RETAIN_FLUSH_BATCH_SIZE) {
			void this.flush();
			return;
		}
		this.#schedule(RETAIN_FLUSH_INTERVAL_MS);
	}

	/**
	 * Persists a remaining-turn transcript before its direct send, replacing a pending
	 * snapshot of the same document. Deliberately not gated on {@link dispose}: the final
	 * retain runs on a disposed state (see `hindsight-auto-retain.test.ts`). Not counted in
	 * {@link #pending}: the direct send owns delivery, and a snapshot it leaves behind (aborted
	 * at the shutdown deadline) waits for the next start's drain, so a flush already in
	 * flight must not re-drain it alongside that send.
	 */
	persistTranscript(retain: TranscriptRetain): Promise<TranscriptReceipt> {
		return this.#getOutbox().enqueueTranscript(retain);
	}

	/** Drops the durable copy of a transcript its direct send delivered, unless a newer snapshot replaced it. */
	discardTranscript(receipt: TranscriptReceipt): Promise<void> {
		return this.#getOutbox().discard(receipt);
	}

	/** Drops any pending snapshot of a document a direct send just replaced with the live transcript. */
	discardDocument(sessionId: string, documentId: string): Promise<void> {
		return this.#getOutbox().discardDocument(sessionId, documentId);
	}

	/** Runs a direct send that supersedes a pending snapshot apart from this process's drains of the destination. */
	deliverExclusively<T>(deliver: () => Promise<T>): Promise<T> {
		return this.#getOutbox().deliverExclusively(deliver);
	}

	#schedule(delay: number): void {
		if (!this.#closed && !this.#timer) {
			this.#timer = setTimeout(() => {
				this.#timer = undefined;
				void this.flush();
			}, delay);
			// Don't pin the event loop alive just for a pending retain flush.
			this.#timer.unref?.();
		}
	}

	async flush(): Promise<void> {
		if (this.#timer) {
			clearTimeout(this.#timer);
			this.#timer = undefined;
		}

		if (this.#flushing) {
			// Coalesce: wait for the in-flight drain and any re-drain its owner starts, then
			// drain anything that landed after them so we don't strand items.
			let drained = true;
			while (this.#flushing) drained = await this.#flushing;
			if (drained && this.#pending > 0) await this.flush();
			return;
		}

		this.#pending = 0;
		this.#flushing = this.#drain();
		let drained: boolean;
		try {
			drained = await this.#flushing;
		} finally {
			this.#flushing = undefined;
		}
		// An event published after this drain took its outbox snapshot missed it. Drain it now
		// instead of waiting for another caller to flush, unless the drain failed or met
		// contention: the retry it scheduled picks the event up without bypassing its backoff.
		if (drained && this.#pending > 0) await this.flush();
	}

	/** Returns whether the drain ended without a retryable failure or contention; otherwise it scheduled a retry. */
	async #drain(): Promise<boolean> {
		const notice = (message: string) => this.#state.session.emitNotice("warning", message, HINDSIGHT_NOTICE_SOURCE);
		let outbox: HindsightOutbox;
		let result: DrainResult = { busy: false, delivered: 0, quarantined: 0, kept: 0 };
		try {
			// Deliver every destination this queue wrote to, including banks a rebuild
			// has since left behind, then the live one for earlier processes' events.
			outbox = this.#outboxFor(this.#state.config.hindsightApiUrl!, this.#state.bankId);
			const destinations = new Set([...this.#outboxes.values(), outbox]);
			for (const destination of destinations) {
				const drained = await destination.drain();
				result = {
					busy: result.busy || drained.busy,
					delivered: result.delivered + drained.delivered,
					quarantined: result.quarantined + drained.quarantined,
					kept: result.kept + drained.kept,
					error: result.error ?? drained.error,
				};
			}
		} catch (err) {
			const errorText = err instanceof Error ? err.message : String(err);
			logger.warn("Hindsight outbox drain failed", { bankId: this.#state.bankId, error: errorText });
			notice(
				`Hindsight outbox unavailable: ${memoryNoticeErrorText(errorText)}. Undelivered memories stay on disk.`,
			);
			this.#schedule(RETAIN_FLUSH_INTERVAL_MS);
			return false;
		}
		if (result.quarantined > 0) {
			notice(
				`${result.quarantined} Hindsight ${result.quarantined === 1 ? "memory" : "memories"} moved to ${shortenPath(outbox.quarantineDir)} (refused by the server, malformed, or undelivered for 7 days); review within 30 days.`,
			);
		}
		if (result.error === undefined) {
			this.#failures = 0;
			// Another holder owns this destination (draining it, sending a transcript directly, or
			// enqueueing a batch that may still roll back); events it did not list wait for us.
			if (result.busy) {
				this.#schedule(RETAIN_FLUSH_INTERVAL_MS);
				return false;
			}
			return true;
		}
		logger.warn("Hindsight retain delivery failed", {
			bankId: this.#state.bankId,
			kept: result.kept,
			error: result.error,
		});
		// One notice per outage, not per retry.
		if (++this.#failures === 1) {
			notice(
				`Memory retention failed; ${result.kept} ${result.kept === 1 ? "memory" : "memories"} kept in the Hindsight outbox for retry: ${memoryNoticeErrorText(result.error)}`,
			);
		}
		// Exponential backoff from the debounce interval; ±20% jitter spreads processes sharing an outage.
		const backoff = Math.min(RETAIN_RETRY_MAX_MS, RETAIN_FLUSH_INTERVAL_MS * 2 ** (this.#failures - 1));
		this.#schedule(Math.round(backoff * (0.8 + Math.random() * 0.4)));
		return false;
	}

	dispose(): void {
		this.#closed = true;
		if (this.#timer) {
			clearTimeout(this.#timer);
			this.#timer = undefined;
		}
	}
}

/**
 * Rolling hash of messages[0, to) for retention-cache validation (see #lastRetainedPrefixKey),
 * continued from `key` = the rolling hash of messages[0, from).
 */
function extendRetentionPrefixKey(key: string, messages: HindsightMessage[], from: number, to: number): string {
	for (let i = from; i < to; i++) {
		const m = messages[i];
		if (m === undefined) break;
		key = Bun.hash(`${key}\u0000${m.role}\u0000${m.content}\u0000${m.timestamp ?? ""}`).toString(36);
	}
	return key;
}

function retentionPrefixKey(messages: HindsightMessage[], count: number): string {
	return extendRetentionPrefixKey("", messages, 0, count);
}

/** Per-session Hindsight runtime state owned by its AgentSession. */
export class HindsightSessionState implements HindsightSessionStateApi {
	/** Session id used for retain-queue metadata. */
	sessionId: string;
	#client: HindsightClientApi;
	#bankId: string;
	/** Fully resolved deterministic scope tags; seeds derive from these, never from write-only provenance. */
	#resolvedTags?: string[];
	/** Tags on project-scoped retains (transcripts and tool writes) — non-empty in per-project-tagged mode. Global tool writes omit them; provenance is merged only at write time. */
	#retainTags?: string[];
	/**
	 * Write-only provenance tags for this state's own writes. Deliberately not
	 * delegated through `aliasOf`: a subagent stamps its own role on retained
	 * facts even though it shares the parent's scope and client.
	 */
	#provenanceTags?: string[] | (() => string[]);
	/** Tag filter applied to every recall/reflect — non-empty in per-project-tagged mode. */
	#recallTags?: string[];
	#recallTagsMatch?: "any" | "all" | "any_strict" | "all_strict";
	#observationScopes?: string[][];
	#config: HindsightConfig;
	session: AgentSession;
	#banksSet: HindsightBankSet;
	lastRetainedTurn: number;
	#lastRetainedMessageIndex: number = 0;
	#cachedTranscript: string = "";
	// Rolling hash of ALL messages in [0, #lastRetainedMessageIndex) at cache
	// time. The incremental full-session cache assumes the branch is append-only;
	// a rewind, branch switch, compaction, or in-place edit rewrites the prefix
	// without changing the session id. Re-hashing the current prefix at use time
	// makes the cache self-healing: on ANY prefix change (not just the boundary
	// message) we rebuild the full transcript instead of retaining stale content
	// or silently retaining nothing forever. Hashing is orders of magnitude
	// cheaper than the re-formatting this cache avoids.
	#lastRetainedPrefixKey: string = "";
	#retainInFlight: Promise<void> = Promise.resolve();
	#sessionRetainInFlight: Promise<void> = Promise.resolve();
	#retainGeneration = 0;
	#closeRetainBaselineTurns = 0;
	#loadedMessageCount = 0;
	#loadedPrefixKey = "";
	#forceNextRetainReplace = false;
	#lastCompletedLastTurnRetainBySession = new Map<
		string,
		{ messageCount: number; prefixKey: string; userTurns: number }
	>();
	#lastTurnRollbackSessions = new Set<string>();
	/** A recall is in the transcript for the current context, so later turns need no new one. */
	recallDelivered: boolean;
	/** Memories already delivered in this transcript; a refresh never repeats them. */
	readonly recalledMemoryIds = new Set<string>();
	/** A compaction boundary or a genuine retitle asked the next turn to recall afresh. */
	#recallRefreshRequested = false;
	/** Title committed to the session, so a repeated identical rename is not a new question. */
	#committedTitle?: string;
	#unsubscribeSessionName?: () => void;
	#recallGeneration = 0;
	/** Bounded System One vote on a lone recall survivor; unset unless a decision model is configured. */
	#recallDecision?: HindsightRecallDecision;
	/** Cached `<mental_models>` block injected into developer instructions. */
	mentalModelsSnippet?: string;
	/** Most recent recall block this state produced; a worker's remote parent reads it. */
	lastRecallSnippet?: string;
	#lastRecallCoverage?: RecallCoverage;
	/** When the current bootstrap/boundary load settled; gates the first-turn race. */
	mentalModelsLoadedAt?: number;
	/**
	 * In-flight bootstrap or transcript-boundary load. `beforeAgentStartPrompt`
	 * awaits it on the first turn so a timely snapshot lands before generation,
	 * even though startup and transcript transitions remain non-blocking.
	 */
	mentalModelsLoadPromise?: Promise<void>;
	#mentalModelsLoadGeneration = 0;
	unsubscribe?: () => void;
	/**
	 * Releases the `onHindsightScopeChanged` subscription that drives live
	 * rebuilds when `hindsight.bankId` / `bankIdPrefix` / `scoping` change.
	 * Only set on primary states; aliases inherit the parent's subscription.
	 */
	unsubscribeScope?: () => void;
	/**
	 * When this primary is replaced by a live rebuild, aliases still holding
	 * the disposed object follow `#successor` to the currently installed parent.
	 * Only local primaries can be replaced; a worker's remote parent has no
	 * successor chain.
	 */
	#successor?: HindsightSessionState;
	#aliasOf?: HindsightSessionState;
	/** A subagent worker's view of its main-thread parent, when the alias crosses processes. */
	#remoteAliasOf?: HindsightSessionStateApi;
	#episodeIdFor?: (sessionId: string) => string | null;
	readonly retainQueue: HindsightRetainQueue;

	constructor(options: HindsightSessionStateOptions) {
		this.sessionId = options.sessionId;
		// Local parents follow rebuilt successors; remote parents expose main's
		// live routing through their API rather than the initial copied fields.
		const alias = options.aliasOf;
		if (alias instanceof HindsightSessionState) this.#aliasOf = alias;
		else if (alias) this.#remoteAliasOf = alias;
		this.#client = options.client;
		this.#bankId = options.bankId;
		this.#resolvedTags = options.resolvedTags;
		this.#retainTags = options.retainTags;
		this.#provenanceTags = options.provenanceTags;
		this.#recallTags = options.recallTags;
		this.#recallTagsMatch = options.recallTagsMatch;
		this.#observationScopes = options.observationScopes;
		this.#config = options.config;
		this.session = options.session;
		this.#banksSet = options.banksSet;
		this.#episodeIdFor = options.episodeIdFor;
		this.lastRetainedTurn = options.lastRetainedTurn ?? 0;
		this.#lastRetainedMessageIndex = 0;
		this.#cachedTranscript = "";
		this.#lastRetainedPrefixKey = "";
		this.recallDelivered = options.recallDelivered ?? options.hasRecalledForFirstTurn ?? false;
		this.#recallDecision = options.config.decisionModelUrl
			? new HindsightRecallDecision({
					baseUrl: options.config.decisionModelUrl,
					apiKey: options.config.decisionModelApiKey,
					threshold: options.config.decisionModelThreshold,
				})
			: undefined;
		this.retainQueue = new HindsightRetainQueue(this, options.agentDir ?? getAgentDir());
		this.#closeRetainBaselineTurns =
			options.closeRetainBaselineTurns ??
			(this.session.sessionManager ? countRetainableUserTurns(this.session.sessionManager) : 0);
		this.#captureLoadedBranchIdentity(options.loadedMessageCount);
	}

	/** Live local primary this alias delegates to, following rebuilt successors. */
	#localPrimary(): HindsightSessionState | undefined {
		let primary = this.#aliasOf;
		const seen = new Set<HindsightSessionState>();
		while (primary && primary.#successor) {
			if (seen.has(primary)) break;
			seen.add(primary);
			primary = primary.#successor;
		}
		return primary;
	}

	/** Alias states delegate persistence routing to the live primary parent. */
	get aliasOf(): HindsightSessionStateApi | undefined {
		return this.#localPrimary() ?? this.#remoteAliasOf;
	}

	set aliasOf(value: HindsightSessionStateApi | undefined) {
		this.#remoteAliasOf = undefined;
		this.#aliasOf = value instanceof HindsightSessionState ? value : undefined;
		if (value && !(value instanceof HindsightSessionState)) this.#remoteAliasOf = value;
	}

	get client(): HindsightClientApi {
		const primary = this.aliasOf;
		return primary ? primary.client : this.#client;
	}

	set client(value: HindsightClientApi) {
		const primary = this.#localPrimary();
		if (primary) primary.client = value;
		else this.#client = value;
	}

	get bankId(): string {
		const primary = this.aliasOf;
		return primary ? primary.bankId : this.#bankId;
	}

	set bankId(value: string) {
		const primary = this.#localPrimary();
		if (primary) primary.bankId = value;
		else this.#bankId = value;
	}

	get retainTags(): string[] | undefined {
		const primary = this.aliasOf;
		return primary ? primary.retainTags : this.#retainTags;
	}

	set retainTags(value: string[] | undefined) {
		const primary = this.#localPrimary();
		if (primary) primary.retainTags = value;
		else this.#retainTags = value;
	}

	/** Deterministic scope tags shared by the whole alias tree; write-only provenance is never included. */
	get resolvedTags(): string[] | undefined {
		const primary = this.aliasOf;
		return primary ? primary.resolvedTags : this.#resolvedTags;
	}

	/** Write-only provenance for this state; never inherited from the aliased parent. */
	get provenanceTags(): string[] | undefined {
		return typeof this.#provenanceTags === "function" ? this.#provenanceTags() : this.#provenanceTags;
	}

	get recallTags(): string[] | undefined {
		const primary = this.aliasOf;
		return primary ? primary.recallTags : this.#recallTags;
	}

	set recallTags(value: string[] | undefined) {
		const primary = this.#localPrimary();
		if (primary) primary.recallTags = value;
		else this.#recallTags = value;
	}

	get recallTagsMatch(): "any" | "all" | "any_strict" | "all_strict" | undefined {
		const primary = this.aliasOf;
		return primary ? primary.recallTagsMatch : this.#recallTagsMatch;
	}

	set recallTagsMatch(value: "any" | "all" | "any_strict" | "all_strict" | undefined) {
		const primary = this.#localPrimary();
		if (primary) primary.recallTagsMatch = value;
		else this.#recallTagsMatch = value;
	}

	get observationScopes(): string[][] | undefined {
		const primary = this.aliasOf;
		return primary ? primary.observationScopes : this.#observationScopes;
	}

	set observationScopes(value: string[][] | undefined) {
		const primary = this.#localPrimary();
		if (primary) primary.observationScopes = value;
		else this.#observationScopes = value;
	}

	get banksSet(): HindsightBankSet {
		const primary = this.aliasOf;
		return primary ? primary.banksSet : this.#banksSet;
	}

	set banksSet(value: HindsightBankSet) {
		const primary = this.#localPrimary();
		if (primary) primary.banksSet = value;
		else this.#banksSet = value;
	}

	get config(): HindsightConfig {
		const primary = this.aliasOf;
		return primary ? primary.config : this.#config;
	}

	set config(value: HindsightConfig) {
		const primary = this.#localPrimary();
		if (primary) primary.config = value;
		else this.#config = value;
	}

	/** Point aliases still holding this object at the replacement primary. */
	replaceWith(next: HindsightSessionState): void {
		if (next === this) return;
		this.#successor = next;
	}

	/**
	 * Metadata stamped on every retain. `memory_document_id` identifies the document
	 * the write lands in and `episode_id` the session episode it belongs to; both are
	 * omitted when this state cannot know them rather than guessed.
	 */
	buildRetainMetadata(documentId?: string): Record<string, string> {
		const metadata: Record<string, string> = { session_id: this.sessionId };
		if (documentId) metadata.memory_document_id = documentId;
		const episodeId = this.#episodeIdFor?.(this.sessionId);
		if (episodeId) metadata.episode_id = episodeId;
		return metadata;
	}

	setSessionId(sessionId: string): void {
		if (this.sessionId === sessionId) return;
		this.#recallGeneration++;
		this.#lastRecallCoverage = undefined;
		this.sessionId = sessionId;
		this.#invalidateRetainCache();
	}

	/** Snapshot retain/recall counters so a failed `/resume` can roll them back. */
	captureConversationTracking(): HindsightConversationTrackingSnapshot {
		return {
			lastRetainedTurn: this.lastRetainedTurn,
			closeRetainBaselineTurns: this.#closeRetainBaselineTurns,
			recallDelivered: this.recallDelivered,
			recallRefreshRequested: this.#recallRefreshRequested,
			recalledMemoryIds: [...this.recalledMemoryIds],
			lastRetainedMessageIndex: this.#lastRetainedMessageIndex,
			cachedTranscript: this.#cachedTranscript,
			lastRetainedPrefixKey: this.#lastRetainedPrefixKey,
			loadedMessageCount: this.#loadedMessageCount,
			loadedPrefixKey: this.#loadedPrefixKey,
		};
	}

	restoreConversationTracking(snapshot: HindsightConversationTrackingSnapshot): void {
		this.lastRetainedTurn = snapshot.lastRetainedTurn;
		this.#closeRetainBaselineTurns = snapshot.closeRetainBaselineTurns;
		this.recallDelivered = snapshot.recallDelivered;
		this.#recallRefreshRequested = snapshot.recallRefreshRequested;
		this.recalledMemoryIds.clear();
		for (const id of snapshot.recalledMemoryIds) this.recalledMemoryIds.add(id);
		this.#loadedMessageCount = snapshot.loadedMessageCount;
		this.#loadedPrefixKey = snapshot.loadedPrefixKey;
		this.#lastTurnRollbackSessions.add(this.sessionId);
		this.#reconcileCompletedLastTurnRetain();
		// Rekeying fences any retain that was already in flight. It may still
		// have reached Hindsight, so a pre-switch append cursor is no longer a
		// trustworthy server boundary after rollback. Rebuild canonically next.
		this.#forceNextRetainReplace = true;
		this.#invalidateRetainCache();
	}

	resetConversationTracking(closeRetainBaselineTurns?: number): void {
		this.#recallGeneration++;
		this.#lastRecallCoverage = undefined;
		this.lastRetainedTurn = 0;
		this.recallDelivered = false;
		this.#recallRefreshRequested = false;
		this.recalledMemoryIds.clear();
		this.#closeRetainBaselineTurns =
			closeRetainBaselineTurns ??
			(this.session.sessionManager ? countRetainableUserTurns(this.session.sessionManager) : 0);
		this.#invalidateRetainCache();
		this.#captureLoadedBranchIdentity();
	}

	#invalidateRetainCache(): void {
		this.#retainGeneration++;
		this.#lastRetainedMessageIndex = 0;
		this.#cachedTranscript = "";
		this.#lastRetainedPrefixKey = "";
	}

	#captureLoadedBranchIdentity(loadedMessageCount?: number): void {
		const loaded = this.session.sessionManager ? extractMessages(this.session.sessionManager) : [];
		this.#loadedMessageCount = loadedMessageCount ?? loaded.length;
		this.#loadedPrefixKey = retentionPrefixKey(loaded, this.#loadedMessageCount);
	}

	#recordCompletedLastTurnRetain(sessionId: string, messages: HindsightMessage[]): void {
		const completed = {
			messageCount: messages.length,
			prefixKey: retentionPrefixKey(messages, messages.length),
			userTurns: messages.filter(message => message.role === "user").length,
		};
		this.#lastCompletedLastTurnRetainBySession.set(sessionId, completed);
		if (this.#lastTurnRollbackSessions.has(sessionId)) this.#reconcileCompletedLastTurnRetain();
	}

	#reconcileCompletedLastTurnRetain(): void {
		if (this.config.retainMode !== "last-turn") return;
		if (!this.#lastTurnRollbackSessions.has(this.sessionId)) return;
		const completed = this.#lastCompletedLastTurnRetainBySession.get(this.sessionId);
		if (!completed || !this.session.sessionManager) return;
		const active = extractMessages(this.session.sessionManager);
		if (active.length < completed.messageCount) return;
		if (retentionPrefixKey(active, completed.messageCount) !== completed.prefixKey) return;
		this.lastRetainedTurn = Math.max(this.lastRetainedTurn, completed.userTurns);
		this.#lastTurnRollbackSessions.delete(this.sessionId);
	}

	#scheduleSessionRetain(task: () => Promise<void>): Promise<void> {
		const run = this.#sessionRetainInFlight.then(task, task);
		this.#sessionRetainInFlight = run.then(
			() => undefined,
			() => undefined,
		);
		return run;
	}

	async waitForSessionRetainIdle(): Promise<void> {
		await this.#sessionRetainInFlight;
	}

	#retainedPrefixDiverged(messages: HindsightMessage[]): boolean {
		if (this.#lastRetainedMessageIndex === 0) return false;
		if (this.#lastRetainedMessageIndex > messages.length) return true;
		return retentionPrefixKey(messages, this.#lastRetainedMessageIndex) !== this.#lastRetainedPrefixKey;
	}

	#sessionHistoryDiverged(messages: HindsightMessage[]): boolean {
		if (this.#retainedPrefixDiverged(messages)) return true;
		// Resume starts with no retained-prefix identity. Detect `/tree` rewinds
		// against the loaded branch so a shorter replacement is not treated as
		// already-retained history.
		if (this.#lastRetainedMessageIndex > 0 || this.#loadedMessageCount === 0) return false;
		if (messages.length < this.#loadedMessageCount) return true;
		return retentionPrefixKey(messages, this.#loadedMessageCount) !== this.#loadedPrefixKey;
	}

	/**
	 * Whether `scope: "global"` is enabled (`hindsight.globalScope`, off by default) and has a destination every
	 * project recalls: untagged memories in the shared bank. `per-project` scoping recalls only the project's own bank,
	 * so a global write there would never surface. Reads this state's config, which a subagent alias copies from its
	 * parent, so tool exposure and enforcement agree even after the live settings change.
	 */
	isGlobalRetainAvailable(): boolean {
		return this.config.globalScope && this.config.scoping !== "per-project";
	}

	/** Throws, naming the reason, unless {@link isGlobalRetainAvailable}. */
	assertGlobalRetainAvailable(): void {
		if (!this.config.globalScope) {
			throw new Error("Hindsight global scope is off; set hindsight.globalScope to true to enable it.");
		}
		if (this.config.scoping === "per-project") {
			throw new Error("Hindsight global scope requires global or per-project-tagged scoping.");
		}
	}

	/** Queues a tool-initiated retain; `scope: "global"` retains it untagged (see {@link assertGlobalRetainAvailable}). */
	async enqueueRetain(toolCallId: string, items: RetainInput[]): Promise<void> {
		await this.retainQueue.enqueue(toolCallId, items);
	}

	async flushRetainQueue(): Promise<void> {
		await this.retainQueue.flush();
	}

	async flushPendingSessionRetain(): Promise<void> {
		if (this.aliasOf) return;
		await this.#scheduleSessionRetain(() => this.#flushPendingSessionRetainLocked());
	}

	async #flushPendingSessionRetainLocked(signal?: AbortSignal): Promise<void> {
		if (!this.config.autoRetain) return;
		await this.#retainInFlight;
		const messages = extractMessages(this.session.sessionManager);
		if (messages.length === 0) return;
		const userTurns = messages.filter(m => m.role === "user").length;
		const retainedThrough = Math.max(this.lastRetainedTurn, this.#closeRetainBaselineTurns);
		// Treat loaded history as already retained on close so idle open/close
		// does not reconsolidate the full document; flush only new activity.
		// Last-turn retains still record branch identity for `/tree` divergence,
		// but a diverged prefix must not turn a chunk into a full-history upload.
		const prefixDiverged = this.#sessionHistoryDiverged(messages);
		const retainedMessageCount =
			this.#lastRetainedMessageIndex > 0 ? this.#lastRetainedMessageIndex : this.#loadedMessageCount;
		const messageTailPending = messages.length > retainedMessageCount;
		if (userTurns <= retainedThrough && !prefixDiverged && !messageTailPending) return;
		try {
			const generation = this.#retainGeneration;
			const lastTurnWindow =
				this.config.retainMode === "last-turn"
					? Math.min(
							Math.max(prefixDiverged ? userTurns : userTurns - retainedThrough, 1) +
								this.config.retainOverlapTurns,
							this.config.retainEveryNTurns + this.config.retainOverlapTurns,
						)
					: undefined;
			await this.retainSession(messages, {
				...(lastTurnWindow === undefined ? {} : { lastTurnWindow }),
				signal,
				persist: { firstTurn: retainedThrough + 1, lastTurn: userTurns },
			});
			if (generation === this.#retainGeneration) this.lastRetainedTurn = userTurns;
		} catch (err) {
			logger.warn("Hindsight: session-end retain flush failed", {
				sessionId: this.sessionId,
				bankId: this.bankId,
				error: String(err),
			});
		}
	}

	async drainOnClose(): Promise<void> {
		if (this.aliasOf) return;
		await this.#scheduleSessionRetain(async () => {
			// Reserve the same session-retain barrier as `/memory enqueue`
			// before flushing tool items. Otherwise both callers can finish the
			// shared flush and race while installing their transcript retains.
			await this.flushRetainQueue();
			await this.#flushPendingSessionRetainLocked();
		});
	}

	/** Decide whether a lone recall survivor is worth delivering; unset decision model keeps it. */
	async keepLoneRecallSurvivor(query: string, memory: string, signal?: AbortSignal): Promise<boolean> {
		return this.#recallDecision ? this.#recallDecision.keep(query, memory, signal) : true;
	}

	/** Scorer for the deep recall gears; undefined when no decision model is configured. */
	get recallScorer(): HindsightRecallDecision | undefined {
		const primary = this.#localPrimary();
		return primary ? primary.recallScorer : this.#recallDecision;
	}

	/** A timestamped measurement of this state only; rebuilding the scope creates a fresh state. */
	get lastRecallCoverage(): RecallCoverage | undefined {
		const primary = this.aliasOf;
		return primary ? primary.lastRecallCoverage : this.#lastRecallCoverage;
	}

	/** Manual calls can refresh only the session's own default-scope measurement. */
	recordRecallCoverage(coverage: RecallCoverage): void {
		const primary = this.#localPrimary();
		if (primary) return primary.recordRecallCoverage(coverage);
		const tags = new Set(this.recallTags ?? []);
		const measured = new Set(coverage.tags);
		if (tags.size !== measured.size || [...tags].some(tag => !measured.has(tag))) return;
		this.#lastRecallCoverage = coverage;
	}

	get lastScopeTotalAvailable(): number | null {
		return this.lastRecallCoverage?.totalAvailable ?? null;
	}

	/** Fence asynchronous recall against reset, scope and effective-policy changes. */
	captureRecallScope(): () => boolean {
		const primary = this.#localPrimary();
		const primaryIsCurrent = primary?.captureRecallScope();
		const remote = this.#remoteAliasOf;
		const generation = this.#recallGeneration;
		// Remote reads deserialize config and tags anew; compare their values,
		// while local aliases retain the stricter generation/reference fence.
		const config = this.config;
		const client = this.client;
		const bankId = this.bankId;
		const tags = this.recallTags;
		const tagsMatch = this.recallTagsMatch;
		return () =>
			primary === this.#localPrimary() &&
			remote === this.#remoteAliasOf &&
			(!primaryIsCurrent || primaryIsCurrent()) &&
			generation === this.#recallGeneration &&
			(remote ? Bun.deepEquals(config, this.config) : config === this.config) &&
			client === this.client &&
			bankId === this.bankId &&
			(remote ? Bun.deepEquals(tags, this.recallTags) : tags === this.recallTags) &&
			tagsMatch === this.recallTagsMatch;
	}

	async recallForContext(query: string, signal?: AbortSignal): Promise<RecallOutcome> {
		const isCurrent = this.captureRecallScope();
		const config = this.config;
		const client = this.client;
		const bankId = this.bankId;
		const tags = this.recallTags;
		const tagsMatch = this.recallTagsMatch;
		try {
			const pool = await loadRecallCandidates(
				client,
				bankId,
				query,
				config,
				{
					gear: config.recallBudget,
					tags,
					tagsMatch,
					canScore: !!this.recallScorer,
				},
				signal,
			);
			if (signal?.aborted || !isCurrent()) return { context: null, ok: false, delivered: [] };
			const outcome = await this.#recallScoredContext(query, pool, isCurrent, signal);
			if (!isCurrent()) return { context: null, ok: false, delivered: [] };
			if (outcome.context) this.lastRecallSnippet = outcome.context;
			if (outcome.details) this.#lastRecallCoverage = outcome.details;
			return outcome;
		} catch (err) {
			// A cancelled turn (Esc) is not a failure.
			if (signal?.aborted) return { context: null, ok: false, delivered: [] };
			const errorText = err instanceof Error ? err.message : String(err);
			logger.warn("Hindsight: recall failed", { bankId: this.bankId, error: errorText });
			// A conversation reset or session switch since the request makes its failure stale.
			if (isCurrent()) {
				this.session.emitNotice(
					"warning",
					`Memory recall failed: ${memoryNoticeErrorText(errorText)}`,
					HINDSIGHT_NOTICE_SOURCE,
				);
			}
			return { context: null, ok: false, delivered: [] };
		}
	}

	/** Score the actual retrieved pool; missing scores never become evidence of coverage. */
	async #recallScoredContext(
		query: string,
		pool: RecallCandidatePool,
		isCurrent: () => boolean,
		signal?: AbortSignal,
	): Promise<RecallOutcome> {
		if (signal?.aborted || !isCurrent()) return { context: null, ok: false, delivered: [] };
		let scores: (number | null)[] | undefined;
		if (this.recallScorer && pool.candidates.length > 0) {
			try {
				scores = await this.recallScorer.scoreBatch(
					query,
					pool.candidates.map(candidate => candidate.text),
					signal,
				);
			} catch (err) {
				logger.warn("Hindsight: recall scoring unavailable", { bankId: this.bankId, error: String(err) });
			}
		}
		if (signal?.aborted || !isCurrent()) return { context: null, ok: false, delivered: [] };
		const scored = pool.candidates.flatMap((candidate, index) => {
			const score = scores?.[index];
			return typeof score === "number" && Number.isFinite(score) ? [{ candidate, score }] : [];
		});
		const scope = {
			mode: pool.mode,
			gear: this.config.recallBudget,
			tags: this.recallTags,
			totalAvailable: pool.totalAvailable,
		};
		const policy = {
			threshold: this.config.decisionModelThreshold,
			floor: RECALL_SCORE_FLOOR,
			relativeFloor: RECALL_SCORE_FLOOR_RATIO,
			maxTokens: this.config.recallMaxTokens,
		};
		const alreadyRecalled = pool.candidates.map(candidate => this.recalledMemoryIds.has(recallMemoryKey(candidate)));
		if (pool.mode === "swept" && pool.candidates.length > 0 && scored.length === 0) {
			const fallback = await loadRecallCandidates(
				this.client,
				this.bankId,
				query,
				this.config,
				{
					gear: this.config.recallBudget,
					tags: this.recallTags,
					tagsMatch: this.recallTagsMatch,
					canScore: false,
					rankedOnly: true,
				},
				signal,
			);
			const attempted = freezeRecallDecision(
				describeRecallCoverage(scope, pool.candidates, scores, []),
				query,
				policy,
				alreadyRecalled,
				pool.candidates.map(() => false),
				true,
			);
			const outcome = await this.#recallScoredContext(
				query,
				{ ...fallback, totalAvailable: pool.totalAvailable },
				isCurrent,
				signal,
			);
			return outcome.ok ? { ...outcome, decisions: [attempted, ...(outcome.decisions ?? [])] } : outcome;
		}
		let kept = pool.candidates;
		if (scored.length > 0) {
			const best = Math.max(...scored.map(entry => entry.score));
			const floor = Math.max(RECALL_SCORE_FLOOR, RECALL_SCORE_FLOOR_RATIO * best);
			kept =
				best < this.config.decisionModelThreshold
					? []
					: scored
							.filter(entry => entry.score >= floor)
							.sort((left, right) => right.score - left.score)
							.map(entry => entry.candidate);
		}
		const details = describeRecallCoverage(scope, pool.candidates, scores, kept);
		const fresh = kept.filter(candidate => !this.recalledMemoryIds.has(recallMemoryKey(candidate)));
		const packed = packByTokens(fresh, this.config.recallMaxTokens);
		const packedSet = new Set(packed);
		const decisions = [
			freezeRecallDecision(
				details,
				query,
				policy,
				alreadyRecalled,
				pool.candidates.map(candidate => packedSet.has(candidate)),
			),
		];
		if (packed.length === 0) return { context: null, ok: true, delivered: [], details, decisions };
		const formatted = formatMemories(packed);
		const block = prompt.render(memoriesTemplate, {
			preamble: this.config.recallPromptPreamble,
			memories: formatted,
			coverage: recallCoverageView(details),
		});
		return {
			context: block,
			ok: true,
			delivered: packed.map(result => ({ id: result.id ?? recallMemoryKey(result), text: result.text })),
			details,
			decisions,
		};
	}

	#sessionSourceTimestamp(): Date | undefined {
		const header = this.session.sessionManager?.getHeader?.();
		const timestamp = header?.timestamp;
		if (typeof timestamp !== "string") return undefined;
		const trimmed = timestamp.trim();
		if (!trimmed) return undefined;
		const parsed = new Date(trimmed);
		return Number.isNaN(parsed.getTime()) ? undefined : parsed;
	}

	async retainSession(
		messages: HindsightMessage[],
		opts?: {
			forceReplace?: boolean;
			lastTurnWindow?: number;
			signal?: AbortSignal;
			persist?: { firstTurn: number; lastTurn: number };
		},
	): Promise<void> {
		const identity = { sessionId: this.sessionId, generation: this.#retainGeneration };
		const run = this.#retainInFlight.then(
			() => this.#retainSessionLocked(messages, opts, identity),
			() => this.#retainSessionLocked(messages, opts, identity),
		);
		this.#retainInFlight = run.then(
			() => undefined,
			() => undefined,
		);
		await run;
	}

	async #retainSessionLocked(
		messages: HindsightMessage[],
		opts:
			| {
					forceReplace?: boolean;
					lastTurnWindow?: number;
					signal?: AbortSignal;
					persist?: { firstTurn: number; lastTurn: number };
			  }
			| undefined,
		identity: { sessionId: string; generation: number },
	): Promise<void> {
		const forceReplace = opts?.forceReplace || this.#forceNextRetainReplace;
		if (forceReplace) {
			this.#lastRetainedMessageIndex = 0;
			this.#cachedTranscript = "";
			this.#lastRetainedPrefixKey = "";
		}
		const { sessionId, generation } = identity;
		const retainedAt = new Date();
		const sourceTimestamp = this.#sessionSourceTimestamp() ?? retainedAt;
		const retainFullWindow = this.config.retainMode === "full-session";
		let documentId: string;
		let transcript: string;
		let nextCachedTranscript: string | undefined;
		let updateMode: UpdateMode | undefined;
		let prefixKey = "";
		let hashedThrough = 0;

		if (retainFullWindow) {
			documentId = sessionId;
			const previousBoundary = this.#lastRetainedMessageIndex;
			let rebuiltDivergentPrefix = false;
			if (previousBoundary <= messages.length)
				prefixKey = extendRetentionPrefixKey("", messages, 0, previousBoundary);
			if (previousBoundary > messages.length || prefixKey !== this.#lastRetainedPrefixKey) {
				rebuiltDivergentPrefix = previousBoundary > 0;
				this.#lastRetainedMessageIndex = 0;
				this.#cachedTranscript = "";
				this.#lastRetainedPrefixKey = "";
				prefixKey = "";
			}
			hashedThrough = this.#lastRetainedMessageIndex;
			const start = hashedThrough;
			const newMessages = messages.slice(start);
			const { transcript: newPart } = prepareRetentionTranscript(newMessages, true, { includeTimestamps: true });
			if (!newPart) return;
			nextCachedTranscript = this.#cachedTranscript ? `${this.#cachedTranscript}\n\n${newPart}` : newPart;
			const appendDelta = this.config.retainUpdateMode === "append" && start > 0 && !forceReplace;
			if (appendDelta) {
				transcript = newPart;
				updateMode = "append";
			} else {
				transcript = nextCachedTranscript;
				if (forceReplace || rebuiltDivergentPrefix) updateMode = "replace";
			}
		} else {
			const windowTurns = opts?.lastTurnWindow ?? this.config.retainEveryNTurns + this.config.retainOverlapTurns;
			const target = sliceLastTurnsByUserBoundary(messages, windowTurns);
			// A persisted remaining retain is keyed by session and turn range instead of the wall
			// clock, so a replay after an aborted send replaces the same document on the server.
			documentId = opts?.persist
				? `${sessionId}-${opts.persist.firstTurn}-${opts.persist.lastTurn}`
				: `${sessionId}-${retainedAt.getTime()}`;
			this.#cachedTranscript = "";
			const { transcript: windowTranscript } = prepareRetentionTranscript(target, true, { includeTimestamps: true });
			if (!windowTranscript) return;
			transcript = windowTranscript;
		}

		const conversationTags = this.config.conversationTags;
		const transcriptTags =
			conversationTags.length > 0
				? [...new Set([...(this.retainTags ?? []), ...conversationTags])]
				: this.retainTags;
		const tags = mergeRetainWriteTags(transcriptTags, this.provenanceTags);
		let persisted: TranscriptReceipt | undefined;
		if (opts?.persist) {
			// Write-ahead: the shutdown budget may abort the request (or this process) before
			// the server acknowledges it, and the outbox entry is what the next start drains.
			try {
				persisted = await this.retainQueue.persistTranscript({
					sessionId,
					documentId,
					content: transcript,
					context: this.config.retainContext,
					tags: tags ?? [],
					timestamp: sourceTimestamp,
				});
			} catch (err) {
				logger.warn("Hindsight: could not persist the last turns before retaining", {
					bankId: this.bankId,
					error: String(err),
				});
			}
		}
		if (opts?.persist && updateMode === undefined) updateMode = "replace";
		const send = async () => {
			opts?.signal?.throwIfAborted();
			await ensureBankExists(this.client, this.bankId, this.config, this.banksSet);
			await this.client.retain(this.bankId, transcript, {
				documentId,
				context: this.config.retainContext,
				metadata: this.buildRetainMetadata(documentId),
				tags,
				observationScopes: this.observationScopes,
				timestamp: sourceTimestamp,
				async: false,
				updateMode,
				strategy: this.config.retainStrategy || undefined,
				signal: opts?.signal,
			});
		};
		// The live transcript holds every turn a pending snapshot of this document does, whoever
		// wrote it: replaying that snapshot later would replace this send with older content.
		const discardPending = async () => {
			try {
				if (retainFullWindow) await this.retainQueue.discardDocument(sessionId, documentId);
				else if (persisted) await this.retainQueue.discardTranscript(persisted);
			} catch (err) {
				logger.warn("Hindsight: could not discard the outbox copy of a delivered transcript", {
					bankId: this.bankId,
					error: String(err),
				});
			}
		};
		// A drain sending an older snapshot of this document must not land after the live
		// transcript, nor start before the discard; until then its drains defer.
		if (retainFullWindow)
			await this.retainQueue.deliverExclusively(async () => {
				await send();
				await discardPending();
			});
		else {
			await send();
			await discardPending();
		}
		if (!retainFullWindow) this.#recordCompletedLastTurnRetain(sessionId, messages);
		if (generation === this.#retainGeneration) {
			if (nextCachedTranscript !== undefined) this.#cachedTranscript = nextCachedTranscript;
			// Last-turn retains track branch identity without caching the full transcript.
			this.#lastRetainedPrefixKey = extendRetentionPrefixKey(prefixKey, messages, hashedThrough, messages.length);
			this.#lastRetainedMessageIndex = messages.length;
			this.#forceNextRetainReplace = false;
		}
	}

	async maybeRetainOnAgentEnd(): Promise<void> {
		const generation = this.#retainGeneration;
		await this.#scheduleSessionRetain(() => this.#maybeRetainOnAgentEndLocked(generation));
	}

	async #maybeRetainOnAgentEndLocked(generation: number): Promise<void> {
		if (!this.config.autoRetain) return;
		// A queued cadence retain can outlive /resume, /new, or a fork. The
		// generation fence after client.retain only skips the cursor write; this
		// check drops the call before it extracts and sends the replacement
		// session's transcript under the new document id.
		if (generation !== this.#retainGeneration) return;
		const messages = extractMessages(this.session.sessionManager);
		if (messages.length === 0) return;
		const userTurns = messages.filter(m => m.role === "user").length;
		if (
			userTurns - this.lastRetainedTurn < this.config.retainEveryNTurns &&
			!this.#sessionHistoryDiverged(messages)
		) {
			return;
		}

		try {
			await this.retainSession(messages);
			if (generation === this.#retainGeneration) this.lastRetainedTurn = userTurns;
			if (this.config.debug) {
				logger.debug("Hindsight: auto-retain succeeded", {
					providerSessionId: this.sessionId,
					bankId: this.bankId,
					userTurns,
					messages: messages.length,
				});
			}
		} catch (err) {
			logger.warn("Hindsight: auto-retain failed", {
				providerSessionId: this.sessionId,
				bankId: this.bankId,
				error: String(err),
			});
		}
	}

	async forceRetainCurrentSession(): Promise<void> {
		const generation = this.#retainGeneration;
		await this.#scheduleSessionRetain(async () => {
			// The command belongs to the session active when it was invoked. If it
			// queued behind another retain and the session changed, do not flush or
			// force-retain the replacement transcript.
			if (generation !== this.#retainGeneration) return;
			// Reserve the session-retain barrier before flushing tool items so a
			// concurrent close cannot schedule a duplicate last-turn document.
			await this.flushRetainQueue();
			if (generation !== this.#retainGeneration) return;
			await this.#forceRetainCurrentSessionLocked(generation);
		});
	}

	async #forceRetainCurrentSessionLocked(generation: number): Promise<void> {
		if (generation !== this.#retainGeneration) return;
		const messages = extractMessages(this.session.sessionManager);
		if (messages.length === 0) return;
		// Forced retains are user-initiated rebuilds (`/memory enqueue`). The
		// incremental cache is dropped inside the serialized retain so an
		// in-flight cadence retain cannot repopulate the cursor and suppress
		// the canonical replace.
		try {
			await this.retainSession(messages, { forceReplace: true });
			if (generation === this.#retainGeneration) {
				this.lastRetainedTurn = messages.filter(m => m.role === "user").length;
			}
		} catch (err) {
			logger.warn("Hindsight: forced retain failed", {
				providerSessionId: this.sessionId,
				bankId: this.bankId,
				error: String(err),
			});
		}
	}

	/**
	 * Session end: retains the user turns added since the last auto-retain.
	 * Auto-retain waits for `retainEveryNTurns` new turns, so without this a
	 * session shorter than that never reaches the bank and a longer one loses
	 * its last turns. Honors `autoRetain`; subagent aliases, which never
	 * auto-retain, do nothing. An aborted signal skips the send rather than
	 * retaining late.
	 */
	async retainRemainingTurns(signal?: AbortSignal): Promise<void> {
		if (this.aliasOf) return;
		await this.#scheduleSessionRetain(() => this.#flushPendingSessionRetainLocked(signal));
	}

	async beforeAgentStartPrompt(
		promptText: string,
		signal?: AbortSignal,
	): Promise<MemoryPromptPreparation | undefined> {
		if (this.config.mentalModelsEnabled && this.mentalModelsLoadPromise && this.mentalModelsLoadedAt === undefined) {
			await Promise.race([this.mentalModelsLoadPromise, Bun.sleep(MENTAL_MODEL_FIRST_TURN_DEADLINE_MS)]);
		}

		if (!this.config.autoRecall) return undefined;
		const latestPrompt = promptText.trim();
		if (!latestPrompt) return undefined;
		// A boundary cadence recalls once per context epoch: the transcript already carries the
		// delivered block, so only a boundary (compaction, retitle, new transcript) asks the bank
		// again. A per-turn cadence asks every turn, and `recalledMemoryIds` keeps out what the
		// transcript already holds — but an acknowledgement is not a new question.
		if (this.recallDelivered && !this.#recallRefreshRequested) {
			const words = latestPrompt.split(/\s+/).length;
			const trivialAck = latestPrompt.length < TRIVIAL_ACK_MAX_CHARS || words < TRIVIAL_ACK_MAX_WORDS;
			if (this.config.recallCadence !== "per-turn" || trivialAck) return undefined;
		}

		const generation = ++this.#recallGeneration;
		this.#recallRefreshRequested = false;
		this.#seedDeliveredMemories();

		const history = extractMessages(this.session.sessionManager);
		const queryMessages = [...history, { role: "user" as const, content: latestPrompt }];
		const query = composeRecallQuery(latestPrompt, queryMessages, this.config.recallContextTurns);
		const truncated = truncateRecallQuery(
			query,
			latestPrompt,
			this.config.recallMaxQueryChars,
			HINDSIGHT_RECALL_MAX_QUERY_TOKENS,
		);
		const { context, ok, delivered, decisions } = await this.recallForContext(truncated, signal);
		if (!ok) return undefined;

		return {
			contextEntry: this.#recallEntry(context ?? ""),
			commit: () => this.#commitRecall(generation, context ?? "", delivered, decisions),
		};
	}

	/**
	 * Seeds the dedupe set from the transcript's persisted recall so a resumed process
	 * recalls the transcript's next question without repeating what the model has read.
	 */
	#seedDeliveredMemories(): void {
		if (this.recallDelivered) return;
		const persisted = findPersistedRecall(this.session.sessionManager, this.#recallScope());
		if (persisted === undefined) return;
		for (const memory of persisted.memories) this.recalledMemoryIds.add(recallMemoryKey(memory));
	}

	/** The hidden turn entry carrying a recall block; empty content yields no entry. */
	#recallEntry(content: string): MemoryPromptPreparation["contextEntry"] {
		if (!content) return undefined;
		return {
			customType: MEMORY_RECALL_CONTEXT_MESSAGE_TYPE,
			content,
			details: { backend: "hindsight", scope: this.recallContextScope },
		};
	}

	/** Adopts a recall unless a newer turn or reset superseded it; `""` means it found nothing new. */
	#commitRecall(
		generation: number,
		context: string,
		delivered: readonly RecalledMemory[],
		decisions?: RecallDecisionTrace[],
	): boolean {
		if (this.#recallGeneration !== generation) return false;
		this.recallDelivered = true;
		for (const memory of delivered) this.recalledMemoryIds.add(recallMemoryKey(memory));
		// A refresh with nothing new is not a recall: recording it would replace the
		// transcript's recall record with an empty one and lose the resume seed.
		if (context) {
			persistRecall(this.session.sessionManager, this.#recallScope(), { text: context, memories: [...delivered] });
		}
		if (decisions) {
			// Native custom-entry id/parentId anchor the decision in this branch, even when no memory was delivered.
			// The runtime episode resolver is optional; never invent an episode id.
			const episodeId = this.#episodeIdFor?.(this.sessionId);
			this.session.sessionManager.appendCustomEntry(MEMORY_RECALL_EVIDENCE_ENTRY_TYPE, {
				version: 1,
				scope: this.#recallScope(),
				sessionId: this.sessionId,
				...(episodeId ? { episodeId } : {}),
				decisions,
			});
		}
		return true;
	}

	/** Ask the next turn to recall afresh; the delivered block stays in the transcript as history. */
	requestRecallRefresh(): void {
		this.#recallRefreshRequested = true;
	}

	/** The active recall's routing and cwd identity, also used by provider replay. */
	/** Target-generation alias for {@link recallDelivered}. */
	get hasRecalledForFirstTurn(): boolean {
		return this.recallDelivered;
	}

	get recallContextScope(): string {
		return this.#recallScope();
	}

	/**
	 * Identifies the server, account, bank, tag filter and cwd a recall reads, so a
	 * persisted recall is only reused for the same ones. The account is a hash of the API token.
	 */
	#recallScope(): string {
		return JSON.stringify([
			"hindsight",
			this.config.hindsightApiUrl,
			Bun.hash(this.config.hindsightApiToken ?? "").toString(16),
			this.bankId,
			this.recallTags ?? [],
			this.recallTagsMatch ?? null,
			this.session.sessionManager.getCwd(),
		]);
	}

	async recallForCompaction(messages: HindsightMessage[], signal?: AbortSignal): Promise<string | undefined> {
		const lastUser = messages.findLast(m => m.role === "user");
		if (!lastUser) return undefined;

		const query = composeRecallQuery(lastUser.content, messages, this.config.recallContextTurns);
		const truncated = truncateRecallQuery(
			query,
			lastUser.content,
			this.config.recallMaxQueryChars,
			HINDSIGHT_RECALL_MAX_QUERY_TOKENS,
		);
		const { context } = await this.recallForContext(truncated, signal);
		return context ?? undefined;
	}
	async runMentalModelLoad(scope: BankScope): Promise<void> {
		if (!this.config.mentalModelsEnabled) return;
		const generation = ++this.#mentalModelsLoadGeneration;
		const previousSnippet = this.mentalModelsSnippet;
		this.mentalModelsLoadedAt = undefined;

		const bootstrap = (async () => {
			// Create/ensure the bank BEFORE the first mental-model POST so we don't
			// land `createMentalModel` against a bank the server has never seen —
			// that surfaces as a FK / 404 on Hindsight's side. `ensureBankExists`
			// is idempotent (PUT) and skips after the first call via `banksSet`.
			await ensureBankExists(this.client, this.bankId, this.config, this.banksSet);

			// Seeding is opt-in (`hindsight.mentalModelAutoSeed`). Default behaviour is
			// read-only: we surface whatever models the operator has curated on the
			// bank, but we do NOT POST to create new ones unless they explicitly
			// asked. `/memory mm seed` remains the explicit-write entry point.
			if (this.config.mentalModelAutoSeed) {
				const seeds = resolveSeedsForScope(scope, this.config.scoping, this.config.mentalModelMaxTokens);
				if (seeds.length > 0) {
					await ensureMentalModels(this.client, this.bankId, seeds, this.config.debug);
				}
			}

			await this.#loadAndPublishMentalModels(generation, previousSnippet, "MM load");
		})();
		await this.#settleMentalModelsLoadWithinDeadline(bootstrap, generation, previousSnippet);
	}

	/**
	 * Starts a bounded reload for a new transcript without blocking the session
	 * transition. A result that misses the first-turn deadline is discarded so
	 * the previous snapshot stays frozen for the whole transcript.
	 */
	beginMentalModelsTranscriptReload(): void {
		if (!this.config.mentalModelsEnabled) return;
		const generation = ++this.#mentalModelsLoadGeneration;
		const previousSnippet = this.mentalModelsSnippet;
		this.mentalModelsLoadedAt = undefined;
		const reload = this.#settleMentalModelsLoadWithinDeadline(
			this.#loadAndPublishMentalModels(generation, previousSnippet, "MM transcript reload"),
			generation,
			previousSnippet,
		).catch(error => {
			if (generation === this.#mentalModelsLoadGeneration) {
				this.mentalModelsSnippet = previousSnippet;
				this.mentalModelsLoadedAt = Date.now();
			}
			logger.debug("Hindsight: mental-model transcript reload failed", { error: String(error) });
		});
		this.mentalModelsLoadPromise = reload;
	}

	async #settleMentalModelsLoadWithinDeadline(
		load: Promise<void>,
		generation: number,
		previousSnippet: string | undefined,
	): Promise<void> {
		const outcome = await Promise.race([
			load,
			Bun.sleep(MENTAL_MODEL_FIRST_TURN_DEADLINE_MS).then(() => MENTAL_MODEL_LOAD_TIMED_OUT),
		]);
		if (outcome !== MENTAL_MODEL_LOAD_TIMED_OUT || generation !== this.#mentalModelsLoadGeneration) return;

		// Invalidate the still-running load before restoring the stable snapshot.
		// SessionTools checks the same generation before committing a prompt build,
		// so a queued publication cannot rewrite the prefix after this deadline.
		this.#mentalModelsLoadGeneration++;
		this.mentalModelsSnippet = previousSnippet;
		this.mentalModelsLoadedAt = Date.now();
	}

	async #loadAndPublishMentalModels(
		generation: number,
		previousSnippet: string | undefined,
		reason: "MM load" | "MM reload" | "MM transcript reload",
	): Promise<void> {
		const result = await tryLoadMentalModelsBlock(
			this.client,
			this.bankId,
			this.config.mentalModelMaxRenderChars,
			this.recallTags,
		);
		if (generation !== this.#mentalModelsLoadGeneration) return;
		if (!result.ok) {
			this.mentalModelsLoadedAt = Date.now();
			return;
		}

		this.mentalModelsSnippet = result.block;
		const published = await this.#refreshBaseSystemPromptAfter(
			reason,
			() => generation === this.#mentalModelsLoadGeneration,
		);
		if (generation !== this.#mentalModelsLoadGeneration) return;
		if (!published) this.mentalModelsSnippet = previousSnippet;
		this.mentalModelsLoadedAt = Date.now();
	}

	async reloadMentalModels(): Promise<boolean> {
		if (this.aliasOf) return false;
		if (!this.config.mentalModelsEnabled) return false;
		const generation = ++this.#mentalModelsLoadGeneration;
		const previousSnippet = this.mentalModelsSnippet;
		await this.#loadAndPublishMentalModels(generation, previousSnippet, "MM reload");
		return generation === this.#mentalModelsLoadGeneration;
	}

	attachSessionListeners(): void {
		this.unsubscribe?.();
		this.#unsubscribeSessionName?.();
		this.#committedTitle = this.session.sessionManager?.getSessionName?.();
		this.#unsubscribeSessionName = this.session.sessionManager?.onSessionNameChanged?.(() => {
			const title = this.session.sessionManager.getSessionName?.();
			if (title === this.#committedTitle) return;
			this.#committedTitle = title;
			this.requestRecallRefresh();
		});
		this.unsubscribe = this.session.subscribe(event => {
			if (isCommittedCompaction(event)) {
				// The pre-compaction recall answered the pre-compaction question. Refresh so the
				// next turn recalls against the transcript it now has; the delivered block stays
				// in history as the memory the model already read.
				this.requestRecallRefresh();
			}
			// The run's `agent_end` waits until no job, child agent or peer can resume it;
			// a yielded pause is the model finishing its turn while such work keeps the run
			// open. Non-yielded pauses continue the model's own work (retry, compaction).
			if (event.type === "agent_end" || (event.type === "agent_pause" && event.yielded)) {
				void this.maybeRetainOnAgentEnd();
				// Drain any queued tool-initiated retain calls now that the turn
				// is settled. The queue is also debounced/size-bounded, but
				// flushing here keeps the bank fresh between turns.
				void this.flushRetainQueue();
				// Mental models are deliberately NOT re-listed here. Rewriting the
				// cached <mental_models> block mid-session changes the base system
				// prompt bytes and busts the provider prompt-cache prefix (#11961).
				// The block is frozen for the current transcript — like local-memory
				// guidance after #3745 — so a background reflect applies when the
				// next transcript/session boundary reloads it. `/memory mm reload`
				// stays the explicit in-session invalidation.
			}
		});
	}

	dispose(): void {
		this.#recallGeneration++;
		this.#mentalModelsLoadGeneration++;
		this.unsubscribe?.();
		this.unsubscribe = undefined;
		this.#unsubscribeSessionName?.();
		this.#unsubscribeSessionName = undefined;
		this.retainQueue.dispose();
	}

	async #refreshBaseSystemPromptAfter(
		reason: "MM load" | "MM reload" | "MM transcript reload",
		commitIf?: () => boolean,
	): Promise<boolean> {
		try {
			await this.session.refreshBaseSystemPrompt(commitIf);
			return !commitIf || commitIf();
		} catch (err) {
			logger.debug(`Hindsight: refreshBaseSystemPrompt after ${reason} failed`, { error: String(err) });
			return false;
		}
	}
}
