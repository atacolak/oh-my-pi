import { afterEach, beforeEach, describe, expect, it, spyOn, vi } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { Agent, ThinkingLevel } from "@oh-my-pi/pi-agent-core";
import { createMockModel, type MockHandler, type MockModel } from "@oh-my-pi/pi-ai/providers/mock";
import { closeModelCache } from "@oh-my-pi/pi-catalog/model-cache";
import { getBundledModel } from "@oh-my-pi/pi-catalog/models";
import { resetSettingsForTest, Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import type {
	ExtensionAskDialogQuestion,
	ExtensionAskDialogResult,
	ExtensionAskDialogSubmitResult,
	ExtensionFormDialogResult,
	ExtensionUIDialogOptions,
} from "@oh-my-pi/pi-coding-agent/extensibility/extensions";
import { InteractiveMode } from "@oh-my-pi/pi-coding-agent/modes/interactive-mode";
import { ExtensionUiController } from "@oh-my-pi/pi-coding-agent/modes/controllers/extension-ui-controller";
import { createAgentSessionSocket, type RpcSessionSocket } from "@oh-my-pi/pi-coding-agent/modes/rpc/rpc-socket";
import { probeSessionAttach } from "@oh-my-pi/pi-coding-agent/launch/session-attach";
import { AgentLifecycleManager } from "@oh-my-pi/pi-coding-agent/registry/agent-lifecycle";
import { AgentRegistry } from "@oh-my-pi/pi-coding-agent/registry/agent-registry";
import { AgentSession } from "@oh-my-pi/pi-coding-agent/session/agent-session";
import { AgentStorage } from "@oh-my-pi/pi-coding-agent/session/agent-storage";
import { HistoryStorage } from "@oh-my-pi/pi-coding-agent/session/history-storage";
import { convertToLlm } from "@oh-my-pi/pi-coding-agent/session/messages";
import { closeSessionIndex } from "@oh-my-pi/pi-coding-agent/session/session-index";
import { watchNativeLifecycle } from "@oh-my-pi/pi-coding-agent/session/native-lifecycle-feed";
import {
	type NativeLifecycleCursor,
	readNativeLifecycle,
} from "@oh-my-pi/pi-coding-agent/session/native-lifecycle-index";
import { SessionManager } from "@oh-my-pi/pi-coding-agent/session/session-manager";
import { NativeSessionService } from "@oh-my-pi/pi-coding-agent/session/session-service";
import * as sessionBoot from "@oh-my-pi/pi-coding-agent/launch/session-boot";
import {
	resolveSessionIdentity,
	SessionIdentityNotFoundError,
} from "@oh-my-pi/pi-coding-agent/session/session-identity";
import {
	type SubagentLifecyclePayload,
	type SubagentProgressPayload,
	TASK_SUBAGENT_EVENT_CHANNEL,
	TASK_SUBAGENT_LIFECYCLE_CHANNEL,
	TASK_SUBAGENT_PROGRESS_CHANNEL,
} from "@oh-my-pi/pi-coding-agent/task";
import { EventBus } from "@oh-my-pi/pi-coding-agent/utils/event-bus";
import { IpcConnection } from "@oh-my-pi/pi-natives";
import { initTheme } from "@oh-my-pi/pi-coding-agent/ui/theme/service";
import { getProjectDir, setProjectDir, Snowflake, withTimeout } from "@oh-my-pi/pi-utils";
import * as utils from "@oh-my-pi/pi-utils";
import * as dirs from "@oh-my-pi/pi-utils/dirs";

type Frame = Record<string, unknown> & { type?: string };

const FRAME_TIMEOUT_MS = 10_000;

class SocketPeer {
	readonly seen: Frame[] = [];
	#queue: Frame[] = [];
	#wake: (() => void) | undefined;
	readonly #closedSignal = Promise.withResolvers<void>();
	closed = false;

	private constructor(private readonly conn: IpcConnection) {}

	static async connect(endpoint: string): Promise<SocketPeer> {
		const conn = await IpcConnection.connect(endpoint, { framing: "lines", timeoutMs: 4000 });
		const peer = new SocketPeer(conn);
		conn.start(
			line => {
				let frame: Frame;
				try {
					frame = JSON.parse(line) as Frame;
				} catch {
					return;
				}
				peer.seen.push(frame);
				peer.#queue.push(frame);
				peer.#wake?.();
			},
			() => {
				peer.closed = true;
				peer.#closedSignal.resolve();
			},
		);
		return peer;
	}

	async next(predicate: (frame: Frame) => boolean, timeoutMs = FRAME_TIMEOUT_MS): Promise<Frame> {
		for (;;) {
			const index = this.#queue.findIndex(predicate);
			if (index >= 0) return this.#queue.splice(index, 1)[0]!;
			const arrived = Promise.withResolvers<void>();
			this.#wake = arrived.resolve;
			await withTimeout(
				arrived.promise,
				timeoutMs,
				`timed out waiting for frame; saw ${JSON.stringify(this.#queue)}`,
			);
			this.#wake = undefined;
		}
	}

	async closedByRemote(timeoutMs = FRAME_TIMEOUT_MS): Promise<void> {
		if (this.closed) return;
		await withTimeout(this.#closedSignal.promise, timeoutMs, "connection did not close");
	}

	send(frame: object): void {
		this.conn.send(JSON.stringify(frame));
	}

	close(): void {
		this.conn.destroy();
	}
}

interface InteractiveFixture {
	session: AgentSession;
	mock: MockModel;
	mode: InteractiveMode;
	socket: RpcSessionSocket;
	dir: string;
	endpoint: string;
	dispose(): Promise<void>;
}

async function createInteractiveFixture(
	responses: MockHandler[],
	subagentEventBus?: EventBus,
	reasoning = false,
	fallbackChains?: Record<string, string[]>,
	persistentJournal = false,
): Promise<InteractiveFixture> {
	const dir = path.join(os.tmpdir(), `omp-interactive-socket-${Snowflake.next()}`);
	fs.mkdirSync(dir, { recursive: true });
	const mock = createMockModel({ responses, reasoning });
	const model = reasoning ? getBundledModel("anthropic", "claude-sonnet-4-5") : mock.model;
	if (!model) throw new Error("reasoning fixture model is unavailable");
	const settings = Settings.isolated({
		"compaction.enabled": false,
		...(fallbackChains ? { "retry.fallbackChains": fallbackChains } : {}),
	});
	const sessionManager = persistentJournal
		? SessionManager.create(dir, path.join(dir, "sessions"))
		: SessionManager.inMemory(dir);
	if (persistentJournal) await sessionManager.ensureOnDisk();
	const agent = new Agent({
		getApiKey: () => "test-key",
		initialState: { model, systemPrompt: ["Test"], tools: [], messages: [] },
		convertToLlm,
		streamFn: mock.stream,
	});
	const session = new AgentSession({
		agent,
		sessionManager,
		settings,
		modelRegistry: {
			getApiKey: () => "test-key",
			find: (provider: string, id: string) => (provider === model.provider && id === model.id ? model : undefined),
			isProviderDiscoveryPending: () => false,
			hasProvider: () => true,
			getAll: () => [model],
			getProviderModels: (provider: string) => (provider === model.provider ? [model] : []),
			getAvailable: () => [model],
		} as never,
		toolRegistry: new Map(),
	});
	session.subscribe(() => {});
	const socket = createAgentSessionSocket(session, { endpointDir: dir });
	const mode = new InteractiveMode(
		session,
		"test",
		undefined,
		undefined,
		undefined,
		undefined,
		undefined,
		subagentEventBus,
	);
	await mode.attachSessionSocket(socket);
	return {
		session,
		mock,
		mode,
		socket,
		dir,
		endpoint: path.join(dir, `${session.sessionId}.sock`),
		dispose: async () => {
			await socket.close();
			mode.stop();
			await session.dispose();
			fs.rmSync(dir, { recursive: true, force: true });
		},
	};
}

const frameOf = (peer: SocketPeer, id: string): Promise<Frame> => peer.next(frame => frame.id === id);

function subagentLifecycle(
	sessionFile: string,
	status: SubagentLifecyclePayload["status"] = "started",
	id = "SubagentA",
): SubagentLifecyclePayload {
	return { id, index: 0, agent: "task", agentSource: "bundled", status, sessionFile };
}

function subagentProgress(sessionFile: string, id = "SubagentA"): SubagentProgressPayload {
	return {
		index: 0,
		agent: "task",
		agentSource: "bundled",
		task: "Do work",
		assignment: "Implement work",
		sessionFile,
		progress: {
			index: 0,
			id,
			agent: "task",
			agentSource: "bundled",
			status: "running",
			task: "Do work",
			assignment: "Implement work",
			description: "Worker",
			recentTools: [],
			recentOutput: [],
			toolCount: 0,
			requests: 0,
			tokens: 0,
			cost: 0,
			durationMs: 0,
		},
	};
}

describe("an interactive session's published endpoint", () => {
	let originalProject: string;
	let fixture: InteractiveFixture | undefined;
	let restoreAgentEnv: (() => void) | undefined;

	beforeEach(async () => {
		const configRoot = path.join(os.tmpdir(), `omp-interactive-config-${Snowflake.next()}`);
		fs.mkdirSync(configRoot, { recursive: true });
		originalProject = getProjectDir();
		setProjectDir(configRoot);
		spyOn(utils, "getConfigRootDir").mockReturnValue(configRoot);
		resetSettingsForTest();
		await initTheme();
		await Settings.init({ inMemory: true, cwd: configRoot });
	});

	afterEach(async () => {
		await fixture?.dispose();
		fixture = undefined;
		vi.restoreAllMocks();
		resetSettingsForTest();
		setProjectDir(originalProject);
		AgentLifecycleManager.resetGlobalForTests();
		AgentRegistry.resetGlobalForTests();
		AgentStorage.close();
		HistoryStorage.close();
		closeSessionIndex();
		restoreAgentEnv?.();
		restoreAgentEnv = undefined;
		closeModelCache();
	});

	it("returns a structured unsupported-command refusal over the native socket without starting inference", async () => {
		fixture = await createInteractiveFixture([]);
		const peer = await SocketPeer.connect(fixture.endpoint);
		try {
			await peer.next(frame => frame.type === "ready");
			peer.send({ id: "unsupported", type: "future_native_operation" });
			const response = await frameOf(peer, "unsupported");
			expect(response.success).toBe(false);
			expect(response.command).toBe("future_native_operation");
			expect(response.code).toBe("unsupported_command");
			expect(String(response.error)).toContain("future_native_operation");
			expect(fixture.session.isStreaming).toBe(false);
			expect(fixture.mock.calls).toHaveLength(0);
		} finally {
			peer.close();
		}
	});

	it("does not grant the trusted host's fleet feed or another session's context through a session socket", async () => {
		fixture = await createInteractiveFixture([]);
		const peer = await SocketPeer.connect(fixture.endpoint);
		try {
			await peer.next(frame => frame.type === "ready");
			peer.send({ id: "fleet", type: "watch_native_lifecycle" });
			expect(await frameOf(peer, "fleet")).toMatchObject({ success: false, code: "unsupported_command" });
			peer.send({ id: "foreign", type: "get_state", sessionId: "another-session" });
			const reply = await frameOf(peer, "foreign");
			if (reply.success) {
				expect(reply.data).toMatchObject({ sessionId: fixture.session.sessionId });
				expect(reply.data).not.toHaveProperty("lifecycleCursor");
			} else {
				expect(reply).not.toHaveProperty("data");
			}
			expect(fixture.mock.calls).toHaveLength(0);
		} finally {
			peer.close();
		}
	});

	it("resumes a detached host observer over real work without opening an owner socket", async () => {
		const previous = process.env.PI_CODING_AGENT_DIR;
		process.env.PI_CODING_AGENT_DIR = getProjectDir();
		restoreAgentEnv = () => {
			if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
			else process.env.PI_CODING_AGENT_DIR = previous;
		};
		spyOn(dirs, "getHistoryDbPath").mockReturnValue(path.join(getProjectDir(), "fleet-test.db"));
		const started = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		fixture = await createInteractiveFixture(
			[
				async () => {
					started.resolve();
					await release.promise;
					return { content: ["private test answer"] };
				},
			],
			undefined,
			false,
			undefined,
			true,
		);
		const { session, socket } = fixture;
		const root = path.join(fixture.dir, "sessions");
		const cold = readNativeLifecycle(root);
		const baseline = cold.rows.find(row => row.sessionId === session.sessionId);
		expect(baseline).toMatchObject({ state: "idle", stateSince: null });
		const observer = new AbortController();
		const working = Promise.withResolvers<NativeLifecycleCursor>();
		const watching = watchNativeLifecycle({
			sessionsRoot: root,
			signal: observer.signal,
			after: cold.cursor,
			onFrame(frame) {
				if (frame.rows.some(row => row.sessionId === session.sessionId && row.state === "working")) {
					working.resolve(frame.cursor);
					observer.abort();
				}
			},
		});
		const turn = session.prompt("private test input");
		try {
			await withTimeout(started.promise, FRAME_TIMEOUT_MS, "mock provider did not receive the turn");
			const after = await withTimeout(working.promise, FRAME_TIMEOUT_MS, "host missed the work edge");
			await watching;
			expect(socket.hasConnectedClients).toBe(false);
			release.resolve();
			await turn;
			const resumed = new AbortController();
			try {
				const idle = Promise.withResolvers<void>();
				const reconnected = watchNativeLifecycle({
					sessionsRoot: root,
					signal: resumed.signal,
					after,
					onFrame(frame) {
						const row = frame.rows.find(row => row.sessionId === session.sessionId && row.state === "idle");
						if (!row) return;
						expect(row.bootId).toBe(baseline!.bootId);
						expect(row.sequence).toBeGreaterThan(after.sequence);
						expect(row.stateSince).not.toBeNull();
						expect(readNativeLifecycle(root).rows).toContainEqual(row);
						expect(JSON.stringify(frame)).not.toContain("private test");
						resumed.abort();
						idle.resolve();
					},
				});
				await withTimeout(Promise.all([reconnected, idle.promise]), FRAME_TIMEOUT_MS, "host missed settlement");
			} finally {
				resumed.abort();
			}
			expect(socket.hasConnectedClients).toBe(false);
		} finally {
			release.resolve();
			observer.abort();
			await Promise.allSettled([watching, turn]);
		}
	}, 30_000);

	it("refuses an exact wake when the journal moves after the RPC target check", async () => {
		fixture = await createInteractiveFixture([], undefined, false, undefined, true);
		const sessionsRoot = path.join(fixture.dir, "sessions");
		spyOn(dirs, "getSessionsDir").mockReturnValue(sessionsRoot);
		const target = SessionManager.create(fixture.dir, sessionsRoot);
		await target.ensureOnDisk();
		const sessionId = target.getSessionId();
		const sessionFile = target.getCanonicalSessionFile();
		if (!sessionFile) throw new Error("Missing target journal");
		await target.close();
		const originalWake = NativeSessionService.prototype.wake;
		spyOn(NativeSessionService.prototype, "wake").mockImplementationOnce(async function (
			this: NativeSessionService,
			selector,
			expected,
		) {
			await fs.promises.rename(sessionFile, path.join(sessionsRoot, `moved-${sessionId}.jsonl`));
			return originalWake.call(this, selector, expected);
		});
		const ensureOwner = spyOn(sessionBoot, "ensureSessionOwner");
		const peer = await SocketPeer.connect(fixture.endpoint);
		try {
			await peer.next(frame => frame.type === "ready");
			peer.send({
				id: "wake-moved",
				type: "wake_session",
				expectedSessionId: sessionId,
				expectedSessionFile: sessionFile,
			});
			const response = await frameOf(peer, "wake-moved");
			expect(response.success).toBe(false);
			expect(String(response.error)).toContain("journal changed");
			expect(ensureOwner).not.toHaveBeenCalled();
		} finally {
			peer.close();
		}
	});

	it("changes live identity through the existing socket and refuses stale or conflicting claims without inference", async () => {
		fixture = await createInteractiveFixture([], undefined, false, undefined, true);
		const session = fixture.session;
		const sessionsRoot = path.join(fixture.dir, "sessions");
		spyOn(dirs, "getSessionsDir").mockReturnValue(sessionsRoot);
		const sessionFile = session.sessionManager.getCanonicalSessionFile();
		if (!sessionFile) throw new Error("Missing fixture journal");
		const other = SessionManager.create(fixture.dir, sessionsRoot);
		await other.ensureOnDisk();
		other.appendSessionIdentityMetadata({ version: 1, actorHandle: "taken" });
		await other.flush();
		const peer = await SocketPeer.connect(fixture.endpoint);
		try {
			await peer.next(frame => frame.type === "ready");
			const command = {
				type: "set_session_identity",
				expectedSessionId: session.sessionId,
				expectedSessionFile: sessionFile,
				patch: { actorHandle: "live.rpc", assignments: [{ kind: "project", target: "fixture" }] },
			};
			peer.send({ ...command, id: "identity" });
			expect(await frameOf(peer, "identity")).toMatchObject({
				success: true,
				data: { sessionId: session.sessionId, sessionFile, actorHandle: "live.rpc" },
			});
			expect(await resolveSessionIdentity("live.rpc")).toMatchObject({
				sessionId: session.sessionId,
				sessionFile,
				assignments: [{ kind: "project", target: "fixture" }],
			});
			const before = await Bun.file(sessionFile).text();
			for (const [id, change] of [
				["stale", { expectedSessionId: "other-session" }],
				["copied", { expectedSessionFile: path.join(fixture.dir, "copy.jsonl") }],
				["conflict", { patch: { actorHandle: "taken" } }],
				["unknown", { patch: { actor_handle: "misspelled" } }],
			] as const) {
				peer.send({ ...command, ...change, id });
				const response = await frameOf(peer, id);
				expect(response.success).toBe(false);
				if (id === "conflict") expect(response.code).toBe("session_identity_conflict");
				expect(await Bun.file(sessionFile).text()).toBe(before);
			}
			expect(fixture.mock.calls).toHaveLength(0);
			expect(peer.closed).toBe(false);
		} finally {
			peer.close();
			await other.close();
		}
	}, 30_000);

	it("publishes bounded redacted warnings and refreshes effective thinking through the live owner", async () => {
		fixture = await createInteractiveFixture([], undefined, true, { default: ["fixture/missing"] });
		const session = fixture.session;
		const sidecarPath = path.join(fixture.dir, `${session.sessionId}.json`);
		const changed = Promise.withResolvers<Record<string, unknown>>();
		const watcher = fs.watch(fixture.dir, () => {
			try {
				const publication = JSON.parse(fs.readFileSync(sidecarPath, "utf8"));
				if (publication.sessionDiagnostics?.thinkingLevel === "high") changed.resolve(publication);
			} catch {}
		});
		try {
			const token = `ghp_${"a".repeat(24)}`;
			session.validateRetryFallbackChains();
			session.configWarnings.push(`unknown fallback model; credential ${token}; ${"detail ".repeat(300)}`);
			session.setThinkingLevel(ThinkingLevel.High);
			expect(session.thinkingLevel).toBe(ThinkingLevel.High);
			const publication = await withTimeout(changed.promise, 5000, "effective thinking was not republished");
			const diagnostic = publication.sessionDiagnostics as {
				thinkingLevel: string;
				configWarnings: string[];
				warningsTruncated: boolean;
			};
			expect(diagnostic.thinkingLevel).toBe("high");
			expect(diagnostic.configWarnings[0]).toContain("fixture/missing");
			expect(diagnostic.configWarnings[1]).toContain("[REDACTED]");
			expect(diagnostic.configWarnings[1]).not.toContain(token);
			expect(diagnostic.configWarnings[1]!.length).toBeLessThanOrEqual(1024);
			expect(diagnostic.warningsTruncated).toBe(true);
			const probe = await probeSessionAttach(session.sessionId, {
				endpointDir: fixture.dir,
				includeState: true,
			});
			expect(probe.status).toBe("live");
			if (probe.status !== "live") throw new Error("live owner was not observed");
			expect(probe.state).toMatchObject({
				model: { provider: "anthropic", id: "claude-sonnet-4-5" },
				thinkingLevel: "high",
				sessionDiagnostics: { configWarnings: diagnostic.configWarnings },
			});
			expect(probe.state).not.toHaveProperty("systemPrompt");
			expect(probe.state).not.toHaveProperty("dumpTools");
		} finally {
			watcher.close();
		}
	}, 30_000);

	it("reports live owner cwd changes while leaving unproven profile and memory scope unknown", async () => {
		fixture = await createInteractiveFixture([]);
		const moved = path.join(fixture.dir, "moved");
		await fs.promises.mkdir(moved);
		await fixture.session.sessionManager.moveTo(moved);
		const probe = await probeSessionAttach(fixture.session.sessionId, {
			endpointDir: fixture.dir,
			includeState: true,
		});
		expect(probe.status).toBe("live");
		if (probe.status !== "live") throw new Error("live owner was not observed");
		expect(probe.state).toMatchObject({
			sessionDiagnostics: { execution: { cwd: moved, profile: null, memory: null } },
		});
		expect(probe.state).not.toHaveProperty("systemPrompt");
	}, 30_000);

	it("serves get_state, a prompt and the live event stream to an attached client", async () => {
		fixture = await createInteractiveFixture([{ content: ["interactive answer"] }]);
		const peer = await SocketPeer.connect(fixture.endpoint);
		try {
			await peer.next(frame => frame.type === "ready");

			peer.send({ id: "state", type: "get_state" });
			const state = await frameOf(peer, "state");
			expect(state.success).toBe(true);
			const data = state.data as Record<string, unknown>;
			expect(data.sessionId).toBe(fixture.session.sessionId);
			expect(data.isStreaming).toBe(false);
			expect(data.sessionFile).toBe(fixture.session.sessionFile);
			expect(data.todoPhases).toEqual([]);
			expect(data.queuedMessages).toEqual({ steering: [], followUp: [], liveSteered: 0 });

			peer.send({ id: "prompt", type: "prompt", message: "hello from the socket" });
			const result = await peer.next(frame => frame.type === "prompt_result" && frame.id === "prompt");
			expect(result).toMatchObject({ type: "prompt_result", status: "completed", agentInvoked: true });

			expect(peer.seen.some(frame => frame.type === "message_start")).toBe(true);
			expect(
				peer.seen.some(
					frame =>
						frame.type === "message_end" &&
						(frame.message as { role?: string } | undefined)?.role === "assistant",
				),
			).toBe(true);
			expect(peer.seen.some(frame => frame.type === "agent_end")).toBe(true);
			expect(fixture.session.agent.state.messages.some(message => message.role === "assistant")).toBe(true);
		} finally {
			peer.close();
		}
	}, 30_000);

	it("keeps socket bash output out of model context and refuses malformed exclusion before execution", async () => {
		fixture = await createInteractiveFixture([]);
		const peer = await SocketPeer.connect(fixture.endpoint);
		try {
			const ready = await peer.next(frame => frame.type === "ready");
			expect(ready.supportsBashExcludeFromContext).toBe(true);
			peer.send({ id: "shared", type: "bash", command: "printf shared-marker" });
			expect(await frameOf(peer, "shared")).toMatchObject({
				success: true,
				data: { output: "shared-marker" },
			});
			peer.send({ id: "private", type: "bash", command: "printf private-marker", excludeFromContext: true });
			expect(await frameOf(peer, "private")).toMatchObject({
				success: true,
				data: { output: "private-marker" },
			});
			peer.send({ id: "messages", type: "get_messages" });
			const messages = (await frameOf(peer, "messages")).data as { messages: typeof fixture.session.messages };
			expect(
				messages.messages.filter(message => message.role === "bashExecution").map(message => message.output),
			).toEqual(["shared-marker", "private-marker"]);
			const modelContext = JSON.stringify(convertToLlm(messages.messages));
			expect(modelContext).toContain("shared-marker");
			expect(modelContext).not.toContain("private-marker");

			peer.send({
				id: "invalid",
				type: "bash",
				command: "printf leaked > refused.txt",
				excludeFromContext: null,
			});
			expect(await frameOf(peer, "invalid")).toMatchObject({
				success: false,
				error: "excludeFromContext must be a boolean",
			});
			expect(await Bun.file(path.join(fixture.dir, "refused.txt")).exists()).toBe(false);
			expect(fixture.session.messages.filter(message => message.role === "bashExecution")).toHaveLength(2);
		} finally {
			peer.close();
		}
	}, 30_000);

	it("serves a second client after the first disconnects", async () => {
		fixture = await createInteractiveFixture([]);
		const first = await SocketPeer.connect(fixture.endpoint);
		await first.next(frame => frame.type === "ready");
		first.close();
		await first.closedByRemote();
		const second = await SocketPeer.connect(fixture.endpoint);
		try {
			await second.next(frame => frame.type === "ready");
			second.send({ id: "state", type: "get_state" });
			const state = await frameOf(second, "state");
			expect(state.success).toBe(true);
		} finally {
			second.close();
		}
	}, 20_000);

	it("keeps the session and its turn running when the client disconnects mid-turn", async () => {
		const turnStarted = Promise.withResolvers<void>();
		const releaseTurn = Promise.withResolvers<void>();
		fixture = await createInteractiveFixture([
			async () => {
				turnStarted.resolve();
				await releaseTurn.promise;
				return { content: ["late answer"] };
			},
		]);
		const peer = await SocketPeer.connect(fixture.endpoint);
		await peer.next(frame => frame.type === "ready");
		const session = fixture.session;
		const sessionId = session.sessionId;

		peer.send({ id: "prompt", type: "prompt", message: "work that outlives the client" });
		await withTimeout(turnStarted.promise, FRAME_TIMEOUT_MS, "turn never started");
		expect(session.isStreaming).toBe(true);

		peer.close();
		await peer.closedByRemote();

		expect(session.isStreaming).toBe(true);
		releaseTurn.resolve();
		await session.waitForIdle();
		fixture.mock.calls.length = 0;

		expect(session.sessionId).toBe(sessionId);
		expect(
			session.agent.state.messages.some(
				message => message.role === "assistant" && JSON.stringify(message.content).includes("late answer"),
			),
		).toBe(true);

		const reattached = await SocketPeer.connect(fixture.endpoint);
		try {
			reattached.send({ id: "state", type: "get_state" });
			const state = await frameOf(reattached, "state");
			expect(state.success).toBe(true);
			expect((state.data as Record<string, unknown>).sessionId).toBe(sessionId);
			expect((state.data as Record<string, unknown>).isStreaming).toBe(false);
		} finally {
			reattached.close();
		}
	}, 30_000);

	it("refreshes terminal I/O without ending its session or socket", async () => {
		fixture = await createInteractiveFixture([]);
		const peer = await SocketPeer.connect(fixture.endpoint);
		await peer.next(frame => frame.type === "ready");
		const dispose = spyOn(fixture.session, "dispose");
		const stopMode = spyOn(fixture.mode, "stop");
		const close = spyOn(fixture.socket, "close");
		const stop = spyOn(fixture.mode.ui, "stop").mockImplementation(() => {});
		const start = spyOn(fixture.mode.ui, "start").mockImplementation(() => {});
		const repaint = spyOn(fixture.mode.ui, "requestRender").mockImplementation(() => {});
		try {
			peer.send({ id: "before-refresh", type: "get_state" });
			fixture.mode.refreshTerminalAttachment();
			peer.send({ id: "during-refresh", type: "get_state" });
			expect((await frameOf(peer, "before-refresh")).success).toBe(true);
			expect((await frameOf(peer, "during-refresh")).success).toBe(true);

			expect(stop).toHaveBeenCalledTimes(1);
			expect(start).toHaveBeenCalledTimes(1);
			expect(repaint).toHaveBeenCalled();
			expect(dispose).not.toHaveBeenCalled();
			expect(close).not.toHaveBeenCalled();
			expect(stopMode).not.toHaveBeenCalled();

			peer.send({ id: "after-refresh", type: "get_state" });
			const state = await frameOf(peer, "after-refresh");
			expect(state.success).toBe(true);
			expect((state.data as Record<string, unknown>).sessionId).toBe(fixture.session.sessionId);
		} finally {
			peer.close();
		}
	}, 30_000);

	it("lists live subagents and serves one's transcript to an attached client", async () => {
		const subagentEventBus = new EventBus();
		fixture = await createInteractiveFixture([], subagentEventBus);
		const transcriptFile = path.join(fixture.dir, "SubagentA.jsonl");
		await Bun.write(
			transcriptFile,
			`${JSON.stringify({ type: "session", id: "sub", timestamp: "2026-06-09T00:00:00.000Z", cwd: fixture.dir })}\n${JSON.stringify(
				{
					type: "message",
					id: "m1",
					parentId: null,
					timestamp: "2026-06-09T00:00:00.000Z",
					message: { role: "user", content: [{ type: "text", text: "subagent transcript line" }] },
				},
			)}\n`,
		);
		subagentEventBus.emit(TASK_SUBAGENT_LIFECYCLE_CHANNEL, subagentLifecycle(transcriptFile));

		const peer = await SocketPeer.connect(fixture.endpoint);
		try {
			await peer.next(frame => frame.type === "ready");

			peer.send({ id: "list", type: "get_subagents" });
			expect(await frameOf(peer, "list")).toMatchObject({
				success: true,
				data: { subagents: [{ id: "SubagentA", status: "running", sessionFile: transcriptFile }] },
			});

			peer.send({ id: "transcript", type: "get_subagent_messages", subagentId: "SubagentA" });
			expect(await frameOf(peer, "transcript")).toMatchObject({
				success: true,
				data: {
					messages: [{ role: "user", content: [{ type: "text", text: "subagent transcript line" }] }],
				},
			});
		} finally {
			peer.close();
		}
	}, 30_000);

	it("delivers a steer and a cancel to a live subagent from an attached client", async () => {
		const subagentEventBus = new EventBus();
		fixture = await createInteractiveFixture([], subagentEventBus);
		const transcriptFile = path.join(fixture.dir, "SubagentA.jsonl");
		const prompts: Array<{ text: unknown; streamingBehavior: unknown }> = [];
		const lifecycleCalls: string[] = [];
		subagentEventBus.emit(TASK_SUBAGENT_LIFECYCLE_CHANNEL, subagentLifecycle(transcriptFile));
		AgentRegistry.global().register({
			id: "SubagentA",
			displayName: "SubagentA",
			kind: "sub",
			session: {
				subscribe: () => () => {},
				prompt: async (text: unknown, options: { streamingBehavior?: unknown }) => {
					prompts.push({ text, streamingBehavior: options.streamingBehavior });
					return true;
				},
				abort: async () => {
					lifecycleCalls.push("abort");
				},
				dispose: async () => {
					lifecycleCalls.push("dispose");
				},
			} as never,
			sessionFile: transcriptFile,
			status: "running",
		});

		const peer = await SocketPeer.connect(fixture.endpoint);
		try {
			await peer.next(frame => frame.type === "ready");

			peer.send({ id: "steer", type: "steer_subagent", subagentId: "SubagentA", message: "  tighten the loop  " });
			expect(await frameOf(peer, "steer")).toMatchObject({ success: true, command: "steer_subagent" });
			expect(prompts).toEqual([{ text: "  tighten the loop  ", streamingBehavior: "steer" }]);

			peer.send({ id: "cancel", type: "cancel_subagent", subagentId: "SubagentA" });
			expect(await frameOf(peer, "cancel")).toMatchObject({ success: true, data: { cancelled: true } });
			expect(lifecycleCalls).toEqual(["abort", "dispose"]);
		} finally {
			peer.close();
		}
	}, 30_000);

	it("filters subagent stream frames per attached client", async () => {
		const subagentEventBus = new EventBus();
		fixture = await createInteractiveFixture([], subagentEventBus);
		const transcriptFile = path.join(fixture.dir, "SubagentA.jsonl");
		const subscriber = await SocketPeer.connect(fixture.endpoint);
		const observer = await SocketPeer.connect(fixture.endpoint);
		const listed = (seen: Frame[]) => seen.filter(frame => frame.type?.startsWith("subagent_")).length;
		try {
			await subscriber.next(frame => frame.type === "ready");
			await observer.next(frame => frame.type === "ready");

			subscriber.send({ id: "subscribe-events", type: "set_subagent_subscription", level: "events" });
			expect(await frameOf(subscriber, "subscribe-events")).toMatchObject({
				success: true,
				data: { level: "events" },
			});

			subagentEventBus.emit(TASK_SUBAGENT_LIFECYCLE_CHANNEL, subagentLifecycle(transcriptFile));
			subagentEventBus.emit(TASK_SUBAGENT_PROGRESS_CHANNEL, subagentProgress(transcriptFile));
			subagentEventBus.emit(TASK_SUBAGENT_EVENT_CHANNEL, { id: "SubagentA", event: { type: "agent_start" } });
			await subscriber.next(frame => frame.type === "subagent_event");
			expect(listed(subscriber.seen)).toBe(3);

			observer.send({ id: "observer-state", type: "get_state" });
			await frameOf(observer, "observer-state");
			expect(listed(observer.seen)).toBe(0);

			observer.send({ id: "subscribe-progress", type: "set_subagent_subscription", level: "progress" });
			expect(await frameOf(observer, "subscribe-progress")).toMatchObject({
				success: true,
				data: { level: "progress" },
			});

			subagentEventBus.emit(TASK_SUBAGENT_PROGRESS_CHANNEL, subagentProgress(transcriptFile));
			await observer.next(frame => frame.type === "subagent_progress");
			subscriber.send({ id: "subscriber-before-off", type: "get_state" });
			await frameOf(subscriber, "subscriber-before-off");
			const deliveredWhileSubscribed = listed(subscriber.seen);
			expect(deliveredWhileSubscribed).toBe(4);

			subscriber.send({ id: "subscribe-off", type: "set_subagent_subscription", level: "off" });
			expect(await frameOf(subscriber, "subscribe-off")).toMatchObject({ success: true, data: { level: "off" } });
			subagentEventBus.emit(TASK_SUBAGENT_PROGRESS_CHANNEL, subagentProgress(transcriptFile));
			await observer.next(() => listed(observer.seen) === 2);
			subscriber.send({ id: "subscriber-state", type: "get_state" });
			await frameOf(subscriber, "subscriber-state");
			expect(listed(subscriber.seen)).toBe(deliveredWhileSubscribed);
		} finally {
			subscriber.close();
			observer.close();
		}
	}, 30_000);

	interface PendingTuiDialog<T> {
		readonly present: (dialogOptions?: ExtensionUIDialogOptions) => Promise<T>;
		readonly signal: () => AbortSignal | undefined;
		readonly resolve: (value: T) => void;
	}

	function pendingTuiDialog<T>(cancelValue: T): PendingTuiDialog<T> {
		const { promise, resolve } = Promise.withResolvers<T>();
		let signal: AbortSignal | undefined;
		return {
			present: dialogOptions => {
				signal = dialogOptions?.signal;
				dialogOptions?.signal?.addEventListener("abort", () => resolve(cancelValue), { once: true });
				return promise;
			},
			signal: () => signal,
			resolve,
		};
	}

	const askQuestions: ExtensionAskDialogQuestion[] = [
		{ id: "q1", question: "Which one?", options: [{ label: "alpha" }, { label: "beta" }] },
	];

	describe("terminal dialog fanout", () => {
		it("lets a socket client submit an html form and closes its terminal presentation", async () => {
			fixture = await createInteractiveFixture([]);
			const peer = await SocketPeer.connect(fixture.endpoint);
			const observer = await SocketPeer.connect(fixture.endpoint);
			const tui = pendingTuiDialog<ExtensionFormDialogResult | undefined>(undefined);
			spyOn(ExtensionUiController.prototype, "showFormDialog").mockImplementation((_html, options) =>
				tui.present(options),
			);
			try {
				await peer.next(frame => frame.type === "ready");
				await observer.next(frame => frame.type === "ready");
				await fixture.mode.initHooksAndCustomTools();
				const answer = fixture.mode.getToolUIContext()!.formDialog!(
					'<form><label>Store<select name="store"><option value="disk">Disk</option><option value="ram">Memory</option></select></label><label>Count<input type="number" name="count" min="1"></label></form>',
				);
				const choice = await peer.next(frame => frame.type === "extension_ui_request" && frame.method === "select");
				peer.send({ type: "extension_ui_response", id: choice.id, value: "Memory" });
				await observer.next(frame => frame.method === "cancel" && frame.targetId === choice.id);
				observer.send({ type: "extension_ui_response", id: choice.id, value: "Disk" });
				const input = await peer.next(frame => frame.type === "extension_ui_request" && frame.method === "input");
				peer.send({ type: "extension_ui_response", id: input.id, value: "0" });
				const retry = await peer.next(frame => frame.type === "extension_ui_request" && frame.method === "input");
				peer.send({ type: "extension_ui_response", id: retry.id, value: "3" });
				await expect(answer).resolves.toEqual({ data: { store: "ram", count: 3 }, timedOut: false });
				expect(tui.signal()?.aborted).toBe(true);
			} finally {
				tui.resolve(undefined);
				peer.close();
				observer.close();
			}
		}, 20_000);

		it("cancels the current socket field when the terminal submits the whole form first", async () => {
			fixture = await createInteractiveFixture([]);
			const peer = await SocketPeer.connect(fixture.endpoint);
			const tui = pendingTuiDialog<ExtensionFormDialogResult | undefined>(undefined);
			spyOn(ExtensionUiController.prototype, "showFormDialog").mockImplementation((_html, options) =>
				tui.present(options),
			);
			try {
				await peer.next(frame => frame.type === "ready");
				await fixture.mode.initHooksAndCustomTools();
				const answer = fixture.mode.getToolUIContext()!.formDialog!(
					'<form><label>First<input name="first"></label><label>Second<input name="second"></label></form>',
				);
				const input = await peer.next(frame => frame.type === "extension_ui_request" && frame.method === "input");
				tui.resolve({ data: { first: "terminal", second: "complete" } });
				await expect(answer).resolves.toEqual({ data: { first: "terminal", second: "complete" } });
				await peer.next(frame => frame.method === "cancel" && frame.targetId === input.id);
				peer.send({ type: "extension_ui_response", id: input.id, value: "late" });
				peer.send({ id: "form-barrier", type: "get_state" });
				await frameOf(peer, "form-barrier");
				expect(peer.seen.filter(frame => frame.method === "input")).toHaveLength(1);
			} finally {
				tui.resolve(undefined);
				peer.close();
			}
		}, 20_000);

		it("lets an attached client answer first and dismisses the terminal prompt", async () => {
			fixture = await createInteractiveFixture([]);
			const peer = await SocketPeer.connect(fixture.endpoint);
			try {
				await peer.next(frame => frame.type === "ready");
				const tui = pendingTuiDialog<string | undefined>(undefined);
				const answer = fixture.mode.dialogFirstResponder.select(tui.present, "Pick one", ["alpha", "beta"]);
				const request = await peer.next(
					frame => frame.type === "extension_ui_request" && frame.method === "select",
				);
				expect(request.options).toEqual(["alpha", "beta"]);

				peer.send({ type: "extension_ui_response", id: request.id, value: "beta" });
				await expect(answer).resolves.toBe("beta");
				expect(tui.signal()?.aborted).toBe(true);
				const cancel = await peer.next(frame => frame.type === "extension_ui_request" && frame.method === "cancel");
				expect(cancel.targetId).toBe(request.id);
			} finally {
				peer.close();
			}
		}, 20_000);

		it("keeps a shared dialog alive when one attached client disconnects", async () => {
			fixture = await createInteractiveFixture([]);
			const first = await SocketPeer.connect(fixture.endpoint);
			const second = await SocketPeer.connect(fixture.endpoint);
			try {
				await first.next(frame => frame.type === "ready");
				await second.next(frame => frame.type === "ready");
				const tui = pendingTuiDialog<boolean>(false);
				const answer = fixture.mode.dialogFirstResponder.confirm(
					tui.present,
					"Proceed?",
					"Continue with the change?",
				);
				const request = await first.next(
					frame => frame.type === "extension_ui_request" && frame.method === "confirm",
				);
				await second.next(
					frame => frame.type === "extension_ui_request" && frame.method === "confirm" && frame.id === request.id,
				);

				first.close();
				await new Promise<void>(resolve => {
					setImmediate(resolve);
				});
				expect(tui.signal()?.aborted).toBe(false);

				second.send({ type: "extension_ui_response", id: request.id, confirmed: true });
				await expect(answer).resolves.toBe(true);
			} finally {
				first.close();
				second.close();
			}
		}, 20_000);

		it("fans an opted-in ask dialog out and accepts a client submission", async () => {
			fixture = await createInteractiveFixture([]);
			const peer = await SocketPeer.connect(fixture.endpoint);
			try {
				await peer.next(frame => frame.type === "ready");
				peer.send({ id: "ask-gate", type: "set_ask_dialog", enabled: true });
				expect(await frameOf(peer, "ask-gate")).toMatchObject({ success: true });

				const tui = pendingTuiDialog<ExtensionAskDialogResult | undefined>(undefined);
				const answer = fixture.mode.dialogFirstResponder.askDialog(tui.present, askQuestions);
				const request = await peer.next(frame => frame.type === "extension_ui_request" && frame.method === "ask");
				expect(request.questions).toEqual(askQuestions);

				peer.send({
					type: "extension_ui_response",
					id: request.id,
					answers: [{ id: "q1", selectedOptions: ["beta"] }],
				});
				const result = (await answer) as ExtensionAskDialogSubmitResult;
				expect(result.kind).toBe("submit");
				expect(result.results).toHaveLength(1);
				expect(result.results[0]).toMatchObject({
					id: "q1",
					question: "Which one?",
					selectedOptions: ["beta"],
				});
				expect(tui.signal()?.aborted).toBe(true);
			} finally {
				peer.close();
			}
		}, 20_000);

		it("only joins an ask dialog after a client opts in", async () => {
			fixture = await createInteractiveFixture([]);
			const peer = await SocketPeer.connect(fixture.endpoint);
			try {
				await peer.next(frame => frame.type === "ready");
				const tui = pendingTuiDialog<ExtensionAskDialogResult | undefined>(undefined);
				const answer = fixture.mode.dialogFirstResponder.askDialog(tui.present, askQuestions);
				peer.send({ id: "barrier", type: "get_state" });
				await frameOf(peer, "barrier");
				expect(peer.seen.some(frame => frame.type === "extension_ui_request" && frame.method === "ask")).toBe(
					false,
				);
				tui.resolve(undefined);
				await expect(answer).resolves.toBeUndefined();
			} finally {
				peer.close();
			}
		}, 20_000);
	});
});
