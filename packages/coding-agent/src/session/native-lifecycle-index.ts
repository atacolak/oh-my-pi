import * as path from "node:path";
import * as logger from "@oh-my-pi/pi-utils/logger";
import {
	LIFECYCLE_SELECT,
	type LifecycleRow,
	type NativeLifecycleCursor,
	type NativeLifecycleFrame,
	type NativeLifecycleReadOptions,
	NativeLifecycleUnavailableError,
	projectNativeLifecycle,
} from "./native-lifecycle-projection";
import { ensureNativeLifecycleEpoch, getSessionIndexDatabase } from "./session-index";

export * from "./native-lifecycle-projection";

export function readNativeLifecycle(
	sessionsRoot: string,
	cursor?: NativeLifecycleCursor,
	options: NativeLifecycleReadOptions = {},
): NativeLifecycleFrame {
	if (!path.isAbsolute(sessionsRoot)) throw new NativeLifecycleUnavailableError("invalid-root");
	const db = getSessionIndexDatabase();
	if (!db) throw new NativeLifecycleUnavailableError("db-unavailable");
	try {
		const { epoch, rows } = db.transaction(() => {
			const epoch = ensureNativeLifecycleEpoch(db);
			using statement = db.prepare<LifecycleRow, []>(LIFECYCLE_SELECT);
			return { epoch, rows: statement.all() };
		})();
		return projectNativeLifecycle(epoch, rows, sessionsRoot, cursor, options);
	} catch (error) {
		logger.debug("Native lifecycle index read failed", { root: sessionsRoot, error: String(error) });
		throw new NativeLifecycleUnavailableError("read-failed");
	}
}
