/** Profile skill visibility. Omitted discoverable preserves the discovered catalog; [] closes it. */
export interface SkillLoadPolicy {
	eager: string[];
	discoverable?: string[];
	/** Opt into a bounded post-episode review when manage_skill is also granted. */
	review?: boolean;
	/** Set at session construction only. Never read from profile frontmatter. */
	workspaceOwner?: string;
}

/** Whether `name` is in the policy's discoverable catalog (every name when it declares none). */
export function matchesDiscoverable(policy: SkillLoadPolicy | undefined, name: string): boolean {
	if (policy?.discoverable === undefined) return true;
	return policy.discoverable.some(pattern => new Bun.Glob(pattern).match(name));
}

/**
 * Select by canonical discovered name or `Bun.Glob` pattern. Eager skills remain readable even in a
 * closed catalog, so an injected body's `skill://` references still resolve.
 */
export function selectSkills<T extends { name: string; source?: string }>(skills: T[], policy?: SkillLoadPolicy): T[] {
	if (policy?.discoverable === undefined) return skills;
	const eager = new Set(policy.eager);
	// @workspace opts the actor’s managed store into an otherwise closed list.
	const own = policy.workspaceOwner && policy.discoverable.includes("@workspace");
	const selected = skills.filter(skill => eager.has(skill.name) || matchesDiscoverable(policy, skill.name)
		|| (own && skill.source === "omp-managed:project"));
	return selected.length === skills.length ? skills : selected;
}
