import * as fs from "node:fs/promises";
import * as path from "node:path";
import { type } from "@oh-my-pi/omptype";
import { isEnoent, logger } from "@oh-my-pi/pi-utils";
import type { ContextAssemblyReceipt as RecordedReceipt } from "../modes/rpc/wire/rpc-wire.generated";
import { writeFileAtomically } from "../utils/atomic-file";
import type { ContextAssemblyReceipt } from "./context-assembly";
import { contextAssemblyDefs } from "./context-assembly-schema";
import { readSessionHeaderId } from "./session-loader";
import { artifactsDirectoryFor, type SessionManager } from "./session-manager";

const receiptSchema = type.scope(contextAssemblyDefs).export().ContextAssemblyReceipt;
const filename = "context-assembly.json";

function isReceipt(data: unknown): data is RecordedReceipt {
	return receiptSchema.allows(data);
}

/** Best effort at cooperative release. Never acquire a lease, materialize a journal, or write to a fork's borrowed artifacts. */
export async function retainContextAssembly(manager: SessionManager, receipt: ContextAssemblyReceipt): Promise<void> {
	const file = receipt.sessionFile;
	const ownsTarget = () =>
		manager.hasSessionOwnership() &&
		manager.getSessionId() === receipt.sessionId &&
		manager.getCanonicalSessionFile() === file;
	if (!file || !ownsTarget()) return;
	const dir = artifactsDirectoryFor(file);
	if (!dir) return;
	try {
		await fs.mkdir(dir, { recursive: true, mode: 0o700 });
		if ((await fs.realpath(dir)) !== dir || !ownsTarget()) return;
		await writeFileAtomically(path.join(dir, filename), JSON.stringify(receipt));
	} catch (error) {
		logger.warn("Could not retain context assembly", { error: String(error) });
	}
}

/**
 * Historical evidence for an exact, already-authorized session, never a fleet query. No manager,
 * lease, wake or prompt re-render. A copied artifact cannot describe a different journal or UUID.
 */
export async function readRetainedContextAssembly(target: {
	sessionId: string;
	sessionFile: string;
}): Promise<RecordedReceipt | null> {
	const { sessionId, sessionFile } = target;
	const matches = async () =>
		(await fs.realpath(sessionFile)) === sessionFile && (await readSessionHeaderId(sessionFile)) === sessionId;
	if (!(await matches())) throw new Error("Context journal identity changed");
	const dir = artifactsDirectoryFor(sessionFile);
	if (!dir) return null;
	const file = path.join(dir, filename);
	let data: unknown;
	try {
		if ((await fs.realpath(file)) !== file) throw new Error("Context receipt path changed");
		data = await Bun.file(file).json();
	} catch (error) {
		if (isEnoent(error) || error instanceof SyntaxError) return null;
		throw error;
	}
	if (!(await matches())) throw new Error("Context journal changed during inspection");
	return isReceipt(data) && data.sessionId === sessionId && data.sessionFile === sessionFile ? data : null;
}
