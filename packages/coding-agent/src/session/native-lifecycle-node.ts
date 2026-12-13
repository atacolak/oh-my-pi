import * as fs from "node:fs";
import * as path from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
	LIFECYCLE_SELECT,
	NATIVE_LIFECYCLE_EPOCH_KEY,
	type NativeLifecycleCursor,
	type NativeLifecycleFrame,
	type NativeLifecycleReadOptions,
	NativeLifecycleUnavailableError,
	projectNativeLifecycle,
} from "@oh-my-pi/pi-coding-agent/session/native-lifecycle-projection";
import { type NativeLifecycleSubscription, watchNativeLifecycleChanges } from "@oh-my-pi/pi-coding-agent/session/native-lifecycle-subscription";

export { NativeLifecycleUnavailableError } from "@oh-my-pi/pi-coding-agent/session/native-lifecycle-projection";
export type { NativeLifecycleCursor, NativeLifecycleEntry, NativeLifecycleFrame } from "@oh-my-pi/pi-coding-agent/session/native-lifecycle-projection";

/** Host-owned configuration, never browser/RPC arguments. Bind both paths to the same OMP profile. */
export interface NativeLifecycleNodeSource {
	readonly historyDbPath: string;
	readonly sessionsRoot: string;
}

/** An atomic read of already-recorded facts. Does not initialize or repair older or missing stores. */
export function readNativeLifecycle(
	source: NativeLifecycleNodeSource,
	after?: NativeLifecycleCursor,
	options?: NativeLifecycleReadOptions,
): NativeLifecycleFrame {
	const { historyDbPath, sessionsRoot } = source;
	try {
		if (
			!path.isAbsolute(sessionsRoot) ||
			fs.realpathSync(sessionsRoot) !== sessionsRoot ||
			!fs.statSync(sessionsRoot).isDirectory()
		)
			throw new Error();
	} catch {
		throw new NativeLifecycleUnavailableError("invalid-root");
	}
	let file: fs.BigIntStats;
	let db: DatabaseSync;
	try {
		if (!path.isAbsolute(historyDbPath) || fs.realpathSync(historyDbPath) !== historyDbPath)
			throw new Error("Expected canonical database path");
		file = fs.statSync(historyDbPath, { bigint: true });
		if (!file.isFile()) throw new Error("Expected a regular database file");
		db = new DatabaseSync(historyDbPath, { readOnly: true, allowExtension: false });
	} catch {
		throw new NativeLifecycleUnavailableError("db-unavailable");
	}
	try {
		db.exec("PRAGMA trusted_schema=OFF; BEGIN");
		const raw = db
			.prepare("SELECT value FROM session_index_meta WHERE key = ?")
			.get(NATIVE_LIFECYCLE_EPOCH_KEY)?.value;
		const epoch = typeof raw === "string" ? Number(raw) : NaN;
		if (!Number.isSafeInteger(epoch) || epoch <= 0) throw new NativeLifecycleUnavailableError("read-failed");
		const rows = db.prepare(LIFECYCLE_SELECT).all();
		db.exec("COMMIT");
		const current = fs.statSync(historyDbPath, { bigint: true });
		if (current.dev !== file.dev || current.ino !== file.ino || fs.realpathSync(historyDbPath) !== historyDbPath) {
			throw new NativeLifecycleUnavailableError("read-failed");
		}
		return projectNativeLifecycle(epoch, rows, sessionsRoot, after, options);
	} catch {
		throw new NativeLifecycleUnavailableError("read-failed");
	} finally {
		db.close();
	}
}

/** One abortable subscription per trusted host scope. Observed time is not transition time. */
export function watchNativeLifecycle(options: NativeLifecycleNodeSource & NativeLifecycleSubscription): Promise<void> {
	const source: NativeLifecycleNodeSource = {
		historyDbPath: options.historyDbPath,
		sessionsRoot: options.sessionsRoot,
	};
	return watchNativeLifecycleChanges(options, source.historyDbPath, after => readNativeLifecycle(source, after));
}
