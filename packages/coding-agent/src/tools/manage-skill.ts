import * as path from "node:path";
import { type } from "@oh-my-pi/omptype";
import type { AgentTool, AgentToolResult } from "@oh-my-pi/pi-agent-core";
import {
	deleteManagedSkill,
	getManagedSkillsDir,
	listManagedSkills,
	workspaceSkillRoot,
	sanitizeSkillName,
	writeManagedSkill,
} from "../autolearn/managed-skills";
import { isNameClaimedByAuthoredSkill } from "../extensibility/skills";
import { cfgAutolearnEnabled } from "../autolearn/settings";
import manageSkillDescription from "../prompts/tools/manage-skill.md" with { type: "text" };
import type { ToolSession } from ".";

const manageSkillSchema = type({
	action: "'create' | 'update' | 'delete' | 'read'",
	name: type("string").describe("kebab-case skill name"),
	"description?": type("string").describe(
		"one-line description of when to use the skill (required for create/update)",
	),
	"body?": type("string").describe("the SKILL.md body in markdown, no frontmatter (required for create/update)"),
}).narrow(
	(p, ctx) =>
		p.action === "read" || p.action === "delete" ||
		(p.description !== undefined && p.body !== undefined) ||
		// A narrow, not a discriminated union: strict mode and Anthropic tool schemas need a single root object.
		ctx.mustBe('used with both "description" and "body" for "create" and "update"'),
);

export type ManageSkillParams = typeof manageSkillSchema.infer;

/** Manage isolated skills in the session’s selected store. */
export class ManageSkillTool implements AgentTool<typeof manageSkillSchema> {
	readonly name = "manage_skill";
	readonly approval = "write" as const;
	readonly label = "Manage Skill";
	readonly description = manageSkillDescription;
	readonly parameters = manageSkillSchema;
	readonly strict = true;
	readonly loadMode = "essential" as const;
	readonly summary = "Read, create or refine a managed skill";

	constructor(private readonly session: ToolSession) {}

	static createIf(session: ToolSession): ManageSkillTool | null {
		if (!session.workspaceSkillOwner && !cfgAutolearnEnabled.get(session.settings)) return null;
		return new ManageSkillTool(session);
	}

	async execute(_id: string, params: ManageSkillParams): Promise<AgentToolResult> {
		const owner = this.session.workspaceSkillOwner;
		const root = owner ? await workspaceSkillRoot(this.session.cwd, owner) : getManagedSkillsDir();
		if (params.action === "read") {
			const name = sanitizeSkillName(params.name);
			const entry = (await listManagedSkills(root)).find(skill => skill.name === name);
			if (!entry) throw new Error("No matching managed skill in this store.");
			return {content: [{type: "text", text: await Bun.file(entry.path).text()}], details: {action:"read", name}};
		}
		if (params.action === "delete") {
			if (owner) throw new Error("Workspace skills cannot be deleted by the agent.");
			await deleteManagedSkill(params.name);
			await this.session.refreshSkills?.();
			return {
				content: [{ type: "text", text: `Deleted managed skill "${params.name}".` }],
				details: { action: "delete", name: params.name },
			};
		}

		// Unreachable past the schema narrow; proves the strings to `writeManagedSkill`.
		if (!params.description || !params.body) {
			throw new Error(`"${params.action}" requires both "description" and "body".`);
		}
		// A managed skill resolves below an authored one of the same (sanitized) name, so it would never surface.
		if (params.action === "create" && isNameClaimedByAuthoredSkill(sanitizeSkillName(params.name))) {
			return {
				content: [
					{
						type: "text",
						text: `Cannot create managed skill "${params.name}": an authored skill of that name already exists, and managed skills cannot override authored ones. Choose a different name.`,
					},
				],
				isError: true,
				details: { action: "create", name: params.name, shadowed: true },
			};
		}
		const { path: skillPath } = await writeManagedSkill({
			action: params.action,
			name: params.name,
			description: params.description,
			body: params.body,
			origin: { generator: "manage_skill", sessionId: this.session.getSessionId?.(), project: this.session.cwd },
		}, root);
		await this.session.refreshSkills?.();
		const relativePath = path.relative(owner ? this.session.cwd : path.dirname(root), skillPath);
		const verb = params.action === "create" ? "Created" : "Updated";
		return {
			content: [{ type: "text", text: `${verb} managed skill "${params.name}" (${relativePath}).` }],
			details: { action: params.action, name: params.name },
		};
	}
}
