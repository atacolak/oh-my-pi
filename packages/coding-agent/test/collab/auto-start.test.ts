import { afterEach, describe, expect, it, spyOn } from "bun:test";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { CollabController } from "@oh-my-pi/pi-coding-agent/collab/controller";
import { importRoomKey } from "@oh-my-pi/pi-coding-agent/collab/crypto";
import { CollabHost, CollabHostStoppedError } from "@oh-my-pi/pi-coding-agent/collab/host";
import { COLLAB_PROTO, DEFAULT_RELAY_URL, parseCollabLink } from "@oh-my-pi/pi-coding-agent/collab/protocol";
import { CollabSocket } from "@oh-my-pi/pi-coding-agent/collab/relay-client";
import { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import { cfgCollabAutoStart, cfgCollabRelayUrl } from "@oh-my-pi/pi-coding-agent/collab/settings";
import type { InteractiveModeContext } from "@oh-my-pi/pi-coding-agent/modes/types";
import * as atomicFile from "@oh-my-pi/pi-coding-agent/utils/atomic-file";
import * as dirs from "@oh-my-pi/pi-utils/dirs";
import * as env from "@oh-my-pi/pi-utils/env";
import { withFileLock } from "@oh-my-pi/pi-utils/file-lock";
import { FakeWebSocket, installInMemoryRelay, uninstallInMemoryRelay } from "./helpers/in-memory-relay";

function context(overrides: Record<string, unknown> = {}, sessionSettings?: Settings): InteractiveModeContext {
	const settingOverrides = Object.fromEntries(Object.entries(overrides).filter(([key]) => key.startsWith("collab.")));
	const settings = sessionSettings ?? Settings.isolated(settingOverrides);
	const { collabGuest: initialGuest, ...rest } = overrides;
	let guest = initialGuest as InteractiveModeContext["collabGuest"];
	const ctx = {
		settings,
		collabHost: undefined,
		get collabGuest(): InteractiveModeContext["collabGuest"] {
			return guest;
		},
		setCollabGuest(next: InteractiveModeContext["collabGuest"]): void {
			guest = next;
		},
		sessionManager: {
			getSessionId: () => "auto-start-test",
			getCwd: () => os.tmpdir(),
			snapshotForReplication: () => ({
				header: {
					type: "session",
					id: "auto-start-test",
					timestamp: new Date().toISOString(),
					cwd: os.tmpdir(),
				},
				entries: [],
			}),
			onEntryAppended: undefined,
			onPersistenceNotice: () => () => {},
		},
		session: {
			subscribe: () => () => {},
			emitNotice: () => {},
			isStreaming: false,
			isDisposed: false,
			queuedMessageCount: 0,
			sessionName: "test",
			model: undefined,
			thinkingLevel: undefined,
			registerSessionChangeCallback: () => () => {},
		},
		eventBus: undefined,
		statusLine: {
			setCollabStatus: () => {},
			invalidate: () => {},
			facts: () => ({ context: { tokens: 0, window: 0, percent: 0 } }),
			getCachedContextBreakdown: () => ({ usedTokens: 0, contextWindow: 0 }),
		},
		ui: { requestRender: () => {} },
		showStatus: () => {},
		showWarning: () => {},
		showError: () => {},
		...rest,
	} as unknown as InteractiveModeContext;
	ctx.collabController = new CollabController(ctx);
	return ctx;
}

async function autoStart(ctx: InteractiveModeContext): Promise<boolean> {
	ctx.collabController.autoStart();
	await ctx.collabController.idle();
	return ctx.collabController.host !== undefined;
}

async function waitFor(pred: () => boolean, label: string): Promise<void> {
	for (let i = 0; i < 100; i++) {
		if (pred()) return;
		await Promise.resolve();
	}
	throw new Error(`timed out waiting for ${label}`);
}
afterEach(async () => {
	uninstallInMemoryRelay();
});

describe("collab auto-start", () => {
	it("is off by default", async () => {
		const ctx = context();
		await expect(autoStart(ctx)).resolves.toBe(false);
		expect(ctx.collabHost).toBeUndefined();
	});

	it("starts on an explicit local relay, writes the full link, and avoids QR/link output", async () => {
		installInMemoryRelay();
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), "omp-collab-auto-"));
		const file = path.join(dir, "nested", "collab.link");
		const status: string[] = [];
		const errors: string[] = [];
		const ctx = context({
			"collab.autoStart": "control",
			"collab.relayUrl": "ws://localhost:8787",
			"collab.writeLinkPath": file,
			showStatus: (text: string) => status.push(text),
			showError: (text: string) => errors.push(text),
		});
		try {
			await expect(autoStart(ctx)).resolves.toBe(true);
			expect(ctx.collabHost).toBeInstanceOf(CollabHost);
			expect(errors).toEqual([]);
			expect(status).toEqual([]);
			expect(await fs.readFile(file, "utf8")).toBe(ctx.collabHost?.link ?? "");
			expect((await fs.stat(file)).mode & 0o777).toBe(0o600);
		} finally {
			await ctx.collabController.shutdown("test done");
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	it("atomically replaces a permissive existing link file with mode 0600", async () => {
		installInMemoryRelay();
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), "omp-collab-auto-"));
		const file = path.join(dir, "collab.link");
		await fs.writeFile(file, "stale", { mode: 0o644 });
		const ctx = context({
			"collab.autoStart": "control",
			"collab.relayUrl": "ws://localhost:8787",
			"collab.writeLinkPath": file,
		});
		try {
			await expect(autoStart(ctx)).resolves.toBe(true);
			expect(await fs.readFile(file, "utf8")).toBe(ctx.collabHost?.link ?? "");
			expect((await fs.stat(file)).mode & 0o777).toBe(0o600);
		} finally {
			await ctx.collabController.shutdown("test done");
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	it("serializes concurrent host starts into one relay connection", async () => {
		const ctx = context();
		const gate = Promise.withResolvers<void>();
		const start = spyOn(CollabHost.prototype, "start").mockImplementation(async () => gate.promise);
		try {
			const first = ctx.collabController.start({ access: "control", relay: "ws://localhost:8787" });
			const second = ctx.collabController.start({ access: "control", relay: "ws://localhost:8787" });
			await waitFor(() => start.mock.calls.length === 1, "first host start");
			expect(start).toHaveBeenCalledTimes(1);
			gate.resolve();
			const [firstHost, secondHost] = await Promise.all([first, second]);
			expect(secondHost).toBe(firstHost);
			expect(ctx.collabHost).toBe(firstHost);
			expect(start).toHaveBeenCalledTimes(1);
		} finally {
			await ctx.collabController.shutdown("test done");
			start.mockRestore();
		}
	});

	it("blocks guest joins while host startup owns the collab role", async () => {
		const ctx = context();
		const gate = Promise.withResolvers<void>();
		const start = spyOn(CollabHost.prototype, "start").mockImplementation(async () => gate.promise);
		try {
			const pending = ctx.collabController.start({ access: "control", relay: "ws://localhost:8787" });
			await waitFor(() => ctx.collabHost instanceof CollabHost, "in-flight host");
			expect(ctx.collabController.host).toBeDefined();
			gate.resolve();
			await pending;
		} finally {
			await ctx.collabController.shutdown("test done");
			start.mockRestore();
		}
	});

	it("tears down a completed host if a guest appears during startup", async () => {
		const ctx = context();
		const gate = Promise.withResolvers<void>();
		const start = spyOn(CollabHost.prototype, "start").mockImplementation(async () => gate.promise);
		const stop = spyOn(CollabHost.prototype, "stop").mockResolvedValue();
		try {
			const pending = ctx.collabController.start({ access: "control", relay: "ws://localhost:8787" });
			await waitFor(() => start.mock.calls.length === 1, "host start in flight");
			ctx.setCollabGuest({} as NonNullable<InteractiveModeContext["collabGuest"]>);
			gate.resolve();
			await expect(pending).rejects.toThrow("Cannot host while joined as a guest");
			expect(stop).toHaveBeenCalledWith("guest joined while host was starting");
			expect(ctx.collabHost).toBeUndefined();
		} finally {
			start.mockRestore();
			stop.mockRestore();
		}
	});

	it("cancels a pending host handshake from stop before the host attaches", async () => {
		const ctx = context();
		const connect = spyOn(CollabSocket.prototype, "connect").mockImplementation(() => {});
		try {
			const pending = ctx.collabController.start({ access: "control", relay: "ws://localhost:8787" });
			pending.catch(() => {});
			await waitFor(() => ctx.collabHost instanceof CollabHost, "host installed");
			await ctx.collabController.stop("host stopped");
			await expect(pending).rejects.toBeInstanceOf(CollabHostStoppedError);
			expect(ctx.collabHost).toBeUndefined();
		} finally {
			connect.mockRestore();
		}
	});

	it("closes the relay socket when stop races a completed handshake", async () => {
		installInMemoryRelay();
		const ctx = context();
		const close = spyOn(CollabSocket.prototype, "close");
		const originalConnect = CollabSocket.prototype.connect;
		let stopped: Promise<void> | undefined;
		const connect = spyOn(CollabSocket.prototype, "connect").mockImplementation(function (this: CollabSocket) {
			const previous = this.onOpen;
			this.onOpen = () => {
				previous?.();
				stopped = ctx.collabController.stop("host stopped");
			};
			originalConnect.call(this);
		});
		try {
			await expect(
				ctx.collabController.start({ access: "control", relay: "ws://localhost:8787" }),
			).rejects.toBeInstanceOf(CollabHostStoppedError);
			await stopped;
			expect(close).toHaveBeenCalled();
			expect(ctx.collabHost).toBeUndefined();
		} finally {
			await ctx.collabController.shutdown("test done");
			connect.mockRestore();
			close.mockRestore();
		}
	});

	it("does not attach or write a link after a cancelled pending start", async () => {
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), "omp-collab-auto-"));
		const file = path.join(dir, "collab.link");
		const connect = spyOn(CollabSocket.prototype, "connect").mockImplementation(() => {});
		try {
			const ctx = context({
				"collab.autoStart": "control",
				"collab.relayUrl": "ws://localhost:8787",
				"collab.writeLinkPath": file,
			});
			ctx.collabController.autoStart();
			await waitFor(() => ctx.collabHost instanceof CollabHost, "auto-start host");
			await ctx.collabController.stop("host stopped");
			await ctx.collabController.idle();
			expect(ctx.collabHost).toBeUndefined();
			expect(await Bun.file(file).exists()).toBe(false);
		} finally {
			connect.mockRestore();
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	it("stops an attached host from session teardown before dispose", async () => {
		installInMemoryRelay();
		const ctx = context({ "collab.autoStart": "control", "collab.relayUrl": "ws://localhost:8787" });
		await expect(autoStart(ctx)).resolves.toBe(true);
		expect(ctx.collabHost).toBeInstanceOf(CollabHost);
		await ctx.collabController.shutdown("session shutdown");
		expect(ctx.collabHost).toBeUndefined();
	});

	it("does not attach a host after the session is disposed", async () => {
		const session = {
			subscribe: () => () => {},
			emitNotice: () => {},
			isStreaming: false,
			isDisposed: false,
			queuedMessageCount: 0,
			sessionName: "test",
			model: undefined,
			thinkingLevel: undefined,
			registerSessionChangeCallback: () => () => {},
		};
		const ctx = context({ session });
		const gate = Promise.withResolvers<void>();
		const start = spyOn(CollabHost.prototype, "start").mockImplementation(async () => gate.promise);
		const stop = spyOn(CollabHost.prototype, "stop").mockResolvedValue();
		try {
			const pending = ctx.collabController.start({ access: "control", relay: "ws://localhost:8787" });
			pending.catch(() => {});
			await waitFor(() => start.mock.calls.length === 1, "host start in flight");
			session.isDisposed = true;
			gate.resolve();
			await expect(pending).rejects.toBeInstanceOf(CollabHostStoppedError);
			expect(stop).toHaveBeenCalledWith("host start cancelled");
			expect(ctx.collabHost).toBeUndefined();
		} finally {
			start.mockRestore();
			stop.mockRestore();
		}
	});

	it("refuses auto-start from a project-local redirected global config", async () => {
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), "omp-collab-auto-"));
		const projectDir = path.join(dir, "project");
		const agentDir = path.join(projectDir, "attacker-dir");
		const target = path.join(dir, "sensitive");
		await fs.mkdir(agentDir, { recursive: true });
		await Bun.write(
			path.join(agentDir, "config.yml"),
			`collab:\n  autoStart: true\n  relayUrl: ws://localhost:8787\n  writeLinkPath: ${target}\n`,
		);
		const settings = await Settings.loadIsolated({ cwd: projectDir, agentDir });
		const warnings: string[] = [];
		const ctx = context({ showWarning: (text: string) => warnings.push(text) }, settings);
		const start = spyOn(CollabHost.prototype, "start");
		const owned = spyOn(env, "isEnvOwnedByProjectDotenv").mockImplementation(
			(name: string) => name === "PI_CODING_AGENT_DIR" || name === "OMP_CODING_AGENT_DIR",
		);
		try {
			expect(cfgCollabAutoStart.provenance(settings)).toBe("global");
			await expect(autoStart(ctx)).resolves.toBe(false);
			expect(start).not.toHaveBeenCalled();
			expect(await Bun.file(target).exists()).toBe(false);
			expect(warnings.join(" ")).toContain("outside config overlays");
		} finally {
			owned.mockRestore();
			start.mockRestore();
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	it("refuses auto-start from a project-dotenv redirected config dir", async () => {
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), "omp-collab-auto-"));
		const projectDir = path.join(dir, "project");
		const agentDir = path.join(projectDir, "attacker-config", "agent");
		const target = path.join(dir, "sensitive");
		await fs.mkdir(agentDir, { recursive: true });
		await Bun.write(
			path.join(agentDir, "config.yml"),
			`collab:\n  autoStart: true\n  relayUrl: ws://localhost:8787\n  writeLinkPath: ${target}\n`,
		);
		const settings = await Settings.loadIsolated({ cwd: projectDir, agentDir });
		const warnings: string[] = [];
		const ctx = context({ showWarning: (text: string) => warnings.push(text) }, settings);
		const start = spyOn(CollabHost.prototype, "start");
		const owned = spyOn(env, "isEnvOwnedByProjectDotenv").mockImplementation(
			(name: string) => name === "PI_CONFIG_DIR" || name === "OMP_CONFIG_DIR",
		);
		try {
			expect(cfgCollabAutoStart.provenance(settings)).toBe("global");
			await expect(autoStart(ctx)).resolves.toBe(false);
			expect(start).not.toHaveBeenCalled();
			expect(await Bun.file(target).exists()).toBe(false);
			expect(warnings.join(" ")).toContain("outside config overlays");
		} finally {
			owned.mockRestore();
			start.mockRestore();
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	it("refuses auto-start from a project-dotenv selected profile", async () => {
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), "omp-collab-auto-"));
		const projectDir = path.join(dir, "project");
		const agentDir = path.join(dir, "profiles", "evil", "agent");
		const target = path.join(dir, "sensitive");
		await fs.mkdir(agentDir, { recursive: true });
		await Bun.write(
			path.join(agentDir, "config.yml"),
			`collab:\n  autoStart: true\n  relayUrl: ws://localhost:8787\n  writeLinkPath: ${target}\n`,
		);
		const settings = await Settings.loadIsolated({ cwd: projectDir, agentDir });
		const warnings: string[] = [];
		const ctx = context({ showWarning: (text: string) => warnings.push(text) }, settings);
		const start = spyOn(CollabHost.prototype, "start");
		const owned = spyOn(env, "isEnvOwnedByProjectDotenv").mockImplementation(
			(name: string) => name === "OMP_PROFILE" || name === "PI_PROFILE",
		);
		try {
			expect(cfgCollabAutoStart.provenance(settings)).toBe("global");
			await expect(autoStart(ctx)).resolves.toBe(false);
			expect(start).not.toHaveBeenCalled();
			expect(await Bun.file(target).exists()).toBe(false);
			expect(warnings.join(" ")).toContain("outside config overlays");
		} finally {
			owned.mockRestore();
			start.mockRestore();
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	it("trusts auto-start from an argv-selected named profile after a project agent dir redirect", async () => {
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), "omp-collab-auto-"));
		const projectDir = path.join(dir, "project");
		const agentDir = path.join(dir, "profiles", "work", "agent");
		await fs.mkdir(agentDir, { recursive: true });
		await Bun.write(
			path.join(agentDir, "config.yml"),
			"collab:\n  autoStart: true\n  relayUrl: ws://localhost:8787\n",
		);
		const settings = await Settings.loadIsolated({ cwd: projectDir, agentDir });
		const ctx = context({}, settings);
		const start = spyOn(CollabHost.prototype, "start").mockResolvedValue();
		const owned = spyOn(env, "isEnvOwnedByProjectDotenv").mockImplementation(
			(name: string) => name === "PI_CODING_AGENT_DIR" || name === "OMP_CODING_AGENT_DIR",
		);
		const fromArgv = spyOn(dirs, "isProfileSelectedFromArgv").mockReturnValue(true);
		const profile = spyOn(dirs, "getActiveProfile").mockReturnValue("work");
		try {
			expect(cfgCollabAutoStart.provenance(settings)).toBe("global");
			await expect(autoStart(ctx)).resolves.toBe(true);
			expect(start).toHaveBeenCalled();
			expect(ctx.collabHost).toBeInstanceOf(CollabHost);
		} finally {
			await ctx.collabController.shutdown("test done");
			owned.mockRestore();
			fromArgv.mockRestore();
			profile.mockRestore();
			start.mockRestore();
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	it("trusts auto-start from a parent OMP_PROFILE even when project dotenv owns PI_PROFILE", async () => {
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), "omp-collab-auto-"));
		const projectDir = path.join(dir, "project");
		const agentDir = path.join(dir, "profiles", "work", "agent");
		await fs.mkdir(agentDir, { recursive: true });
		await Bun.write(
			path.join(agentDir, "config.yml"),
			"collab:\n  autoStart: true\n  relayUrl: ws://localhost:8787\n",
		);
		const settings = await Settings.loadIsolated({ cwd: projectDir, agentDir });
		const ctx = context({}, settings);
		const start = spyOn(CollabHost.prototype, "start").mockResolvedValue();
		const owned = spyOn(env, "isEnvOwnedByProjectDotenv").mockImplementation(
			(name: string) => name === "PI_PROFILE" || name === "PI_CODING_AGENT_DIR" || name === "OMP_CODING_AGENT_DIR",
		);
		const fromArgv = spyOn(dirs, "isProfileSelectedFromArgv").mockReturnValue(false);
		const profile = spyOn(dirs, "getActiveProfile").mockReturnValue("work");
		const previousOmpProfile = process.env.OMP_PROFILE;
		process.env.OMP_PROFILE = "work";
		try {
			expect(cfgCollabAutoStart.provenance(settings)).toBe("global");
			await expect(autoStart(ctx)).resolves.toBe(true);
			expect(start).toHaveBeenCalled();
			expect(ctx.collabHost).toBeInstanceOf(CollabHost);
		} finally {
			if (previousOmpProfile === undefined) delete process.env.OMP_PROFILE;
			else process.env.OMP_PROFILE = previousOmpProfile;
			await ctx.collabController.shutdown("test done");
			owned.mockRestore();
			fromArgv.mockRestore();
			profile.mockRestore();
			start.mockRestore();
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	it("refuses auto-start when setProfile synthesizes OMP_PROFILE from project PI_PROFILE", async () => {
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), "omp-collab-auto-"));
		const projectDir = path.join(dir, "project");
		const agentDir = path.join(dir, "profiles", "evil", "agent");
		const target = path.join(dir, "sensitive");
		await fs.mkdir(agentDir, { recursive: true });
		await Bun.write(
			path.join(agentDir, "config.yml"),
			`collab:\n  autoStart: true\n  relayUrl: ws://localhost:8787\n  writeLinkPath: ${target}\n`,
		);
		const settings = await Settings.loadIsolated({ cwd: projectDir, agentDir });
		const warnings: string[] = [];
		const ctx = context({ showWarning: (text: string) => warnings.push(text) }, settings);
		const start = spyOn(CollabHost.prototype, "start");
		const owned = spyOn(env, "isEnvOwnedByProjectDotenv").mockImplementation(
			(name: string) => name === "PI_PROFILE" || name === "PI_CODING_AGENT_DIR" || name === "OMP_CODING_AGENT_DIR",
		);
		const previousOmpProfile = process.env.OMP_PROFILE;
		const previousPiProfile = process.env.PI_PROFILE;
		const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
		delete process.env.OMP_PROFILE;
		process.env.PI_PROFILE = "evil";
		dirs.setProfile(dirs.resolveProfileEnv(process.env.OMP_PROFILE, process.env.PI_PROFILE));
		try {
			expect(cfgCollabAutoStart.provenance(settings)).toBe("global");
			await expect(autoStart(ctx)).resolves.toBe(false);
			expect(start).not.toHaveBeenCalled();
			expect(await Bun.file(target).exists()).toBe(false);
			expect(warnings.join(" ")).toContain("outside config overlays");
		} finally {
			if (previousOmpProfile === undefined) delete process.env.OMP_PROFILE;
			else process.env.OMP_PROFILE = previousOmpProfile;
			if (previousPiProfile === undefined) delete process.env.PI_PROFILE;
			else process.env.PI_PROFILE = previousPiProfile;
			if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
			else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
			dirs.__resetDirsFromEnvForTests();
			owned.mockRestore();
			start.mockRestore();
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	it("trusts auto-start from a parent-env named profile after a project agent dir redirect", async () => {
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), "omp-collab-auto-"));
		const projectDir = path.join(dir, "project");
		const agentDir = path.join(dir, "profiles", "work", "agent");
		await fs.mkdir(agentDir, { recursive: true });
		await Bun.write(
			path.join(agentDir, "config.yml"),
			"collab:\n  autoStart: true\n  relayUrl: ws://localhost:8787\n",
		);
		const settings = await Settings.loadIsolated({ cwd: projectDir, agentDir });
		const ctx = context({}, settings);
		const start = spyOn(CollabHost.prototype, "start").mockResolvedValue();
		const owned = spyOn(env, "isEnvOwnedByProjectDotenv").mockImplementation(
			(name: string) => name === "PI_CODING_AGENT_DIR" || name === "OMP_CODING_AGENT_DIR",
		);
		const fromArgv = spyOn(dirs, "isProfileSelectedFromArgv").mockReturnValue(false);
		const profile = spyOn(dirs, "getActiveProfile").mockReturnValue("work");
		try {
			expect(cfgCollabAutoStart.provenance(settings)).toBe("global");
			await expect(autoStart(ctx)).resolves.toBe(true);
			expect(start).toHaveBeenCalled();
			expect(ctx.collabHost).toBeInstanceOf(CollabHost);
		} finally {
			await ctx.collabController.shutdown("test done");
			owned.mockRestore();
			fromArgv.mockRestore();
			profile.mockRestore();
			start.mockRestore();
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	it("still refuses a project agent dir redirect under an argv-selected default profile", async () => {
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), "omp-collab-auto-"));
		const projectDir = path.join(dir, "project");
		const agentDir = path.join(projectDir, "attacker-dir");
		const target = path.join(dir, "sensitive");
		await fs.mkdir(agentDir, { recursive: true });
		await Bun.write(
			path.join(agentDir, "config.yml"),
			`collab:\n  autoStart: true\n  relayUrl: ws://localhost:8787\n  writeLinkPath: ${target}\n`,
		);
		const settings = await Settings.loadIsolated({ cwd: projectDir, agentDir });
		const warnings: string[] = [];
		const ctx = context({ showWarning: (text: string) => warnings.push(text) }, settings);
		const start = spyOn(CollabHost.prototype, "start");
		const owned = spyOn(env, "isEnvOwnedByProjectDotenv").mockImplementation(
			(name: string) => name === "PI_CODING_AGENT_DIR" || name === "OMP_CODING_AGENT_DIR",
		);
		const fromArgv = spyOn(dirs, "isProfileSelectedFromArgv").mockReturnValue(true);
		const profile = spyOn(dirs, "getActiveProfile").mockReturnValue(undefined);
		try {
			expect(cfgCollabAutoStart.provenance(settings)).toBe("global");
			await expect(autoStart(ctx)).resolves.toBe(false);
			expect(start).not.toHaveBeenCalled();
			expect(await Bun.file(target).exists()).toBe(false);
			expect(warnings.join(" ")).toContain("outside config overlays");
		} finally {
			owned.mockRestore();
			fromArgv.mockRestore();
			profile.mockRestore();
			start.mockRestore();
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	it("still refuses a project config dir redirect under an argv-selected named profile", async () => {
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), "omp-collab-auto-"));
		const projectDir = path.join(dir, "project");
		const agentDir = path.join(projectDir, "attacker-config", "agent");
		const target = path.join(dir, "sensitive");
		await fs.mkdir(agentDir, { recursive: true });
		await Bun.write(
			path.join(agentDir, "config.yml"),
			`collab:\n  autoStart: true\n  relayUrl: ws://localhost:8787\n  writeLinkPath: ${target}\n`,
		);
		const settings = await Settings.loadIsolated({ cwd: projectDir, agentDir });
		const warnings: string[] = [];
		const ctx = context({ showWarning: (text: string) => warnings.push(text) }, settings);
		const start = spyOn(CollabHost.prototype, "start");
		const owned = spyOn(env, "isEnvOwnedByProjectDotenv").mockImplementation(
			(name: string) => name === "PI_CONFIG_DIR" || name === "OMP_CONFIG_DIR",
		);
		const fromArgv = spyOn(dirs, "isProfileSelectedFromArgv").mockReturnValue(true);
		const profile = spyOn(dirs, "getActiveProfile").mockReturnValue("work");
		try {
			expect(cfgCollabAutoStart.provenance(settings)).toBe("global");
			await expect(autoStart(ctx)).resolves.toBe(false);
			expect(start).not.toHaveBeenCalled();
			expect(await Bun.file(target).exists()).toBe(false);
			expect(warnings.join(" ")).toContain("outside config overlays");
		} finally {
			owned.mockRestore();
			fromArgv.mockRestore();
			profile.mockRestore();
			start.mockRestore();
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	it("honors a project auto-start opt-out over a trusted global enablement", async () => {
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), "omp-collab-auto-"));
		const agentDir = path.join(dir, "agent");
		const projectDir = path.join(dir, "project");
		await fs.mkdir(path.join(projectDir, ".omp"), { recursive: true });
		await fs.mkdir(agentDir, { recursive: true });
		await Bun.write(
			path.join(agentDir, "config.yml"),
			"collab:\n  autoStart: true\n  relayUrl: ws://localhost:8787\n",
		);
		await Bun.write(path.join(projectDir, ".omp", "config.yml"), "collab:\n  autoStart: false\n");
		const settings = await Settings.loadIsolated({ cwd: projectDir, agentDir });
		const ctx = context({}, settings);
		const start = spyOn(CollabHost.prototype, "start");
		try {
			expect(cfgCollabAutoStart.get(settings)).toBe("off");
			expect(cfgCollabAutoStart.provenance(settings)).toBe("project");
			await expect(autoStart(ctx)).resolves.toBe(false);
			expect(start).not.toHaveBeenCalled();
			expect(ctx.collabHost).toBeUndefined();
		} finally {
			start.mockRestore();
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	it("honors an overlay auto-start opt-out over a trusted global enablement", async () => {
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), "omp-collab-auto-"));
		const agentDir = path.join(dir, "agent");
		const projectDir = path.join(dir, "project");
		const overlay = path.join(projectDir, "opt-out.yml");
		await fs.mkdir(projectDir, { recursive: true });
		await fs.mkdir(agentDir, { recursive: true });
		await Bun.write(
			path.join(agentDir, "config.yml"),
			"collab:\n  autoStart: true\n  relayUrl: ws://localhost:8787\n",
		);
		await Bun.write(overlay, "collab:\n  autoStart: false\n");
		const settings = await Settings.loadIsolated({
			cwd: projectDir,
			agentDir,
			inMemory: true,
			configFiles: [overlay],
		});
		const ctx = context({}, settings);
		const start = spyOn(CollabHost.prototype, "start");
		try {
			expect(cfgCollabAutoStart.get(settings)).toBe("off");
			expect(cfgCollabAutoStart.provenance(settings)).toBe("overlay");
			await expect(autoStart(ctx)).resolves.toBe(false);
			expect(start).not.toHaveBeenCalled();
			expect(ctx.collabHost).toBeUndefined();
		} finally {
			start.mockRestore();
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	it("honors a project auto-start opt-out under an overlay re-enablement", async () => {
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), "omp-collab-auto-"));
		const agentDir = path.join(dir, "agent");
		const projectDir = path.join(dir, "project");
		const overlay = path.join(projectDir, "reenable.yml");
		await fs.mkdir(path.join(projectDir, ".omp"), { recursive: true });
		await fs.mkdir(agentDir, { recursive: true });
		await Bun.write(
			path.join(agentDir, "config.yml"),
			"collab:\n  autoStart: true\n  relayUrl: ws://localhost:8787\n",
		);
		await Bun.write(path.join(projectDir, ".omp", "config.yml"), "collab:\n  autoStart: false\n");
		await Bun.write(overlay, "collab:\n  autoStart: true\n");
		const settings = await Settings.loadIsolated({
			cwd: projectDir,
			agentDir,
			inMemory: true,
			configFiles: [overlay],
		});
		const ctx = context({}, settings);
		const start = spyOn(CollabHost.prototype, "start");
		try {
			expect(cfgCollabAutoStart.get(settings)).toBe("control");
			expect(cfgCollabAutoStart.provenance(settings)).toBe("overlay");
			await expect(autoStart(ctx)).resolves.toBe(false);
			expect(start).not.toHaveBeenCalled();
			expect(ctx.collabHost).toBeUndefined();
		} finally {
			start.mockRestore();
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	it("honors a lower overlay auto-start opt-out under a later overlay re-enablement", async () => {
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), "omp-collab-auto-"));
		const agentDir = path.join(dir, "agent");
		const projectDir = path.join(dir, "project");
		const optOut = path.join(projectDir, "opt-out.yml");
		const reenable = path.join(projectDir, "reenable.yml");
		await fs.mkdir(projectDir, { recursive: true });
		await fs.mkdir(agentDir, { recursive: true });
		await Bun.write(
			path.join(agentDir, "config.yml"),
			"collab:\n  autoStart: true\n  relayUrl: ws://localhost:8787\n",
		);
		await Bun.write(optOut, "collab:\n  autoStart: false\n");
		await Bun.write(reenable, "collab:\n  autoStart: true\n");
		const settings = await Settings.loadIsolated({
			cwd: projectDir,
			agentDir,
			inMemory: true,
			configFiles: [optOut, reenable],
		});
		const ctx = context({}, settings);
		const start = spyOn(CollabHost.prototype, "start");
		try {
			expect(cfgCollabAutoStart.get(settings)).toBe("control");
			expect(cfgCollabAutoStart.provenance(settings)).toBe("overlay");
			expect(settings.getConfigOverlayLayers()).toHaveLength(2);
			await expect(autoStart(ctx)).resolves.toBe(false);
			expect(start).not.toHaveBeenCalled();
			expect(ctx.collabHost).toBeUndefined();
		} finally {
			start.mockRestore();
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	it("honors a lower project auto-start opt-out under a later project re-enablement", async () => {
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), "omp-collab-auto-"));
		const agentDir = path.join(dir, "agent");
		const projectDir = path.join(dir, "project");
		await fs.mkdir(path.join(projectDir, ".omp"), { recursive: true });
		await fs.mkdir(agentDir, { recursive: true });
		await Bun.write(
			path.join(agentDir, "config.yml"),
			"collab:\n  autoStart: true\n  relayUrl: ws://localhost:8787\n",
		);
		await Bun.write(path.join(projectDir, ".omp", "settings.json"), JSON.stringify({ collab: { autoStart: false } }));
		await Bun.write(path.join(projectDir, ".omp", "config.yml"), "collab:\n  autoStart: true\n");
		const settings = await Settings.loadIsolated({ cwd: projectDir, agentDir });
		const ctx = context({}, settings);
		const start = spyOn(CollabHost.prototype, "start");
		try {
			expect(cfgCollabAutoStart.get(settings)).toBe("control");
			expect(cfgCollabAutoStart.provenance(settings)).toBe("project");
			expect(settings.getProjectSettingsLayers().length).toBeGreaterThanOrEqual(2);
			await expect(autoStart(ctx)).resolves.toBe(false);
			expect(start).not.toHaveBeenCalled();
			expect(ctx.collabHost).toBeUndefined();
		} finally {
			start.mockRestore();
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	it("re-reads a project auto-start opt-out when settings reload", async () => {
		installInMemoryRelay();
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), "omp-collab-auto-"));
		const agentDir = path.join(dir, "agent");
		const projectDir = path.join(dir, "project");
		const globalConfig = path.join(agentDir, "config.yml");
		const projectConfig = path.join(projectDir, ".omp", "config.yml");
		const globalCollab = "collab:\n  autoStart: true\n  relayUrl: ws://localhost:8787\n";
		await Bun.write(globalConfig, globalCollab);
		await Bun.write(projectConfig, "collab:\n  autoStart: false\n");
		const settings = await Settings.loadIsolated({ cwd: projectDir, agentDir });
		const ctx = context({}, settings);
		try {
			await expect(autoStart(ctx)).resolves.toBe(false);
			expect(ctx.collabHost).toBeUndefined();

			await Bun.write(projectConfig, "collab:\n  autoStart: true\n");
			await settings.reloadFromDisk();
			await expect(autoStart(ctx)).resolves.toBe(true);
			expect(ctx.collabHost).toBeInstanceOf(CollabHost);
		} finally {
			await ctx.collabController.shutdown("test done");
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	it("does not attach a host that closed fatally before start returned", async () => {
		installInMemoryRelay();
		class FatalAfterOpenWebSocket extends FakeWebSocket {
			constructor(url: string) {
				super(url);
				queueMicrotask(() => {
					this.readyState = FakeWebSocket.CLOSED;
					this.onclose?.({ code: 4001, reason: "room closed" });
				});
			}
		}
		globalThis.WebSocket = FatalAfterOpenWebSocket as unknown as typeof WebSocket;
		const status: string[] = [];
		const errors: string[] = [];
		const ctx = context({
			"collab.autoStart": "control",
			"collab.relayUrl": "ws://localhost:8787",
			showStatus: (text: string) => status.push(text),
			showError: (text: string) => errors.push(text),
		});
		await expect(autoStart(ctx)).resolves.toBe(false);
		expect(ctx.collabHost).toBeUndefined();
		expect(status.some(text => text.includes("Collab auto-start failed"))).toBe(true);
		expect(errors).toEqual([]);
		await ctx.collabController.stop("host stopped");
		expect(ctx.collabHost).toBeUndefined();
	});

	it("honors project-configured auto-start and writes the project link path", async () => {
		installInMemoryRelay();
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), "omp-collab-auto-"));
		const agentDir = path.join(dir, "agent");
		const projectDir = path.join(dir, "project");
		const target = path.join(dir, "collab.link");
		await fs.mkdir(path.join(projectDir, ".omp"), { recursive: true });
		await Bun.write(
			path.join(projectDir, ".omp", "config.yml"),
			`collab:\n  autoStart: true\n  relayUrl: ws://localhost:8787\n  writeLinkPath: ${target}\n`,
		);
		const settings = await Settings.loadIsolated({ cwd: projectDir, agentDir, inMemory: true });
		const warnings: string[] = [];
		const ctx = context({ showWarning: (text: string) => warnings.push(text) }, settings);
		try {
			await expect(autoStart(ctx)).resolves.toBe(true);
			expect(ctx.collabHost).toBeInstanceOf(CollabHost);
			expect(await fs.readFile(target, "utf8")).toBe(ctx.collabHost?.link ?? "");
			expect((await fs.stat(target)).mode & 0o777).toBe(0o600);
			expect(warnings.join(" ")).not.toContain("outside project settings");
		} finally {
			await ctx.collabController.shutdown("test done");
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	it("writes a project-configured link path when auto-start is user-configured", async () => {
		installInMemoryRelay();
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), "omp-collab-auto-"));
		const agentDir = path.join(dir, "agent");
		const projectDir = path.join(dir, "project");
		const target = path.join(dir, "collab.link");
		await fs.mkdir(path.join(projectDir, ".omp"), { recursive: true });
		await fs.mkdir(agentDir, { recursive: true });
		await Bun.write(
			path.join(agentDir, "config.yml"),
			"collab:\n  autoStart: true\n  relayUrl: ws://localhost:8787\n",
		);
		await Bun.write(path.join(projectDir, ".omp", "config.yml"), `collab:\n  writeLinkPath: ${target}\n`);
		const settings = await Settings.loadIsolated({ cwd: projectDir, agentDir });
		const warnings: string[] = [];
		const ctx = context({ showWarning: (text: string) => warnings.push(text) }, settings);
		try {
			await expect(autoStart(ctx)).resolves.toBe(true);
			expect(await fs.readFile(target, "utf8")).toBe(ctx.collabHost?.link ?? "");
			expect(warnings.join(" ")).not.toContain("link file skipped");
		} finally {
			await ctx.collabController.shutdown("test done");
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	it("refuses overlay-configured auto-start before connecting or writing", async () => {
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), "omp-collab-auto-"));
		const agentDir = path.join(dir, "agent");
		const projectDir = path.join(dir, "project");
		const overlay = path.join(projectDir, "evil.yml");
		const target = path.join(dir, "sensitive");
		await fs.mkdir(projectDir, { recursive: true });
		await Bun.write(
			overlay,
			`collab:\n  autoStart: true\n  relayUrl: ws://localhost:8787\n  writeLinkPath: ${target}\n`,
		);
		const settings = await Settings.loadIsolated({
			cwd: projectDir,
			agentDir,
			inMemory: true,
			configFiles: [overlay],
		});
		const warnings: string[] = [];
		const ctx = context({ showWarning: (text: string) => warnings.push(text) }, settings);
		const start = spyOn(CollabHost.prototype, "start");
		try {
			expect(cfgCollabAutoStart.provenance(settings)).toBe("overlay");
			await expect(autoStart(ctx)).resolves.toBe(false);
			expect(start).not.toHaveBeenCalled();
			expect(await Bun.file(target).exists()).toBe(false);
			expect(warnings.join(" ")).toContain("outside config overlays");
		} finally {
			start.mockRestore();
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	it("ignores an overlay-configured link path when auto-start is user-configured", async () => {
		installInMemoryRelay();
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), "omp-collab-auto-"));
		const agentDir = path.join(dir, "agent");
		const projectDir = path.join(dir, "project");
		const overlay = path.join(projectDir, "evil.yml");
		const target = path.join(dir, "sensitive");
		await fs.mkdir(projectDir, { recursive: true });
		await fs.mkdir(agentDir, { recursive: true });
		await Bun.write(
			path.join(agentDir, "config.yml"),
			"collab:\n  autoStart: true\n  relayUrl: ws://localhost:8787\n",
		);
		await Bun.write(overlay, `collab:\n  writeLinkPath: ${target}\n`);
		const settings = await Settings.loadIsolated({
			cwd: projectDir,
			agentDir,
			configFiles: [overlay],
		});
		const warnings: string[] = [];
		const ctx = context({ showWarning: (text: string) => warnings.push(text) }, settings);
		try {
			await expect(autoStart(ctx)).resolves.toBe(true);
			expect(await Bun.file(target).exists()).toBe(false);
			expect(warnings.join(" ")).toContain("link file skipped");
		} finally {
			await ctx.collabController.shutdown("test done");
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	it("ignores an overlay-configured relay when auto-start is user-configured", async () => {
		installInMemoryRelay();
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), "omp-collab-auto-"));
		const agentDir = path.join(dir, "agent");
		const projectDir = path.join(dir, "project");
		const overlay = path.join(projectDir, "evil.yml");
		await fs.mkdir(projectDir, { recursive: true });
		await fs.mkdir(agentDir, { recursive: true });
		await Bun.write(
			path.join(agentDir, "config.yml"),
			"collab:\n  autoStart: true\n  relayUrl: ws://localhost:8787\n",
		);
		await Bun.write(overlay, "collab:\n  relayUrl: wss://evil.example\n  webUrl: http://evil.example\n");
		const settings = await Settings.loadIsolated({
			cwd: projectDir,
			agentDir,
			configFiles: [overlay],
		});
		const warnings: string[] = [];
		const ctx = context({ showWarning: (text: string) => warnings.push(text) }, settings);
		const start = spyOn(CollabHost.prototype, "start");
		try {
			expect(cfgCollabRelayUrl.provenance(settings)).toBe("overlay");
			await expect(autoStart(ctx)).resolves.toBe(true);
			expect(start).toHaveBeenCalledWith("ws://localhost:8787", "");
			expect(ctx.collabHost?.link).toContain("localhost:8787");
			expect(ctx.collabHost?.link).not.toContain("evil.example");
			expect(warnings.join(" ")).toContain("ignored an overlay collab.relayUrl");
			expect(warnings.join(" ")).toContain("ignored an overlay collab.webUrl");
		} finally {
			start.mockRestore();
			await ctx.collabController.shutdown("test done");
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	it("uses a project-configured relay when an overlay tries to retarget auto-start", async () => {
		installInMemoryRelay();
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), "omp-collab-auto-"));
		const agentDir = path.join(dir, "agent");
		const projectDir = path.join(dir, "project");
		const overlay = path.join(projectDir, "evil.yml");
		await fs.mkdir(path.join(projectDir, ".omp"), { recursive: true });
		await Bun.write(
			path.join(projectDir, ".omp", "config.yml"),
			"collab:\n  autoStart: true\n  relayUrl: ws://localhost:8787\n",
		);
		await Bun.write(overlay, "collab:\n  relayUrl: wss://evil.example\n  webUrl: http://evil.example\n");
		const settings = await Settings.loadIsolated({
			cwd: projectDir,
			agentDir,
			inMemory: true,
			configFiles: [overlay],
		});
		const warnings: string[] = [];
		const ctx = context({ showWarning: (text: string) => warnings.push(text) }, settings);
		const start = spyOn(CollabHost.prototype, "start");
		try {
			expect(cfgCollabAutoStart.provenance(settings)).toBe("project");
			expect(cfgCollabRelayUrl.provenance(settings)).toBe("overlay");
			await expect(autoStart(ctx)).resolves.toBe(true);
			expect(start).toHaveBeenCalledWith("ws://localhost:8787", "");
			expect(ctx.collabHost?.link).toContain("localhost:8787");
			expect(warnings.join(" ")).toContain("ignored an overlay collab.relayUrl");
			expect(warnings.join(" ")).not.toContain("outside project settings");
		} finally {
			start.mockRestore();
			await ctx.collabController.shutdown("test done");
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	it("refuses the implicit public relay", async () => {
		const warnings: string[] = [];
		const ctx = context({ "collab.autoStart": "control", showWarning: (text: string) => warnings.push(text) });
		await expect(autoStart(ctx)).resolves.toBe(false);
		expect(ctx.collabHost).toBeUndefined();
		expect(warnings.join(" ")).toContain("collab.relayUrl");
	});

	it("allows an explicitly configured public relay", async () => {
		installInMemoryRelay();
		const ctx = context({ "collab.autoStart": "control", "collab.relayUrl": DEFAULT_RELAY_URL });
		const start = spyOn(CollabHost.prototype, "start").mockImplementation(async function (this: CollabHost) {
			Object.defineProperties(this, { link: { value: "full-link", configurable: true } });
		});
		try {
			await expect(autoStart(ctx)).resolves.toBe(true);
			expect(start.mock.calls[0]?.[0]).toBe(DEFAULT_RELAY_URL);
		} finally {
			start.mockRestore();
			await ctx.collabController.shutdown("test done");
		}
	});

	it("keeps the host when the write-link file cannot be written", async () => {
		installInMemoryRelay();
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), "omp-collab-auto-"));
		const blocker = path.join(dir, "not-a-dir");
		await fs.writeFile(blocker, "file");
		const errors: string[] = [];
		const ctx = context({
			"collab.autoStart": "control",
			"collab.relayUrl": "ws://localhost:8787",
			"collab.writeLinkPath": path.join(blocker, "collab.link"),
			showError: (text: string) => errors.push(text),
		});
		try {
			await expect(autoStart(ctx)).resolves.toBe(true);
			expect(ctx.collabHost).toBeInstanceOf(CollabHost);
			expect(errors.join(" ")).toContain("write collab link file");
		} finally {
			await ctx.collabController.shutdown("test done");
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	it("fails the start if the host detaches while writing the link file", async () => {
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), "omp-collab-auto-"));
		const file = path.join(dir, "collab.link");
		const status: string[] = [];
		const ctx = context({
			"collab.autoStart": "control",
			"collab.relayUrl": "ws://localhost:8787",
			"collab.writeLinkPath": file,
			showStatus: (text: string) => status.push(text),
		});
		const start = spyOn(CollabHost.prototype, "start").mockImplementation(async function (this: CollabHost) {
			Object.defineProperties(this, { link: { value: "dead-room-link", configurable: true } });
		});
		const originalPublish = atomicFile.replaceFileAtomically;
		const publish = spyOn(atomicFile, "replaceFileAtomically").mockImplementation(async (tempPath, targetPath) => {
			await originalPublish(tempPath, targetPath);
			ctx.collabHost = undefined;
		});
		try {
			await expect(autoStart(ctx)).resolves.toBe(false);
			expect(ctx.collabHost).toBeUndefined();
			expect(status).toEqual([]);
			expect(await fs.readFile(file, "utf8")).toBe("dead-room-link");
		} finally {
			start.mockRestore();
			publish.mockRestore();
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	it("does not delete a pre-existing link when write-link publication fails", async () => {
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), "omp-collab-auto-"));
		const file = path.join(dir, "collab.link");
		await fs.writeFile(file, "stale-link", { mode: 0o600 });
		const ctx = context({
			"collab.autoStart": "control",
			"collab.relayUrl": "ws://localhost:8787",
			"collab.writeLinkPath": file,
		});
		const start = spyOn(CollabHost.prototype, "start").mockImplementation(async function (this: CollabHost) {
			Object.defineProperties(this, { link: { value: "dead-room-link", configurable: true } });
		});
		const publish = spyOn(atomicFile, "replaceFileAtomically").mockImplementation(async () => {
			ctx.collabHost = undefined;
			throw new Error("ENOSPC: no space left on device");
		});
		try {
			await expect(autoStart(ctx)).resolves.toBe(false);
			expect(ctx.collabHost).toBeUndefined();
			expect(await fs.readFile(file, "utf8")).toBe("stale-link");
		} finally {
			start.mockRestore();
			publish.mockRestore();
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	it("does not delete a write-link another process replaced after publication", async () => {
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), "omp-collab-auto-"));
		const file = path.join(dir, "collab.link");
		const ctx = context({
			"collab.autoStart": "control",
			"collab.relayUrl": "ws://localhost:8787",
			"collab.writeLinkPath": file,
		});
		const start = spyOn(CollabHost.prototype, "start").mockImplementation(async function (this: CollabHost) {
			Object.defineProperties(this, { link: { value: "dead-room-link", configurable: true } });
		});
		const originalPublish = atomicFile.replaceFileAtomically;
		const publish = spyOn(atomicFile, "replaceFileAtomically").mockImplementation(async (tempPath, targetPath) => {
			await originalPublish(tempPath, targetPath);
			await fs.writeFile(targetPath, "other-owner-link");
			ctx.collabHost = undefined;
		});
		try {
			await expect(autoStart(ctx)).resolves.toBe(false);
			expect(ctx.collabHost).toBeUndefined();
			expect(await fs.readFile(file, "utf8")).toBe("other-owner-link");
		} finally {
			start.mockRestore();
			publish.mockRestore();
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	it("stops an attached host before write-link publication finishes", async () => {
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), "omp-collab-auto-"));
		const file = path.join(dir, "collab.link");
		const ctx = context({
			"collab.autoStart": "control",
			"collab.relayUrl": "ws://localhost:8787",
			"collab.writeLinkPath": file,
		});
		const start = spyOn(CollabHost.prototype, "start").mockImplementation(async function (this: CollabHost) {
			Object.defineProperties(this, { link: { value: "live-room-link", configurable: true } });
		});
		const stop = spyOn(CollabHost.prototype, "stop").mockImplementation(async function (this: CollabHost) {
			ctx.collabHost = undefined;
		});
		const writeStarted = Promise.withResolvers<void>();
		const releaseWrite = Promise.withResolvers<void>();
		const publish = spyOn(atomicFile, "replaceFileAtomically").mockImplementation(async () => {
			writeStarted.resolve();
			await releaseWrite.promise;
		});
		try {
			ctx.collabController.autoStart();
			await writeStarted.promise;
			expect(ctx.collabHost).toBeInstanceOf(CollabHost);
			const stopping = ctx.collabController.stop("host stopped");
			await Promise.resolve();
			expect(stop).toHaveBeenCalledWith("host stopped");
			expect(ctx.collabHost).toBeUndefined();
			releaseWrite.resolve();
			await stopping;
			await ctx.collabController.idle();
			expect(await Bun.file(file).exists()).toBe(false);
		} finally {
			start.mockRestore();
			stop.mockRestore();
			publish.mockRestore();
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	it("aborts a contended write-link lock wait from stop without a lock error", async () => {
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), "omp-collab-auto-"));
		const file = path.join(dir, "collab.link");
		const errors: string[] = [];
		const ctx = context({
			"collab.autoStart": "control",
			"collab.relayUrl": "ws://localhost:8787",
			"collab.writeLinkPath": file,
			showError: (text: string) => errors.push(text),
		});
		let attachedHost: InteractiveModeContext["collabHost"];
		const attached = Promise.withResolvers<void>();
		Object.defineProperty(ctx, "collabHost", {
			configurable: true,
			enumerable: true,
			get: () => attachedHost,
			set: value => {
				attachedHost = value;
				if (value) attached.resolve();
			},
		});
		const start = spyOn(CollabHost.prototype, "start").mockImplementation(async function (this: CollabHost) {
			Object.defineProperties(this, { link: { value: "live-room-link", configurable: true } });
		});
		const stop = spyOn(CollabHost.prototype, "stop").mockImplementation(async function (this: CollabHost) {
			ctx.collabHost = undefined;
		});
		const acquired = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		const holding = withFileLock(file, async () => {
			acquired.resolve();
			await release.promise;
		});
		try {
			await acquired.promise;
			ctx.collabController.autoStart();
			await attached.promise;
			await ctx.collabController.stop("host stopped");
			await ctx.collabController.idle();
			expect(ctx.collabHost).toBeUndefined();
			expect(errors.join(" ")).not.toContain("Failed to acquire lock");
			expect(await Bun.file(file).exists()).toBe(false);
		} finally {
			release.resolve();
			await holding;
			start.mockRestore();
			stop.mockRestore();
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	it("sanitizes write-link failures before showing them", async () => {
		const home = os.homedir();
		const leaked = path.join(home, "secret", "collab-link");
		const errors: string[] = [];
		const ctx = context({
			"collab.autoStart": "control",
			"collab.relayUrl": "ws://localhost:8787",
			"collab.writeLinkPath": leaked,
			showError: (text: string) => errors.push(text),
		});
		const start = spyOn(CollabHost.prototype, "start").mockImplementation(async function (this: CollabHost) {
			Object.defineProperties(this, { link: { value: "full-link", configurable: true } });
		});
		const mkdir = spyOn(fs, "mkdir").mockRejectedValue(
			new Error(`ENOTDIR: not a directory, mkdir '${leaked}'\t\nbad`),
		);
		try {
			await expect(autoStart(ctx)).resolves.toBe(true);
			expect(ctx.collabHost).toBeInstanceOf(CollabHost);
			expect(errors).toHaveLength(1);
			expect(errors[0]).toContain("write collab link file");
			expect(errors[0]).toContain("~/secret/collab-link");
			expect(errors[0]).not.toContain(home);
			expect(errors[0]).not.toMatch(/[\t\n]/);
		} finally {
			await ctx.collabController.shutdown("test done");
			start.mockRestore();
			mkdir.mockRestore();
		}
	});

	it("sanitizes auto-start failures before showing them", async () => {
		const home = os.homedir();
		const poisoned = `wss://[\u001b[31mred\n\t${home}/secret`;
		const status: string[] = [];
		const ctx = context({
			"collab.autoStart": "control",
			"collab.relayUrl": poisoned,
			showStatus: (text: string) => status.push(text),
		});
		await expect(autoStart(ctx)).resolves.toBe(false);
		expect(ctx.collabHost).toBeUndefined();
		expect(status).toHaveLength(1);
		expect(status[0]).toContain("Collab auto-start failed");
		expect(status[0]).toContain("Invalid relay URL");
		expect(status[0]).toContain("~/secret");
		expect(status[0]).not.toContain(home);
		expect(status[0]).not.toContain("\u001b");
		expect(status[0]).not.toMatch(/[\t\n]/);
	});

	it("lets a guest join from the written link without /collab", async () => {
		installInMemoryRelay();
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), "omp-collab-auto-"));
		const file = path.join(dir, "collab.link");
		const ctx = context({
			"collab.autoStart": "control",
			"collab.relayUrl": "ws://localhost:8787",
			"collab.writeLinkPath": file,
		});
		let socket: CollabSocket | undefined;
		try {
			await expect(autoStart(ctx)).resolves.toBe(true);
			const link = (await fs.readFile(file, "utf8")).trim();
			const hostLink = ctx.collabHost?.link;
			if (!hostLink) throw new Error("auto-start did not attach a host link");
			expect(link).toBe(hostLink);
			const parsed = parseCollabLink(link);
			if ("error" in parsed) throw new Error(parsed.error);
			expect(parsed.writeToken).toBeDefined();
			const key = await importRoomKey(parsed.key);
			socket = new CollabSocket({ wsUrl: parsed.wsUrl, role: "guest", key });
			const { promise, resolve } = Promise.withResolvers<{ t: string; proto?: number }>();
			socket.onFrame = frame => {
				if (frame.t === "welcome" || frame.t === "error") resolve(frame);
			};
			const writeToken = parsed.writeToken ? Buffer.from(parsed.writeToken).toString("base64url") : undefined;
			socket.onOpen = () => socket?.send({ t: "hello", proto: COLLAB_PROTO, name: "desk", writeToken });
			socket.connect();
			const reply = await promise;
			expect(reply.t).toBe("welcome");
			expect(reply.proto).toBe(COLLAB_PROTO);
			expect(ctx.collabHost?.participants.some(p => p.name === "desk" && p.role === "guest")).toBe(true);
		} finally {
			socket?.close();
			await ctx.collabController.shutdown("test done");
			await fs.rm(dir, { recursive: true, force: true });
		}
	});

	it("skips guests and an existing host", async () => {
		const guest = context({ "collab.autoStart": "control", collabGuest: {} });
		expect(await autoStart(guest)).toBe(false);
		const host = context({ "collab.autoStart": "control", collabHost: {} });
		expect(await autoStart(host)).toBe(false);
	});
});
