import * as fs from "node:fs";
import * as path from "node:path";
import type { NativeLifecycleCursor, NativeLifecycleFrame } from "./native-lifecycle-projection";

/** The marker contains no session data; only committed database rows carry facts. */
export function nativeLifecycleSignalPath(dbPath: string): string {
	return `${dbPath}.lifecycle-changed`;
}

export interface NativeLifecycleSubscription {
	/** Server-configured catalog scope, never selected by an incoming session or browser frame. */
	sessionsRoot: string;
	after?: NativeLifecycleCursor;
	signal: AbortSignal;
	onFrame(frame: NativeLifecycleFrame, observedAt: number): void | Promise<void>;
}

/**
 * Trusted host ingress, not session RPC. SQLite orders facts; filesystem events only wake the
 * reader. Register once per host scope and abort on disposal. A watch failure rejects the promise:
 * re-open with the last *applied* cursor, not a guessed timestamp. Never attaches or wakes owners.
 */
export async function watchNativeLifecycleChanges(
	options: NativeLifecycleSubscription,
	dbPath: string,
	read: (after?: NativeLifecycleCursor) => NativeLifecycleFrame,
): Promise<void> {
	const { signal, onFrame } = options;
	if (signal.aborted) return;
	const marker = path.basename(nativeLifecycleSignalPath(dbPath));
	let cursor = options.after;
	// The first read also opens the canonical index. Re-read after arming the directory watch:
	// a commit between the two reads (including during the initial callback) cannot fall in a gap.
	let frame = read(cursor);
	let dirty = true;
	let wake = Promise.withResolvers<void>();
	const notify = () => {
		dirty = true;
		wake.resolve();
	};
	const watcher = fs.watch(path.dirname(dbPath), (event, filename) => {
		if (!filename || filename === marker || (event === "rename" && filename === path.basename(dbPath))) notify();
	});
	let failure: Error | undefined;
	watcher.on("error", (error: Error) => {
		failure = error;
		notify();
	});
	watcher.on("close", () => {
		failure ??= new Error("Native lifecycle observation closed");
		notify();
	});
	signal.addEventListener("abort", notify, { once: true });
	try {
		while (!signal.aborted) {
			if (failure) throw failure;
			const next = { ...frame.cursor };
			if (frame.kind !== "events" || frame.rows.length > 0) await onFrame(frame, Date.now());
			cursor = next;
			if (signal.aborted) break;
			if (!frame.hasMore && !dirty) await wake.promise;
			if (signal.aborted) break;
			if (failure) throw failure;
			dirty = false;
			wake = Promise.withResolvers<void>();
			frame = read(cursor);
		}
	} finally {
		signal.removeEventListener("abort", notify);
		watcher.close();
	}
}
