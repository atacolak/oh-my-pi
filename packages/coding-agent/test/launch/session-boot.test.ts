import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { IpcServer, ipcEndpoint } from "@oh-my-pi/pi-natives";
import type { DaemonSpec } from "../../src/launch/daemon-types";
import { removeSyncWithRetries, withTimeout } from "@oh-my-pi/pi-utils";
import { describe, expect, test } from "bun:test";
import type { DaemonBrokerClient } from "../../src/launch/client";
import { DAEMON_TERMINAL_PROTOCOL_VERSION } from "../../src/launch/protocol";
import { SESSION_RUN_DIR_ENV } from "../../src/launch/session-attach";
import {
	type BrokeredLaunchSelection,
	bootBrokeredOwner,
	ownerArgvForSession,
	runStdioRpcBridge,
	shouldBootBrokeredSession,
	stripBareResumeArgs,
	stripRpcModeArgs,
} from "../../src/launch/session-boot";
import {
	consumeSessionOwnerContext,
	resetSessionOwnerContextForTest,
	SESSION_OWNER_CONTEXT_ENV,
	SESSION_OWNER_IDENTITY_KEYS,
} from "../../src/launch/session-owner";

function selection(overrides: Partial<BrokeredLaunchSelection> = {}): BrokeredLaunchSelection {
	return {
		mode: "text",
		print: false,
		noSession: false,
		noUi: false,
		resume: undefined,
		continue: false,
		fork: false,
		fromClaude: false,
		fromCodex: false,
		...overrides,
	};
}

function outsideOwner<T>(run: () => T): T {
	const previous = process.env[SESSION_OWNER_CONTEXT_ENV];
	delete process.env[SESSION_OWNER_CONTEXT_ENV];
	resetSessionOwnerContextForTest();
	try {
		return run();
	} finally {
		if (previous !== undefined) process.env[SESSION_OWNER_CONTEXT_ENV] = previous;
		resetSessionOwnerContextForTest();
	}
}

describe("shouldBootBrokeredSession", () => {
	test("every persistent interactive launch delegates to one owner", () => {
		outsideOwner(() => {
			expect(shouldBootBrokeredSession(selection(), true)).toBe(true);
			expect(shouldBootBrokeredSession(selection({ continue: true }), true)).toBe(true);
			expect(shouldBootBrokeredSession(selection({ resume: "019f-session" }), true)).toBe(true);
		});
	});

	test("ephemeral, headless and non-hosting launches stay in-process", () => {
		outsideOwner(() => {
			expect(shouldBootBrokeredSession(selection({ noSession: true }), true)).toBe(false);
			expect(shouldBootBrokeredSession(selection({ noUi: true }), true)).toBe(false);
			expect(shouldBootBrokeredSession(selection({ print: true }), true)).toBe(false);
			expect(shouldBootBrokeredSession(selection({ mode: "acp" }), false)).toBe(false);
			expect(shouldBootBrokeredSession(selection({ mode: "text" }), false)).toBe(false);
			expect(shouldBootBrokeredSession(selection({ fork: true }), true)).toBe(false);
			expect(shouldBootBrokeredSession(selection({ fromClaude: true }), true)).toBe(false);
			expect(shouldBootBrokeredSession(selection({ fromCodex: true }), true)).toBe(false);
			expect(shouldBootBrokeredSession(selection({ resume: true }), true)).toBe(false);
		});
	});

	test("persistent rpc and rpc-ui launches are brokered", () => {
		outsideOwner(() => {
			expect(shouldBootBrokeredSession(selection({ mode: "rpc" }), false)).toBe(true);
			expect(shouldBootBrokeredSession(selection({ mode: "rpc-ui" }), false)).toBe(true);
			expect(shouldBootBrokeredSession(selection({ mode: "rpc", noUi: true }), false)).toBe(false);
			expect(shouldBootBrokeredSession(selection({ mode: "rpc", noSession: true }), false)).toBe(false);
			expect(shouldBootBrokeredSession(selection({ mode: "rpc", fork: true }), false)).toBe(false);
			expect(shouldBootBrokeredSession(selection({ mode: "rpc", fromClaude: true }), false)).toBe(false);
			expect(shouldBootBrokeredSession(selection({ mode: "rpc", fromCodex: true }), false)).toBe(false);
			expect(shouldBootBrokeredSession(selection({ mode: "rpc", resume: true }), false)).toBe(false);
		});
	});

	test("an owner child never boots a second owner", () => {
		process.env[SESSION_OWNER_CONTEXT_ENV] = JSON.stringify({
			projectDir: "/tmp/project",
			name: "owner-test",
			id: "owner-generation",
		});
		expect(consumeSessionOwnerContext(process.env)).toBeDefined();
		expect(shouldBootBrokeredSession(selection(), true)).toBe(false);
		expect(shouldBootBrokeredSession(selection({ mode: "rpc" }), false)).toBe(false);
	});
});

describe("stripRpcModeArgs", () => {
	test("removes both mode spellings and their value tokens", () => {
		expect(stripRpcModeArgs(["--mode", "rpc", "--model", "fake/model"])).toEqual(["--model", "fake/model"]);
		expect(stripRpcModeArgs(["--mode=rpc-ui", "--model", "fake/model"])).toEqual(["--model", "fake/model"]);
		expect(stripRpcModeArgs(["--mode", "rpc-ui", "--mode", "rpc"])).toEqual([]);
	});

	test("keeps configuration and positionals", () => {
		expect(stripRpcModeArgs(["--resume", "abc", "hello"])).toEqual(["--resume", "abc", "hello"]);
	});
});

describe("stripBareResumeArgs", () => {
	test("drops bare selectors while keeping explicit ids and paths", () => {
		expect(stripBareResumeArgs(["--resume", "--model", "fake/model"])).toEqual(["--model", "fake/model"]);
		expect(stripBareResumeArgs(["-r", "--model", "fake/model"])).toEqual(["--model", "fake/model"]);
		expect(stripBareResumeArgs(["--resume", "019f-session", "hello"])).toEqual(["--resume", "019f-session", "hello"]);
		expect(stripBareResumeArgs(["--resume=019f-session"])).toEqual(["--resume=019f-session"]);
		expect(stripBareResumeArgs(["-r", "019f-session"])).toEqual(["-r", "019f-session"]);
	});

	test("keeps end-of-options prompt text untouched", () => {
		expect(stripBareResumeArgs(["--", "--resume"])).toEqual(["--", "--resume"]);
	});
});

describe("ownerArgvForSession", () => {
	test("replaces every one-shot selector with the resolved session", () => {
		expect(
			ownerArgvForSession(
				["--model", "fake/model", "--continue", "--fork", "019f", "--from-claude"],
				"/sessions/019f.jsonl",
			),
		).toEqual(["--model", "fake/model", "--resume", "/sessions/019f.jsonl"]);
	});

	test("handles inline and short resume spellings", () => {
		expect(ownerArgvForSession(["--resume=019f", "-c", "-r", "019e"], "/sessions/019f.jsonl")).toEqual([
			"--resume",
			"/sessions/019f.jsonl",
		]);
	});

	test("keeps positionals and end-of-options prompt text", () => {
		expect(ownerArgvForSession(["hello", "--", "--not-a-flag"], "/sessions/019f.jsonl")).toEqual([
			"hello",
			"--",
			"--not-a-flag",
			"--resume",
			"/sessions/019f.jsonl",
		]);
	});

	test("keeps flags whose value follows them", () => {
		expect(ownerArgvForSession(["--model", "fake/model", "--thinking", "high"], "019f")).toEqual([
			"--model",
			"fake/model",
			"--thinking",
			"high",
			"--resume",
			"019f",
		]);
	});
});

describe("runStdioRpcBridge", () => {
	test("delivers frames above the write high-water mark exactly once", async () => {
		const endpointDir = fs.mkdtempSync(path.join(os.tmpdir(), "omp-bridge-highwater-"));
		const sessionId = "bridge-highwater";
		const endpoint = ipcEndpoint(endpointDir, sessionId);
		const sizes: number[] = [];
		const ack = Promise.withResolvers<void>();
		const server = await IpcServer.listen(endpoint, { framing: "lines" }, connection => {
			connection.start(
				line => {
					if (line.includes('"probe":"done"')) {
						connection.send('{"type":"probe_ack"}');
						return;
					}
					sizes.push(Buffer.byteLength(line));
				},
				() => {},
			);
		});
		let controller!: ReadableStreamDefaultController<Uint8Array>;
		const input = new ReadableStream<Uint8Array>({
			start(c) {
				controller = c;
			},
		});
		const output = {
			write(chunk: string) {
				if (chunk.includes("probe_ack")) ack.resolve();
				return true;
			},
		};
		const bridge = runStdioRpcBridge({ sessionId, socketPath: endpoint, endpointDir, input, output });
		let inputClosed = false;
		try {
			const encoder = new TextEncoder();
			const big = "x".repeat(1_200_000);
			for (let index = 0; index < 3; index++) {
				controller.enqueue(encoder.encode(`{"id":"big-${index}","pad":"${big}"}\n`));
			}
			controller.enqueue(encoder.encode('{"probe":"done"}\n'));
			await withTimeout(ack.promise, 15_000, "bridge did not deliver the probe ack");
			expect(sizes).toHaveLength(3);
			for (const size of sizes) expect(size).toBeGreaterThan(1_000_000);
		} finally {
			if (!inputClosed) {
				inputClosed = true;
				controller.close();
			}
			await withTimeout(bridge, 15_000, "bridge did not exit after stdin closed").catch(() => undefined);
			await server.close();
			removeSyncWithRetries(endpointDir);
		}
	}, 20_000);
});

describe("bootBrokeredOwner", () => {
	test("declares the owner identity from the launcher environment", async () => {
		const endpointDir = fs.mkdtempSync(path.join(os.tmpdir(), "omp-boot-identity-"));
		const projectDir = path.join(endpointDir, "project");
		fs.mkdirSync(projectDir);
		const pid = 54_321;
		const sessionId = "019f-boot-identity";
		fs.writeFileSync(path.join(endpointDir, `${sessionId}.json`), JSON.stringify({ pid, sessionId }));
		const server = await IpcServer.listen(ipcEndpoint(endpointDir, sessionId), { framing: "lines" }, connection => {
			connection.start(
				() => {},
				() => {},
			);
		});
		const daemon = { name: "omp-session-test", id: "owner-test", state: "running", pid, createdAt: Date.now() };
		let launched: DaemonSpec | undefined;
		const client = {
			projectDir,
			onCompletion: () => () => {},
			subscribeTerminal: () => () => {},
			close: () => {},
			request: async (operation: { op: string; spec?: DaemonSpec }) => {
				if (operation.op === "ping") {
					return { op: "ping", terminalProtocolVersion: DAEMON_TERMINAL_PROTOCOL_VERSION };
				}
				if (operation.op === "terminal_start") {
					launched = operation.spec;
					return { op: "terminal_start", daemon };
				}
				if (operation.op === "describe") return { op: "describe", daemon };
				throw new Error(`unexpected broker operation ${operation.op}`);
			},
		} as unknown as DaemonBrokerClient;
		const previousIdentity = new Map(SESSION_OWNER_IDENTITY_KEYS.map(key => [key, process.env[key]]));
		for (const key of previousIdentity.keys()) delete process.env[key];
		process.env.ACTOR_NAME = "argon";
		process.env.HCOM_PROCESS_ID = "launcher-process-id";
		process.env.HCOM_INSTANCE_NAME = "argon";
		process.env.HCOM_LAUNCHED = "1";
		process.env.HCOM_OMP_IDENTITY_OWNER = "midi";
		process.env.HCOM_NAME = "argon";
		try {
			const owner = await bootBrokeredOwner({
				projectDir,
				argv: ["--resume", sessionId],
				endpointDir,
				client,
				timeoutMs: 2_000,
			});
			expect(owner.sessionId).toBe(sessionId);
		} finally {
			for (const [key, value] of previousIdentity) {
				if (value === undefined) delete process.env[key];
				else process.env[key] = value;
			}
			await server.close();
			removeSyncWithRetries(endpointDir);
		}
		// The native actor handle supersedes the launcher's retired HCOM binding (b787e9806f).
		expect(launched?.identity).toEqual({ ACTOR_NAME: "argon" });
		expect(launched?.env).toEqual({ [SESSION_RUN_DIR_ENV]: endpointDir, PI_NO_TITLE: process.env.PI_NO_TITLE ?? "" });
	});
});
