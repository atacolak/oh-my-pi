import { parseAgentFields } from "../src/discovery/helpers";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { type } from "@oh-my-pi/omptype";
import { getBundledModel } from "@oh-my-pi/pi-catalog/models";
import { ModelRegistry } from "@oh-my-pi/pi-coding-agent/config/model-registry";
import { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import {
	type CreateAgentSessionOptions,
	type CustomTool,
	type ExtensionFactory,
	createAgentSession,
	discoverAuthStorage,
} from "@oh-my-pi/pi-coding-agent/sdk";
import { SessionManager } from "@oh-my-pi/pi-coding-agent/session/session-manager";
import { removeSyncWithRetries, Snowflake } from "@oh-my-pi/pi-utils";

function mcpTool(serverName: string, toolName: string): CustomTool {
	return {
		name: `mcp__${serverName}_${toolName}`,
		label: `${serverName} ${toolName}`,
		description: `${serverName} ${toolName}`,
		parameters: type({}),
		mcpServerName: serverName,
		mcpToolName: toolName,
		async execute() {
			return { content: [{ type: "text", text: toolName }] };
		},
	};
}

describe("createAgentSession agent load policy", () => {
	const tempDirs: string[] = [];
	let modelRegistry!: ModelRegistry;
	let registryAuthDir: string;

	const makeTempDir = (): string => {
		const tempDir = path.join(os.tmpdir(), `pi-sdk-agent-load-${Snowflake.next()}`);
		tempDirs.push(tempDir);
		fs.mkdirSync(tempDir, { recursive: true });
		return tempDir;
	};

	const baseOptions = (tempDir: string): CreateAgentSessionOptions => ({
		cwd: tempDir,
		agentDir: tempDir,
		modelRegistry,
		sessionManager: SessionManager.inMemory(),
		settings: Settings.isolated(),
		model: getBundledModel("openai", "gpt-4o-mini"),
		disableExtensionDiscovery: true,
		skills: [],
		contextFiles: [],
		promptTemplates: [],
		slashCommands: [],
		enableMCP: false,
		enableLsp: false,
		rules: [],
		workspaceTree: { rootPath: tempDir, rendered: "", truncated: false, totalLines: 0, agentsMdFiles: [] },
	});

	beforeAll(async () => {
		registryAuthDir = path.join(os.tmpdir(), `pi-sdk-agent-load-auth-${Snowflake.next()}`);
		fs.mkdirSync(registryAuthDir, { recursive: true });
		modelRegistry = new ModelRegistry(await discoverAuthStorage(registryAuthDir));
	});

	afterEach(() => {
		for (const tempDir of tempDirs.splice(0)) {
			removeSyncWithRetries(tempDir);
		}
	});

	afterAll(() => {
		modelRegistry.authStorage.close();
		removeSyncWithRetries(registryAuthDir);
	});

	it("keeps generated skills local across sessions and refuses linked stores", async () => {
		const cwd = makeTempDir();
		const open = (agentName:string, closed = false) => createAgentSession({
			...baseOptions(cwd), agentName, sessionManager: SessionManager.inMemory(cwd),
			skills: undefined, toolNames: ["manage_skill","read","bash","eval"],
			skillLoadPolicy: { eager:[], discoverable: closed ? [] : ["@workspace"] },
		});
		const first = (await open("builder")).session;
		const skill = {name:"fix-cache",description:"Fix this cache",body:"First procedure"};
		try {
			expect(first.getActiveToolNames()).toContain("manage_skill");
			const manage = first.getToolByName("manage_skill");
			if(!manage) throw new Error("Missing manage_skill");
			await manage.execute("create",{action:"create",...skill});
			expect(first.skills.some(s=>s.name===skill.name)).toBe(true);
			expect(JSON.stringify((await manage.execute("read",{action:"read",name:skill.name})).content)).toContain(skill.body);
			await manage.execute("update",{action:"update",...skill,body:"Revised procedure"});
			await expect(manage.execute("delete",{action:"delete", name:skill.name})).rejects.toThrow("cannot be deleted");
			const file = path.join(cwd,".omp/managed-skills/builder/fix-cache/SKILL.md");
			expect(fs.readFileSync(file,"utf8")).toContain("Revised procedure");
		} finally {await first.dispose();}
		for (const [profile,closed,seen] of [["builder",false,true],["critic",false,false],["builder",true,false]] as const) {
			const {session} = await open(profile,closed);
			try {
				expect(session.skills.some(s=>s.name===skill.name)).toBe(seen);
				if(seen) {
					const result = await session.getToolByName("read")?.execute("read-uri",{path:"skill://fix-cache"});
					expect(JSON.stringify(result?.content)).toContain("Revised procedure");
				}
			} finally {await session.dispose();}
		}
		const promoted = (await createAgentSession({
			...baseOptions(cwd),agentName:"builder",sessionManager:SessionManager.inMemory(cwd),
			skills:undefined,toolNames:["read","manage_skill"],skillLoadPolicy:{eager:["fix-cache"],discoverable:[]},
		})).session;
		try {
			expect(promoted.messages.filter(m => JSON.stringify(m).includes("Revised procedure"))).toHaveLength(1);
		} finally {await promoted.dispose();}
		const outside = makeTempDir();
		fs.symlinkSync(outside,path.join(cwd,".omp/managed-skills/other"));
		const {session} = await open("other");
		try {
			await expect(session.getToolByName("manage_skill")?.execute("create",{action:"create",...skill})).rejects.toThrow("Unsafe workspace");
			expect(fs.readdirSync(outside)).toEqual([]);
		} finally {await session.dispose();}
	},30_000);

	it("retains role instructions and separately advertises usable commands when a profile requests discoverable eval", async () => {
		const role = parseAgentFields({name:"demo-role",description:"fixture",
			tools:{essential:["bash"],discoverable:["actor_status","eval","grep"]},
			mcps:{essential:["mail"],discoverable:["docs"]},skills:{essential:["triage"],discoverable:["notes"], review:true}});
		expect(role?.skills?.review).toBe(true);
		expect(role?.skills?.eager).toEqual(["triage"]);
		expect(role?.mcp).toEqual(["mail","docs"]);
		if (!role?.toolLoad || !role.tools || !role.mcpLoad || !role.mcp) throw new Error("missing profile");
		const {session} = await createAgentSession({...baseOptions(makeTempDir()),customSystemPrompt:"role instructions",
			toolNames:role.tools, toolLoad:{declared:true,names:role.tools,...role.toolLoad},
			mcpLoad:{declared:true,names:role.mcp,...role.mcpLoad},
			customTools:[{...mcpTool("docs","query"), summary:"Search project documents.",loadMode:"discoverable"}],
			extensions:[pi=>{pi.registerTool({name:"actor_status",label:"Actor Status",summary:"Inspect a known actor.",
				description:"Longer detailed help for the status tool.",parameters:type({target:"string"}),
				async execute(){ return {content:[{type:"text",text:"ok"}]}; }});}]});
		try {
			await session.refreshMCPTools([mcpTool("mail","search"),mcpTool("docs","get"),mcpTool("off","get")]);
			expect(session.getActiveToolNames()).toContain("eval");
			expect(session.getActiveToolNames()).toContain("grep");
			expect(session.getActiveToolNames()).toContain("mcp__mail_search");
			expect(session.getMountedToolCommandNames()).toContain("mcp__docs_get");
			expect(session.getAllToolNames()).not.toContain("mcp__off_get");
			expect(session.getMountedToolCommandNames()).not.toContain("eval");
			expect(session.getMountedToolCommandNames()).toContain("actor_status");
			const blocks=session.systemPrompt;
			expect(blocks[0]).toContain("role instructions");
			expect(blocks.join("\n")).toContain("Search project documents.");
			expect(blocks[0]).not.toContain("Inspect a known actor.");
			expect(blocks.join("\n").split("Inspect a known actor.")).toHaveLength(2);
			const result=await session.getToolByName("bash")?.execute("help",{command:"actor_status --help"});
			expect(JSON.stringify(result?.content)).toContain("Longer detailed help");
		} finally {await session.dispose();}
	},30_000);

	it("applies toolLoad maps on create and filters MCP tools on late refresh", async () => {
		const tempDir = makeTempDir();
		const probe: ExtensionFactory = pi => {
			pi.registerTool({
				name: "probe",
				label: "Probe",
				description: "Discoverable unless the agent map promotes it.",
				parameters: type({}),
				loadMode: "discoverable",
				async execute() {
					return { content: [{ type: "text", text: "probe" }] };
				},
			});
		};
		const { session } = await createAgentSession({
			...baseOptions(tempDir),
			extensions: [probe],
			toolNames: ["read", "write", "probe"],
			restrictToolNames: false,
			toolLoad: {
				declared: true,
				names: ["read", "probe"],
				eager: ["read", "probe"],
				discoverable: [],
			},
			mcpLoad: {
				declared: true,
				names: ["youtube"],
				eager: [],
				discoverable: ["youtube"],
			},
		});
		try {
			expect(session.getActiveToolNames()).toContain("read");
			expect(session.getActiveToolNames()).toContain("probe");
			expect(session.getXdevToolEntries().map(entry => entry.name)).not.toContain("probe");

			await session.refreshMCPTools([mcpTool("mail", "search"), mcpTool("youtube", "list")]);
			const enabled = session.getEnabledToolNames();
			expect(enabled.some(name => name.includes("youtube"))).toBe(true);
			expect(enabled.some(name => name.includes("mail"))).toBe(false);
			expect(session.getAllToolNames().some(name => name.includes("mail"))).toBe(false);
		} finally {
			await session.dispose();
		}
	}, 60_000);
});
