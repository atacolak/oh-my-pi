import { describe, expect, test } from "bun:test";
import { Effort } from "@oh-my-pi/pi-ai";
import { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import { parseAgentFields } from "@oh-my-pi/pi-coding-agent/discovery/helpers";
import { parseAgent } from "@oh-my-pi/pi-coding-agent/task/agents";
import { parseFrontmatter } from "@oh-my-pi/pi-utils";
import { AUTO_THINKING } from "@oh-my-pi/pi-coding-agent/thinking/levels";
import { resolveBuiltinToolPlan } from "@oh-my-pi/pi-coding-agent/tools";

const parse = (fields: Record<string, unknown>) => parseAgentFields({ name: "agent", description: "desc", ...fields });

describe("parseAgentFields", () => {
	test.each(["main", " Main ", "sub", " Sub "])("rejects the reserved agent name %p", name => {
		expect(parseAgentFields({ name, description: "desc" })).toBeNull();
	});

	test.each<[string, Record<string, unknown>, unknown]>([
		["blocking", { blocking: true }, true],
		["blocking", { blocking: "false" }, false],
		["blocking", { blocking: "sometimes" }, undefined],
		["thinkingLevel", { thinking: "medium" }, Effort.Medium],
		["thinkingLevel", { thinking: "minimal", thinkingLevel: Effort.High }, Effort.High],
		["thinkingLevel", { thinkingLevel: "auto" }, AUTO_THINKING],
		["thinkingLevel", { thinkingLevel: "turbo" }, undefined],
		["tools", {}, undefined],
		["tools", { tools: null }, undefined],
		["tools", { tools: [] }, []],
		// Malformed declarations become an empty built-in allowlist, never the defaults.
		["tools", { tools: "" }, []],
		["tools", { tools: 42 }, []],
		["tools", { tools: [1, 2] }, []],
		["tools", { tools: [1, "Read", true, "Search"] }, ["read", "grep"]],
		["tools", { tools: ["Find", "Glob", "Search", "Grep"] }, ["find", "glob", "grep"]],
		// The legacy eager/discoverable map contributes its union: presentation is the
		// command transport's, while the declared membership stays the allowlist.
		["tools", { tools: { eager: ["read"], discoverable: ["lsp", "search"] } }, ["read", "lsp", "grep"]],
		["tools", { tools: { eager: ["read", "read"], discoverable: [] } }, ["read"]],
		["tools", { tools: { eager: [], discoverable: [] } }, []],
		// The map keeps its own split for presentation: eager stays top-level, discoverable
		// mounts, and an eager duplicate is never also mounted.
		[
			"toolLoad",
			{ tools: { eager: ["Read"], discoverable: ["lsp", "read", " Search "] } },
			{ eager: ["read"], discoverable: ["lsp", "grep"] },
		],
		["toolLoad", { tools: ["read", "lsp"] }, undefined],
		// `mcp`: absent/`*`/`true` inherit every server; `none`/`false`/`[]` none; malformed grants none, never all.
		["mcp", {}, undefined],
		["mcp", { mcp: "*" }, undefined],
		["mcp", { mcp: true }, undefined],
		["mcp", { mcp: "none" }, []],
		["mcp", { mcp: false }, []],
		["mcp", { mcp: [] }, []],
		["mcp", { mcp: null }, []],
		["mcp", { mcp: 42 }, []],
		["mcp", { mcp: "jira, github" }, ["jira", "github"]],
		["mcp", { mcp: [" jira ", 1, "github"] }, ["jira", "github"]],
		// `mcps` is the legacy spelling; the same closed-world rules apply, maps included.
		["mcp", { mcps: "*" }, undefined],
		["mcp", { mcps: [] }, []],
		["mcp", { mcps: "jira, github" }, ["jira", "github"]],
		["mcp", { mcps: { eager: [], discoverable: ["whatsapp", "storage"] } }, ["whatsapp", "storage"]],
		["mcp", { mcp: ["jira"], mcps: ["github"] }, ["jira"]],
		["autoloadSkills", { autoloadSkills: ["skill-a", "skill-b"] }, ["skill-a", "skill-b"]],
		["autoloadSkills", { autoloadSkills: "skill-a, skill-b" }, ["skill-a", "skill-b"]],
		["autoloadSkills", { autoloadSkills: [] }, undefined],
		["autoloadSkills", {}, undefined],
		// Only an absent or null `skills` inherits every parent skill; any other declaration is an allowlist.
		["skills", {}, undefined],
		["skills", { skills: null }, undefined],
		["skills", { skills: [] }, { eager: [], discoverable: [] }],
		["skills", { skills: "" }, { eager: [], discoverable: [] }],
		["skills", { skills: 42 }, { eager: [], discoverable: [] }],
		[
			"skills",
			{ skills: [" review-* ", 1, "lint"] },
			{ eager: [], discoverable: ["review-*", "lint"] },
		],
		["skills", { skills: "review-*, lint" }, { eager: [], discoverable: ["review-*", "lint"] }],
		["skills", { skills: { eager: ["a"], discoverable: ["b"] } }, { eager: ["a"], discoverable: ["b"] }],
		// `rules` keeps declared order and never folds into the skill or tool lists.
		["rules", { rules: ["b-rule", " a-rule "] }, ["b-rule", "a-rule"]],
		["rules", { rules: "b-rule, a-rule" }, ["b-rule", "a-rule"]],
		["rules", {}, undefined],
		["readSummarize", { readSummarize: false }, false],
		["readSummarize", { readSummarize: true }, true],
		["readSummarize", { readSummarize: "false" }, false],
		["readSummarize", { readSummarize: "nope" }, undefined],
		["readSummarize", {}, undefined],
		["memory", { memory: false }, false],
		["memory", { memory: "false" }, false],
		["memory", {}, undefined],
		["prewalk", { prewalk: true }, true],
		["prewalk", { prewalk: "false" }, false],
		["prewalk", { prewalk: " @smol " }, "@smol"],
		["prewalk", { prewalk: "openai/gpt-5-mini" }, "openai/gpt-5-mini"],
		["prewalk", { prewalk: "  " }, undefined],
		["prewalk", {}, undefined],
		["advisor", { advisor: false }, false],
		["advisor", { advisor: "true" }, true],
		["advisor", { advisor: " moonshot/k3 " }, "moonshot/k3"],
		["advisor", { advisor: "@smol:high" }, "@smol:high"],
		["advisor", { advisor: "  " }, undefined],
		["advisor", {}, undefined],
	])("%s from %j → %j", (key, fields, expected) => {
		const parsed = parse(fields);
		if (!parsed) throw new Error("agent fields did not parse");
		expect(parsed[key as keyof typeof parsed]).toEqual(expected);
	});

	test("gives a malformed tools declaration only the required child yield tool, not default built-ins", async () => {
		const plan = await resolveBuiltinToolPlan(
			{
				cwd: "/tmp",
				hasUI: false,
				getSessionFile: () => null,
				getSessionSpawns: () => "",
				settings: Settings.isolated(),
				taskDepth: 1,
				requireYieldTool: true,
				enableLsp: false,
				skipPythonPreflight: true,
			},
			parse({ tools: 42 })?.tools,
		);
		expect(plan.names).toEqual(["yield"]);
	});

	test("parses hide from boolean frontmatter", () => {
		expect(parseAgentFields({ name: "runtime-integrator", description: "desc", hide: true })?.hide).toBe(true);
		expect(parseAgentFields({ name: "runtime-integrator", description: "desc", hide: false })?.hide).toBe(false);
	});

	test("parses modelFallback from boolean and boolean-string frontmatter", () => {
		expect(parseAgentFields({ name: "pinned", description: "desc", modelFallback: false })?.modelFallback).toBe(
			false,
		);
		expect(parseAgentFields({ name: "pinned", description: "desc", modelFallback: "false" })?.modelFallback).toBe(
			false,
		);
		expect(
			parseAgentFields({ name: "pinned", description: "desc", modelFallback: "sometimes" })?.modelFallback,
		).toBeUndefined();
		expect(parseAgentFields({ name: "pinned", description: "desc" })?.modelFallback).toBeUndefined();
	});

	test("reads model-fallback from markdown frontmatter", () => {
		const agent = parseAgent(
			"pinned.md",
			["---", "name: pinned", 'description: "desc"', "model-fallback: false", "---", "body"].join("\n"),
			"project",
		);
		expect(agent.modelFallback).toBe(false);
	});

	test("parses descendant and scope automationAuthor policies", () => {
		expect(
			parseAgentFields({
				name: "runtime-maintainer",
				description: "desc",
				spawns: "scout",
				automationAuthor: {
					allowedAgents: ["pr-maintainer", "capability-maintainer"],
					jurisdiction: "descendants",
				},
			})?.automationAuthor,
		).toEqual({
			allowedAgents: ["pr-maintainer", "capability-maintainer"],
			jurisdiction: "descendants",
		});
		expect(
			parseAgentFields({
				name: "automation-builder",
				description: "desc",
				automationAuthor: { allowedAgents: "*", jurisdiction: "scope" },
			})?.automationAuthor,
		).toEqual({ allowedAgents: "*", jurisdiction: "scope" });
	});

	test("keeps automationAuthor independent from spawns and drops invalid grants", () => {
		const fields = parseAgentFields({
			name: "runtime-maintainer",
			description: "desc",
			spawns: ["scout"],
			automationAuthor: { allowedAgents: [], jurisdiction: "descendants" },
		});
		expect(fields?.spawns).toEqual(["scout"]);
		expect(fields?.automationAuthor).toBeUndefined();
		expect(
			parseAgentFields({
				name: "runtime-maintainer",
				description: "desc",
				automationAuthor: { allowedAgents: "*", jurisdiction: "universe" },
			})?.automationAuthor,
		).toBeUndefined();
	});

	test("parses kebab-case multi-word fields from raw frontmatter", () => {
		const fields = parseAgentFields({
			name: "pinned",
			description: "desc",
			"model-fallback": false,
			"read-summarize": false,
			"thinking-level": "high",
			"autoload-skills": ["user-created-skill-a", "user-created-skill-b"],
			"automation-author": {
				jurisdiction: "descendants",
				"allowed-agents": ["scout"],
			},
		});

		expect(fields?.modelFallback).toBe(false);
		expect(fields?.readSummarize).toBe(false);
		expect(fields?.thinkingLevel).toBe(Effort.High);
		expect(fields?.autoloadSkills).toEqual(["user-created-skill-a", "user-created-skill-b"]);
		expect(fields?.automationAuthor).toEqual({ allowedAgents: ["scout"], jurisdiction: "descendants" });
	});

	test("prefers camelCase over a kebab-case spelling supplied on the same record", () => {
		const fields = parseAgentFields({
			name: "pinned",
			description: "desc",
			modelFallback: true,
			"model-fallback": false,
			readSummarize: true,
			"read-summarize": false,
			thinkingLevel: "low",
			"thinking-level": "high",
			autoloadSkills: ["camel"],
			"autoload-skills": ["kebab"],
			automationAuthor: { jurisdiction: "scope", allowedAgents: "*" },
			"automation-author": { jurisdiction: "descendants", "allowed-agents": ["kebab"] },
		});

		expect(fields?.modelFallback).toBe(true);
		expect(fields?.readSummarize).toBe(true);
		expect(fields?.thinkingLevel).toBe(Effort.Low);
		expect(fields?.autoloadSkills).toEqual(["camel"]);
		expect(fields?.automationAuthor).toEqual({ allowedAgents: "*", jurisdiction: "scope" });
	});

	test("parses kebab-case fields from strict rawKeys frontmatter", () => {
		const { frontmatter } = parseFrontmatter(
			[
				"---",
				"name: pinned",
				'description: "desc"',
				"model-fallback: false",
				"read-summarize: false",
				"thinking-level: high",
				"autoload-skills:",
				"  - user-created-skill-a",
				"automation-author:",
				"  jurisdiction: descendants",
				"  allowed-agents:",
				"    - scout",
				"---",
				"body",
			].join("\n"),
			{ rawKeys: true },
		);

		expect(frontmatter["model-fallback"]).toBe(false);
		const fields = parseAgentFields(frontmatter);
		expect(fields?.modelFallback).toBe(false);
		expect(fields?.readSummarize).toBe(false);
		expect(fields?.thinkingLevel).toBe(Effort.High);
		expect(fields?.autoloadSkills).toEqual(["user-created-skill-a"]);
		expect(fields?.automationAuthor).toEqual({ allowedAgents: ["scout"], jurisdiction: "descendants" });
	});

	test("keeps an opaque output schema verbatim while reading kebab-case keys", () => {
		const output = {
			properties: { "foo-bar": { type: "string" } },
			optionalProperties: { "cache-key": { type: "string" } },
		};
		const fields = parseAgentFields({
			name: "schema-agent",
			description: "desc",
			"model-fallback": false,
			output,
		});

		expect(fields?.modelFallback).toBe(false);
		expect(fields?.output).toBe(output);
		const schema = fields?.output as typeof output;
		expect(Object.keys(schema.properties)).toEqual(["foo-bar"]);
		expect(Object.keys(schema.optionalProperties)).toEqual(["cache-key"]);
	});

	test("parses a camelCase memory policy and keeps it on the agent definition", () => {
		const fields = parseAgentFields({
			name: "pr-maintainer",
			description: "desc",
			memory: { autoRetain: false, autoRecall: true },
		});
		expect(fields?.memory).toEqual({ autoRetain: false, autoRecall: true });

		const agent = parseAgent(
			"pr-maintainer.md",
			["---", "name: pr-maintainer", 'description: "desc"', "memory: {autoRetain: false}", "---", "body"].join("\n"),
			"project",
		);
		expect(agent.memory).toEqual({ autoRetain: false });
	});

	test("parses kebab-case memory keys whether normalizing or raw", () => {
		const direct = parseAgentFields({
			name: "pr-maintainer",
			description: "desc",
			memory: { "auto-retain": false, "auto-recall": false },
		});
		expect(direct?.memory).toEqual({ autoRetain: false, autoRecall: false });

		const { frontmatter } = parseFrontmatter(
			[
				"---",
				"name: pr-maintainer",
				'description: "desc"',
				"memory:",
				"  auto-retain: false",
				"  auto-recall: false",
				"---",
				"body",
			].join("\n"),
			{ rawKeys: true },
		);
		expect(frontmatter.memory).toEqual({ "auto-retain": false, "auto-recall": false });
		expect(parseAgentFields(frontmatter)?.memory).toEqual({ autoRetain: false, autoRecall: false });
	});

	test("ignores malformed memory declarations and keeps only valid booleans", () => {
		expect(
			parseAgentFields({ name: "pr-maintainer", description: "desc", memory: "invalid" })?.memory,
		).toBeUndefined();
		expect(parseAgentFields({ name: "pr-maintainer", description: "desc", memory: {} })?.memory).toBeUndefined();
		expect(parseAgentFields({ name: "pr-maintainer", description: "desc", memory: [] })?.memory).toBeUndefined();
		expect(parseAgentFields({ name: "pr-maintainer", description: "desc" })?.memory).toBeUndefined();
		expect(
			parseAgentFields({
				name: "pr-maintainer",
				description: "desc",
				memory: { autoRetain: "sometimes", autoRecall: false },
			})?.memory,
		).toEqual({ autoRecall: false });
	});
	test("narrows the skill catalog from the map form", () => {
		expect(parse({ skills: { eager: ["home"] } })?.skills).toEqual({ eager: ["home"] });
		expect(parse({ skills: { eager: ["home"], discoverable: ["review-*"] } })?.skills).toEqual({
			eager: ["home"],
			discoverable: ["review-*"],
		});
		expect(parse({ skills: { discoverable: [] } })?.skills).toEqual({ eager: [], discoverable: [] });
	});

	test("reads the list form of skills as a catalog allowlist with autoloads kept eager", () => {
		expect(parse({ skills: ["review-*", "lint"] })?.skills).toEqual({ eager: [], discoverable: ["review-*", "lint"] });
		expect(parse({ skills: [], autoloadSkills: ["home"] })?.skills).toEqual({ eager: ["home"], discoverable: [] });
		expect(parse({ skills: null })?.skills).toBeUndefined();
	});

	test("keeps memory false as a boolean and an object as the root Hindsight policy", () => {
		expect(parse({ memory: false })?.memory).toBe(false);
		expect(parse({ memory: { autoRecall: false } })?.memory).toEqual({ autoRecall: false });
	});
});
