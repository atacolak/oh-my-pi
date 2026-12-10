import process from "node:process";
import { readNativeLifecycle, watchNativeLifecycle } from "@oh-my-pi/pi-coding-agent/session/native-lifecycle-node";

const spec = JSON.parse(process.argv[2]);

function write(value) {
	process.stdout.write(`${JSON.stringify(value)}\n`);
}

function describeError(error) {
	const described = {
		name: error instanceof Error ? error.name : typeof error,
		message: error instanceof Error ? error.message : String(error),
	};
	if (typeof error?.reason === "string") described.reason = error.reason;
	return described;
}

write({ type: "runtime", node: process.versions.node, bun: typeof process.versions.bun === "string" });

if (spec.mode === "read") {
	try {
		write({ ok: true, frame: readNativeLifecycle(spec.source, spec.after, spec.options) });
	} catch (error) {
		write({ ok: false, error: describeError(error) });
		process.exitCode = 1;
	}
} else if (spec.mode === "watch") {
	const controller = new AbortController();
	const frames = [];
	const stopAfter = typeof spec.stopAfterFrames === "number" ? spec.stopAfterFrames : 1;
	const timer = setTimeout(() => controller.abort(), typeof spec.timeoutMs === "number" ? spec.timeoutMs : 20_000);
	write({ type: "ready" });
	try {
		await watchNativeLifecycle({
			historyDbPath: spec.source.historyDbPath,
			sessionsRoot: spec.source.sessionsRoot,
			after: spec.after,
			signal: controller.signal,
			onFrame: (frame, observedAt) => {
				frames.push({ frame, observedAt });
				write({ type: "frame", frame, observedAt });
				if (frames.length >= stopAfter) controller.abort();
			},
		});
		write({ type: "end", frames });
	} catch (error) {
		write({ type: "error", error: describeError(error) });
		process.exitCode = 1;
	} finally {
		clearTimeout(timer);
	}
} else {
	write({ type: "error", error: { name: "FixtureError", message: `Unknown mode ${String(spec.mode)}` } });
	process.exitCode = 1;
}
