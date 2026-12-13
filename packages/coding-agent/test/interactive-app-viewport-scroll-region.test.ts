import { expect, it } from "bun:test";
import { jsx } from "@oh-my-pi/pi-tui";
import { resetSettingsForTest, Settings } from "../src/config/settings";
import { initTheme } from "../src/ui/theme/service";
import { createModeTerminal } from "./helpers/mode-terminal";

it("scrolls todo tasks with the transcript while the draft stays editable", async () => {
	initTheme();
	resetSettingsForTest();
	await Settings.init({ inMemory: true });
	const term = createModeTerminal({ columns: 80, rows: 24 });
	term.frame.screen.set("fullscreen");
	try {
		await term.start();
		term.frame.shell.transcript.append(() => jsx("rows", { lines: Array.from({ length: 60 }, (_, i) => "transcript " + i) }));
		term.frame.hud.todo.phases.set([{ name: "Plan", tasks: [{ content: "todo-marker", status: "in_progress" }] }]);
		term.type("draft");
		await term.waitFor(rows => rows.some(r => r.includes("todo-marker")) && rows.some(r => r.includes("draft")));
		term.press("pageup");
		await term.waitFor(rows => !rows.some(r => r.includes("transcript 59")));
		expect(term.screen().filter(r => r.includes("transcript ")).length).toBeGreaterThanOrEqual(12);
		expect(term.screen().some(r => r.includes("todo-marker"))).toBe(false);
		term.type("more");
		await term.waitFor(rows => rows.some(r => r.includes("draftmore")));
		expect(term.screen().some(r => r.includes("todo-marker"))).toBe(false);
		expect(term.screen().filter(r => r.includes("transcript ")).length).toBeGreaterThanOrEqual(10);
	} finally {
		await term.frame.shell.stop();
		term.dispose();
		resetSettingsForTest();
	}
});
