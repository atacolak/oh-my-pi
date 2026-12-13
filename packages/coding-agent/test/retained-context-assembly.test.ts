import { expect, it } from "bun:test";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { getBundledModel } from "@oh-my-pi/pi-catalog/models";
import { ModelRegistry } from "@oh-my-pi/pi-coding-agent/config/model-registry";
import { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import { getRpcSessionState } from "@oh-my-pi/pi-coding-agent/modes/rpc/rpc-state";
import { createAgentSession } from "@oh-my-pi/pi-coding-agent/sdk";
import type { AgentSession } from "@oh-my-pi/pi-coding-agent/session/agent-session";
import { AuthStorage } from "@oh-my-pi/pi-coding-agent/session/auth-storage";
import { contextAssemblyPromptDigest } from "@oh-my-pi/pi-coding-agent/session/context-assembly";
import { readRetainedContextAssembly } from "@oh-my-pi/pi-coding-agent/session/retained-context-assembly";
import { SessionManager } from "@oh-my-pi/pi-coding-agent/session/session-manager";
import { TempDir } from "@oh-my-pi/pi-utils";

it("retains the accepted assembly across owner disposal without saving the prompt in its receipt or waking the session", async () => {
	using tmp = TempDir.createSync("@omp-assembly-sleep-");
	const dir = tmp.path();
	const manager = SessionManager.create(dir, tmp.join("sessions"));
	const auth = await AuthStorage.create(":memory:");
	let session: AgentSession | undefined;
	try {
		const blocks = ["private assembly fixture", "second block"];
		({ session } = await createAgentSession({
			cwd: dir,
			agentDir: tmp.join("agent"),
			sessionManager: manager,
			settings: Settings.isolated(),
			authStorage: auth,
			modelRegistry: new ModelRegistry(auth, tmp.join("models.yml")),
			model: getBundledModel("openai", "gpt-4o-mini"),
			systemPrompt: blocks,
			toolNames: [],
			skills: [],
			contextFiles: [],
			promptTemplates: [],
			slashCommands: [],
			disableExtensionDiscovery: true,
			enableMCP: false,
			enableLsp: false,
			skipPythonPreflight: true,
		}));
		const { contextAssemblyReceipt: live } = getRpcSessionState(session);
		if (!live) throw new Error("Missing initial context assembly");
		expect(live.effective.digest).toBe(contextAssemblyPromptDigest(session.systemPrompt));
		expect(JSON.stringify(live)).not.toContain(blocks[0]);
		await manager.ensureOnDisk();
		const target = { sessionId: manager.getSessionId(), sessionFile: manager.getCanonicalSessionFile()! };
		expect(live).toMatchObject(target);
		const artifact = path.join(manager.getArtifactsDir()!, "context-assembly.json");
		await session.dispose();
		session = undefined;
		const before = await fs.stat(target.sessionFile);
		expect<unknown>(await readRetainedContextAssembly(target)).toEqual(live);
		expect((await fs.stat(target.sessionFile)).mtimeMs).toBe(before.mtimeMs);
		await expect(readRetainedContextAssembly({ ...target, sessionId: "different" })).rejects.toThrow("identity");
		expect((await fs.stat(artifact)).mode & 0o777).toBe(0o600);
		await Bun.write(artifact, JSON.stringify({ ...live, effective: { ...live.effective, body: blocks[0] } }));
		expect(await readRetainedContextAssembly(target)).toBeNull();
	} finally {
		await session?.dispose();
		auth.close();
	}
});
