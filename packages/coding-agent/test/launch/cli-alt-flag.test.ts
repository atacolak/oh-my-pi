import { describe, expect, it } from "bun:test";
import { parseArgs } from "@oh-my-pi/pi-coding-agent/cli/args";
import { VALUELESS_FLAGS } from "@oh-my-pi/pi-coding-agent/cli/flag-tables";
import { launchHelp } from "../../src/commands/launch-help";

describe("parseArgs — --alt flag", () => {
	it("parses --alt as a boolean flag in any position", () => {
		expect(parseArgs(["--alt"]).alt).toBe(true);
		expect(parseArgs(["prompt", "--alt"]).alt).toBe(true);
		expect(parseArgs([]).alt).toBeUndefined();
	});

	it("is valueless, so the next token stays an argument", () => {
		expect(VALUELESS_FLAGS.has("--alt")).toBe(true);
		const result = parseArgs(["--alt", "--model", "opus", "hello"]);
		expect(result.alt).toBe(true);
		expect(result.model).toBe("opus");
		expect(result.messages).toEqual(["hello"]);
	});
});

describe("launch-help — --alt metadata", () => {
	it("documents --alt as the interactive fullscreen viewport opt-in", () => {
		expect(launchHelp.flags.alt.kind).toBe("boolean");
		expect(launchHelp.flags.alt.description).toMatch(/fullscreen/i);
		expect(launchHelp.flags.alt.description).toMatch(/interactive/i);
	});
});
