import { writeFileAtomicallySync } from "../utils/atomic-file";
import { nativeLifecycleSignalPath } from "./native-lifecycle-subscription";

export { nativeLifecycleSignalPath };

/** Called after SQLite commits. Watching WAL writes alone can wake a reader *before* commit. */
export function nativeLifecycleChanged(dbPath: string): void {
	writeFileAtomicallySync(nativeLifecycleSignalPath(dbPath), "");
}
