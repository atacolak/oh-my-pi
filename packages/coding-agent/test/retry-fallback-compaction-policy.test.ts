import { describe, expect, it, vi } from "bun:test";
import { createMockModel } from "@oh-my-pi/pi-ai/providers/mock";
import { CompactionCancelledError } from "@oh-my-pi/pi-agent-core/compaction";
import { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import { ExtensionRuntime, loadExtensionFromFactory } from "@oh-my-pi/pi-coding-agent/extensibility/extensions/loader";
import { ExtensionRunner } from "@oh-my-pi/pi-coding-agent/extensibility/extensions/runner";
import { SessionManager } from "@oh-my-pi/pi-coding-agent/session/session-manager";
import { getRetryFallbackRevertPolicy } from "@oh-my-pi/pi-coding-agent/session/retry-fallback-chains";
import { EventBus } from "@oh-my-pi/pi-coding-agent/utils/event-bus";
import { bundled, FLASH, MINI, SONNET, useRetryFallbackHarness } from "./helpers/retry-fallback-harness";

const harness = useRetryFallbackHarness();

const COMPACTION_POLICY = {
	"retry.fallbackRevertPolicy": "compaction",
	"compaction.enabled": true,
	"compaction.autoContinue": false,
	"compaction.keepRecentTokens": 1,
} as const;

/**
 * A `session_before_compact` extension that answers directly, so `session.compact()`
 * commits without a summarizer call; `cancel` answers the same way a cancelled pass does.
 */
async function createCompactionShortCircuitRunner(
	sessionManager: SessionManager,
	outcome: "commit" | "cancel" = "commit",
): Promise<ExtensionRunner> {
	const runtime = new ExtensionRuntime();
	const extension = await loadExtensionFromFactory(
		pi => {
			pi.on("session_before_compact", async event => {
				if (outcome === "cancel") return { cancel: true };
				return {
					compaction: {
						summary: "compacted",
						shortSummary: undefined,
						firstKeptEntryId: event.preparation.firstKeptEntryId,
						tokensBefore: event.preparation.tokensBefore,
						details: {},
					},
				};
			});
		},
		harness.tempDir.path(),
		new EventBus(),
		runtime,
		"compaction-short-circuit",
	);
	return new ExtensionRunner([extension], runtime, harness.tempDir.path(), sessionManager, harness.registry);
}

describe("retry fallback revert policy", () => {
	it("maps retry.fallbackRevertPolicy values, defaulting unset to cooldown-expiry", () => {
		expect(getRetryFallbackRevertPolicy(Settings.isolated({}))).toBe("cooldown-expiry");
		expect(getRetryFallbackRevertPolicy(Settings.isolated({ "retry.fallbackRevertPolicy": "never" }))).toBe("never");
		expect(getRetryFallbackRevertPolicy(Settings.isolated({ "retry.fallbackRevertPolicy": "cooldown-expiry" }))).toBe(
			"cooldown-expiry",
		);
		expect(getRetryFallbackRevertPolicy(Settings.isolated({ "retry.fallbackRevertPolicy": "compaction" }))).toBe(
			"compaction",
		);
		expect(() => Settings.isolated({ "retry.fallbackRevertPolicy": "bogus" })).toThrow(
			/Invalid value for retry\.fallbackRevertPolicy/,
		);
	});

	it("stays on the fallback past cooldown expiry when no compaction happened", async () => {
		const run = harness.fallback({
			model: SONNET,
			chains: [MINI],
			settings: { ...COMPACTION_POLICY, "retry.baseDelayMs": 5 },
			respond: { [SONNET]: [{ throw: "rate limit exceeded retry-after-ms=200" }] },
		});
		let now = Date.now();
		vi.spyOn(Date, "now").mockImplementation(() => now);

		await run.session.prompt("First prompt triggers fallback");
		await run.session.waitForIdle();
		expect(run.session.model?.id).toBe(MINI.split("/")[1]);

		now += 240;
		await run.session.prompt("Cooldown expired but no compaction: stay on fallback");
		await run.session.waitForIdle();
		expect(run.requested).toEqual([SONNET, MINI, MINI]);
		expect(run.session.model?.id).toBe(MINI.split("/")[1]);
	});

	it("committed manual compaction restores the primary at the next prompt", async () => {
		const sessionManager = SessionManager.inMemory();
		const extensionRunner = await createCompactionShortCircuitRunner(sessionManager);
		const run = harness.fallback({
			model: SONNET,
			chains: [MINI],
			settings: { ...COMPACTION_POLICY, "retry.baseDelayMs": 5 },
			respond: { [SONNET]: [{ throw: "rate limit exceeded retry-after-ms=200" }] },
			session: { sessionManager, extensionRunner },
		});
		let now = Date.now();
		vi.spyOn(Date, "now").mockImplementation(() => now);

		await run.session.prompt("First prompt triggers fallback");
		await run.session.waitForIdle();
		expect(run.session.model?.id).toBe(MINI.split("/")[1]);

		await run.session.compact();
		now += 240;
		await run.session.prompt("Post-compaction prompt retries the primary");
		await run.session.waitForIdle();
		expect(run.requested).toEqual([SONNET, MINI, SONNET]);
		expect(run.session.model?.id).toBe(SONNET.split("/")[1]);
		expect(run.session.servingModel).toMatchObject({ selector: SONNET, isFallback: false });
	});

	it("committed auto compaction restores the primary at the next prompt", async () => {
		const sessionManager = SessionManager.inMemory();
		const extensionRunner = await createCompactionShortCircuitRunner(sessionManager);
		const run = harness.fallback({
			model: SONNET,
			chains: [MINI],
			settings: { ...COMPACTION_POLICY, "retry.baseDelayMs": 5 },
			respond: { [SONNET]: [{ throw: "rate limit exceeded retry-after-ms=200" }] },
			session: { sessionManager, extensionRunner },
		});
		let autoCompacted = false;
		run.session.subscribe(event => {
			if (event.type === "auto_compaction_end" && event.result !== undefined && !event.aborted && !event.skipped) {
				autoCompacted = true;
			}
		});
		let now = Date.now();
		vi.spyOn(Date, "now").mockImplementation(() => now);

		await run.session.prompt("First prompt triggers fallback");
		await run.session.waitForIdle();
		expect(run.session.model?.id).toBe(MINI.split("/")[1]);

		await run.session.runIdleCompaction({ methods: ["soft"] });
		expect(autoCompacted).toBe(true);
		now += 240;
		await run.session.prompt("Post-auto-compaction prompt retries the primary");
		await run.session.waitForIdle();

		expect(run.requested).toEqual([SONNET, MINI, SONNET]);
		expect(run.session.model?.id).toBe(SONNET.split("/")[1]);
	});

	it("a still-suppressed primary keeps the fallback until its cooldown expires", async () => {
		const sessionManager = SessionManager.inMemory();
		const extensionRunner = await createCompactionShortCircuitRunner(sessionManager);
		const run = harness.fallback({
			model: SONNET,
			chains: [MINI],
			settings: { ...COMPACTION_POLICY, "retry.baseDelayMs": 5 },
			respond: { [SONNET]: [{ throw: "rate limit exceeded retry-after-ms=200" }] },
			session: { sessionManager, extensionRunner },
		});
		let now = Date.now();
		vi.spyOn(Date, "now").mockImplementation(() => now);

		await run.session.prompt("First prompt triggers fallback");
		await run.session.waitForIdle();
		expect(run.session.model?.id).toBe(MINI.split("/")[1]);

		await run.session.compact();
		await run.session.prompt("The compaction landed but the primary is still cooling down");
		await run.session.waitForIdle();
		expect(run.requested).toEqual([SONNET, MINI, MINI]);
		expect(run.session.model?.id).toBe(MINI.split("/")[1]);

		now += 240;
		await run.session.prompt("The cooldown expired after the compaction: restore the primary");
		await run.session.waitForIdle();
		expect(run.requested).toEqual([SONNET, MINI, MINI, SONNET]);
		expect(run.session.model?.id).toBe(SONNET.split("/")[1]);
	});

	it("an aborted compaction does not release the hold", async () => {
		const sessionManager = SessionManager.inMemory();
		const extensionRunner = await createCompactionShortCircuitRunner(sessionManager, "cancel");
		const run = harness.fallback({
			model: SONNET,
			chains: [MINI],
			settings: { ...COMPACTION_POLICY, "retry.baseDelayMs": 5 },
			respond: { [SONNET]: [{ throw: "rate limit exceeded retry-after-ms=200" }] },
			session: { sessionManager, extensionRunner },
		});
		let now = Date.now();
		vi.spyOn(Date, "now").mockImplementation(() => now);

		await run.session.prompt("Arm the fallback");
		await run.session.waitForIdle();
		expect(run.session.model?.id).toBe(MINI.split("/")[1]);

		await expect(run.session.compact()).rejects.toBeInstanceOf(CompactionCancelledError);

		now += 240;
		await run.session.prompt("An aborted compaction is not a boundary");
		await run.session.waitForIdle();
		expect(run.requested).toEqual([SONNET, MINI, MINI]);
		expect(run.session.model?.id).toBe(MINI.split("/")[1]);
	});

	it("a skipped compaction does not release the hold", async () => {
		const run = harness.fallback({
			model: SONNET,
			chains: [MINI],
			settings: {
				"retry.fallbackRevertPolicy": "compaction",
				"compaction.enabled": true,
				"compaction.autoContinue": false,
				"retry.baseDelayMs": 5,
			},
			respond: { [SONNET]: [{ throw: "rate limit exceeded retry-after-ms=200" }] },
		});
		let now = Date.now();
		vi.spyOn(Date, "now").mockImplementation(() => now);

		await run.session.prompt("Arm the fallback");
		await run.session.waitForIdle();
		expect(run.session.model?.id).toBe(MINI.split("/")[1]);

		// The default `compaction.keepRecentTokens` keeps this short history whole,
		// so the pass ends as a skipped no-op instead of committing.
		await expect(run.session.compact()).rejects.toThrow("Nothing to compact");

		now += 240;
		await run.session.prompt("A skipped compaction is not a boundary");
		await run.session.waitForIdle();
		expect(run.requested).toEqual([SONNET, MINI, MINI]);
		expect(run.session.model?.id).toBe(MINI.split("/")[1]);
	});

	it("an explicit model change discards the arm and its boundary credit", async () => {
		const sessionManager = SessionManager.inMemory();
		const extensionRunner = await createCompactionShortCircuitRunner(sessionManager);
		const run = harness.fallback({
			model: SONNET,
			chains: [MINI],
			settings: { ...COMPACTION_POLICY, "retry.baseDelayMs": 5 },
			respond: { [SONNET]: [{ throw: "rate limit exceeded retry-after-ms=200" }] },
			session: { sessionManager, extensionRunner },
		});

		await run.session.prompt("Arm the fallback");
		await run.session.waitForIdle();
		expect(run.session.model?.id).toBe(MINI.split("/")[1]);

		await run.session.setModelTemporary(bundled(FLASH));
		await run.session.compact();
		await run.session.prompt("Post-compaction prompt stays on the explicit choice");
		await run.session.waitForIdle();

		expect(run.requested).toEqual([SONNET, MINI, FLASH]);
		expect(run.session.model?.id).toBe(FLASH.split("/")[1]);
	});

	it("a pinned arm never restores, even across a compaction", async () => {
		const sessionManager = SessionManager.inMemory();
		const extensionRunner = await createCompactionShortCircuitRunner(sessionManager);
		const run = harness.fallback({
			model: MINI,
			chains: [MINI],
			settings: COMPACTION_POLICY,
			session: {
				sessionManager,
				extensionRunner,
				initialRetryFallback: {
					role: "default",
					originalSelector: SONNET,
					originalThinkingLevel: undefined,
					pinned: true,
				},
			},
		});

		await run.session.prompt("On the pinned fallback");
		await run.session.waitForIdle();
		await run.session.compact();
		await run.session.prompt("Boundary crossed: pinned arm stays");
		await run.session.waitForIdle();

		expect(run.requested).toEqual([MINI, MINI]);
		expect(run.session.model?.id).toBe(MINI.split("/")[1]);
	});

	it("advisors keep cooldown-expiry restore semantics", async () => {
		const advisorPrimarySelector = SONNET;
		const advisorRoleSelector = `${advisorPrimarySelector}:high`;
		const advisorFallbackSelector = FLASH;
		const advisorMock = createMockModel();
		let advisorPrimaryAttempts = 0;
		const requestedAdvisorModels: string[] = [];
		const fallbackSucceeded = Promise.withResolvers<void>();

		vi.spyOn(harness.authStorage.limits, "markReached").mockResolvedValue({ switched: false });

		const run = harness.fallback({
			model: MINI,
			chains: { advisor: [advisorFallbackSelector] },
			settings: {
				"compaction.enabled": false,
				"retry.baseDelayMs": 5,
				"retry.fallbackRevertPolicy": "compaction",
				"advisor.syncBacklog": "1",
			},
			roles: { default: MINI, advisor: advisorRoleSelector },
			session: {
				advisorStreamFn: (model, context, options) => {
					const selector = `${model.provider}/${model.id}`;
					requestedAdvisorModels.push(selector);
					if (selector === advisorPrimarySelector && advisorPrimaryAttempts++ === 0) {
						advisorMock.push({
							throw: "Devin stream error failed_precondition: Your daily usage quota has been exhausted. Your quota will reset after 1s.",
						});
					} else if (selector === advisorPrimarySelector) {
						advisorMock.push({ content: ["Advisor primary restored"] });
					} else if (selector === advisorFallbackSelector) {
						advisorMock.push({ content: ["Advisor recovered"] });
					} else {
						throw new Error(`Unexpected advisor model requested: ${selector}`);
					}
					return advisorMock.stream(model, context, options);
				},
			},
		});
		run.session.subscribe(event => {
			if (event.type === "retry_fallback_succeeded") fallbackSucceeded.resolve();
		});

		run.session.setAdvisorEnabled(true);
		await run.session.prompt("Complete one primary turn");
		await run.session.waitForIdle();
		await fallbackSucceeded.promise;
		expect(requestedAdvisorModels).toEqual([advisorPrimarySelector, advisorFallbackSelector]);

		// The compaction-scoped state machine is main-session-only: an advisor
		// keeps the cooldown clock, so its primary returns with no compaction.
		vi.spyOn(Date, "now").mockReturnValue(Date.now() + 2_000);
		await run.session.prompt("Complete another primary turn after the advisor cooldown");
		await run.session.waitForIdle();
		expect(requestedAdvisorModels).toEqual([advisorPrimarySelector, advisorFallbackSelector, advisorPrimarySelector]);
		expect(run.session.getAdvisorAgent()?.state.model).toMatchObject({
			provider: "anthropic",
			id: "claude-sonnet-4-5",
		});
	});
});
