import { describe, expect, it } from "bun:test";
import { EventController } from "@oh-my-pi/pi-coding-agent/modes/controllers/event-controller";
import { createInteractiveModeContext } from "../../helpers/interactive-mode-context";
import { transcriptText } from "../../helpers/transcript-text";
import { useControllerEnv } from "../../helpers/ucodingagen14";

useControllerEnv();

describe("EventController idle recap presentation", () => {
	it.each([
		["Where\tthings\nstand;  next step", 1],
		["\n \t", 0],
	])("presents %p as %p normalized notice(s)", (recap, count) => {
		const ctx = createInteractiveModeContext();
		const controller = new EventController(ctx);
		controller.presentIdleRecap(recap);
		expect(ctx.shell.transcript.blocks()).toHaveLength(count);
		if (count) {
			const rendered = transcriptText(ctx.shell, 200);
			// The recap keeps its own line structure; only blank edges and control
			// characters are dropped.
			expect(rendered).toContain("Where");
			expect(rendered).toContain("stand;  next step");
			expect(rendered).not.toContain("\x1b");
		}
		controller.dispose();
	});

	it("keeps a long recap intact instead of truncating it", () => {
		// The recap is a retrieval anchor: a cut mid-word loses the path/SHA the
		// reader needs. The recap row wraps to terminal width, so no chop is needed.
		const reply = `${"a word ".repeat(70)}next: ratify chapter-grouped episodes FINAL-ANCHOR`;
		const ctx = createInteractiveModeContext();
		const controller = new EventController(ctx);
		controller.presentIdleRecap(reply);
		const rendered = transcriptText(ctx.shell, 200);
		expect(rendered).toContain("FINAL-ANCHOR");
		expect(rendered).not.toContain("…");
		controller.dispose();
	});
});
