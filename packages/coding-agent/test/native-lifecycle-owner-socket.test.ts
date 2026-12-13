import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { Agent } from "@oh-my-pi/pi-agent-core";
import { createMockModel, type MockHandler } from "@oh-my-pi/pi-ai/providers/mock";
import { closeModelCache } from "@oh-my-pi/pi-catalog/model-cache";
import { AsyncJobManager } from "@oh-my-pi/pi-coding-agent/async/job-manager";
import { resetSettingsForTest, Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import { InteractiveMode } from "@oh-my-pi/pi-coding-agent/modes/interactive-mode";
import { createAgentSessionSocket } from "@oh-my-pi/pi-coding-agent/modes/rpc/rpc-socket";
import { readRuntimeBootIdentity } from "@oh-my-pi/pi-coding-agent/launch/runtime-generation";
import {
	type NativeLifecycleEntry,
	readNativeLifecycle,
} from "@oh-my-pi/pi-coding-agent/session/native-lifecycle-index";
import { AgentSession } from "@oh-my-pi/pi-coding-agent/session/agent-session";
import { AgentLifecycleManager } from "@oh-my-pi/pi-coding-agent/registry/agent-lifecycle";
import { AgentRegistry } from "@oh-my-pi/pi-coding-agent/registry/agent-registry";
import { AgentStorage } from "@oh-my-pi/pi-coding-agent/session/agent-storage";
import { HistoryStorage } from "@oh-my-pi/pi-coding-agent/session/history-storage";
import { convertToLlm } from "@oh-my-pi/pi-coding-agent/session/messages";
import { closeSessionIndex } from "@oh-my-pi/pi-coding-agent/session/session-index";
import { SessionManager } from "@oh-my-pi/pi-coding-agent/session/session-manager";
import { IpcConnection } from "@oh-my-pi/pi-natives";
import { initTheme } from "@oh-my-pi/pi-coding-agent/ui/theme/service";
import { postmortem, setAgentDir, withTimeout } from "@oh-my-pi/pi-utils";

type Frame = Record<string, unknown> & { type?: string };

const FRAME_TIMEOUT_MS = 10_000;

class SocketPeer {
	readonly seen: Frame[] = [];
	#queue: Frame[] = [];
	#wake: (() => void) | undefined;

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
			() => {},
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

	send(frame: object): void {
		this.conn.send(JSON.stringify(frame));
	}

	close(): void {
		this.conn.destroy();
	}
}

interface Fixture {
	session: AgentSession;
	mode: InteractiveMode;
	endpoint: string;
	sessionsRoot: string;
	root: string;
	quit: Promise<void>;
	latest: () => NativeLifecycleEntry | undefined;
	dispose: () => Promise<void>;
}

const originalAgentDir = process.env.PI_CODING_AGENT_DIR;

async function createFixture(responses: MockHandler[]): Promise<Fixture> {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "nlc-"));
	const sessionsRoot = path.join(root, "sessions");
	fs.mkdirSync(sessionsRoot, { recursive: true });
	const mock = createMockModel({ responses });
	const model = mock.model;
	const manager = SessionManager.create(root, sessionsRoot);
	manager.appendMessage({ role: "user", content: "retained conversation", timestamp: 1 });
	await manager.ensureOnDisk();
	const agent = new Agent({
		getApiKey: () => "test-key",
		initialState: { model, systemPrompt: ["Test"], tools: [], messages: [] },
		convertToLlm,
		streamFn: mock.stream,
	});
	const jobs = new AsyncJobManager({});
	const session = new AgentSession({
		agent,
		sessionManager: manager,
		asyncJobManager: jobs,
		settings: Settings.isolated({ "compaction.enabled": false }),
		modelRegistry: {
			getApiKey: () => "test-key",
			find: (provider: string, id: string) => (provider === model.provider && id === model.id ? model : undefined),
			isProviderDiscoveryPending: () => false,
			isUsingSubscription: () => false,
			hasProvider: () => true,
			getAll: () => [model],
			getProviderModels: () => [model],
			getAvailable: () => [model],
		} as never,
		toolRegistry: new Map(),
	});
	session.subscribe(() => {});
	const socket = createAgentSessionSocket(session, { endpointDir: root });
	const mode = new InteractiveMode(session, "test");
	mode.ui.requestRender = () => {};
	mode.ui.terminal.drainInput = async () => {};
	const quit = Promise.withResolvers<void>();
	vi.spyOn(postmortem, "quit").mockImplementation(async () => {
		quit.resolve();
	});
	await mode.attachSessionSocket(socket);
	const sessionId = session.sessionId;
	return {
		session,
		mode,
		endpoint: path.join(root, `${sessionId}.sock`),
		sessionsRoot,
		root,
		quit: quit.promise,
		latest: () => readNativeLifecycle(sessionsRoot).rows.find(row => row.sessionId === sessionId),
		dispose: async () => {
			await socket.close();
			mode.stop();
			await session.dispose();
			jobs.dispose();
			fs.rmSync(root, { recursive: true, force: true });
		},
	};
}

describe("native lifecycle over a real session socket", () => {
	let fixture: Fixture | undefined;
	let peer: SocketPeer | undefined;
	let agentDir: string | undefined;

	beforeEach(async () => {
		agentDir = fs.mkdtempSync(path.join(os.tmpdir(), "omp-native-lifecycle-agent-"));
		setAgentDir(agentDir);
		closeSessionIndex();
		resetSettingsForTest();
		await Settings.init({ inMemory: true, cwd: os.tmpdir() });
		await initTheme();
	});

	afterEach(async () => {
		peer?.close();
		peer = undefined;
		await fixture?.dispose();
		fixture = undefined;
		vi.restoreAllMocks();
		resetSettingsForTest();
		closeSessionIndex();
		if (agentDir) {
			fs.rmSync(agentDir, { recursive: true, force: true });
			agentDir = undefined;
		}
		if (originalAgentDir) setAgentDir(originalAgentDir);
		else delete process.env.PI_CODING_AGENT_DIR;
		AgentLifecycleManager.resetGlobalForTests();
		AgentRegistry.resetGlobalForTests();
		AgentStorage.close();
		HistoryStorage.close();
		closeSessionIndex();
		closeModelCache();
	});

	it("records an unattended owner's start with no invented onset and the exact boot", async () => {
		fixture = await createFixture([]);

		const row = fixture.latest();

		expect(row).toMatchObject({
			state: "idle",
			source: "owner-start",
			stateSince: null,
			bootId: readRuntimeBootIdentity().bootId,
		});
		expect(row?.sessionFile).toBe(fixture.session.sessionManager.getCanonicalSessionFile());
		expect(path.isAbsolute(row?.sessionFile ?? "")).toBe(true);
	});

	it("writes no lifecycle edge when a client attaches and detaches", async () => {
		fixture = await createFixture([]);
		const before = fixture.latest();
		expect(before).toMatchObject({ state: "idle", source: "owner-start" });

		peer = await SocketPeer.connect(fixture.endpoint);
		await peer.next(frame => frame.type === "ready");
		peer.close();
		peer = undefined;

		const after = fixture.latest();
		expect(after).toEqual(before);
		expect(fixture.session.sessionManager.hasSessionOwnership()).toBe(true);
	});

	it("reports real work, then only the certified idle edge after the final yield", async () => {
		const turnStarted = Promise.withResolvers<void>();
		const releaseTurn = Promise.withResolvers<void>();
		fixture = await createFixture([
			async () => {
				turnStarted.resolve();
				await releaseTurn.promise;
				return { content: ["finished"] };
			},
		]);
		peer = await SocketPeer.connect(fixture.endpoint);
		await peer.next(frame => frame.type === "ready");

		peer.send({ id: "prompt", type: "prompt", message: "do real work" });
		await withTimeout(turnStarted.promise, FRAME_TIMEOUT_MS, "turn never started");
		expect(fixture.latest()).toMatchObject({ state: "working", source: "owner-work" });

		releaseTurn.resolve();
		await peer.next(frame => frame.type === "session_settled", FRAME_TIMEOUT_MS);
		const row = fixture.latest();
		expect(row).toMatchObject({ state: "idle", source: "owner-settled" });
		expect(typeof row?.stateSince).toBe("number");
	});

	it("never records a sleep for a refused cooperative exit or a busy owner", async () => {
		const turnStarted = Promise.withResolvers<void>();
		const releaseTurn = Promise.withResolvers<void>();
		fixture = await createFixture([
			async () => {
				turnStarted.resolve();
				await releaseTurn.promise;
				return { content: ["still working"] };
			},
		]);
		peer = await SocketPeer.connect(fixture.endpoint);
		await peer.next(frame => frame.type === "ready");
		peer.send({ id: "preflight", type: "get_refresh_preflight" });
		const receipt = (await peer.next(frame => frame.id === "preflight")).data as {
			restartReceipt: { sessionId: string; sessionFile: string; bootId: string };
		};

		peer.send({ id: "prompt", type: "prompt", message: "keep working" });
		await withTimeout(turnStarted.promise, FRAME_TIMEOUT_MS, "turn never started");

		peer.send({
			id: "sleep",
			type: "exit_session",
			expectedSessionId: receipt.restartReceipt.sessionId,
			expectedSessionFile: receipt.restartReceipt.sessionFile,
			expectedBootId: receipt.restartReceipt.bootId,
		});
		const refused = await peer.next(frame => frame.id === "sleep");
		expect(refused.success).toBe(false);
		expect(fixture.latest()?.source).toBe("owner-work");

		expect(await fixture.mode.exitIdleSession(() => false)).toBe(false);
		expect(fixture.latest()?.source).toBe("owner-work");
		expect(fixture.session.isDisposed).toBe(false);
		releaseTurn.resolve();
		await fixture.session.waitForIdle();
	});

	it("records a committed cooperative sleep, never a process-death claim at command acceptance", async () => {
		fixture = await createFixture([]);
		peer = await SocketPeer.connect(fixture.endpoint);
		await peer.next(frame => frame.type === "ready");
		peer.send({ id: "preflight", type: "get_refresh_preflight" });
		const receipt = (await peer.next(frame => frame.id === "preflight")).data as {
			restartReceipt: { sessionId: string; sessionFile: string; bootId: string };
		};
		peer.send({
			id: "sleep",
			type: "exit_session",
			expectedSessionId: receipt.restartReceipt.sessionId,
			expectedSessionFile: receipt.restartReceipt.sessionFile,
			expectedBootId: receipt.restartReceipt.bootId,
		});
		const accepted = await peer.next(frame => frame.id === "sleep");
		expect(accepted).toMatchObject({ success: true, data: { scheduled: true } });

		await withTimeout(fixture.quit, FRAME_TIMEOUT_MS, "owner did not finish its exit");
		const row = fixture.latest();
		expect(row).toMatchObject({ state: "sleeping", source: "owner-sleep" });
		expect(typeof row?.stateSince).toBe("number");
	});

	it("records an explicit shutdown as a stop, not a sleep", async () => {
		fixture = await createFixture([]);

		await fixture.mode.shutdown();

		expect(fixture.latest()).toMatchObject({ state: "stopped", source: "owner-stop" });
		expect(typeof fixture.latest()?.stateSince).toBe("number");
	});
});
