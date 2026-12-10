import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { buildSystemPrompt } from "@oh-my-pi/pi-coding-agent/system-prompt";
import { cleanupTempHome } from "./helpers/temp-home-cleanup";

const EMPTY_TREE = {
	rootPath: "",
	rendered: "",
	truncated: false,
	totalLines: 0,
	agentsMdFiles: [],
};

const TOOLS = new Map([
	[
		"read",
		{
			label: "Read",
			description: "Reads files from disk.",
			readsSkillUris: true,
			parameters: { type: "object", properties: { path: { type: "string" } } },
		},
	],
]);

const SKILL = {
	name: "alpha",
	description: "Alpha skill",
	filePath: "/skills/alpha/SKILL.md",
	baseDir: "/skills/alpha",
	source: "user",
};

describe("system prompt context composition", () => {
	let tempDir = "";
	let tempHomeDir = "";
	let originalHome: string | undefined;

	beforeEach(() => {
		tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "omp-composition-cwd-"));
		tempHomeDir = fs.mkdtempSync(path.join(os.tmpdir(), "omp-composition-home-"));
		originalHome = process.env.HOME;
		process.env.HOME = tempHomeDir;
	});

	afterEach(cleanupTempHome(() => ({ tempDir, tempHomeDir, originalHome })));

	async function build() {
		return buildSystemPrompt({
			cwd: tempDir,
			tools: TOOLS,
			toolNames: ["read"],
			contextFiles: [{ path: path.join(tempDir, "AGENTS.md"), content: "CONTEXT-BODY" }],
			skills: [SKILL],
			rules: [{ name: "commit", description: "Commit rules", path: path.join(tempDir, "rules/commit.md") }],
			alwaysApplyRules: [
				{ name: "always", content: "ALWAYS-APPLY-BODY", path: path.join(tempDir, "rules/always.md") },
			],
			workspaceTree: EMPTY_TREE,
			activeRepoContext: null,
			appendSources: [
				{
					id: "memory:hindsight",
					kind: "memory",
					mode: "generated",
					scope: "source-text",
					text: "MEMORY-INSTRUCTIONS-BODY",
				},
			],
		});
	}

	it("describes real loaded sources with content revisions and no bodies", async () => {
		const result = await build();
		const composition = result.composition;
		expect(composition).toBeDefined();

		const byId = new Map(composition?.sources.map(source => [source.id, source]));
		const contextSource = byId.get("context:" + path.join(tempDir, "AGENTS.md"));
		expect(contextSource?.text).toBe("CONTEXT-BODY");
		expect(contextSource?.mode).toBe("eager");
		expect(contextSource?.scope).toBe("source-text");
		expect(contextSource?.blockIndex).toBeUndefined();
		expect(byId.get("skill:alpha")?.text).toBe("Alpha skill");
		expect(byId.get("skill:alpha")?.scope).toBe("source-catalog");
		expect(byId.get("skill:alpha")?.mode).toBe("discoverable");
		expect(byId.get("rule:commit")?.mode).toBe("discoverable");
		expect(byId.get("rule:commit")?.text).toBe("Commit rules");
		expect(byId.get("rule:always")?.mode).toBe("eager");
		expect(byId.get("prompt:personality")?.mode).toBe("eager");
		expect(byId.get("rule:always")?.text).toBe("ALWAYS-APPLY-BODY");
		expect(byId.get("memory:hindsight")?.kind).toBe("memory");
		expect(byId.get("memory:hindsight")?.text).toBe("MEMORY-INSTRUCTIONS-BODY");
		expect(byId.get("prompt:template:bundled")?.kind).toBe("prompt");
		expect(composition?.attribution).toBe("partial");
	});

	it("attributes an emitted prelude block at its real block index", async () => {
		const result = await buildSystemPrompt({
			cwd: tempDir,
			tools: TOOLS,
			toolNames: ["read"],
			contextFiles: [],
			skills: [],
			workspaceTree: EMPTY_TREE,
			activeRepoContext: null,
			evalPreludes: [{ name: "browser", guidance: "BROWSER-GUIDANCE" }],
		});

		const prelude = result.composition?.sources.find(source => source.id === "prelude:browser");
		expect(prelude?.scope).toBe("emitted-block");
		expect(prelude?.blockIndex).toBe(result.systemPrompt.indexOf("BROWSER-GUIDANCE"));
		expect(result.systemPrompt).toContain("BROWSER-GUIDANCE");
	});

	it("attributes an explicitly supplied prompt block by block", async () => {
		const result = await buildSystemPrompt({
			cwd: tempDir,
			customPrompt: "LITERAL-CUSTOM-PROMPT",
			tools: TOOLS,
			toolNames: ["read"],
			contextFiles: [],
			skills: [],
			workspaceTree: EMPTY_TREE,
			activeRepoContext: null,
		});
		const composition = result.composition;

		expect(composition?.sources.some(source => source.id.startsWith("prompt:custom"))).toBe(true);
		expect(composition?.attribution).toBe("partial");

		const controlled = await buildSystemPrompt({
			cwd: tempDir,
			systemPromptTemplate: "ARBITRARY-TEMPLATE",
			tools: TOOLS,
			toolNames: ["read"],
			contextFiles: [],
			skills: [SKILL],
			rules: [{ name: "commit", description: "Commit rules", path: path.join(tempDir, "rules/commit.md") }],
			alwaysApplyRules: [{ name: "always", content: "BODY", path: path.join(tempDir, "rules/always.md") }],
			workspaceTree: EMPTY_TREE,
			activeRepoContext: null,
		});
		const controlledSources = new Map(controlled.composition?.sources.map(source => [source.id, source]));
		expect(controlledSources.get("skill:alpha")?.mode).toBe("discovered");
		expect(controlledSources.get("rule:commit")?.mode).toBe("discovered");
		expect(controlledSources.get("rule:always")?.mode).toBe("discovered");
		expect(controlledSources.get("prompt:personality")?.mode).toBe("discovered");
	});

	it("always attributes the owning prompt source", async () => {
		const result = await buildSystemPrompt({
			cwd: tempDir,
			customPrompt: "LITERAL",
			tools: new Map(),
			toolNames: [],
			contextFiles: [],
			skills: [],
			rules: [],
			workspaceTree: EMPTY_TREE,
			activeRepoContext: null,
			personality: "none",
			appendSources: [],
		});

		expect(result.composition?.attribution).not.toBe("unavailable");
	});
});
