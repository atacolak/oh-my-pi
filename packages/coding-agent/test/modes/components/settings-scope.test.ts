import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import * as fs from "node:fs";
import * as path from "node:path";
import { invalidate as invalidateCapabilityFsCache } from "@oh-my-pi/pi-coding-agent/capability/fs";
import { cfgDisabledProviders } from "@oh-my-pi/pi-coding-agent/config/model-settings";
import { Settings, settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import { createSettingsHost } from "@oh-my-pi/pi-coding-agent/config/settings-ui";
import { cfgThemeDark } from "@oh-my-pi/pi-coding-agent/modes/settings";
import { cfgAskEnabled } from "@oh-my-pi/pi-coding-agent/tools/settings";
import { SettingsWindow } from "../../../src/ui/overlays/settings/settings";
import { AgentStorage } from "@oh-my-pi/pi-coding-agent/session/agent-storage";
import * as vcs from "@oh-my-pi/pi-natives/vcs";
import type { TestTerminal } from "@oh-my-pi/pi-tui/testing/terminal";
import { TempDir } from "@oh-my-pi/pi-utils";
import { YAML } from "bun";
import { mountOverlay } from "../../helpers/overlay-terminal";
import { beginSettingsTest, restoreSettingsTestState, type SettingsTestState } from "../../helpers/settings-test-state";

describe("project-scoped /settings persist layer", () => {
	let settingsState: SettingsTestState | undefined;
	let tempDir: TempDir;
	let projectDir: string;
	let agentDir: string;
	let projectConfigPath: string;
	let changes: Array<{ path: string; value: unknown }>;
	let terminals: TestTerminal[];

	beforeEach(async () => {
		settingsState = beginSettingsTest();
		tempDir = TempDir.createSync("@pi-settings-scope-test-");
		projectDir = tempDir.join("project");
		agentDir = tempDir.join("agent");
		projectConfigPath = path.join(projectDir, ".omp", "config.yml");
		fs.mkdirSync(agentDir, { recursive: true });
		await Bun.write(path.join(agentDir, "config.yml"), YAML.stringify({ ask: { enabled: false } }, null, 2));
		await Bun.write(projectConfigPath, YAML.stringify({ ask: { enabled: true }, custom: { keep: true } }, null, 2));
		await Settings.init({ cwd: projectDir, agentDir });
		changes = [];
		terminals = [];
	});

	afterEach(() => {
		for (const terminal of terminals) terminal.dispose();
		vi.restoreAllMocks();
		restoreSettingsTestState(settingsState);
		settingsState = undefined;
		AgentStorage.close();
		tempDir.removeSync();
	});

	function mountWindow(): TestTerminal {
		const terminal = mountOverlay(
			() =>
				SettingsWindow({
					context: {
						availableThinkingLevels: [],
						availableThemes: ["dark-one", "titanium"],
						providers: [],
						settings: createSettingsHost(projectDir),
					},
					callbacks: {
						onChange: (settingPath, value) => changes.push({ path: settingPath, value }),
						onCancel: () => {},
					},
				}),
			{ focusKind: "__root__" },
		);
		terminals.push(terminal);
		return terminal;
	}

	function screenLines(terminal: TestTerminal): string[] {
		terminal.render();
		return (terminal.fullscreen() ?? terminal.screen()).map(row => Bun.stripANSI(row));
	}

	function screen(terminal: TestTerminal): string {
		return screenLines(terminal).join("\n");
	}

	/** Clicks setting row `match` twice: the first click selects, the second activates its control. */
	function activateRow(terminal: TestTerminal, match: RegExp): void {
		const row = screenLines(terminal).findIndex(line => match.test(line));
		expect(row).toBeGreaterThanOrEqual(0);
		for (let click = 0; click < 2; click++) {
			terminal.mouse({ row, col: 12, button: "left", action: "press", mods: [] });
			terminal.mouse({ row, col: 12, button: "left", action: "release", mods: [] });
		}
	}

	it("writes a project layer value to native .omp/config.yml without copying inherited keys", async () => {
		expect(cfgAskEnabled.get(settings)).toBe(true);
		cfgAskEnabled.setProject(settings, false);
		expect(cfgAskEnabled.get(settings)).toBe(false);
		await settings.flush();
		expect(YAML.parse(await Bun.file(projectConfigPath).text())).toEqual({
			ask: { enabled: false },
			custom: { keep: true },
		});
		expect(YAML.parse(await Bun.file(path.join(agentDir, "config.yml")).text())).toEqual({ ask: { enabled: false } });
	});

	it("keeps the latest project edit when a sibling disk edit lands during debounce", async () => {
		await Bun.write(
			projectConfigPath,
			YAML.stringify({ theme: { dark: "dark-one" }, ask: { enabled: true } }, null, 2),
		);
		await settings.reloadFromDisk();
		cfgThemeDark.setProject(settings, "titanium");
		cfgThemeDark.setProject(settings, "alabaster");
		await Bun.write(
			projectConfigPath,
			YAML.stringify({ theme: { dark: "dark-one" }, ask: { enabled: false } }, null, 2),
		);

		await settings.flush();

		expect(cfgThemeDark.get(settings)).toBe("alabaster");
		expect(cfgAskEnabled.get(settings)).toBe(false);
		expect(YAML.parse(await Bun.file(projectConfigPath).text())).toEqual({
			theme: { dark: "alabaster" },
			ask: { enabled: false },
		});
	});

	it("preserves a newer same-key disk edit after repeated project edits", async () => {
		await Bun.write(projectConfigPath, YAML.stringify({ theme: { dark: "dark-one" } }, null, 2));
		await settings.reloadFromDisk();
		cfgThemeDark.setProject(settings, "titanium");
		cfgThemeDark.setProject(settings, "alabaster");
		await Bun.write(projectConfigPath, YAML.stringify({ theme: { dark: "anthracite" } }, null, 2));

		await settings.flush();

		expect(cfgThemeDark.get(settings)).toBe("anthracite");
		expect(YAML.parse(await Bun.file(projectConfigPath).text())).toEqual({ theme: { dark: "anthracite" } });
	});

	it("keeps a project-provided disabledProviders list out of the native project write", async () => {
		const projectSettingsPath = path.join(projectDir, ".omp", "settings.json");
		await Bun.write(projectSettingsPath, JSON.stringify({ disabledProviders: ["codex"] }));
		invalidateCapabilityFsCache(projectSettingsPath);
		await settings.reloadFromDisk();
		expect(cfgDisabledProviders.get(settings)).toEqual(["codex"]);

		cfgAskEnabled.setProject(settings, false);
		await settings.flush();

		expect(cfgDisabledProviders.get(settings)).toEqual(["codex"]);
		expect(YAML.parse(await Bun.file(projectConfigPath).text())).toEqual({
			ask: { enabled: false },
			custom: { keep: true },
		});
		await settings.reloadFromDisk();
		expect(cfgDisabledProviders.get(settings)).toEqual(["codex"]);
	});

	it("opens in the project scope and switches to global with Alt+S", () => {
		const terminal = mountWindow();
		expect(screen(terminal)).toContain(`Settings · ${path.basename(projectDir)}`);

		terminal.press("alt+s");
		expect(screen(terminal)).toContain("Settings · global");

		terminal.press("alt+s");
		expect(screen(terminal)).toContain(`Settings · ${path.basename(projectDir)}`);
	});

	it("writes the global layer without live callbacks when the project value still wins", async () => {
		cfgAskEnabled.set(settings, true);
		const terminal = mountWindow();

		terminal.press("alt+s");
		expect(screen(terminal)).toContain("Settings · global");
		terminal.type("Enable the ask tool");
		activateRow(terminal, /Ask\s+(true|false)/);

		expect(settings.globalLayerValue(cfgAskEnabled)).toBe(false);
		expect(cfgAskEnabled.get(settings)).toBe(true);
		expect(changes).toEqual([]);

		await settings.flush();
		expect(YAML.parse(await Bun.file(path.join(agentDir, "config.yml")).text())).toEqual({ ask: { enabled: false } });
		expect(YAML.parse(await Bun.file(projectConfigPath).text())).toEqual({
			ask: { enabled: true },
			custom: { keep: true },
		});
	});

	it("inherits the global fallback when removing a project override", async () => {
		const terminal = mountWindow();
		terminal.type("Enable the ask tool");
		activateRow(terminal, /Ask\s+(true|false)/);
		terminal.press("escape");
		terminal.press("delete");

		expect(cfgAskEnabled.get(settings)).toBe(false);
		expect(changes.at(-1)).toEqual({ path: "ask.enabled", value: false });

		await settings.flush();
		expect(YAML.parse(await Bun.file(projectConfigPath).text())).toEqual({ custom: { keep: true } });
		expect(YAML.parse(await Bun.file(path.join(agentDir, "config.yml")).text())).toEqual({ ask: { enabled: false } });
	});

	it("computes the project label once instead of rediscovering the repo on each render", () => {
		const repoSpy = vi.spyOn(vcs, "repo");
		const terminal = mountWindow();
		const discoveries = repoSpy.mock.calls.length;
		expect(discoveries).toBeGreaterThan(0);
		terminal.render();
		terminal.render();
		expect(repoSpy.mock.calls.length).toBe(discoveries);
		expect(screen(terminal)).toContain(`Settings · ${path.basename(projectDir)}`);
	});
});
