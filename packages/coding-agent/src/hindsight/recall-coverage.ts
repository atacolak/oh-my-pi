import { createHash } from "node:crypto";
import { countTokens } from "@oh-my-pi/pi-natives";
import { prompt } from "@oh-my-pi/pi-utils";
import coverageHeader from "../prompts/tools/recall-coverage-header.md" with { type: "text" };
import type { RecallResult } from "./client";
import { formatCurrentTime } from "./content";
import type { RecallGear } from "./sweep";

export interface RecallCoverage {
	mode: "swept" | "shortlisted";
	evaluatedCount: number;
	/** Distinct in-scope records; null when overlapping unread collections prevent an exact count. */
	totalAvailable: number | null;
	gear: RecallGear;
	evaluatedAt: string;
	tags: string[];
	scoredCandidates: { id: string | null; text: string; score: number | null; kept: boolean }[];
}

export interface RecallCoverageScope {
	mode: RecallCoverage["mode"];
	totalAvailable: number | null;
	gear: RecallGear;
	tags: string[] | undefined;
}

/** Kept records passed relevance filtering, before token packing or context deduplication. */
export function describeRecallCoverage(
	scope: RecallCoverageScope,
	candidates: readonly RecallResult[],
	scores: readonly (number | null)[] | undefined,
	kept: readonly RecallResult[],
): RecallCoverage {
	const survivors = new Set(kept);
	const scoredCandidates = candidates.map((candidate, index) => {
		const value = scores?.[index];
		const score = typeof value === "number" && Number.isFinite(value) ? value : null;
		return { id: candidate.id ?? null, text: candidate.text, score, kept: survivors.has(candidate) };
	});
	return {
		...scope,
		tags: [...(scope.tags ?? [])],
		evaluatedAt: formatCurrentTime(),
		evaluatedCount: scoredCandidates.filter(candidate => candidate.score !== null).length,
		scoredCandidates,
	};
}

/** A metadata-only snapshot of an evaluated pool. Candidate text stays with its owner. */
export interface RecallDecisionTrace {
	mode: RecallCoverage["mode"];
	gear: RecallGear;
	tags: string[];
	totalAvailable: number | null;
	evaluatedAt: string;
	querySha256: string;
	policy: { threshold: number; floor: number; relativeFloor: number; maxTokens: number };
	fallback: boolean;
	candidates: {
		id: string | null;
		textSha256: string;
		tokens: number;
		score: number | null;
		kept: boolean;
		alreadyRecalled: boolean;
		packed: boolean;
	}[];
}

/** Freeze the same selection facts used by the caller, not a second scoring pass. */
export function freezeRecallDecision(
	coverage: RecallCoverage,
	query: string,
	policy: RecallDecisionTrace["policy"],
	alreadyRecalled: readonly boolean[],
	packed: readonly boolean[],
	fallback = false,
): RecallDecisionTrace {
	if (
		alreadyRecalled.length !== coverage.scoredCandidates.length ||
		packed.length !== coverage.scoredCandidates.length
	) {
		throw new Error("Recall decision trace does not match its candidate pool");
	}
	const hash = (text: string) => createHash("sha256").update(text).digest("hex");
	return {
		mode: coverage.mode,
		gear: coverage.gear,
		tags: [...coverage.tags],
		totalAvailable: coverage.totalAvailable,
		evaluatedAt: coverage.evaluatedAt,
		querySha256: hash(query),
		policy: { ...policy },
		fallback,
		candidates: coverage.scoredCandidates.map((candidate, index) => ({
			id: candidate.id,
			textSha256: hash(candidate.text),
			tokens: countTokens(candidate.text),
			score: candidate.score,
			kept: candidate.kept,
			alreadyRecalled: alreadyRecalled[index]!,
			packed: packed[index]!,
		})),
	};
}

/** Display facts retain the time and scope actually measured, not the next description render time. */
export function recallCoverageView(coverage: RecallCoverage) {
	return {
		...coverage,
		total: coverage.totalAvailable ?? "unknown",
		percentage:
			coverage.totalAvailable !== null && coverage.totalAvailable > 0
				? `${Math.round((100 * coverage.evaluatedCount) / coverage.totalAvailable)}%`
				: coverage.totalAvailable === 0
					? "100%"
					: "unknown",
		scope: coverage.tags.join(", "),
	};
}

export function recallCoverageHeader(count: number, coverage: RecallCoverage): string {
	return prompt
		.render(coverageHeader, {
			count,
			noun: count === 1 ? "memory" : "memories",
			swept: coverage.mode === "swept",
			coverage: recallCoverageView(coverage),
		})
		.trim();
}
