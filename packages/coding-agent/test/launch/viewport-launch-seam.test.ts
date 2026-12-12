import { afterEach, describe, expect, it, vi } from "bun:test";
import * as path from "node:path";
import { parseArgs } from "@oh-my-pi/pi-coding-agent/cli/args";
import { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import { runRootCommand } from "@oh-my-pi/pi-coding-agent/main";
import { AuthStorage } from "@oh-my-pi/pi-coding-agent/session/auth-storage";
import { setInteractiveHost, TempDir } from "@oh-my-pi/pi-utils";
import { cfgTuiScreen } from "../../src/modes/settings";

/** The screen mode a launch ends up with, observed where the session is created. */
async function launchedScreen(env: string | undefined): Promise<string | undefined> {
	using tempDir = TempDir.createSync("@omp-alt-screen-");
	const authStorage = await AuthStorage.create(path.join(tempDir.path(), "auth.db"));
	const settings = Settings.isolated({ "marketplace.autoUpdate": "off" });
	const previousEnv = Bun.env.PI_TUI_RENDER_BACKEND;
	const previousInteractiveHost = setInteractiveHost(false);
	const originalIsTTY = process.stdin.isTTY;
	const previousExitCode = process.exitCode;
	Object.defineProperty(process.stdin, "isTTY", { value: true, configurable: true });
	if (env === undefined) delete Bun.env.PI_TUI_RENDER_BACKEND;
	else Bun.env.PI_TUI_RENDER_BACKEND = env;

	const parsed = parseArgs([]);
	parsed.noExtensions = true;
	parsed.noSkills = true;
	parsed.noRules = true;
	parsed.noTools = true;
	parsed.noLsp = true;
	parsed.sessionDir = tempDir.path();

	let observed: string | undefined;
	try {
		await runRootCommand(parsed, [], {
			discoverAuthStorage: async () => authStorage,
			settings,
			createAgentSession: async () => {
				observed = cfgTuiScreen.get(settings);
				throw new Error("stop after observing the screen mode");
			},
		});
	} catch (error) {
		expect(String(error)).toContain("stop after observing the screen mode");
	} finally {
		setInteractiveHost(previousInteractiveHost);
		Object.defineProperty(process.stdin, "isTTY", { value: originalIsTTY, configurable: true });
		process.exitCode = previousExitCode ?? 0;
		if (previousEnv === undefined) delete Bun.env.PI_TUI_RENDER_BACKEND;
		else Bun.env.PI_TUI_RENDER_BACKEND = previousEnv;
	}
	return observed;
}

describe("PI_TUI_RENDER_BACKEND — app viewport selection", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("draws the session fullscreen for the launcher's app-viewport variable", async () => {
		expect(await launchedScreen("app-viewport")).toBe("fullscreen");
	}, 60000);

	it("leaves other values on the configured screen mode", async () => {
		expect(await launchedScreen(undefined)).toBe("inline");
		expect(await launchedScreen("term")).toBe("inline");
	}, 60000);
});
