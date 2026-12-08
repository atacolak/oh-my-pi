import { Database } from "bun:sqlite";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { parseFrontmatter } from "@oh-my-pi/pi-utils";
import { ModelRegistry } from "../../src/config/model-registry";
import { Settings } from "../../src/config/settings";
import type { Skill } from "../../src/extensibility/skills";
import { createAgentSession } from "../../src/sdk";
import { AuthStorage } from "../../src/session/auth-storage";
import { SessionManager } from "../../src/session/session-manager";

type Mode = "cold" | "warm" | "preloaded" | "hidden-only";

const mode = Bun.argv[2] as Mode | undefined;
const workspace = Bun.argv[3];
const agentDir = Bun.argv[4];
if (!mode || !workspace || !agentDir) throw new Error("usage: authored-skill-description-probe.ts <mode> <workspace> <agentDir>");
if (mode !== "cold" && mode !== "warm" && mode !== "preloaded" && mode !== "hidden-only")
	throw new Error(`unknown mode: ${mode}`);

const LEGACY_WARM_KEY = "359f56de2825b895e3afaaabf3a2df44e816f01b712753dcd87257d2d9122f98";
const LEGACY_POISON = "Legacy compressed hint that must never reach the model.";

const MULTILINE_DESCRIPTION = [
	"Use when auditing authored skill scalars end to end: keep every space, cell, and blank line exactly.",
	"",
	"",
	"| a  | b |",
	"Trailing spaces follow here:   ",
	'Quotes "stay", backslashes C:\\skills\\keep, angle <tags> & ampersands, braces {{literal}}.',
].join("\n");

const ESCAPES_DESCRIPTION =
	'Path C:\\skills\\keep, "quoted" name, tab\there, <tag> & entity, {{braces}}, unicode ✓.';
const EAGER_DESCRIPTION = "Eager probe is preloaded before the first turn and still lists its authored routing description.";
const HIDDEN_DESCRIPTION = "Hidden probe is reachable through the skill URI while staying out of the listing.";
const PRELOADED_DESCRIPTION = [
	"Use when a preloaded skill supplies its own authored description carrying a table row.",
	"| left  | right |",
	"",
	"",
	"tail text",
].join("\n");
const EAGER_MARKER = "EAGER-BODY-MARKER";
const HIDDEN_MARKER = "HIDDEN-BODY-MARKER";
const EMPTY_NAME = "empty-label";

function literalBlock(value: string): string {
	return value
		.split("\n")
		.map(line => (line ? `  ${line}` : ""))
		.join("\n");
}

function skillMarkdown(name: string, frontmatter: string[], body: string): string {
	return ["---", `name: ${name}`, ...frontmatter, "---", "", body].join("\n");
}

async function writeSkill(skillsRoot: string, name: string, frontmatter: string[], body: string): Promise<string> {
	const dir = path.join(skillsRoot, name);
	await fs.mkdir(dir, { recursive: true });
	const file = path.join(dir, "SKILL.md");
	await Bun.write(file, skillMarkdown(name, frontmatter, body));
	return file;
}

async function authoredDescription(file: string): Promise<string> {
	const parsed = parseFrontmatter(await Bun.file(file).text()).frontmatter.description;
	if (typeof parsed !== "string") throw new Error(`skill has no parsed description: ${file}`);
	return parsed;
}

function seedLegacyRow(): void {
	const db = new Database(path.join(agentDir, "skill-descriptions.db"), { create: true });
	try {
		db.run("CREATE TABLE IF NOT EXISTS skill_descriptions (key TEXT PRIMARY KEY, description TEXT NOT NULL)");
		db.run("INSERT OR REPLACE INTO skill_descriptions (key, description) VALUES (?, ?)", [
			LEGACY_WARM_KEY,
			LEGACY_POISON,
		]);
	} finally {
		db.close();
	}
}

type CapturedRequest = Record<string, unknown>;

const captured: CapturedRequest[] = [];

const usage = { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 };
const chunkBase = { id: "chatcmpl-probe", object: "chat.completion.chunk", created: 0, model: "probe" };

function textChunks(text: string): object[] {
	return [
		{ ...chunkBase, choices: [{ index: 0, delta: { role: "assistant", content: text }, finish_reason: null }] },
		{ ...chunkBase, choices: [{ index: 0, delta: {}, finish_reason: "stop" }] },
		{ ...chunkBase, choices: [], usage },
	];
}

function hiddenReadChunks(): object[] {
	return [
		{
			...chunkBase,
			choices: [
				{
					index: 0,
					delta: {
						role: "assistant",
						tool_calls: [
							{
								index: 0,
								id: "call_read_hidden",
								type: "function",
								function: { name: "read", arguments: JSON.stringify({ path: "skill://hidden-probe" }) },
							},
						],
					},
					finish_reason: null,
				},
			],
		},
		{ ...chunkBase, choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] },
		{ ...chunkBase, choices: [], usage },
	];
}

type ChatBody = { stream?: boolean; messages?: Array<{ role?: string }> };

function lastRole(body: ChatBody): string | undefined {
	return body.messages?.at(-1)?.role;
}

function replyChunks(body: ChatBody): object[] {
	const scripted = mode === "cold" || mode === "warm" || mode === "hidden-only";
	return scripted && lastRole(body) !== "tool" ? hiddenReadChunks() : textChunks("done");
}

function bodyFor(chunks: object[]): object {
	const chunk = chunks[0] as { choices: Array<{ delta: { content?: string; tool_calls?: unknown[] } }> };
	const delta = chunk.choices[0]?.delta;
	const message = delta?.tool_calls
		? { role: "assistant", content: null, tool_calls: delta.tool_calls }
		: { role: "assistant", content: delta?.content ?? "" };
	return {
		id: "chatcmpl-probe",
		object: "chat.completion",
		created: 0,
		model: "probe",
		choices: [{ index: 0, message, finish_reason: delta?.tool_calls ? "tool_calls" : "stop" }],
		usage,
	};
}

const server = Bun.serve({
	hostname: "127.0.0.1",
	port: 0,
	async fetch(request) {
		const url = new URL(request.url);
		if (url.pathname.endsWith("/models"))
			return Response.json({ object: "list", data: [{ id: "probe", object: "model", owned_by: "probe" }] });
		if (!url.pathname.endsWith("/chat/completions")) return new Response("not found", { status: 404 });
		const body = (await request.json()) as ChatBody;
		captured.push(body as CapturedRequest);
		const chunks = replyChunks(body);
		if (!body.stream) return Response.json(bodyFor(chunks));
		const events = chunks.map(chunk => `data: ${JSON.stringify(chunk)}\n\n`).join("");
		return new Response(`${events}data: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
	},
});

const skillsRoot = path.join(workspace, ".omp", "skills");

async function seedDiscoverableSkills(): Promise<void> {
	const multilineFile = await writeSkill(
		skillsRoot,
		"exact-multiline",
		["description: |-", literalBlock(MULTILINE_DESCRIPTION)],
		"# Exact Multiline\n\nMultiline body.",
	);
	const escapesFile = await writeSkill(
		skillsRoot,
		"exact-escapes",
		[`description: ${JSON.stringify(ESCAPES_DESCRIPTION)}`],
		"# Exact Escapes\n\nEscapes body.",
	);
	const eagerFile = await writeSkill(
		skillsRoot,
		"eager-probe",
		[`description: ${JSON.stringify(EAGER_DESCRIPTION)}`],
		`# Eager Probe\n\n${EAGER_MARKER}`,
	);
	await writeSkill(
		skillsRoot,
		"hidden-probe",
		["description: " + JSON.stringify(HIDDEN_DESCRIPTION), "hide: true"],
		`# Hidden Probe\n\n${HIDDEN_MARKER}`,
	);
	const parsedMultiline = await authoredDescription(multilineFile);
	const parsedEscapes = await authoredDescription(escapesFile);
	const parsedEager = await authoredDescription(eagerFile);
	if (parsedMultiline !== MULTILINE_DESCRIPTION) throw new Error("multiline description did not parse verbatim");
	if (parsedEscapes !== ESCAPES_DESCRIPTION) throw new Error("escaped description did not parse verbatim");
	if (parsedEager !== EAGER_DESCRIPTION) throw new Error("eager description did not parse verbatim");
}

async function seedHiddenOnly(): Promise<void> {
	await writeSkill(
		skillsRoot,
		"hidden-probe",
		["description: " + JSON.stringify(HIDDEN_DESCRIPTION), "hide: true"],
		`# Hidden Probe\n\n${HIDDEN_MARKER}`,
	);
}

function preloadedSkills(): Skill[] {
	return [
		{
			name: EMPTY_NAME,
			description: "",
			filePath: path.join(workspace, "preloaded", "empty-label", "SKILL.md"),
			baseDir: path.join(workspace, "preloaded", "empty-label"),
			source: "preloaded:user",
		},
		{
			name: "preloaded-scalar",
			description: PRELOADED_DESCRIPTION,
			filePath: path.join(workspace, "preloaded", "preloaded-scalar", "SKILL.md"),
			baseDir: path.join(workspace, "preloaded", "preloaded-scalar"),
			source: "preloaded:user",
		},
	];
}

await fs.mkdir(workspace, { recursive: true });
await fs.mkdir(agentDir, { recursive: true });

if (mode === "cold" || mode === "warm") await seedDiscoverableSkills();
if (mode === "hidden-only") await seedHiddenOnly();
if (mode === "warm") seedLegacyRow();

const settings = Settings.isolated({ "marketplace.autoUpdate": "off" });
settings.setModelRole("default", "probe/probe");
settings.setModelRole("smol", "probe/probe");

const auth = await AuthStorage.create(path.join(agentDir, "auth.db"));
let skillNames: string[] = [];
try {
	const registry = new ModelRegistry(auth, path.join(agentDir, "models.yml"), { settings });
	registry.registerProvider("probe", {
		api: "openai-completions",
		baseUrl: `http://127.0.0.1:${server.port}/v1`,
		apiKey: "synthetic-not-a-credential",
		models: [
			{
				id: "probe",
				name: "Probe",
				reasoning: false,
				input: ["text"],
				cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
				contextWindow: 8192,
				maxTokens: 1024,
			},
		],
	});
	const model = registry.find("probe", "probe");
	if (!model) throw new Error("missing probe model");
	const { session } = await createAgentSession({
		cwd: workspace,
		agentDir,
		sessionManager: SessionManager.inMemory(workspace),
		authStorage: auth,
		modelRegistry: registry,
		settings,
		model,
		disableExtensionDiscovery: true,
		enableMCP: false,
		enableLsp: false,
		skipPythonPreflight: true,
		cacheWarming: false,
		contextFiles: [],
		promptTemplates: [],
		slashCommands: [],
		...(mode === "preloaded" ? { skills: preloadedSkills() } : {}),
		...(mode === "cold" || mode === "warm" ? { autoloadSkills: ["eager-probe"] } : {}),
	});
	skillNames = session.skills.map(skill => skill.name).sort();
	await session.prompt("Run the hidden probe.");
	await session.dispose();
} finally {
	auth.close();
	server.stop(true);
}

console.log(
	JSON.stringify({
		requests: captured,
		skillNames,
		expected: {
			multiline: MULTILINE_DESCRIPTION,
			escapes: ESCAPES_DESCRIPTION,
			eager: EAGER_DESCRIPTION,
			preloaded: PRELOADED_DESCRIPTION,
			emptyName: EMPTY_NAME,
			hiddenName: "hidden-probe",
			hiddenMarker: HIDDEN_MARKER,
			eagerMarker: EAGER_MARKER,
			poison: LEGACY_POISON,
		},
	}),
);
