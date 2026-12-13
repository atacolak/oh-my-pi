/**
 * Recall lifecycle contracts.
 *
 * A first-turn recall is not a session-long freeze: compaction boundaries and a
 * genuine retitle ask a different question of the bank, and a resumed transcript
 * must recall against its own history instead of replaying a week-old block.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { TempDir } from "@oh-my-pi/pi-utils";
import { getAgentDir, setAgentDir } from "@oh-my-pi/pi-utils/dirs";
import type { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import { Settings as SettingsClass } from "@oh-my-pi/pi-coding-agent/config/settings";
import {
	HindsightApi,
	type ListMemoriesOptions,
	type ListMemoriesResponse,
	type MemoryItemInput,
	type RecallOptions,
	type RecallResponse,
	type RetainBatchOptions,
	type RetainOptions,
	type RetainResponse,
} from "@oh-my-pi/pi-coding-agent/hindsight/client";
import type { HindsightConfig } from "@oh-my-pi/pi-coding-agent/hindsight/config";
import { hindsightBackend } from "@oh-my-pi/pi-coding-agent/hindsight/backend";
import { HindsightSessionState } from "@oh-my-pi/pi-coding-agent/hindsight/state";
import {
	MEMORY_RECALL_ENTRY_TYPE,
	MEMORY_RECALL_EVIDENCE_ENTRY_TYPE,
	findPersistedRecall,
} from "@oh-my-pi/pi-coding-agent/memory-backend/recall-entry";
import type { RecallDecisionTrace } from "@oh-my-pi/pi-coding-agent/hindsight/recall-coverage";
import { createHash } from "node:crypto";
import { extractMessages } from "@oh-my-pi/pi-coding-agent/hindsight/transcript";
import type { AgentSession, AgentSessionEvent } from "@oh-my-pi/pi-coding-agent/session/agent-session";
import { MemoryRecallTool } from "@oh-my-pi/pi-coding-agent/tools/memory-recall";
import type { ToolSession } from "@oh-my-pi/pi-coding-agent/tools";
import { SessionManager } from "@oh-my-pi/pi-coding-agent/session/session-manager";

function makeConfig(overrides: Partial<HindsightConfig> = {}): HindsightConfig {
	return {
		hindsightApiUrl: "http://localhost:8888",
		hindsightApiToken: null,
		bankId: "personal",
		bankIdPrefix: "",
		scopeTags: [],
		provenanceTags: [],
		globalScope: false,
		scoping: "per-project-tagged",
		bankMission: "",
		retainMission: null,
		autoRecall: true,
		autoRetain: false,
		retainMode: "full-session",
		retainEveryNTurns: 3,
		retainOverlapTurns: 2,
		retainContext: "omp",
		retainUpdateMode: "replace",
		retainStrategy: null,
		conversationTags: [],
		recallBudget: "default",
		recallMaxTokens: 1024,
		recallTypes: [],
		recallContextTurns: 2,
		recallMaxQueryChars: 800,
		recallPromptPreamble: "preamble",
		recallPreferObservations: true,
		recallPrune: true,
		recallDedup: true,
		recallCadence: "boundary",
		decisionModelUrl: null,
		decisionModelApiKey: null,
		decisionModelThreshold: 0.25,
		debug: false,
		requestTimeoutMs: 30_000,
		reflectTimeoutMs: 30_000,
		recallTimeoutMs: 30_000,
		retainTimeoutMs: 30_000,
		mentalModelsEnabled: false,
		mentalModelAutoSeed: false,
		mentalModelMaxRenderChars: 16_000,
		...overrides,
	};
}

class RecordingApi extends HindsightApi {
	readonly recallCalls: { query: string; options?: RecallOptions }[] = [];
	readonly retainCalls: { content: string; metadata?: Record<string, string>; documentId?: string }[] = [];
	readonly batchCalls: MemoryItemInput[][] = [];
	readonly listCalls: { type?: string; consolidationState?: string; limit?: number; offset?: number }[] = [];
	recallResponse: RecallResponse = { results: [{ id: "m1", text: "deploy host is beta-9", type: "world" }] };
	listRows: { id: string; text: string }[] = [];
	listTotal = 0;

	constructor() {
		super({ baseUrl: "http://localhost" });
	}

	/** Bank contents the sweep reads: rows past `listRows` are synthesized to honor `listTotal`. */
	sweepBank(rows: { id: string; text: string }[], total = rows.length): void {
		this.listRows = rows;
		this.listTotal = total;
	}

	override async createBank(): Promise<Record<string, unknown>> {
		return {};
	}

	override async listMemories(_bankId: string, options?: ListMemoriesOptions): Promise<ListMemoriesResponse> {
		const offset = options?.offset ?? 0;
		const limit = options?.limit ?? 0;
		this.listCalls.push({ type: options?.type, consolidationState: options?.consolidationState, limit, offset });
		const count = Math.max(0, Math.min(limit, this.listTotal - offset));
		const items = Array.from({ length: count }, (_, index) => {
			const row = this.listRows[offset + index];
			return {
				id: row?.id ?? `swept-${offset + index}`,
				text: row?.text ?? `swept memory ${offset + index}`,
				fact_type: "observation",
			};
		});
		return { items, total: this.listTotal, limit, offset };
	}

	override async retain(_bankId: string, content: string, options?: RetainOptions): Promise<RetainResponse> {
		this.retainCalls.push({ content, metadata: options?.metadata, documentId: options?.documentId });
		return {};
	}

	override async retainBatch(
		_bankId: string,
		items: MemoryItemInput[],
		_options?: RetainBatchOptions,
	): Promise<RetainResponse> {
		this.batchCalls.push(items);
		return {};
	}

	override async recall(_bankId: string, query: string, options?: RecallOptions): Promise<RecallResponse> {
		this.recallCalls.push({ query, options });
		return this.recallResponse;
	}
}

interface Harness {
	state: HindsightSessionState;
	session: AgentSession & { emit(event: AgentSessionEvent): void };
	sessionManager: SessionManager;
	listeners: Set<(event: AgentSessionEvent) => void>;
}

const harnesses: Harness[] = [];

afterEach(async () => {
	for (const harness of harnesses.splice(0)) {
		harness.state.dispose();
		await harness.sessionManager.close();
	}
	vi.restoreAllMocks();
});

function makeHarness(
	client: RecordingApi,
	options: {
		sessionManager?: SessionManager;
		config?: HindsightConfig;
		episodeIdFor?: (sessionId: string) => string | null;
		recallDelivered?: boolean;
	} = {},
): Harness {
	const sessionManager = options.sessionManager ?? SessionManager.inMemory();
	const listeners = new Set<(event: AgentSessionEvent) => void>();
	const holder: { current?: HindsightSessionState } = {};
	const settings: Settings = SettingsClass.isolated({ "memory.backend": "hindsight" });
	const session = {
		sessionId: sessionManager.getSessionId(),
		settings,
		sessionManager,
		emitNotice: () => {},
		refreshBaseSystemPrompt: async () => {},
		subscribe(listener: (event: AgentSessionEvent) => void) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		getHindsightSessionState: () => holder.current,
		getXdevToolEntries: () => [],
		emit(event: AgentSessionEvent) {
			for (const listener of listeners) listener(event);
		},
	};
	const state = new HindsightSessionState({
		sessionId: session.sessionId,
		client,
		bankId: "personal",
		config: options.config ?? makeConfig(),
		session: session as unknown as AgentSession,
		banksSet: new Set(["personal"]),
		recallDelivered: options.recallDelivered ?? false,
		episodeIdFor: options.episodeIdFor,
	});
	holder.current = state;
	const harness = { state, session: session as unknown as Harness["session"], sessionManager, listeners };
	harnesses.push(harness);
	return harness;
}

function appendTurn(sessionManager: SessionManager, user: string, assistant: string): void {
	sessionManager.appendMessage({ role: "user", content: user, timestamp: Date.now() });
	sessionManager.appendMessage({
		role: "assistant",
		content: [{ type: "text", text: assistant }],
		api: "anthropic-messages",
		provider: "anthropic",
		model: "mock",
		usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { total: 0 } },
		stopReason: "stop",
		timestamp: Date.now(),
	} as never);
}

async function deliverRecall(harness: Harness, prompt: string): Promise<string | undefined> {
	const preparation = await harness.state.beforeAgentStartPrompt(prompt);
	if (!preparation) return undefined;
	expect(preparation.commit()).toBe(true);
	return preparation.contextEntry?.content;
}

// Retained tool items land in a durable outbox under the agent dir; keep it in a temp dir.
let agentDirTemp: TempDir;
let previousAgentDir: string;
beforeEach(() => {
	previousAgentDir = getAgentDir();
	agentDirTemp = TempDir.createSync("@hindsight-dynamic-recall-");
	setAgentDir(agentDirTemp.path());
});
afterEach(async () => {
	setAgentDir(previousAgentDir);
	await agentDirTemp.remove();
});

describe("recall dedupe", () => {
	it("adds nothing when a refresh recalls only memories the transcript already holds", async () => {
		const client = new RecordingApi();
		const harness = makeHarness(client);
		harness.state.attachSessionListeners();

		expect(await deliverRecall(harness, "first question")).toContain("deploy host is beta-9");

		appendTurn(harness.sessionManager, "first question", "first answer");
		harness.session.emit({
			type: "auto_compaction_end",
			action: "context-full",
			result: { summary: "summary", firstKeptEntryId: "", tokensBefore: 10 },
			aborted: false,
			willRetry: false,
		});

		const preparation = await harness.state.beforeAgentStartPrompt("second question");
		expect(preparation).toBeDefined();
		expect(preparation!.contextEntry).toBeUndefined();
		expect(preparation!.commit()).toBe(true);
		expect(client.recallCalls).toHaveLength(2);
		expect([...harness.state.recalledMemoryIds]).toHaveLength(1);
		expect([...harness.state.recalledMemoryIds][0]).toStartWith("id:m1:");
		// An empty refresh must not overwrite the transcript's recall with nothing.
		const custom = harness.sessionManager.getBranch().filter(entry => entry.type === "custom");
		expect(custom.filter(entry => entry.customType === MEMORY_RECALL_ENTRY_TYPE)).toHaveLength(1);
		const traces = custom.filter(entry => entry.customType === MEMORY_RECALL_EVIDENCE_ENTRY_TYPE);
		expect(traces).toHaveLength(2);
		const data = traces[1]!.data as { scope: string; decisions: RecallDecisionTrace[] };
		expect(data.decisions[0]!.candidates[0]).toMatchObject({ kept: true, alreadyRecalled: true, packed: false });
		appendTurn(harness.sessionManager, "second question", "second answer");
		expect(findPersistedRecall(harness.sessionManager, data.scope)?.memories[0]?.id).toBe("m1");
	});
});

describe("recall request settings", () => {
	it("forwards the observation preference and rerank switches to the bank", async () => {
		const client = new RecordingApi();
		const harness = makeHarness(client, {
			config: makeConfig({ recallPreferObservations: false, recallPrune: false, recallDedup: true }),
		});

		expect(await deliverRecall(harness, "first question")).toContain("beta-9");
		expect(client.recallCalls[0]!.options?.preferObservations).toBe(false);
		expect(client.recallCalls[0]!.options?.rerank).toEqual({ prune: false, dedup: true });
	});
});

describe("retitle refresh", () => {
	it("refreshes on a genuine retitle and ignores a repeated identical title", async () => {
		const client = new RecordingApi();
		const harness = makeHarness(client);
		harness.state.attachSessionListeners();
		await harness.sessionManager.setSessionName("deploy runbook", "auto");

		expect(await deliverRecall(harness, "first question")).toContain("beta-9");
		expect(client.recallCalls).toHaveLength(1);

		await harness.sessionManager.setSessionName("deploy runbook", "auto");
		expect(await harness.state.beforeAgentStartPrompt("second question")).toBeUndefined();
		expect(client.recallCalls).toHaveLength(1);

		client.recallResponse = { results: [{ id: "m2", text: "the runbook moved to ops/" }] };
		await harness.sessionManager.setSessionName("ops runbook", "auto");
		expect(await deliverRecall(harness, "third question")).toContain("the runbook moved to ops/");
		expect(client.recallCalls).toHaveLength(2);
	});
});

describe("developer instructions", () => {
	it("never carries the delivered recall into the system prompt", async () => {
		const client = new RecordingApi();
		const harness = makeHarness(client);
		expect(await deliverRecall(harness, "hello")).toContain("beta-9");

		const instructions = await hindsightBackend.buildDeveloperInstructions(
			"/tmp",
			"/tmp",
			harness.session.settings,
			harness.session,
		);
		expect(instructions ?? "").not.toContain("beta-9");
		expect(instructions ?? "").not.toContain("<memories>\npreamble");
	});
});

describe("episode resolver wire-up", () => {
	it("carries the episode id from the backend start options into stamped metadata", async () => {
		const sessionManager = SessionManager.inMemory();
		const holder: { current?: HindsightSessionState } = {};
		const settings = SettingsClass.isolated({
			"memory.backend": "hindsight",
			"hindsight.apiUrl": "http://localhost:8888",
		});
		const session = {
			sessionId: sessionManager.getSessionId(),
			settings,
			sessionManager,
			emitNotice: () => {},
			refreshBaseSystemPrompt: async () => {},
			subscribe: () => () => {},
			getAgentProfileName: () => "builder",
			getXdevToolEntries: () => [],
			getHindsightSessionState: () => holder.current,
			setHindsightSessionState(state?: HindsightSessionState) {
				holder.current = state;
				return undefined;
			},
		};

		await hindsightBackend.start({
			session: session as unknown as AgentSession,
			settings,
			modelRegistry: {} as never,
			agentDir: agentDirTemp.path(),
			taskDepth: 0,
			episodeIdFor: () => "ep-from-runtime",
		});

		expect(holder.current?.buildRetainMetadata("doc-1")).toEqual({
			session_id: sessionManager.getSessionId(),
			memory_document_id: "doc-1",
			episode_id: "ep-from-runtime",
		});
		holder.current?.dispose();
		await sessionManager.close();
	});
});

describe("retain provenance", () => {
	it("stamps the memory document and no episode when the episode substrate is absent", async () => {
		const client = new RecordingApi();
		const harness = makeHarness(client, {});
		await harness.state.retainSession([{ role: "user", content: "remember tabs" }], { forceReplace: true });

		expect(client.retainCalls).toHaveLength(1);
		expect(client.retainCalls[0]!.metadata).toEqual({
			session_id: harness.sessionManager.getSessionId(),
			memory_document_id: harness.sessionManager.getSessionId(),
		});
		expect(client.retainCalls[0]!.metadata).not.toHaveProperty("episode_id");
	});

	it("stamps the resolved episode id on transcript and tool retains once the substrate is composed", async () => {
		const client = new RecordingApi();
		const episodeIdFor = (sessionId: string) => `ep-${sessionId}`;
		const harness = makeHarness(client, { episodeIdFor });
		await harness.state.retainSession([{ role: "user", content: "remember tabs" }], { forceReplace: true });
		await harness.state.enqueueRetain("call-359", [{ content: "operator uses tabs" }]);
		await harness.state.flushRetainQueue();

		expect(client.retainCalls[0]!.metadata).toMatchObject({
			session_id: harness.sessionManager.getSessionId(),
			memory_document_id: harness.sessionManager.getSessionId(),
			episode_id: `ep-${harness.sessionManager.getSessionId()}`,
		});
		expect(client.batchCalls[0]![0]!.metadata).toMatchObject({
			session_id: harness.sessionManager.getSessionId(),
			episode_id: `ep-${harness.sessionManager.getSessionId()}`,
		});
	});

	it("omits the episode when the resolver has no episode for this session", async () => {
		const client = new RecordingApi();
		const harness = makeHarness(client, { episodeIdFor: () => null });
		await harness.state.retainSession([{ role: "user", content: "remember tabs" }], { forceReplace: true });

		expect(client.retainCalls[0]!.metadata).not.toHaveProperty("episode_id");
	});
});

describe("retain anti-feedback", () => {
	it("strips a recalled block from a tool-initiated retain so memory cannot feed on itself", async () => {
		const client = new RecordingApi();
		const harness = makeHarness(client, {});
		await harness.state.enqueueRetain("call-386", [
			{ content: "<memories>\npreamble\n\n- deploy host is beta-9\n</memories>\noperator uses tabs" },
		]);
		await harness.state.enqueueRetain("call-387", [
			{ content: "<memories>\npreamble\n\n- only a recall block\n</memories>" },
		]);
		await harness.state.flushRetainQueue();

		expect(client.batchCalls).toHaveLength(1);
		expect(client.batchCalls[0]).toHaveLength(1);
		expect(client.batchCalls[0]![0]!.content).toBe("operator uses tabs");
	});
});

describe("retain anti-feedback", () => {
	it("keeps a delivered recall out of the retained transcript", async () => {
		const client = new RecordingApi();
		const harness = makeHarness(client, {});
		const preparation = await harness.state.beforeAgentStartPrompt("hello");
		const entry = preparation!.contextEntry!;
		harness.sessionManager.appendCustomMessageEntry(entry.customType, entry.content, false, entry.details);
		expect(preparation!.commit()).toBe(true);
		appendTurn(harness.sessionManager, "hello", "the host is beta-9");

		await harness.state.retainSession(extractMessages(harness.sessionManager), { forceReplace: true });

		expect(client.retainCalls).toHaveLength(1);
		const retained = client.retainCalls[0]!.content;
		expect(retained).toContain("the host is beta-9");
		expect(retained).not.toContain("<memories>");
		expect(retained).not.toContain("preamble");
	});
});

describe("resumed transcripts", () => {
	it("recalls against the resumed history instead of replaying a frozen block", async () => {
		const client = new RecordingApi();
		const sessionManager = SessionManager.inMemory();
		const live = makeHarness(client, { sessionManager });
		live.state.attachSessionListeners();
		expect(await deliverRecall(live, "old question")).toContain("beta-9");
		expect(sessionManager.getBranch().some(entry => entry.type === "custom")).toBe(true);

		appendTurn(sessionManager, "first follow-up", "first follow-up answer");
		appendTurn(sessionManager, "second follow-up", "second follow-up answer");
		client.recallResponse = { results: [{ id: "m9", text: "new deployment fact" }] };

		const resumed = makeHarness(client, { sessionManager });
		resumed.state.attachSessionListeners();
		const block = await deliverRecall(resumed, "new question");

		expect(block).toContain("new deployment fact");
		expect(block).not.toContain("beta-9");
		expect(client.recallCalls).toHaveLength(2);
		expect(client.recallCalls[1]!.query).toContain("Prior context:");
		expect(client.recallCalls[1]!.query).toContain("second follow-up");
	});
});

describe("per-turn cadence", () => {
	it("asks the bank again each turn and delivers only memories the transcript lacks", async () => {
		const client = new RecordingApi();
		const harness = makeHarness(client, { config: makeConfig({ recallCadence: "per-turn" }) });

		expect(await deliverRecall(harness, "first question")).toContain("beta-9");
		client.recallResponse = {
			results: [
				{ id: "m1", text: "deploy host is beta-9", type: "world" },
				{ id: "m2", text: "deploy host moved to gamma-2", type: "world" },
			],
		};

		appendTurn(harness.sessionManager, "first question", "first answer");
		const block = await deliverRecall(harness, "second question about deploys");

		expect(client.recallCalls).toHaveLength(2);
		expect(block).toContain("gamma-2");
		expect(block).not.toContain("beta-9");
	});

	it("skips a trivial acknowledgement and asks again on a real question", async () => {
		const client = new RecordingApi();
		const harness = makeHarness(client, { config: makeConfig({ recallCadence: "per-turn" }) });

		expect(await deliverRecall(harness, "first question")).toContain("beta-9");
		appendTurn(harness.sessionManager, "first question", "first answer");

		expect(await deliverRecall(harness, "ok")).toBeUndefined();
		expect(await deliverRecall(harness, "continue please")).toBeUndefined();
		expect(client.recallCalls).toHaveLength(1);

		client.recallResponse = { results: [{ id: "m2", text: "deploy host moved to gamma-2", type: "world" }] };
		expect(await deliverRecall(harness, "where did the deploy host move?")).toContain("gamma-2");
		expect(client.recallCalls).toHaveLength(2);
	});
});

type FetchInput = string | URL | Request;
type FetchInit = RequestInit | BunFetchRequestInit;

/** Answers every System One request with one `noul`; returns the requests so their bodies can be asserted. */
function stubDecisionModel(
	noul: number | ((memory: string) => number | null),
): { url: string; body: Record<string, unknown> }[] {
	const requests: { url: string; body: Record<string, unknown> }[] = [];
	vi.spyOn(globalThis, "fetch").mockImplementation(
		Object.assign(
			async (input: FetchInput, init?: FetchInit): Promise<Response> => {
				const body = JSON.parse(String(init?.body)) as {
					questions?: Record<string, { instructions?: { memory?: string } }>;
				};
				requests.push({ url: String(input), body });
				const answers = Object.fromEntries(
					Object.entries(body.questions ?? {}).map(([key, question]) => {
						const memory = question.instructions?.memory ?? "";
						return [key, { type: "noul", noul: typeof noul === "function" ? noul(memory) : noul }];
					}),
				);
				return Response.json({ answers });
			},
			{ preconnect: globalThis.fetch.preconnect },
		),
	);
	return requests;
}

describe("decision-model abstention", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	const decisionConfig = () => makeConfig({ decisionModelUrl: "http://decision.local", decisionModelThreshold: 0.25 });

	it("keeps a lone survivor above the threshold and asks about the question and the memory", async () => {
		const requests = stubDecisionModel(0.9);
		const client = new RecordingApi();
		client.sweepBank([], 5000);
		const harness = makeHarness(client, { config: decisionConfig() });

		expect(await deliverRecall(harness, "where is the deploy host?")).toContain("beta-9");
		expect(requests).toHaveLength(1);
		expect(requests[0]!.url).toBe("http://decision.local/v1/systemone");
		expect(requests[0]!.body).toEqual({
			model: "hs-decide-1-flash",
			state: "Question: where is the deploy host?",
			questions: {
				m0: {
					type: "noul",
					instructions: {
						task: "Showing this memory to someone answering the question would help them, rather than distract them.",
						memory: "deploy host is beta-9",
					},
				},
			},
		});
	});

	it("drops a lone survivor below the threshold without recording it as delivered", async () => {
		const requests = stubDecisionModel(0.1);
		const client = new RecordingApi();
		client.sweepBank([], 5000);
		const harness = makeHarness(client, { config: decisionConfig() });

		const preparation = await harness.state.beforeAgentStartPrompt("where is the deploy host?");
		expect(requests).toHaveLength(1);
		expect(preparation).toBeDefined();
		expect(preparation!.contextEntry).toBeUndefined();
		expect(preparation!.commit()).toBe(true);
		expect(harness.state.recalledMemoryIds.size).toBe(0);
	});

	it("persists scored omissions and empty delivery at commit, anchored to the native turn and episode", async () => {
		stubDecisionModel(memory => (memory.includes("beta-9") ? 0.1 : 0.05));
		const client = new RecordingApi();
		client.sweepBank([], 5000);
		client.recallResponse = {
			results: [
				{ id: "m1", text: "deploy host is beta-9" },
				{ id: "m2", text: "unrelated" },
			],
		};
		const harness = makeHarness(client, { config: decisionConfig(), episodeIdFor: () => "ep-from-runtime" });
		appendTurn(harness.sessionManager, "old question", "old answer");
		const before = harness.sessionManager.getLeafId();
		const prep = await harness.state.beforeAgentStartPrompt("where is the deploy host?");
		expect(prep?.contextEntry).toBeUndefined();
		expect(harness.sessionManager.getLeafId()).toBe(before);
		expect(prep?.commit()).toBe(true);
		const trace = harness.sessionManager.getBranch().at(-1)!;
		if (trace.type !== "custom") throw new Error("expected trace entry");
		expect(trace.customType).toBe(MEMORY_RECALL_EVIDENCE_ENTRY_TYPE);
		expect(trace.parentId).toBe(before);
		const data = trace.data as { sessionId: string; episodeId: string; decisions: RecallDecisionTrace[] };
		expect(data.sessionId).toBe(harness.sessionManager.getSessionId());
		expect(data.episodeId).toBe("ep-from-runtime");
		expect(data.decisions).toHaveLength(1);
		expect(data.decisions[0]!.policy).toEqual({ threshold: 0.25, floor: 0.2, relativeFloor: 0.4, maxTokens: 1024 });
		expect(data.decisions[0]!.candidates).toMatchObject([
			{
				id: "m1",
				textSha256: createHash("sha256").update("deploy host is beta-9").digest("hex"),
				score: 0.1,
				kept: false,
				alreadyRecalled: false,
				packed: false,
			},
			{ id: "m2", score: 0.05, kept: false, alreadyRecalled: false, packed: false },
		]);
		expect(JSON.stringify(data)).not.toContain("deploy host is beta-9");
		appendTurn(harness.sessionManager, "where is the deploy host?", "answer");
		const branch = harness.sessionManager.getBranch();
		const traceIndex = branch.findIndex(entry => entry.id === trace.id);
		expect(branch[traceIndex + 1]!.parentId).toBe(trace.id);
	});

	it("reopens frozen decision evidence and falsifies a stricter counterfactual policy", async () => {
		// Independent synthetic answer criterion: BOTH parts of the requested setup are necessary.
		const corpus = [
			{ id: "host", text: "The deployment host is beta-9." },
			{ id: "port", text: "The deployment port is 7443." },
			{ id: "distractor", text: "The deployment was discussed yesterday." },
			{ id: "unrelated", text: "The garden contains a zelkova." },
		];
		const required = new Set(["host", "port"]);
		const sha = (text: string) => createHash("sha256").update(text).digest("hex");
		const frozen = new Map(corpus.map(row => [row.id, sha(row.text)]));
		const byText = new Map(corpus.map((row, i) => [row.text, [0.9, 0.55, 0.5, 0.1][i]!]));
		stubDecisionModel(memory => byText.get(memory) ?? null);
		const client = new RecordingApi();
		client.sweepBank([], 5000);
		client.recallResponse = { results: corpus };
		const sessions = agentDirTemp.join("sessions");
		const manager = SessionManager.create(agentDirTemp.path(), sessions);
		const harness = makeHarness(client, {
			sessionManager: manager,
			config: decisionConfig(),
			episodeIdFor: () => "ep-fixture",
		});
		expect(await deliverRecall(harness, "What are the deployment host and port?")).toContain("7443");
		appendTurn(manager, "What are the deployment host and port?", "beta-9:7443");
		await manager.flush();
		const file = manager.getSessionFile();
		if (!file) throw new Error("expected persisted session");
		const reopened = await SessionManager.open(file, sessions);
		try {
			const trace = reopened
				.getBranch()
				.find(entry => entry.type === "custom" && entry.customType === MEMORY_RECALL_EVIDENCE_ENTRY_TYPE);
			if (!trace || trace.type !== "custom") throw new Error("missing persisted decision evidence");
			const data = trace.data as { episodeId: string; decisions: RecallDecisionTrace[] };
			expect(data.episodeId).toBe("ep-fixture");
			const decision = data.decisions[0]!;
			expect(decision.candidates.every(c => c.id !== null && frozen.get(c.id) === c.textSha256)).toBe(true);
			const replay = (relativeFloor: number, excluded = new Set<string>()) => {
				const scores = decision.candidates.filter(c => c.score !== null);
				const best = Math.max(...scores.map(c => c.score!));
				const floor = Math.max(decision.policy.floor, relativeFloor * best);
				const ranked = scores
					.filter(c => c.score! >= floor && !c.alreadyRecalled && !excluded.has(c.id!))
					.sort((a, b) => b.score! - a.score!);
				const kept: string[] = [];
				let used = 0;
				if (best < decision.policy.threshold) return kept;
				for (const c of ranked) {
					if (kept.length && used + c.tokens > decision.policy.maxTokens) break;
					kept.push(c.id!);
					used += c.tokens;
				}
				return kept;
			};
			const base = replay(decision.policy.relativeFloor);
			expect(base).toEqual(decision.candidates.filter(c => c.packed).map(c => c.id!));
			const evidenceSufficient = (ids: string[]) => [...required].every(id => ids.includes(id));
			expect(evidenceSufficient(base)).toBe(true);
			expect(evidenceSufficient(replay(0.8))).toBe(false);
			expect(evidenceSufficient(replay(decision.policy.relativeFloor, new Set(["port"])))).toBe(false);
			expect(evidenceSufficient(replay(decision.policy.relativeFloor, new Set(["distractor"])))).toBe(true);
			expect(sha(corpus[1]!.text + " changed")).not.toBe(decision.candidates.find(c => c.id === "port")!.textSha256);
		} finally {
			await reopened.close();
		}
	});

	it("does not persist a superseded recall preparation", async () => {
		stubDecisionModel(0.9);
		const client = new RecordingApi();
		client.sweepBank([], 5000);
		const harness = makeHarness(client, { config: decisionConfig() });
		const first = await harness.state.beforeAgentStartPrompt("first question");
		const second = await harness.state.beforeAgentStartPrompt("second question");
		expect(first?.commit()).toBe(false);
		expect(second?.commit()).toBe(true);
		expect(
			harness.sessionManager
				.getBranch()
				.filter(entry => entry.type === "custom" && entry.customType === MEMORY_RECALL_EVIDENCE_ENTRY_TYPE),
		).toHaveLength(1);
	});

	it("fails open when the decision endpoint is unreachable", async () => {
		vi.spyOn(globalThis, "fetch").mockImplementation(
			Object.assign(
				async (): Promise<Response> => {
					throw new TypeError("connect ECONNREFUSED");
				},
				{ preconnect: globalThis.fetch.preconnect },
			),
		);
		const client = new RecordingApi();
		client.sweepBank([], 5000);
		const harness = makeHarness(client, { config: decisionConfig() });

		expect(await deliverRecall(harness, "where is the deploy host?")).toContain("beta-9");
	});

	it("fails open when the decision endpoint refuses without a score", async () => {
		vi.spyOn(globalThis, "fetch").mockImplementation(
			Object.assign(async (): Promise<Response> => new Response("decision service unavailable", { status: 503 }), {
				preconnect: globalThis.fetch.preconnect,
			}),
		);
		const client = new RecordingApi();
		client.sweepBank([], 5000);
		const harness = makeHarness(client, { config: decisionConfig() });

		expect(await deliverRecall(harness, "where is the deploy host?")).toContain("beta-9");
	});

	it("judges all shortlisted results, including a pair the old lone-survivor path skipped", async () => {
		const requests = stubDecisionModel(0);
		const client = new RecordingApi();
		client.recallResponse = {
			results: [
				{ id: "m1", text: "deploy host is beta-9", type: "world" },
				{ id: "m2", text: "deploy host moved to gamma-2", type: "world" },
			],
		};
		client.sweepBank([], 5000);
		const harness = makeHarness(client, { config: decisionConfig() });

		const block = await deliverRecall(harness, "where is the deploy host?");
		expect(block).toBeUndefined();
		expect(requests).toHaveLength(1);
	});
});

describe("recall refresh boundaries", () => {
	it("refreshes the recall at a committed compaction boundary with the new query shape", async () => {
		const client = new RecordingApi();
		const harness = makeHarness(client);
		harness.state.attachSessionListeners();

		expect(await deliverRecall(harness, "first question")).toContain("deploy host is beta-9");
		expect(client.recallCalls).toHaveLength(1);
		expect(client.recallCalls[0]!.query).not.toContain("Prior context:");

		appendTurn(harness.sessionManager, "first question", "first answer");
		appendTurn(harness.sessionManager, "second question", "second answer");
		client.recallResponse = { results: [{ id: "m2", text: "deploy host moved to gamma-2", type: "world" }] };
		harness.session.emit({
			type: "auto_compaction_end",
			action: "context-full",
			result: { summary: "summary", firstKeptEntryId: "", tokensBefore: 10 },
			aborted: false,
			willRetry: false,
		});

		expect(await deliverRecall(harness, "third question")).toContain("deploy host moved to gamma-2");
		expect(client.recallCalls).toHaveLength(2);
		expect(client.recallCalls[1]!.query).toContain("Prior context:");
		expect(client.recallCalls[1]!.query).toContain("second question");
	});
});

describe("swept recall", () => {
	it("bounds automatic project recall at 4800 ranked records and renders the actual coverage", async () => {
		const client = new RecordingApi();
		client.sweepBank([], 5001);
		client.recallResponse = {
			results: [],
			trace: {
				rrf_merged: Array.from({ length: 4801 }, (_, index) => ({
					node_id: `ranked-${index}`,
					text: `ranked memory ${index}`,
				})),
			},
		};
		const scored: string[] = [];
		stubDecisionModel(memory => {
			scored.push(memory);
			return memory === "ranked memory 4799" ? 0.99 : 0.1;
		});
		const harness = makeHarness(client, {
			config: makeConfig({
				scoping: "per-project",
				recallBudget: "max",
				recallTypes: ["observation"],
				decisionModelUrl: "http://decision.local",
			}),
		});
		const outcome = await harness.state.recallForContext("q");
		expect(outcome.details).toMatchObject({
			mode: "shortlisted",
			evaluatedCount: 4800,
			totalAvailable: null,
			gear: "max",
		});
		expect(scored).toHaveLength(4800);
		expect(scored).not.toContain("ranked memory 4800");
		expect(outcome.context).toContain("coverage: 4800/unknown (unknown)");
		expect(outcome.context).toContain("(depth=max)");
		expect(outcome.delivered.map(memory => memory.id)).toEqual(["ranked-4799"]);
		expect(client.recallCalls).toHaveLength(1);
	});

	it("scores the whole fitted scope in rank order and skips the server-ranked recall", async () => {
		const client = new RecordingApi();
		client.sweepBank([
			{ id: "m1", text: "alpha fact" },
			{ id: "m2", text: "beta fact" },
			{ id: "m3", text: "gamma fact" },
		]);
		const requests = stubDecisionModel(memory =>
			memory === "alpha fact" ? 0.9 : memory === "beta fact" ? 0.5 : 0.1,
		);
		const harness = makeHarness(client, { config: makeConfig({ decisionModelUrl: "http://decision.local" }) });

		const block = await deliverRecall(harness, "where is the deploy host?");

		expect(client.recallCalls).toHaveLength(0);
		expect(client.listCalls.map(call => call.consolidationState ?? call.type)).toEqual([
			"observation",
			"pending",
			"failed",
		]);
		expect(requests).toHaveLength(1);
		expect(block).toContain("alpha fact");
		expect(block).toContain("beta fact");
		expect(block).not.toContain("gamma fact");
		expect(block!.indexOf("alpha fact")).toBeLessThan(block!.indexOf("beta fact"));
	});

	it("exposes rejected as well as kept decision scores on automatic recall outcomes", async () => {
		const client = new RecordingApi();
		client.sweepBank([
			{ id: "accepted", text: "relevant deploy fact" },
			{ id: "rejected", text: "unrelated trivia" },
		]);
		stubDecisionModel(memory => (memory === "relevant deploy fact" ? 0.9 : 0.1));
		const harness = makeHarness(client, {
			config: makeConfig({ decisionModelUrl: "http://decision.local", recallTypes: ["observation"] }),
		});
		const outcome = await harness.state.recallForContext("deploy host");
		expect(outcome.delivered.map(memory => memory.id)).toEqual(["accepted"]);
		expect(outcome.details).toMatchObject({
			mode: "swept",
			evaluatedCount: 2,
			totalAvailable: 2,
			gear: "default",
			scoredCandidates: [
				{ id: "accepted", text: "relevant deploy fact", score: 0.9, kept: true },
				{ id: "rejected", text: "unrelated trivia", score: 0.1, kept: false },
			],
		});
	});

	it("reports deduplicated coverage for overlapping collections in hidden memories and the same tool description", async () => {
		const client = new RecordingApi();
		client.sweepBank([
			{ id: "one", text: "first fact" },
			{ id: "two", text: "second fact" },
		]);
		stubDecisionModel(0.9);
		const harness = makeHarness(client, { config: makeConfig({ decisionModelUrl: "http://decision.local" }) });
		const tool = new MemoryRecallTool({
			...harness.session,
			cwd: "/tmp",
			hasUI: false,
			settings: SettingsClass.isolated({ "memory.backend": "hindsight" }),
		} as unknown as ToolSession);
		expect(harness.state.lastRecallCoverage).toBeUndefined();
		expect(tool.description).not.toContain("last recall:");
		const outcome = await harness.state.recallForContext("q");
		expect(outcome.context).toContain("coverage: 2/2 (100%)");
		expect(outcome.context).toContain("(depth=default)");
		expect(tool.description).toContain("last recall: 2/2 (100%)");
		expect(tool.description).toContain("(depth=default)");
		harness.state.resetConversationTracking();
		expect(harness.state.lastRecallCoverage).toBeUndefined();
		expect(tool.description).not.toContain("2/2 (100%)");
	});

	it("refreshes default-scope coverage even on abstention without caching cross-project or custom-type totals", async () => {
		const client = new RecordingApi();
		client.sweepBank([
			{ id: "one", text: "first fact" },
			{ id: "two", text: "second fact" },
		]);
		stubDecisionModel(0.1);
		const harness = makeHarness(client, { config: makeConfig({ decisionModelUrl: "http://decision.local" }) });
		const tool = new MemoryRecallTool({
			...harness.session,
			cwd: "/tmp",
			hasUI: false,
			settings: SettingsClass.isolated({ "memory.backend": "hindsight" }),
		} as unknown as ToolSession);
		expect((await harness.state.recallForContext("q")).context).toBeNull();
		expect(harness.state.lastScopeTotalAvailable).toBe(2);
		client.sweepBank([{ id: "one", text: "first fact" }]);
		await tool.execute("default", { query: "q" });
		expect(harness.state.lastScopeTotalAvailable).toBe(1);
		expect(tool.description).toContain("1/1 (100%)");
		client.sweepBank([
			{ id: "one", text: "first fact" },
			{ id: "two", text: "second fact" },
		]);
		const crossProject = await tool.execute("other", { query: "q", tags: ["project:other"] });
		expect(crossProject.details).toMatchObject({ totalAvailable: 2 });
		expect(harness.state.lastScopeTotalAvailable).toBe(1);
		const customTypes = await tool.execute("types", { query: "q", types: ["world"] });
		expect(customTypes.details).toMatchObject({ totalAvailable: 2 });
		expect(harness.state.lastScopeTotalAvailable).toBe(1);
		harness.state.resetConversationTracking();
		expect(harness.state.lastScopeTotalAvailable).toBeNull();
	});

	it("does not repopulate the default-scope description from a manual recall completed after reset", async () => {
		const client = new RecordingApi();
		client.sweepBank([{ id: "one", text: "first fact" }]);
		const harness = makeHarness(client, { config: makeConfig({ decisionModelUrl: "http://decision.local" }) });
		const started = Promise.withResolvers<void>();
		const vote = Promise.withResolvers<(number | null)[]>();
		vi.spyOn(harness.state.recallScorer!, "scoreBatch").mockImplementation(() => {
			started.resolve();
			return vote.promise;
		});
		const tool = new MemoryRecallTool({
			...harness.session,
			cwd: "/tmp",
			hasUI: false,
			settings: SettingsClass.isolated({ "memory.backend": "hindsight" }),
		} as unknown as ToolSession);
		const pending = tool.execute("reset", { query: "q" });
		await started.promise;
		harness.state.resetConversationTracking();
		vote.resolve([0.9]);
		await pending;
		expect(harness.state.lastRecallCoverage).toBeUndefined();
		expect(harness.state.lastScopeTotalAvailable).toBeNull();
	});

	it("discards a recall whose settings changed while its decision scores were in flight", async () => {
		const client = new RecordingApi();
		client.sweepBank([{ id: "one", text: "first fact" }]);
		const harness = makeHarness(client, { config: makeConfig({ decisionModelUrl: "http://decision.local" }) });
		const started = Promise.withResolvers<void>();
		const vote = Promise.withResolvers<(number | null)[]>();
		vi.spyOn(harness.state.recallScorer!, "scoreBatch").mockImplementation(() => {
			started.resolve();
			return vote.promise;
		});
		const pending = harness.state.recallForContext("q");
		await started.promise;
		harness.state.config = makeConfig({ recallBudget: "deep", decisionModelUrl: "http://decision.local" });
		vote.resolve([0.9]);
		const outcome = await pending;
		expect(outcome).toMatchObject({ ok: false, context: null, delivered: [] });
		expect(harness.state.lastRecallCoverage).toBeUndefined();
		expect(harness.state.lastRecallSnippet).toBeUndefined();
	});

	it("delivers nothing when the best swept score misses the decision threshold", async () => {
		const client = new RecordingApi();
		client.sweepBank([
			{ id: "m1", text: "alpha fact" },
			{ id: "m2", text: "beta fact" },
		]);
		stubDecisionModel(() => 0.1);
		const harness = makeHarness(client, { config: makeConfig({ decisionModelUrl: "http://decision.local" }) });

		expect(await deliverRecall(harness, "where is the deploy host?")).toBeUndefined();
		expect(client.listCalls.length).toBeGreaterThan(0);
		expect(client.recallCalls).toHaveLength(0);
	});

	it("falls through to the server recall when the sweep cannot be scored", async () => {
		const client = new RecordingApi();
		client.sweepBank([{ id: "m1", text: "alpha fact" }]);
		stubDecisionModel(() => null);
		const harness = makeHarness(client, { config: makeConfig({ decisionModelUrl: "http://decision.local" }) });

		expect(await deliverRecall(harness, "where is the deploy host?")).toContain("deploy host is beta-9");
		expect(client.recallCalls).toHaveLength(1);
	});

	it("falls back to the server recall when the scope outgrows the gear cap", async () => {
		const client = new RecordingApi();
		client.sweepBank([], 5000);
		stubDecisionModel(() => 0.9);
		const harness = makeHarness(client, {
			config: makeConfig({ decisionModelUrl: "http://decision.local", recallBudget: "default" }),
		});

		expect(await deliverRecall(harness, "where is the deploy host?")).toContain("deploy host is beta-9");
		expect(client.listCalls).toEqual([
			{ type: "observation", consolidationState: undefined, limit: 1000, offset: 0 },
			{ type: undefined, consolidationState: "pending", limit: 1, offset: 0 },
			{ type: undefined, consolidationState: "failed", limit: 1, offset: 0 },
		]);
		expect(client.recallCalls).toHaveLength(1);
		expect(client.recallCalls[0]!.options?.budget).toBe("high");
		const outcome = await harness.state.recallForContext("where is the deploy host?");
		expect(outcome.details).toMatchObject({
			mode: "shortlisted",
			evaluatedCount: 1,
			totalAvailable: null,
			gear: "default",
			scoredCandidates: [{ id: "m1", score: 0.9, kept: true }],
		});
	});
});

it("keeps a 700-record overlapping scope on the direct baseline path instead of adding its collection counts", async () => {
	const client = new RecordingApi();
	client.sweepBank(Array.from({ length: 700 }, (_, index) => ({ id: `shared-${index}`, text: `fact ${index}` })));
	stubDecisionModel(0.9);
	const harness = makeHarness(client, { config: makeConfig({ decisionModelUrl: "http://decision.local" }) });
	const outcome = await harness.state.recallForContext("q");
	expect(outcome.details).toMatchObject({ mode: "swept", evaluatedCount: 700, totalAvailable: 700 });
	expect(client.recallCalls).toHaveLength(0);
	expect(outcome.context).toContain("700/700 (100%)");
});
