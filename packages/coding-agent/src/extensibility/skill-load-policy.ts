/** Profile skill visibility. Omitted discoverable preserves the discovered catalog; [] closes it. */
export interface SkillLoadPolicy {
	eager: string[];
	discoverable?: string[];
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
export function selectSkills<T extends { name: string }>(skills: T[], policy?: SkillLoadPolicy): T[] {
	if (policy?.discoverable === undefined) return skills;
	const eager = new Set(policy.eager);
	const selected = skills.filter(skill => eager.has(skill.name) || matchesDiscoverable(policy, skill.name));
	return selected.length === skills.length ? skills : selected;
}
