/** Profile skill visibility. Omitted discoverable preserves the discovered catalog; [] closes it. */
export interface SkillLoadPolicy {
	eager: string[];
	discoverable?: string[];
}

/**
 * Select by canonical discovered name or `Bun.Glob` pattern. Eager skills remain readable even in a
 * closed catalog, so an injected body's `skill://` references still resolve.
 */
export function selectSkills<T extends { name: string }>(skills: T[], policy?: SkillLoadPolicy): T[] {
	if (policy?.discoverable === undefined) return skills;
	const eager = new Set(policy.eager);
	const patterns = policy.discoverable.map(pattern => new Bun.Glob(pattern));
	const selected = skills.filter(skill => eager.has(skill.name) || patterns.some(p => p.match(skill.name)));
	return selected.length === skills.length ? skills : selected;
}
