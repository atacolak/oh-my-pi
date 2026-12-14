Managed skill: `SKILL.md` in the agent’s isolated store (workspace for opted-in profiles, user store for global auto-learn); surfaced as a normal skill in future sessions.

Use: repeatable procedures worth codifying — setup sequence, debugging recipe, project-specific workflow.
User-authored skills separate; tool NEVER edits them.

- `action: "create"` — fails if skill exists.
- `action: "update"` — overwrites body; fails if skill absent.
- `action: "read"` — inspect the existing skill before updating it.
- `action: "delete"` — only for the global store.

`name`: kebab-case (lowercase letters, digits, hyphens).
`description`: specific; drives discovery.
No frontmatter in `body`; generated from `name` and `description`.
