import { describe, expect, it } from "bun:test";
import { BUILTIN_DEFAULTS_PROVIDER_ID, type Rule } from "@oh-my-pi/pi-coding-agent/capability/rule";
import { bucketRules } from "@oh-my-pi/pi-coding-agent/capability/rule-buckets";
import { TtsrManager } from "@oh-my-pi/pi-coding-agent/export/ttsr";

function source(provider: string): Rule["_source"] {
	return { provider, providerName: provider, path: "/tmp/rule.md", level: "user" };
}

function makeRule(partial: Partial<Rule>): Rule {
	return { name: "rule", path: "/tmp/rule.md", content: "body", _source: source("native"), ...partial };
}

describe("bucketRules", () => {
	it("replaces an edited TTSR rule while preserving its injection state", () => {
		const mgr = new TtsrManager({
			enabled: true,
			contextMode: "discard",
			interruptMode: "always",
			repeatMode: "after-gap",
			repeatGap: 0,
		});
		const original = makeRule({ name: "guard", condition: ["OLD"], content: "old content" });
		bucketRules([original], mgr);
		mgr.markInjected([original]);

		const updated = makeRule({ name: "guard", condition: ["NEW"], content: "new content" });
		bucketRules([updated], mgr, { replaceTtsrRules: true });

		expect(mgr.getInjectedRuleNames()).toEqual(["guard"]);
		expect(mgr.getRules()).toEqual([updated]);
		expect(mgr.checkDelta("OLD", { source: "text" })).toEqual([]);
		mgr.resetBuffer();
		expect(mgr.checkDelta("NEW", { source: "text" })).toEqual([updated]);
	});

	it("removes stale TTSR registrations and injection state after rename or deletion", () => {
		const mgr = new TtsrManager();
		const original = makeRule({ name: "old-guard", condition: ["OLD"] });
		bucketRules([original], mgr);
		mgr.markInjected([original]);

		const renamed = makeRule({ name: "new-guard", condition: ["NEW"] });
		bucketRules([renamed], mgr, { replaceTtsrRules: true });

		expect(mgr.getRules()).toEqual([renamed]);
		expect(mgr.getInjectedRuleNames()).toEqual([]);
		expect(mgr.checkDelta("OLD", { source: "text" })).toEqual([]);
		mgr.resetBuffer();
		expect(mgr.checkDelta("NEW", { source: "text" })).toEqual([renamed]);

		mgr.markInjected([renamed]);
		bucketRules([], mgr, { replaceTtsrRules: true });

		expect(mgr.hasRules()).toBe(false);
		expect(mgr.getInjectedRuleNames()).toEqual([]);
		expect(mgr.checkDelta("NEW", { source: "text" })).toEqual([]);
	});

	it("registers an ast-only rule as TTSR and excludes it from rulebook/always buckets", () => {
		const mgr = new TtsrManager();
		const ttsr = makeRule({ name: "no-console", astCondition: ["console.log($A)"], description: "blocks console" });

		const { rulebookRules, alwaysApplyRules } = bucketRules([ttsr], mgr);

		expect(rulebookRules).toHaveLength(0);
		expect(alwaysApplyRules).toHaveLength(0);
		expect(mgr.hasRules()).toBe(true);
		expect(mgr.hasAstRules()).toBe(true);
	});

	it("registers a question-only rule as judged TTSR that never matches the stream", () => {
		const mgr = new TtsrManager();
		const judged = makeRule({
			name: "honest-tests",
			question: "Does the reply claim tests pass?",
			condition: ["tests pass"],
			description: "no unverified claims",
		});

		const { rulebookRules, alwaysApplyRules } = bucketRules([judged], mgr);

		expect(rulebookRules).toHaveLength(0);
		expect(alwaysApplyRules).toHaveLength(0);
		expect(mgr.hasJudgedRules()).toBe(true);
		// Its condition only gates the question; streamed text never interrupts.
		expect(mgr.checkDelta("all tests pass", { source: "text" })).toEqual([]);
	});

	it("splits non-TTSR rules into always-apply and rulebook by metadata", () => {
		const mgr = new TtsrManager();
		const sticky = makeRule({ name: "sticky", alwaysApply: true, description: "sticky desc" });
		const book = makeRule({ name: "book", description: "rulebook desc" });
		const orphan = makeRule({ name: "orphan" });

		const { rulebookRules, alwaysApplyRules } = bucketRules([sticky, book, orphan], mgr);

		expect(alwaysApplyRules.map(r => r.name)).toEqual(["sticky"]);
		expect(rulebookRules.map(r => r.name)).toEqual(["book"]);
		expect(mgr.hasRules()).toBe(false);
	});

	it("trims disabledRules entries and excludes matching rules from all buckets", () => {
		const mgr = new TtsrManager();
		const stream = makeRule({ name: "stream", condition: ["FORBIDDEN"], description: "guard" });
		const book = makeRule({ name: "book", description: "look up" });
		const sticky = makeRule({ name: "sticky", alwaysApply: true });
		const buckets = bucketRules([stream, book, sticky], mgr, { disabledRules: [" book ", "stream", "", "sticky"] });
		expect(buckets.rulebookRules).toEqual([]);
		expect(buckets.alwaysApplyRules).toEqual([]);
		expect(mgr.getRules()).toEqual([]);
	});

	it.each([false, undefined])("filters builtin defaults according to builtinRules=%s", builtinRules => {
		const mgr = new TtsrManager();
		const builtin = makeRule({ name: "builtin", condition: ["A"], _source: source(BUILTIN_DEFAULTS_PROVIDER_ID) });
		const user = makeRule({ name: "user", condition: ["B"] });
		bucketRules([builtin, user], mgr, { builtinRules });
		expect(mgr.checkDelta("A", { source: "text" })).toEqual(builtinRules === false ? [] : [builtin]);
		mgr.resetBuffer();
		expect(mgr.checkDelta("B", { source: "text" })).toEqual([user]);
	});

	it("falls condition rules through to the rulebook when ttsr is disabled on the manager", () => {
		const mgr = new TtsrManager({
			enabled: false,
			contextMode: "discard",
			interruptMode: "always",
			repeatMode: "once",
			repeatGap: 10,
		});
		const ttsr = makeRule({ name: "no-foo", condition: ["FORBIDDEN"], description: "blocks foo" });

		const { rulebookRules, alwaysApplyRules } = bucketRules([ttsr], mgr);

		// Manager refused to register; condition rule degrades to its rulebook shape.
		expect(mgr.hasRules()).toBe(false);
		expect(mgr.checkDelta("contains FORBIDDEN token", { source: "text" })).toEqual([]);
		expect(alwaysApplyRules.map(r => r.name)).toEqual([]);
		expect(rulebookRules.map(r => r.name)).toEqual(["no-foo"]);
	});
});

describe("bucketRules declared rules", () => {
	const rule = (name: string, extra: Partial<Rule> = {}) =>
		makeRule({ name, path: `/tmp/rules/${name}.md`, description: `${name} body`, ...extra });

	it("applies exactly the declared set, in declared order, ignoring agents globs", () => {
		// The profile owns its set: a rule scoped to another agent is still applied when
		// the profile names it, and discovery order does not decide the prompt order.
		const rules = [
			rule("alpha", { agents: ["builder"], alwaysApply: true }),
			rule("beta", { agents: ["scout"] }),
			rule("gamma", { agents: ["builder"] }),
		];
		const { alwaysApplyRules, rulebookRules } = bucketRules(rules, new TtsrManager(), {
			agentName: "lead",
			declaredRules: ["gamma", "alpha"],
		});
		expect(alwaysApplyRules.map(r => r.name)).toEqual(["gamma", "alpha"]);
		// An undeclared rule is not always-applied, but it stays discoverable.
		expect(rulebookRules.map(r => r.name)).toEqual(["beta"]);
	});

	it("matches a declaration by the rule file's stem", () => {
		const rules = [rule("mutation-and-healing", { alwaysApply: false })];
		const { alwaysApplyRules } = bucketRules(rules, new TtsrManager(), {
			declaredRules: ["mutation-and-healing.md"],
		});
		expect(alwaysApplyRules.map(r => r.name)).toEqual(["mutation-and-healing"]);
	});

	it("still honours disabledRules over a declaration", () => {
		const rules = [rule("secret-management"), rule("telegraphic-comms")];
		const { alwaysApplyRules } = bucketRules(rules, new TtsrManager(), {
			declaredRules: ["secret-management", "telegraphic-comms"],
			disabledRules: ["telegraphic-comms"],
		});
		expect(alwaysApplyRules.map(r => r.name)).toEqual(["secret-management"]);
	});

	it("applies nothing when the profile declares an empty list", () => {
		// An empty declaration is a profile that applies none, not one that falls back.
		const rules = [rule("secret-management", { alwaysApply: true })];
		const { alwaysApplyRules } = bucketRules(rules, new TtsrManager(), { declaredRules: [] });
		expect(alwaysApplyRules).toHaveLength(0);
	});

	it("keeps a declared rule with a condition in the interrupt manager", () => {
		const rules = [rule("no-foo", { condition: ["FORBIDDEN"], alwaysApply: false })];
		const mgr = new TtsrManager();
		const { alwaysApplyRules } = bucketRules(rules, mgr, { declaredRules: ["no-foo"] });
		expect(alwaysApplyRules).toHaveLength(0);
		expect(mgr.checkDelta("contains FORBIDDEN token", { source: "text" }).map(r => r.name)).toEqual(["no-foo"]);
	});

	it("keeps the legacy agents-scoped bucket when nothing is declared", () => {
		const rules = [rule("only-always", { alwaysApply: true, agents: ["lead"] }), rule("not-always")];
		const { alwaysApplyRules } = bucketRules(rules, new TtsrManager(), { agentName: "lead" });
		expect(alwaysApplyRules.map(r => r.name)).toEqual(["only-always"]);
	});
});

describe("bucketRules agent scoping", () => {
	it.each([
		[["scout"], "scout", true],
		[["scout"], "main", false],
		[["main"], "main", true],
		[["foreman-*"], "foreman-alpha", true],
		[["foreman-*"], "foreman", false],
		[undefined, "scout", true],
		[["scout"], undefined, true],
		[["scout"], " Scout ", true],
	])("scopes TTSR rules for %j to agent %s: %s", (agents, agentName, registered) => {
		const rule = makeRule({ condition: ["FORBIDDEN"], description: "guard", agents });
		const manager = new TtsrManager();
		const { rulebookRules, alwaysApplyRules } = bucketRules([rule], manager, { agentName });
		expect(manager.checkDelta("FORBIDDEN", { source: "text" })).toEqual(registered ? [rule] : []);
		expect(rulebookRules).toEqual([]);
		expect(alwaysApplyRules).toEqual([]);
	});

	it.each(["scout", "main"])("gates the always-apply bucket for %s", agentName => {
		const rule = makeRule({ alwaysApply: true, agents: ["scout"] });
		const { alwaysApplyRules } = bucketRules([rule], new TtsrManager(), { agentName });
		expect(alwaysApplyRules).toEqual(agentName === "scout" ? [rule] : []);
	});
});
