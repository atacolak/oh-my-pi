import { describe, expect, it } from "bun:test";
import type { AgentTool } from "@oh-my-pi/pi-agent-core";
import type { Model } from "@oh-my-pi/pi-ai";
import { buildModel } from "@oh-my-pi/pi-catalog/build";
import { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import {
	contextAssemblyDigest,
	type ContextAssemblyIdentity,
	type ContextAssemblyPromptComposition,
	type ContextAssemblyReceipt,
} from "@oh-my-pi/pi-coding-agent/session/context-assembly";
import { SessionManager } from "@oh-my-pi/pi-coding-agent/session/session-manager";
import { SessionTools } from "@oh-my-pi/pi-coding-agent/session/session-tools";

const MODEL: Model = buildModel({
	id: "mock",
	name: "mock",
	api: "openai-responses",
	provider: "openai",
	baseUrl: "https://example.invalid",
	reasoning: false,
	input: ["text"],
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
	contextWindow: 8192,
	maxTokens: 2048,
});

const BASE_BLOCKS = ["BASE-BLOCK-0", "BASE-PROJECT-BLOCK"];

function composition(attribution: ContextAssemblyPromptComposition["attribution"] = "partial") {
	return {
		attribution,
		sources: [
			{
				id: "context:/repo/AGENTS.md",
				kind: "context" as const,
				mode: "eager" as const,
				scope: "source-text" as const,
				text: "SECRET-CONTEXT-BODY",
			},
		],
	};
}

interface HarnessOptions {
	readonly composition?: ContextAssemblyPromptComposition;
	readonly initialComposition?: ContextAssemblyPromptComposition;
	readonly identity?: () => ContextAssemblyIdentity;
}

function createHarness(options: HarnessOptions = {}) {
	const agent = {
		state: {
			systemPrompt: [...BASE_BLOCKS],
			tools: [] as AgentTool[],
			messages: [] as unknown[],
		},
		setSystemPrompt(prompt: string[]) {
			agent.state.systemPrompt = prompt;
		},
		setTools(tools: AgentTool[]) {
			agent.state.tools = tools;
		},
		abort() {},
	};
	const sessionManager = SessionManager.inMemory();
	const receipts: ContextAssemblyReceipt[] = [];
	const tools = new SessionTools(
		{
			agent: agent as never,
			sessionManager,
			settings: Settings.isolated({ "compaction.enabled": false }),
			modelRegistry: {} as never,
			effectiveExtensionRoots: () => [] as never,
			extensionRunner: () => undefined,
			clientBridge: () => undefined,
			agentKind: () => "main",
			mcpStartupMount: () => false,
			isDisposed: () => false,
			isStreaming: () => false,
			steeringArrivalSignal: () => new AbortController().signal,
			steeringArrivalSeq: () => 0,
			steeringArrivalAdmitted: () => undefined,
			steeringArrivalRelease: () => {},
			queuedMessageCount: () => 0,
			planModeEnabled: () => false,
			model: () => MODEL,
			memoryBackendSession: () => undefined as never,
			clearMemoryPromotionSnapshot: () => {},
			captureMemoryPromotionSnapshot: () => {},
			clearInheritedProviderPromptCacheKey: () => {},
			emitNotice: () => {},
			notifyCommandMetadataChanged: () => {},
			localProtocolOptions: () => ({}) as never,
			evalPreludes: () => [],
			sessionAgents: () => [],
			waitForUser: async dialog => dialog(),
		},
		{
			baseSystemPrompt: agent.state.systemPrompt,
			toolRegistry: new Map<string, AgentTool>(),
			rebuildSystemPrompt: async () => ({ systemPrompt: [...BASE_BLOCKS], composition: options.composition }),
			...(options.initialComposition ? { initialContextAssembly: options.initialComposition } : {}),
			...(options.identity ? { getContextAssemblyIdentity: options.identity } : {}),
			onContextAssembly: receipt => receipts.push(receipt),
		},
	);
	return { tools, agent, receipts, sessionManager };
}

describe("SessionTools context assembly receipt", () => {
	it("captures the initial assembly the session was constructed with", () => {
		const harness = createHarness();

		const receipt = harness.tools.contextAssemblyReceipt;
		expect(receipt?.effective.digest).toBe(contextAssemblyDigest(JSON.stringify([...BASE_BLOCKS])));
		expect(receipt?.base.attribution).toBe("unavailable");
		expect(harness.receipts).toHaveLength(1);
		expect(harness.receipts[0]).toBe(receipt as ContextAssemblyReceipt);
	});

	it("reports the initial composition when the host supplies one", () => {
		const harness = createHarness({ initialComposition: composition("partial") });

		expect(harness.tools.contextAssemblyReceipt?.base.attribution).toBe("partial");
		expect(harness.tools.contextAssemblyReceipt?.base.sources.map(source => source.id)).toEqual([
			"context:/repo/AGENTS.md",
		]);
	});

	it("captures the accepted base rebuild and publishes it once", async () => {
		const harness = createHarness({ composition: composition() });

		await harness.tools.refreshBaseSystemPrompt();

		const receipt = harness.tools.contextAssemblyReceipt;
		expect(receipt).not.toBeNull();
		expect(receipt?.effective.overridden).toBe(false);
		expect(receipt?.effective.digest).toBe(contextAssemblyDigest(JSON.stringify([...BASE_BLOCKS])));
		expect(receipt?.base.attribution).toBe("partial");
		expect(receipt?.base.sources.map(source => source.id)).toEqual(["context:/repo/AGENTS.md"]);
		expect(receipt?.sessionId).toBe(harness.sessionManager.getSessionId());
		expect(receipt?.sessionFile).toBe(harness.sessionManager.getSessionFile() ?? null);
		expect(harness.receipts).toHaveLength(2);
		expect(harness.receipts[1]).toBe(receipt as ContextAssemblyReceipt);
		expect(JSON.stringify(receipt)).not.toContain("SECRET-CONTEXT-BODY");
		expect(harness.tools.contextAssemblyReceipt).toBe(receipt as ContextAssemblyReceipt);
		expect(harness.receipts).toHaveLength(2);
	});

	it("does not publish a rebuild its caller discards", async () => {
		const harness = createHarness({ composition: composition() });
		const before = harness.receipts.length;

		await harness.tools.refreshBaseSystemPrompt(() => false);

		expect(harness.receipts).toHaveLength(before);
	});

	it("goes null when the effective prompt changes outside SessionTools", async () => {
		const harness = createHarness({ composition: composition() });
		await harness.tools.refreshBaseSystemPrompt();
		expect(harness.tools.contextAssemblyReceipt).not.toBeNull();

		harness.agent.setSystemPrompt(["EXTERNALLY REPLACED"]);

		expect(harness.tools.contextAssemblyReceipt).toBeNull();
		expect(harness.receipts).toHaveLength(2);
	});

	it("reports a per-turn override as the effective prompt over the same base", async () => {
		const harness = createHarness({ composition: composition() });
		await harness.tools.refreshBaseSystemPrompt();

		harness.tools.setTurnSystemPromptOverride(["OVERRIDE-BLOCK"], [...BASE_BLOCKS]);

		const overridden = harness.tools.contextAssemblyReceipt;
		expect(overridden?.effective.overridden).toBe(true);
		expect(overridden?.effective.digest).toBe(contextAssemblyDigest(JSON.stringify(["OVERRIDE-BLOCK"])));
		expect(overridden?.base.digest).toBe(contextAssemblyDigest(JSON.stringify([...BASE_BLOCKS])));
		expect(overridden?.effective.attribution).toBe("unavailable");
		expect(overridden?.effective.sources).toEqual([]);
		expect(harness.receipts).toHaveLength(3);

		harness.tools.clearTurnSystemPromptOverride();
		harness.agent.setSystemPrompt([...BASE_BLOCKS]);

		expect(harness.tools.contextAssemblyReceipt?.effective.overridden).toBe(false);
	});

	it("does not publish a hidden base as effective when settings rebuild it under a turn override", async () => {
		const harness = createHarness({ composition: composition() });
		harness.tools.setTurnSystemPromptOverride(["active override"], [...BASE_BLOCKS]);
		const override = harness.tools.contextAssemblyReceipt;
		await harness.tools.refreshBaseSystemPrompt();
		expect(harness.tools.contextAssemblyReceipt?.assemblyId).toBe(override!.assemblyId);
		expect(harness.receipts.at(-1)?.assemblyId).toBe(override!.assemblyId);
	});

	it("goes null when the identity fence changes", async () => {
		let sessionId = "session-a";
		const harness = createHarness({
			composition: composition(),
			identity: () => ({
				sessionId,
				sessionFile: null,
				bootId: "boot-1",
				generation: "generation-1",
				provider: "openai",
				model: "mock",
			}),
		});
		await harness.tools.refreshBaseSystemPrompt();
		expect(harness.tools.contextAssemblyReceipt).not.toBeNull();

		sessionId = "session-b";

		expect(harness.tools.contextAssemblyReceipt).toBeNull();
	});

	it("goes null when the accepted tool surface changes", async () => {
		const harness = createHarness({ composition: composition() });
		await harness.tools.refreshBaseSystemPrompt();
		expect(harness.tools.contextAssemblyReceipt).not.toBeNull();

		harness.agent.state.tools.push({ name: "late" } as AgentTool);

		expect(harness.tools.contextAssemblyReceipt).toBeNull();
	});

	it("drops the per-turn receipt when the override clears", async () => {
		const harness = createHarness({ composition: composition() });
		await harness.tools.refreshBaseSystemPrompt();
		harness.tools.setTurnSystemPromptOverride(["OVERRIDE-BLOCK"], [...BASE_BLOCKS]);
		const overrideReceipt = harness.tools.contextAssemblyReceipt;
		expect(overrideReceipt?.effective.overridden).toBe(true);

		harness.tools.clearTurnSystemPromptOverride();

		expect(harness.tools.contextAssemblyReceipt).toBeNull();
		harness.agent.setSystemPrompt([...BASE_BLOCKS]);
		const baseReceipt = harness.tools.contextAssemblyReceipt;
		expect(baseReceipt?.effective.overridden).toBe(false);
		expect(baseReceipt).not.toBe(overrideReceipt as ContextAssemblyReceipt);
		expect(harness.receipts).toHaveLength(3);
	});

	it("keeps one receipt for an unchanged override re-applied every turn", async () => {
		const harness = createHarness({ composition: composition() });
		await harness.tools.refreshBaseSystemPrompt();

		harness.tools.setTurnSystemPromptOverride(["OVERRIDE-BLOCK"], [...BASE_BLOCKS]);
		harness.tools.setTurnSystemPromptOverride(["OVERRIDE-BLOCK"], [...BASE_BLOCKS]);

		expect(harness.receipts).toHaveLength(3);
	});

	it("keeps a rebuild without composition but reports attribution unavailable", async () => {
		const harness = createHarness();
		await harness.tools.refreshBaseSystemPrompt();

		const receipt = harness.tools.contextAssemblyReceipt;
		expect(receipt?.base.attribution).toBe("unavailable");
		expect(receipt?.base.sources).toEqual([]);
		expect(receipt?.tokens.method).not.toBe("unavailable");
		expect(typeof receipt?.tokens.prompt).toBe("number");
	});

	it("uses the host-supplied identity when one is registered", async () => {
		const harness = createHarness({
			composition: composition(),
			identity: () => ({
				sessionId: "host-session",
				sessionFile: "/tmp/host.jsonl",
				bootId: "boot-9",
				generation: "generation-9",
				provider: "openai",
				model: "mock",
			}),
		});

		await harness.tools.refreshBaseSystemPrompt();

		const receipt = harness.tools.contextAssemblyReceipt;
		expect(receipt?.sessionId).toBe("host-session");
		expect(receipt?.sessionFile).toBe("/tmp/host.jsonl");
		expect(receipt?.bootId).toBe("boot-9");
		expect(receipt?.generation).toBe("generation-9");
		expect(receipt?.model).toBe("mock");
	});
});
