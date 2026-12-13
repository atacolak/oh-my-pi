import type { ToolApprovalDecision } from "../tools/approval";
import { dispatchToolCommand, resolveMountedToolCommand, toolCommandEntries, toolCommandHelp } from "../tools/tool-commands";
import type { InternalResource, InternalUrl, InternalWriteResult, ProtocolHandler, ResolveContext, SchemeSpec, WriteContext } from "./types";

function argumentsFor(content: string): Record<string, unknown> {
	const args: unknown = JSON.parse(content);
	if (!args || typeof args !== "object" || Array.isArray(args)) throw new Error("Expected a JSON object for xd://");
	return args as Record<string, unknown>;
}

function deviceName(url: InternalUrl): string {
	if (url.search || url.hash || url.username || url.password || url.port || (url.pathname && url.pathname !== "/")) {
		throw new Error("Expected xd:// followed by a mounted tool name");
	}
	return url.hostname;
}

/** Compatibility for profile-authored xd:// links on the native command registry. */
export class XdProtocolHandler implements ProtocolHandler {
	readonly scheme = "xd";
	readonly spec: SchemeSpec = {
		backing: "device",
		selectors: "lines",
		immutable: true,
		write: {
			via: "handler",
			payload: "verbatim",
			scope: "workspace",
			tier(url, content, session): ToolApprovalDecision {
				const state = session?.toolCommands;
				const tool = state && resolveMountedToolCommand(state, deviceName(url));
				if (!tool || !content) return { tier: "exec", policy: "deny", reason: "Unavailable xd:// device or arguments" };
				const approval = tool.approval;
				return (typeof approval === "function" ? approval(argumentsFor(content), undefined, { prompts: true }) : approval) ?? "exec";
			},
		},
	};

	async resolve(url: InternalUrl, context?: ResolveContext): Promise<InternalResource> {
		const state = context?.session?.toolCommands;
		if (!state) throw new Error("No mounted tool registry in this session");
		const name = deviceName(url);
		if (name && !resolveMountedToolCommand(state, name)) throw new Error("Unknown xd:// device");
		const content = name ? toolCommandHelp(state, name) : toolCommandEntries(state).map(t => t.name + " — " + t.summary).join("\n");
		return { url: url.href, content, contentType: "text/plain" };
	}

	async write(url: InternalUrl, content: string, context?: WriteContext): Promise<InternalWriteResult> {
		const state = context?.session?.toolCommands;
		const call = context?.toolCall;
		const name = deviceName(url);
		if (!state || !call || !name || !resolveMountedToolCommand(state, name)) throw new Error("Unavailable xd:// device");
		const { result } = await dispatchToolCommand(state, name, argumentsFor(content), call.id, context.signal, call.onUpdate, call.context);
		return { content: result.content, isError: result.isError };
	}
}
