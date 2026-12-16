import { afterEach, describe, expect, it, vi } from "bun:test";
import { getBundledModel } from "@oh-my-pi/pi-catalog/models";
import { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import { COMMITTED_HEAD_CUSTOM_TYPE } from "@oh-my-pi/pi-coding-agent/session/session-entries";
import { SessionManager } from "@oh-my-pi/pi-coding-agent/session/session-manager";
import { type PersistedHead, persistedHeadOf } from "@oh-my-pi/pi-coding-agent/session/session-tools";
import { getProjectAgentDir } from "@oh-my-pi/pi-utils";
import { captureFetchBodies, LeanSessionKit } from "./helpers/sdk-lean-session";

const MODEL = getBundledModel("venice", "deepseek-v4-1-flash");

interface WireRequest {
	messages: { role: string; content: unknown }[];
	tools: { function: { name: string } }[];
}

function committedHeads(manager: SessionManager): PersistedHead[] {
	return manager.getEntries().flatMap(entry => {
		if (entry.type !== "custom" || entry.customType !== COMMITTED_HEAD_CUSTOM_TYPE) return [];
		const head = persistedHeadOf(entry.data);
		return head ? [head] : [];
	});
}

async function readCommittedHeads(file: string): Promise<PersistedHead[]> {
	const manager = await SessionManager.open(file);
	try {
		return committedHeads(manager);
	} finally {
		await manager.close();
	}
}

afterEach(() => vi.restoreAllMocks());

describe("committed-head journal policy", () => {
	it("writes no committed-head entry by default", async () => {
		await using kit = new LeanSessionKit("head-default-", { keys: ["venice"] });
		captureFetchBodies(undefined, { cachedTokens: 990 });
		const manager = SessionManager.create(kit.dir.path(), kit.dir.join("sessions"));
		const marker = "Synthetic private prompt marker";
		const session = await kit.start({
			sessionManager: manager,
			model: MODEL,
			toolNames: ["read", "glob"],
			customSystemPrompt: marker,
		});

		await session.sendUserMessage("First turn");
		await manager.ensureOnDisk();
		await manager.flush();
		const file = manager.getSessionFile();
		if (!file) throw new Error("Missing saved journal");
		await session.dispose();

		const raw = await Bun.file(file).text();
		expect(raw.includes(marker)).toBe(false);
		const reopened = await SessionManager.open(file);
		try {
			const committed = reopened
				.getEntries()
				.filter(entry => entry.type === "custom" && entry.customType === COMMITTED_HEAD_CUSTOM_TYPE);
			expect(committed).toEqual([]);
		} finally {
			await reopened.close();
		}
	});

	it.each([
		{ label: "rebuilds current inputs by default", replay: false },
		{ label: "replays the saved head when opted in", replay: true },
	])("$label on warm resume without rewriting the original snapshot", async ({ replay }) => {
		await using kit = new LeanSessionKit("head-resume-", { keys: ["venice"] });
		const bodies = captureFetchBodies(undefined, { cachedTokens: 990 });
		const optIn = () => Settings.isolated({ "session.persistCommittedHead": true });
		const manager = SessionManager.create(kit.dir.path(), kit.dir.join("sessions"));
		const first = await kit.start({
			settings: optIn(),
			sessionManager: manager,
			model: MODEL,
			toolNames: ["read", "glob"],
			customSystemPrompt: "Original archived instructions",
		});
		await first.sendUserMessage("First turn");
		await manager.ensureOnDisk();
		await manager.flush();
		const file = manager.getSessionFile();
		if (!file) throw new Error("Missing saved journal");
		await first.dispose();
		const saved = await readCommittedHeads(file);
		expect(saved.at(-1)?.systemPrompt.join("\n")).toContain("Original archived instructions");
		expect(saved.at(-1)?.wire?.tools.map(tool => tool.name)).toContain("glob");

		const resumed = await kit.start({
			...(replay ? { settings: optIn() } : {}),
			sessionManager: await SessionManager.open(file),
			model: MODEL,
			toolNames: ["read"],
			customSystemPrompt: "Revised current instructions",
		});
		await resumed.sendUserMessage("Second turn");
		await resumed.dispose();
		const requests: WireRequest[] = bodies.filter(body => body.includes('"messages"')).map(body => JSON.parse(body));
		expect(requests).toHaveLength(2);
		const [original, next] = requests as [WireRequest, WireRequest];
		const system = next.messages.filter(message => message.role === "system");
		if (replay) {
			expect(system).toEqual(original.messages.filter(message => message.role === "system"));
			expect(next.tools).toEqual(original.tools);
		} else {
			expect(JSON.stringify(system)).toContain("Revised current instructions");
			expect(JSON.stringify(system)).not.toContain("Original archived instructions");
			const names = next.tools.map(tool => tool.function.name);
			expect(names).toContain("read");
			expect(names).not.toContain("glob");
		}
		expect(await readCommittedHeads(file)).toEqual(saved);
	});

	it.each([
		{ label: "does not opt in from project config only", layer: "project", enabled: false },
		{ label: "opts in from global config", layer: "global", enabled: true },
		{ label: "opts in from a config overlay", layer: "overlay", enabled: true },
	] as const)("$label", async ({ layer, enabled }) => {
		await using kit = new LeanSessionKit("head-layer-", { keys: ["venice"] });
		captureFetchBodies(undefined, { cachedTokens: 990 });
		const project = kit.dir.join("project");
		const agentDir = kit.dir.join("agent");
		const yaml = "session:\n  persistCommittedHead: true\n";
		let settings: Settings;
		if (layer === "project") {
			await Bun.write(`${getProjectAgentDir(project)}/config.yml`, yaml);
			settings = await Settings.loadReadOnly({ cwd: project, agentDir });
			expect(settings.getProjectSettings()).toMatchObject({ session: { persistCommittedHead: true } });
		} else if (layer === "global") {
			await Bun.write(`${agentDir}/config.yml`, yaml);
			settings = await Settings.loadReadOnly({ cwd: project, agentDir });
		} else {
			const overlay = kit.dir.join("overlay.yml");
			await Bun.write(overlay, yaml);
			settings = await Settings.loadReadOnly({ cwd: project, agentDir, configFiles: [overlay] });
		}
		const manager = SessionManager.create(project, kit.dir.join("sessions"));
		const session = await kit.start({
			cwd: project,
			agentDir,
			settings,
			sessionManager: manager,
			model: MODEL,
			toolNames: ["read"],
			customSystemPrompt: "Layer instructions",
		});
		await session.sendUserMessage("Layer turn");
		const heads = committedHeads(manager);
		if (enabled) expect(heads.length).toBeGreaterThan(0);
		else expect(heads).toEqual([]);
	});
});
