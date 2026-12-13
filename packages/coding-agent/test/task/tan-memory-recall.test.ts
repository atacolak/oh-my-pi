/**
 * `/tan` inherits the parent's conversation for context, not as new memory.
 * The parent's recall rides one hidden turn entry, so the clone sends the same
 * system-prompt bytes and the same single copy of that memory, and retains only
 * the work added to its own transcript.
 */
import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import { hindsightBackend } from "@oh-my-pi/pi-coding-agent/hindsight/backend";
import { mnemopiBackend } from "@oh-my-pi/pi-coding-agent/mnemopi/backend";
import { getMnemopiSessionState } from "@oh-my-pi/pi-coding-agent/mnemopi/state";
import { AgentLifecycleManager } from "@oh-my-pi/pi-coding-agent/registry/agent-lifecycle";
import { AgentRegistry } from "@oh-my-pi/pi-coding-agent/registry/agent-registry";
import * as sdk from "@oh-my-pi/pi-coding-agent/sdk";
import type { AgentSession } from "@oh-my-pi/pi-coding-agent/session/agent-session";
import { AuthStorage } from "@oh-my-pi/pi-coding-agent/session/auth-storage";
import { SessionManager } from "@oh-my-pi/pi-coding-agent/session/session-manager";
import { TempDir } from "@oh-my-pi/pi-utils";
import { mockSessionStream, openMockSession, runTanJob } from "../helpers/Ucodingagen10";
import { isolateHindsightEnv, type RestoreHindsightEnv } from "../helpers/hindsight-env";

const MEMORY = "The deploy host is alpha-7.";

let restoreHindsightEnv: RestoreHindsightEnv = () => {};
beforeEach(() => {
	restoreHindsightEnv = isolateHindsightEnv();
});

afterEach(() => {
	restoreHindsightEnv();
	vi.restoreAllMocks();
	AgentLifecycleManager.resetGlobalForTests();
	AgentRegistry.resetGlobalForTests();
});

function createParent(dir: TempDir, auth: AuthStorage, settings: Settings) {
	return openMockSession(dir, auth, {
		settings,
		sessionManager: SessionManager.create(dir.path(), dir.join("parent")),
	});
}

async function runTan(parent: AgentSession, work: string, onClone: () => Promise<void>) {
	const realCreate = sdk.createAgentSession;
	vi.spyOn(sdk, "createAgentSession").mockImplementation(async options => {
		const created = await realCreate(options);
		await onClone();
		return created;
	});
	await runTanJob(parent, work);
}

it("sends the parent's recalled memories once from a /tan clone instead of recalling again", async () => {
	using dir = TempDir.createSync("omp-tan-memory-recall-");
	const auth = await AuthStorage.create(dir.join("auth.db"));
	auth.keys.setRuntime("muse-code", "test-key");
	/** Each provider request: the exact system-prompt bytes plus the messages the recall rides in. */
	const requests: { systemPrompt: string[]; messages: string }[] = [];
	vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Network is disabled in this test"));
	mockSessionStream("alpha-7", (_model, context) => {
		requests.push({
			systemPrompt: [...(context.systemPrompt ?? [])],
			messages: JSON.stringify(context.messages ?? []),
		});
	});
	// Sessions start Mnemopi in the background: [parent, clone] settle as each start finishes.
	const mnemopiStarts = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
	const realStart = mnemopiBackend.start;
	const pendingStarts = [...mnemopiStarts];
	vi.spyOn(mnemopiBackend, "start").mockImplementation(async options => {
		await realStart.call(mnemopiBackend, options);
		pendingStarts.shift()?.resolve();
	});
	const settings = Settings.isolated({
		"marketplace.autoUpdate": "off",
		"compaction.enabled": false,
		"task.enableLsp": false,
		"memory.backend": "mnemopi",
		"mnemopi.scoping": "global",
		"mnemopi.dbPath": dir.join("mnemopi.db"),
		"mnemopi.noEmbeddings": true,
		"mnemopi.llmMode": "none",
		"mnemopi.autoRetain": false,
		"mnemopi.recallRelevance": "off",
	});
	try {
		const parent = await createParent(dir, auth, settings);
		try {
			await mnemopiStarts[0]!.promise;
			await getMnemopiSessionState(parent)!.rememberScoped(MEMORY);
			await parent.prompt("Where is the deploy host?");
			await parent.prompt("And which host serves staging?");
			const parentRequest = requests.at(-1)!;
			expect(parentRequest.systemPrompt.join("\n")).not.toContain(MEMORY);
			expect(parentRequest.messages.split(MEMORY).length - 1).toBe(1);

			const requestsBeforeClone = requests.length;
			await runTan(parent, "Check the deploy host", () => mnemopiStarts[1]!.promise);
			const cloneRequest = requests[requestsBeforeClone]!;
			expect(cloneRequest.systemPrompt).toEqual(parentRequest.systemPrompt);
			expect(cloneRequest.messages.split(MEMORY).length - 1).toBe(1);
		} finally {
			await parent.dispose();
		}
	} finally {
		auth.close();
	}
});

it("retains only new /tan turns in a separate Hindsight document", async () => {
	using dir = TempDir.createSync("omp-tan-hindsight-retain-");
	const auth = await AuthStorage.create(dir.join("auth.db"));
	auth.keys.setRuntime("muse-code", "test-key");
	const apiUrl = "http://hindsight.test";
	const documents = new Map<string, string>();
	const parentRetained = Promise.withResolvers<void>();
	const forkRetained = Promise.withResolvers<void>();
	const captureRetain = async (input: string | URL | Request, init?: RequestInit | BunFetchRequestInit) => {
		const url = String(input);
		if (!url.startsWith(`${apiUrl}/`)) throw new Error(`Unexpected request: ${url}`);
		if (url.endsWith("/memories") && init?.method === "POST") {
			const { items }: { items: { document_id: string; content: string }[] } = JSON.parse(String(init.body));
			for (const item of items) {
				documents.set(item.document_id, item.content);
				if (item.content.includes("inspect staging")) forkRetained.resolve();
				else if (item.content.includes("Parent transcript")) parentRetained.resolve();
			}
		}
		return Response.json({});
	};
	const fetchMock = Object.assign(captureRetain, { preconnect: globalThis.fetch.preconnect });
	vi.spyOn(globalThis, "fetch").mockImplementation(fetchMock);
	let reply = "The parent deploy host is alpha-7.";
	mockSessionStream(() => reply);
	const parentStarted = Promise.withResolvers<void>();
	const cloneStarted = Promise.withResolvers<void>();
	const realStart = hindsightBackend.start;
	vi.spyOn(hindsightBackend, "start").mockImplementation(async options => {
		await realStart.call(hindsightBackend, options);
		(options.session.sessionId.includes(":tan:") ? cloneStarted : parentStarted).resolve();
	});
	const settings = Settings.isolated({
		"marketplace.autoUpdate": "off",
		"compaction.enabled": false,
		"task.enableLsp": false,
		"memory.backend": "hindsight",
		"hindsight.apiUrl": apiUrl,
		"hindsight.autoRecall": false,
		"hindsight.mentalModelsEnabled": false,
		"hindsight.retainEveryNTurns": 1,
	});
	try {
		const parent = await createParent(dir, auth, settings);
		try {
			await parentStarted.promise;
			await parent.prompt("Parent transcript: the deploy host is alpha-7.");
			await parentRetained.promise;
			const parentDocumentId = [...documents].find(([, content]) => content.includes("Parent transcript"))?.[0];
			expect(parentDocumentId).toBeDefined();
			const parentDocument = documents.get(parentDocumentId!)!;
			expect(parentDocument).toContain("the deploy host is alpha-7");
			expect(parentDocument).toContain("The parent deploy host is alpha-7.");

			reply = "Staging deploys from beta-2.";
			await runTan(parent, "Tan transcript: inspect staging.", () => cloneStarted.promise);
			await forkRetained.promise;
			const forkDocumentId = [...documents].find(([, content]) => content.includes("inspect staging"))?.[0];
			expect(forkDocumentId).toBeDefined();
			const forkDocument = documents.get(forkDocumentId!)!;
			expect(forkDocument).toContain("Staging deploys from beta-2.");
			expect(forkDocument).not.toContain("the deploy host is alpha-7");
			expect(forkDocument).not.toContain("The parent deploy host is alpha-7.");
			expect(documents.get(parentDocumentId!)).toBe(parentDocument);
		} finally {
			await parent.dispose();
		}
	} finally {
		auth.close();
	}
});
