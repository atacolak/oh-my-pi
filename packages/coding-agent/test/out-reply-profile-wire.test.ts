import { afterEach, expect, it, vi } from "bun:test";
import { getBundledModel } from "@oh-my-pi/pi-catalog/models";
import { captureFetchBodies, LeanSessionKit } from "./helpers/sdk-lean-session";

interface WireRequest {
	messages: { role: string; content: unknown }[];
	tools: { function: { name: string } }[];
}

afterEach(() => vi.restoreAllMocks());

it("advertises the reply URL on the transcript without adding bash or eval to a write-only profile", async () => {
	await using kit = new LeanSessionKit("reply-wire-", { keys: ["venice"] });
	const bodies = captureFetchBodies();
	for (const tuiTranscript of [false, true]) {
		const session = await kit.start({
			model: getBundledModel("venice", "deepseek-v4-1-flash"),
			agentName: "writer",
			toolNames: ["write"],
			restrictToolNames: true,
			tuiTranscript,
		});
		bodies.length = 0;
		await session.sendUserMessage("Check the fixture");
		const wire: WireRequest = JSON.parse(bodies.find(body => body.includes('"messages"'))!);
		const system = JSON.stringify(wire.messages.filter(message => message.role === "system"));
		expect(system.includes("out://:")).toBe(tuiTranscript);
		expect(wire.tools.map(tool => tool.function.name)).toEqual(["write"]);
	}
});
