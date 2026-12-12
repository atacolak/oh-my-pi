import { describe, expect, it } from "bun:test";
import {
	composeRecallQuery,
	formatCurrentTime,
	formatHindsightMemoryRead,
	formatMemories,
	type HindsightMessage,
	hasSubstantiveContent,
	isHindsightMemoryInScope,
	mergeRecallTags,
	prepareEmbeddableRetentionTranscript,
	prepareRetentionTranscript,
	prepareUserRetentionTranscript,
	sliceLastTurnsByUserBoundary,
	stripMemoryTags,
	stripRetentionProtocolMarkers,
	truncateRecallQuery,
} from "@oh-my-pi/pi-coding-agent/hindsight/content";

const turn =
	(role: HindsightMessage["role"]) =>
	(content: string, timestamp?: string): HindsightMessage => ({ role, content, timestamp });
const [user, assistant] = [turn("user"), turn("assistant")];
const TS = "2026-08-17T10:00:00.000Z";
const RECALLED = "<memories>\n- recalled fact about user\n</memories>\nuser-real-question-here";

describe("recall query", () => {
	it("composeRecallQuery prepends tag-stripped prior context only past one turn, without the trailing repeat", () => {
		const tagged = [user("before"), assistant("<memories>secret</memories>visible"), user("Latest")];
		expect(composeRecallQuery("  Latest  ", tagged, 0)).toBe("Latest");
		expect(composeRecallQuery("Latest", tagged, 1)).toBe("Latest");
		expect(composeRecallQuery("Latest", tagged, 5)).toBe(
			"Prior context:\n\nuser: before\nassistant: visible\n\nLatest",
		);
		// Only the trailing copy of a repeated prompt is suppressed.
		const repeated = [user("Run the tests"), assistant("1 failing spec"), user("Run the tests")];
		expect(composeRecallQuery("Run the tests", repeated, 2)).toBe(
			"Prior context:\n\nuser: Run the tests\nassistant: 1 failing spec\n\nRun the tests",
		);
	});

	it("composeRecallQuery drops punctuation-only assistant turns but keeps symbol-only user turns (#1806)", () => {
		const out = composeRecallQuery(
			"What did I approve?",
			[user("Approve deploy?"), assistant("."), user("✅"), assistant("..."), user("What did I approve?")],
			3,
		);
		expect(out).toBe("Prior context:\n\nuser: Approve deploy?\nuser: ✅\n\nWhat did I approve?");
	});

	it("truncateRecallQuery drops oldest whole messages first, falling back to the cut latest query", () => {
		const long = "x".repeat(200);
		expect(truncateRecallQuery(long, long, 50)).toBe(long.slice(0, 50));
		// Multi-line messages are not split on YAML keys or callouts.
		const composed = composeRecallQuery(
			"ZZ",
			[assistant("First line\nNote: check config\nport: 8080\nuser: quoted line"), user("Keep this"), user("ZZ")],
			3,
		);
		const kept = "Prior context:\n\nuser: Keep this\n\nZZ";
		expect(truncateRecallQuery(composed, "ZZ", kept.length + 5)).toBe(kept);
	});

	it("sliceLastTurnsByUserBoundary keeps the last N user-bounded turns, clamped to the available ones", () => {
		const messages = [user("u1"), assistant("a1"), user("u2"), assistant("a2"), user("u3")];
		expect(sliceLastTurnsByUserBoundary(messages, 1)).toEqual(messages.slice(4));
		expect(sliceLastTurnsByUserBoundary(messages, 2)).toEqual(messages.slice(2));
		expect(sliceLastTurnsByUserBoundary(messages, 99)).toEqual(messages);
		expect(sliceLastTurnsByUserBoundary(messages, 0)).toEqual([]);
		expect(sliceLastTurnsByUserBoundary([], 1)).toEqual([]);
	});
});

describe("truncateRecallQuery token cap", () => {
	it("bounds an 800-character CJK prompt to the server's 500-token limit", () => {
		const prompt = "中".repeat(800);
		expect(truncateRecallQuery(prompt, prompt, 800, 500)).toBe("中".repeat(500));
	});

	it("drops the oldest prior-context turn before cutting the latest prompt", () => {
		const latest = "中".repeat(250);
		const query = composeRecallQuery(latest, [user("中".repeat(300)), assistant("好的"), user(latest)], 3);
		expect(truncateRecallQuery(query, latest, 800, 500)).toBe(`Prior context:\n\nassistant: 好的\n\n${latest}`);
	});

	it("keeps a query that is exactly at the server's token limit", () => {
		const prompt = "中".repeat(500);
		expect(truncateRecallQuery(prompt, prompt, 800, 500)).toBe(prompt);
	});
});

describe("retention content", () => {
	it("stripMemoryTags removes <memories>, legacy, and <mental_models> blocks, keeping surrounding text", () => {
		const stripped = stripMemoryTags(
			"hello\n<memories>\n- fact\n</memories>\nmiddle\n<hindsight_memories>old</hindsight_memories>\n" +
				"<relevant_memories>more</relevant_memories>\n<mental_models>\n# User Preferences\n</mental_models>\nend",
		);
		expect(stripped.split(/\s+/).filter(Boolean)).toEqual(["hello", "middle", "end"]);
		expect(stripMemoryTags("<memories>a</memories><memories>b</memories>tail")).toBe("tail");
	});

	it("uses only the last turn by default and every message with retainFullWindow", () => {
		const messages = [user("earlier"), assistant("earlier reply"), user("latest"), assistant("latest reply")];
		expect(prepareRetentionTranscript(messages)).toEqual({
			transcript: "[role: user]\nlatest\n[user:end]\n\n[role: assistant]\nlatest reply\n[assistant:end]",
			messageCount: 2,
		});
		expect(prepareRetentionTranscript(messages, true).messageCount).toBe(4);
		// Nothing left after stripping recalled memories means nothing to retain.
		expect(prepareRetentionTranscript([user("<memories>x</memories>")], true).transcript).toBeNull();
	});

	it("skips punctuation-only assistant turns so retain never stores `.` noise (#1806)", () => {
		const messages = [user("u1"), assistant("."), user("u2"), assistant("..."), user("u3"), assistant("  \n\t")];
		const { transcript, messageCount } = prepareRetentionTranscript([...messages, assistant("done")], true);
		expect(messageCount).toBe(4);
		expect(transcript).not.toMatch(/\[role: assistant\]\n[.\s]*\n\[assistant:end\]/);
		expect(transcript).toContain("done");
	});

	it("formats user-only transcripts for extraction and marker-free ones for embedding and FTS", () => {
		const messages = [user("I prefer tabs"), assistant("parser"), user("<memories>old</memories>\nno semicolons")];
		expect(prepareUserRetentionTranscript(messages)).toEqual({
			transcript: "[role: user]\nI prefer tabs\n[user:end]\n\n[role: user]\nno semicolons\n[user:end]",
			messageCount: 2,
		});
		const embeddable = prepareEmbeddableRetentionTranscript(messages);
		expect(embeddable.messageCount).toBe(3);
		expect(embeddable.transcript).toContain("parser");
		expect(embeddable.transcript).toContain("no semicolons");
		expect(embeddable.transcript).not.toMatch(/\[role:|:end\]|<memories>/);
	});

	it("frames source timestamps only when opted in, still stripping recalled memories", () => {
		const messages = [user(RECALLED, TS), assistant("sunday then", "2026-08-17T10:00:05.000Z")];
		const { transcript } = prepareRetentionTranscript(messages, true, { includeTimestamps: true });
		expect(transcript).toContain(`[role: user]\n[timestamp: ${TS}]\nuser-real-question-here\n[user:end]`);
		expect(transcript).toContain("[role: assistant]\n[timestamp: 2026-08-17T10:00:05.000Z]\nsunday then\n");
		expect(transcript).not.toContain("recalled fact");
		const plain = prepareRetentionTranscript([user("yesterday", TS)], true).transcript;
		expect(plain).toBe("[role: user]\nyesterday\n[user:end]");
		// Stored transcripts lose every protocol marker when recalled.
		const stored = `[role: user]\n[timestamp: ${TS}]\ni stopped doing that\n[user:end]`;
		expect(stripRetentionProtocolMarkers(stored)).toBe("i stopped doing that");
	});

	it("hasSubstantiveContent requires a letter or digit in any script", () => {
		for (const text of ["ok", "4", "こんにちは"]) expect(hasSubstantiveContent(text)).toBe(true);
		for (const text of ["", "...", " \t\n", "— ! ?"]) expect(hasSubstantiveContent(text)).toBe(false);
	});

	it("formatMemories renders optional type and date suffixes; formatCurrentTime emits UTC YYYY-MM-DD HH:MM", () => {
		const out = formatMemories([{ text: "one", type: "world", mentioned_at: "2024-01-01" }, { text: "two" }]);
		expect(out).toContain("- one [world] (2024-01-01)");
		expect(out).toContain("- two");
		expect(formatMemories([])).toBe("");
	});

	it("renders an episode link only when the memory carries a real episode id", () => {
		const out = formatMemories([
			{ text: "fact one", type: "world", metadata: { episode_id: "4a91c3f2-77aa-4d2f-9d6b-1e0f7c9a8b21" } },
			{ text: "fact two", metadata: { session_id: "s-1" } },
			{ text: "fact three" },
		]);
		expect(out).toContain("- fact one [world] [ep:4a91c3f2]");
		// A document or session id is not an episode: no link, no false promise.
		expect(out.match(/\[ep:/g)).toHaveLength(1);
	});

	it("surfaces actor/role provenance as a compact bracketed badge", () => {
		const out = formatMemories([
			{ text: "fact one", type: "world", tags: ["project:omp", "role:builder", "actor:HindsightProvenance"] },
			{ text: "fact two", tags: ["scope:coding"] },
		]);
		expect(out).toContain("- fact one [world] [role:builder actor:HindsightProvenance]");
		expect(out).toContain("- fact two");
		// Scope tags are not provenance; only actor/role earn a badge.
		expect(out).not.toContain("[project:omp]");
		expect(out).not.toContain("[scope:coding]");
	});
});

describe("formatMemories memory ids", () => {
	it("links a recalled memory that carries an id and leaves id-less bullets untouched", () => {
		const out = formatMemories([
			{ id: "m-1", text: "fact one", type: "world" },
			{ text: "fact two", type: "world" },
		]);
		expect(out).toContain("- fact one [memory://m-1] [world]");
		expect(out).toContain("- fact two [world]");
	});

	it("blanks a whitespace-only id instead of linking it", () => {
		expect(formatMemories([{ id: "   ", text: "fact" }])).toBe("- fact");
	});
});

describe("mergeRecallTags", () => {
	it("replaces the default project while preserving the coding boundary and additive provenance filters", () => {
		expect(
			mergeRecallTags(
				["scope:coding", "project:omp"],
				[" project:exocortex ", "project:memory", "role:builder", "actor:helper", "scope:personal"],
			),
		).toEqual(["scope:coding", "project:exocortex", "project:memory", "role:builder", "actor:helper"]);
	});

	it("removes the default project for wildcard lookup without querying a literal wildcard tag", () => {
		expect(mergeRecallTags(["scope:coding", "project:omp"], ["project:*", "area:tools"])).toEqual([
			"scope:coding",
			"area:tools",
		]);
	});

	it("cannot add a different hard scope, including when no scope was granted", () => {
		expect(mergeRecallTags(["scope:personal"], ["scope:coding", "project:omp"])).toEqual([
			"scope:personal",
			"project:omp",
		]);
		expect(mergeRecallTags(undefined, ["scope:personal"])).toBeUndefined();
	});
});

describe("isHindsightMemoryInScope", () => {
	const scope = { scoping: "per-project-tagged", recallTags: ["project:omp", "scope:coding"] };

	it("requires the coding boundary even when the project matches", () => {
		expect(isHindsightMemoryInScope(["project:omp", "scope:coding"], scope)).toBe(true);
		expect(isHindsightMemoryInScope(["project:omp"], scope)).toBe(false);
		expect(isHindsightMemoryInScope([], scope)).toBe(false);
		expect(isHindsightMemoryInScope(["scope:coding", "project:exocortex"], scope)).toBe(true);
		expect(isHindsightMemoryInScope(["scope:coding", "project:exocortex", "scope:personal"], scope)).toBe(false);
	});

	it("accepts one matching tag in any mode", () => {
		expect(
			isHindsightMemoryInScope(["project:omp"], {
				scoping: "per-project-tagged",
				recallTags: ["project:omp", "area:tools"],
				recallTagsMatch: "any",
			}),
		).toBe(true);
		expect(
			isHindsightMemoryInScope(["other"], {
				scoping: "per-project-tagged",
				recallTags: ["project:omp"],
				recallTagsMatch: "any_strict",
			}),
		).toBe(false);
	});

	it("fails closed without scope tags unless the scope is plain per-project", () => {
		expect(isHindsightMemoryInScope(["project:omp"], { scoping: "per-project-tagged" })).toBe(false);
		expect(isHindsightMemoryInScope([], { scoping: "per-project" })).toBe(true);
	});

	it("hides a personal memory from every other scope", () => {
		expect(
			isHindsightMemoryInScope(["scope:personal"], { scoping: "per-project", recallTags: ["project:omp"] }),
		).toBe(false);
		expect(
			isHindsightMemoryInScope(["scope:personal"], { scoping: "per-project", recallTags: ["scope:personal"] }),
		).toBe(true);
	});

	it("trims tags and ignores blanks on both sides", () => {
		expect(
			isHindsightMemoryInScope([" project:omp "], { scoping: "per-project", recallTags: ["", "project:omp "] }),
		).toBe(true);
	});
});

describe("formatHindsightMemoryRead", () => {
	it("renders provenance, sources, and consolidation history", () => {
		const out = formatHindsightMemoryRead(
			{
				id: "mem-1",
				text: "  deploy host is beta-9  ",
				fact_type: "observation",
				date: "2026-01-01",
				tags: ["project:omp"],
				metadata: { episode_id: " episode-1 " },
				source_memories: [{ id: "src-1", text: " raw fact ", type: "world", mentioned_at: "2025-12-01" }],
				history: [{ previous_text: "old fact", changed_at: "2026-01-02" }, { text: "older fact" }],
			},
			"fallback",
		);
		expect(out.split("\n").slice(0, 5)).toEqual([
			"# memory://mem-1",
			"type: observation",
			"mentioned_at: 2026-01-01",
			"tags: project:omp",
			"episode: episode://episode-1",
		]);
		expect(out).toContain("deploy host is beta-9");
		expect(out).toContain("## Source Memories");
		expect(out).toContain("- memory://src-1 [world] (2025-12-01) raw fact");
		expect(out).toContain("## History");
		expect(out).toContain("- (2026-01-02) old fact");
		expect(out).toContain("- older fact");
	});

	it("falls back to the requested id when the unit reports none", () => {
		expect(formatHindsightMemoryRead({ id: "", text: "only text" }, "requested")).toBe(
			"# memory://requested\n\nonly text",
		);
	});
});

describe("formatCurrentTime", () => {
	it("emits a UTC YYYY-MM-DD HH:MM stamp", () => {
		const stamp = formatCurrentTime(new Date(Date.UTC(2024, 5, 7, 9, 5)));
		expect(stamp).toBe("2024-06-07 09:05");
	});
});
