import { afterEach, expect, it, vi } from "bun:test";
import { getBundledModel } from "@oh-my-pi/pi-catalog/models";
import { ModelRegistry } from "@oh-my-pi/pi-coding-agent/config/model-registry";
import { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import { createAgentSession } from "@oh-my-pi/pi-coding-agent/sdk";
import { COMMITTED_HEAD_CUSTOM_TYPE } from "@oh-my-pi/pi-coding-agent/session/session-entries";
import { SessionManager } from "@oh-my-pi/pi-coding-agent/session/session-manager";
import { persistedHeadOf } from "@oh-my-pi/pi-coding-agent/session/session-tools";
import { readSessionHeader } from "@oh-my-pi/pi-coding-agent/session/session-loader";
import { TempDir } from "@oh-my-pi/pi-utils";
import { createInMemoryAuthStorage } from "./helpers/agent-session-setup";
import { captureFetchBodies, LeanSessionKit } from "./helpers/sdk-lean-session";

afterEach(() => vi.restoreAllMocks());

for (const row of [
	{ label: "default to a named profile", current: undefined, target: "lead", allowed: false },
	{ label: "named profile to default", current: "lead", target: undefined, allowed: false },
	{ label: "same named profile", current: "lead", target: "lead", allowed: true },
]) {
	it(`resume ${row.label} preserves the loaded profile instead of silently mixing instructions`, async () => {
		using temp = TempDir.createSync("@omp-resume-profile-");
		const target = SessionManager.create(temp.path(), temp.join("target"));
		if (row.target) await target.setRootAgent(row.target);
		target.appendMessage({ role: "user", content: "Target conversation", timestamp: 1 });
		await target.ensureOnDisk();
		await target.flush();
		const targetFile = target.getSessionFile();
		if (!targetFile) throw new Error("Missing target fixture journal");
		const targetId = target.getSessionId();
		await target.close();
		const manager = SessionManager.create(temp.path(), temp.join("source"));
		if (row.current) await manager.setRootAgent(row.current);
		manager.appendMessage({ role: "user", content: "Source conversation", timestamp: 2 });
		await manager.ensureOnDisk();
		const sourceId = manager.getSessionId();
		const auth = createInMemoryAuthStorage();
		auth.keys.setRuntime("openai", "test-key");
		const fetch = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("No provider requests in resume test"));
		try {
			const { session } = await createAgentSession({
				cwd: temp.path(),
				agentDir: temp.join("agent"),
				authStorage: auth,
				modelRegistry: new ModelRegistry(auth, temp.join("models.yml"), { ignoreLocalModelConfig: true }),
				model: getBundledModel("openai", "gpt-4o-mini"),
				sessionManager: manager,
				rootAgentName: row.current,
				customSystemPrompt: "Stable loaded profile fixture",
				toolNames: ["read"],
				settings: Settings.isolated({ "memory.backend": "off", "compaction.enabled": false }),
				contextFiles: [],
				skills: [],
				rules: [],
				promptTemplates: [],
				disableExtensionDiscovery: true,
				enableMCP: false,
				enableLsp: false,
				skipPythonPreflight: true,
			});
			try {
				const prompt = [...session.systemPrompt];
				const messages = [...session.agent.state.messages];
				const abort = vi.spyOn(session, "abort");
				if (row.allowed) {
					expect(await session.switchSession(targetFile)).toBe(true);
					expect(manager.getSessionId()).toBe(targetId);
					expect(session.agent.state.messages).not.toEqual(messages);
				} else {
					await expect(session.switchSession(targetFile)).rejects.toThrow("different agent profile");
					expect(abort).not.toHaveBeenCalled();
					expect(manager.getSessionId()).toBe(sourceId);
					expect(session.agent.state.messages).toEqual(messages);
				}
				expect(session.getAgentProfileName()).toBe(row.current);
				expect(session.systemPrompt).toEqual(prompt);
				expect((await readSessionHeader(targetFile))?.rootAgent).toBe(row.target);
				expect(fetch).not.toHaveBeenCalled();
			} finally {
				await session.dispose();
			}
		} finally {
			auth.close();
		}
	}, 20_000);
}

for (const row of [
	{
		label: "named restricted profile",
		profile: { agentName: "desk", restrictToolNames: true },
		exact: true,
	},
	{ label: "restricted profile", profile: { restrictToolNames: true }, exact: true },
	{ label: "named profile", profile: { agentName: "desk" }, exact: false },
	{ label: "root-agent profile", profile: { rootAgentName: "desk" }, exact: false },
] as const) {
	it(`sends the current ${row.label} instead of replaying a wider warm-cache declaration on resume`, async () => {
		await using kit = new LeanSessionKit("resume-wire-", { keys: ["venice"] });
		const bodies = captureFetchBodies(undefined, { cachedTokens: 990 });
		const profile = {
			...row.profile,
			model: getBundledModel("venice", "deepseek-v4-1-flash"),
		};
		const manager = SessionManager.create(kit.dir.path(), kit.dir.join("sessions"));
		const first = await kit.start({
			...profile,
			settings: Settings.isolated({ "compaction.enabled": false, "session.persistCommittedHead": true }),
			sessionManager: manager,
			toolNames: ["read", "glob"],
			customSystemPrompt: "Original desk instructions",
		});
		await first.sendUserMessage("First turn");
		const savedHeads = manager.getEntries().flatMap(entry => {
			if (entry.type !== "custom" || entry.customType !== COMMITTED_HEAD_CUSTOM_TYPE) return [];
			const head = persistedHeadOf(entry.data);
			return head ? [head] : [];
		});
		expect(savedHeads.length).toBeGreaterThan(0);
		expect(savedHeads.at(-1)?.systemPrompt.join("\n")).toContain("Original desk instructions");
		expect(savedHeads.at(-1)?.wire?.tools?.map(tool => tool.name)).toEqual(expect.arrayContaining(["glob", "read"]));
		await manager.ensureOnDisk();
		await manager.flush();
		const file = manager.getSessionFile();
		if (!file) throw new Error("Missing saved profile journal");
		await first.dispose();

		const resumed = await kit.start({
			...profile,
			settings: Settings.isolated({ "compaction.enabled": false, "session.persistCommittedHead": true }),
			sessionManager: await SessionManager.open(file),
			toolNames: ["read"],
			customSystemPrompt: "Revised desk instructions",
		});
		await resumed.sendUserMessage("Second turn");
		const requests: { messages: { role: string; content: unknown }[]; tools: { function: { name: string } }[] }[] =
			bodies.filter(body => body.includes('"messages"')).map(body => JSON.parse(body));
		expect(requests).toHaveLength(2);
		if (row.exact) {
			expect(requests.map(request => request.tools.map(t => t.function.name).sort())).toEqual([
				["glob", "read"],
				["read"],
			]);
		} else {
			expect(requests[0]!.tools.map(t => t.function.name)).toEqual(expect.arrayContaining(["glob", "read"]));
			const resumedTools = requests[1]!.tools.map(t => t.function.name);
			expect(resumedTools).toContain("read");
			expect(resumedTools).not.toContain("glob");
		}
		const system = JSON.stringify(requests[1]!.messages.filter(m => m.role === "system"));
		expect(system).toContain("Revised desk instructions");
		expect(system).not.toContain("Original desk instructions");
	}, 20_000);
}
