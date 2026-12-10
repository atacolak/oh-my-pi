import { getHistoryDbPath } from "@oh-my-pi/pi-utils/dirs";
import { readNativeLifecycle } from "./native-lifecycle-index";
import { type NativeLifecycleSubscription, watchNativeLifecycleChanges } from "./native-lifecycle-subscription";

export type { NativeLifecycleSubscription } from "./native-lifecycle-subscription";

export function watchNativeLifecycle(options: NativeLifecycleSubscription): Promise<void> {
	const dbPath = getHistoryDbPath();
	return watchNativeLifecycleChanges(options, dbPath, after => {
		if (getHistoryDbPath() !== dbPath) throw new Error("Native lifecycle profile changed");
		return readNativeLifecycle(options.sessionsRoot, after);
	});
}
