/**
 * Immutable metadata receipt for the context assembly that actually reached the
 * provider: the effective system prompt, the base it derives from, and the
 * tools accepted alongside them.
 *
 * The receipt records identities, revisions and sizes only. Component bodies
 * never survive into it: every source, block and tool is reduced to a content
 * digest and a measurement before the receipt is frozen.
 */

import type { Tokenizer } from "@oh-my-pi/pi-agent-core";
import type { ModelTokenizer } from "@oh-my-pi/pi-catalog/types";

/** Wire/at-rest revision of the receipt shape. */
export const CONTEXT_ASSEMBLY_RECEIPT_VERSION = 1 as const;

/** Largest component text measured per source; larger bodies keep a digest and no count. */
const MAX_SOURCE_MEASUREMENT_CHARS = 262_144;

/** What a source object is in the assembly. */
export type ContextAssemblySourceKind =
	| "prompt"
	| "context"
	| "rule"
	| "skill"
	| "tool"
	| "memory"
	| "append"
	| "prelude"
	| "workspace"
	| "repo";

/**
 * How the source was selected for this assembly. `eager` sources are emitted in
 * the prompt, `discoverable` ones are catalogued but their body stays on demand,
 * `discovered` was found without being emitted, `explicit` came from a caller
 * override, and `generated` was produced by the runtime rather than a file.
 */
export type ContextAssemblySourceMode = "eager" | "discoverable" | "discovered" | "explicit" | "generated" | "unknown";

/** What a source `revision` digest covers. */
export type ContextAssemblyScope = "emitted-block" | "source-text" | "source-schema" | "source-catalog";

/** How completely the emitted bytes are attributable to listed sources. */
export type ContextAssemblyAttribution = "complete" | "partial" | "unavailable";

/**
 * How the token counts were produced: the model's catalog tokenizer family, the
 * o200k fallback for models that declare none, a byte estimate when the native
 * counter failed, or `provider-billed` for host-captured usage. This local
 * builder never produces `provider-billed`; only a host measuring a request can.
 */
export type ContextAssemblyTokenMethod =
	| "local-encoding"
	| "local-fallback"
	| "estimate"
	| "provider-billed"
	| "unavailable";

/** Where an accepted tool came from, when the session can prove it. */
export type ContextAssemblyToolOrigin = "built-in" | "extension" | "mcp" | "xd" | "actor" | "unknown";

/** How the prompt presents an accepted tool. */
export type ContextAssemblyToolPresentation = "schema" | "xd-url";

/** Session identity the assembly belongs to; supplied by the owning host. */
export interface ContextAssemblyIdentity {
	readonly sessionId: string;
	/** Canonical absolute journal path, or null while the session has none. */
	readonly sessionFile: string | null;
	/** Runtime boot the assembly belongs to, null when the host does not track one. */
	readonly bootId: string | null;
	/** Imported runtime generation (`readRuntimeBootIdentity().importedGeneration`), null when unknown. */
	readonly generation: string | null;
	readonly provider: string | null;
	readonly model: string | null;
}

/** One component text a source emitted; never retained by the receipt. */
export interface ContextAssemblySourceInput {
	readonly id: string;
	readonly kind: ContextAssemblySourceKind;
	readonly mode: ContextAssemblySourceMode;
	readonly scope: ContextAssemblyScope;
	/** The component's own text, digested and measured then dropped. */
	readonly text: string;
	/** Exact emitted block index when this source *is* that block. */
	readonly blockIndex?: number | null;
}

/** Composition provenance a prompt builder can prove about its own output. */
export interface ContextAssemblyPromptComposition {
	readonly sources: readonly ContextAssemblySourceInput[];
	readonly attribution: ContextAssemblyAttribution;
}

/** One component of the accepted tool surface, before digestion. */
export interface ContextAssemblyToolInput {
	readonly internalName: string;
	readonly wireName: string;
	readonly origin: ContextAssemblyToolOrigin;
	readonly presentation: ContextAssemblyToolPresentation;
	/** Provider-facing parameter schema text; null when the tool has no provider schema. */
	readonly schemaText: string | null;
	/** The tool's prompt-facing description text; null when it has none. */
	readonly descriptionText: string | null;
}

/** Local counter plus the identity of what it measures against. */
export interface ContextAssemblyTokenSource {
	/** Local tokenizer, null when no encoding is available for the active model. */
	readonly counter: Tokenizer | null;
	/** Catalog tokenizer family the counter uses, null for the model-less fallback. */
	readonly family: ModelTokenizer | null;
	/** Provider whose tokenizer the family belongs to, null when attribution is unsupported. */
	readonly provider: string | null;
	readonly model: string | null;
}

/** Input prompt of one assembly: the emitted blocks plus their provenance. */
export interface ContextAssemblyPromptInput {
	readonly prompt: readonly string[];
	readonly composition: ContextAssemblyPromptComposition | undefined;
}

/** Builder input for one accepted assembly. */
export interface ContextAssemblyReceiptInput {
	readonly identity: ContextAssemblyIdentity;
	readonly capturedAt: number;
	readonly tokenizer: ContextAssemblyTokenSource;
	readonly base: ContextAssemblyPromptInput;
	/** Effective prompt when a per-turn override replaced the base; defaults to the base. */
	readonly effective?: ContextAssemblyPromptInput;
	readonly tools: readonly ContextAssemblyToolInput[];
}

export interface ContextAssemblyBlock {
	readonly index: number;
	/** Unicode code points of the emitted block. */
	readonly chars: number;
	readonly sha256: string;
	readonly tokens: number | null;
}

export interface ContextAssemblySource {
	readonly id: string;
	readonly kind: ContextAssemblySourceKind;
	readonly mode: ContextAssemblySourceMode;
	readonly scope: ContextAssemblyScope;
	/** Content digest of what {@link scope} declares; never a git revision. */
	readonly revision: string;
	readonly chars: number;
	/** Tokens in the source's own text; null when unmeasured. */
	readonly tokens: number | null;
	readonly blockIndex: number | null;
}

export interface ContextAssemblyTool {
	readonly internalName: string;
	readonly wireName: string;
	readonly origin: ContextAssemblyToolOrigin;
	readonly presentation: ContextAssemblyToolPresentation;
	readonly schemaDigest: string | null;
	readonly schemaTokens: number | null;
	readonly descriptionDigest: string | null;
	readonly descriptionTokens: number | null;
}

export interface ContextAssemblyTools {
	/** Digest over the accepted tool identities and their schema revisions. */
	readonly digest: string;
	readonly accepted: readonly ContextAssemblyTool[];
	/** Accepted tools the prompt reaches without a provider schema (`xd://` devices). */
	readonly withoutSchema: readonly string[];
}

export interface ContextAssemblyTokens {
	readonly method: ContextAssemblyTokenMethod;
	readonly tokenizer: ModelTokenizer | null;
	readonly provider: string | null;
	readonly model: string | null;
	/** Local count of the effective system-prompt blocks; null when unknown. Not provider-billed. */
	readonly prompt: number | null;
	/** Local count of accepted tool schema and description text; null when unknown. Not provider-billed. */
	readonly tools: number | null;
	/** Sum of locally measured components; null when any measured component is unknown. */
	readonly total: number | null;
}

export interface ContextAssemblyPrompt {
	readonly digest: string;
	/** Unicode code points of every emitted block. */
	readonly chars: number;
	readonly overridden: boolean;
	readonly attribution: ContextAssemblyAttribution;
	readonly blocks: readonly ContextAssemblyBlock[];
	readonly sources: readonly ContextAssemblySource[];
}

export interface ContextAssemblyReceipt {
	readonly version: typeof CONTEXT_ASSEMBLY_RECEIPT_VERSION;
	/** Unique id of this accepted assembly; a later identical rebuild gets a new one. */
	readonly assemblyId: string;
	readonly sessionId: string;
	readonly sessionFile: string | null;
	readonly bootId: string | null;
	readonly generation: string | null;
	readonly provider: string | null;
	readonly model: string | null;
	readonly capturedAt: number;
	readonly base: ContextAssemblyPrompt;
	readonly effective: ContextAssemblyPrompt;
	readonly tools: ContextAssemblyTools;
	readonly tokens: ContextAssemblyTokens;
}

export function contextAssemblyDigest(text: string): string {
	return new Bun.CryptoHasher("sha256").update(text).digest("hex");
}

/** Digest that preserves block boundaries, including embedded NUL characters. */
export function contextAssemblyPromptDigest(blocks: readonly string[]): string {
	return contextAssemblyDigest(JSON.stringify(blocks));
}

function codePointCount(text: string): number {
	return [...text].length;
}

interface Measurement {
	readonly tokens: number | null;
	readonly exact: boolean;
}

function measure(counter: Tokenizer | null, text: string, maxChars = Number.POSITIVE_INFINITY): Measurement {
	if (!counter || text.length > maxChars) return { tokens: null, exact: false };
	try {
		const verdict = counter.checkTokenBudget(text, -1);
		return verdict.exact ? { tokens: verdict.tokens, exact: true } : { tokens: null, exact: false };
	} catch {
		return { tokens: null, exact: false };
	}
}

function measureSources(
	counter: Tokenizer | null,
	sources: readonly ContextAssemblySourceInput[],
): ContextAssemblySource[] {
	return sources.map(source => {
		const measured = measure(counter, source.text, MAX_SOURCE_MEASUREMENT_CHARS);
		return Object.freeze({
			id: source.id,
			kind: source.kind,
			mode: source.mode,
			scope: source.scope,
			revision: contextAssemblyDigest(source.text),
			chars: codePointCount(source.text),
			tokens: measured.tokens,
			blockIndex: source.blockIndex ?? null,
		});
	});
}

function measureBlocks(counter: Tokenizer | null, blocks: readonly string[]): ContextAssemblyBlock[] {
	return blocks.map((block, index) =>
		Object.freeze({
			index,
			chars: codePointCount(block),
			sha256: contextAssemblyDigest(block),
			tokens: measure(counter, block).tokens,
		}),
	);
}

function buildPrompt(
	input: ContextAssemblyPromptInput,
	counter: Tokenizer | null,
	overridden: boolean,
): ContextAssemblyPrompt {
	const blocks = measureBlocks(counter, input.prompt);
	const sources = input.composition ? measureSources(counter, input.composition.sources) : [];
	return Object.freeze({
		digest: contextAssemblyPromptDigest(input.prompt),
		chars: input.prompt.reduce((total, block) => total + codePointCount(block), 0),
		overridden,
		attribution: input.composition?.attribution ?? "unavailable",
		blocks: Object.freeze(blocks),
		sources: Object.freeze(sources),
	});
}

function buildTools(counter: Tokenizer | null, tools: readonly ContextAssemblyToolInput[]): ContextAssemblyTools {
	const accepted = tools.map(tool => {
		const schemaTokens = tool.schemaText === null ? null : measure(counter, tool.schemaText).tokens;
		const descriptionTokens = tool.descriptionText === null ? null : measure(counter, tool.descriptionText).tokens;
		return Object.freeze({
			internalName: tool.internalName,
			wireName: tool.wireName,
			origin: tool.origin,
			presentation: tool.presentation,
			schemaDigest: tool.schemaText === null ? null : contextAssemblyDigest(tool.schemaText),
			schemaTokens,
			descriptionDigest: tool.descriptionText === null ? null : contextAssemblyDigest(tool.descriptionText),
			descriptionTokens,
		});
	});
	const digest = contextAssemblyDigest(
		JSON.stringify(
			accepted.map(tool => [
				tool.internalName,
				tool.wireName,
				tool.origin,
				tool.presentation,
				tool.schemaDigest,
				tool.descriptionDigest,
			]),
		),
	);
	const withoutSchema = accepted
		.filter(tool => tool.presentation === "xd-url" || tool.schemaDigest === null)
		.map(tool => tool.internalName);
	return Object.freeze({ digest, accepted: Object.freeze(accepted), withoutSchema: Object.freeze(withoutSchema) });
}

function sumMeasured(
	components: readonly { readonly present: boolean; readonly tokens: number | null }[],
): number | null {
	let total = 0;
	for (const component of components) {
		if (!component.present) continue;
		if (component.tokens === null) return null;
		total += component.tokens;
	}
	return total;
}

function buildTokens(
	source: ContextAssemblyTokenSource,
	effective: ContextAssemblyPrompt,
	tools: ContextAssemblyTools,
): ContextAssemblyTokens {
	const method = ((): ContextAssemblyTokenMethod => {
		if (!source.counter) return "unavailable";
		const measured = [
			...effective.blocks.map(block => block.tokens),
			...effective.sources.map(entry => entry.tokens),
			...tools.accepted.flatMap(tool => [tool.schemaTokens, tool.descriptionTokens]),
		].filter(value => value !== null);
		if (measured.length === 0) return "estimate";
		return source.family ? "local-encoding" : "local-fallback";
	})();
	const prompt =
		source.counter === null
			? null
			: sumMeasured(effective.blocks.map(block => ({ present: true, tokens: block.tokens })));
	const toolTokens =
		source.counter === null
			? null
			: sumMeasured(
					tools.accepted.flatMap(tool => [
						{ present: tool.schemaDigest !== null, tokens: tool.schemaTokens },
						{ present: tool.descriptionDigest !== null, tokens: tool.descriptionTokens },
					]),
				);
	const total = prompt === null || toolTokens === null ? null : prompt + toolTokens;
	return Object.freeze({
		method,
		tokenizer: source.family,
		provider: source.provider,
		model: source.model,
		prompt,
		tools: toolTokens,
		total,
	});
}

function freezeReceipt(receipt: ContextAssemblyReceipt): ContextAssemblyReceipt {
	return Object.freeze(receipt);
}

/** Assemble the immutable receipt for one accepted effective assembly. */
export function buildContextAssemblyReceipt(input: ContextAssemblyReceiptInput): ContextAssemblyReceipt {
	const counter = input.tokenizer.counter;
	const base = buildPrompt(input.base, counter, false);
	const effective = input.effective ? buildPrompt(input.effective, counter, true) : base;
	const tools = buildTools(counter, input.tools);
	const tokens = buildTokens(input.tokenizer, effective, tools);
	const { identity } = input;
	const assemblyId = crypto.randomUUID();
	return freezeReceipt({
		version: CONTEXT_ASSEMBLY_RECEIPT_VERSION,
		assemblyId,
		sessionId: identity.sessionId,
		sessionFile: identity.sessionFile,
		bootId: identity.bootId,
		generation: identity.generation,
		provider: identity.provider,
		model: identity.model,
		capturedAt: input.capturedAt,
		base,
		effective,
		tools,
		tokens,
	});
}

/** Composition of a prompt the caller supplied verbatim: every block is its own exact source. */
export function explicitPromptComposition(blocks: readonly string[]): ContextAssemblyPromptComposition {
	return {
		attribution: "complete",
		sources: blocks.map((block, index) => ({
			id: `prompt:explicit:${index}`,
			kind: "prompt" as const,
			mode: "explicit" as const,
			scope: "emitted-block" as const,
			text: block,
			blockIndex: index,
		})),
	};
}
