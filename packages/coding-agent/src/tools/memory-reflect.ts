import { type } from "@oh-my-pi/omptype";
import type { AgentTool, AgentToolResult } from "@oh-my-pi/pi-agent-core";
import { prompt, untilAborted } from "@oh-my-pi/pi-utils";
import { ensureBankExists } from "../hindsight/bank";
import { mergeRecallTags } from "../hindsight/content";
import reflectDescription from "../prompts/tools/reflect.md" with { type: "text" };
import type { ToolSession } from ".";
import { cfgMemoryBackend } from "../memory-backend/settings";
import { hasRecallBackend, logFailure, requireHindsight, requireMnemopi } from "./memory-tool-support";

const memoryReflectSchema = type({
	query: type("string").describe("question to answer"),
	"context?": type("string").describe("optional context"),
	"tags?": type("string[]").describe("additional tag filters merged with the session's recall scope"),
});

export type MemoryReflectParams = typeof memoryReflectSchema.infer;

const NOTHING_FOUND = "No relevant information found to reflect on.";

export class MemoryReflectTool implements AgentTool<typeof memoryReflectSchema> {
	readonly name = "reflect";
	readonly approval = "read" as const;
	readonly label = "Reflect";
	get description(): string {
		return prompt.render(reflectDescription);
	}
	readonly parameters = memoryReflectSchema;
	readonly strict = true;
	readonly loadMode = "discoverable";
	readonly summary = "Synthesize an answer from long-term memory";

	constructor(private readonly session: ToolSession) {}

	static createIf(session: ToolSession): MemoryReflectTool | null {
		return hasRecallBackend(session) ? new MemoryReflectTool(session) : null;
	}

	async execute(_id: string, params: MemoryReflectParams, signal?: AbortSignal): Promise<AgentToolResult> {
		return untilAborted(signal, async () => {
			const text = await this.#reflect(params);
			return { content: [{ type: "text", text }], details: {} };
		});
	}

	#reflect({ query, context, tags }: MemoryReflectParams): Promise<string> {
		if (cfgMemoryBackend.get(this.session.settings) === "mnemopi") {
			const state = requireMnemopi(this.session);
			return logFailure("reflect", { backend: "mnemopi", bank: state.config.bank }, async () => {
				const extra = context?.trim();
				const results = await state.recallResultsScoped(
					extra ? `${query.trim()}\n\nAdditional context:\n${extra}` : query,
				);
				if (results.length === 0) return NOTHING_FOUND;
				return `Based on recalled memories:\n\n${await state.formatContextScoped(results)}`;
			});
		}
		const state = requireHindsight(this.session);
		return logFailure("reflect", { bankId: state.bankId }, async () => {
			// Snapshot routing before the first await so a live primary rebuild
			// cannot send this call to a bank that was never ensured.
			const client = state.client;
			const bankId = state.bankId;
			const config = state.config;
			const banksSet = state.banksSet;
			const recallTags = mergeRecallTags(state.recallTags, tags);
			const recallTagsMatch = state.recallTagsMatch;
			await ensureBankExists(client, bankId, config, banksSet);
			const response = await client.reflect(bankId, query, {
				context,
				budget: "high",
				tags: recallTags,
				tagsMatch: recallTagsMatch,
			});
			return response.text?.trim() || NOTHING_FOUND;
		});
	}
}
