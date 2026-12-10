import { describe, expect, it } from "bun:test";
import { Tokenizer } from "@oh-my-pi/pi-agent-core";
import {
	buildContextAssemblyReceipt,
	type ContextAssemblyReceiptInput,
} from "@oh-my-pi/pi-coding-agent/session/context-assembly";

const SECRET_BODY = "SECRET-SKILL-BODY-that-must-never-appear-in-a-receipt";
const SECRET_CONTEXT = "SECRET-CONTEXT-FILE-BODY";

const COUNTER = new Tokenizer({ tokenizer: "cl100k" } as never);

function identity() {
	return {
		sessionId: "session-1",
		sessionFile: "/tmp/session-1.jsonl",
		bootId: "boot-1",
		generation: "generation-1",
		provider: "openai",
		model: "mock",
	};
}

function input(overrides: Partial<ContextAssemblyReceiptInput> = {}): ContextAssemblyReceiptInput {
	return {
		identity: identity(),
		capturedAt: 1_700_000_000_000,
		tokenizer: { counter: COUNTER, family: "cl100k", provider: "openai", model: "mock" },
		base: {
			prompt: ["BASE-BLOCK-0", "BASE-PRELUDE"],
			composition: {
				attribution: "partial",
				sources: [
					{
						id: "skill:alpha",
						kind: "skill",
						mode: "eager",
						scope: "source-text",
						text: SECRET_BODY,
					},
					{
						id: "context:/repo/AGENTS.md",
						kind: "context",
						mode: "eager",
						scope: "source-text",
						text: SECRET_CONTEXT,
					},
					{
						id: "prelude:browser",
						kind: "prelude",
						mode: "eager",
						scope: "emitted-block",
						text: "BASE-PRELUDE",
						blockIndex: 1,
					},
				],
			},
		},
		tools: [
			{
				internalName: "read",
				wireName: "read",
				origin: "built-in",
				presentation: "schema",
				schemaText: '{"type":"object","properties":{"path":{"type":"string"}}}',
				descriptionText: "Read files",
			},
			{
				internalName: "mounted",
				wireName: "mounted",
				origin: "xd",
				presentation: "xd-url",
				schemaText: null,
				descriptionText: "Mounted device",
			},
		],
		...overrides,
	};
}

describe("context assembly receipt", () => {
	it("digests the emitted blocks and sources without retaining their text", () => {
		const receipt = buildContextAssemblyReceipt(input());

		expect(receipt.base.blocks.map(block => block.index)).toEqual([0, 1]);
		expect(receipt.base.blocks[0]?.sha256).toHaveLength(64);
		expect(receipt.base.chars).toBe("BASE-BLOCK-0".length + "BASE-PRELUDE".length);
		expect(receipt.base.sources.map(source => source.id)).toEqual([
			"skill:alpha",
			"context:/repo/AGENTS.md",
			"prelude:browser",
		]);
		const prelude = receipt.base.sources[2];
		expect(prelude?.blockIndex).toBe(1);
		expect(prelude?.revision).toBe(receipt.base.blocks[1]?.sha256 as string);
		expect(JSON.stringify(receipt)).not.toContain(SECRET_BODY);
		expect(JSON.stringify(receipt)).not.toContain(SECRET_CONTEXT);
		expect(JSON.stringify(receipt)).not.toContain("BASE-BLOCK-0");
	});

	it("measures tokens per block, per source and per tool component", () => {
		const receipt = buildContextAssemblyReceipt(input());

		expect(receipt.tokens.method).toBe("local-encoding");
		expect(receipt.tokens.tokenizer).toBe("cl100k");
		expect(receipt.tokens.provider).toBe("openai");
		expect(receipt.tokens.prompt).toBe((receipt.base.blocks[0]?.tokens ?? 0) + (receipt.base.blocks[1]?.tokens ?? 0));
		expect(receipt.base.blocks.every(block => typeof block.tokens === "number")).toBe(true);
		expect(receipt.base.sources.every(source => typeof source.tokens === "number")).toBe(true);
		const read = receipt.tools.accepted.find(tool => tool.internalName === "read");
		expect(typeof read?.schemaTokens).toBe("number");
		expect(typeof read?.descriptionTokens).toBe("number");
		expect(read?.schemaDigest).not.toBe(read?.descriptionDigest);
		expect(receipt.tokens.tools).toBe(
			receipt.tools.accepted.reduce(
				(total, tool) => total + (tool.schemaTokens ?? 0) + (tool.descriptionTokens ?? 0),
				0,
			),
		);
	});

	it("separates provider schemas from prompt text and names tools without a schema", () => {
		const receipt = buildContextAssemblyReceipt(input());

		const read = receipt.tools.accepted.find(tool => tool.internalName === "read");
		const mounted = receipt.tools.accepted.find(tool => tool.internalName === "mounted");
		expect(read?.presentation).toBe("schema");
		expect(read?.schemaDigest).toHaveLength(64);
		expect(mounted?.presentation).toBe("xd-url");
		expect(mounted?.schemaDigest).toBeNull();
		expect(receipt.tools.withoutSchema).toEqual(["mounted"]);
	});

	it("keeps the effective prompt separate from the base it derives from", () => {
		const receipt = buildContextAssemblyReceipt(
			input({
				effective: {
					prompt: ["OVERRIDE"],
					composition: {
						attribution: "complete",
						sources: [
							{
								id: "override:block:0",
								kind: "prompt",
								mode: "explicit",
								scope: "emitted-block",
								text: "OVERRIDE",
								blockIndex: 0,
							},
						],
					},
				},
			}),
		);

		expect(receipt.effective.overridden).toBe(true);
		expect(receipt.base.overridden).toBe(false);
		expect(receipt.effective.digest).not.toBe(receipt.base.digest);
		const expectedBaseDigest = new Bun.CryptoHasher("sha256")
			.update(JSON.stringify(["BASE-BLOCK-0", "BASE-PRELUDE"]))
			.digest("hex");
		expect(receipt.base.digest).toBe(expectedBaseDigest);
		expect(receipt.effective.attribution).toBe("complete");
		expect(receipt.effective.sources[0]?.blockIndex).toBe(0);
	});

	it("keeps provider attribution null for a fallback encoding", () => {
		const receipt = buildContextAssemblyReceipt(
			input({ tokenizer: { counter: COUNTER, family: null, provider: null, model: "mock" } }),
		);

		expect(receipt.tokens.method).toBe("local-fallback");
		expect(receipt.tokens.tokenizer).toBeNull();
		expect(receipt.tokens.provider).toBeNull();
	});

	it("marks attribution unavailable when no composition was supplied", () => {
		const receipt = buildContextAssemblyReceipt(
			input({
				base: { prompt: ["ONLY"], composition: undefined },
			}),
		);

		expect(receipt.base.attribution).toBe("unavailable");
		expect(receipt.base.sources).toEqual([]);
		expect(receipt.base.blocks).toHaveLength(1);
	});

	it("reports unavailable measurement without a local counter", () => {
		const receipt = buildContextAssemblyReceipt(
			input({ tokenizer: { counter: null, family: null, provider: null, model: null } }),
		);

		expect(receipt.tokens.method).toBe("unavailable");
		expect(receipt.tokens.prompt).toBeNull();
		expect(receipt.tokens.tools).toBeNull();
		expect(receipt.tokens.total).toBeNull();
		expect(receipt.base.blocks.every(block => block.tokens === null)).toBe(true);
	});

	it("freezes the receipt and mints one id per accepted assembly", () => {
		const first = buildContextAssemblyReceipt(input());
		const repeat = buildContextAssemblyReceipt(input());

		expect(Object.isFrozen(first)).toBe(true);
		expect(Object.isFrozen(first.base)).toBe(true);
		expect(Object.isFrozen(first.base.blocks)).toBe(true);
		expect(Object.isFrozen(first.base.sources[0])).toBe(true);
		expect(first.assemblyId).toHaveLength(36);
		expect(repeat.assemblyId).not.toBe(first.assemblyId);
		expect(repeat.base.digest).toBe(first.base.digest);
	});

	it("leaves aggregates unknown when a present component cannot be measured", () => {
		const throwing = {
			checkTokenBudget() {
				throw new Error("no native tokenizer");
			},
		};
		const receipt = buildContextAssemblyReceipt(
			input({ tokenizer: { counter: throwing as never, family: "cl100k", provider: "openai", model: "mock" } }),
		);

		expect(receipt.tokens.prompt).toBeNull();
		expect(receipt.tokens.tools).toBeNull();
		expect(receipt.tokens.total).toBeNull();
		expect(receipt.tokens.method).toBe("estimate");
	});
});
