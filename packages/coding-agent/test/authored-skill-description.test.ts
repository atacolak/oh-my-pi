import { expect, it } from "bun:test";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { TempDir } from "@oh-my-pi/pi-utils";

const fixture = path.join(import.meta.dir, "fixtures/authored-skill-description-probe.ts");
const packageRoot = path.join(import.meta.dir, "..");
const LEGACY_HINT_PREFIX = "Compress into one routing hint of at most 12 words";
const inheritedEnvKeys = ["PATH", "TMPDIR", "LANG", "LC_ALL", "LC_CTYPE", "TZ"] as const;

type Mode = "cold" | "warm" | "preloaded" | "hidden-only";
type ProviderMessage = { role?: string; content?: unknown };
type ProviderRequest = { messages?: ProviderMessage[] };
type Probe = {
	requests: ProviderRequest[];
	skillNames: string[];
	expected: Record<
		"multiline" | "escapes" | "eager" | "preloaded" | "emptyName" | "hiddenName" | "hiddenMarker" | "eagerMarker" | "poison",
		string
	>;
};

function systemText(request: ProviderRequest): string {
	return (request.messages ?? [])
		.filter(message => message.role === "system" || message.role === "developer")
		.map(message => (typeof message.content === "string" ? message.content : ""))
		.join("\n\n");
}

function listingEntry(system: string, name: string): string | undefined {
	const block = system.slice(system.indexOf("<skills>"), system.indexOf("</skills>"));
	const start = block.indexOf(`- ${name}: `);
	if (start < 0) return undefined;
	const next = block.indexOf("\n- ", start + 1);
	const end = next < 0 ? block.length : next;
	return block.slice(start, end).replace(/\n$/, "");
}

function payloadContains(request: ProviderRequest, needle: string): boolean {
	return JSON.stringify(request).includes(needle);
}

function inferenceRequests(requests: ProviderRequest[]): number[] {
	return requests.flatMap((request, index) => (payloadContains(request, LEGACY_HINT_PREFIX) ? [index] : []));
}

function childEnv(paths: Record<"home" | "workspace" | "agent" | "tmp" | "config" | "data" | "cache" | "state", string>) {
	const env: Record<string, string> = {};
	for (const key of inheritedEnvKeys) {
		const value = process.env[key];
		if (value !== undefined) env[key] = value;
	}
	Object.assign(env, {
		HOME: paths.home,
		USERPROFILE: paths.home,
		TMPDIR: paths.tmp,
		XDG_CONFIG_HOME: paths.config,
		XDG_DATA_HOME: paths.data,
		XDG_CACHE_HOME: paths.cache,
		XDG_STATE_HOME: paths.state,
	});
	return env;
}

async function probe(mode: Mode): Promise<Probe> {
	const root = TempDir.createSync("@omp-authored-skill-");
	const paths = {
		home: root.join("home"),
		workspace: root.join("workspace"),
		agent: root.join("agent"),
		tmp: root.join("tmp"),
		config: root.join("xdg/config"),
		data: root.join("xdg/data"),
		cache: root.join("xdg/cache"),
		state: root.join("xdg/state"),
	};
	try {
		await Promise.all(Object.values(paths).map(dir => fs.mkdir(dir, { recursive: true })));
		const child = Bun.spawn({
			cmd: [process.execPath, "--no-env-file", fixture, mode, paths.workspace, paths.agent],
			cwd: packageRoot,
			env: childEnv(paths),
			stdout: "pipe",
			stderr: "pipe",
		});
		const [stdout, stderr, exitCode] = await Promise.all([
			new Response(child.stdout).text(),
			new Response(child.stderr).text(),
			child.exited,
		]);
		if (exitCode !== 0) throw new Error(`authored description probe (${mode}) exited ${exitCode}: ${stderr}`);
		return JSON.parse(stdout) as Probe;
	} finally {
		root.removeSync();
	}
}

it("sends authored multiline skill descriptions verbatim to the provider", async () => {
	const { requests, expected } = await probe("cold");
	expect(inferenceRequests(requests)).toEqual([]);
	expect(requests).toHaveLength(2);
	const first = systemText(requests[0]!);
	expect(listingEntry(first, "exact-multiline")).toBe(`- exact-multiline: ${expected.multiline}`);
	expect(listingEntry(first, "exact-escapes")).toBe(`- exact-escapes: ${expected.escapes}`);
	expect(listingEntry(first, "eager-probe")).toBe(`- eager-probe: ${expected.eager}`);
	expect(listingEntry(systemText(requests[1]!), "exact-multiline")).toBe(
		`- exact-multiline: ${expected.multiline}`,
	);
	expect(first.includes(expected.hiddenName)).toBe(false);
	expect(payloadContains(requests[0]!, expected.eagerMarker)).toBe(true);
	expect(payloadContains(requests[1]!, expected.hiddenMarker)).toBe(true);
});

it("ignores a matching legacy compressed row for an authored description", async () => {
	const { requests, expected } = await probe("warm");
	const turn = requests.find(request => systemText(request).length > 0);
	expect(listingEntry(systemText(turn!), "exact-multiline")).toBe(`- exact-multiline: ${expected.multiline}`);
	expect(requests.some(request => payloadContains(request, expected.poison))).toBe(false);
	expect(inferenceRequests(requests)).toEqual([]);
});

it("keeps an empty authored description as an empty listing label", async () => {
	const { requests, expected } = await probe("preloaded");
	const system = systemText(requests[0]!);
	expect(listingEntry(system, expected.emptyName)).toBe(`- ${expected.emptyName}: `);
	expect(listingEntry(system, "preloaded-scalar")).toBe(`- preloaded-scalar: ${expected.preloaded}`);
});

it("omits an all-hidden skill from the listing while keeping the skill loadable", async () => {
	const { requests, expected } = await probe("hidden-only");
	const first = systemText(requests[0]!);
	expect(first.includes("<skills>")).toBe(false);
	expect(first.includes(expected.hiddenName)).toBe(false);
	expect(payloadContains(requests.at(-1)!, expected.hiddenMarker)).toBe(true);
});
