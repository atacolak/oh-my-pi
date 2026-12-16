import { afterEach, describe, expect, it, type Mock, vi } from "bun:test";
import { type } from "@oh-my-pi/omptype";
import { Agent, type AgentTool } from "@oh-my-pi/pi-agent-core";
import type { Message, Model } from "@oh-my-pi/pi-ai";
import { createMockModel } from "@oh-my-pi/pi-ai/providers/mock";
import { buildModel } from "@oh-my-pi/pi-catalog/build";
import { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import { AgentSession } from "@oh-my-pi/pi-coding-agent/session/agent-session";
import { convertToLlm } from "@oh-my-pi/pi-coding-agent/session/messages";
import { SessionManager } from "@oh-my-pi/pi-coding-agent/session/session-manager";

function createModel(id = "mock"): Model {
	return buildModel({
		id,
		name: id,
		api: "openai-responses",
		provider: "openai",
		baseUrl: "https://example.invalid",
		reasoning: false,
		input: ["text"],
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		contextWindow: 8192,
		maxTokens: 2048,
	});
}

function createTool(name: string): AgentTool {
	return {
		name,
		label: name,
		description: `${name} tool`,
		parameters: type({ value: "string" }),
		strict: true,
		async execute() {
			return { content: [{ type: "text", text: `${name} executed` }] };
		},
	};
}

interface TestSession {
	session: AgentSession;
	contexts: Message[][];
	systemPrompts: string[][];
	wireTools: string[][];
	promptCacheKeys: (string | undefined)[];
	rebuild: Mock<(toolNames: string[]) => Promise<string>>;
}

interface SessionOptions {
	sessionManager?: SessionManager;
	forkPromptCacheKey?: string;
	/** Opt into persisting the committed head so a resumed session can replay it. */
	persistCommittedHead?: boolean;
}

const MODEL = createModel();

function newSession(options: SessionOptions = {}): TestSession {
	const read = createTool("read");
	const bash = createTool("bash");
	const toolRegistry = new Map<string, AgentTool>([
		[read.name, read],
		[bash.name, bash],
	]);
	const mock = createMockModel({
		id: MODEL.id,
		provider: MODEL.provider,
		responses: Array.from({ length: 4 }, () => ({ content: ["ok"], usage: { input: 10, cacheWrite: 100 } })),
	});
	const contexts: Message[][] = [];
	const systemPrompts: string[][] = [];
	const wireTools: string[][] = [];
	const promptCacheKeys: (string | undefined)[] = [];
	const rebuilder = {
		async rebuildSystemPrompt(toolNames: string[]): Promise<string> {
			return `tools:${toolNames.join(",")}`;
		},
	};
	const rebuild = vi.spyOn(rebuilder, "rebuildSystemPrompt");
	const agent = new Agent({
		getApiKey: () => "test-key",
		promptCacheKey: options.forkPromptCacheKey,
		initialState: {
			model: MODEL,
			systemPrompt: ["initial"],
			tools: [read],
			messages: options.sessionManager ? options.sessionManager.buildSessionContext().messages : [],
		},
		convertToLlm,
		streamFn: async (requestModel, context, streamOptions) => {
			contexts.push([...context.messages]);
			systemPrompts.push([...(context.systemPrompt ?? [])]);
			wireTools.push((context.tools ?? []).map(tool => tool.name));
			promptCacheKeys.push(streamOptions?.promptCacheKey);
			return mock.stream(requestModel, context, streamOptions);
		},
	});
	const session = new AgentSession({
		agent,
		sessionManager: options.sessionManager ?? SessionManager.inMemory(),
		settings: Settings.isolated({
			"compaction.enabled": false,
			...(options.persistCommittedHead ? { "session.persistCommittedHead": true } : {}),
		}),
		modelRegistry: {
			getApiKey: async () => "test-key",
			find: (provider: string, id: string) => (provider === MODEL.provider && id === MODEL.id ? MODEL : undefined),
			isUsingOAuth: () => false,
		} as never,
		toolRegistry,
		builtInToolNames: ["read", "bash"],
		providerPromptCacheKeySource: options.forkPromptCacheKey ? "fork" : undefined,
		rebuildSystemPrompt: async toolNames => ({
			systemPrompt: [await rebuilder.rebuildSystemPrompt(toolNames)],
		}),
	});
	return { session, contexts, systemPrompts, wireTools, promptCacheKeys, rebuild };
}

function providerText(messages: Message[]): string {
	return messages
		.flatMap(message =>
			typeof message.content === "string"
				? [message.content]
				: message.content.flatMap(part => (part.type === "text" ? [part.text] : [])),
		)
		.join("\n");
}

describe("prefix-bound tool roster resume ownership", () => {
	const sessions: AgentSession[] = [];
	const BOTH = ["read", "bash"];

	afterEach(async () => {
		for (const session of sessions.splice(0)) await session.dispose();
		vi.restoreAllMocks();
	});

	function fixture(options: SessionOptions = {}) {
		const harness = newSession(options);
		sessions.push(harness.session);
		return harness;
	}

	async function liveTranscript(toolNames = BOTH): Promise<{
		sessionManager: SessionManager;
		systemPrompt: string[];
	}> {
		const sessionManager = SessionManager.inMemory();
		const live = fixture({ sessionManager, persistCommittedHead: true });
		await live.session.setActiveToolPresentation(toolNames, []);
		await live.session.prompt("first");
		return { sessionManager, systemPrompt: live.systemPrompts[0]! };
	}

	it.each([undefined, "parent-cache-key"])(
		"resumes an independent manager with the transcript head and fork key (fork key=%s)",
		async forkPromptCacheKey => {
			const transcript = await liveTranscript();
			const sourceEntries = transcript.sessionManager.getEntries().length;
			const resumed = fixture({
				sessionManager: transcript.sessionManager.cloneCurrentSession(),
				forkPromptCacheKey,
				persistCommittedHead: true,
			});

			expect(resumed.session.sessionManager).not.toBe(transcript.sessionManager);
			// Restore the same executable roster, as an unchanged owner would at startup.
			await resumed.session.setActiveToolPresentation(BOTH, []);
			await resumed.session.prompt("second");

			expect(resumed.systemPrompts[0]).toEqual(transcript.systemPrompt);
			expect(resumed.wireTools[0]).toEqual(BOTH);
			expect(providerText(resumed.contexts[0]!)).not.toContain("Tool availability changed.");
			if (forkPromptCacheKey) expect(resumed.promptCacheKeys[0]).toBe(forkPromptCacheKey);
			expect(transcript.sessionManager.getEntries()).toHaveLength(sourceEntries);
		},
	);

	it.each(["gate", "credentials"] as const)("does not restore a head whose dispatch stopped at %s", async cause => {
		const manager = SessionManager.inMemory();
		const live = fixture({ sessionManager: manager, persistCommittedHead: true });
		await live.session.setActiveToolPresentation(["read"], []);
		await live.session.prompt("first");
		await live.session.setActiveToolPresentation(BOTH, []);
		await live.session.forceHeadFold();
		if (cause === "gate") live.session.agent.addBeforeModelCall(() => ({ stop: true, reason: "gated" }));
		else
			live.session.agent.getApiKey = () => {
				throw new Error("fixture credential unavailable");
			};
		await live.session.prompt("not dispatched").catch(() => undefined);
		expect(live.wireTools).toEqual([["read"]]);

		const resumed = fixture({ sessionManager: manager.cloneCurrentSession(), persistCommittedHead: true });
		await resumed.session.setActiveToolPresentation(BOTH, []);
		await resumed.session.prompt("third");
		expect(resumed.systemPrompts[0]).toEqual(live.systemPrompts[0]);
		expect(resumed.wireTools[0]).toEqual(["read"]);
		expect(providerText(resumed.contexts[0]!)).toContain(
			"Enabled, callable once the next context refresh declares them: bash.",
		);
	});

	it("keeps two resumed clones of one transcript independent", async () => {
		const transcript = await liveTranscript();
		const first = fixture({
			sessionManager: transcript.sessionManager.cloneCurrentSession(),
			persistCommittedHead: true,
		});
		const second = fixture({
			sessionManager: transcript.sessionManager.cloneCurrentSession(),
			persistCommittedHead: true,
		});

		await first.session.prompt("second-a");
		await second.session.prompt("second-b");

		expect(first.systemPrompts[0]).toEqual(second.systemPrompts[0]);
		expect(providerText(first.contexts[0]!)).toContain("second-a");
		expect(providerText(first.contexts[0]!)).not.toContain("second-b");
		expect(providerText(second.contexts[0]!)).toContain("second-b");
	});

	/** Kept out of the test body so no strong local binding outlives the capture. */
	function weakRefToRestoredReply(session: AgentSession): WeakRef<object> {
		const reply = session.agent.state.messages.findLast(message => message.role === "assistant");
		if (!reply) throw new Error("resumed session restored no reply");
		return new WeakRef(reply);
	}

	it("releases the restored reply when disposed before its first request", async () => {
		const transcript = await liveTranscript();
		const resumed = newSession({ sessionManager: transcript.sessionManager.cloneCurrentSession() });
		const reply = weakRefToRestoredReply(resumed.session);
		for (const session of sessions.splice(0)) await session.dispose();

		await resumed.session.dispose();

		// A WeakRef target stays alive until the current task ends; yield a task between collections.
		for (let attempt = 0; attempt < 5 && reply.deref() !== undefined; attempt++) {
			const nextTask = Promise.withResolvers<void>();
			setImmediate(nextTask.resolve);
			await nextTask.promise;
			Bun.gc(true);
		}
		expect(reply.deref()).toBeUndefined();
	});
});
