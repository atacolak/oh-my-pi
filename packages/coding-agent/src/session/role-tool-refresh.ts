import type { AgentSource } from "../task/task-details";

/** Startup role snapshot. Operator tool changes belong to the bound conversation. */
export interface RootAgentToolProfile {
	readonly filePath: string;
	readonly source: AgentSource;
	readonly name: string;
	readonly toolNames: readonly string[];
}
