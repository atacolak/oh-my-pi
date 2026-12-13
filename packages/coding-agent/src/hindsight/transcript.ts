/**
 * Pull plain-text user/assistant messages out of a session manager.
 *
 * These `{role, content, timestamp}` records are our internal conversation
 * shape. The Hindsight retain API ultimately receives a serialized transcript
 * string, so we drop tool calls, tool results, bash execution wrappers, custom
 * messages, and anything else that isn't a primary conversation turn. Each
 * surviving message's `TextContent` parts are joined with newlines. The
 * SessionEntry timestamp is preserved on the internal record as the source
 * event time.
 */

import type { AssistantMessage } from "@oh-my-pi/pi-ai";
import { type SessionEntry, type SessionHeader, TAN_FORK_BOUNDARY_CUSTOM_TYPE } from "../session/session-entries";
import { type HindsightMessage, hasSubstantiveContent } from "./content";

export interface ReadonlySessionManagerLike {
	getEntries(): SessionEntry[];
	/** Active root→leaf path. Prefer this over getEntries(), which includes abandoned branches. */
	getBranch?: (fromId?: string) => SessionEntry[];
	getHeader?: () => SessionHeader | null;
}

/** Latest `/clear` marker on the active branch, if any. */
export function latestResetBoundaryId(sessionManager: ReadonlySessionManagerLike): string | undefined {
	const branch = sessionManager.getBranch?.() ?? sessionManager.getEntries();
	let id: string | undefined;
	for (const entry of branch) {
		if (entry?.type === "reset_boundary") id = entry.id;
	}
	return id;
}

/** Finds the first retainable entry, skipping the transcript copied into this `/tan` fork. */
export function retentionStart(entries: readonly SessionEntry[], header?: SessionHeader | null): number {
	if (!header?.parentSession) return 0;
	return (
		entries.findLastIndex(
			entry =>
				entry.type === "custom" && entry.customType === TAN_FORK_BOUNDARY_CUSTOM_TYPE && entry.data === header.id,
		) + 1
	);
}

/**
 * Retention document overlay for a live conversation. `/clear` keeps the
 * persisted session id, so post-reset retains use `sessionId:resetId` until
 * a later identity change. Resume reconstructs the same overlay from the
 * persisted reset boundary.
 */
export function hindsightDocumentIdForSession(
	persistedSessionId: string | undefined,
	sessionManager: ReadonlySessionManagerLike,
): string | undefined {
	if (!persistedSessionId) return undefined;
	const resetId = latestResetBoundaryId(sessionManager);
	return resetId ? `${persistedSessionId}:${resetId}` : undefined;
}

function isEntryArray(source: ReadonlySessionManagerLike | readonly SessionEntry[]): source is readonly SessionEntry[] {
	return Array.isArray(source);
}

/**
 * First entry of the live conversation. `/clear` keeps pre-clear history on
 * disk but out of the transcript Hindsight retains; a `/tan` fork skips the
 * transcript it copied from its parent. The later boundary wins.
 */
function liveStart(source: ReadonlySessionManagerLike | readonly SessionEntry[]): number {
	if (isEntryArray(source)) return 0;
	const branch = source.getBranch?.() ?? source.getEntries();
	// The header is only read for a `/tan` fork boundary; ordinary sessions never
	// need it, and a fixture may close over state that does not exist yet.
	const forked = branch.some(entry => entry?.type === "custom" && entry.customType === TAN_FORK_BOUNDARY_CUSTOM_TYPE);
	let start = forked ? retentionStart(branch, source.getHeader?.()) : 0;
	for (let i = 0; i < branch.length; i++) {
		if (branch[i]?.type === "reset_boundary") start = Math.max(start, i + 1);
	}
	return start;
}

/**
 * Walk the active branch (root→leaf) top-to-bottom. `getEntries()` includes
 * abandoned `/tree` suffixes; using `getBranch()` keeps retain transcripts and
 * prefix-cache keys aligned with the conversation the user is actually in.
 *
 * Implementation choices:
 * - Start after the latest `reset_boundary` (`/clear`). Pre-clear history stays
 *   on disk but is not part of the live conversation Hindsight should retain.
 * - Skip entries whose type isn't `"message"` (compaction, branch_summary,
 *   custom_message, tool exec records, ...). Those don't represent a
 *   conversational turn, only the LLM's plain-text utterances do.
 * - Skip messages whose role isn't `"user"` or `"assistant"`. We deliberately
 *   ignore `toolResult`, `bashExecution`, `hookMessage`, etc. — they're noise
 *   for memory purposes.
 * - For assistant messages, only `text` blocks contribute. Thinking and
 *   toolCall blocks are intentionally dropped: the user never saw them, so
 *   retaining them would prime recall on internal monologue.
 */
export function extractMessages(
	source: ReadonlySessionManagerLike | readonly SessionEntry[],
	from = 0,
): HindsightMessage[] {
	const entries = isEntryArray(source) ? source : (source.getBranch?.() ?? source.getEntries());
	const start = isEntryArray(source) ? from : Math.max(from, liveStart(source));
	const messages: HindsightMessage[] = [];

	for (let i = start; i < entries.length; i++) {
		const entry = entries[i];
		if (entry === undefined || entry.type !== "message") continue;
		const msg = entry.message;
		const role = msg.role;
		if (role !== "user" && role !== "assistant") continue;

		const text = role === "user" ? extractUserText(msg) : extractAssistantText(msg as AssistantMessage);
		if (!hasSubstantiveContent(text)) continue;
		messages.push({ role, content: text, timestamp: entry.timestamp });
	}

	return messages;
}

/**
 * Count user turns exactly as `extractMessages(source).filter(m => m.role === "user").length`,
 * without extracting assistant text or allocating the message list. Not memoized: messages may be
 * rewritten in place (e.g. image stripping), so each call re-inspects current content.
 */
export function countUserTurns(source: ReadonlySessionManagerLike | readonly SessionEntry[], from = 0): number {
	const entries = isEntryArray(source) ? source : (source.getBranch?.() ?? source.getEntries());
	const start = isEntryArray(source) ? from : Math.max(from, liveStart(source));
	let count = 0;
	for (let i = start; i < entries.length; i++) {
		const entry = entries[i];
		if (entry === undefined || entry.type !== "message" || entry.message.role !== "user") continue;
		if (hasSubstantiveContent(extractUserText(entry.message))) count++;
	}
	return count;
}

export function countRetainableUserTurns(sessionManager: ReadonlySessionManagerLike): number {
	return extractMessages(sessionManager).filter(message => message.role === "user").length;
}

function extractUserText(msg: { content: unknown }): string {
	const content = msg.content;
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";

	const parts: string[] = [];
	for (const block of content) {
		if (!block || typeof block !== "object") continue;
		const maybeText = block as { type?: unknown; text?: unknown };
		if (maybeText.type === "text" && typeof maybeText.text === "string") {
			parts.push(maybeText.text);
		}
	}
	return parts.join("\n");
}

function extractAssistantText(msg: AssistantMessage): string {
	const parts: string[] = [];
	for (const block of msg.content) {
		if (block.type === "text" && block.text) parts.push(block.text);
	}
	return parts.join("\n");
}
