# Changelog

## [Unreleased]

### Fixed

- Composer predictions now wait behind drafts and reappear when the editor is cleared, including after resume. The default predicts one follow-up in your own style or abstains.
- Clearing a project model preset now notifies running sessions when their model roles or thinking level fall back to inherited settings.
- Interactive sessions keep mid-turn `out://` replies through write, bash redirects and eval on the 19.6.1 fork. Headless sessions still require explicit opt-in.
- Interactive RPC owners can name sessions again. The episode that requested a generated title receives it even when the response arrives after the turn ends.

### Added

- Set `session.persistCommittedHead` to save full prompt and tool snapshots in the local journal for cache reuse. By default, resume rebuilds them from current inputs and leaves older records untouched.
- Named profiles can grant `manage_skill` for workspace-local procedures and enable bounded episode review with `skills.review`.
- Tool, MCP and skill maps accept `essential`. Older profiles remain readable. Custom prompts include a separate catalog for commands the model can invoke.
- agent profiles narrow their skill catalog with `skills`: the list form is an allowlist of exact names or glob patterns, and the map form is `{ essential, discoverable }`, where `essential` autoloads and an empty `discoverable` closes the catalog while omitting it keeps legacy discovery; `autoloadSkills` load regardless and stay readable through `skill://`.
### Breaking Changes

- Native mail is pull-only and requires recipient consent. Use `agent_mail_post_consented` for authorized socket sends and `agent_mail_list` for reads; never fall back to an old prompt or waking command.
- Use `/name <name>` instead of `/name actor <name>`; `/name clear` removes only the attach name.

### Added

- Trusted hosts can follow recorded session state changes without waking actors; each session can report which prompt and tools it assembled.
- Trusted Node hosts can follow and resume recorded session state changes without waking actors or starting a helper; each session can report which prompt and tools it assembled.
- Added native RPC model-role discovery and session-only selection, with persistent role identity and optional thinking preservation.

- agent profiles can autoload `skills.eager` and limit on-demand skills with `skills.discoverable`; an empty list closes the catalog while omitting it keeps legacy discovery.
- Added `--agent <name>` to start a root session from a discovered agent definition (user `~/.omp/agent/agents`, project `.omp/agents`, extension, or bundled). The agent's tools, thinking level, model, body, and autoload skills apply unless `--tools` / `--thinking` / `--model` / `--system-prompt` override them. Unknown names fail with a usage error listing available agents.
- Added `--agent-cwd <path>` to resolve a named root agent from a role-definition project while keeping `--cwd` as the execution directory, and added `hide: true` agent frontmatter so explicitly named automation roles remain root-launchable without appearing in ambient task or `/agents` rosters.
- Resume and fork now restore a session's original `--agent` identity from the session header. An explicit `--agent` on resume switches the profile and records it, so the following resume keeps it (the session's model and thinking level still come from the transcript unless `--model` / `--thinking` are passed); a persisted privileged role that is missing from discovery fails closed.
- Root `--agent` sessions now evaluate `agents` frontmatter rule scoping against the launched definition name, including restore from the session header.
- Agent definitions accept `model-fallback: false` to pin that agent's sessions to their resolved model: root `--agent` launches, resume restores, spawned subagents (including cold-revived ones), and their advisors skip client-side retry fallback, context promotion, usage-aware startup fallback, and server-side fallback for that agent, while omitting the key keeps `retry.modelFallback` in charge. Agent frontmatter also reads every multi-word key under either spelling (`model-fallback`, `read-summarize`, `thinking-level`, `autoload-skills`, `automation-author`/`allowed-agents`), so raw-key parsers stop dropping them; camelCase wins when a record supplies both.
- agent definitions accept `memory: { autoRecall, recallBudget, recallMaxTokens, autoRetain, retainEveryNTurns }` with camelCase or kebab-case keys; root sessions and SDK `agentMemory` apply these settings beneath operator environment overrides, while `memory: false` cuts that agent's subagents off from the memory bank and autolearn.

### Fixed

- root agents with memory recall gears no longer fail to launch on legacy releases; `default` uses `mid`, while `deep` and `max` use the legacy `high` ceiling.
- configured task agents retry model discovery and resolve extension-provided models before starting; unavailable selectors report a clear error instead of “no model selected”.
## [18.22.2] - 2026-11-18
- Agent frontmatter `tools:` and `skills:` accept the legacy `{ eager, discoverable }` map: the map's union seeds the profile's active tools, discoverable names mount as tool commands, and `mcps:` stays an alias of `mcp:`.
- A discovered agent profile (`~/.omp/agent/agents`, project `.omp/agents`) is closed-world for MCP: omitting `mcp:`/`mcps:` now sees no server at top level or in its spawns, instead of inheriting every user server; `mcp: []` says so explicitly. Bundled definitions keep upstream inheritance.
- mcp.json `hubs` entries share one OAuth login per hub origin and auto-register `<hub>/mcp/<name>` HTTP servers, with the cached catalog as the offline fallback.
- Extension contexts expose `isCompacting()` so a plugin can tell a running compaction pass apart from an idle session.
- Each agent run writes one `session_episodes` row (start entry, step count, outcome) and its idle recap attaches to that row.

### Fixed

- Resuming a draft no longer destroys it: restoring the composer is now a pure read of `draft.txt`, so an abandoned resume or a second restart still finds the text. `draft.txt` plus `draft.meta.json` (`{rev, updatedAt, source}`) form one compare-and-swap host shared with Exocortex `omp-rpc`: a write only lands when the on-disk revision is the one this process last wrote or observed, so a stale empty teardown flush cannot overwrite a newer draft written by the Web UI. Clearing without submitting archives the body in a bounded `draft-history.jsonl` ring while `draft.txt` stays the live source; only a submission clears the sidecar.
- A late settle after streaming-edit recovery no longer marks the recovery run's persisted episode complete while it is still running.
- Archiving a session now drops its `session_episodes` rows with the rest of its index rows.
- `/mcp reauth` on a hub child (or hub key) stores the token under the hub origin so sibling servers share one login.
- agent definitions accept `memory: { autoRecall, recallBudget, recallMaxTokens, autoRetain, retainEveryNTurns }` with camelCase or kebab-case keys; root sessions and SDK `agentMemory` apply these settings beneath operator environment overrides, while subagents inherit the parent policy.

### Fixed

- Skill discovery now shows the full authored description, including whitespace, without making a background model call.
- root agents with memory recall gears no longer fail to launch on legacy releases; `default` uses `mid`, while `deep` and `max` use the legacy `high` ceiling.
- Agent `tools:` and `mcps:` frontmatter accept `{ eager, discoverable }` maps. Eager names stay top-level; discoverable names mount under `xd://`. An explicit `mcps:` list filters MCP tools by server (`mcps: []` disables them).
- mcp.json `hubs` entries share one OAuth login per hub origin and auto-register `<hub>/mcp/<name>` HTTP servers.
- Extension contexts expose `isCompacting()` so a plugin can tell a running compaction pass apart from an idle session.

### Fixed

- Resuming a draft no longer destroys it: restoring the composer is now a pure read of `draft.txt`, so an abandoned resume or a second restart still finds the text. `draft.txt` plus `draft.meta.json` (`{rev, updatedAt, source}`) form one compare-and-swap host shared with Exocortex `omp-rpc`: a write only lands when the on-disk revision is the one this process last wrote or observed, so a stale empty teardown flush cannot overwrite a newer draft written by the Web UI. Clearing without submitting (Escape/Ctrl+C, teardown, or a deliberate select-all-and-delete) copies the body into an append-only, newest-last 10-entry `draft-history.jsonl` ring (`{rev, updatedAt, source, text}`, legacy rows tolerated) but keeps `draft.txt` as the live source: an empty overwrite never destroys the last non-empty draft. Only a real submission calls `discardDraft(text)`, which archives the submitted body and then clears the sidecar.
- A declared `tools:` list is now closed for extension tools registered after the session starts: an unnamed tool no longer becomes active (or an `xd://` device).
- A declared `tools:` list now closes the pre-construction path too: an extension tool registered before the session is built (`become_actor`, `initiative_*`, host tools) no longer bypasses the declaration and lands top-level. MCP-origin tools keep the separate `mcps:` exemption, and caller-injected SDK custom tools stay active.
- A named agent profile is closed-world for MCP: omitting `mcps:` now allows zero servers instead of inheriting every user server, and the allowlist is applied before discovery, so a profile that names no server spawns none (previously all servers were dialed and only their tools were filtered). Only a bare unnamed `omp` session still defaults to the user's servers.
- Top-level `--agent` sessions now apply `tools:`/`mcps:` eager and discoverable maps, including after MCP tools connect. Hub catalogs fetch when logged in and cache names for offline startup.
- `/mcp reauth` on a hub child (or hub key) stores the token under the hub origin so sibling servers share one login. `/mcp reauth colak` matches `mcp.json` `hubs.colak`.
- Forking a session into a pinned session file no longer creates an empty cwd-derived session directory; `seance` and subagent forks stay out of the operator's sessions root.
- named agent profiles enable only their declared rules: triggered rules remain dynamic, other enabled rules load eagerly, and off rules are unavailable through rule URLs.
- A named agent profile is closed-world for MCP: omitting `mcps:` now allows zero servers instead of inheriting every user server, and the allowlist is applied before discovery, so a profile that names no server spawns none (previously all servers were dialed and only their tools were filtered). Only a bare unnamed `omp` session still defaults to the user's servers.
- Top-level `--agent` sessions now apply `tools:`/`mcps:` eager and discoverable maps, including after MCP tools connect. Hub catalogs fetch when logged in and cache names for offline startup.
- `/mcp reauth` on a hub child (or hub key) stores the token under the hub origin so sibling servers share one login. `/mcp reauth colak` matches `mcp.json` `hubs.colak`.

- Added opt-in interactive collab auto-hosting with configurable relay safety and write-link file output. Project `.omp/config.yml` may enable hosting for that cwd.

### Fixed

- Delayed collab auto-hosting until interactive startup reconciliation, setup, and the initial transcript are ready.
- Made `/collab stop` cancel an in-flight host handshake instead of reporting that hosting has not started.
- Stopped collab auto-hosting on interactive shutdown, including in-flight host handshakes.
- Treated a collab host that dropped during write-link publication as a failed start instead of reporting a live session.
- Sanitized collab auto-start and write-link errors so they no longer leak home paths or inject raw layout characters into the transcript.
- Avoided deleting a collab write-link file that this start never published, including a destination replaced after publication.
- Stopped an already-attached collab host immediately on `/collab stop` and shutdown instead of waiting out write-link publication.
- Stopped collab hosting on signal teardown before waiting for draft persistence.
- Rejected collab auto-start and write-link paths from config overlays, including dotenv-injected `PI_CONFIG_FILES`.
- Ignored overlay-sourced collab relay and web URLs during auto-start so a config overlay cannot retarget a trusted host.
- Rejected collab auto-start from a global config.yml whose agent or config directory was redirected by a project dotenv.
- Honored project and overlay `collab.autoStart: false` over a trusted global enablement.
- Honored a project `collab.autoStart: false` even when a higher overlay tried to re-enable hosting.
- Honored a lower-precedence overlay `collab.autoStart: false` even when a later overlay tried to re-enable hosting.
- Refused to attach a collab host that closed fatally before start completed.
- Made `/collab stop` abort a contended write-link lock wait instead of blocking through lock retries.
- Distrusted collab auto-start when a project dotenv overwrites an empty launcher `PI_CODING_AGENT_DIR` or `PI_CONFIG_DIR`.
- Shortened collab and MCP status home paths even when the home directory contains spaces.
- Detected Bun pre-dotenv `NODE_ENV` when judging project dotenv ownership of collab auto-start directories.
- Rejected collab auto-start from a profile selected by a project dotenv `OMP_PROFILE` or `PI_PROFILE`.
- Trusted collab auto-start from a parent `OMP_PROFILE` even when project dotenv set the ignored `PI_PROFILE` fallback.
- Rejected collab auto-start when a project dotenv `PI_PROFILE` was mirrored into `OMP_PROFILE` by profile activation.
- Stopped collab hosting on interactive shutdown before awaiting live-mode teardown.
- Rejected collab auto-start from a project dotenv key that only matches `PI_CODING_AGENT_DIR` or `PI_CONFIG_DIR` by Windows case-fold.
- Closed the collab relay socket when host start is cancelled after the handshake opens.
- Distrusted collab auto-start when a project dotenv uses Bun-decoded escaped newlines in `PI_CODING_AGENT_DIR`.
- Distrusted collab auto-start when a project dotenv uses Bun `${NAME:-default}` expansion or quoted multiline values in `PI_CODING_AGENT_DIR`.
- Distrusted collab auto-start when a project dotenv quoted multiline `PI_CODING_AGENT_DIR` keeps trailing whitespace on the first line.
- Trusted collab auto-start from a profile selected by `--profile`, including `--profile default`, even when a project dotenv also declared `OMP_PROFILE` or `PI_PROFILE`.
- Distrusted collab auto-start when a project dotenv closes a quoted agent or config directory after an even-length backslash run.
- Trusted collab auto-start from an argv-selected named profile even when a project dotenv declared `PI_CODING_AGENT_DIR`.
- Trusted collab auto-start from a parent-env named profile even when a project dotenv declared `PI_CODING_AGENT_DIR`.
- Honored a lower project `collab.autoStart: false` even when a later project file tried to re-enable hosting.
- Distrusted collab auto-start when a project dotenv reassigns an agent or config directory with a later differently-cased key.
- Distrusted collab auto-start when a project dotenv uses an unspaced `#` comment after an unquoted agent directory.
### Fixed

- Follow-up messages queued while the agent is working now all reach the model in the next turn: `followUpMode` defaults to `all` instead of `one-at-a-time`. Set `followUpMode` to `one-at-a-time` to deliver them one per turn again.

- Added `hindsight.provenanceTags` (`HINDSIGHT_PROVENANCE_TAGS`) plus an automatic `role:<agent-profile>` tag so retained memories carry write-only actor/role provenance; provenance is merged into retains only and never into recall filters or observation scopes, so stamping it cannot narrow recall.
- Added optional `tags` to the `recall` and `reflect` tools; omitted keeps the session filter unchanged, provided tags merge additively with it.
- Added optional `episode_id` metadata and an `[ep:<short id>]` recalled-memory footer for runtimes composed with the session-episode substrate; without it no episode is stamped and no footer is rendered.
- Added `memory_document_id` to Hindsight retain metadata so a stored memory names the document it landed in.
- Added `hindsight.provenanceTags` (`HINDSIGHT_PROVENANCE_TAGS`) plus automatic `role:<agent-profile>` and `actor:<hcom-name>` tags so retained memories carry write-only provenance without narrowing recall or observation scopes.
- Added optional `tags` to the `recall` and `reflect` tools; project filters can override the default project while the configured `scope:*` boundary remains enforced.
- recall now reports concise scanned/total coverage and percentages with depth in results, injected memories and its tool description; unavailable distinct totals remain explicit.
- Added a compact `[role:… actor:…]` provenance badge to recalled memory footers.
- Added optional `hindsight.scopeTags` so deterministic memory scope tags resolve retain, recall/reflect, and exact `observation_scopes` together; tagged mental models now require a full tag subset to become visible.
- Added optional `hindsight.retainStrategy` (and `HINDSIGHT_RETAIN_STRATEGY`) to select a named Hindsight extraction strategy on retain; unset omits the field so the bank default applies.
- Added `hindsight.retainUpdateMode` (`replace` | `append`, default `replace`) so full-session retain can append only newly accumulated turns to the same session document.
- Added `hindsight.recallPreferObservations`, `hindsight.recallPrune`, and `hindsight.recallDedup` (default on) so recall can prefer observations over superseded facts and use server-side pruning/dedup where the decision model supports it.
- Added `hindsight.recallCadence` (`boundary` default, `per-turn` opt-in) so a session can re-ask the bank every turn while never repeating a memory the transcript already holds.
- Added opt-in single-survivor abstention via `hindsight.decisionModelUrl` / `hindsight.decisionModelThreshold`: a lone low-confidence recall result is dropped, and an unreachable decision service keeps the memory.
- Added per-call `budget`, `maxTokens`, and `types` controls to the `recall` tool, and made tool recall apply the configured single-survivor abstention gate.
- recall offers `default`, `deep` and `max`, scanning up to 1200, 2400 and 4800 records in every scope, with smaller scopes scanned in full.
- Hindsight `read memory://<id>` now resolves a bank memory natively, and recalled bullets link the id as `[memory://<id>]`; the read renders the full text with provenance, source memories, and consolidation history, and fails closed with one opaque error for missing and out-of-scope ids alike.
- root agent memory policies can set recall depth, returned-token limits and retain cadence alongside auto-recall and auto-retain, while operator environment overrides still win.

### Changed

- Hindsight now defaults to incremental last-turn retention every two new turns with one overlapping turn; explicit full-session settings remain supported.
- Hindsight project identity now recognizes `workspace.toml`, including linked worktrees, and rejects conflicting scope declarations.
- Recalled `<memories>` now ride a TUI-hidden context entry delivered with the turn instead of being appended to the system prompt, so recall no longer changes the provider prefix-cache key; the same delivery serves Mnemopi.
- Hindsight recall is per context epoch instead of per session: a committed compaction or a genuine retitle refreshes it against the current transcript, and a resumed session recalls afresh instead of replaying its frozen first-turn block.
- Hindsight refreshes never repeat memories the transcript already holds, and the persisted recall record seeds that dedupe across resume.
- Hindsight now retains any remaining below-cadence session tail on clean close (`AgentSession.dispose` / session-memory teardown), independent of `retainUpdateMode`.
- Hindsight now retains a below-cadence tail when leaving a conversation through `/new`, `/clear`, `/resume`, `/tree`, fork, or branch, and when bank routing rebuilds mid-session.
- Hindsight outbox events now carry the retain call's extraction strategy, observation scopes, provenance tags, and episode metadata, so a queued memory keeps its configured routing and stamping across retries and process restarts.

### Fixed

- moved sessions no longer replay the previous project's recalled context during prompts or compaction; older unscoped recall stays in saved history and is fetched afresh when recall is enabled.
- global Hindsight retains keep their actor and role provenance without inheriting project tags or observation scopes.
- worker aliases follow the parent's live memory routing without dropping valid recall results after a scope refresh.
- Hindsight tagged scopes now use only declared project identities; unbound workspaces no longer invent project tags.
- Cross-project coding recall and memory links now work without admitting personal memories.
- observation-only recall settings now include pending and failed retains in direct sweeps without diluting observation-only ranked retrieval.
- Hindsight close, move and compaction retention stays bounded after history divergence, and resumed sessions wait for new turns before cadence retention.
- last-turn retention no longer uploads an already retained tail again on close or when leaving the conversation.
- Fixed Hindsight tool-initiated retains storing a recalled `<memories>` block verbatim, which let a memory feed on itself.
- Fixed Hindsight project mental-model seeds inheriting write-only `actor:*`/`role:*` provenance tags; seed tags now derive from the scope's resolved tags.
- Fixed Hindsight subagent retains using a stale extraction strategy after a live bank-scope rebuild.
- Hindsight leave-path retain now waits for delayed backend startup before treating a missing live state as having nothing pending.
- Fixed Hindsight subagent memories queued during a live bank change from being written to the new bank.
- Fixed Hindsight subagent reflect calls in flight during a live bank change from being sent to the new bank.
- Fixed Hindsight delayed startup skipping a below-cadence post-switch turn after `/new`, `/clear`, `/resume`, or `/tree`.
- Hindsight no longer duplicates a retained tail after `/fresh` or a same-file reload.
- Hindsight close retain now waits through the configured retain timeout during dispose instead of the 5s event-drain deadline.
- Hindsight close retain now gets a full retain-timeout budget after any in-flight cadence retain settles, instead of sharing one deadline with queued work.
- Hindsight close drain now budgets bank creation plus retain so a first-use `createBank` cannot starve the close retain.
- Hindsight close drain now budgets a tool-retain batch plus the session retain so a slow `retainBatch` cannot starve the close tail.
- Hindsight delayed startup now keeps a `/tree` ask re-answer as a pending tail instead of treating the later assistant reply as loaded history.
- Hindsight `/clear` now retains post-reset turns under a new document instead of replacing the drained conversation.
- Hindsight delayed startup now derives loaded history when enabling mid-session instead of treating an off-backend zero as already retained activity.
- Hindsight delayed startup now restores the loaded-message baseline when a `/resume` rolls back, so idle close does not re-retain the original transcript.
- Hindsight `/clear` now reconstructs the post-reset document identity from the persisted reset boundary, and branch/fork after `/clear` no longer retain into the source document.
- Hindsight delayed startup now drops construction baselines when the backend is torn down, so re-enabling does not duplicate already drained history.
- Hindsight now resets retain cadence after `branch` and `/btw` so a shorter branch cannot inherit the source session's last retained turn.
- Hindsight `/tree` now resyncs the post-clear document overlay so a pre-reset leaf cannot overwrite the drained post-clear document.
- Hindsight now resets retain cadence when `/tree` changes the post-clear document overlay, so a shorter pre-reset branch cannot inherit the source last retained turn.
- Fixed Hindsight live retainStrategy refresh from adopting unrelated endpoint, token, or timeout settings that never rebuilt the client.
- Hindsight session retain now waits for server-side processing before the local append cursor advances, so a failed retain retries the omitted delta instead of appending past it.
## [18.22.0] - 2026-11-16

### Breaking Changes

- Moved binary analysis from the standalone `ida` and `ghidra` tools into the backend-neutral `dsm` namespace (`xd://eval/dsm`).
- Replaced the `ida.enabled`, `ida.maxOpen`, and `ida.idleCloseSec` settings with `disassembler.backend`, `disassembler.maxOpen`, and `disassembler.idleCloseSec`; shared disassembler database APIs are now available under `@oh-my-pi/pi-coding-agent/disasm`.

### Fixed

- Fixed `lsp status` matching live clients against unresolved catalog `definitions` instead of the PATH-resolved `servers` overlay, so a started server is reported as ready instead of configured-not-started.
- Fixed language-server diagnostics published on a file's real path missing the document opened through an in-workspace symlink, so `waitForDiagnostics` still matches that physical file instead of timing out as clean.
- Fixed `rename_file` skipping `workspace/didRenameFiles` for parent or sibling language servers when overlay reconciliation fails after a nested directory move, so those remaining servers still receive the rename before the error is surfaced.
- Fixed shutdown restoring a session that was disposed while a shared language-server process was still tearing down, so a force-kill survivor is no longer kept alive by that unreachable owner.
- Fixed releasing the last nested owner that configured `idleTimeoutMs` leaving the language-server idle checker running on a shared process with no remaining timeout, so SDK and embedded sessions can still exit after that owner is disposed.
- Fixed overlapping sessions keeping a released nested owner's spawn-root idle timeout on a shared language-server process, so a later idle sweep uses remaining owners' session timeouts instead of shutting down a sibling that never configured one.
- Fixed `lsp status` restoring per-owner command and `fileTypes` routing when shutdown cannot confirm a shared client exited, so a force-kill survivor is still reported as started under each remaining owner's catalog.
- Fixed `lsp` workspace symbol search ignoring already-started nested language servers when the session cwd has no root marker, so `symbols` with `file=*` still queries those clients instead of reporting no server.
- Fixed `lsp status` reporting a reused language server as not started after `reload *` changed only the command spelling to the same resolved binary, so status matches the catalog identity instead of listing the live process twice.
- Fixed overlapping sessions that share one extra-root language server overwriting each other's `fileTypes` on the live client, so `lsp status` still matches the catalog that acquired that process.
- Fixed `/move` keeping a nested extra-root language server when the new cwd catalog only changed `rootMarkers`, so the next file operation starts the marker-selected replacement instead of leaking the old process.
- Fixed `/move` applying every remaining workspace's idle timeout to retained extra-root clients, so a shorter timeout cached on an additional root cannot reap a still-active session's servers.
- Fixed `/move` restarting a retained extra-root language server whose catalog entry still used a bare command, so a lazily discovered nested process is kept when that command resolves to the same binary.
- Fixed `/move` failing after the cwd change already committed when a stale extra-root language server refused to exit, so the command still reports success and refreshes from the new directory.
- Fixed `/move` keeping a language server started from the previous cwd catalog after an additional workspace is promoted to the session cwd, so the new cwd's command, args, or settings replace that identity.
- Fixed eager language-server warmup ignoring `idleTimeoutMs` because startup loaded config without caching it, so a warmed unused process still shuts down after the configured timeout.

- Fixed `/move` shutting down a still-covered language server after a rolled-back cwd change or equivalent workspace-alias move, so only extra-root identities absent from the new session catalog are retired.
- Fixed `lsp reload *` crashing or re-reading language-server config for idle-timeout peeks, so a newly written `.omp/lsp.json` is observed once and missing cached config is treated as no timeout.
- Fixed `lsp status` reporting a reused language server as not started after `reload *` changed only `fileTypes`, so the live client keeps the catalog's routing metadata instead of appearing twice.
- Fixed `/move` keeping a previous session cwd in extra-root idle-timeout origins, so a nested client covered by a retained additional workspace uses the settled session timeout instead of the old cwd's shorter timeout.
- Fixed `/move` leaving extra-root language servers running under the previous session's command, args, or settings when the new cwd's catalog differs, so the next operation under that extra root starts the current identity instead of leaking the old process.
- Fixed code actions skipping `workspace/executeCommand` when overlay reconciliation fails after the filesystem edit already committed, so the originating server still runs its follow-up command.
- Fixed language-server idle timeout lookup pinning the session catalog on first nested spawn, so a later `rename_file` still sees the current server config instead of an empty cached snapshot.
- Fixed nested language-server clients ignoring a session-cwd idle timeout, so a nested process still shuts down after inactivity when only the session config sets `idleTimeoutMs`.
- Fixed nested language-server idle timeouts leaking from unsuccessful probes or failed starts, and dropping after a shutdown that the process survived, so a later session is not reaped with another workspace's timeout and a surviving nested process still inherits the session idle timeout.
- Fixed server-initiated workspace edits reporting `applied: false` after the filesystem mutation already committed when overlay reconciliation later failed, so the requesting language server is not told to retry an already-applied edit.
- Fixed workspace edits that unpublish an overwrite-destination language server skipping watched-file notifications to that still-live client, so a follow-up command still sees files it did not have open.
- Fixed edit language-server writethrough using construction-time cwd and omitting extra-root directories and session ownership, so `/move`, `!cd`, and `--add-dir` still bound nested format and diagnostics.
- Fixed native edit move and delete notifying language servers from session cwd only, so an extra-root nested client still receives watched-file events.
- Fixed workspace edits that overwrite a still-initializing destination leaving that client key permanently tombstoned, so a replacement language server can start for the new project.
- Fixed interactive `!cd` skipping deferred language-server owner cleanup, so a later command still runs in the new directory and uncovered roots are released after the cwd change commits.
- Fixed workspace edits that overwrite the originating language server's project root skipping overlay refresh on that unpublished client, so a follow-up command still sees the committed documents.
- Fixed workspace edits aborting while waiting for a still-initializing overwrite destination skipping retirement of the successfully moved source root.
- Fixed `rename_file` reporting an unreadable source as a crash or missing path when `stat` failed after `lstat` succeeded.
- Fixed workspace edits that overwrite a still-initializing nested project root leaving that pending language-server process attachable through overlay reconciliation.
- Fixed workspace edits that overwrite a destination directory symlink shutting down another session's language server at the unchanged physical target.
- Fixed deferred overwrite-destination shutdown dropping language-server owners before process exit was confirmed, so a surviving process could not be republished as ownerless or untracked.

- Fixed code actions that overwrite the originating language server's project root shutting that process down before a follow-up command, so the command still runs against the live client.
- Fixed workspace-edit retirement shutting down a replacement language server started at an overwritten destination after overlay reconciliation.
- Fixed `rename_file` of a directory symlink dropping a remaining physical owner route for the same session, so that session still keeps the unchanged nested language-server process.
- Fixed `lsp status` matching started clients by command only, so two configured servers that share a binary no longer report each other's processes or hide a nested identity.
- Fixed `/move`, `/wt`, and interactive `!cd` leaving language-server owner routes on a previous workspace symlink after moving to an equivalent alias, so `lsp status` and later reload still match the retained client from the current workspace.
- Fixed `rename_file` skipping `workspace/didRenameFiles` for a nested client kept alive by another session when overlay reconciliation fails after the directory move.
- Fixed overlapping sessions sharing one language-server config object inheriting each other's reload generation stamps, so a later session's first `lsp reload *` no longer treated a pre-reload nested config as current.
- Fixed `rename_file` skipping language-server retirement when overlay reconciliation fails after a nested project directory has already moved.
- Fixed workspace edits that overwrite an existing nested project directory leaving that destination's language server published through overlay reconciliation, so another session can no longer reuse the displaced-root process.
- Fixed workspace edits that successfully move or delete a nested project root skipping language-server retirement when overlay reconciliation later fails.
- Fixed workspace edits that rename an ordinary nested directory through a symlink parent leaving another session's language server published at the vanished physical path.
- Fixed workspace edits that rename a directory symlink leaving a still-initializing alias-only language-server client published ownerless at the unchanged physical target.
- Fixed code-action, rename, and server-initiated workspace edits leaving a nested language-server process initialized at a directory that was itself moved or recursively deleted, so a later operation under the destination no longer kept the vanished-root server running.
- Fixed code actions that both move a nested project root and run a follow-up command shutting the language server down before that command, so the command still runs against the live client.
- Fixed workspace edits that rename or delete a directory symlink shutting down another session's language server at the unchanged physical target.
- Fixed server-initiated workspace edits that remove their own nested root waiting for a shutdown reply the message reader could not consume, so graceful teardown no longer times out and force-kills the process.
- Fixed `shutdownAll()` resetting owner reload generations while captured language-server configs kept their pre-shutdown stamps, so a later `lsp reload *` no longer started obsolete command, args, or settings.
- Fixed `/remove-dir` dropping the last owner route for a language-server client acquired only through an extra-root symlink of a remaining workspace, so `lsp status` and later reload still report that retained client from the canonical cwd.
- Fixed `lsp status` interpolating unsanitized nested server labels, so a fallback command path no longer leaks the home directory or breaks TUI rendering.
- Fixed `lsp status` omitting a still-owned nested language server after an extra-root symlink of a remaining workspace was removed, so the retained alias is reported instead of the first-inserted extra-root route.
- Fixed `rename_file` omitting the pre-move identity of a workspace-symlink project root from owner-scoped failure cleanup, so a nested initialization failure recorded at the canonical target is cleared when that alias moves.
- Fixed `rename_file` capturing surviving nested language-server clients by server name only, so a renamed directory with multiple same-name nested projects still notifies each overlapping session's process.
- Fixed `rename_file` applying `willRenameFiles` edits once per symlink URI spelling of the same physical file, so a length-changing first edit no longer corrupts the second application.
- Fixed `rename_file` skipping `workspace/didRenameFiles` for a nested language-server client kept alive by another session when the renamed project root is a workspace symlink, so the surviving process is still notified after the alias moves.
- Fixed a cancelled overlapping `lsp reload *` restoring a shared client owner after a later reload had already snapshotted relevance, so that later reload no longer finishes attached to the superseded process and its replacement.
- Fixed cancelled `lsp reload *` leaving a rejected workspace reload barrier, so a later unused nested language server under the same workspace no longer fails with the cancellation error.
- Fixed cancelled `lsp reload *` restoring only unowned pending identities, so a session that shared a live client with another session could not reattach after abort.
- Fixed a cancelled overlapping `lsp reload *` writing the earlier generation back over a later in-flight reload, so captured nested configs could start superseded command, args, or settings.
- Fixed file/glob diagnostics and raw `lsp request` stamping nested language-server configs after overlapping `lsp reload *` finished, so those operations no longer start superseded command, args, or settings.
- Fixed `/move`, `/wt`, and interactive `!cd` releasing language-server ownership before the cwd transition committed, so a failed move that rolled the session back no longer dropped source clients from status.
- Fixed `lsp status` omitting a still-owned nested language server after an equivalent extra-root alias was removed, so the remaining workspace route is reported instead of the stale first alias.
- Fixed `shutdownAll()` dropping live session owners before a language-server process that survived force-kill was republished, so owner-filtered status no longer went blank and an overlapping session could not tear that still-running client down.
- Fixed `lsp reload *` reattaching a reloading session to a superseded overlapping language-server client after the reload barrier had already been removed, so a late old-config request no longer shares that process and the replacement.
- Fixed `lsp reload *` starting a nested language server from a config captured before reload when that identity had not been started yet, so a sequential `rename_file` server list no longer keeps obsolete command, args, or settings.
- Fixed `shutdownAll()` leaving routed workspace aliases on live session owners, so a later restart through a different alias no longer reports or filters on a workspace that no longer exists.
- Fixed `lsp reload *` reattaching a reloading session to a superseded nested language-server client after the reload barrier, so a concurrent old-config request no longer shares an overlapping session's process and the replacement.
- Fixed overlapping sessions that share one nested language-server client through different workspace aliases omitting that client from status, reload, and workspace-removal checks.
- Fixed `rename_file` skipping `workspace/didRenameFiles` for a nested client still owned by another session after owner-scoped moved-root release, so the surviving process is notified of the vanished root.
- Fixed nested workspace routing attaching a file to the session cwd when an additional root is a nested symlink to a shorter disjoint path, so that extra workspace no longer inherits the cwd's language-server executable.
- Fixed `rename_file` rebuilding extra-workspace `willRenameFiles` edit URIs against the session cwd, so an unopened file under an additional-root directory symlink still notifies that workspace's language server.
- Fixed `lsp status` omitting a nested language server whose project root is a workspace symlink after the client canonicalized to the target path.
- Fixed workspace-edit overlay refresh updating only the first equivalent symlink alias on one language-server client, so a later request on the other alias no longer used stale content.
- Fixed a session that joined an in-flight language-server initialization through a format-on-write probe remaining invisible to `lsp reload *`, so that session could keep the superseded client beside its replacement.
- Fixed idle language-server shutdown dropping live session owners when the process survived force-kill, so owner-filtered status went blank and an overlapping session could tear the still-running client down.
- Fixed a shared language-server initialization that exited before initialize recorded only the creating session, so a waiting session's later `lsp reload *` still hit the three-minute negative cache.
- Fixed `rename_file` leaving a nested language-server process initialized at a directory that was itself moved, so a later operation under the destination no longer kept the vanished-root server running.
- Fixed workspace-edit overlay refresh and watched-file notifications using one language server's document URI for every client when a file sits on both sides of an in-workspace directory symlink.
- Fixed language-server reload and removed-root cleanup missing a nested client whose project root is a workspace symlink, so that process no longer survives beside its replacement.
- Fixed diagnostics and format-on-write querying every language server with the first server's document URI when a file sits on both sides of an in-workspace directory symlink.
- Fixed idle language-server shutdown dropping ownership of a replacement client published under the same identity before the old process exited.
- Fixed `lsp reload *` reattaching a reloading session to a cached language-server client kept alive by an overlapping session, so that owner no longer uses both the old and replacement configurations.
- Fixed language-server routing following an in-workspace directory symlink out of the project, so hover and diagnostics on files under that alias stay on the containing server.
- Fixed `lsp reload *` keeping a leftover teardown barrier for every language server at a shared project root when only one identity failed to exit, so a successfully stopped server in that project could start again.
- Fixed `rename_file` and watched-file notifications following a leaf symlink out of a nested project, so the alias's language server still receives will/didRenameFiles and filesystem change events.
- Fixed write and edit language-server routing after `/move`, `/wt`, or interactive `!cd`, so format-on-write and diagnostics use the new cwd instead of the construction-time workspace.
- Fixed `rename_file` sending every nested language server the full directory rename pair list, so a sibling project no longer rejects or duplicates another project's file operations.
- Fixed `lsp reload *` leaving a nested pending start permanently tombstoned when another server survived mixed teardown, so later operations for that project no longer fail as “configuration was superseded.”
- Fixed `lsp reload *` keeping a workspace-wide reload barrier after mixed teardown when only one nested server survived, so sibling projects could still start.
- Fixed language-server routing following a leaf symlink out of the workspace, so hover and diagnostics on an in-workspace alias stay on that project's server.
- Fixed `lsp reload *` restoring ownership of nested servers that already exited during a mixed teardown, so a later reload could not rediscover that project.
- Fixed language-server document URIs following a leaf symlink out of the workspace, so hover and diagnostics stay on the alias's project instead of the target's.
- Fixed `/move`, `/wt`, and interactive `!cd` leaving language-server ownership on the previous cwd, so a later session in that directory could not replace a superseded server.
- Fixed `rename_file` using lexical overlay URIs when the workspace itself is a symlink, so an already-open canonical document was not closed and recreating the old path skipped `didOpen`.
- Fixed `rename_file` telling language servers that a symlink target moved when only the alias was renamed, so import rewrites no longer miss the moved path.
- Fixed `lsp reload *` skipping a nested initialization failure seen only through the three-minute fast-fail cache, so a later session still hit that cache after an explicit reload.
- Fixed language-server ownership surviving process exit and idle shutdown, so another session that later started the same identity could not replace it.
- Fixed `/remove-dir` restoring language-server ownership after a failed extra-root teardown, so a later replacement client stayed owned by the session that no longer had that workspace.
- Fixed `lsp reload *` skipping a nested initialization failure when another session joined the same pending start, so the waiting session still hit the three-minute negative cache.
- Fixed `/remove-dir` skipping the prompt refresh and confirmation when language-server teardown for the removed root failed, so the session stayed mutated while the active prompt still listed that workspace.
- Fixed `/remove-dir` installing a language-server reload barrier over the retained session cwd, so a stuck extra-root teardown could block or supersede new clients under the remaining workspace.
- Fixed write and edit language-server fallback owners remaining after a public ToolSession disposed, so an overlapping session could not replace those clients.
- Fixed a failed language-server initialization leaving the session as a phantom owner, so a later successful session could not reload or replace that identity.
- Fixed `rename_file` leaving sibling nested language servers with stale overlays when `workspace/willRenameFiles` also edited files outside the renamed project.
- Fixed `lsp reload *` starting a nested language server from a config captured before the reload barrier, so a changed command, args, or settings could survive teardown.
- Fixed format-on-write probes recording a session as a language-server owner when no client existed, so an overlapping session could not replace that later-started identity.
- Fixed `lsp reload *` letting a nested language server start from old config after the reload snapshot, so that process could survive teardown.
- Fixed write and edit language-server clients started without a session owner being treated as unowned, so a reload from an overlapping session could shut them down.
- Fixed `/remove-dir` shutting down a nested language-server client still covered by a remaining workspace root when the removed additional directory was more specific than that root.
- Fixed nested language servers spawning twice when a project-local executable was reached through a symlink workspace and its canonical path.
- Fixed language-server document URIs using a symlink spelling after the client initialized at the canonical project root, so later canonical-path operations no longer sent a second didOpen.
- Fixed `/remove-dir` shutting down language-server clients still covered by the session cwd or remaining additional roots when the removed directory overlapped those roots.
- Fixed nested language servers sending `workspace/applyEdit` for a sibling or session-root file leaving those clients with stale overlays after the filesystem edit.
- Fixed `/remove-dir` skipping language-server cleanup when write or edit could still start clients because the model-facing `lsp` tool was not registered.
- Fixed `lsp reload *` caching a nested initialization failure when teardown superseded an in-flight client, so the next file operation retried instead of failing from the three-minute negative cache.
- Fixed code-action and rename workspace edits under `--add-dir` leaving additional-root language servers with stale overlays after the files changed on disk.
- Fixed `/remove-dir` leaving language-server processes from the removed workspace running for the rest of the session, so a later `reload *` could not release them and another session could not replace them.
- Fixed `lsp reload *` leaving a cancelled nested client permanently tombstoned, so later requests for that identity failed with “configuration was superseded”.
- Fixed `rename_file` sending duplicate will/didRenameFiles requests when the same nested root was addressed through a symlink and its canonical path.
- Fixed nested language-server clients being spawned twice when the same project was addressed through a symlink and its canonical path.
- Fixed nested workspace routing attaching a file to the outer language server when a long symlink cwd outranked a shorter nested additional workspace.
- Fixed creating a file under a workspace opened through a symlink skipping nested language-server formatting and diagnostics because the new path could not be realpath'd yet.
- Fixed nested-root rename and code-action apply leaving sibling and root language servers with stale overlays when the workspace edit also changed files outside the nested project.
- Fixed public `LspTool` construction allocating a new unreleasable owner on every call, so a later `reload *` could not stop clients started by an earlier tool on the same session.
- Fixed `lsp reload *` leaving a nested initialization failure cached when the workspace was opened through a symlink but the file path used the canonical target.
- Fixed nested language-server routing skipping files when a workspace is opened through a symlink but the file path uses the canonical target.
- Fixed edit and write language-server clients started from a lazy session owner being treated as unowned and torn down by overlapping sessions.
- Fixed writes after `/add-dir` skipping nested language-server formatting and diagnostics because the write tool kept construction-time workspace roots.
- Fixed the public LSP factory ignoring `enableLsp=false`, so SDK advisor sessions that disable LSP no longer receive the tool.
- Fixed language servers in nested projects (for example `python/pyproject.toml` under a monorepo root) staying inactive until omp was started inside that subdirectory; concrete file operations now discover the nearest matching root lazily without recursively scanning the workspace at startup ([#1648](https://github.com/can1357/oh-my-pi/issues/1648)).
### Changed
## [18.2.11] - 2026-09-23

### Fixed

- Fixed nested `eval` Todo updates not being reflected by the Todo tracker, including cases where a cell fails after committing an update.
- Fixed strict-mode structured-output validation for JSON Schemas without a root `type`, preserving their `items` and `required` keywords.
- Improved streamed TTSR whole-buffer matching to avoid repeated scans from the beginning of the buffer.
- Fixed plural browser queries when compiled binaries provide shallow stack traces.
- Fixed browser `tab.fill` timing out on pages whose animation frames stall.
- Fixed the first LSP diagnostics request returning no results while a newly started language server is still analyzing.
- `/shake thinking` now reports the number of tokens freed.

## [18.2.10] - 2026-09-22
- Persisted `steer()` / `followUp()` queues in the session artifact directory and restored them when the session is resumed, so mid-turn user messages survive a process restart
- Added the `compaction` value to `retry.fallbackRevertPolicy` (`/settings` → Model → Retry & Fallback → "Fallback Revert Policy" → "Next compaction"): return to the primary model only after the context has been compacted, instead of as soon as the primary's cooldown expires.

### Fixed

- Models that no role owns now use the configured default retry fallback chain when that chain still has a candidate.
### Fixed

- Fixed `/settings` silently writing project-shadowed edits to the global profile by adding explicit project/global scopes and project override inheritance. ([#8208](https://github.com/can1357/oh-my-pi/issues/8208))
- Fixed repeated project settings edits being discarded when another process changes a different setting before the save.

### Fixed

- Fixed `/settings` silently writing project-shadowed edits to the global profile by adding explicit project/global scopes and project override inheritance. ([#8208](https://github.com/can1357/oh-my-pi/issues/8208))
- Fixed `/settings` project-scope record edits copying inherited keys, inheriting only a subset of migrated aliases, skipping the initial appearance preview, and re-persisting queue-mode choices globally.
- Fixed `/settings` rendering unsanitized repository names in the project-scope title.
- Fixed `/settings` leaving a scoped status-line preview after close, and project saves overwriting newer same-key disk edits without firing adopted-change hooks.
- Fixed project saves keeping a rejected local model-role override or blaming `.omp/config.yml` after adopting a newer on-disk role or inherited `shellPath`.
- Fixed project inherit leaving a legacy flat `theme` override, and project saves treating an alias-backed clear as unconflicted when a newer legacy alias landed on disk.
- Fixed project inherit leaving a quoted-dotted `features.unexpectedStopDetection` alias, and skipped project queue-mode saves leaving the live session on the rejected local value.
- Fixed skipped project thinking and memory saves leaving the live session on the rejected local value.
- Fixed project inherit leaving mnemosyne, hindsight, and Exa aliases, and skipped autocompleteMaxVisible saves leaving the editor on the rejected local value.
- Fixed project saves discarding a second same-key edit when a sibling disk edit landed during debounce.
- Fixed overlapping project saves leaving live session state on an adopted disk value after a later same-key edit persisted.
- Fixed project saves leaving live git-status TUI state on the rejected local value after adopting a newer disk edit.
- Fixed overlapping project saves dropping a later edit after the in-flight save rejected.
- Fixed `/settings` copying an unchanged inherited credential into `.omp/config.yml`.
- Fixed `/settings` scoped status-line previews omitting segment options from the selected layer.
- Fixed project saves leaving live session/editor state, original runtime model roles, or a stale project-config flag after adopting a sibling disk edit, role clear, or deleted `.omp/config.yml`.
- Fixed project saves resetting a temporary `/thinking` level when adopting an unrelated session-runtime sibling edit.
- Fixed project edits to a renamed native object dropping sibling legacy fields.
- Fixed project inherit of one renamed native field dropping sibling legacy fields.
- Fixed adopted project settings reapplying live session state across Settings clones, and `/settings` keeping stale row snapshots after a skipped project save.
- Fixed project saves leaving live sampling parameters on the rejected local value after adopting a newer disk edit.
- Fixed project saves leaving live omit-thinking and auto-compact session state on the rejected local value after adopting a newer disk edit.
- Fixed project saves leaving the live auto-compact status indicator stale after adopting a `compaction.methodOrder` disk edit.
- Fixed project saves leaving live web-search eligibility, tool-activity visibility, remaining display toggles, MCP notification subscriptions, composer shape, spelling, and TUI tightness/scrollback/mermaid state on the rejected local value after adopting a newer disk edit.
- Fixed `/settings` shadowed global theme submenu commits snapping the live theme back to the project-effective mapping.
- Fixed project saves leaving live status-line cached settings on the rejected local value after adopting a newer disk edit.
- Fixed `/settings` shadowed global edits reapplying live session state when the effective value did not change.
- Fixed project inherit of `task.isolation.enabled` leaving a leftover `task.isolation.mode` alias after the isolation split.
## [18.18.0] - 2026-11-07

## [18.18.0] - 2026-11-07
- Change one actor’s tools with `/tools add <name>` or `/tools remove <name>` without restarting or editing its shared role. The change appears in the conversation history.
- `/name` shows the attach name, `/name clear` removes it without deleting the conversation, and `/title` changes the separate conversation title.
- `omp sock` can discover, name, rename, inspect context, wake, attach to and control saved conversations by name, UUID or verified owner PID.
- Review a new contact's proposed message in the sending terminal: cancel, send it once, or allow future mail in that direction. Approved mail stays in the recipient's journal without starting a turn.
- Detached sessions sleep after one idle hour by default; global, profile and per-session overrides include `0` to disable sleep.
- Graceful restart asks the model to checkpoint responsibilities and waits for acknowledgment, owned work and saved results before replacing the owner.
- The [native session API guide](../../docs/native-session-api.md) covers Exocortex integration, context, restart modes and legacy migration boundaries.
- attached hosts can verify a session's active agent profile, working directory and project memory scope.
- attached hosts can inspect effective model, thinking level and bounded configuration warnings without opening the terminal.
- Visible RPC chats can opt into automatic conversation titles with `--auto-title`; ordinary RPC launches stay quiet.
- RPC clients can now manage MCP servers: `get_mcp_status` lists configured, disabled and plugin servers with their live state, `set_mcp_enabled` persists and applies enablement, and `mcp_reauth` runs the OAuth flow on the calling connection; the `compact` command accepts an explicit `mode` (`soft`, `remote` or `snapcompact`) and refuses unknown values
- Interactive sessions now publish an owner-only attach endpoint (`~/.omp/run/<session-id>.sock` plus a JSON discovery sidecar) that serves the same RPC command surface as `--mode rpc`, so external clients can attach, negotiate, prompt or steer, receive session events and register host tools; the endpoint moves when the session switches, and a client disconnect detaches only that client instead of ending the session
- `omp --mode rpc` and `--mode rpc-ui` now run in RPC bridge mode against the same brokered session owner as interactive launches: a live session is reached through a stdio-to-socket bridge, a cold launch starts one detached owner, and closing stdin only closes the bridge, leaving the session, its turn, and its endpoint running; a `bridge-<pid>.json` sidecar lets detached keepers find the bridge, while `--no-ui` and `--no-session` keep the in-process stdio lifecycle; WebUI clients attach to `<session-id>.sock` directly, not through the stdio bridge
- `omp --attach <absolute transcript path>` interactively mirrors only the exact existing live owner; cold, mismatched, stale, or disappeared owners refuse with exit 2 without creating a session or starting a broker. Broker-backed persistent RPC owners are supported; terminal-less `--mode rpc --no-ui` owners are unsupported and refuse with exit 2 and `terminal-unavailable`, without changing their session. Updated brokers support concurrent viewers with independent acknowledgments and backpressure; closing one viewer never ends the owner, its jobs, or other viewers. The last explicit viewer resize wins. Input retains the existing authenticated-controller authority and is pinned to the selected owner generation, not a per-view capability. Already-running singleton brokers still refuse an occupied second viewer without takeover or cold fallback; installing the CLI alone does not change their capability.
- Generation-managed sessions now report their birth generation and the current generation in `get_state.generation` (with a `behind` flag) and carry the running generation in the `<session-id>.json` sidecar, so hosts can show an upgrade badge as soon as the `current` symlink moves
- Added the typed `upgrade_runtime` RPC command: it re-executes a busy session owner in place once it settles (or immediately with `force`), steps onto `generations/current`, keeps the same pid, PTY, session, and socket, and returns `whenIdle` scheduling or typed refusal reasons; the stdio bridge reconnects to the rebinding socket across the image replacement
- Attached socket clients can answer the terminal's `select`, `confirm`, `input`, `editor`, and opted-in `ask` dialogs: the first answer settles the dialog and cancels the sibling presentation, and a client disconnect never cancels a dialog the terminal or another client can still answer; a shared session socket refuses `new_session`, `switch_session`, `open_session`, `fork`, and `handoff`, and serves per-view event filters, branch navigation, `/btw`, goals, live voice, dictation, login, and `mcp_*`

### Changed

- `omp --resume`, `--continue`, and the session picker now reconnect to a session that is already running in another omp process instead of opening a second copy; a live session that cannot be attached, or whose owner cannot be verified, refuses with a non-zero exit, and only a session with no owner opens cold

### Fixed

- `/tools add` and `/tools remove` now work in a default chat without a role file, including during an active turn.
- `/tools add` and `/tools remove` now say why a change was refused instead of reporting that the target changed or is restricted.
- Changing one chat’s tools no longer rewrites its entire saved history on each add or remove.
- Native session inventory stays usable when saved names collide: `omp sock list --json` reports all claimants so you can rename the intended session by UUID.
- Automatic continuations no longer duplicate their parent's attach name and break session lookup.
- Native session names match case-insensitively and refuse case-only duplicate claims, including sleeping sessions.
- Naming and clearing show muted status confirmations instead of looking like part of the assistant's reply; rejected name changes explain the conflict.
- Attaching by UUID works with older running sessions that omit the newer profile-binding diagnostic.
- runtime upgrades wait for admitted input, stay bound to the selected conversation and refuse missing transcript targets.
- restart refuses unavailable or incompatible receivers, mismatched journals and missing ownership before closing the current conversation.
- Attached socket clients can answer HTML `ask` forms field by field while the terminal shows the complete form; the first submitted form cancels the other presentation
- Exact-owner `--attach` now shows the terminal only after identity validation and refresh complete, so input typed as soon as the screen appears is not lost
- Child-process RPC tests now run with hermetic `OMP_RUN_DIR`, `HOME`, and `PI_CODING_AGENT_DIR`, and `--no-session` launches no longer publish an attach socket that could never be resumed, so running the suite leaves no dead `.json`/`.sock` sidecars in `~/.omp/run`
- Session attach endpoints now honor `OMP_RUN_DIR` for publication and discovery, matching RPC clients, so sessions kept in a custom run directory can be resumed, attached, and refreshed from the directory they publish in
- Resuming a session whose attach endpoint was left behind by a dead process now opens it cold instead of failing as unreachable, unless another process still holds the session lease

## [18.18.8] - 2026-11-11

### Changed

- `curl -fsSL https://omp.sh/install | sh` and `install.ps1` now install the standalone binary by default, even when bun is present, so installs get delta updates; pass `--source`/`-Source` for a bun package install
- Ask forms can attach notes to selected options; those notes accompany the answers separately from submitted form values ([#18779](https://github.com/can1357/oh-my-pi/pull/18779) by [@Shadorain](https://github.com/Shadorain))

### Fixed

- Claude auto-redeem now spends a full saved reset on an account blocked by its weekly limit when the reset also clears the Fable cap; such resets were treated as Fable-only and skipped while Fable usage had room ([#18801](https://github.com/can1357/oh-my-pi/pull/18801))
- Fixed agents showing as idle in the Agent Hub while still running after a failed streaming edit preview (`edit.streamingAbort`) auto-recovered the turn ([#18790](https://github.com/can1357/oh-my-pi/pull/18790) by [@H4vC](https://github.com/H4vC))
- A browser call on a tab that is not open now says to open it with `await browser.open({ name })` (Python: `await browser.open(name=…)`) and the url and app it was opened with, instead of pointing at the removed `action:"open"` ([#18739](https://github.com/can1357/oh-my-pi/pull/18739) by [@will-bogusz](https://github.com/will-bogusz))
- Fixed `computer.window({ app })` and `computer.windows({ app })` matching similarly named apps when the exact app name has an open window, such as Google Chrome alongside Google Chrome for Testing ([#18744](https://github.com/can1357/oh-my-pi/pull/18744) by [@will-bogusz](https://github.com/will-bogusz))
- In Tern, browser `role/` selectors keep input roles and names under Turkish and Azeri locales ([#18658](https://github.com/can1357/oh-my-pi/pull/18658) by [@will-bogusz](https://github.com/will-bogusz))
- Chrome `role/RootWebArea` waits with `visible` return the document instead of failing, and `hidden` waits keep waiting ([#18658](https://github.com/can1357/oh-my-pi/pull/18658) by [@will-bogusz](https://github.com/will-bogusz))
- An `omp -p` or other omp that your session's bash tool or eval cell starts inside Tern or cmux no longer picks Tern or cmux from the pane it inherited, so its browser tabs stop floating over your pane ([#18773](https://github.com/can1357/oh-my-pi/pull/18773) by [@will-bogusz](https://github.com/will-bogusz))
- Browser relay connections sharing a tab no longer lose cross-site frames when another connection disables auto-attachment on its page; automatic children detach locally when their last armed page leaves, while explicitly attached frame subtrees remain usable after opting out ([#18657](https://github.com/can1357/oh-my-pi/pull/18657) by [@will-bogusz](https://github.com/will-bogusz))
- Browser agents now say when a step can't be done through the page, instead of patching the page with scripts and reporting the step as done ([#18761](https://github.com/can1357/oh-my-pi/pull/18761) by [@will-bogusz](https://github.com/will-bogusz))
- An extension's `assistant_message` rewrite now reaches the next Codex Responses request: same-model native replay used to resend the captured original text while the transcript showed the rewritten one ([#18312](https://github.com/can1357/oh-my-pi/issues/18312))
- MCP reconnects and tool-list refreshes now keep extension-deactivated tools inactive while enabling newly discovered tools ([#18678](https://github.com/can1357/oh-my-pi/issues/18678)).
- Exiting after aborting a `bash` command now waits for its TERM-resistant foreground processes to be killed ([#18669](https://github.com/can1357/oh-my-pi/issues/18669)).
- An `edit` touching several files that anchors lines no read displayed now reveals those lines for every file in one rejection, so the identical resend applies instead of being rejected again for the next file ([#18742](https://github.com/can1357/oh-my-pi/pull/18742) by [@MaisonnatM](https://github.com/MaisonnatM))
- `omp auth-gateway stdio` now serves judge, image, speech, embedding, rerank and video models: `/v1/models` lists them, and `/v1/systemone` answers `typesafe/jev-*` or `@judge` instead of 404, or 422 from a chat model ([#18740](https://github.com/can1357/oh-my-pi/pull/18740) by [@andyhite](https://github.com/andyhite))
- `omp auth-gateway stdio` no longer cuts its last responses off at 128 KiB when its input ends before a slow reader has read them ([#18740](https://github.com/can1357/oh-my-pi/pull/18740) by [@andyhite](https://github.com/andyhite))
- `omp --session <id> --restore` restores that session, as `omp --restore --session <id>` does, instead of opening the session picker: a bare `--restore` keeps a session `--session` or `--resume` already named ([#18685](https://github.com/can1357/oh-my-pi/pull/18685) by [@AdamDureyAtWillship](https://github.com/AdamDureyAtWillship))
- The legacy Pi virtual module now builds in an npm install that keeps the bundled Pi packages nested: it is anchored to the installed package, so its imports resolve through that package's own dependency graph ([#15208](https://github.com/can1357/oh-my-pi/issues/15208), [#18733](https://github.com/can1357/oh-my-pi/pull/18733) by [@yuzu-octopus](https://github.com/yuzu-octopus))
- User-level agents, commands, and other `~/.omp/agent` config (including agents saved from the agents hub) now follow `PI_CODING_AGENT_DIR`, matching where `omp agents unpack` writes ([#18684](https://github.com/can1357/oh-my-pi/issues/18684))
- Fixed `grep` and `glob` treating a `;` list that starts with an internal URL and includes a local path, such as `artifact://1;notes.txt`, as one address; each listed target is now searched ([#18714](https://github.com/can1357/oh-my-pi/pull/18714) by [@eggpeat](https://github.com/eggpeat))
- Isolated tasks that edit a file whose name contains spaces now commit that file, including in a nested git repository, instead of leaving it unstaged or committing a different file that shares part of the name ([#18715](https://github.com/can1357/oh-my-pi/pull/18715) by [@eggpeat](https://github.com/eggpeat))
- A disposed or switched session now releases every persistent shell it owns, including the ones a surface keeps under a name of its own (`/loop` conditions), instead of holding one native shell per surface for the life of the process ([#18717](https://github.com/can1357/oh-my-pi/pull/18717) by [@eggpeat](https://github.com/eggpeat))

## [18.18.7] - 2026-11-10
## [19.7.0] - 2026-12-15

### Breaking Changes

- Removed `provider.appendOnlyContext`. Stable prompt and tool definitions are now the default, and obsolete values are discarded on load.
- The `edit` tool rejects unknown `@@:` headers, including the former `@@:begin` and `@@:end` markers. Escape literal headers with `\`. An `@@:open` patch may end with `*** End Patch`.

### Added

- `/live` picks up the recent conversation when started mid-session and lets you keep talking while the agent works. It acknowledges new requests immediately, speaks results as they arrive, and saves the voice transcript and reported billable duration with the session, including an estimated Codex budget equivalent where available.
- `/live` adds microphone and speaker pickers (`i`/`o`) for local devices or remote Tern viewers. Remote calls default to the initiating viewer’s audio. Configure devices with `live.inputDevice` and `live.outputDevice`, and toggle audio processing with `live.echoCancellation`, `live.noiseSuppression`, and `live.autoGain`.
- Tern lets you edit pasted text directly from its composer chip or inline label. Replies render code-formatted commit hashes as commit chips.
- `providers.geminiStreamToolArguments` enables incremental tool-call arguments for Gemini 3+ on Vertex AI and Google AI Ultra. It is off by default because long arguments are more likely to produce malformed calls.
- `images.evictionStep` controls how many images are dropped when a conversation exceeds the provider’s limit. It defaults to 25% of the limit; `0` drops only the excess but breaks the prompt cache with every new image once the limit is reached.
- Computer use displays a separate animated cursor on macOS, Windows, and composited X11. It is excluded from screenshots and can be disabled with `computer.agentCursor`.
- Computer use can display animated, click-through annotations over a window without screen capture or control permission. `win.presentCanvas()` reports the canvas, display status, and duration in JavaScript and Python; overlays default to 60 seconds and support batched drawing.
- Computer use adds window-scoped capture and live frame sampling (`win.captureScoped()`, `win.frames()`), foreground gestures, and field-level pasting (`win.paste()`) with confirmation of the target or action. It can also read a confirmed remote-viewer window without sending input.
- `win.axDelta()` reports accessibility changes since the last read. On macOS, accessibility reads include link and file destinations, and page navigation appears as a changed web area.
- `computer.systemAudio.record()` records system output in real time, preserving silence, and saves only to a new `.wav` file you name after you approve each recording. `computer.features()` reports platform support, and `tools.approval` can deny individual operations without prompting.
- Tern’s `/btw` notes support Follow up and Steer with this; right-click to copy the conversation.
- `@` file-path completion now works in ask forms, notes, and other dialog editors.
- Inline images redraw faster in kitty and Ghostty when the terminal can read local image files. This is disabled over SSH or in terminal multiplexers and can be turned off with `PI_NO_KITTY_FILES=1`.
- Tern’s interactive Console can be minimized while it runs, reopened from Background jobs, or force-stopped from its context menu. Customize the composer bar’s items and order with `composer.bar`; active plans, goals, and loops stay visible on narrow layouts.
- `glob` supports `!` exclusion patterns like `grep` and skips excluded directories.
- Extensions can assign icons to select options and use `ctx.ui.searchSelect` for searchable, paginated choices, with a dialog fallback over RPC and ACP.

### Changed

- `/live` uses your ChatGPT account voice unless `live.voice` specifies a name or ID. Unavailable voices are reported immediately with available options. The `live_start` and `live_connect` RPC results include `voice` only when a voice was selected.
- `/live` speaks more naturally and asks the agent’s questions one at a time. The transcript distinguishes your speech, voice replies, and delegated requests.
- Mid-session prompt and tool changes normally wait for the next context refresh while the prompt cache is warm. Run `/refresh` to apply pending settings, skills, tools, MCP, or instruction-file changes immediately at the cost of one cache break, or enable `context.applyToolChangesImmediately` for tool and MCP changes. `/refresh` is a no-op when current, and `/reload-plugins` no longer forces a refresh. Security and privacy changes, and changes on models with non-expiring prompt caches such as ChatGPT sign-in, still apply immediately.
- Rewind leaves the previous path available in `/tree` instead of showing an Undo toast. Searching `/tree` for Spotlight also finds entries labeled “Spotlit.”
- Closing a `/debug` viewer returns directly to the session. The debug menu identifies tools with icons and opens above the composer in Tern.
- Large sets of file previews from one bash run or eval cell share an expandable summary with per-file line counts. In Tern, streaming edit diffs stay inline until complete.
- Tern shows queued and steering messages above active work, with one Edit action. Background jobs use scrollable tabs with command and output together and a cancel button on running jobs.
- Consecutive `wait` calls share one card and timer. Tern marks waits that timed out without new output without opening an idle note.
- Agent and job chips now require explicit `agent://<id>` or `proc://<id>` references; ordinary words matching their names stay plain text.
- Checking Codex reset credits reuses the latest cached usage snapshot.
- Mention pickers and chips more clearly identify integrations, Computer use, and Browser use. Terminal category tabs are visually separated from search results.
- Bash tool calls display nested tool commands compactly under Output, without empty-output placeholders. Tern also highlights shell flags, paths, strings, and numbers.
- Tern’s prompts, selectors, and tool approvals open above the composer so your draft stays accessible. Use Enter to select and Esc to dismiss menus. Approvals show the command and expand only when there is more to see. Confirmations you trigger no longer send waiting notifications.
- Pasted secrets use one masked confirmation. Enter keeps the secret hidden for the session, entering a name saves it as `@s:<name>`, Down marks it as not a secret, and Esc pastes it as ordinary text.
- Queued compaction appears at its target on the context line. Cancel it with Backspace at the start of the draft or by clicking the marker in Tern.
- The terminal status line identifies the current draft mode, including bash, Python, `/btw`, and tangents.
- The Agent Hub and Tern agent tray show a model switch immediately, with the previous model noted until the agent replies.
- `edit` fuzzy matching tolerates only whitespace and punctuation differences and reports approximate matches. It prefers whole lines at the requested indentation, flags partial-line replacements, and reports partially applied edits as errors while preserving the applied diff.
- `lsp` uses a language server rooted in the file’s linked worktree or ovnfs checkout when it belongs to the session repository.
- When filename scoring runs out of time, `find` prioritizes verification. Concurrent searches share a session-wide limit of 16 judge requests.
- Agents see runnable MCP command names in their instructions. Bash clearly rejects `o2ctl` and tool commands in `name` services and `pty` commands.
- `history://` and `session://` support a default `detail` level with per-kind overrides, such as `brief,user:full`.
- URL reads no longer follow delayed redirects to another host and only use `llms.txt` from the page’s own directory. Results explain when a redirect, linked document, or URL containing the original line selector was used.
- Ask forms support multiline notes on any answer, selected or not. In Tern, notes open beneath their answer, and Other answers can be typed directly in their row.
- Model pickers, account screens, and usage reports show friendly provider names. The terminal `/switch` picker searches model names and IDs and shows the selected model’s exact `provider/id`.
- Long sessions fork faster through `/fork`, `--fork`, and Tern, and resume faster in the terminal, especially on Windows.
- The `/review` and `/annotate code-review` pickers search all open pull and merge requests as you type, support loading more results, and open a request directly from its number or URL ([#22760](https://github.com/can1357/oh-my-pi/issues/22760)).

### Fixed

- `/live` no longer sends completion notifications for every delegated turn. Short spoken answers carry their question context, and playback is smoother on unstable connections without noise from empty audio packets.
- On macOS, a blocked microphone no longer freezes `/live` or dictation. Calls and dictation can still be canceled ([#23002](https://github.com/can1357/oh-my-pi/pull/23002) by [@brymko](https://github.com/brymko)).
- ACP replay hides internal reminders, prompt responses wait for pending updates with a bounded wait on cancellation, and ordinary tool approvals appear as permission cards linked to their calls. `write` reports the file size after client-side formatting ([#23047](https://github.com/can1357/oh-my-pi/issues/23047), [#21525](https://github.com/can1357/oh-my-pi/pull/21525) by [@Phoenix-](https://github.com/Phoenix-), [#21473](https://github.com/can1357/oh-my-pi/pull/21473) by [@Phoenix-](https://github.com/Phoenix-)).
- Switching back from a subagent no longer repeats the Google AI Ultra plan notice. Slash commands and context or cache reports in a focused subagent view now show that agent’s own panels.
- Tern previews SVG drawings in the gallery and on hover, even when read as source text.
- Reduced avoidable prompt-cache breaks from late tool results, workpool workers moving between active and idle batches, and switches back to models with cached images.
- Tern’s over-composer pickers dismiss correctly when you return to the draft, and the draft cursor stays visible and follows edits during tool approval ([#22064](https://github.com/can1357/oh-my-pi/issues/22064), [#22115](https://github.com/can1357/oh-my-pi/pull/22115) by [@J4ck1e2000](https://github.com/J4ck1e2000)).
- `@` completion no longer lists running sessions twice. Restore, anonymized dumps, and `history://` no longer misidentify `changes.jsonl` as a subagent ([#22953](https://github.com/can1357/oh-my-pi/issues/22953)).
- Composer and transcript layout no longer jumps unnecessarily when attachments, panels, or todos appear or disappear. Turn metrics sit under the answer, and mention pickers use the full width.
- Computer-use window selectors accept regular expressions in JavaScript and Python. Window lookups distinguish closed windows, apps without windows, and apps that are not running.
- On macOS, computer use clicks the intended control rather than an overlapping element, scrolls eligible offscreen controls into view, and reads accessibility data more reliably in busy apps and large windows. Reads after input give the UI time to settle, and incomplete searches are flagged.
- Computer-use errors explain failed background input and takeover attempts, indicate whether input may have been sent, and suggest next steps after user intervention. Timed-out waits identify the condition and elapsed time.
- `computer.run` recognizes `computer` as well as `desktop`, and key chords accept named punctuation and suggest close matches for unknown keys. Browser popup notices no longer suggest unavailable computer helpers.
- MCP and other tool commands work after `cd` in bash even when an argument’s name looks like a path but it is not a local file path. For MCP servers, pass absolute local paths when needed; shell `cd` does not change the server’s working directory ([#22656](https://github.com/can1357/oh-my-pi/issues/22656), [#22738](https://github.com/can1357/oh-my-pi/pull/22738) by [@jefgen](https://github.com/jefgen)).
- `omp plugin doctor --fix` restores missing user-level marketplace links from cache without deleting plugin settings ([#22873](https://github.com/can1357/oh-my-pi/pull/22873) by [@materemias](https://github.com/materemias)).
- `edit` rejects remote URLs in Add File patches consistently. Patch previews identify the actual target files, including in indented or heredoc-wrapped patches ([#22852](https://github.com/can1357/oh-my-pi/pull/22852) by [@pasquale95](https://github.com/pasquale95)).
- Dialogs such as `/mcp add` and the Agent Hub transcript viewer retain keyboard focus when their contents redraw ([#22844](https://github.com/can1357/oh-my-pi/pull/22844) by [@JustasMasiulis](https://github.com/JustasMasiulis)).
- Repeating a prompt repairs a damaged history index that could prevent the prompt from being saved ([#22818](https://github.com/can1357/oh-my-pi/pull/22818) by [@metaphoric-dev](https://github.com/metaphoric-dev)).
- An image originally sent inline switches to its uploaded reference when necessary to stay within the provider’s inline size limit, instead of evicting an older image.
- Tern no longer duplicates shake or Spotlight compaction results. Job hover text and wait consoles show the full command or pipeline.
- Package names resembling credentials are no longer incorrectly detected as secrets.
- `/add-dir` accepts escaped paths copied from Finder or a shell.
- Expanded Learn calls show the saved lesson, and long ask-form notes wrap within their boxes.
- Usage-limit retries show a live reset countdown.
- `todo append` treats an empty phase like an omitted phase and uses the active phase.
- `wait` shows deadlines for background bash commands with a timeout and prints the job’s output before the command continues.
- `glob` and `grep` path filters match empty alternatives in brace patterns.
- `lsp` finds manifests created after startup or above the working directory, and `lsp reload *` discovers language servers added to PATH after startup.
- `read` handles URL line ranges and `:raw` without sending them as part of the URL and reports HTTP status for failed or empty responses. It extracts text from PDFs and Office documents served without clear file extensions and returns the actual patch for GitHub PR `.diff` and `.patch` URLs.
- `history://` and `session://` include turns from before compaction, and agent progress no longer links to unreachable transcripts in other instances.
- Eval’s `sh()` can run `o2ctl`. Background bash jobs retain access to tool commands and internal URL paths after the launching call returns, and report when a command cannot run because it needs approval.
- `find` reports slow judge requests as timeouts and temporarily skips routes that do not serve the requested model.
- `edit` handles diff-style prefixes and literal ellipses, preserves line boundaries on fuzzy matches, and prevents overlapping hunks from matching text inserted by earlier hunks in the same call. Missing `@@:rep` blocks produce a clear error.
- Model presets stay isolated across running instances and SDK sessions and restore correctly after retries or failed turns. SDK overlays with their own preset no longer inherit unspecified roles from the parent preset ([#22741](https://github.com/can1357/oh-my-pi/pull/22741) by [@JustasMasiulis](https://github.com/JustasMasiulis)).
- Session-only `cfg://modelRoles` approvals apply only to changed roles. Saving preset-controlled roles or `defaultThinkingLevel` through `cfg://…/save` identifies the result as an unsaved preset edit and directs you to `/modelpreset save`.
- Binary bash output no longer produces spurious image attachments ([#22744](https://github.com/can1357/oh-my-pi/issues/22744)).
- `/precise` checks for changes to sessions, services, user data, and version history before acting on a predicted follow-up.
- A `/tan` transcript no longer ends with a duplicate card for the tangent itself.

### Removed

- Removed redundant status messages for session creation and resume, navigation, retries, queued sends, cancellations, and other actions already visible in the UI. `/loop`, `/vibe`, and `/precise` now simply confirm that the mode is enabled. Provider and model information for stalled requests remains available in expanded details.

## [19.6.1] - 2026-12-14

### Breaking Changes

- `/modelpreset switch` now sets `modelPreset`, the default preset for new sessions, instead of rewriting `modelRoles`. Sessions remember their preset by name, so saved preset edits apply when they resume. Presets override only the roles they specify: omitted roles fall back to `modelRoles`, `null` unsets a role, and `--config` takes precedence. Changes to preset-controlled roles or `defaultThinkingLevel` stay local to the session until you run `/modelpreset save`; config saves report these as unsaved preset edits, and resuming, forking, or rewinding warns about them ([#22741](https://github.com/can1357/oh-my-pi/pull/22741) by [@JustasMasiulis](https://github.com/JustasMasiulis)).

### Added

- Use `/modelpreset clear` or choose “no preset” in the picker to return to the configured role models and start new sessions without a preset ([#22741](https://github.com/can1357/oh-my-pi/pull/22741) by [@JustasMasiulis](https://github.com/JustasMasiulis)).
- Replies now support callouts, collapsible details, tabs, columns, card grids, timelines, stat tiles, and trees. Inference markers stand out, file-and-line references are clickable, and diff blocks highlight changes line by line.
- `/precise` now follows up on suspected anomalies with measurements or diagnosis, checking whether a proposed action would affect running sessions, services, user data, or version history before proceeding.
- Click a pasted-text label in a sent Tern message to open the full text in the editor.
- Enable `wait.watchdog: true` to interrupt long waits when a background job or subagent goes quiet, no update reaches you, or completed results are waiting to be processed.
- Extensions can use `ctx.ui.searchSelect` to fetch options as users type and page through results. The `searchSelect` helper falls back to dialogs on RPC and ACP.

### Changed

- Subagents now edit a shared working tree. The main agent acts on each result as it arrives and builds and validates once per wave instead of having each subagent build separately.
- File moves and renames from Bash commands or eval cells now appear as a single move rather than a deletion and a write.
- Consecutive waits interrupted by background job output now appear in one card with all reported lines and the total wait time.
- Long sessions fork faster through `/fork`, `--fork`, and Tern. Resuming long sessions in the terminal is also faster, especially on Windows.
- The pull and merge request picker in `/review` and `/annotate code-review` now searches all open requests as you type, lets you load more results, and opens request numbers or pasted links directly ([#22760](https://github.com/can1357/oh-my-pi/issues/22760)).

### Fixed

- Old Homebrew kegs on macOS are now cleaned up during updates when `lsof` only reports stat warnings for other mounts, such as an unreachable Time Machine share, instead of being kept because of those unrelated warnings
- A keg is still kept when `lsof` warns about the mount that actually holds it
- SVG images embedded in replies stay sharp when zoomed in Tern.
- `/clear` now prevents earlier history from resurfacing during exit recovery, manual retries, or checkpoint restoration ([#22812](https://github.com/can1357/oh-my-pi/pull/22812) by [@JustasMasiulis](https://github.com/JustasMasiulis)).
- Tern stays responsive as transcripts grow, including while tool output streams.
- Forking or navigating into a batch of tool calls now uses the active branch’s recorded results without pulling in answers from sibling branches. Outside the active branch, it uses the newest answer ([#22813](https://github.com/can1357/oh-my-pi/pull/22813) by [@JustasMasiulis](https://github.com/JustasMasiulis)).
- Rewinding or branching a prompt now restores its original attachment sources in the draft without carrying over old notices. `/tree` summaries include the rewound prompt, even at the root, and `history://` cutoffs keep attachment notices with their originating prompt ([#22814](https://github.com/can1357/oh-my-pi/pull/22814) by [@JustasMasiulis](https://github.com/JustasMasiulis)).
- Messages queued after a model switch now use the compaction shown in the composer before sending. Over-limit requests no longer attempt server-side compaction or retry with inlined images before compaction can recover.
- Approving a session-only `cfg://modelRoles` change no longer approves untouched roles assigned by project config or a project-defined preset.
- SDK sessions created without explicit settings no longer share preset changes. An SDK settings overlay bound to its own preset no longer inherits omitted roles from its parent session’s preset.
- Binary output from Bash commands no longer produces spurious image attachments ([#22744](https://github.com/can1357/oh-my-pi/issues/22744)).
- Pasting code with angle-bracketed types no longer triggers a false secret warning.
- Viewing a `/tan` tangent no longer shows the tangent’s own card at the end of its transcript.
- Composer predictions, `/btw`, recaps, handoff, auto-learn, and native compaction now preserve the conversation settings and context needed to reuse its prompt cache, including in Persistent mode and with External Thinking enabled. Persistent-mode forks and tangents also reuse the cache on their first request ([#22767](https://github.com/can1357/oh-my-pi/issues/22767)).
- Replanning todos no longer replaces the session title with an example title from the title-generation prompt.
- With `memory.backend: mnemopi`, the first `omp -p` or RPC prompt after startup now includes automatically recalled memories, and `recall` works on that first turn ([#22729](https://github.com/can1357/oh-my-pi/issues/22729)).

### Removed

- Removed the `out://` mid-turn reply channel and its `out.enabled` setting. The agent now replies in its final message.

## [19.6.0] - 2026-12-12

### Added

- Toggle `/precise` mode (exclusive with `/plan`, `/vibe`, and `/goal`) to automatically continue turns when Jev detects cut corners, up to 3 corrections before marking the session done.
- Choose `/effort persistent` or `--thinking persistent` on supported Codex models such as GPT-6.3 Astra for long-running work with a renewable task deadline.
- Read a file or directory at a Git revision with `git://show/<rev>:<path>`, without checking it out.
- Set `compat.uncachedInstructions: false` in `models.yml` for an OpenAI Responses proxy that rejects `developer` messages; GPT-6.2 and later then send system prompts in `instructions` ([#22716](https://github.com/can1357/oh-my-pi/pull/22716) by [@TatsukiMeng](https://github.com/TatsukiMeng))
- See each turn's time, tokens and cost under the answer that ends it in the terminal UI too (`4.0s · 3K tok · $0.02 this turn`), the same line Tern shows.
- Pick what usage lines show with `display.usage.items`: turn time, tokens and cost under a turn's last answer (the default), and each request's time, Δ, duration, input, output, cache, time to first token, speed and cost under it. Turn them all off with `display.usage.enabled`.

### Changed

- `display.usage.items` replaces `display.showTokenUsage` and `display.showTurnTime`; your existing values carry over. Usage Items is hidden in settings while Usage Lines is off.
- In Tern, `/tan` shows its card as soon as you send it, with animated dots until the tangent is named, instead of "Naming background tan…" and "Dispatched background tan …" lines in chat.
- `omp usage` and `/usage` now show one Google AI Ultra monthly allowance and list each model's share below it. The status line shows the account total.
- `/fast` and `/ultrafast` autocomplete now indicate when the current model has no matching speed tier
- Switching models with `/switch` or Alt+P now applies immediately, even when the context exceeds the new model's window. Compaction runs before your next message, starting with spotlight → shake (even below the idle compaction threshold when the new model would compact anyway), and you can dismiss it from the composer. Cancelling compaction no longer cancels the switch.
- In a terminal ask form, PgUp/PgDn now page through a question taller than the card before moving to the previous or next question ([#22645](https://github.com/can1357/oh-my-pi/pull/22645) by [@RiriAgent](https://github.com/RiriAgent)).
- The mouse wheel over a terminal ask form now scrolls a question taller than the card, then the transcript once the question's edge is reached ([#22646](https://github.com/can1357/oh-my-pi/pull/22646) by [@RiriAgent](https://github.com/RiriAgent)).

### Fixed

- The Agent Hub transcript viewer shows a duration for turns started by a `/skill:` or collab prompt.
- Codex request usage rows now count orchestration tokens, so their input, output and cache add up to the turn's totals and match its cost.
- Returning to an idle session or subagent view no longer times its next run without a prompt from the earlier prompt.
- Typing into a cold session no longer offers or starts Spotlight compaction for a Stencil account whose Spotlight access is unconfirmed: the pending-compaction chip shows the next method while omp checks access, then switches to Spotlight once access is confirmed
- <kbd>Home</kbd>/<kbd>End</kbd> in the Agent Hub now select the first/last agent in the roster and the first/last row in Activity ([#22675](https://github.com/can1357/oh-my-pi/issues/22675))
- Launches with `--append-system-prompt`, which Tern passes to every omp it starts, show the first frame right away instead of ~300 ms later
- ACP `tool_call` locations for edits carry the first changed line, so hosts such as Zed follow the edit instead of reopening the file at its first line ([#22551](https://github.com/can1357/oh-my-pi/pull/22551) by [@brainrake](https://github.com/brainrake))
- Magic keywords in a `/skill:` draft now glow in the sent skill card, as they do in a user bubble ([#22575](https://github.com/can1357/oh-my-pi/issues/22575)).
- A bash result saved to the session file no longer keeps the arguments of the programs the command started, so a token passed as `curl -H "Authorization: Bearer $(secret-tool lookup …)"` stays out of it, as other expanded values already did ([#22555](https://github.com/can1357/oh-my-pi/pull/22555) by [@tenko-labs](https://github.com/tenko-labs))
- HTML session exports now show text and images in skill prompts and other custom messages instead of raw JSON ([#22628](https://github.com/can1357/oh-my-pi/pull/22628) by [@Epiphany-Leave](https://github.com/Epiphany-Leave)).
- On Windows, `omp plugin marketplace add` and `update` of a git marketplace no longer fail with `EPERM` while antivirus software scans the fresh clone ([#22661](https://github.com/can1357/oh-my-pi/pull/22661) by [@coconutbird](https://github.com/coconutbird)).
- `omp -p` runs whose subagents ran on worker threads no longer exit with code 1 and "the event loop drained while it was still pending" while the last subagent session shuts down ([#22629](https://github.com/can1357/oh-my-pi/pull/22629) by [@Dangerboi](https://github.com/Dangerboi))
- A printed `tab.observe()` element now lists its states right after its role (`[5] checkbox checked=false "…"`), so the output's column cap cuts a paragraph-long label before a checkbox's `checked=false` ([#22652](https://github.com/can1357/oh-my-pi/pull/22652) by [@will-bogusz](https://github.com/will-bogusz))
- A Chromium the browser tool starts from an `app` executable path on omp's own profile now has printing off and no password-leak dialog, like managed Chromium ([#22653](https://github.com/can1357/oh-my-pi/pull/22653) by [@will-bogusz](https://github.com/will-bogusz))
- Thinking panels now hide placeholder-only reasoning, including `reasoning unavailable`, without hiding real thinking from the same reply.
- Idle compactions now show one expandable divider with the trigger and token counts, including when reopening older sessions.
- In Tern, consecutive reasoning summaries now share one timeline and timer instead of starting another “Thinking…” section.
- Shake no longer leaves `[shaken ~N tokens …]` placeholders inside past tool calls, which led models to repeat those calls with the placeholder as their input. A large tool input is now dropped together with its output, and sessions shaken by earlier versions show those inputs intact again.
- Fixed raw SSE diagnostics keeping large decoded stream chunks in memory through short captured lines and event names ([#22612](https://github.com/can1357/oh-my-pi/pull/22612) by [@brendangreenley](https://github.com/brendangreenley)).
- Waking a parked subagent in the same process no longer brings hidden skills back into its prompt ([#22610](https://github.com/can1357/oh-my-pi/pull/22610) by [@shgew](https://github.com/shgew)).
- `find` reserves time to verify matches when the keyword scan or ranking stalls, and checks the strongest candidates first ([#18335](https://github.com/can1357/oh-my-pi/issues/18335), [#18853](https://github.com/can1357/oh-my-pi/issues/18853), [#22613](https://github.com/can1357/oh-my-pi/pull/22613) by [@Dave3991](https://github.com/Dave3991)).
- Shake, spotlight, smolscan, and per-turn pruning now trim history behind an OpenAI remote compaction when the active model reads that history instead of replaying the remote compaction.
- MCP OAuth logins now request the scope named by the server's `WWW-Authenticate` challenge (such as `offline_access`) over the resource's `scopes_supported`, so the login can be refreshed ([#22631](https://github.com/can1357/oh-my-pi/pull/22631) by [@loup-peluso](https://github.com/loup-peluso)).
- `/ultrafast` and a configured `ultrafast` tier now fall back to Fast on models such as GPT-6.3 Astra. `/ultrafast` reports the fallback instead of saying Ultrafast is enabled.
- rejected `/fast` and `/ultrafast` commands now fail instead of reporting success to ACP hosts
- An MCP OAuth login that expired without a refresh token, or whose refresh its authorization server refused, is no longer sent: the server is connected without credentials and a warning names the reason and `/mcp reauth`; a server that then refuses reports the login as needing renewal ([#22633](https://github.com/can1357/oh-my-pi/pull/22633) by [@loup-peluso](https://github.com/loup-peluso)).
- Closing one session under a supervisor that kills its process tree (such as Paseo) no longer takes down the shared omp daemon that other sessions use, and closing a session after its daemon connection was lost no longer fails with "Session lease daemon connection was lost" ([#22618](https://github.com/can1357/oh-my-pi/issues/22618))
- Removed `KEY=value` environment-assignment guessing from pasted secret detection; pasting now flags only known credential patterns, connection-URL passwords, and standalone high-entropy tokens.
- Tern shows compaction results once, on the token divider. Model switches, speed changes, tool toggles and settings saves no longer repeat what’s on screen. Command output and warnings stay readable in chat.
- Terminal program status (OSC 7501) and the title now report `working` as soon as you submit a prompt, instead of after its preparation finishes, and return to `idle` if the prompt is cancelled or fails before the turn starts ([#22637](https://github.com/can1357/oh-my-pi/issues/22637)).
- Provider warnings from a subagent’s task completion probe now identify the subagent’s session instead of its parent’s ([#22609](https://github.com/can1357/oh-my-pi/pull/22609) by [@shgew](https://github.com/shgew)).
- An `eval` cell that moved to the background no longer keeps its spinner turning, and the terminal repainting, after the call returns; finished tool cards always draw still ([#22585](https://github.com/can1357/oh-my-pi/pull/22585) by [@glowingsteam](https://github.com/glowingsteam)).
- Fixed queued ACP prompts hanging when their session is closed ([#22599](https://github.com/can1357/oh-my-pi/pull/22599) by [@jorgoose](https://github.com/jorgoose)).
- Fixed the status line usage segment staying blank on an idle session after switching model or account while a usage fetch was still running, until the next event or usage poll (none with `usage.refreshInterval` off) ([#22596](https://github.com/can1357/oh-my-pi/pull/22596) by [@jorgoose](https://github.com/jorgoose))
- Fixed a hidden goal-continuation turn sometimes starting while the exit prompt asks whether to remove this session's worktrees, writing into a worktree about to be removed ([#22597](https://github.com/can1357/oh-my-pi/pull/22597) by [@jorgoose](https://github.com/jorgoose))
- Fixed background `/compact handoff` summaries being discarded when threshold auto-compaction starts during generation ([#22600](https://github.com/can1357/oh-my-pi/pull/22600) by [@jorgoose](https://github.com/jorgoose)).
- Fixed an abort during the short delay before a TTSR retry leaving the TTSR abort flag set, so a later unrelated abort was treated as a silent TTSR rewind ([#22601](https://github.com/can1357/oh-my-pi/pull/22601) by [@jorgoose](https://github.com/jorgoose))
- A running session now uses an MCP OAuth login stored by another omp process (for example `/mcp reauth` in another terminal) on its next connect, instead of connecting without an `Authorization` header until it restarts ([#22632](https://github.com/can1357/oh-my-pi/pull/22632) by [@loup-peluso](https://github.com/loup-peluso)).
- ACP sessions now pick up rule and context-file edits made while `omp acp` runs; each `session/new`, `session/load` and `session/fork` reads them from disk ([#22627](https://github.com/can1357/oh-my-pi/pull/22627) by [@nick-maderight](https://github.com/nick-maderight))
- A session no longer keeps running after the `yield` that completes a workpool batch: it ends the run, as the task executor already did ([#22554](https://github.com/can1357/oh-my-pi/pull/22554) by [@Dangerboi](https://github.com/Dangerboi))
- In `/btw` questions and follow-ups, you can see pasted images instead of raw attachment tags and local file paths ([#22724](https://github.com/can1357/oh-my-pi/pull/22724) by [@wolfiesch](https://github.com/wolfiesch))

### Removed

- Removed the `read` tool's `rev` parameter; read files at a revision with `git://show/<rev>:<path>` instead.
- `/fast` and `/ultrafast` now update the model indicator in Tern without a redundant popup. Unsupported speeds show a warning instead, with `/fast on` suggested when available.
- Charts and SVG figures now draw their six series colors (`--c1`…`--c6`) distinct in every theme; in themes such as `mahogany` and `onyx` the first two series of a stacked bar no longer share one color ([#22605](https://github.com/can1357/oh-my-pi/issues/22605))

## [19.5.1] - 2026-12-11

### Added

- Added the CoralBricks subscription provider (`coralbricks-subscription`) for DeepSeek V4.1 Flash Value, DeepSeek V4.1 Flash Abliterated, and Amazon Ergo 1.0 Value. Its one-at-a-time plan limit defaults per subscription credential across omp processes in a config root, best-effort when the shared slot broker is unavailable ([#22493](https://github.com/can1357/oh-my-pi/pull/22493) by [@iamtimmy](https://github.com/iamtimmy))
- Use `omp -p --output-schema <json|path>` to return a schema-valid result from a headless run, even with `--no-tools`. Text mode prints only the result JSON. Validation is strict by default; use `--output-schema-mode permissive` to opt out of strict mode. The run exits with code 4 if it produces no valid result ([#22397](https://github.com/can1357/oh-my-pi/pull/22397) by [@Dangerboi](https://github.com/Dangerboi)).
- Press Escape before a turn produces any output to withdraw it and restore the prompt to the editor without leaving an empty interrupted turn.
- Large `read` results on Google AI Ultra Gemini 4 Carbon now use Snapcompact frames on the direct Google Interactions endpoint when `snapcompact.toolResults` is enabled ([#22401](https://github.com/can1357/oh-my-pi/pull/22401) by [@will-bogusz](https://github.com/will-bogusz)).
- Set `mnemopi.denseMinCosine` to control the minimum cosine similarity for vector-only memory recall. It overrides both `MNEMOPI_DENSE_MIN_COSINE` and the model default ([#21805](https://github.com/can1357/oh-my-pi/issues/21805)).
- JavaScript eval cells can cancel individual tool calls with `tool.<name>(args, { signal })` without stopping the cell or its other calls. Cancellation also stops a running shell command, and an already-aborted signal prevents the call from starting ([#22369](https://github.com/can1357/oh-my-pi/pull/22369) by [@gregheerkens](https://github.com/gregheerkens)).
- Inspect repositories with `git://status`, `git://log`, and `git://` diff ranges (`..` and `...`), with `?stat=1` and `?path=` filters. Use `read` with `rev` to inspect files or directories at a Git revision without checking it out ([#22495](https://github.com/can1357/oh-my-pi/pull/22495) by [@asuffield](https://github.com/asuffield), [#22497](https://github.com/can1357/oh-my-pi/pull/22497) by [@asuffield](https://github.com/asuffield)).

### Changed

- The Max In-Flight Requests settings editor shows a provider's plan limit, refuses a value above it, and says that clearing your limit keeps the plan limit. Step summaries skip plan-capped providers the same way they skip providers you capped ([#22493](https://github.com/can1357/oh-my-pi/pull/22493) by [@iamtimmy](https://github.com/iamtimmy))
- Hashline edit errors show surrounding lines that can be used immediately to retry the edit. An edit header with no operations now lists the supported operation forms.
- `git://diff` and `git://commit` now preserve patches for large files and save patches larger than 64 KiB to `local://<N>.log` ([#22496](https://github.com/can1357/oh-my-pi/pull/22496) by [@asuffield](https://github.com/asuffield)).

### Fixed

- Separated the automatic thinking marker from the resolved thinking-level icon in the status line ([#22512](https://github.com/can1357/oh-my-pi/pull/22512) by [@akainth015](https://github.com/akainth015)).
- Corrected the environment variable guide: `PI_NO_SYNC_OUTPUT` disables synchronized terminal output only when set to `1`, and unused terminal flags are no longer listed ([#22538](https://github.com/can1357/oh-my-pi/pull/22538) by [@eggpeat](https://github.com/eggpeat)).
- When a response stream stalls, recovery now preserves text already shown and discards unfinished tool calls ([#22511](https://github.com/can1357/oh-my-pi/pull/22511) by [@yeongjunyoo](https://github.com/yeongjunyoo)).
- On macOS, Homebrew upgrades initiated by omp retain older versions to protect active sessions. Later upgrades try to remove unused versions according to Homebrew cleanup preferences. If cleanup is deferred, close sessions using older versions before running `brew cleanup can1357/tap/omp` ([#22529](https://github.com/can1357/oh-my-pi/pull/22529) by [@AbyssSkb](https://github.com/AbyssSkb)).
- The status line’s `cache_hit` rate now reflects only the main agent’s assistant turns since the most recent compaction or reset, excluding auxiliary and subagent calls ([#22366](https://github.com/can1357/oh-my-pi/issues/22366)).
- Headless runs with `-p --wait-async` now wait for shell jobs with a finite timeout so the model receives their results. Without the flag, those jobs remain observe-only ([#22422](https://github.com/can1357/oh-my-pi/issues/22422)).
- Observe-only background jobs no longer invalidate a subagent’s completed `yield`. Running-job notices now list only jobs that keep the run open ([#22457](https://github.com/can1357/oh-my-pi/pull/22457) by [@Dangerboi](https://github.com/Dangerboi)).
- Structured subagent reminders now identify the final chance to submit a complete `yield`, explain when workpool workers must return a keyed item, and clarify strict-mode requirements in task and `yield` retries ([#22456](https://github.com/can1357/oh-my-pi/pull/22456) by [@Dangerboi](https://github.com/Dangerboi)).
- When a subagent run reopens, newly yielded sections can replace its previous result. Finalizing without data no longer pulls in sections from before that finalization ([#22458](https://github.com/can1357/oh-my-pi/pull/22458) by [@Dangerboi](https://github.com/Dangerboi)).
- The setting to hide thinking blocks now also hides them while responses stream ([#22414](https://github.com/can1357/oh-my-pi/issues/22414)).
- Session titles made from leaked model control tokens are discarded and regenerated on the next turn ([#22502](https://github.com/can1357/oh-my-pi/pull/22502) by [@Xytronix](https://github.com/Xytronix)).
- URL reads no longer launch a headless browser when `browser.enabled` is off ([#22403](https://github.com/can1357/oh-my-pi/issues/22403), [#22427](https://github.com/can1357/oh-my-pi/pull/22427) by [@Yahiro025](https://github.com/Yahiro025)).
- HTML session exports now show Python code and output in the transcript, with searchable code previews in the sidebar ([#22531](https://github.com/can1357/oh-my-pi/pull/22531) by [@Epiphany-Leave](https://github.com/Epiphany-Leave)).
- Non-interrupting stream rules now fire on retried tool calls when the original turn failed, such as after a rate limit ([#22484](https://github.com/can1357/oh-my-pi/pull/22484) by [@Xytronix](https://github.com/Xytronix)).
- `history://current` and `history://current/full` now honor `?detail=`, `?budget=`, and `?turns=` just like `history://<id>`. Invalid `?detail=` values now report the supported kinds and levels ([#22441](https://github.com/can1357/oh-my-pi/pull/22441) by [@wolfiesch](https://github.com/wolfiesch)).
- Experimental context rollover now preserves the original request alongside later user corrections and cancellations that are still in the retained conversation ([#22429](https://github.com/can1357/oh-my-pi/pull/22429) by [@vgy789](https://github.com/vgy789)).
- When a setting changes a tool’s parameters mid-session, the tool catalog in the system prompt now updates to match. This includes Gemini’s default configuration ([#22509](https://github.com/can1357/oh-my-pi/pull/22509) by [@Xytronix](https://github.com/Xytronix)).
- ACP sessions closed in plan mode now reopen in ACP with the model and effort used before planning. Opening the same session in the terminal UI resumes it in plan mode ([#22426](https://github.com/can1357/oh-my-pi/pull/22426) by [@antiquelooper](https://github.com/antiquelooper)).
- The task tool’s agent list now shows each agent’s configured model override or frontmatter model, including fallback candidates in order ([#22485](https://github.com/can1357/oh-my-pi/pull/22485) by [@Xytronix](https://github.com/Xytronix)).
- Switching models now respects the new model’s Snapcompact frame rules even when both models use the same primary frame size ([#22399](https://github.com/can1357/oh-my-pi/pull/22399) by [@will-bogusz](https://github.com/will-bogusz)).
- Structured subagent results preserve JSON-looking strings as written when the schema already accepts them ([#22397](https://github.com/can1357/oh-my-pi/pull/22397) by [@Dangerboi](https://github.com/Dangerboi)).
- The model frontier chart no longer plots TEE and Vertex AI MaaS routes as duplicate models. Workers and the main thread now report consistent intelligence and speed ratings when providers classify the same model ID differently ([#22431](https://github.com/can1357/oh-my-pi/pull/22431) by [@wolfiesch](https://github.com/wolfiesch)).
- Failed ACP `session/prompt` requests now include the provider’s error message, such as a usage-limit or invalid-model error ([#22407](https://github.com/can1357/oh-my-pi/issues/22407)).
- Approving a plan and compacting context now uses the model selected under “continue with” even when planning did not use a dedicated `plan` model ([#22392](https://github.com/can1357/oh-my-pi/issues/22392)).
- RPC `select` prompts for tool approvals now include `approval: true` so headless hosts can display them as permission requests ([#22046](https://github.com/can1357/oh-my-pi/issues/22046), [#22406](https://github.com/can1357/oh-my-pi/pull/22406) by [@sachinsingh018](https://github.com/sachinsingh018)).
- Hindsight now preserves the final turns when a session ends during a memory write and retries the save on the next start. `full-session` mode updates the existing session document, while `last-turn` mode saves the final turns separately ([#22024](https://github.com/can1357/oh-my-pi/issues/22024)).
- Sessions and advisors that switch to a fallback model during a long tool loop now return to the primary model on the next turn after its cooldown ends, without requiring a new prompt ([#22363](https://github.com/can1357/oh-my-pi/pull/22363) by [@sjawhar](https://github.com/sjawhar)).
- In Tern, pressing Escape twice opens rewind with the latest item selected, even if you quickly press Escape a third time.
- Saved `wait` results no longer include live bash widgets, which can contain text from intermediate pipes ([#22556](https://github.com/can1357/oh-my-pi/issues/22556)).
- Fixed first-turn memory auto-recall (Hindsight, Mnemopi) searching the injected skill instructions instead of what you typed after `/skill:<name>` ([#22543](https://github.com/can1357/oh-my-pi/issues/22543))

## [19.5.0] - 2026-12-11

### Breaking Changes

- Use `@int:` (Integrations) in place of `@mcp:` and rename the theme symbol `mention.mcp` to `mention.integration`.

### Added

- Select Computer use or Browser via `@computer`, `@browser`, or `@int:` and send your prompt to enable it for the session.
- Right-click a running or queued job in Tern’s working row to view its details or cancel it individually.
- Recover from repeated reasoning-only refusals by trying configured fallbacks, then retrying once at a lower reasoning effort when available, without sharing tool output with another model. The next tool round uses the original effort.
- Use `/handoff --local` to save a reviewable brief for a fresh session in the same workspace, even if the provider refuses or is offline. The brief includes the task, tool outcomes, and paths referenced by tool calls, but excludes assistant reasoning and raw tool output.
- Opt in to Save Refused Requests under Settings → Providers → Privacy (`providers.anthropic.dumpRefusals`) to save refused Claude requests and partial replies to `~/.omp/logs/http-400-requests/`. Each report shows response events in order, with timing and token counts; raw payloads are kept in a separate private log.
- Run slash commands and subcommands without sending your draft. Enter runs the selected command, and Tab completes a command name or runs the highlighted subcommand.
- Move a Tern session with the folder picker in the composer, which runs `/move` for the selected directory.
- Enable `providers.webSearchProviderChoice` to let the model select a configured search engine for each `web_search` call. If the selected engine fails, the call reports the failure instead of falling back ([#21775](https://github.com/can1357/oh-my-pi/pull/21775) by [@Xytronix](https://github.com/Xytronix)).
- Inspect the shared context given to newly spawned subagents by expanding it above their assignments.
- Follow running `/tan` tangents in live Tern cards without interrupting the main conversation. Cards show current activity, then the full report with duration, token usage, and cost. Click a card header to message the tangent directly; its reply appears in a separate card without waking the main agent.

### Changed

- Tern renders streamed images at their final size as soon as they appear and places consecutive images side by side.
- Prompt-cache warming now uses only known low-cost refreshes: first-party Anthropic pre-warming and one-token Amazon Bedrock Converse requests. OpenRouter, gateways and proxies, Factory Droid, and Bedrock’s Anthropic Messages routes let their caches expire instead. If an Anthropic endpoint rejects pre-warming, OMP stops refreshing rather than replaying the request.
- The `cache` indicator assumes a five-minute prompt-cache lifetime when the model declares none. For Claude subscriptions, `providers.anthropic.cacheKeepalive` is now on by default: while it keeps the cache warm, OMP skips its own refresh requests and does not compact on resume.
- Idle compaction (`compaction.idleEnabled`) is now on by default. After the prompt cache goes cold, sessions over 200K tokens compact before the next prompt using Spotlight, or shake if Spotlight is unavailable. Compaction labels identify the method and mark cold resumes with a snowflake or `[cold]` in ASCII. Disable idle compaction under Settings → Context → Idle Compaction.
- Removed the “Carry Foreign Reasoning to Claude” setting. Tool results no longer include notes from another model’s reasoning, and archived reasoning is excluded from Claude’s history and archive tools and from SDK profiler display snapshots. Saved transcripts and native reasoning replay are unchanged.
- Returning from a subagent updates only new or changed messages in the main transcript instead of redrawing the conversation.
- File mentions and path completion no longer suggest OS metadata files such as `.DS_Store`, AppleDouble sidecars, `Thumbs.db`, and `desktop.ini`.
- The default edit mode is now `sloppy`. Start edits with `@@:open path`; pair `@@:find` with `@@:rep` for one match or `@@:repn` for all matches, or use `@@:before` and `@@:after` to insert text. Edit bodies use raw source text; escape literal header lines with a leading backslash.
- Tern’s wait consoles show the current shell step, or the last completed step, instead of a clipped copy of the script.
- `/tan` output identifies tangents by name rather than job ID.
- Imports from Claude Code, Codex, and Antigravity display recorded calls as native OMP tool cards, with details such as exit codes, line numbers, and diffs. Imported plans become session todos, and Claude Code `!` commands appear as bash executions with their recorded output.
- Import pickers now work like `--resume`: they show sessions from the current folder by default, and Tab switches to sessions from all projects.
- `--from-codex` supports newer Codex sessions, including code-mode scripts displayed as `eval` cards and replies recorded only as turn items.
- Imported Codex and Claude Code sessions no longer display injected context and notifications as your prompts, but the model still receives them. Claude Code slash commands run with arguments are displayed as `/name args`.
- `/move` changes the directory of an empty session without adding a transcript notice.
- Tern and the terminal show readable summaries of eval helper calls, including targets, results, and errors. Tern also supports expandable result details and shows phases and agents the cell is waiting on.
- `omp mv` supports moves across filesystems and, with a compatible daemon, pauses and resumes live sessions at the new location without stopping their processes. Moves still work without daemon coordination.
- Install scripts and automatic WebKit installation verify Stencil’s signed release manifest and use its checksums to validate downloads. Install scripts now require `openssl` on macOS and Linux ([#22419](https://github.com/can1357/oh-my-pi/pull/22419) by [@H4vC](https://github.com/H4vC)).
- Search ranking, table charts, parallel-task planning, and memory recall use fewer input tokens in judge requests.
- The judgment cache uses about one-third as much disk space and retains the newest 10,000 answers per question across judge models. Existing caches migrate automatically in the background.
- The jobs sheet follows output redirected to a file or pipe. You can pin an output source from the menu and switch back with Follow live.
- Tern’s rewind page shows branch counts on the turns where conversations fork and lets you compare branches side by side. At a fork, Left and Right stay within its branches. Up and Down let you select individual messages, reasoning blocks, reply text, or tool calls; rewinding keeps the selected item and any corresponding tool results, while later content stays on the old branch.

### Fixed

- Rewind shows alternate branches even when a reminder or model change was recorded between turns.
- The browser side panel honors the installing OMP instance’s `PI_CONFIG_DIR`, `PI_NATIVES_DIR`, and `XDG_*_HOME` paths even when the browser starts without your shell profile. This preserves existing logins and prevents duplicate native add-ons that macOS may block ([#22524](https://github.com/can1357/oh-my-pi/issues/22524)).
- The model picker reports “pricing unknown” rather than “free” for Cursor models without a known rate ([#22528](https://github.com/can1357/oh-my-pi/issues/22528)).
- Unranked `find` matches preserve source indentation, including tabs when copying snippets in Tern.
- `--from-codex` imports compressed `.jsonl.zst` session logs.
- Manual and automatic shakes preserve the visible chat history while reducing the context sent to the model. Switching models checks whether compaction is needed before the next prompt, automatic compaction shows progress immediately, and repeated auto-shakes no longer briefly freeze the terminal.
- Local text prediction no longer crashes while compiling shaders on macOS 27.
- Failed requests show a single error in Tern, including when retries are exhausted.
- Backspace at the start of a Tern draft removes its `?`, `!`, or `$` mode chip.
- Table charts interpret scores such as `24/24` consistently even when row labels contain slashes, and no longer plot unrelated quantities on the same axis.
- On macOS, Antigravity CLI imports preserve session titles and hide auxiliary conversations even when `agy` is not running ([#22434](https://github.com/can1357/oh-my-pi/pull/22434) by [@wolfiesch](https://github.com/wolfiesch)).
- `omp mv` finishes in seconds rather than minutes on large session stores.
- Chat text preserves shell and template interpolations such as `${a}-${b}` instead of rendering them as math.
- Reduced UI stalls during model selection, request preparation with browser tools enabled, judge and background-job activity, and extension provider synchronization.
- Selecting a background job step that redirects output to a file shows the file’s live output instead of “No output yet.”
- Reduced UI stalls when checking long conversations for secrets or processing tool output with Spotlight.
- Fixed UI freezes when opening large sessions or resuming long sessions with background agents.
- OMP no longer freezes when another process locks the judgment cache.
- Syntax highlighting no longer freezes the UI on large Git diffs.
- `/force` reports when the current model cannot force a tool (including Claude Opus 5.5 and Sonnet 5.5), and eager todos use a reminder instead of claiming a forced call ([#22468](https://github.com/can1357/oh-my-pi/issues/22468)).
- On Windows, headed managed Chromium (`headed: true`) opens a visible desktop window instead of a hidden one ([#22459](https://github.com/can1357/oh-my-pi/issues/22459))

## [19.4.11] - 2026-12-10

### Breaking Changes

- A `disabledExtensions` list in a project config or a `--config` file now adds to the global list instead of replacing it, so an extension disabled globally stays disabled there unless that layer lists it in `enabledExtensions`; `disabledExtensions: []` still clears it ([#22389](https://github.com/can1357/oh-my-pi/pull/22389) by [@H4vC](https://github.com/H4vC))
- SDK: `cfgDisabledExtensions` is now the read-only effective list; write `cfgDisabledExtensionList` instead ([#22389](https://github.com/can1357/oh-my-pi/pull/22389) by [@H4vC](https://github.com/H4vC))

### Added

- Import Antigravity CLI (`agy`) conversations with `omp --from-agy` or `/resume @agy`: prompts, replies, thinking, tool calls with their results, images, agy's compactions, and the agy model and effort carry over ([#22386](https://github.com/can1357/oh-my-pi/pull/22386), with [#21005](https://github.com/can1357/oh-my-pi/pull/21005) by [@wtfsayo](https://github.com/wtfsayo))
- Caption each tool-calling step in one plain-English line above its usage metrics with `display.stepSummaries`, written by the `tiny` model role from the step's text, tool calls, and results ([#17456](https://github.com/can1357/oh-my-pi/pull/17456) by [@wolfiesch](https://github.com/wolfiesch))
- `enabledExtensions` setting: keeps an extension on even where another config layer disables it, e.g. a project re-enabling a global disable ([#22389](https://github.com/can1357/oh-my-pi/pull/22389) by [@H4vC](https://github.com/H4vC))

### Changed

- `omp update`, auto-update and the update notice install only builds whose signed build manifest verifies against Stencil's release key, taking the file's size and checksum from that manifest; a build without one is refused ([#22420](https://github.com/can1357/oh-my-pi/pull/22420) by [@H4vC](https://github.com/H4vC))
- `omp update --force` no longer downgrades to an older build than the one running ([#22420](https://github.com/can1357/oh-my-pi/pull/22420) by [@H4vC](https://github.com/H4vC))

### Fixed

- `/tree` (entry list and Branches graph), `/rewind` and `/resume` no longer grow one lane or nesting level per rewind: side branches close before the line they left continues at its own depth, and graphs or `/rewind` branch columns wider than the sheet show the ones around the selection with the rest behind `…`
- `/fork` inside Tern during a session's first turn opens the fork in a new pane instead of aborting the turn and forking in place; `/fork pane|window` in a multiplexer no longer launches the fork on a session file that was not written yet
- Local ONNX title models (e.g. LFM2.5 230M) load again instead of failing with `Cannot access 'worker' before initialization` (shown minified as `'l'` in release builds)
- `/extensions` no longer copies a project's `disabledExtensions` into the global config when an item is toggled; an item another config layer disables or re-enables shows why its switch is blocked instead of silently doing nothing ([#22389](https://github.com/can1357/oh-my-pi/pull/22389) by [@H4vC](https://github.com/H4vC))
- Fixed images and charts in Windows Terminal looking squashed and blurry when the profile sets a custom cell width or height (`font.cellWidth` / `font.cellHeight`); `/debug` terminal info shows the cell size images are laid out in ([#22385](https://github.com/can1357/oh-my-pi/pull/22385) by [@nszceta](https://github.com/nszceta)).

## [19.4.10] - 2026-12-09

### Breaking Changes

- The Bash tool no longer accepts `async`. Use `cmd &` to return immediately; `notify` watches output without backgrounding the command. Bash and eval now share a 60-second foreground window, and `async.enabled`, `bash.autoBackground.*`, and `eval.autoBackground.*` have been removed.
- The `bash.reapBackground` setting has been removed. Interactive sessions stop unregistered shell children at session end, even with `nohup`. Non-interactive sessions do not clean up external children or expose `o2ctl services`; work inside the embedded shell still ends with the host.
- Extension widgets and `onTerminalInput` listeners are scoped to a conversation. Register them again in `session_switch` when `/new`, `/resume`, `ctx.newSession`, or `ctx.switchSession` changes conversations. Forks, branches, and cancelled switches keep existing registrations ([#22277](https://github.com/can1357/oh-my-pi/pull/22277) by [@asuffield](https://github.com/asuffield)).

### Added

- Added `task.agentCacheRetentionOverrides` to set `providers.cacheRetention` per spawned agent by exact name (for example `reviewer: short` while the main session stays on `auto`); the entry also covers that agent's cache warming and cold revive, and is not inherited by its own children ([#22154](https://github.com/can1357/oh-my-pi/pull/22154) by [@ZiwayZhao](https://github.com/ZiwayZhao))
- Added `composer.predictionTimeoutMs` (default 15000): how long a composer prediction may take before it is abandoned, for slow providers where the built-in 15 seconds was too short ([#22244](https://github.com/can1357/oh-my-pi/issues/22244), [#22337](https://github.com/can1357/oh-my-pi/pull/22337) by [@thekitaev](https://github.com/thekitaev))
- Import a saved Claude Code conversation into a specific checkout without starting a model turn with `omp session import-claude <transcript.jsonl> --cwd <dir>` ([#22184](https://github.com/can1357/oh-my-pi/pull/22184) by [@redfellow](https://github.com/redfellow)).
- Added the `browser.relayBrowser` setting: `omp browser-relay install` and `chill` act on the browser it names instead of always on Google Chrome, and Helium joins the supported browsers ([#22311](https://github.com/can1357/oh-my-pi/pull/22311) by [@peterrauscher](https://github.com/peterrauscher))
- Added `hindsight.conversationTags` to label synced Hindsight conversations without changing manual memory writes or recall ([#22282](https://github.com/can1357/oh-my-pi/pull/22282) by [@jerviscui](https://github.com/jerviscui)).
- Added `task.maxIdleAgents` to limit how many finished subagents stay in memory. The default is 16; older idle agents are parked and restored when messaged. Set it to `0` to remove the limit.
- RPC sessions emit `advisor_catchup_start` with advisor names and `advisor_catchup_end` when a turn boundary waits for advisor review.
- Enable `dev.perfSampling` (off by default) to capture CPU hotspots and event-loop stalls during agent runs. Use `/perf [days]` to inspect the results, with charts in Tern.
- Background shell commands started with `&`, including `nohup` or `disown`, get job IDs. Use `wait` for completion and new output, or browse and search `proc://` for job status and output streams ([#22315](https://github.com/can1357/oh-my-pi/pull/22315) by [@alphastorm](https://github.com/alphastorm)).
- `tab.waitForText` accepts regular expressions against rendered page or selector text, and `tab.goto` accepts URLs relative to the current page.
- `pi.registerProvider` accepts a `credentials` source for externally refreshed OAuth logins alongside locally stored accounts.
- Set `statusLine.segmentOptions.path.truncate` to `end` to keep the beginning of a shortened path. The default, `start`, still keeps the end ([#22152](https://github.com/can1357/oh-my-pi/pull/22152) by [@ZiwayZhao](https://github.com/ZiwayZhao)).
- `web_search` supports Google Search grounding with a Google AI Ultra login (`google-ai-ultra`).
- `omp collab list --json` reports `inputKind` (`approval`, `ask`, or `dialog`) while the host is waiting for input ([#22028](https://github.com/can1357/oh-my-pi/pull/22028) by [@alphastorm](https://github.com/alphastorm)).
- `generate_image` can use an Antigravity CLI login as a fallback after API-key image providers.
- ACP clients receive live notifications when automatic model retries start and end ([#21955](https://github.com/can1357/oh-my-pi/issues/21955), [#22172](https://github.com/can1357/oh-my-pi/pull/22172) by [@wufei-png](https://github.com/wufei-png)).
- Added `omp spot` to rank and highlight lines in a file or piped input using Stencil Spotlight. Use `--query` to rank for a goal, `--json` for raw scores, and `--name` to label input.
- Added `omp render-system` to inspect the system prompt for a fresh session or pipe it into `omp spot`. It supports print mode, model and template selection, context exclusions, and viewing individual or all tool prompts.
- Added `omp mv --virtual` to transfer sessions, prompt history, and recaps after moving a project directory yourself. Existing sessions at the destination are preserved.

### Changed

- In ask swipe decks, use `↑` or `k` to attach a note to a card, `s` to skip, and `↓` to revisit the previous card without losing its answer. Tern also lets you preview cards by hovering over the navigation dots and jump to them by clicking.
- `/shake` elision and shake or Spotlight compaction now move older thinking blocks to the `local://` spill while preserving recent thinking and blocks the provider replays natively.
- Running Bash and eval jobs show their latest output and elapsed time below the working row. In supported Tern versions, click a row or use `/jobs` to open the jobs sheet; the tray now shows only agents.
- Bash sets `PYTHONUNBUFFERED` only for the Python program it launches, not for other commands or that program’s children. Use `unset PYTHONUNBUFFERED` to disable it.
- `/compact` suggests `spotlight` only for Stencil accounts with confirmed access. Completion can check access once if it is unknown; OMP processes share the result, remembering access until login expires and refusals for six hours.
- Spotlight ranks long inputs without clipping individual lines, rejects requests over 32 MiB before upload, and lets `find` rank filenames beyond its initial shortlist.
- Spotlight groups repeated lines without hiding changed values and shows the full passage on a narrower follow-up, even when switching between `read` and Bash.
- Large arrays and deeply nested values in tool arguments and JSON results now use compact, indexed previews.
- Browser selector waits without an explicit timeout fail sooner when nothing matches. Browser errors identify obstructing elements when applicable and suggest `waitUntil: "domcontentloaded"` when a page never finishes loading.
- `/modelpreset` opens on the active preset and filters as you type ([#22210](https://github.com/can1357/oh-my-pi/issues/22210)).
- `/annotate` on a local file inserts only `path:line — note` entries instead of the full file ([#22158](https://github.com/can1357/oh-my-pi/issues/22158)).
- `/session` counts provider calls even when the provider reports no token usage ([#22200](https://github.com/can1357/oh-my-pi/issues/22200)).
- Mounted tool commands accept `--help` alongside invocation arguments, space-separated boolean values such as `--comments false`, and JSON objects for map parameters ([#22234](https://github.com/can1357/oh-my-pi/issues/22234), [#22307](https://github.com/can1357/oh-my-pi/issues/22307)).
- Mounted extension commands can receive the current shell directory through parameters marked `"x-omp-path": "cwd"` and exempt remote paths from local checks with `"x-omp-path": false` ([#22234](https://github.com/can1357/oh-my-pi/issues/22234)).
- `omp size-bench` runs all models concurrently by default; use `--par` to limit concurrency.
- Prewalk lets the planning model inspect the code before asking for a plan, including on `/prewalk restart` and automatic prewalk runs.

### Fixed

- Fixed extension `mode_changed` handlers getting `busy` from `ctx.sessionModes.set()` when a resumed session restores a saved mode
- Fixed `ctx.sessionModes` being exposed to extension handlers serving an advisor; it is now `undefined` there, as documented for subagents
- Fixed cache warming refreshing too late, or after the entry expired, when a response reported a different cache retention tier than assumed at send ([#22273](https://github.com/can1357/oh-my-pi/issues/22273), [#22356](https://github.com/can1357/oh-my-pi/pull/22356) by [@koeria](https://github.com/koeria))
- Secret placeholders minted earlier in a session keep resolving in tool arguments after `secrets.enabled` is switched off and after `branch`, `fork` or a `/btw` branch, instead of reaching the shell raw, where `$$` expanded to its PID ([#22257](https://github.com/can1357/oh-my-pi/pull/22257) by [@harshaygadekar](https://github.com/harshaygadekar))
- The subagents dock nests subagents under the agent that spawned them, showing each child by its own name and keeping a dim placeholder row for a parent that has already finished ([#22181](https://github.com/can1357/oh-my-pi/pull/22181) by [@Serein-Zhang](https://github.com/Serein-Zhang))
- `omp --restore` and `/restart` no longer fail a workpool worker cut off in its second or later batch with `schema_violation: missing required fields` naming its first batch's items; the restored batch is checked against its own items ([#22352](https://github.com/can1357/oh-my-pi/pull/22352) by [@joswha](https://github.com/joswha))
- A woken subagent that yielded while its own background job still ran, then answered the job's outcome without yielding again, no longer publishes that outdated `yield` as its result: `agent://<id>` keeps its last accepted result ([#22353](https://github.com/can1357/oh-my-pi/pull/22353) by [@joswha](https://github.com/joswha))
- `/skill:` chips whose `SKILL.md` path contains Markdown-sensitive characters such as `@` keep their link and color instead of rendering the path fragment ([#22350](https://github.com/can1357/oh-my-pi/pull/22350) by [@nurseiit](https://github.com/nurseiit))
- A subagent that answers a message or a typed prompt after it has finished, without a new `yield` or final text, no longer shows as failed in the tray and fleet receipts (which offered Retry) while its answer reached the waker; such a turn fails only on an error, an abort, an unanswered tool result or a finalize throw ([#22348](https://github.com/can1357/oh-my-pi/pull/22348) by [@joswha](https://github.com/joswha))
- Fixed background `task` subagents staying marked as running when cancelled before execution or when result finalization fails ([#22205](https://github.com/can1357/oh-my-pi/pull/22205) by [@asuffield](https://github.com/asuffield)).
- Extensions importing `@oh-my-pi/pi-coding-agent/cli-commands` resolve it from a compiled binary: the subpath is now an explicit export, so the bundled registry carries a loader for it ([#22254](https://github.com/can1357/oh-my-pi/issues/22254), [#22279](https://github.com/can1357/oh-my-pi/pull/22279) by [@koeria](https://github.com/koeria))
- Codex and Kiro accounts added after model discovery now participate in load balancing and are eligible for `/ultrafast` when their plan supports it.
- `omp git` AI staging includes imports and callers required by selected changes and stages new files before applying hunks ([#22186](https://github.com/can1357/oh-my-pi/pull/22186) by [@MonsieurBarti](https://github.com/MonsieurBarti)).
- Dropping a video into an `ask` free-text field inserts its path instead of freezing the form.
- Long sessions no longer accumulate memory with each compaction. Older content remains available in the session tree, exports, and history.
- Bash and eval operations that change many files now cap the number and size of diff cards and summarize the remaining changes.
- Turns no longer remain stuck waiting for background work after the last result settles or while an independent `/tan` is running.
- Fixed Windows live dictation failing with `LoadLibrary failed` when the voice activity detector loaded before a cached Whisper model ([#22342](https://github.com/can1357/oh-my-pi/issues/22342)).
- `/tan` no longer creates an assignment todo it cannot complete when the `todo` tool is unavailable.
- The working row now shows advisor review instead of a finished tool and no longer sticks after a cancelled `/skill:` command or disappears after maintenance ([#20313](https://github.com/can1357/oh-my-pi/issues/20313), [#22277](https://github.com/can1357/oh-my-pi/pull/22277) by [@asuffield](https://github.com/asuffield)).
- EPUB, PowerPoint, and Excel conversion preserves numeric-looking text and identifies the archive member containing malformed XML.
- Terminal hyperlinks retain their labels without exposing hidden URLs in session titles or plain-text previews.
- SDK task, Vibe, and extension subagents now use the parent session’s custom storage so their transcripts survive restarts ([#22327](https://github.com/can1357/oh-my-pi/issues/22327)).
- Prewalk no longer loops on read-only tasks and makes the `todo` tool available for planning even when `todo.enabled` is off, until `/new` ([#22247](https://github.com/can1357/oh-my-pi/pull/22247) by [@flyzstu](https://github.com/flyzstu)).
- Streaming replies appear below preceding extension messages, hook messages, file mentions, and IRC cards in the correct order ([#22245](https://github.com/can1357/oh-my-pi/pull/22245) by [@YibaiMeng](https://github.com/YibaiMeng)).
- Detached child processes are no longer reported as leftovers while their background job is still running.
- CPU profiles and `.cpuprofile` summaries redact regular expression sources that could contain secrets.
- Eval preserves printed lines that mix structured values and text, renders repeated prints consistently, and displays more than 16 structured results per cell.
- Session mentions display conversation titles, and `@` completion finds running sessions across projects.
- Failed turns are saved and emit `message_end` even if session bookkeeping fails. ACP and logs distinguish agent failures from provider failures.
- Tern selects the first visible match rather than a hidden duplicate. Browser uploads support file inputs hidden behind styled controls, and `tab.scrollIntoView` reaches elements inside nested scroll containers.
- Browser screenshots handle pages that have not yet rendered a frame. In `tab.run`, `page.screenshot({ path })` saves files on WebKit and cmux and reports unsupported options by name ([#22317](https://github.com/can1357/oh-my-pi/pull/22317) by [@alphastorm](https://github.com/alphastorm)).
- Python programs launched by Bash no longer see OMP’s internal hook module, and relative interpreter paths such as `.venv/bin/python` use the intended virtual environment ([#22309](https://github.com/can1357/oh-my-pi/issues/22309), [#22316](https://github.com/can1357/oh-my-pi/pull/22316) by [@alphastorm](https://github.com/alphastorm)).
- `/login` shows the full, copyable sign-in URL for grouped providers when the dialog has room ([#22303](https://github.com/can1357/oh-my-pi/pull/22303) by [@koeria](https://github.com/koeria)).
- `git worktree add -b` no longer creates a Write card or `/commit` entry for every checked-out file ([#22291](https://github.com/can1357/oh-my-pi/issues/22291)).
- Pressing Enter again on an empty composer no longer cancels a queued message that is already being sent after an interrupt.
- The connection line appears when switching to an agent with a waiting or stalled request, counts SSE keep-alives as pings, and preserves the silence notice when a stream goes quiet after replying.
- Spotlight reports proxy and Cloudflare errors concisely, including the Cloudflare ray ID when available, instead of dumping HTML.
- Debug commands and reports now cover live subagents and advisors, including provider requests and streams, without hanging on unresponsive workers. The raw stream viewer and F5 restart follow the viewed agent.
- Collab guests no longer retain stale retry, compaction, or terminal progress indicators after the host goes idle or they leave the room. Guests with write access can review and approve submitted plans without returning to the terminal ([#22275](https://github.com/can1357/oh-my-pi/pull/22275) by [@asuffield](https://github.com/asuffield), [#22029](https://github.com/can1357/oh-my-pi/pull/22029) by [@alphastorm](https://github.com/alphastorm)).
- Subagent and speculative compaction indicators stop when work finishes. Compaction rows retain their label and elapsed time when you switch focus ([#22274](https://github.com/can1357/oh-my-pi/pull/22274) by [@asuffield](https://github.com/asuffield), [#22204](https://github.com/can1357/oh-my-pi/pull/22204) by [@asuffield](https://github.com/asuffield)).
- Terminal title and progress indicators clear on startup failure and shutdown and reflect main-session work even when a subagent is focused. Menus you open yourself no longer trigger waiting-for-input alerts ([#22276](https://github.com/can1357/oh-my-pi/pull/22276) by [@asuffield](https://github.com/asuffield)).
- Selective commits handle very large files without stack overflows and work in reftable repositories. Old drafts expire once their combined file text exceeds 32 million characters, while the newest draft stays available ([#22238](https://github.com/can1357/oh-my-pi/issues/22238)).
- Named Bash services use the requesting project’s `.env` rather than the project that started the shared daemon. The daemon now honors `OMP_DAEMON_IDLE_GRACE_MS` ([#22264](https://github.com/can1357/oh-my-pi/issues/22264)).
- Cursor native edits can write to internal URLs such as `local://` ([#22146](https://github.com/can1357/oh-my-pi/pull/22146) by [@eggpeat](https://github.com/eggpeat)).
- ACP `session/cancel` sends terminal `failed` updates for open tool calls so client cards stop spinning ([#22194](https://github.com/can1357/oh-my-pi/pull/22194) by [@asuffield](https://github.com/asuffield)).
- Progress indicators clear when MCP connections, model downloads, `/cleanse`, or login stop progressing. Cancelled tool cards and historical or evicted job replays no longer show live animations or timers ([#22202](https://github.com/can1357/oh-my-pi/pull/22202) by [@asuffield](https://github.com/asuffield), [#22201](https://github.com/can1357/oh-my-pi/pull/22201) by [@asuffield](https://github.com/asuffield), [#22206](https://github.com/can1357/oh-my-pi/pull/22206) by [@asuffield](https://github.com/asuffield)).
- Closing OMP no longer interrupts SSH commands another session is running over a shared connection ([#22256](https://github.com/can1357/oh-my-pi/pull/22256) by [@4evy](https://github.com/4evy)).
- Cancelling an automatic retry stops pending and in-flight attempts and clears the retry indicator. One Esc is enough, with confirmation when `input.confirmInterrupt` is enabled. Model fallback runs once quota retries are exhausted ([#22136](https://github.com/can1357/oh-my-pi/pull/22136) by [@dagurval](https://github.com/dagurval)).
- Tools in the same message wait for preceding `local://` writes, so `propose` reviews the plan just written instead of an older version ([#22180](https://github.com/can1357/oh-my-pi/issues/22180)).
- Resuming a session file from a named profile selects that profile and rejects a conflicting `--profile` ([#22120](https://github.com/can1357/oh-my-pi/issues/22120)).
- Custom `SYSTEM.md` content is separated from appended skills, rules, and secret placeholders by a blank line ([#22208](https://github.com/can1357/oh-my-pi/issues/22208)).
- `git://` reads and completions, plus unqualified `issue://`, `pr://`, and `mr://` reads, use the session’s active child checkout ([#22318](https://github.com/can1357/oh-my-pi/pull/22318) by [@alphastorm](https://github.com/alphastorm)).
- Tool approval prompts pause the Bash timeout while you decide and close when the run ends. You can navigate and confirm approval choices while composing a draft; confirming Deny still sends the draft as steering input ([#22214](https://github.com/can1357/oh-my-pi/issues/22214), [#22074](https://github.com/can1357/oh-my-pi/issues/22074), [#22171](https://github.com/can1357/oh-my-pi/pull/22171) by [@koeria](https://github.com/koeria)).
- `/settings` and `/model` update immediately even when the main config file is also listed in `PI_CONFIG_FILES` or `--config` ([#22221](https://github.com/can1357/oh-my-pi/issues/22221)).
- `read` correctly reports login and bot-check pages instead of treating successful HTTP responses as failed fetches ([#22236](https://github.com/can1357/oh-my-pi/issues/22236)).
- `glob` preserves the search path when the separate `pattern` is empty or whitespace-only ([#22232](https://github.com/can1357/oh-my-pi/pull/22232) by [@eggpeat](https://github.com/eggpeat)).
- ACP clients restore saved plain-text user, developer, and custom messages when loading sessions ([#22225](https://github.com/can1357/oh-my-pi/pull/22225) by [@sjawhar](https://github.com/sjawhar)).
- `/loop` waits until the composer is empty rather than replacing an unsent draft ([#22216](https://github.com/can1357/oh-my-pi/pull/22216) by [@Quentin-M](https://github.com/Quentin-M)).
- The status line’s `cache` marker turns cold when the prompt cache expires, even without a `time` segment ([#22211](https://github.com/can1357/oh-my-pi/issues/22211)).
- If an active session transcript is deleted externally, the next save recreates the full transcript ([#22160](https://github.com/can1357/oh-my-pi/pull/22160) by [@itsvedantkumar](https://github.com/itsvedantkumar)).
- Starting or resuming a session no longer hangs on an unresponsive network mount; repository lookup times out after five seconds ([#22147](https://github.com/can1357/oh-my-pi/pull/22147) by [@yigithanyigit](https://github.com/yigithanyigit)).
- Redis session storage lists only its own sessions when its key prefix contains wildcard characters or backslashes ([#22263](https://github.com/can1357/oh-my-pi/pull/22263) by [@sjawhar](https://github.com/sjawhar)).
- `omp size-bench` gives models that reason despite disabled reasoning enough room to answer and marks truncated non-answers as unscored.
- Anthropic remote compaction preserves retained tool results in summaries when an extension adds messages through a `context` hook ([#22308](https://github.com/can1357/oh-my-pi/issues/22308)).
- `edit.autoRepair` no longer overwrites concurrent saves. Auto-repair and magic edits also omit prompt and reply contents from `model_usage.completion` entries ([#22270](https://github.com/can1357/oh-my-pi/pull/22270) by [@asuffield](https://github.com/asuffield)).

## [18.18.0] - 2026-11-07

### Fixed

- Fixed transcript output freezing after provider restarts or switching sessions mid-stream ([#18358](https://github.com/can1357/oh-my-pi/pull/18358) by [@JustasMasiulis](https://github.com/JustasMasiulis))
- Bash tool cards for a command whose leading `cd <dir> &&` / `cd <dir>;` was hoisted into the working directory show that `cd` again above the visualized command, with the separator the model wrote, instead of dropping where it ran
- Bash commands starting with `cd <dir>; ...` now run in `<dir>` as their working directory when it exists, so its direnv environment loads and the directory shows on the tool card ([#18329](https://github.com/can1357/oh-my-pi/pull/18329) by [@harshaygadekar](https://github.com/harshaygadekar))
- Task-file approvals show and keep the checked file target through dispatch, so retargeted symlinks cannot silently substitute another assignment; replaced files require a retry ([#18314](https://github.com/can1357/oh-my-pi/pull/18314) by [@iliaal](https://github.com/iliaal)).
- Subagents receive task instructions with their blank lines, Markdown hard breaks, and table spacing intact, whether given inline or via `taskFile`.
- Hindsight `retain` and `learn` memories are no longer lost when delivery fails or omp exits: they are kept on disk, retried, and delivered by the next session without duplicates ([#18176](https://github.com/can1357/oh-my-pi/pull/18176) by [@alphastorm](https://github.com/alphastorm))
- Fixed the session crashing with `Native shell returned an invalid execution trace` when a bash command assigned a long value containing multi-byte characters such as Chinese text ([#18259](https://github.com/can1357/oh-my-pi/issues/18259))
- `grep -e` and `rg -e` in the bash tool accept patterns that start with `-` (e.g. `grep -e "--canary"`) instead of failing with an unknown-option error.
- The bash execution visualization keeps updating, and saved traces still restore, after a command handles bytes that aren't valid UTF-8 (e.g. `v=$(printf '\377')`)
- On Windows, `grep`, `glob` and isolated subagents no longer flash a console window when they query or start the ovnfs daemon.
- A bash command containing a bare `[` (e.g. `a && [` while still streaming) no longer crashes omp in the Pseudo shell visualization ([#18320](https://github.com/can1357/oh-my-pi/issues/18320))
- Fixed a prompt that mentions an internal-scheme URL with `@` (e.g. `@local://x`, `@vault://x`) aborting the run with "uses internal scheme ... not as a filesystem path"; such a mention is now left as plain text ([#16071](https://github.com/can1357/oh-my-pi/issues/16071))
- Fixed MCP OAuth login and token refresh failing with `JSON Parse error: Unexpected identifier "access_token"` against GitHub's token endpoint ([#18292](https://github.com/can1357/oh-my-pi/issues/18292))
- MCP OAuth requests tokens for the MCP server's own resource (from its protected-resource metadata) instead of a different `resource` advertised by the authorization server, fixing `401 invalid_token` after `/mcp reauth` on servers such as Firecrawl's hosted MCP ([#18315](https://github.com/can1357/oh-my-pi/issues/18315))
- Concurrent subagent MCP calls now grant newly loaded tools to the session that made each call, even when providers reuse call IDs. ([#18324](https://github.com/can1357/oh-my-pi/pull/18324) by [@eggpeat](https://github.com/eggpeat))
- LSP document symbols now show identifier lines, so those lines work with references, definition, and rename ([#18257](https://github.com/can1357/oh-my-pi/issues/18257)).
- Subagents on worker threads no longer fail with `Cannot send … instance across threads` when their model comes from an extension-registered provider with its own `streamSimple` ([#18310](https://github.com/can1357/oh-my-pi/pull/18310) by [@Dangerboi](https://github.com/Dangerboi))
- ⌘V in terminals with kitty enhanced paste (OSC 5522, e.g. Ghostty 1.4) now attaches macOS TIFF screenshots instead of reporting "Clipboard paste has no supported text or image data" ([#17696](https://github.com/can1357/oh-my-pi/issues/17696), [#18203](https://github.com/can1357/oh-my-pi/pull/18203) by [@roboomp](https://github.com/roboomp))
- Disabling `display.shellVisualization` now omits bash execution traces from tool updates and saved sessions, including in ACP ([#18267](https://github.com/can1357/oh-my-pi/issues/18267)).
- `/quit` and `/exit` no longer wait several seconds for an unresponsive OTLP telemetry collector ([#18255](https://github.com/can1357/oh-my-pi/issues/18255)).
- Cancelling a Python eval cell right as it starts now stops the cell cleanly instead of letting it run and killing the kernel ([#18242](https://github.com/can1357/oh-my-pi/pull/18242) by [@eggpeat](https://github.com/eggpeat))
- Browser `open` now returns the same tab with a recovery notice when Chrome detaches the relay during navigation and omp successfully reattaches, instead of failing the open and closing newly opened tabs ([#18252](https://github.com/can1357/oh-my-pi/pull/18252) by [@will-bogusz](https://github.com/will-bogusz))
- `tab.errors()` keeps the fields of plain-object and other non-Error rejections, bounded like console arguments, instead of reporting only `Object` ([#16959](https://github.com/can1357/oh-my-pi/issues/16959)) ([#18251](https://github.com/can1357/oh-my-pi/pull/18251) by [@Alex-Wengg](https://github.com/Alex-Wengg))
- An extension provider with `authHeader: true` keeps its cached `fetchDynamicModels` catalog when `omp models refresh` fails, instead of showing 0 models until the next successful forced refresh ([#18227](https://github.com/can1357/oh-my-pi/issues/18227))
- A session whose request carries no titleable text of its own — an attached `@brief.md`, a greeting, a bare number — is now named once from the assistant's reading of it, instead of staying untitled until the next message that happens to be titleable (which, for an agent launched from one brief and left to run, never came) ([#18238](https://github.com/can1357/oh-my-pi/pull/18238) by [@sjawhar](https://github.com/sjawhar))
- Prewalk no longer hands a subagent to its cheap model when the subagent messages its parent or another agent (`write agent://…`) before its first file edit ([#18322](https://github.com/can1357/oh-my-pi/pull/18322) by [@1vivy](https://github.com/1vivy))

## [18.17.0] - 2026-11-06

### Added

- Bash commands, foreground and background, now show a live execution visualization in Raw or Python-like Pseudo view, with variable values and replay history; disable with `display.shellVisualization` (default on).
- `grep` and `glob` inside an ovnfs checkout ask the ovnfs daemon to search the checkout in-process, avoiding per-file mount round trips; the daemon and its mount come from `ovnfs --json status` when the ovnfs binary is found. They fall back to the native search when the daemon is unavailable or rejects the request, and cancelling the tool cancels the daemon's search. ovnfs with admin protocol 5 is required.
- Added `skills.manualSkills` glob patterns to hide skills from the model catalog while keeping them manually invocable ([#18114](https://github.com/can1357/oh-my-pi/pull/18114) by [@Shadorain](https://github.com/Shadorain))
- Added Keenable web search (`web/keenable`), using `KEENABLE_API_KEY` or a stored `keenable` credential, or a keyless public endpoint when explicitly selected ([#17953](https://github.com/can1357/oh-my-pi/pull/17953) by [@KGKallasmaa](https://github.com/KGKallasmaa))
- `web_search` results list failed providers with reason and status code in `details.failures` ([#18124](https://github.com/can1357/oh-my-pi/pull/18124) by [@will-bogusz](https://github.com/will-bogusz))
- Added opt-in background auto-update (`update.auto`, offered in setup) that installs new releases via your install method and runs them next launch; skipped on Nix, source checkouts, and Tern.
- `omp update` refuses to run while another update (including auto-update) is installing.
- Added `none` to `edit.mode` (and `PI_EDIT_VARIANT`) to remove the `edit` tool; `bash` stays available even if `bash.enabled` is off.
- Added default-off `providers.openaiResponsesWebsockets` to use WebSockets for supported standard Responses models ([#17354](https://github.com/can1357/oh-my-pi/pull/17354) by [@TatsukiMeng](https://github.com/TatsukiMeng))
- Pinned sessions show a pin beside their title; `/unpin [session id]` unpins a session ([#17848](https://github.com/can1357/oh-my-pi/pull/17848) by [@SuperUserA](https://github.com/SuperUserA))
- Extensions can draw tool calls and `message`/`event` blocks full, compact, or hidden via `pi.registerTranscriptPresenter()`, and redraw with `ctx.ui.refreshTranscript(ids)`; enable with `extensionRenderers.transcriptPresenters` (default off) ([#17960](https://github.com/can1357/oh-my-pi/pull/17960) by [@materemias](https://github.com/materemias)) ([#17997](https://github.com/can1357/oh-my-pi/pull/17997) by [@materemias](https://github.com/materemias))
- Consecutive compact transcript blocks render as tight rows without blank gaps; extension renderers opt in via `isTranscriptBlockCompact()` ([#17997](https://github.com/can1357/oh-my-pi/pull/17997) by [@materemias](https://github.com/materemias))
- Added a fullscreen link browser for links in scrollback: press Alt+O again (or Page Up) while link tags are shown ([#16476](https://github.com/can1357/oh-my-pi/pull/16476) by [@materemias](https://github.com/materemias))
- Added a `cache` status-line segment (`full`/`nerd` presets) showing whether the next message hits the prompt cache; Tern and `/session` show why not and how much is resent ([#12677](https://github.com/can1357/oh-my-pi/issues/12677)) ([#17496](https://github.com/can1357/oh-my-pi/pull/17496) by [@will-bogusz](https://github.com/will-bogusz))
- `^` model tags accept a `:level` suffix (e.g. `^openai-codex/gpt-6-astra:high`) to set the subagent's effort (overriding `task.maxEffort`), with completion of each model's supported levels ([#17574](https://github.com/can1357/oh-my-pi/pull/17574) by [@a-glapinski](https://github.com/a-glapinski))
- Added the `chillax` magic keyword for brief, lowest-effort thinking on supported models; configure via `magicKeywords.chillax`
- Added `tui.colorfulMarkdown` (on by default): replies color headings by level, bold and italic text, inline code and table headers from the theme's palette; turn it off for the previous single heading color and plain bold/italic
- Added `tui.motion` (`full`/`reduced`/`none`), `tui.spinnerInterval` (`0` = static) and `tui.maxFps` to control animation and repaint rate, also via `--motion`/`--spinner-interval`/`--max-fps` and `PI_MOTION`/`PI_SPINNER_INTERVAL`/`PI_MAX_FPS`; an explicit `tui.spinnerInterval` beats `tui.motion`, and keystroke echo keeps 30 fps ([#14240](https://github.com/can1357/oh-my-pi/pull/14240) by [@mccraigmccraig](https://github.com/mccraigmccraig))
- Added `omp zsh`, `omp bash` and `omp sh` to run omp's built-in shell engine directly, passing all arguments through and exiting with the shell's status.
- `omp zsh`/`omp bash` keep shell history in your `$HISTFILE`, compatible with real zsh, including `!` expansion, `fc` and `history`.
- `omp zsh` runs interactively like zsh (line editor, `bindkey`, completion, job control, prompt hooks, common modules), so oh-my-zsh and powerlevel10k configs start.
- RPC `bash` results report truncated output via `elidedBytes`/`elidedLines` and `columnTruncated*`/`columnMax` fields, decoded by the Go, Python and Rust SDKs ([#17957](https://github.com/can1357/oh-my-pi/pull/17957) by [@H4vC](https://github.com/H4vC))
- Added `pi.getShortcutConflict(chord)` so extensions can check whether a key chord is free or who holds it ([#17961](https://github.com/can1357/oh-my-pi/pull/17961) by [@materemias](https://github.com/materemias))
- Exported `unwrapHashlineHeaderPath` from `@oh-my-pi/pi-coding-agent` to turn a `[path#TAG]` target into its plain path ([#17961](https://github.com/can1357/oh-my-pi/pull/17961) by [@materemias](https://github.com/materemias))
- `devin-cli` login imports Devin CLI credentials, so the `devin` provider no longer requires `DEVIN_API_KEY` ([#13637](https://github.com/can1357/oh-my-pi/pull/13637) by [@pavel-kalmykov](https://github.com/pavel-kalmykov))
- `devin-windsurf` login authenticates the `devin` provider with an existing Windsurf Enterprise account ([#13288](https://github.com/can1357/oh-my-pi/pull/13288) by [@pavel-kalmykov](https://github.com/pavel-kalmykov))

### Changed

- ovnfs turns on by itself when its binary is found (`ovnfs.path`, else `ovnfs` on PATH): agents get the separate-checkout guidance, and isolated subagents use ovnfs checkouts when `isolation.backend` is `auto`
- Text Verbosity now defaults to low and applies to Codex too, matching the official Codex client: shorter answers that finish sooner; set `textVerbosity` to `medium` for the old length
- A cost cap set on the main thread now applies to running subagents immediately
- RPC wire protocol and task streaming have lower serialization overhead
- Local Whisper speech-to-text, Parakeet/Nemotron speech, and the local tiny model install their runtimes on first use, shrinking installs; first use needs network access
- `wait` with nothing new returns after 5s (backing off to 5m over repeated idle waits) instead of blocking up to 30 minutes, and nudges the agent toward other work
- `wait` returns jobs finishing within 1.5s of each other in one result
- Broadcasts and progress notes no longer cut short `wait` or interrupt bash/eval; a direct message still ends a wait and delivers every queued message
- `wait` for a reply gives up after 5 minutes (was 30) and returns at once if the other agent is waiting on the user
- In Tern, streamed assistant text and thinking are sent unpaced, cutting omp's CPU use; other terminals keep the smooth reveal
- Source-checkout sessions start faster; existing build stamps remain readable
- The agent's `bash` tool never touches your shell history or completion, and its `zsh -i`/`bash -i` skip `.zshrc`/`.bashrc`
- Embedded Bash follows Bash 5.3 semantics and preserves supported aliases
- CLI flags, session-only settings writes, and SDK overrides now outrank a setting's env var (`PI_MOTION=none omp --motion full` uses full motion); env vars still outrank settings files
- JS and Python tool aborts now report the original abort reason
- Many concurrent subagents now run in worker threads so they don't slow the TUI; new `task.workerThreads` caps workers (default 4; `0` keeps all on the main thread)
- Interactive startup reaches the first frame ~75ms sooner when skills are listed in the system prompt
- "What's New" release notes now appear just after the first frame; quitting before it keeps them for the next start
- Subagents can no longer broadcast (`write agent://all` fails, pointing to a direct `agent://<id>` message) and are no longer told to announce shared-file edits; the main agent can still broadcast
- Factory Droid Gemini 4 Argon sessions keep earlier turns intact across save and reload, with correct image clamping ([#17861](https://github.com/can1357/oh-my-pi/pull/17861) by [@will-bogusz](https://github.com/will-bogusz))

### Fixed

- On macOS, the browser tool's headless Chromium keeps background tabs at normal CPU priority, so on a busy machine `tab.traceStart()`, opening a second tab, and other calls into background tabs no longer stall or time out
- Subagents loading MCP tools (such as Kata's `load_*`) no longer change the main session's tools or system prompt
- Mounting an MCP tool mid-session on prefix-bound models no longer changes the eval tool description, and the mount notice now reaches the model
- Worker-thread subagents are faster: switching views on long transcripts no longer lags, `wait` no longer streams full transcripts, and they stall less on a busy main thread
- Streaming a large batch `task` call no longer slows quadratically (about 80 ms → 2 ms for a 200 KB call)
- `computer` from Eval now uses `zoom` for legible close-ups instead of cropping the downscaled screenshot ([#18158](https://github.com/can1357/oh-my-pi/pull/18158) by [@will-bogusz](https://github.com/will-bogusz))
- Python eval `@tool` definitions with type annotations now register on Python 3.9 ([#18143](https://github.com/can1357/oh-my-pi/pull/18143) by [@Winston-Hsiao](https://github.com/Winston-Hsiao))
- `read` of an SEC EDGAR filing document or folder returns that document, not the company profile ([#18150](https://github.com/can1357/oh-my-pi/pull/18150) by [@will-bogusz](https://github.com/will-bogusz))
- `read` of a Read the Docs page no longer returns another repository's linked file ([#18162](https://github.com/can1357/oh-my-pi/pull/18162) by [@will-bogusz](https://github.com/will-bogusz))
- A browser click beside a direct `tab.waitForDownload()` now errors with a `tab.run` suggestion that actually catches the download ([#17615](https://github.com/can1357/oh-my-pi/issues/17615)) ([#18155](https://github.com/can1357/oh-my-pi/pull/18155) by [@will-bogusz](https://github.com/will-bogusz))
- Browser `open({ viewport })` now sizes relay tabs, `app.cdp_url`/`app.path` browsers, and headed Chromium on first open ([#18160](https://github.com/can1357/oh-my-pi/pull/18160) by [@will-bogusz](https://github.com/will-bogusz))
- Discarded empty, reasoning-only, or length-stop turns still count billed usage in session totals and `omp stats` ([#18178](https://github.com/can1357/oh-my-pi/issues/18178))
- `/extensions` shows the active `~/.agents` skill when a higher-priority `~/.claude` copy is not opted in ([#18190](https://github.com/can1357/oh-my-pi/issues/18190))
- Tool results whose `details` contain a throwing getter no longer silently stop all later session saves ([#18134](https://github.com/can1357/oh-my-pi/pull/18134) by [@MonsieurBarti](https://github.com/MonsieurBarti))
- `write` to a new `ssh://` file no longer fails when the content ends with a `read` truncation notice ([#18154](https://github.com/can1357/oh-my-pi/pull/18154) by [@will-bogusz](https://github.com/will-bogusz))
- `find` returns verified hits as partial results when its 20 s budget runs out instead of failing ([#14809](https://github.com/can1357/oh-my-pi/issues/14809)) ([#18161](https://github.com/can1357/oh-my-pi/pull/18161) by [@will-bogusz](https://github.com/will-bogusz))
- Background bash completion notices name the command, so parallel jobs are distinguishable ([#12607](https://github.com/can1357/oh-my-pi/issues/12607)) ([#18166](https://github.com/can1357/oh-my-pi/pull/18166) by [@will-bogusz](https://github.com/will-bogusz))
- LSP results stay current for open files edited outside OMP, and files unused for 5 minutes are closed in the language server ([#18153](https://github.com/can1357/oh-my-pi/pull/18153) by [@will-bogusz](https://github.com/will-bogusz))
- Markdown edits no longer falsely warn that valid text (e.g. `| a |||`) fails to parse ([#18151](https://github.com/can1357/oh-my-pi/pull/18151) by [@will-bogusz](https://github.com/will-bogusz))
- Bash arguments like `"skill:// external command"` reach external commands as written instead of failing with exit 126 ([#18163](https://github.com/can1357/oh-my-pi/pull/18163) by [@will-bogusz](https://github.com/will-bogusz))
- Thin tool images are padded to the vision model's minimum size instead of causing a 400 ([#18081](https://github.com/can1357/oh-my-pi/issues/18081))
- JSON query truncation notices report the 50KB read budget instead of the bytes shown ([#18022](https://github.com/can1357/oh-my-pi/pull/18022) by [@eggpeat](https://github.com/eggpeat))
- Extension links, renderers, and `ctx.ui.getLinkClicksAvailable()` now work on every launch, not only the first after an edit ([#18116](https://github.com/can1357/oh-my-pi/pull/18116) by [@materemias](https://github.com/materemias))
- Multi-line AST Grep captures show on one `meta:` row instead of splitting across rows ([#18105](https://github.com/can1357/oh-my-pi/pull/18105) by [@JustasMasiulis](https://github.com/JustasMasiulis))
- Extension shortcuts now match regardless of modifier order or spelling: reserved chords stay ignored and the last-loaded duplicate wins ([#17961](https://github.com/can1357/oh-my-pi/pull/17961) by [@materemias](https://github.com/materemias))
- Building from source works again ([#18074](https://github.com/can1357/oh-my-pi/pull/18074) by [@Maziar123](https://github.com/Maziar123))
- `.`/`c` continue no longer reports "Nothing to resume" after `/handoff`, compaction, or a `/skill:`-started session
- `omp bash` and `omp sh` show a prompt when `PS1` is unset
- `display.cacheMissMarker` now flags turns that re-send most of the conversation (e.g. after an idle gap), even when the system prompt block was cached
- A running session keeps its setting values when `config.yml` gains a value its omp version doesn't know, preserving tools and prompt cache
- Forcing a queued message with Enter now reliably resumes the agent
- Interrupting a Python eval cell blocked on top-level `await` cancels the cell and keeps the kernel and variables ([#18115](https://github.com/can1357/oh-my-pi/pull/18115) by [@Winston-Hsiao](https://github.com/Winston-Hsiao))
- Apostrophes in slash-command and prompt-template arguments (e.g. `/fix the user's login bug`) now reach `$ARGUMENTS` and `$1`, `$2`, … intact ([#18008](https://github.com/can1357/oh-my-pi/issues/18008))
- Bash output: middle truncation no longer splits lines and reports accurate line ranges; silent success returns `(no output, exit code 0)` ([#17957](https://github.com/can1357/oh-my-pi/pull/17957) by [@H4vC](https://github.com/H4vC))
- A new session's first frame always shows your configured default model and thinking level, not one from another session or folder
- System-prompt skill listings show the compressed routing hint instead of a truncated description when it fits 160 characters; previously skipped skills are recompressed
- Skill descriptions stop triggering background model requests once the session-tree cost cap is reached, and their spend counts toward the cap ([#18016](https://github.com/can1357/oh-my-pi/issues/18016))
- The idle recap survives resume, restart, and transcript rebuilds, staying at the end until the conversation moves on ([#18113](https://github.com/can1357/oh-my-pi/pull/18113) by [@materemias](https://github.com/materemias))
- Chat sessions on a `web` (or other model-kind) role model no longer fall back to `web/*` search providers and fail with `Unhandled API in mapOptionsForApi: web-search` ([#18056](https://github.com/can1357/oh-my-pi/pull/18056) by [@haesol-shin](https://github.com/haesol-shin))
- Grouped `read` rows naming a URL link the whole URL, not just its last path segment ([#18071](https://github.com/can1357/oh-my-pi/pull/18071) by [@iacore](https://github.com/iacore))
- A second `ask` note on a later single-select question no longer replaces the previous question's note ([#17979](https://github.com/can1357/oh-my-pi/issues/17979))
- The first run of a compiled binary after install or upgrade no longer fails `omp --smoke-test` with `SubagentCodeChangedError` or keeps subagents on the main thread ([#18060](https://github.com/can1357/oh-my-pi/issues/18060))
- Retrying an aborted turn keeps the unsent composer draft ([#17977](https://github.com/can1357/oh-my-pi/pull/17977) by [@Shadorain](https://github.com/Shadorain))
- The `tts` tool uses Grok Voice again instead of silently falling back to Kokoro, and sends `language` to xAI (auto-detected if omitted) ([#17992](https://github.com/can1357/oh-my-pi/pull/17992) by [@Mirceone](https://github.com/Mirceone))
- Windows bash output on non-UTF-8 code pages (CJK) no longer turns into mojibake after one invalid byte; the byte shows as `�` ([#17947](https://github.com/can1357/oh-my-pi/pull/17947) by [@H4vC](https://github.com/H4vC))
- Hindsight no longer silently drops the last mental model (often `User Preferences`) from the prompt when over the render budget ([#17548](https://github.com/can1357/oh-my-pi/issues/17548), [#17955](https://github.com/can1357/oh-my-pi/pull/17955) by [@harshaygadekar](https://github.com/harshaygadekar))
- Subagents woken by IRC, restored, revived, or rerun by a workpool keep their `task.softRequestBudget` guard; it and `task.agentSoftRequestBudget` resolve by agent name (e.g. `scout`), not task ID ([#17988](https://github.com/can1357/oh-my-pi/pull/17988) by [@sinhduc01](https://github.com/sinhduc01), [#18121](https://github.com/can1357/oh-my-pi/pull/18121) by [@eggpeat](https://github.com/eggpeat))
- A focused subagent's `blocked` indicator follows its own approval mode, tool policies, and grants instead of the main session's
- Bash tool: `exec >file`, `exec 2>/dev/null`, or `exec <file` no longer redirects later commands in the session
- Bash tool: an `EXIT` trap fires once at the end of its command, not after every later command
- Bash tool: late output from a background job (`(sleep 1; echo late) &`) no longer appears in a later command's output
- Bash tool: `env -i` no longer passes non-shell-name variables (`A-B=1`), and `X=v env -i`/`X=v env -u X` no longer pass an exported outer `X`
- Bash tool: `xargs` reports a signal-killed command like GNU xargs: `xargs: CMD: terminated by signal N`, stopping with status 125
- macOS: starting a bash tool session no longer briefly sets umask to 022, which could give new files wrong permissions
- Bash tool: a shebang-less executable script run in the background from a FIFO (`./script < fifo &`) runs as bash instead of failing with `Exec format error`
- Subagents no longer hang in an async Python `@tool` call waiting on an `asyncio.Lock` held by another subagent's call
- Cancelling a subagent mid-call cancels its async Python `@tool` coroutine, releasing locks, and reports `Python tool request was cancelled`
- Agent Hub no longer shows a previous session's subagents after creating or switching sessions
- `ast_grep` and `ast_edit` detect languages for uppercase file extensions
- snapcompact no longer treats incompatible older archives as reductions
- `computer` window lookup and app opening work for app IDs, paths, and `~` paths, and survive Wayland permission timeouts
- Embedded headless Chrome no longer outlives its host process, and `computer`/browser lifecycle works in SDK embeddings and local test runs
- Out-of-credit provider errors now fail immediately instead of retrying for long periods; Retry works promptly once the account is funded.
- DeepSeek-style `*** End` and `*** End Patch` markers are no longer written into files or truncate later edits
- Composer prediction ghost text no longer vanishes when advisor messages arrive

## [18.16.0] - 2026-11-02

### Added

- With the Hindsight memory backend, `retain` and `learn` can now store a memory with `scope: "global"` so every project recalls it. It is opt-in through the new `hindsight.globalScope` setting (off by default) and needs `global` or `per-project-tagged` scoping ([#17706](https://github.com/can1357/oh-my-pi/pull/17706) by [@alphastorm](https://github.com/alphastorm), from [#15030](https://github.com/can1357/oh-my-pi/pull/15030) by [@kithawk](https://github.com/kithawk)).
- Added `btw.inject` (off by default; `/settings` → Interaction → "/btw Steering Inject"): when you ask `/btw` for a steering prompt, it drafts one in an `<inject>` block shown behind a pink rail, and `Alt+I` (`app.btw.inject`) sends it to the main session (as a steer while the agent runs, else as a new turn) from the inline answer or the BTW history sheet, once per answer from the current run. Once sent, the block turns green with `➤` on each line and "Injected into main session" below it; if the main session drops or refuses the send, the block turns back to pending and the same key retries ([#17618](https://github.com/can1357/oh-my-pi/pull/17618) by [@apullin](https://github.com/apullin))
- With OTLP metrics export configured (`OTEL_EXPORTER_OTLP_METRICS_ENDPOINT`), composer predictions export content-free `omp.composer.prediction.*` metrics by serving model: requests by outcome (offered, skipped, stale, cancelled, timeout, error) with their duration, predictions shown (counted on the first frame that paints them), shown predictions by whether they were accepted with Tab or Right, and the time from first display to acceptance ([#17739](https://github.com/can1357/oh-my-pi/pull/17739) by [@wolfiesch](https://github.com/wolfiesch))
- Bash results the output minimizer rewrote now keep which filter ran and the bytes before and after in the session, and the bash card shows them (`Minimized: git 120.4KB → 3.2KB`) ([#16586](https://github.com/can1357/oh-my-pi/pull/16586) by [@will-bogusz](https://github.com/will-bogusz))
- Eval completion handles expose `attempts` (JS `await handle.attempts()`, Python `handle.attempts`): each fallback candidate tried, in order, with the model, the reasoning effort sent, its outcome, and the error when it failed ([#17782](https://github.com/can1357/oh-my-pi/pull/17782) by [@xiangnan0811](https://github.com/xiangnan0811))
- Added `composer.predictionAlternatives` (off by default; `/settings` → Interaction → "Prediction Alternatives", listed while Composer Predictions is on): the same single prediction request returns up to four different next messages, most likely first. Type a few letters to get ghost text for the first one that matches; after inserting one, press Tab again to pick another from a list. Prediction metrics carry how many alternatives were offered (`omp.composer.prediction.choices`), and an accepted prediction now resolves when it retires, with the rank of the alternative inserted last (`omp.composer.prediction.rank`) ([#17796](https://github.com/can1357/oh-my-pi/pull/17796) by [@wolfiesch](https://github.com/wolfiesch))
- `/review` and `/annotate code-review` work from a folder of checkouts: `/review owner/repo#123` reviews a GitHub PR from anywhere; `/review ./repo [#123 | !7] [focus]` reviews in that checkout (`#N` a GitHub PR, `!N` a GitLab MR); and outside any repository, the local and open-PR menu choices ask which child repository to use

### Changed

- Closing the terminal on an interactive session (`SIGHUP`) now detaches the TUI instead of exiting: the draft is saved for `--resume`, and the session, its background jobs, and its attach endpoint keep serving, while `Ctrl+C`, `Ctrl+D` and `/exit` still shut it down
- `/resume` and `omp --resume` open at once on your titled sessions (read from `~/.omp/agent/history.db`), then fill in prompts, status, and untitled sessions when the full scan finishes; the first scan saves older sessions' titles too, so later opens list them right away
- With `symbolPreset: ascii`, status glyphs are three columns wide (`[+]`, `[-]`, `[#]`, `[ ]`) and status spinners animate as `[|] [/] [-] [\]` ([#17732](https://github.com/can1357/oh-my-pi/pull/17732) by [@JustasMasiulis](https://github.com/JustasMasiulis))
- The subagent HUD marks each running agent with the running status glyph instead of a dot ([#17732](https://github.com/can1357/oh-my-pi/pull/17732) by [@JustasMasiulis](https://github.com/JustasMasiulis))

### Fixed

- Browser: `browser.close({ all: true })` from a subagent no longer closes its parent's tabs; it releases only the calling agent's tabs. Tabs now belong to the agent that opened them rather than its conversation id, so after `/new`, `/resume`, fork, or branch they are still frozen, idle-closed, released by close-all, and closed when the session ends instead of leaking ([#15975](https://github.com/can1357/oh-my-pi/issues/15975), [#16133](https://github.com/can1357/oh-my-pi/pull/16133) by [@harshaygadekar](https://github.com/harshaygadekar))
- `lsp request` now sends `payload: "null"` as JSON null instead of substituting auto-built document params ([#17715](https://github.com/can1357/oh-my-pi/issues/17715)).
- A prompt rejected before a turn starts because its model or credential is missing returns to the editor for retry; `.`/`c` on an empty conversation reports that there is nothing to resume ([#17828](https://github.com/can1357/oh-my-pi/issues/17828)).
- Factory Droid requests keep attached images and snapcompact system-prompt frames when tools carry large runtime state ([#17819](https://github.com/can1357/oh-my-pi/issues/17819)).
- `pr://<n>`, `issue://<n>`, and repo-less `github` tool calls in a checkout whose `upstream` remote is not the fork parent of `origin` now resolve to `origin` instead of the upstream project; `gh repo set-default` still wins
- `omp -p` text mode now prints each automatic retry with its error (for example "Couldn't reach api.anthropic.com … check your network") instead of showing only `Working...` while a turn retries ([#17529](https://github.com/can1357/oh-my-pi/pull/17529) by [@Mannan-Goyal](https://github.com/Mannan-Goyal))
- `omp --export` and `/export` no longer fail with `Error: Out of memory` on large sessions with subagent transcripts, and use far less memory: the HTML is now streamed to disk instead of built as one string ([#17741](https://github.com/can1357/oh-my-pi/issues/17741))
- A native `security_scan` with `async.enabled` on (the default) now waits for its background `security-reviewer` workers and publishes their findings, instead of ending `partial` with 0 findings and "The scan session ended without publishing a canonical result" ([#17788](https://github.com/can1357/oh-my-pi/issues/17788))
- Browser (Chrome tabs): a click or drag cancelled before its final release now releases off-page instead of completing on its target, and the page sees no click from it (not even on the document root), a timed-out key combo sends no further key, and a call or run cut off mid-gesture releases the mouse button or keys it held instead of leaving them down in the tab. Input already dispatched to Chrome, including a target release, cannot be recalled and may still take effect after timeout ([#17778](https://github.com/can1357/oh-my-pi/pull/17778) by [@will-bogusz](https://github.com/will-bogusz))
- Relay mode: `tab.waitForSelector`, `tab.evaluate` and `tab.goto` no longer fail after 20 s when the page or server takes longer; like on a launched Chrome they now run to the call's own timeout, up to omp's 60 s protocol timeout, and a command Chrome never answers names itself and its tab ([#17778](https://github.com/can1357/oh-my-pi/pull/17778) by [@will-bogusz](https://github.com/will-bogusz))
- Fixed browser `tab.click(selector, { button, count })` and `frame.click` ignoring their options and left-clicking once, so a right-click meant to open a context menu clicked the element instead; cmux tabs refuse buttons and counts they cannot press ([#17767](https://github.com/can1357/oh-my-pi/pull/17767) by [@will-bogusz](https://github.com/will-bogusz))
- Browser `fill` in Chrome no longer sometimes puts the new text in front of a Slate editor's old text when the machine is busy, and refuses a rich-text editor whose focus moves to a wrapper or the page instead of reporting success ([#17742](https://github.com/can1357/oh-my-pi/pull/17742) by [@will-bogusz](https://github.com/will-bogusz))
- Fixed a browser relay call working in a cross-site frame (an embedded sign-in form, say) failing with a bare `Target closed` when Chrome detached omp from the tab; it now says Chrome detached omp and whether the tab was reattached, as a call in the page itself does ([#17768](https://github.com/can1357/oh-my-pi/pull/17768) by [@will-bogusz](https://github.com/will-bogusz))
- Browser tabs omp opens with `persist: true` in your Chrome through the relay now stay open when the session ends (an `omp -p` run exits, a subagent finishes), so a page left for you is still there; other tabs omp opened still close, and an explicit close racing session cleanup still closes its page ([#17751](https://github.com/can1357/oh-my-pi/pull/17751) by [@will-bogusz](https://github.com/will-bogusz))
- Fixed keys you type in another app going into a page on macOS when omp's click in a relay tab opened a new tab or popup ([#16284](https://github.com/can1357/oh-my-pi/pull/16284) by [@will-bogusz](https://github.com/will-bogusz))
- Parked subagents keep their `xd://` device mounts when woken after omp restarts, so they no longer lose their earlier Claude thinking ([#17746](https://github.com/can1357/oh-my-pi/pull/17746) by [@will-bogusz](https://github.com/will-bogusz))
- Fixed cancelling `%pip` in Python eval leaving the installer process behind in Linux containers and chroots without a usable `/proc` ([#16552](https://github.com/can1357/oh-my-pi/pull/16552) by [@will-bogusz](https://github.com/will-bogusz))
- Fixed numbered `read` pages of files with very long lines ending after a few KB: a line cut to `tools.outputMaxColumns` now counts the width shown, not its full length, against the page size, so paging no longer stops before such a line or refuses to step past it. When the first cut line is larger than a `:raw` read returns, the cut notice names that byte cap, and a multi-range read that the page size stops partway through a range says where to continue ([#16595](https://github.com/can1357/oh-my-pi/pull/16595) by [@will-bogusz](https://github.com/will-bogusz))
- Fixed `write` accepting the output of a `read` whose long lines were cut to `tools.outputMaxColumns` and overwriting the file with the cut lines; it now refuses it as an incomplete read, as it does for other truncated reads ([#16595](https://github.com/can1357/oh-my-pi/pull/16595) by [@will-bogusz](https://github.com/will-bogusz))
- Fixed a session resumed, or a parked subagent woken, on a later day resending its first message with that day's date, which made Claude drop all of its earlier thinking and missed the prompt cache; earlier messages now keep the date they were sent with ([#15343](https://github.com/can1357/oh-my-pi/issues/15343)) ([#17622](https://github.com/can1357/oh-my-pi/pull/17622) by [@will-bogusz](https://github.com/will-bogusz))
- `models.yml` accepts `tokenizer: cl100k` on a custom model or override ([#17607](https://github.com/can1357/oh-my-pi/pull/17607) by [@will-bogusz](https://github.com/will-bogusz))
- Claude no longer receives the reasoning kept in a snapcompact archive whose summary an extension wrote without the reasoning legend, with or without image input, and reads that summary's own words instead of a generic one ([#17745](https://github.com/can1357/oh-my-pi/pull/17745) by [@will-bogusz](https://github.com/will-bogusz))
- Fixed `~/.omp/agent/agent.db` getting corrupted (wiping stored logins) on Linux when grep, `read`, the bash tool, extensions or eval read it while omp has it open; `write` and `tts` now refuse to overwrite a database omp holds open ([#15586](https://github.com/can1357/oh-my-pi/issues/15586))

## [18.15.0] - 2026-11-01

### Added

- Long or multi-step background shell commands get a one-line caption saying what they do and when they end, written once per job by the `widget` model role when the job, after running 15 seconds, is shown in a live widget or listed by `/jobs full`; the jobs sheet and `/jobs full` show it under the job's purpose. It follows the Live Job Widgets setting (`async.widgets`), and `CreateAgentSessionOptions.jobCaptionWriter` replaces the model call ([#17649](https://github.com/can1357/oh-my-pi/pull/17649) by [@wolfiesch](https://github.com/wolfiesch))

### Changed

- In a source checkout, the error for a missing HTML export viewer now names the script that builds it, `packages/collab-web/scripts/build-export-viewer.ts`, beside `bun gen:export-viewer` ([#17636](https://github.com/can1357/oh-my-pi/pull/17636) by [@sjawhar](https://github.com/sjawhar))
- Fixed an eval cell running silently on a new kernel after the session's Python kernel or JS worker died between cells (a crash, a kill, an out-of-memory kill, or a cancelled JS cell): the first cell on the replacement now carries `Kernel restarted: … state is unavailable. Re-run needed setup` ahead of its own output, instead of failing with a bare `NameError` on a variable an earlier cell set ([#17595](https://github.com/can1357/oh-my-pi/pull/17595) by [@sjawhar](https://github.com/sjawhar))
- Fixed a task worker messaged (`write agent://<id>`) while still starting up running on the shared `context` alone and never receiving its `tasks[].task` assignment; the message now waits for the assignment's turn ([#17587](https://github.com/can1357/oh-my-pi/issues/17587))
- `lsp reload` now discovers Rust crates created after rust-analyzer started, so hover and other analysis work without restarting omp ([#17658](https://github.com/can1357/oh-my-pi/issues/17658)).
- A model without image input (GLM, DeepSeek, Grok Composer and the like) reads a snapcompact archive's full kept text instead of image-omitted placeholders for its frames, after a model switch, on resume and in side requests ([#17510](https://github.com/can1357/oh-my-pi/pull/17510) by [@will-bogusz](https://github.com/will-bogusz))
- Snapcompact no longer refuses a new archive as "would not reduce context" when it shrinks a session that already holds one (`/compact snapcompact`, idle and pre-prompt compaction) ([#17490](https://github.com/can1357/oh-my-pi/pull/17490) by [@will-bogusz](https://github.com/will-bogusz))
- A failed `/compact snapcompact` now reports its reason once instead of twice, and names the `/compact` mode to run instead ([#17490](https://github.com/can1357/oh-my-pi/pull/17490) by [@will-bogusz](https://github.com/will-bogusz))
- Background bash and eval jobs now carry the purpose the model gave for the call: `/jobs`, `/jobs full`, `proc://` listings, `wait` and `job` results, and the jobs HUD hover lead with it ahead of the raw command line ([#17649](https://github.com/can1357/oh-my-pi/pull/17649) by [@wolfiesch](https://github.com/wolfiesch))
- The `seance` guidance in the task tool and the `archive` docs now say that a question about an earlier session is answered by the `seance` agent, and that reading the session's raw JSONL belongs to narrow mechanical checks only, so a consult is no longer duplicated by transcript reads and re-run checks ([#17523](https://github.com/can1357/oh-my-pi/pull/17523) by [@iacore](https://github.com/iacore))

### Fixed

- A prompt on a model whose provider has no usable credential (logged out, refresh token expired, or an auth broker holding none) now switches to the first `retry.fallbackChains` candidate that has one instead of failing with "No API key found", and switches back on the first prompt after the credential returns ([#17559](https://github.com/can1357/oh-my-pi/pull/17559) by [@wolfiesch](https://github.com/wolfiesch))
- Fixed background results arriving during manual `/compact` starting turns on stale history or disappearing from the saved session ([#17599](https://github.com/can1357/oh-my-pi/issues/17599)).
- Fixed isolated tasks on fuse-overlayfs leaving their overlay mounted and the `fuse-overlayfs` daemon running when the unmount hit a transient "Device or resource busy"; a failed unmount now reports fusermount's error and keeps the workspace for `omp worktree clear` instead of deleting its layers under the live mount ([#17644](https://github.com/can1357/oh-my-pi/issues/17644))
- Usage-limit retries now count system sleep toward the quota-reset deadline instead of re-arming the remaining uptime delay after the countdown reaches zero ([#17606](https://github.com/can1357/oh-my-pi/pull/17606) by [@zhiland](https://github.com/zhiland)).
- Fixed role assignments to a `models.yml` model whose id differs only by case from a bundled model of the same provider (such as `xiaomi/MiMo-V2.6-Pro` beside `xiaomi/mimo-v2.6-pro`) silently staying unset ([#17580](https://github.com/can1357/oh-my-pi/issues/17580))
- Fixed Eval's direct browser wait helpers (`tab.waitForSelector`, `tab.waitForText`, …) giving up after 29 s when passed a longer `{ timeout }`; the requested timeout is now honored up to the browser tool's 300 s cap ([#17617](https://github.com/can1357/oh-my-pi/issues/17617))
- Fixed `browser.open` with a fresh custom Chrome profile failing when Chrome has no initial tabs; it now opens its own tab without navigating an existing one ([#17583](https://github.com/can1357/oh-my-pi/issues/17583)).
- Fixed the read tool's repeated-output notice suggesting a `path:A-B` selector on `xd://` topics, MCP resources and other URLs that reject selectors ([#17631](https://github.com/can1357/oh-my-pi/issues/17631))
- The `lsp` tool now starts `typescript-native` (`tsc --lsp --stdio`) for a TypeScript 7 `tsc` installed without a `package.json`, such as the nixpkgs package, instead of leaving the project with no TypeScript server ([#17659](https://github.com/can1357/oh-my-pi/issues/17659))
- DuckDuckGo excludes advertising click redirects before applying result limits, keeping them out of direct and Public Web sources ([#17564](https://github.com/can1357/oh-my-pi/pull/17564) by [@jasonharrison](https://github.com/jasonharrison)).
- Fixed `/fast` refusing Ultrafast ("The current model does not offer the Ultrafast service tier") on custom OpenAI-compatible providers whose `/v1/models` row lists `ultrafast` in `service_tiers`, such as relays in front of a ChatGPT subscription ([#17577](https://github.com/can1357/oh-my-pi/pull/17577) by [@jakehemmerle](https://github.com/jakehemmerle))
- Importing the SDK no longer takes over the embedding host's signal and fatal-error shutdown; registered cleanup still runs at exit ([#17674](https://github.com/can1357/oh-my-pi/issues/17674)).
- Fixed raw browser `page.waitForFunction` waits timing out after a full-document navigation even when the destination matches the predicate ([#17584](https://github.com/can1357/oh-my-pi/issues/17584))
- Fixed a Ctrl+R history entry picked while an ask dialog's "Other" or note prompt is open landing in the hidden main chat input instead of that prompt ([#17565](https://github.com/can1357/oh-my-pi/issues/17565))
- Bash commands no longer hang on `git rebase -i` when git config sets a `sequence.editor` (an inline `GIT_SEQUENCE_EDITOR=…` still wins), or on Git Credential Manager GUI/browser sign-in prompts ([#17452](https://github.com/can1357/oh-my-pi/pull/17452) by [@wolfiesch](https://github.com/wolfiesch))
- Fixed intercepted bash commands asking for approval before being blocked anyway ([#17502](https://github.com/can1357/oh-my-pi/pull/17502) by [@asuffield](https://github.com/asuffield))
- Fixed `omp --from-claude` listing a Claude Code session renamed with `/rename` by its first prompt; the picker now shows the renamed title and importing the session keeps it ([#17361](https://github.com/can1357/oh-my-pi/pull/17361) by [@namest504](https://github.com/namest504)).
- Auto-learn capture turns now reuse the main turn's prompt cache instead of re-sending the whole conversation uncached: they advertise the same tool list and refuse every call except `learn` and `manage_skill` without running it ([#17418](https://github.com/can1357/oh-my-pi/pull/17418) by [@STRML](https://github.com/STRML)).
- Fixed extensions being unable to replace the background-job completion card with `registerMessageRenderer("async-result", …)`; a registered renderer now owns the card, and the built-in row remains the fallback when none is registered, when one declines, and when one throws ([#17372](https://github.com/can1357/oh-my-pi/pull/17372) by [@AlexBrd999](https://github.com/AlexBrd999), from [#14484](https://github.com/can1357/oh-my-pi/pull/14484) by [@F0Rextasy](https://github.com/F0Rextasy); [#14131](https://github.com/can1357/oh-my-pi/issues/14131))
- Local dictation stops live previews when the speech model repeatedly cannot keep up, so final transcripts no longer wait behind repeated previews ([#17410](https://github.com/can1357/oh-my-pi/issues/17410)).
- ACP clients now receive `_omp/compaction/start` and `_omp/compaction/end` notifications, including failures and cancellations, without requiring an active prompt. ([#16969](https://github.com/can1357/oh-my-pi/issues/16969); [#17384](https://github.com/can1357/oh-my-pi/pull/17384) by [@SAKANA-MOONLIGHT](https://github.com/SAKANA-MOONLIGHT)).
- Fixed `cd` (and `pushd`/`popd`/`z`) failing with `command not found: __zsh_like_cd` in agent shells when `mise activate` or `zoxide init` installed wrapper functions: the shell snapshot now keeps the underscore-prefixed helper functions those wrappers call, instead of dropping every private-looking function ([#17448](https://github.com/can1357/oh-my-pi/pull/17448) by [@KamijoToma](https://github.com/KamijoToma))

## [18.14.2] - 2026-10-31

### Added

- Added `task.perCallModel` (`off` by default, `eval`, `on`) so a task item or an eval `agent()`/`workpool()` call can run on one exact model the operator already names: a chat role from your own (non-project) settings, the selected agent's own model, or the parent's current model. Glob values (`anthropic/*`) never approve a model. `task.perCallModelAllow` narrows that list, `task.maxEffort` caps the worker's effort, and the worker never switches to another model. Project settings can only narrow this: they never turn it on or approve a model ([#12229](https://github.com/can1357/oh-my-pi/pull/12229) by [@Xytronix](https://github.com/Xytronix))
- Added `Settings.reloadFromDisk({ includeParents: true })`, which reloads the persisted settings behind an overlay while keeping the overlay's own overrides ([#12229](https://github.com/can1357/oh-my-pi/pull/12229) by [@Xytronix](https://github.com/Xytronix))

### Changed

- `model` is now declared in every task schema: a task call, eval `agent()` or `workpool()` that passes a model the operator's configuration does not allow is refused with an error ([#12229](https://github.com/can1357/oh-my-pi/pull/12229) by [@Xytronix](https://github.com/Xytronix))
- Viewing a subagent or returning to the main session no longer posts a "Viewing agent …" / "Returned to main session" status (a popup in Tern); the status line and Tern's composer already show which agent is in view
- In a Tern pane, `omp stats` shows the dashboard in place of the block it runs in, with a Close button (or Esc, or Ctrl+C) that stops it and brings the terminal back, and `/stats` opens it in a browser block beside omp, instead of the system browser
- `bash` tool commands now see `PI_TOOL_CALL_ID`, the id of the call running them, so a script the agent runs can point at that call in the session transcript ([#17489](https://github.com/can1357/oh-my-pi/pull/17489) by [@will-bogusz](https://github.com/will-bogusz))
- Native judgments with a configured fallback now move to it after a 3-second candidate deadline (configurable with `judgment.attemptTimeoutMs`) and briefly skip the timed-out route; without a configured fallback a slow judge is never cut off or replaced ([#17465](https://github.com/can1357/oh-my-pi/pull/17465) by [@Xytronix](https://github.com/Xytronix)).

### Fixed

- Fixed a `!` or `$` command run while the agent works floating over the composer in Tern, where expanding its output covered the conversation; it now sits at the end of the conversation
- Fixed `out://` replies sent from an eval cell (`tool.write` to `out://`, or `tool.bash` with `> out://`) never appearing even though the write reported "Shown to the user."; they now draw as replies after the eval card, and are refused where nothing would show them (a backgrounded cell, a browser tab script)
- Fixed a `write` to `out://` (such as `out://baselines.md`) drawing as a Write card with line numbers instead of a reply streaming as prose
- Fixed table charts drawing a `ratio` or `speedup` column as a series beside the timings it was computed from, which read as "719× less" against the baseline
- Fixed `read` of a directory hiding existing `dist`, `build`, `node_modules`, `.git`, and other dependency/build/cache subdirectories, which made them look absent ([#17539](https://github.com/can1357/oh-my-pi/issues/17539))
- Fixed artifact writes reporting the staging-file cleanup error instead of the original short-write or publication failure ([#17485](https://github.com/can1357/oh-my-pi/pull/17485) by [@jchanghong023](https://github.com/jchanghong023))
- Fixed MCP tool calls failing without reconnecting after DNS or socket-open errors ([#17461](https://github.com/can1357/oh-my-pi/pull/17461) by [@Xytronix](https://github.com/Xytronix)).
- Fixed MCP connection timeouts and cancellation allowing a stdio server to start after the connection attempt had already failed. ([#17512](https://github.com/can1357/oh-my-pi/pull/17512) by [@jchanghong023](https://github.com/jchanghong023))
- Fixed ACP updates and extension dialogs switching to an unadvertised session handle after a session reset, and a client reopening a continued conversation after a restart landing on the original session ([#17517](https://github.com/can1357/oh-my-pi/pull/17517) by [@jchanghong023](https://github.com/jchanghong023))
- Fixed IRC coordination cards remaining visible when Hide Tool Activity is enabled, including live messages and replay ([#17498](https://github.com/can1357/oh-my-pi/pull/17498) by [@dannyboy-ai](https://github.com/dannyboy-ai)).
- Fixed a message you queue while the agent waits on `ask` sitting behind the unanswered dialog; the dialog now closes without cancelling the turn, while IRC messages and background completions leave it open ([#17537](https://github.com/can1357/oh-my-pi/issues/17537)).
- Fixed JS eval `output()` ignoring its documented `offset`, `limit`, `query` and `format` options and returning the raw `read` tool result; it now returns the selected text (or the `format: "json"` metadata) like Python's `output()` ([#17455](https://github.com/can1357/oh-my-pi/issues/17455))
- Fixed session lookup losing readable project sessions when an unrelated project folder is unreadable ([#17467](https://github.com/can1357/oh-my-pi/pull/17467) by [@Xytronix](https://github.com/Xytronix)).
- Fixed the advisor resending a byte-identical refused review before trying its model fallback when the review contained no primary reasoning to strip ([#17473](https://github.com/can1357/oh-my-pi/issues/17473))
- Fixed `read` of a whole URL returning no content when the page's first line is over the 50 KB output budget, as on minified pages read with `:raw`; it now shows that line's first 50 KB ([#17500](https://github.com/can1357/oh-my-pi/pull/17500) by [@will-bogusz](https://github.com/will-bogusz))
- Fixed an advisor whose usage-limited account kept being reported as switchable retrying the same capped account thousands of times; it now tries each sibling account at most once per provider per failing review, then falls back, waits, or pauses on the quota ([#17472](https://github.com/can1357/oh-my-pi/issues/17472))
- Fixed LSP definition, type definition, implementation and reference results carrying a stray carriage return on every source context line from files with Windows (CRLF) line endings ([#17549](https://github.com/can1357/oh-my-pi/pull/17549) by [@JustasMasiulis](https://github.com/JustasMasiulis))

## [18.14.1] - 2026-10-31

### Added

- Added the `providers.openai-codex.daybreak` setting (default on) to stop omp from automatically requesting the Daybreak Blue cyber access program on eligible ChatGPT accounts; each session follows its own value ([#17508](https://github.com/can1357/oh-my-pi/pull/17508) by [@H4vC](https://github.com/H4vC))
- Added queueable compaction: `/compact` sent with the follow-up key (Ctrl+Q) while the agent works now runs when it yields instead of interrupting it ([#17397](https://github.com/can1357/oh-my-pi/pull/17397) by [@H4vC](https://github.com/H4vC))
- Added `omp session lease [--json] -- <session-id>...` and the RPC command `get_session_lease`, which report which sessions a running omp owns (`{"held": [...], "unknown": [...]}`) without taking ownership, so another program can check a session without forking it ([#17428](https://github.com/can1357/oh-my-pi/pull/17428) by [@andrebrait](https://github.com/andrebrait))
- Added opt-in `title.refreshAfterPrompts`: every N operator prompts, the judge model checks whether a generated session title still fits the conversation and regenerates it when it does not; user-set titles are never replaced ([#17443](https://github.com/can1357/oh-my-pi/pull/17443) by [@wolfiesch](https://github.com/wolfiesch))
- Gateway rows discovered from `/v1/models` now keep the `reasoning_effort_map` and `reasoning_required` facts they advertise: a route that serves only low/high/max routes `medium` to `high` instead of the nearest lower tier, and a thinking-off request still sends a tier the route accepts ([#17395](https://github.com/can1357/oh-my-pi/pull/17395) by [@Maziar123](https://github.com/Maziar123))
- Computer-use scripts can wait for a window opened by an action and read it in the same call with a window filter's optional `wait` ([#17391](https://github.com/can1357/oh-my-pi/pull/17391) by [@will-bogusz](https://github.com/will-bogusz))

### Changed

- `read` of a web page keeps the title, description, author and dates of its `<meta>` tags and lists the others by name only, so pages cost about 6% fewer tokens ([#17393](https://github.com/can1357/oh-my-pi/pull/17393) by [@will-bogusz](https://github.com/will-bogusz))
- On the Anthropic API, the newest message now keeps all its images up to the 128 MB request limit, past the 120 MB image budget ([#17492](https://github.com/can1357/oh-my-pi/pull/17492) by [@will-bogusz](https://github.com/will-bogusz))

### Fixed

- Fixed account-policy recovery repeatedly rotating through denied credentials instead of surfacing the error or using the configured model fallback, including unnecessary sibling-unblock waits after the account allowance is spent ([#17439](https://github.com/can1357/oh-my-pi/pull/17439) by [@wolfiesch](https://github.com/wolfiesch))
- Startup prewalk now arms a later fallback candidate of the role named by prewalk.into when its first candidate is unavailable, matching /prewalk and /new ([#17373](https://github.com/can1357/oh-my-pi/pull/17373)).
- Fixed `omp install git:github.com/user/repo` treating `git` as the host instead of installing the GitHub plugin ([#17436](https://github.com/can1357/oh-my-pi/issues/17436)).
- Fixed `read` showing a zip, tar, asar or ISO archive's old contents after a same-size rewrite within milliseconds of its previous write, on filesystems with coarse timestamps such as Linux ext4 ([#17389](https://github.com/can1357/oh-my-pi/pull/17389) by [@will-bogusz](https://github.com/will-bogusz))
- Browser `fill` in Chrome replaces the text of rich-text editors such as Slate (Discord) and Lexical instead of leaving the old text in place or breaking the editor, and an empty fill clears them ([#17417](https://github.com/can1357/oh-my-pi/pull/17417) by [@will-bogusz](https://github.com/will-bogusz))
- Requests to the Anthropic API and Factory Droid's hosts now drop their oldest images when long text, tool arguments, or re-declared tool definitions would otherwise push the request past the host's size limit ([#17492](https://github.com/can1357/oh-my-pi/pull/17492) by [@will-bogusz](https://github.com/will-bogusz))
- Factory Droid requests size images against what each route actually sends: Gemini models count their expanded tool schemas and no longer drop images for another model's reasoning, and only Claude models count withdrawn tool definitions ([#17492](https://github.com/can1357/oh-my-pi/pull/17492))

## [18.14.0] - 2026-10-29
## [19.4.9] - 2026-12-08

### Breaking Changes

- Removed the `encourageEdits` setting. The agent is now always instructed to use `edit` for individual file edits rather than Python scripts run through `bash`; `sed` and `perl` remain allowed.

### Added

- Paste images into ask form text fields, Other answers and option notes. Tern and the TUI show them as colored image chips you can move across or delete in one keystroke.
- `python` commands in the bash tool start in a few milliseconds: the shell hands each one to an interpreter it started in advance, with common standard modules already imported, and every command still runs in a process of its own; `PI_DISABLE_WARM_PYTHON=1` opts a command out.
- The Work Tape breaks a `bash` call or job down into the programs its run started, with each one's command, timing and exit, and names a call that ran several programs by them (`Bash rg · sed · python3`) instead of its raw script.
- Extensions can run their own work as background jobs with `ctx.startAsyncJob()`: the agent can `wait` on them, see them in the job list, cancel them, and receives their results like native background jobs ([#20785](https://github.com/can1357/oh-my-pi/pull/20785) by [@Xytronix](https://github.com/Xytronix)).
- Extensions can show agents they run elsewhere as subagents with `ctx.startAgent()`: they appear in the roster, Agent Hub and subagent HUD, `wait` and `cancel` work on them, peer messages and operator chat (Agent Hub, tray, collab, RPC `steer_subagent`) reach the extension, RPC `cancel_subagent` kills them, an optional `onFollowUp` runs further turns when they are messaged after finishing (until the extension calls `close()`), and their transcripts are readable through `agent://`, `history://` and RPC ([#20818](https://github.com/can1357/oh-my-pi/pull/20818) by [@Xytronix](https://github.com/Xytronix)).
- Auto-charts show daily counts spanning several weeks as a calendar heatmap, highlighting the busiest day and distinguishing missing days from zeroes.
- Mixed-unit comparison tables now draw as scorecards, with the original figures, separately scaled bars, and the best result marked for each measure with a known direction.
- Markdown tables that split a total across many categories can now draw a treemap, with tile area showing each category's share.
- Auto-charts show tradeoffs such as latency versus throughput with labeled points, logarithmic axes where useful, and notes for missing measurements.
- Transition tables now draw Sankey charts showing where counts or amounts flow between states.
- Added `task.agentMcp` to choose an agent's MCP servers from settings without unpacking it (e.g. `scout: none` keeps MCP tools away from the bundled scout) ([#8599](https://github.com/can1357/oh-my-pi/issues/8599)).
- Agent definitions accept `mcp:` to choose which MCP servers a subagent sees (`none`, or a list of server names); tools, instructions and resources of other servers are hidden from it and from the agents it spawns ([#8599](https://github.com/can1357/oh-my-pi/issues/8599)).
- Added `relocateForeignReasoning` (Model → Thinking, off by default) to keep code blocks and technical notes from other models' reasoning in their tool results after switching to Claude, instead of dropping that reasoning.
- `omp auth-gateway serve` accepts role selectors such as `@smol` as the request `model`, resolving to the first served model of the role's `modelRoles` value, then its `retry.fallbackChains` entry, else its built-in priority list.
- Added `task.pendingJobs` to choose what happens when a subagent finishes with background jobs still running: `handoff` (default) returns its result at once and passes its running bash jobs to the parent, naming them in the result; `block` keeps reminding the subagent to wait for or cancel its jobs before it may end a turn.
- A reply that shows no progress for twenty seconds now shows, next to a spinner, what its request is doing: waiting for a response, a provider retry counting down (`529 · retry 3/10 in 18s`), waiting for the first event, or how long no data has arrived. Expand it for the request id, timeline, event rate and retries, and (in Tern) to open the raw stream, copy diagnostics, or abort and retry.
- `/debug <tool>` runs a debug tool directly (`/debug raw-sse`, `/debug logs`, …), and the new `/debug request` follows the latest provider request live: its phase, timing, retries and response headers.
- Replies whose request was retried by the provider, went silent for a minute or more, or took a minute to its first token keep a note saying so; the turn's usage line hover shows the request's first-token time, duration and request id.
- The "Secret detected" prompt on paste now offers "Not a secret", which pastes the value as ordinary text; Esc still protects it for the session, and saving under a name is its own choice.
- `/secrets rm #<n>` removes a session-only secret, so its value is no longer hidden from the model.
- Paste images into `ask` form text fields, Other answers, and option notes. Tern and the TUI display them as chips you can navigate past or delete with one keystroke.
- Python commands in the `bash` tool now start in a few milliseconds while still running in separate processes. Set `PI_DISABLE_WARM_PYTHON=1` to opt out for a command.
- The Work Tape shows the command, timing, and exit status of each program started by a `bash` call or job. Calls that run multiple programs are labeled with their program names.
- Automatic table charts now include calendar heatmaps for daily counts, scorecards for mixed-unit comparisons, treemaps for shares of a total, scatter plots for tradeoffs, and Sankey diagrams for flows between states.
- Choose which MCP servers a subagent and its descendants can access with `mcp:` in the agent definition or `task.agentMcp` in settings. Specify a list of server names or `none`; excluded servers' tools, instructions, and resources are hidden ([#8599](https://github.com/can1357/oh-my-pi/issues/8599)).
- Enable `relocateForeignReasoning` under Model → Thinking to preserve code blocks and technical notes from another model's reasoning in tool results when switching to Claude. It is off by default.
- `omp auth-gateway serve` accepts role selectors such as `@smol` in the request's `model` field. It picks the first served model from the role's `modelRoles` setting, then its `retry.fallbackChains` entry, then its built-in priority list.
- Requests that show no progress for 20 seconds now display their status, including provider retry countdowns. Expand the status for diagnostics or use `/debug request` to follow the latest request live. Tern also lets you inspect the raw stream, copy diagnostics, or abort and retry. Replies retain a note about retries or delays of a minute or more, and the usage line shows request timing and ID on hover. Use `/debug <tool>` to open a debug tool directly.
- Choose “Not a secret” to paste a flagged value as plain text, or press Esc to keep it protected for the session. Use `/secrets rm #<n>` to remove session-only protection and make the value visible to the model.

### Changed

- The `read` tool translates foreign range and `raw` arguments (`offset`/`limit`, `start_line`/`end_line`, `from`/`to`, `view_range`, `line_range`, `range`, `lines`, `raw`) into inline `path` selectors instead of silently ignoring them, rejecting only malformed or conflicting inputs.
- Subagents now return results immediately and hand off any running background `bash` jobs to the parent, listing those jobs in the result. Set `task.pendingJobs` to `block` to make subagents wait for or cancel their jobs before finishing; `handoff` is the default.
- Esc Esc, `/branch` (`/rewind`), `/tree`, and turn Edit and Retry now rewind within the current session, preserving the old path as a branch. They stop running work, offer a branch summary, reopen past `ask` forms, and provide Undo. Selecting a notice or tool call in `/tree` preserves the notice or recorded results.
- The `pragmatic` personality preset now leads with answers and recommendations, keeps post-action reports brief, and avoids emotional language ([#21780](https://github.com/can1357/oh-my-pi/pull/21780) by [@asuffield](https://github.com/asuffield)).
- When the subagent you're viewing finishes, is parked, or is stopped, the view returns to its parent or to the main session if the parent is no longer active.
- Print mode (`-p`, `--mode json`) omits TUI color and LaTeX guidance and the personality section from the system prompt ([#21969](https://github.com/can1357/oh-my-pi/pull/21969) by [@abilliontokens](https://github.com/abilliontokens)).
- Pressing F5 (Alt+R) during an active request now aborts it and triggers an automatic retry.
- Automatically named background jobs with single-word names now get a numeric suffix, such as `test-1`, so replies can mention them without turning ordinary words into job chips. Names such as `bun-test` are unchanged.
- `ask` forms now appear in the transcript as the model writes them, including questions, options, and SVG images in Tern and image-capable terminals.

### Fixed

- Browser number fields accept valid values with surrounding whitespace or a leading plus.
- Images now work with Refuseless models by being sent inline rather than as remote links.
- Pasting common code identifiers no longer triggers false secret warnings.
- SVG images in `ask` forms now render gradients, clip paths, and filters correctly.
- `/shake thinking` preserves reasoning held in the live Antigravity CLI conversation and no longer reports it as freed context ([#22164](https://github.com/can1357/oh-my-pi/issues/22164)).
- Rewinding or forking to a notice, such as a job or agent completion, no longer fails with an invalid entry ID.
- Agent and job mentions now open the correct view and stop appearing as clickable chips when their targets are gone.
- Interrupting a running `bash` command or `eval` cell moves it to the background instead of canceling it, even when interrupted early.
- `history://` queries omit agent reasoning unless a compatible model explicitly requests it, avoiding Claude refusals when reading a sibling agent's assignment.
- `wait` and `proc://` report when a subagent is retrying without passing temporary provider errors to the parent. Final failures still include the error.
- Switching agents in Tern now opens the selected chat at its latest message.
- Ranged reads without line numbers now return only the selected lines, so copying text for an edit no longer includes lines outside the range ([#21987](https://github.com/can1357/oh-my-pi/pull/21987) by [@abilliontokens](https://github.com/abilliontokens)).
- Codex and OpenAI remote compaction now reuse the previous turn's prompt cache, including on GPT-6 after a mid-session thinking-level change.
- When XDG caching is enabled, file-tracking hooks and JavaScript eval package environments now use `$XDG_CACHE_HOME/omp/cache` instead of the agent configuration directory ([#22145](https://github.com/can1357/oh-my-pi/pull/22145) by [@Parsifa1](https://github.com/Parsifa1)).
- The browser relay now explains when another omp session holds the tab through an outdated omp extension, rather than blaming unrelated extensions.
- Completed background `bash` and `eval` jobs now retain their final output and show file changes as edit and write cards, including after resuming and in the Agent Hub, copy, and rewind views.
- Web reads now accept compressed responses on the first request, avoiding a redundant fetch.
- With secrets configured, mid-turn replies written to `out://` once again stream as response text rather than appearing as write cards.
- `omp read proc://` now reconnects when an older daemon disconnects immediately after its welcome message ([#22111](https://github.com/can1357/oh-my-pi/issues/22111)).
- `omp gc --archive` no longer archives sessions in use by a running process, including sessions with active nested artifacts ([#22121](https://github.com/can1357/oh-my-pi/issues/22121)).
- ACP sessions now use the configured `plan` role model and thinking effort in plan mode, then restore the previous selection on exit ([#22112](https://github.com/can1357/oh-my-pi/issues/22112)).
- Exiting omp now reliably restores the terminal to its normal state ([#21761](https://github.com/can1357/oh-my-pi/pull/21761) by [@asuffield](https://github.com/asuffield)).
- Automatic charts keep legends, labels, and axis ticks readable in tight layouts, with less clipping and more distinguishable labels.
- The `/tree` keyboard help wraps on narrow terminals so filter shortcuts stay visible ([#22128](https://github.com/can1357/oh-my-pi/issues/22128)).
- Automatic charts now distinguish measurements from identifiers and settings, correctly plot annotated timings and upper bounds, and keep prices in different currencies off the same axis.
- Print, RPC, ACP, and SDK sessions no longer make unnecessary model requests for background-job widgets or captions unless `async.widgets: true` is set. Print and SDK sessions also avoid generating unused titles after todo replanning ([#22063](https://github.com/can1357/oh-my-pi/pull/22063) by [@abilliontokens](https://github.com/abilliontokens)).
- Python eval cells now support `asyncio.run(...)` without a running-event-loop error ([#21967](https://github.com/can1357/oh-my-pi/pull/21967) by [@abilliontokens](https://github.com/abilliontokens)).
- The `workflowz` notice no longer recommends the `todo` tool when it isn't available ([#21969](https://github.com/can1357/oh-my-pi/pull/21969) by [@abilliontokens](https://github.com/abilliontokens)).
- Fixed a composer crash when a pasted-text chip preview contains Indic conjuncts ([#22037](https://github.com/can1357/oh-my-pi/issues/22037)).
- Tool approval prompts now show the relevant pattern, query, path, or arguments so you can see what you're approving ([#22044](https://github.com/can1357/oh-my-pi/issues/22044)).
- Typing in an open `/settings` menu such as Dark Theme or Light Theme filters its choices again, as its "Type to search" hint says ([#22209](https://github.com/can1357/oh-my-pi/issues/22209)).
- Images sent to Refuseless models are now sent inline instead of as remote image links, which Refuseless rejects with a 400 error.
- `/shake thinking` keeps reasoning already held in the live Antigravity CLI conversation and no longer counts it as freed context ([#22164](https://github.com/can1357/oh-my-pi/issues/22164)).
- Rewinding (Esc Esc) or forking to a notice row, such as a background job or agent completion, no longer fails with "Invalid entry ID for forking".
- A word in a reply that matches a background job's name (`test`, `build`) is no longer drawn as that job's chip; only job names with a digit or `-` are.
- Agent and job mentions in replies no longer stay chips once nothing would open them (the job was cleared, or the agent left the tray and its session ended); clicking an agent mention no longer opens the jobs sheet, and a job mention opens the jobs sheet that lists the job (the main session's, while viewing a subagent whose jobs do not include it).
- Interrupting a running `bash` command or `eval` cell backgrounds it again instead of cancelling it, including when the interrupt reaches the call before it starts waiting for the job.
- `history://` queries no longer copy agent thinking into tool results unless explicitly requested by a compatible model, avoiding Claude refusals when reading a sibling's assignment.
- `wait` and `proc://` report when a subagent is retrying without feeding its temporary provider error to the parent; terminal failures still report what went wrong.
- Switching the viewed agent in Tern (the MAIN bar, a tray card, the viewing header) now always opens that chat at its end, instead of at whatever scroll position the previous chat was left at.
- Ranged reads without line numbers (such as `replace` mode) no longer show the out-of-range opening and closing lines of a block, which looked like part of the selection and broke copied `old_string` text ([#21987](https://github.com/can1357/oh-my-pi/pull/21987) by [@abilliontokens](https://github.com/abilliontokens))
- Codex and OpenAI remote compaction now reuse the prompt cache from the preceding turn instead of re-reading the whole conversation uncached: compaction sends the same Text Verbosity setting and the same Responses Lite or full request format as normal turns.
- Codex and OpenAI remote compaction on GPT-6 models now stays cached after you change the thinking level mid-session.
- File-tracking hook scripts and JavaScript eval package environments now live under `$XDG_CACHE_HOME/omp/cache` when XDG caching is enabled, instead of the agent configuration directory ([#22145](https://github.com/can1357/oh-my-pi/pull/22145) by [@Parsifa1](https://github.com/Parsifa1)).
- The browser relay's "Another debugger is already attached" error now names the actual cause, another omp session holding the tab through an outdated omp extension, instead of blaming other extensions.
- Files changed by a backgrounded `bash` command or `eval` cell (`async`, or moved to the background) now show as edit and write cards once its job finishes, and stay visible after a rebuild, after resuming, in the Agent Hub viewer, and in the copy and rewind pickers.
- Cards of backgrounded calls now keep their job's final output after resuming a session, in the Agent Hub viewer, and in the copy and rewind pickers, instead of reverting to the "backgrounded" notice.
- Web reads now accept compressed responses on the first request instead of fetching binary-looking pages twice.
- With secrets configured, replies the agent writes to `out://` mid-turn stream in as response text again instead of a `write` card, and no longer label the working row.
- Fixed `omp read proc://` exiting without reconnecting when an older daemon disconnects immediately after its welcome ([#22111](https://github.com/can1357/oh-my-pi/issues/22111)).
- `omp gc --archive` no longer moves a session while a running process owns it or any session nested in its artifacts ([#22121](https://github.com/can1357/oh-my-pi/issues/22121)).
- ACP sessions now use the configured `plan` role model and thinking effort in plan mode, then restore their previous selection on exit ([#22112](https://github.com/can1357/oh-my-pi/issues/22112)).
- Fixed terminal state (raw mode, input listeners, and playback cleanup) occasionally remaining active after exiting ([#21761](https://github.com/can1357/oh-my-pi/pull/21761) by [@asuffield](https://github.com/asuffield))
- Untitled table charts wrap a wide legend under their note instead of cutting the first entries off the left edge, and long legend names that would clip alike keep the end that tells them apart.
- Auto-charts keep enough room for readable axis ticks, fit paired values inside the chart, and show distinguishable path names in treemap tiles.
- Auto-charts let row names use empty plot space, so fewer names are cut off while bars, figures, and axis ticks stay readable.
- The `/tree` key help now wraps across rows instead of cutting off the filter keys on narrower terminals ([#22128](https://github.com/can1357/oh-my-pi/issues/22128)).
- Auto-charts reserve Sankey diagrams for flows between recurring states, use scatter plots for genuine tradeoffs, and skip single-series charts with fewer than three values.
- Auto-charts no longer plot identifiers, settings, or the first figure of a bundled specification as measurements. Timing values with speedup annotations and bars with upper bounds now plot correctly, and prices in different currencies no longer share an axis.
- Auto-charts keep row numbers, model versions, HTTP status codes, and benchmark settings off measurement axes.
- Fixed print, RPC, ACP and SDK sessions without a UI sending background-job widget and caption model requests on `wait` or `proc://` reads (an explicit `async.widgets: true` still asks for them), and print and SDK sessions naming an untitled session after a todo replan although nothing displays the title ([#22063](https://github.com/can1357/oh-my-pi/pull/22063) by [@abilliontokens](https://github.com/abilliontokens))
- Fixed `asyncio.run(...)` failing inside Python eval cells with "cannot be called from a running event loop" ([#21967](https://github.com/can1357/oh-my-pi/pull/21967) by [@abilliontokens](https://github.com/abilliontokens))
- The `workflowz` notice no longer tells the model to capture work in `todo` when the session has no `todo` tool ([#21969](https://github.com/can1357/oh-my-pi/pull/21969) by [@abilliontokens](https://github.com/abilliontokens))

## [19.4.8] - 2026-12-07

### Added

- Added `input.continueShortcuts` to control which of `.` and `c` continue the session. Set it to `[]` to send both as normal messages. RPC `get_state` reports the active shortcuts in `continueShortcuts` ([#22034](https://github.com/can1357/oh-my-pi/issues/22034)).
- Added `omp browser-relay chill` to restart Chrome, restore its tabs, and hide the debugging banner while omp controls tabs.
- Home and End now jump to the first and last sessions in `/resume`.

### Fixed

- On Windows, `omp browser-relay install` now registers the extension in Chrome instead of falling back to manual setup.
- On Linux, `omp browser-relay` now finds Chrome, Chromium, and Brave started through their launcher scripts, such as `/usr/bin/google-chrome`.
- Apple Universal Clipboard now pastes plain text into the composer instead of a staged RTFD file path ([#21382](https://github.com/can1357/oh-my-pi/pull/21382) by [@SenCha930511](https://github.com/SenCha930511)).
- Sessions without an agent ID no longer see other agents’ evicted background-job records ([#21268](https://github.com/can1357/oh-my-pi/pull/21268) by [@eggpeat](https://github.com/eggpeat)).
- Bash `pgrep -f`, `pkill -f`, and `pidwait -f` now match processes without a command line by name, consistent with system tools. The guard against broad `pkill -f .` commands also works when those processes are present ([#21318](https://github.com/can1357/oh-my-pi/pull/21318) by [@sjawhar](https://github.com/sjawhar), [#21335](https://github.com/can1357/oh-my-pi/pull/21335) by [@sjawhar](https://github.com/sjawhar)).
- `browser.open` now handles slow Chromium startup and reports when Chrome exits before its DevTools endpoint is ready ([#21292](https://github.com/can1357/oh-my-pi/issues/21292)).
- Extensions that preserve the base system prompt in `before_agent_start` no longer trigger a spurious tool inventory notice on the first request ([#21168](https://github.com/can1357/oh-my-pi/issues/21168)).
- In ACP, messaging a background `task` agent after its first run ends now reports the new run’s progress and result on the original task call ([#21169](https://github.com/can1357/oh-my-pi/issues/21169)).
- In ACP plan mode, `propose` waits for approval without timing out after 60 seconds or opening duplicate approval dialogs ([#21296](https://github.com/can1357/oh-my-pi/issues/21296)).
- `edit` no longer stalls when writing files over 4 MB. It skips syntax checks and syntax-aware diff context for those files ([#21323](https://github.com/can1357/oh-my-pi/issues/21323)).
- The Tern composer bar stays visually stable during session loading and applies clicks on model, context, and thinking-effort controls once the session is ready.
- Word completion continues to offer n-gram suggestions while the SmolLM worker is unavailable ([#22091](https://github.com/can1357/oh-my-pi/issues/22091)).
- Fixed Bash `rm` failing with permission errors on read-only files on Windows, including in AppContainers ([#22084](https://github.com/can1357/oh-my-pi/issues/22084)).
- Fixed typing freezes while Mnemopi processes large memory stores ([#22061](https://github.com/can1357/oh-my-pi/issues/22061)).
- `tab.id(n)` and `tab.ref(id)` now return elements with methods such as `.click()` inside `tab.run` ([#22073](https://github.com/can1357/oh-my-pi/issues/22073)).
- Fixed the status line’s usage display staying blank after switching models or accounts during a usage refresh ([#22039](https://github.com/can1357/oh-my-pi/pull/22039) by [@jorgoose](https://github.com/jorgoose)).
- Errors from asynchronous extension shortcuts are now reported as extension errors instead of crashing omp ([#22052](https://github.com/can1357/oh-my-pi/pull/22052) by [@jorgoose](https://github.com/jorgoose)).
- JSON mode, RPC, and ACP now escape Unicode line separators in tool output so line-based readers don’t split a single record ([#22062](https://github.com/can1357/oh-my-pi/pull/22062) by [@abilliontokens](https://github.com/abilliontokens)).
- Quitting immediately after an idle goal-mode prompt no longer sends an unseen continuation turn into the closing session ([#22040](https://github.com/can1357/oh-my-pi/pull/22040) by [@jorgoose](https://github.com/jorgoose)).
- Fixed a composer crash when a pasted-text preview contains Indic conjuncts ([#22037](https://github.com/can1357/oh-my-pi/issues/22037)).
- Bash traces now show the latest value for repeated assignments, and background job cards no longer flicker between the command and its live trace ([#22057](https://github.com/can1357/oh-my-pi/pull/22057) by [@JustasMasiulis](https://github.com/JustasMasiulis), [#22055](https://github.com/can1357/oh-my-pi/pull/22055) by [@JustasMasiulis](https://github.com/JustasMasiulis)).
- Tern now shows startup “What’s New” notes as a card with collapsible categories.
- Fixed quitting immediately after cancelling an eval `sh()` or `/loop` condition leaving behind a process that ignores SIGTERM ([#22048](https://github.com/can1357/oh-my-pi/pull/22048) by [@jorgoose](https://github.com/jorgoose)).
- Esc and cell timeouts no longer interrupt a concurrent Python `agent()` call while it merges isolated changes ([#22051](https://github.com/can1357/oh-my-pi/pull/22051) by [@jorgoose](https://github.com/jorgoose)).
- Pressing Esc while a `user_bash` hook is running now cancels the pending `!` command before it starts ([#22049](https://github.com/can1357/oh-my-pi/pull/22049) by [@jorgoose](https://github.com/jorgoose)).
- The leftover-process reminder no longer flags processes started by still-running background Bash jobs ([#21942](https://github.com/can1357/oh-my-pi/pull/21942) by [@itskaism](https://github.com/itskaism)).
- An invalid `models.yml` entry is now reported and skipped without discarding valid settings such as provider URLs, keys, and headers ([#21837](https://github.com/can1357/oh-my-pi/pull/21837) by [@sjawhar](https://github.com/sjawhar)).
- Multiple `conflict://` writes to the same file in one message now preserve all resolutions, and writes that resolve nothing report an error ([#22018](https://github.com/can1357/oh-my-pi/pull/22018) by [@STRML](https://github.com/STRML)).
- When GitLab OAuth expires or returns `invalid_grant`, `mr://` and the `gitlab` tool now show the host-specific `glab auth login --hostname <host>` command ([#21798](https://github.com/can1357/oh-my-pi/pull/21798) by [@asuffield](https://github.com/asuffield)).
- A slow response to a `wait` card’s job listing no longer crashes the subagent worker and fails its running agents ([#21680](https://github.com/can1357/oh-my-pi/issues/21680), [#21833](https://github.com/can1357/oh-my-pi/pull/21833) by [@itskaism](https://github.com/itskaism)).
- Deleting a SQL- or Redis-backed session now removes its local history and stats once the transcript is gone, even if a later cleanup step fails. The error is still reported ([#21804](https://github.com/can1357/oh-my-pi/pull/21804) by [@sjawhar](https://github.com/sjawhar)).
- In `ask` forms with one radio button or checkbox per table row, options now use their own labels and row text instead of repeating the column header ([#21849](https://github.com/can1357/oh-my-pi/pull/21849) by [@tuschla](https://github.com/tuschla)).
- Reloading a session or failing to switch sessions no longer lets another omp process take over the active session ([#21811](https://github.com/can1357/oh-my-pi/pull/21811) by [@sjawhar](https://github.com/sjawhar)).
- Changing tool-gating settings no longer invalidates the prompt cache when the active tools stay the same ([#21793](https://github.com/can1357/oh-my-pi/pull/21793) by [@pedropaulovc](https://github.com/pedropaulovc)).
- Terminal prompt navigation (OSC 133) now preserves earlier prompts across display resets. VS Code behavior is unchanged ([#21752](https://github.com/can1357/oh-my-pi/pull/21752) by [@rafi](https://github.com/rafi)).
- Fixed model requests failing when another agent runs browser code in the same process ([#21736](https://github.com/can1357/oh-my-pi/pull/21736) by [@joswha](https://github.com/joswha)).
- A subagent’s final `yield` no longer cancels writes or other tool calls made earlier in the same message ([#21685](https://github.com/can1357/oh-my-pi/pull/21685) by [@Epiphany-Leave](https://github.com/Epiphany-Leave)).
- Hashline edits based on stale reads now report that the file changed rather than incorrectly claiming the tag came from another session ([#21848](https://github.com/can1357/oh-my-pi/pull/21848) by [@tuschla](https://github.com/tuschla)).
- RPC prompts now receive their own `prompt_result` when aborted or removed from the queue, rather than receiving a later run’s result or none at all. Prompts rejected by the cost cap report `error` with code `cost_cap` ([#21801](https://github.com/can1357/oh-my-pi/pull/21801) by [@sjawhar](https://github.com/sjawhar), [#21681](https://github.com/can1357/oh-my-pi/pull/21681) by [@sjawhar](https://github.com/sjawhar)).
- RPC `waitForSettled()` now waits for session changes to finish and resolves when the session becomes idle even if no prompt ran. RPC clients receive `session_settled` after an unsettled state becomes settled ([#21770](https://github.com/can1357/oh-my-pi/pull/21770) by [@sjawhar](https://github.com/sjawhar)).
- Restored subagents now enforce `task.maxEffort` and `task.maxEffortByModel` on effort changes and fallback retries, and refuse to resume on models with no supported effort at or below the limit ([#21688](https://github.com/can1357/oh-my-pi/pull/21688) by [@sjawhar](https://github.com/sjawhar)).
- In RPC mode, a refused session change no longer prevents a goal continuation that makes no progress from stopping the goal loop ([#21760](https://github.com/can1357/oh-my-pi/pull/21760) by [@sjawhar](https://github.com/sjawhar)).
- Saved sessions now preserve large OpenAI remote-compaction state, preventing `invalid_encrypted_content` errors after reload ([#21619](https://github.com/can1357/oh-my-pi/pull/21619) by [@sjawhar](https://github.com/sjawhar)).
- When Bifrost routes a native judgment to a different model and returns no cost, pricing uses the serving model’s catalog rates. The result is no longer cached under the configured judge ([#21542](https://github.com/can1357/oh-my-pi/pull/21542) by [@Xytronix](https://github.com/Xytronix)).
- Subagent task cards now preserve actual command output that resembles runner notices ([#21405](https://github.com/can1357/oh-my-pi/pull/21405) by [@jchanghong023](https://github.com/jchanghong023)).
- Collaboration guests no longer lose entries in the Agent Hub transcript viewer when a subagent transcript is pruned ([#21460](https://github.com/can1357/oh-my-pi/pull/21460) by [@sjawhar](https://github.com/sjawhar)).
- SDK sessions with a custom `agentDir` now save, read, and delete idle recaps in that directory’s journal. This also applies to archive `recaps()` and recap display on resume ([#20743](https://github.com/can1357/oh-my-pi/pull/20743) by [@sjawhar](https://github.com/sjawhar)).
- Codex quota errors and other provider failures during a background compaction handoff now trigger automatic retries and model fallback ([#22023](https://github.com/can1357/oh-my-pi/issues/22023)).

## [19.4.7] - 2026-12-06

### Added

- Added `completionPercent` to running task jobs in `ctx.getAsyncJobSnapshot()`, so extensions can show a subagent's latest completion estimate ([#15338](https://github.com/can1357/oh-my-pi/pull/15338) by [@ff-zeno](https://github.com/ff-zeno))
- Added `functions.<name>(…)` as an alias of `tool.<name>(…)` in Python and JavaScript eval cells, the spelling OpenAI models write unprompted ([#21212](https://github.com/can1357/oh-my-pi/pull/21212) by [@aktanazat](https://github.com/aktanazat))
- Added `renderGuidedGoalInterview()` (`goals/guided-interview`) so RPC and SDK hosts can start the `/guided-goal` interview without the TUI ([#16073](https://github.com/can1357/oh-my-pi/pull/16073) by [@oyty](https://github.com/oyty))
- Added `/cd` as an alias of `/move`, so relocating the session reads like the shell command it mirrors ([#18591](https://github.com/can1357/oh-my-pi/pull/18591) by [@iacore](https://github.com/iacore)).
- Extensions can await `ctx.getContextBreakdown()` to read the session's per-category context usage, including free space, the auto-compaction buffer, and the snapcompact wire savings ([#14208](https://github.com/can1357/oh-my-pi/pull/14208) by [@listellm](https://github.com/listellm)).
- Added a repeatable `--skill <path>` flag (SDK `skillPaths`) that loads a skill file or directory outside the discovery roots, also under `--no-skills`; it replaces a discovered skill of the same name ([#8766](https://github.com/can1357/oh-my-pi/issues/8766), [#21563](https://github.com/can1357/oh-my-pi/pull/21563) by [@JamieJ5926](https://github.com/JamieJ5926))
- Added a `skills` allowlist to agent definitions: subagents receive only the parent skills whose names match its entries (exact names or globs); `skills: []` passes none ([#21665](https://github.com/can1357/oh-my-pi/pull/21665) by [@alphastorm](https://github.com/alphastorm))

### Changed

- Exa web search with an API key now defaults to Exa's low-latency `lite` search with query-relevant highlights as snippets, instead of billed per-result summaries; set `exa.searchMode: full` for the previous summaries and synthesized answer ([#21444](https://github.com/can1357/oh-my-pi/pull/21444) by [@Xytronix](https://github.com/Xytronix))
- Running subagent rows in `wait` and `read proc://` now show an automatic retry in progress, such as `retrying 7/10 in 45s: <provider error>`, so a subagent that is only re-sending a failed request no longer reads as working ([#19015](https://github.com/can1357/oh-my-pi/pull/19015) by [@wolfiesch](https://github.com/wolfiesch))

### Fixed

- Fixed ACP clients (such as Zed) listing an empty history entry for every new session that was never prompted; such sessions are now hidden from `session/list` and deleted on `session/close` ([#22033](https://github.com/can1357/oh-my-pi/pull/22033))
- Fixed closing the `/btw`, `/omfg`, cleanse or command-report panel leaving a blank gap above the composer until the screen was redrawn
- Eval `commit` accepts `allowEmpty: true` (`allow_empty=True` in Python) to create a new commit with HEAD's tree when nothing is selected; other staged work stays staged ([#21558](https://github.com/can1357/oh-my-pi/pull/21558) by [@JamieJ5926](https://github.com/JamieJ5926), fixes [#21463](https://github.com/can1357/oh-my-pi/issues/21463)).
- Fixed `git worktree add` against a bare repository failing with `not a repository` when run through the bash tool: `omp worktree add` now finds a bare repository the way git does (also when it sits inside a checkout) and gives its worktrees a plain checkout ([#21995](https://github.com/can1357/oh-my-pi/pull/21995) by [@Xytronix](https://github.com/Xytronix))
- Python language servers such as pyright now see the project's installed packages: when the project has a `.venv` or `venv`, omp starts its language servers with that environment activated, instead of leaving pyright to report installed imports as unresolved unless the venv was activated before launching omp ([#21077](https://github.com/can1357/oh-my-pi/pull/21077) by [@XL-Lewis](https://github.com/XL-Lewis))
- Resume refreshes typo matches when the full session listing arrives ([#21700](https://github.com/can1357/oh-my-pi/pull/21700) by [@jchanghong023](https://github.com/jchanghong023))
- Images you paste into a prompt now show under your sent message in terminals that draw images (Kitty, iTerm2, SIXEL), not only in Tern; `terminal.showImages` hides them ([#9931](https://github.com/can1357/oh-my-pi/issues/9931), [#19185](https://github.com/can1357/oh-my-pi/pull/19185) by [@Skare69](https://github.com/Skare69))
- Fixed typing while `/loop` is active replacing the recurring loop prompt: typed input is now a one-off steer, `/loop <prompt>` replaces the prompt, and after Esc pauses the loop the next typed prompt resumes it ([#7348](https://github.com/can1357/oh-my-pi/issues/7348), [#21570](https://github.com/can1357/oh-my-pi/pull/21570) by [@JamieJ5926](https://github.com/JamieJ5926))
- Fixed `/export` splitting a quoted output path that contains spaces (`/export "my report.html"`) into two arguments ([#10785](https://github.com/can1357/oh-my-pi/pull/10785) by [@oleg494](https://github.com/oleg494))
- Fixed legacy memory banks being omitted from recall when their WAL sidecar files are missing ([#16694](https://github.com/can1357/oh-my-pi/issues/16694), [#21986](https://github.com/can1357/oh-my-pi/pull/21986) by [@holny](https://github.com/holny))
- Fixed functions exported with `export -f` not reaching bash 4.2 child shells (CentOS/RHEL 7): both the `BASH_FUNC_f%%` and `BASH_FUNC_f()` spellings are now exported and imported ([#21402](https://github.com/can1357/oh-my-pi/pull/21402) by [@jchanghong023](https://github.com/jchanghong023)).
- Fixed `@path` imports in `APPEND_SYSTEM.md` and `SYSTEM.md` being inserted into the system prompt as literal text instead of the imported file contents; an `--append-system-prompt` file path expands them too, while literal prompt text is left as is ([#17294](https://github.com/can1357/oh-my-pi/pull/17294) by [@Abelo9996](https://github.com/Abelo9996))
- Fixed provider tool descriptions being stripped off the wire when `inlineToolDescriptors` is `auto`/`on` and a custom `SYSTEM.md`, `SYSTEM_TEMPLATE.md`, or `systemPrompt` callback omits `{{toolInventory}}` ([#21939](https://github.com/can1357/oh-my-pi/pull/21939) by [@y0usaf](https://github.com/y0usaf))
- In RPC mode, a session change while a goal continuation turn's run waits on background work (for example a tree navigation) no longer starts a second continuation turn into that run. Before, the extra turn also left one continuation turn counted after the run ended, so the next turn nobody prompted did not restart the goal loop ([#21789](https://github.com/can1357/oh-my-pi/pull/21789) by [@sjawhar](https://github.com/sjawhar))
- Fixed `--model` failing with `Model "…" not found` for a model an extension registers when its id has a colon that is not a thinking level, such as a gateway's `auto:eea`; it now resolves once extensions load, as an id without a colon does. An unknown id with a thinking suffix (`id:high`) still fails at once ([#21963](https://github.com/can1357/oh-my-pi/pull/21963) by [@rolandrabben-prog](https://github.com/rolandrabben-prog))
- Fixed multi-second startup stalls when omp runs from a temp or cache directory with thousands of entries ([#20049](https://github.com/can1357/oh-my-pi/pull/20049) by [@arfoux](https://github.com/arfoux)).
- Fixed `/tree` indenting an unbranched conversation as if it had branches when the only other branches hold entries the current filter hides (such as model-usage records)
- Fixed memory growing with every tool call in a long session: tool cards removed from the transcript (compaction, session switch, fork, resume, a closed subagent view) are now released ([#22013](https://github.com/can1357/oh-my-pi/pull/22013) by [@H4vC](https://github.com/H4vC))
- Fixed finished bash runs staying in memory for the whole session through their transcript results ([#22014](https://github.com/can1357/oh-my-pi/pull/22014) by [@H4vC](https://github.com/H4vC))
- Fixed sessions that used the edit tool, subagents included, staying in memory after they ended; an edit that streamed its arguments but never ran is now cleaned up with its session ([#22012](https://github.com/can1357/oh-my-pi/pull/22012) by [@H4vC](https://github.com/H4vC))
- Fixed a batch `task` subagent that was started early while the call streamed, then dropped because the finished call changed, staying behind as a `parked` child with no output that never reported to its parent; it now ends as a killed agent ([#22001](https://github.com/can1357/oh-my-pi/issues/22001))
- Fixed subagent turns that stop after a tool result without answering or yielding being treated as successful or leaving their parent without a failure notice ([#22001](https://github.com/can1357/oh-my-pi/issues/22001))
- Fixed providers routed through an auth gateway (`transport: pi-native`) losing their gateway-listed models after a restart loaded them from the model cache ([#21930](https://github.com/can1357/oh-my-pi/issues/21930))
- Fixed `yield` answering only "expected object, received string" when `data` is a string of malformed JSON; the error now includes the parse failure and asks for the object or array itself ([#21982](https://github.com/can1357/oh-my-pi/pull/21982) by [@alphastorm](https://github.com/alphastorm))
- Fixed raw `read` ranges of text ending in a newline reporting a line number past the returned lines ([#21873](https://github.com/can1357/oh-my-pi/issues/21873))
- Fixed the daemon staying on an old build after an upgrade when tool steps were open at session start: a newer session now keeps retrying the upgrade with backoff while its connection lives, and deferred upgrades are logged ([#21943](https://github.com/can1357/oh-my-pi/issues/21943))
- Fixed `:raw` reads whose ranges all start past the end of the file returning an empty result instead of the beyond-end notice ([#21983](https://github.com/can1357/oh-my-pi/pull/21983) by [@alphastorm](https://github.com/alphastorm))
- Fixed `omp worktree clear` failing for unprivileged users on retained overlayfs workspaces whose mount was already gone ([#21749](https://github.com/can1357/oh-my-pi/issues/21749))
- Fixed the Nix package keeping an unused second copy of the native addon (146 MiB on x86_64-linux) in its runtime closure ([#22000](https://github.com/can1357/oh-my-pi/pull/22000) by [@shgew](https://github.com/shgew))
- Fixed auto-compaction in a session that used `eval` rewriting the whole session file to correct the compaction's token count, which froze the UI for seconds on large sessions; the divider's after-count, `/compact` included, now counts the eval state note from the start ([#21926](https://github.com/can1357/oh-my-pi/pull/21926) by [@will-bogusz](https://github.com/will-bogusz))

## [19.4.6] - 2026-12-06

### Fixed

- Fixed `/tree`'s Branches graph and the rewind page's branch map counting usage records, sampling changes and extension state (subagent spend, session exits) as branches, which buried a session's real branches under dozens of empty "nothing new yet" lanes
- Fixed the eval `commit` docs describing `commit()`'s result as `{ id, head, scope }`; it returns `sha`, `parent`, `subject`, `paths`, `indexNotes` and `remaining` ([#21979](https://github.com/can1357/oh-my-pi/pull/21979) by [@alphastorm](https://github.com/alphastorm))
- Fixed the rewind page's sibling column stopping at a prompt when a usage record was journaled under it after the reply
- Fixed a session waiting on a keyring prompt (e.g. an unanswered Secret Service unlock dialog) holding `agent.db`'s write lock for as long as the prompt stayed open, so every other omp start failed with `database is locked`; that failure now also says to close older omp sessions ([#21953](https://github.com/can1357/oh-my-pi/issues/21953))
- Fixed auto-compaction replaying a failed Anthropic server-side (`remote`) compaction several times, each after the provider's own retries, before trying the next method in `compaction.methodOrder`; it now moves to the next method after the first failure, instead of blocking the session for minutes ([#21885](https://github.com/can1357/oh-my-pi/issues/21885))
- Fixed pasting a Windows path (Explorer's quoted "Copy as path", `~\…`, `notes\mem\…`) or an `@` file mention of one opening the "Secret detected" dialog ([#21949](https://github.com/can1357/oh-my-pi/issues/21949), [#21965](https://github.com/can1357/oh-my-pi/issues/21965))
- Reading a bare `mcp://` now lists every connected MCP server's resources and URI templates instead of failing with `mcp:// URL requires a resource URI` ([#21957](https://github.com/can1357/oh-my-pi/issues/21957))
- Fixed a `find.enabled: auto` judge rejection that lands while the first request is in flight rewriting the system prompt on prefix-bound thinking models, which failed the next request with `Invalid signature in thinking block` ([#21918](https://github.com/can1357/oh-my-pi/issues/21918))
- Fixed Ghidra analysis on Windows opening a console window for each database when it uses the managed PyGhidra environment ([#21895](https://github.com/can1357/oh-my-pi/issues/21895))
- Fixed `agent://` saying "No final output yet" for a main agent, which never publishes one ([#21947](https://github.com/can1357/oh-my-pi/pull/21947) by [@JustasMasiulis](https://github.com/JustasMasiulis))
- Fixed `agent://` for a finished `/tan` showing its progress and "No final output yet" instead of its report ([#21946](https://github.com/can1357/oh-my-pi/pull/21946) by [@JustasMasiulis](https://github.com/JustasMasiulis))
- Fixed an agent's report being replaced by its closing "marked the todo done" line when a todo reminder arrived after it reported ([#21945](https://github.com/can1357/oh-my-pi/pull/21945) by [@JustasMasiulis](https://github.com/JustasMasiulis))
- Fixed the macOS `computer` tool's `apps.open` returning no sign that the app it opened without `activate` came in front of yours anyway: the result now holds your app in `inFrontOf` and the run output names both apps, so a script opening several items can stop at the first that does ([#21929](https://github.com/can1357/oh-my-pi/pull/21929) by [@will-bogusz](https://github.com/will-bogusz))
- Fixed resuming large sessions being slow on Windows ([#21922](https://github.com/can1357/oh-my-pi/pull/21922) by [@will-bogusz](https://github.com/will-bogusz))
- Fixed "Background job limit reached" not saying which agents hold the running jobs: it now lists them with a count each ([#21834](https://github.com/can1357/oh-my-pi/pull/21834) by [@itskaism](https://github.com/itskaism))
- Fixed the shared browser's start error showing Chrome's "Failed to create a ProcessSingleton" output when another browser, such as an older omp version's shared browser, still holds the project's browser profile; the error now names that browser and its pid (not on Windows) ([#21847](https://github.com/can1357/oh-my-pi/pull/21847) by [@tuschla](https://github.com/tuschla))

## [19.4.5] - 2026-12-05

### Added

- Every saved-reset spend attempt, automatic or from `/usage reset` and `omp usage reset`, is now recorded in the omp log, so it shows which process spent an account's reset and why ([#19626](https://github.com/can1357/oh-my-pi/pull/19626) by [@will-bogusz](https://github.com/will-bogusz))
- Added the local omp version to `omp auth-broker status`, flagging a broker that runs a different version ([#19592](https://github.com/can1357/oh-my-pi/pull/19592) by [@will-bogusz](https://github.com/will-bogusz))
- Added `usage.refreshInterval` (`30s`, `1m`, `5m`, `off`): how often omp polls provider usage endpoints for the status-line quota and account ranking; `off` stops background polls ([#21208](https://github.com/can1357/oh-my-pi/issues/21208), [#20812](https://github.com/can1357/oh-my-pi/issues/20812))
- Added `fallbackImageCountBudget` to `models.yml`: the per-request image limit for models no catalog rule or `imageCountBudget` covers (default 5), or `off` to send every image ([#20477](https://github.com/can1357/oh-my-pi/issues/20477))
- `/resume` folds a conversation's rewinds, edits and retries into one row that resumes its newest branch ([#21826](https://github.com/can1357/oh-my-pi/issues/21826))
- `/tree` has a Branches graph of where the session's branches part and end, and opens on it once a session has branched; Alt+B (`app.tree.graph`) swaps between it and the entry list, keeping the selection, and Tern shows the graph beside every tab ([#21826](https://github.com/can1357/oh-my-pi/issues/21826))
- In Tern, `/rewind` docks a clickable map of the current branch's split points, each counting the branches (and forked sessions) that leave it; fork columns count the branches under them ([#21826](https://github.com/can1357/oh-my-pi/issues/21826))
- Alt+E in `/resume` unfolds a conversation into its tree: the prompt each branch split after, and each resumable branch named by what it asked next ([#21826](https://github.com/can1357/oh-my-pi/issues/21826))

### Changed

- `/` command autocomplete ranks commands by frecency: recent uses count more than old ones, so commands you have stopped using drift down

### Fixed

- Fixed the browser's in-page dialog watcher renewing the page's user activation twice a second during runs, which let pages open popups and pass other activation checks no one made
- Fixed a PDF a link opened in a relay tab not being saved as the tab's download when Chrome's viewer took longer than 1.5s to show it
- Fixed `pty` commands and services ended by a signal exiting before the programs they ended were gone
- Fixed eval cells on a slow machine dropping file changes from their result while the change tracker was still starting
- Fixed pasting a Chinese or other non-Latin sentence with an English word in it (`为什么我的Docker容器启动之后马上就退出了`) opening the "Secret detected" dialog as a high-entropy token ([#21845](https://github.com/can1357/oh-my-pi/issues/21845))
- Fixed folded `ask` questions highlighting the options you did not pick; the picked option now carries the highlight ([#21602](https://github.com/can1357/oh-my-pi/issues/21602))
- Fixed the browser `tab.frame()` miss listing a malformed iframe URL with its raw control characters, and log redaction keeping credentials in an unparseable URL whose password holds `/` or `@`
- Fixed a saved reset the provider applied being recorded and reported as an error when omp then failed to write its reset marker
- Fixed isolated runs outside Git rejecting their own patch when a file's timestamp changed but its contents did not ([#21818](https://github.com/can1357/oh-my-pi/pull/21818) by [@jchanghong023](https://github.com/jchanghong023))
- Fixed two Evals starting together on Windows failing or hanging while both set up the touch hook ([#21819](https://github.com/can1357/oh-my-pi/pull/21819) by [@jchanghong023](https://github.com/jchanghong023))
- Fixed ACP `session/new`, `session/load` and `session/resume` failing on Windows when the client passes a `\\?\`-prefixed cwd ([#21783](https://github.com/can1357/oh-my-pi/issues/21783), [#21788](https://github.com/can1357/oh-my-pi/pull/21788) by [@koeria](https://github.com/koeria))
- Bash utility builtins (`touch`, `cp`, `mkdir`, …) keep non-UTF-8 file name operands as the bytes the shell expanded instead of replacing them with U+FFFD ([#21785](https://github.com/can1357/oh-my-pi/issues/21785), [#21786](https://github.com/can1357/oh-my-pi/pull/21786) by [@zhaob1n](https://github.com/zhaob1n))
- Sessions launched with flags are resumed again after a Rex restart: the OSC 7577 resume report puts `--restore` right after the command ([#21769](https://github.com/can1357/oh-my-pi/issues/21769), [#21787](https://github.com/can1357/oh-my-pi/pull/21787) by [@koeria](https://github.com/koeria))
- A kept-alive subagent restarted by an advisor now delivers its revised result to the parent when it consumed a parent steer ([#21768](https://github.com/can1357/oh-my-pi/issues/21768), [#21806](https://github.com/can1357/oh-my-pi/pull/21806) by [@koeria](https://github.com/koeria))
- A new session whose memory context reset fails (Mnemopi, Hindsight) keeps answering prompts instead of going silent ([#21762](https://github.com/can1357/oh-my-pi/pull/21762) by [@sjawhar](https://github.com/sjawhar))
- Fixed a background job or subagent's status chip appearing inside longer words in replies (a job named `run` chipped "running"), and inside code, paths and links
- Fixed macOS background drags reporting success when their slider or scroll bar did not move; a web slider finished by a press at the release has its value named in the drag's output ([#19195](https://github.com/can1357/oh-my-pi/pull/19195) by [@will-bogusz](https://github.com/will-bogusz))
- Fixed `computer` results repeating the macOS secure-input note on every run while a password field kept focus; it now comes in full with the first run after secure input turns on or its holder changes, and later runs while it holds carry a one-line reminder ([#21667](https://github.com/can1357/oh-my-pi/pull/21667) by [@will-bogusz](https://github.com/will-bogusz))
- Fixed `eval` results leaving out the cell's `log()` lines, which reached only the user's status display, so a cell that only logged read as `(no output)` to the model; the result now carries them after the printed text, in Python and JavaScript ([#21678](https://github.com/can1357/oh-my-pi/pull/21678) by [@will-bogusz](https://github.com/will-bogusz))
- Fixed browser `tab.waitFor` and `tab.waitForSelector` (and their frame versions) given a `timeout` waiting it out on a selector Chromium cannot parse; they fail at once, as without one ([#21662](https://github.com/can1357/oh-my-pi/pull/21662) by [@will-bogusz](https://github.com/will-bogusz))
- Fixed the browser tool's `tab.frame()` refusing a miss without saying which frames exist on Chromium, WebKit and Tern tabs: the refusal lists the page's child frames by name and URL, without each URL's query or fragment, and names the `iframe[src*="…"]` selector that picks a frame by part of its `src` ([#21795](https://github.com/can1357/oh-my-pi/pull/21795) by [@will-bogusz](https://github.com/will-bogusz))
- Fixed DeepSeek V4.1 Flash getting its snapcompact archive as image frames whose 8px glyphs it can barely read: it now reads the archive's text, as a model without image input does, and its own snapcompact compaction sizes the archive by that text. Screenshots and other images it is sent still go as images ([#21647](https://github.com/can1357/oh-my-pi/pull/21647) by [@will-bogusz](https://github.com/will-bogusz))
- Fixed the compaction check before a resumed session's first request, and the fit check for a retry or switch onto a model on another compaction boundary, counting a snapcompact archive's frames for a model that reads its text instead (a model without image input, or DeepSeek V4.1 Flash) ([#21647](https://github.com/can1357/oh-my-pi/pull/21647) by [@will-bogusz](https://github.com/will-bogusz))
- A snapcompact archive is now re-rendered in the frame shape of the model reading it after a model switch, from its kept text, instead of sending the frames drawn for the model that compacted: a Gemini model after GPT gets Gemini's 2048 px frames, and a model given its own `snapcompactShape` gets that shape. Switching back sends the original frames. When no installed font can draw that model's frames, it reads the archive as text within its share of the window, as compaction falls back to text ([#19620](https://github.com/can1357/oh-my-pi/pull/19620) by [@will-bogusz](https://github.com/will-bogusz))
- Fixed a subagent's `browser.open` taking over a tab another agent opened under the same name: it drove the other agent's page, or, on another browser, was told to close it. The open is now refused and names the agent that holds the tab; a subagent can still reuse a tab its parent opened, as it is ([#21676](https://github.com/can1357/oh-my-pi/pull/21676) by [@will-bogusz](https://github.com/will-bogusz))
- The `computer` tool's guidance now says `UserIntervened` also comes from Windows takeovers, which wait for you to pause before they start ([#20019](https://github.com/can1357/oh-my-pi/pull/20019) by [@will-bogusz](https://github.com/will-bogusz))
- Fixed quitting printing the "Resume this session with" hint before omp finished handing the terminal back, so the last screen update and terminal resets landed after the hint; `/restart` likewise waits for the hand-back before starting the new process ([#21829](https://github.com/can1357/oh-my-pi/pull/21829) by [@oshinop](https://github.com/oshinop))
- Fixed Auto-Learn capture running indefinitely in the background: each capture stops after `autolearn.maxTurns` model requests (default 10), or earlier when it keeps repeating a tool call, and shows a notice saying why ([#21828](https://github.com/can1357/oh-my-pi/issues/21828))
- Fixed Node and Bun programs run from the bash tool in an interactive Windows session reporting `process.connected` as `true`, because they inherited omp's restart-supervisor IPC channel ([#21748](https://github.com/can1357/oh-my-pi/issues/21748))

## [19.4.4] - 2026-12-04

### Added

- The model hub (Alt+M) shows the price vs intelligence chart atop the All models screen's side column when the terminal is wide enough

### Changed

- `/settings` now explains that turning off Todo Reminders also turns off Mid-Run Todo Nudges ([#21649](https://github.com/can1357/oh-my-pi/pull/21649) by [@freeformz](https://github.com/freeformz))
- `--help` lists OpenCode Zen and Umans AI Coding Plan under their new names, OpenCode Console and Umans AI
- Model frontier charts color models assigned to a role as their own "Assigned" group and name the roles on hover; the smartest/cheapest/fastest labels are gone

### Fixed

- Fixed hashline edits that repeat a file's `[path]` header writing the second section's first rows into the first section's last edit (follow-up to [#21606](https://github.com/can1357/oh-my-pi/pull/21606))
- Fixed the hashline "never displayed" rejection not saying when to re-read with `:raw` (follow-up to [#21606](https://github.com/can1357/oh-my-pi/pull/21606))
- Bash and eval no longer wait for daemon startup when the operating system denies access to the daemon socket ([#21720](https://github.com/can1357/oh-my-pi/pull/21720) by [@mrcfps](https://github.com/mrcfps)).
- Fixed `ask` dialogs (extension `askDialog`, `/ratchet` approvals) cutting a long question to four rows with no visible way to read the rest: a `Ctrl+O expand`/`collapse` hint now shows under the cut text ([#21743](https://github.com/can1357/oh-my-pi/issues/21743))
- Fixed `bun run dev` on Windows failing with `ENOENT … Could not change directory to "packages/coding-agent"`
- Fixed the `computer` tool guide not saying that `windows()` record ids are strings, so agents compared them with numbers (`w.id === 39452`) and never matched ([#21677](https://github.com/can1357/oh-my-pi/pull/21677) by [@will-bogusz](https://github.com/will-bogusz))
- Fixed fuzzy replace-all hanging on empty files or trailing blank lines ([#21620](https://github.com/can1357/oh-my-pi/pull/21620) by [@dogac-fal](https://github.com/dogac-fal))
- In Tern, turning the Agents tray off and back on now updates the cards of agents that finished meanwhile, and the HUD pills count agents while the tray is off ([#21582](https://github.com/can1357/oh-my-pi/pull/21582) by [@Xytronix](https://github.com/Xytronix))
- Extensions that handle `session.compacting` now merge their `context` and `preserveData` instead of the last handler discarding the others ([#20004](https://github.com/can1357/oh-my-pi/issues/20004), [#21546](https://github.com/can1357/oh-my-pi/pull/21546) by [@JamieJ5926](https://github.com/JamieJ5926))
- Fixed browser `tab.extract({format: "text"})`, and Python `tab.extract(format="text")`, failing with "produced empty [object Object] content": an options object passed alone is read as the options, and an unknown format such as `"outline"` is refused with the valid ones named ([#21658](https://github.com/can1357/oh-my-pi/pull/21658) by [@will-bogusz](https://github.com/will-bogusz))
- A selective commit no longer adopts a staged rename when more than one source or destination matches, so a file staged independently is left as is with a note instead of being overwritten (follow-up to [#20298](https://github.com/can1357/oh-my-pi/issues/20298), [#21693](https://github.com/can1357/oh-my-pi/pull/21693) by [@jchanghong023](https://github.com/jchanghong023))
- Legacy Streamable HTTP MCP servers that send notifications without event ids, or that close their notification stream after each event, keep delivering notifications: omp reopens the stream instead of going silent ([#21699](https://github.com/can1357/oh-my-pi/pull/21699) by [@jchanghong023](https://github.com/jchanghong023))
- A `*** Paste` after a rejected `*** Cut` reports that nothing is cut instead of moving the block of an earlier cut ([#21692](https://github.com/can1357/oh-my-pi/pull/21692) by [@jchanghong023](https://github.com/jchanghong023))
- A bash script read from standard input no longer runs a half-parsed command or here-document when a line exceeds the input limit ([#21691](https://github.com/can1357/oh-my-pi/pull/21691) by [@jchanghong023](https://github.com/jchanghong023))
- A subagent that `omp --restore` revives and that answers with `yield` reaches its parent once, as its job, instead of a second time as `<id>-2` ([#21739](https://github.com/can1357/oh-my-pi/pull/21739) by [@AdamDureyAtWillship](https://github.com/AdamDureyAtWillship))
- Fixed models found by `openai-models-list`, `proxy` or `litellm` discovery sending no `reasoning_effort` when another provider's bundled row for the same model does not take it, which showed once `compat.thinkingFormat`, `compat.reasoningDisableMode` or `type` stopped thinking probes ([#21664](https://github.com/can1357/oh-my-pi/pull/21664) by [@byhow](https://github.com/byhow))
- Fixed models found by `openai-models-list` discovery sending the `reasoning_effort` values another provider's bundled row for the same model uses (for example `high` in place of `xhigh`) instead of the levels you picked ([#21664](https://github.com/can1357/oh-my-pi/pull/21664) by [@byhow](https://github.com/byhow))
- Pasting several image paths or Finder file URLs and pressing Enter immediately now submits with every attachment in the draft instead of a partial batch, and a pasted video whose preview fails keeps its original path in the same submission ([#21701](https://github.com/can1357/oh-my-pi/pull/21701) by [@jchanghong023](https://github.com/jchanghong023)). Esc or Ctrl+C cancels a paste that is still loading, keeping its unloaded paths as text, and a video preview gives up after 30 seconds
- Fixed the browser relay's "No local omp browser relay found" error sending agents to open Chrome when it was already open; it now lists each repair, including re-registering the native host without restarting Chrome, and flags a native host launcher that cannot run ([#21663](https://github.com/can1357/oh-my-pi/pull/21663) by [@will-bogusz](https://github.com/will-bogusz))
- Fixed `omp browser-relay install` leaving a native host launcher that had lost its execute permission, so Chrome still could not start the relay ([#21663](https://github.com/can1357/oh-my-pi/pull/21663) by [@will-bogusz](https://github.com/will-bogusz))
- Fixed browser `tab.extract()` failing with "found no readable content" on pages with little article text, such as a sign-in form; it now returns the page's text in every browser backend ([#21657](https://github.com/can1357/oh-my-pi/pull/21657) by [@will-bogusz](https://github.com/will-bogusz))
- Fixed browser `request(id)` returning GraphQL (`application/graphql`) and NDJSON (`application/x-ndjson`) response bodies as `{ base64 }` instead of text ([#21666](https://github.com/can1357/oh-my-pi/pull/21666) by [@will-bogusz](https://github.com/will-bogusz))
- A tool call whose arguments have the wrong types (for example `edit` with `edits` as a string) shows the generic tool card instead of crashing omp
- In Tern with Fold work on, background-job notices and late diagnostics fold into the work run around them instead of splitting it
- A memory embedding model load that times out no longer leaves the stuck worker leased: the next load starts on a fresh worker, and the daemon stops a worker that never finishes starting
- The Transformers and speech-to-text runtimes reinstall when an earlier install left their native packages missing, instead of failing every load
- LSP rename in a workspace reached through a symlink or junction names files as the language server opened them, so the renamed file's open document is closed instead of left stale
- Models listed by hand in `models.json` for a custom provider no longer take another provider's `reasoning_effort` settings for the same model, so the thinking level you pick is sent
- A retry that ends because the retry budget ran out, a refusal, or a hard error now also names the fallback models skipped because their context window could not hold the conversation
- Browser `tab.extract()` text no longer includes hidden content (closed `<details>`, `hidden`, `display:none`, `aria-hidden`), matching its markdown, and a selection holding only hidden content returns nothing
- With symlinked ancestors, LSP rename reports that the link itself moved rather than its target, and a dangling final symlink is moved instead of being reported missing ([#21698](https://github.com/can1357/oh-my-pi/pull/21698) by [@jchanghong023](https://github.com/jchanghong023))
- Parallel `web_search` and URL reading use Parallel's GA `/v1/search` and `/v1/extract` endpoints and its new MCP host instead of the beta endpoints ([#21601](https://github.com/can1357/oh-my-pi/pull/21601) by [@RowanAldean](https://github.com/RowanAldean))
- A browser relay chat whose Chrome service worker died without disconnecting no longer leaves its `omp --mode rpc` process running: the native host stops it after 5 minutes without a heartbeat ([#21726](https://github.com/can1357/oh-my-pi/issues/21726), [#21741](https://github.com/can1357/oh-my-pi/pull/21741) by [@koeria](https://github.com/koeria))
- Fixed parked task subagents keeping their disposed session and tool output in memory when spawned with a per-call `model` or under `models.offline` ([#21723](https://github.com/can1357/oh-my-pi/issues/21723))
- Fixed the Agent Hub hiding a running security scan's coordinator and reviewers; the scan's spend now counts toward the session's subagent spend ([#21715](https://github.com/can1357/oh-my-pi/issues/21715))
- Fixed stdio MCP servers of both protocol eras built on the TypeScript SDK v2 (e.g. `@upstash/context7-mcp`) being recorded as handshake-era and started once per session instead of shared ([#21673](https://github.com/can1357/oh-my-pi/issues/21673))
- A prewalk handoff off Gemini sends the next model its tool descriptions, so Bedrock no longer rejects the first request after the handoff ([#21651](https://github.com/can1357/oh-my-pi/pull/21651) by [@akhosravian](https://github.com/akhosravian))
- OSC 7577 session restore and `/restart` name the launcher you started omp through (e.g. mise's `latest/omp`, Homebrew's `bin/omp`) instead of its versioned install path, so terminals can still resume the session after the old version is pruned ([#21641](https://github.com/can1357/oh-my-pi/issues/21641))
- Fixed unseen-line edit rejections to ask for the exact range to anchor, with `:raw` when a line was truncated ([#21606](https://github.com/can1357/oh-my-pi/pull/21606) by [@Xytronix](https://github.com/Xytronix))
- Fixed a malformed op header at the top of a section (`PUT 184*=192:`) being reported as a body row with no hunk header; it is now reported as a malformed header with the valid op shapes ([#21606](https://github.com/can1357/oh-my-pi/pull/21606) by [@Xytronix](https://github.com/Xytronix))
- Fixed prompt history failing every write ("Prompt history could not be saved"), across restarts too, once its full-text index was damaged: the failing write now quarantines the store, copies its readable prompts into a fresh one and retries ([#21611](https://github.com/can1357/oh-my-pi/pull/21611) by [@Xytronix](https://github.com/Xytronix))
- Fixed notebook edits saving new cells without IDs and rounding some unchanged metadata decimals to the wrong value ([#21621](https://github.com/can1357/oh-my-pi/pull/21621) by [@dogac-fal](https://github.com/dogac-fal)).
- Fixed files that Git checks out through Bash or eval (`git worktree add`, `clone`, `checkout`, `switch`, `reset`) appearing as Write or Edit cards and being recorded for `/commit`. A file is skipped only when it changed exactly as Git's latest checkout, reset, merge or pull changed it; discarding uncommitted work, or writing and committing in one command, still shows ([#21612](https://github.com/can1357/oh-my-pi/issues/21612))
- `/debug` → Clear: artifact cache removes only saved tool outputs from sessions unused for 30 days. It keeps transcripts, subagent transcripts, drafts, `/btw` conversations, and all other files. The confirmation counts saved tool outputs ([#21361](https://github.com/can1357/oh-my-pi/issues/21361), [#21475](https://github.com/can1357/oh-my-pi/pull/21475) by [@sjawhar](https://github.com/sjawhar)).
- An approved plan tells the agent to track its steps with `todo` again when the `todo` tool is enabled ([#21583](https://github.com/can1357/oh-my-pi/pull/21583) by [@Xytronix](https://github.com/Xytronix))
- The leftover-process reminder no longer suggests `o2ctl services add` when `launch.enabled` is off, where that command always fails ([#21583](https://github.com/can1357/oh-my-pi/pull/21583) by [@Xytronix](https://github.com/Xytronix))
- The edit, `recall`, `memory_edit`, `security_scan`, autoresearch and output-shaping prompts no longer state tool names, error messages, fields and thresholds the code does not have ([#21583](https://github.com/can1357/oh-my-pi/pull/21583) by [@Xytronix](https://github.com/Xytronix))
- `openai-models-list`, proxy, and LiteLLM fallback discovery now read a row's flat `context_window`, so a gateway model whose id is absent from the bundled catalog no longer shows the 128K discovery default when it advertises a larger window ([#21581](https://github.com/can1357/oh-my-pi/pull/21581) by [@rmagur1203](https://github.com/rmagur1203)).
- Find previews no longer crash OMP when `grep_keywords` is not an array of strings ([#21566](https://github.com/can1357/oh-my-pi/pull/21566) by [@sauerdaniel](https://github.com/sauerdaniel)).
- In Tern with Fold work on, an IRC message (a parent agent's message, an incoming DM, an auto-reply, relayed or pool traffic) no longer splits the work run around it into separate `Worked for` rows: it folds into the run as a note ([#21508](https://github.com/can1357/oh-my-pi/pull/21508) by [@Xytronix](https://github.com/Xytronix))
- Antigravity CLI login over RPC now directs users to the terminal UI for masked authorization codes instead of telling them to retry ([#21554](https://github.com/can1357/oh-my-pi/issues/21554)).
- When a rate-limit wait ends a retry and every fallback model was skipped because its context window could not hold the conversation, the error now names those fallbacks ([#21531](https://github.com/can1357/oh-my-pi/issues/21531), [#21568](https://github.com/can1357/oh-my-pi/pull/21568) by [@JamieJ5926](https://github.com/JamieJ5926)).
- The ask card stays within a one- or two-row dock instead of drawing past the terminal, leaving the composer on screen ([#12398](https://github.com/can1357/oh-my-pi/issues/12398), [#21486](https://github.com/can1357/oh-my-pi/pull/21486) by [@JamieJ5926](https://github.com/JamieJ5926))
- Memory recall and shutdown no longer hang indefinitely when the local embedding worker never finishes starting; the load fails after 15 minutes instead ([#12276](https://github.com/can1357/oh-my-pi/issues/12276), [#21552](https://github.com/can1357/oh-my-pi/pull/21552) by [@JamieJ5926](https://github.com/JamieJ5926)).
- In RPC mode, a client that stops reading stdout can no longer fill the disk or keep the process from exiting: the output spool holds at most 128 MiB of undelivered output, and shutdown gives up on pending output after 30 seconds without progress, exiting with code `1` ([#21437](https://github.com/can1357/oh-my-pi/pull/21437) by [@Xytronix](https://github.com/Xytronix))

## [19.4.3] - 2026-12-04

### Added

- Added the `compat.supportsNoneToolChoice` boolean option to the `models.yml` schema for Anthropic-compatible endpoints that ignore `tool_choice: { type: "none" }` ([#21592](https://github.com/can1357/oh-my-pi/pull/21592) by [@eggpeat](https://github.com/eggpeat)).
- "Progress updates instead of summaries" setting (Model → Thinking): Claude Fable 5, Mythos 5.1+, Opus 5.5 and Sonnet 5.5 show short notes between tool calls in place of thinking summaries.
- "Anthropic Cache Keepalive" setting (Model → Retry & Fallback): keeps a Claude subscription session's prompt cache warm while you are active, where Anthropic offers it.
- Added `tools.approvalKeys: strict` so approval prompts ignore Enter and the arrow keys and answer only to a click, the approve key (Ctrl+Enter) or Esc ([#21419](https://github.com/can1357/oh-my-pi/issues/21419))
- Added `agent://peers` details (cwd, session file and ID, last activity) and `agent://peers?json` ([#21567](https://github.com/can1357/oh-my-pi/issues/21567))
- Added `--agent-name <name>` to set the agent name that rule `agents` scoping matches in `--mode rpc` / `-p` sessions ([#21415](https://github.com/can1357/oh-my-pi/issues/21415))
- Added a per-pool `freshAgents` option to eval `workpool()` (Python `fresh_agents`) that overrides `eval.workpool.freshAgents` ([#16699](https://github.com/can1357/oh-my-pi/issues/16699))
- Added `eval.envPassthrough.names` and `eval.envPassthrough.prefixes` to pass extra environment variables to Python eval kernels; provider API keys stay blocked ([#14960](https://github.com/can1357/oh-my-pi/issues/14960))
- Added an `inject` option to the RPC `btw` command; the completed `btw_record` frame carries the parsed `<inject>` prompt ([#21389](https://github.com/can1357/oh-my-pi/issues/21389))
- Added `/session unpin` to drop an account pinned with `/session pin` ([#21368](https://github.com/can1357/oh-my-pi/issues/21368))
- Added opt-in `input.confirmClear` (`off` / `double` / `confirm`) so Ctrl+C asks before clearing a non-empty prompt ([#21547](https://github.com/can1357/oh-my-pi/issues/21547))
- Added opt-in `input.confirmInterrupt` so Esc asks before stopping a running main-agent turn ([#21229](https://github.com/can1357/oh-my-pi/issues/21229))
- Added a `platforms` field to MCP server entries; servers for other operating systems are skipped and listed under "Other platforms" in `/mcp list` ([#20909](https://github.com/can1357/oh-my-pi/issues/20909))
- Added `--only-mcp <names>` and `mcp.allowedServers` to limit a session to named MCP servers ([#19573](https://github.com/can1357/oh-my-pi/issues/19573))
- Added `lsp.projectConfig`, `lsp.localBinaries` and `lsp.workspaceDiagnostics` (user config only) to stop a project from supplying LSP config, server binaries, or workspace diagnostic commands ([#18204](https://github.com/can1357/oh-my-pi/issues/18204))
- Added `task.maxEffortByModel` to cap subagent thinking effort per model, including retry fallbacks ([#16728](https://github.com/can1357/oh-my-pi/issues/16728))
- The AutoQA consent prompt now shows the report it would send before you allow sharing ([#17217](https://github.com/can1357/oh-my-pi/issues/17217))
- Added agent frontmatter `memory: false` to run a subagent without memory recall, memory tools, or auto-learn ([#19785](https://github.com/can1357/oh-my-pi/issues/19785))
- Added `task.peerMessaging`; set it to `false` to stop subagents messaging peers and the main agent ([#20963](https://github.com/can1357/oh-my-pi/issues/20963))
- Added `live.sleepPrevention` (`off`/`idle`/`display`) to keep the machine awake for a connected `/live` call ([#21221](https://github.com/can1357/oh-my-pi/issues/21221))
- Added `tui.titlePrefix` to put a marker (e.g. a per-profile emoji) in front of the live terminal title ([#20839](https://github.com/can1357/oh-my-pi/issues/20839))
- Added `launch.ownerNotifications`; set it to `false` so bash services stay in `proc://` without sending exit or notify events to a session ([#21015](https://github.com/can1357/oh-my-pi/issues/21015))
- Added `mcp.acpServers` to load named on-disk MCP servers into ACP sessions alongside the host's `mcpServers` ([#16783](https://github.com/can1357/oh-my-pi/issues/16783))
- Extensions can hide skills from the `<skills>` listing with `ctx.hideSkill(name)` / `ctx.unhideSkill(name)` and read `ctx.skills`; hidden skills stay loadable ([#21279](https://github.com/can1357/oh-my-pi/issues/21279))
- Extensions can read the composer's Vim mode, pending command and Visual selection through `ctx.ui.composer.vimState()` and `onVimChange()` ([#20861](https://github.com/can1357/oh-my-pi/issues/20861))
- Extensions can answer tool approvals on the user's behalf, for example from another device; the first answer wins and the terminal dialog closes with a notice ([#21356](https://github.com/can1357/oh-my-pi/pull/21356) by [@Rinai-R](https://github.com/Rinai-R))

### Fixed

- On Windows the bash tool resolves paths the way Git Bash does: `test -x`, `ls`, `stat` and running `dir/java` find `dir/java.exe`, so Gradle, `gradlew` and Maven accept `JAVA_HOME`; `/usr/bin`, `/bin` and `/etc` reach Git's install, so `/usr/bin/env` and `#!/usr/bin/env` scripts run; and `/tmp` is the temp directory in shell builtins as in the utilities ([#18937](https://github.com/can1357/oh-my-pi/issues/18937))
- Fixed `tui.autoGraph` chart category names running into the bars, and bold group names into their members, when the chart sets in DejaVu Sans ([#16623](https://github.com/can1357/oh-my-pi/issues/16623))
- Plan Review's `a` annotates the plan line the cursor is on, so after End it reaches the plan's final lines and every line of a plan taller than the screen can be annotated ([#21394](https://github.com/can1357/oh-my-pi/issues/21394), [#21496](https://github.com/can1357/oh-my-pi/pull/21496) by [@JamieJ5926](https://github.com/JamieJ5926))
- `/login` shows the sign-in link under the dialog box without borders, so selecting it in the terminal copies only the URL ([#21550](https://github.com/can1357/oh-my-pi/issues/21550))
- Resumed sessions reuse the memory block from their first request, so a lesson learned in another session no longer rewrites the prompt cache ([#15704](https://github.com/can1357/oh-my-pi/issues/15704), [#21557](https://github.com/can1357/oh-my-pi/pull/21557) by [@JamieJ5926](https://github.com/JamieJ5926))
- Fixed subagents in the parent's working directory editing the wrong checkout: they are told where relative paths resolve and to use absolute paths for another checkout ([#13370](https://github.com/can1357/oh-my-pi/issues/13370))
- Fixed attached sessions launching redundant daemons during an in-place daemon upgrade or after a daemon exit ([#21595](https://github.com/can1357/oh-my-pi/issues/21595))
- Fixed browser `tab.type()` refusing a field whose focus handler opens a picker with its own input; the keys now go to the picker's input, as a user's would
- Fixed relay `tab.waitForDownload()` returning a download that finished before the wait without letting the site start more downloads, so Chrome's "download multiple files" prompt could still appear
- Fixed an ACP client disconnecting right after `session/new` causing an unhandled error when omp sent the session's first updates
- Fixed `/fork pane` and `/fork tab` in Herdr desktop app terminals reporting that no multiplexer was detected; they now open the fork as a pane of the current tab or a new tab of the current space ([#21387](https://github.com/can1357/oh-my-pi/issues/21387))
- Fixed thinking, replies and tool-call previews arriving only once each block finished while secret redaction is on; they stream again, holding back only text that may still be part of a secret
- Fixed the raw SSE debug view staying empty while secret redaction is on; provider frames are now shown with secrets masked
- Fixed Bash and eval file-change previews freezing the terminal on large edits; changes that exceed the preview limit are still listed
- Fixed terminal pauses when loading Git tags in repositories with many tags
- Fixed todo "Task not found" errors to explain tasks are named by exact text and list open task labels ([#20822](https://github.com/can1357/oh-my-pi/issues/20822))
- Fixed omp crashing on startup on Windows when a junction-linked plugin is refused (e.g. inside Tern or over SSH); the plugin is now skipped with a warning ([#14315](https://github.com/can1357/oh-my-pi/issues/14315))
- Fixed Cursor sessions growing by megabytes per turn: server records are stored once in the session blob store ([#15816](https://github.com/can1357/oh-my-pi/issues/15816))
- Fixed the RPC backpressure spool growing to tens of GB by merging streaming deltas while the host lags ([#16139](https://github.com/can1357/oh-my-pi/issues/16139))
- Fixed browsers launched through `app.path` running forever after their tabs closed without `kill`; they now end with the session that opened them ([#15953](https://github.com/can1357/oh-my-pi/issues/15953))
- Fixed `/usage` showing pooled quota as available when an account's exhausted longer window blocks its shorter ones ([#20085](https://github.com/can1357/oh-my-pi/issues/20085))
- Stopped warning when default local model servers aren't running. Sessions share a one-minute retry window; manual refresh still probes immediately.
- Fixed `glob` returning nothing for names with spaces or literal braces, and explained when a path was split into several entries ([#12179](https://github.com/can1357/oh-my-pi/issues/12179))
- Fixed block edits anchored at the first `///` or `/** */` doc comment of a C#, C++, TypeScript or Java declaration being refused as a single-line block ([#16360](https://github.com/can1357/oh-my-pi/issues/16360))
- Fixed read-only task subagents arming prewalk and getting nudges they cannot act on ([#16385](https://github.com/can1357/oh-my-pi/issues/16385))
- Fixed the daemon client respawning a daemon on every dial when it cannot bind its endpoint, writing one fatal log per attempt; start failures now back off and log once ([#19628](https://github.com/can1357/oh-my-pi/issues/19628))
- Fixed `lsp diagnostics` reporting OK while a language server is still indexing; `lsp status` shows the open progress ([#17716](https://github.com/can1357/oh-my-pi/issues/17716))
- Fixed the shared LSP daemon not saying why one server split into several identities; `lsp status` names the differing inputs ([#21540](https://github.com/can1357/oh-my-pi/issues/21540))
- Fixed terminal pauses when preparing shell command visualizations and replay
- Fixed bash results storing the whole shell trace in session files; the saved trace keeps only its newest replay records ([#21490](https://github.com/can1357/oh-my-pi/issues/21490))
- Fixed saved bash traces keeping expanded arguments and assignment values ([#18709](https://github.com/can1357/oh-my-pi/issues/18709))
- Fixed bash runs silently losing their output tail when the native output stream stopped early; the result now carries an `[output incomplete …]` notice ([#18250](https://github.com/can1357/oh-my-pi/issues/18250))
- Fixed `lsp` reporting "no pyproject.toml … in the file's directory or its parents" for files in a project outside the session directory; a root marker above the file now starts that server from PATH (never from the other project's `.venv` or `node_modules`) ([#21604](https://github.com/can1357/oh-my-pi/issues/21604))
- In a Tern pane, Stencil services (Spotlight, `omp stream`, `omp clip`, `omp skill`) use the Stencil account Tern is signed in to when omp has no Stencil `/login` or `STENCIL_API_KEY`; Tern keeps the refresh token and hands omp short-lived access tokens.
- Tool approvals answered in an ACP client are now saved in the session file like terminal approvals, so `omp stats` and session observers can see them and tell when a session is waiting on the client's permission dialog
- Pasting a file name or readable slug such as `PrayStation_POEM_6_DOME_v2.mp4` no longer triggers "Secret detected (High-entropy token)" ([#21586](https://github.com/can1357/oh-my-pi/issues/21586))
- A project's `AGENTS.md` or `CLAUDE.md` now loads when the repository root (or the working directory, outside a repository) has a name starting with `.`, such as a dotfiles repository cloned to `~/.dotfiles` ([#21590](https://github.com/can1357/oh-my-pi/issues/21590))

## [19.4.2] - 2026-12-03

### Breaking Changes

- `/slow` now toggles slow mode without arguments and accepts `on` or `off`. Use `/session info` to check slow mode and the fast tier; `/slow status` was removed.
- Replace `images.autoResize: false` with `images.noAutoResize: true` to keep attachments at their original size. Images resize by default, and the old setting is not migrated ([#18196](https://github.com/can1357/oh-my-pi/issues/18196), [#20432](https://github.com/can1357/oh-my-pi/pull/20432) by [@JamieJ5926](https://github.com/JamieJ5926)).
- Browser `select()` now returns the selected option as `{value, label, index}`, `null` when none is selected, or an array of option objects for a multi-select, instead of an array of values.
- RPC `switch_session` now takes `sessionId` instead of `sessionPath`, using the same ID lookup as `--resume <id>`.

### Added

- An opt-in `input.confirmExit` gate (off by default) for the exit chord on an empty editor: `double` asks for a second `Ctrl+D` within a short window (like double `Ctrl+C`), and `confirm` shows a yes/no dialog whose default keeps the session ([#21378](https://github.com/can1357/oh-my-pi/issues/21378), [#21465](https://github.com/can1357/oh-my-pi/pull/21465) by [@koeria](https://github.com/koeria))
- Pasted credentials become lock chips before entering the draft. Save them by name for `@s:` autocomplete, or leave the name blank for a session-only secret. Manage saved IDs with `/secrets` or `omp secrets`. `secrets.enabled: on` also scans configured and credential-shaped values; `off` disables protection.
- Images, videos, pasted text, model tags, skills, mentions, and secrets keep their chips through the editor, queue, transcript, and RichText clipboard in omp and Tern. Numbered chips show the icon before `#N` and stay colored inside inline code.
- Replies can cite attachments, pasted blocks, and tagged models as `$$IMG1$$`, `$$VID1$$`, `$$ATT1$$`, or `$$MDL1$$`; they render as chips whose hover card previews the image, block, or model in Tern. Short pastes collapsed while drafting now send as plain text.
- Set a provider's `type` in `models.yml` to a serving engine (`vllm`, `sglang`, `tensorrt-llm`, `dynamo`, `lmdeploy`, `mlx-lm`, `mistral.rs`, `tabbyapi`, `koboldcpp`, `localai`, `xinference`, `llama.cpp`, `lm-studio`, or `ollama`) or gateway (`litellm` or `openrouter`) to give a custom-named endpoint that engine's or gateway's model rules, such as how thinking is turned off; `api` then defaults to `openai-completions`. Custom-named `ollama` and `lm-studio` discovery providers now get their engine's rules too, and a provider named after an engine (`vllm-fast`, `acme-sglang`) gets its rules without `type`. An unknown `type` or `compat.reasoningDisableMode` maps to the closest known value with a warning (`vLLM` → `vllm`, `aphrodite` → `vllm`, `none` → `none-effort`) instead of failing the file. `compat.thinkingFormat` now accepts `kimi` and `chat-template`.
- Custom OpenAI-compatible providers without a `type` now have their serving engine or gateway detected. Detection uses only GET requests with the provider's own credentials: `/models`, plus a few engine-specific routes when the model list doesn't identify the server. The provider then follows that engine's rules, as if `type` were set. Results are cached per provider and base URL for 7 days, or 1 day when nothing matched. Set `type` to skip detection or override its result.
- Reasoning models on custom OpenAI-compatible providers with no type, detected engine, or known host now learn their thinking controls from the server. The first request with thinking off sends 5 small probes at once (one per off encoding) and uses the first one that actually stops reasoning. The first request with a thinking level checks the model's own levels in the format the catalog resolved. Each direction is probed once per endpoint and model and cached in `models.db` for 30 days. To skip probing, set `type`, `compat.thinkingFormat`, or `compat.reasoningDisableMode`.
- Use `/sampling temperature|top_p|top_k <value>` to set a sampling override saved with the current session. `/sampling` shows all three values; use `default` to clear an override.
- `omp wm-bench` estimates models' reliable working-memory span by filtering and sorting progressively larger shuffled lists of up to 6,000 Korean and Chinese names, bisecting the cutoff and anchoring against measured open models.
- `omp size-bench` estimates model parameter count, dense/MoE equivalents, refusal deflation, and frequency-tier recall using incompressible Wikidata founding years and Project Gutenberg next-word memorization, calibrated on 30 open-weight models.
- Windows release executables and native addons now carry timestamped Authenticode signatures. GitHub release binaries can be verified against an attested checksum manifest with a detached signature (`SHA256SUMS.txt.p7s`).
- Eligible text changes made through Bash and eval now appear as Edit or Write cards and are preselected by `/commit` and `commit.draft()` in the destination Git worktree, including sibling worktrees and Git-backed ovnfs checkouts. This covers new files and writes by any program on Linux, and by Python, Node or Bun elsewhere. Ignored files, sensitive paths, binaries and files over 4 MiB are skipped. `ovnfs apply`, `land` and `pull` also record net text changes with a compatible ovnfs daemon.
- Use `/model` or `/switch` to change the session model, or `--model` to choose it at startup. All three accept service-tier suffixes such as `opus:fast` alongside thinking levels. The TUI commands share a picker with tier and thinking controls and still complete role aliases. `@model` and `^model` mentions can set a subagent's tier, including `:std` to override `/fast`; unsupported tiers are rejected for startup and left as plain text in mentions.
- Browser `tab.form(selector?)` summarizes form fields, labels, current values, choices and submit buttons without raw HTML and masks passwords. Browser `fill` and `type` also verify submitted values for custom controls such as date pickers and warn when the values remain unchanged.
- Browser clicks and double-clicks can wait for overlays to clear with `waitUnobscured`, including frame and element-handle clicks. Blocked clicks and inputs identify the covering element or dialog when possible.
- Browser calls report in-page dialogs as they appear. Use `tab.pageDialogs()` to list open dialogs or `tab.onDialog(fn)` inside `tab.run` to handle new ones. On macOS, browser calls also report native Chrome prompts with their text and buttons; use `browser.chromeDialogs()` to list them and `browser.answerChromeDialog()` to answer or dismiss them.
- `tab.act` opens hover menus as needed and accepts parent-qualified targets. `tab.observe()` provides paths for menu items and duplicate names so you can target the right element.
- `tab.waitForDownload()` accepts a destination folder and filename, and `tab.fetchFile()` saves a URL using the page's session. Download results report filenames, final URLs, MIME types, and completion, interruption or blocking details. PDFs opened in Chrome's viewer are saved as downloads, and downloads without an active wait report where they were saved. In relay mode, `browser.allowDownloads(origin)` permits multiple downloads for a site; download waits request that permission automatically and report when Chrome still blocks it.
- `omp stats --predictions` reports how often you accepted composer alternatives in saved sessions.
- The `usage` status segment shows how many accounts for the active model are quota-limited and when they reset. `/usage` lists the affected accounts as exhausted until reset.
- `completion(model="@<role>")` runs a configured model role: the first available model it lists answers; `retry.fallbackChains` entries are tried on failure ([#21263](https://github.com/can1357/oh-my-pi/issues/21263), [#21497](https://github.com/can1357/oh-my-pi/pull/21497) by [@JamieJ5926](https://github.com/JamieJ5926))
- SDK sessions using `restrictToolNames` can opt in to tools from their bound extensions with `allowRestrictedExtensionTools: true`, including same-name overrides and restricted subagents. These tools start active only when listed in `toolNames` ([#20291](https://github.com/can1357/oh-my-pi/issues/20291)).
- The prompt editor now supports redo outside Vim mode. The default shortcut is `Ctrl+^`, configurable with `tui.editor.redo` ([#20587](https://github.com/can1357/oh-my-pi/issues/20587), [#20712](https://github.com/can1357/oh-my-pi/pull/20712) by [@softsock](https://github.com/softsock)).
- Launchers can supply their own session UUID with `--session-id` or RPC `open_session` to open an existing session or create it if missing. The CLI also accepts the ID with `--fork` and `--no-session`, and RPC `new_session` accepts a caller-supplied `sessionId`.
- Set `providers.openaiExternalWebAccess: false` to limit OpenAI API web search to cached results without live page fetches. Healthcare models then search only their clinical index.
- MCP elicitation forms display server-provided choice labels and render Markdown emphasis and code in messages ([#21195](https://github.com/can1357/oh-my-pi/pull/21195) by [@akainth015](https://github.com/akainth015)).
- Added `local/gigaam-multilingual-v2` for local dictation in 21 languages, including Russian, Kazakh, Uzbek and Tatar, with punctuation ([#21425](https://github.com/can1357/oh-my-pi/pull/21425) by [@CherkaSSH](https://github.com/CherkaSSH)).
- `/resume` shows the provider and model of each session's last reply when available and lets you search by either ([#20513](https://github.com/can1357/oh-my-pi/pull/20513) by [@thekitaev](https://github.com/thekitaev)).
- Native frontends distinguish queued steering messages from messages waiting for the turn to yield with send and clock icons ([#21442](https://github.com/can1357/oh-my-pi/pull/21442) by [@Xytronix](https://github.com/Xytronix)).
- Native frontends preview images when you hover over their read rows, even when the image gallery is collapsed.
- ACP `tool_call` updates carry the call's intent label as `_meta.intent` (live and on session load), so clients can show it beside command and eval titles that otherwise hide it ([#21517](https://github.com/can1357/oh-my-pi/pull/21517) by [@aiguy110](https://github.com/aiguy110)).
- `prewalk.escalateTimeoutMs` (default 1000) sets how long `prewalk.auto: escalate` waits for the judge, so a judge slower than a second can still move tasks to the planning model ([#21432](https://github.com/can1357/oh-my-pi/pull/21432) by [@akhosravian](https://github.com/akhosravian))

### Changed

- A turn that loops in its reasoning is now recovered within the model request. If it still fails, the session retries the unchanged turn without adding a hidden redirect message.
- When Gemini plans for 64 headers without calling a tool, the reasoning is now kept and the turn continues within the same model request. It is no longer discarded and restarted, and no "Interrupted … planning headers" notice is shown.
- Independent tool calls in the same model reply now run in parallel. Calls that depend on earlier work still wait for it, so searches see earlier shell and file edits while unrelated tools can proceed.
- The shell's `find` walks large directory trees up to 1.8× faster.
- The eval commit helper can amend any commit that was `HEAD` when the draft was made, including your own commits. It refuses to amend if `HEAD` has since moved.
- The model switcher lists display names and shows exact `provider/id` identifiers in tooltips and in the highlighted model's thinking bar.
- Native frontends show filenames in multi-file read and edit headers instead of just a file count.
- Background Bash and eval jobs use readable IDs such as `cargo-build` and `eval-py`, with numeric suffixes for repeats.
- The all-projects `/resume` view ranks sessions by recency or search relevance rather than grouping them by folder. Each result still names its folder, and compatible Tern clients can scroll large session lists more quickly.
- Bash `pgrep`, `pkill` and `pidwait` treat unquoted pattern words as a single phrase rather than matching each word separately.
- Grouped providers in `/login` now show whether any of their sign-in methods is connected.

### Fixed

- Edits now preview and apply the final patch even when the provider skips or revises streamed arguments, instead of failing with “Missing file target” or writing a stale edit.
- The TUI no longer crashes when `read` displays a semicolon-separated path list starting with a URL or a URL result with non-URL details ([#21579](https://github.com/can1357/oh-my-pi/issues/21579)).
- Mid-prompt skill autocomplete, including after `/queue`, now uses command history to break ties between equally good matches ([#21578](https://github.com/can1357/oh-my-pi/issues/21578)).
- The full-screen `/btw` history view keeps the keys when a question or approval opens behind it, so Esc still closes it and the prompt takes the keys afterwards instead of the TUI appearing frozen ([#21573](https://github.com/can1357/oh-my-pi/issues/21573)).
- The usage status-line segment shows the Claude subscription plan (e.g. `Max 20x`) when the plan is only in the report metadata ([#21537](https://github.com/can1357/oh-my-pi/issues/21537), [#21549](https://github.com/can1357/oh-my-pi/pull/21549) by [@JamieJ5926](https://github.com/JamieJ5926))
- A `skill://` read of a name no loaded skill owns no longer rebuilds the base system prompt, so rule and context file edits made on disk no longer invalidate the prompt cache ([#21526](https://github.com/can1357/oh-my-pi/issues/21526), [#21535](https://github.com/can1357/oh-my-pi/pull/21535) by [@JamieJ5926](https://github.com/JamieJ5926)).
- Thinking off now stops reasoning for models such as DeepSeek V4.1 Flash on a hosted SGLang app whose engine cannot be detected. These models no longer keep reasoning because they were sent `reasoning_effort: "low"`.
- `omp if-bench` no longer aborts a turn solely because the model reuses reasoning vocabulary; exact repetition still trips the loop guard.
- `/dirs` shows the workspace directories in a "Workspace Directories" report that stays visible and can be copied, instead of a status toast that expired ([#21536](https://github.com/can1357/oh-my-pi/issues/21536)).
- Repeated `/restart` on Windows no longer leaves old OMP processes holding memory. The terminal stays attached until you quit ([#21544](https://github.com/can1357/oh-my-pi/issues/21544)).
- Esc closes `/settings` and returns input to the waiting prompt even if a question or selector opened behind it ([#21522](https://github.com/can1357/oh-my-pi/issues/21522)).
- Incoming IRC messages reach busy agents immediately in `interruptMode: wait` by moving running Bash or eval work to the background.
- `fd --prune` lists matching directories and skips only their contents.
- Chrome relay download helpers now find downloads started in popups or new tabs and report what they saw on timeout instead of hanging or returning an empty list.
- Printing browser tab, frame or element handles in JavaScript eval shows a short identifier instead of listing every helper method.
- Browser calls that exceed their time budget now raise a catchable eval error identifying the call and its time limit instead of hanging the cell.
- Interrupting JavaScript eval during a host call now preserves JavaScript globals. Eval reports which call was interrupted and whether state survived. On Windows, cancelling or timing out a Python cell now interrupts it without immediately discarding the kernel and its variables ([#20716](https://github.com/can1357/oh-my-pi/issues/20716)).
- Chrome relay tabs stay attached to the session when they visit PDF viewers, browser pages or other extension pages. Errors identify the current destination, navigation helpers still work, and normal browser control resumes on a supported page.
- Reopening a named browser tab reports its current URL and title, and `browser.targets()` lists each Chrome tab only once across relays.
- `omp browser-relay install --profile <dir>` installs into the requested profile even if the extension is already installed in another profile ([#21456](https://github.com/can1357/oh-my-pi/issues/21456)).
- Nerd Font symbols are restored after startup in Tern and after the icon handshake in Glyph Protocol terminals such as Rio.
- Stale hashline edits show where anchored lines moved or changed and reject edits aimed at an old line number that now points to unrelated text ([#17874](https://github.com/can1357/oh-my-pi/issues/17874)).
- Local multilingual Whisper detects the spoken language when `stt.language` is unset instead of defaulting to English ([#17409](https://github.com/can1357/oh-my-pi/issues/17409)).
- Approving a plan with too little context to compact now runs it on the intended execution model. Manual compaction and compact-first model switching report “Nothing to compact” as a warning rather than a failure ([#21409](https://github.com/can1357/oh-my-pi/issues/21409)).
- `omp models` and `omp models find` no longer execute `!command` credentials or headers while listing models. `omp models refresh` still executes them ([#21217](https://github.com/can1357/oh-my-pi/pull/21217) by [@dev-dami](https://github.com/dev-dami)).
- Mounted tool output reaches pipes and redirects in full, and reading spilled logs preserves long single-line output without requiring `:raw` ([#21396](https://github.com/can1357/oh-my-pi/issues/21396), [#13947](https://github.com/can1357/oh-my-pi/pull/13947) by [@pedropaulovc](https://github.com/pedropaulovc)).
- Python installed through proto now works in `omp setup python --check` and Python eval ([#21364](https://github.com/can1357/oh-my-pi/issues/21364), [#21418](https://github.com/can1357/oh-my-pi/pull/21418) by [@J4ck1e2000](https://github.com/J4ck1e2000)).
- ACP prompts return a JSON-RPC error when the final provider request fails instead of reporting a successful turn ([#11644](https://github.com/can1357/oh-my-pi/issues/11644), [#21417](https://github.com/can1357/oh-my-pi/pull/21417) by [@J4ck1e2000](https://github.com/J4ck1e2000)).
- The Bash tool advertises its effective timeout ceiling so the model can request valid timeouts ([#21328](https://github.com/can1357/oh-my-pi/issues/21328), [#21381](https://github.com/can1357/oh-my-pi/pull/21381) by [@koeria](https://github.com/koeria)).
- Advisors paused by quota limits resume queued reviews without losing their conversation when credentials become available. Advisor configuration also warns about unavailable models and preserves the existing selection until you replace it ([#20551](https://github.com/can1357/oh-my-pi/issues/20551), [#21145](https://github.com/can1357/oh-my-pi/pull/21145) by [@J4ck1e2000](https://github.com/J4ck1e2000), [#21144](https://github.com/can1357/oh-my-pi/pull/21144) by [@J4ck1e2000](https://github.com/J4ck1e2000)).
- Background job notices show deadlines without implying jobs have stopped, and the transcript distinguishes failed and cancelled jobs from successful ones ([#21227](https://github.com/can1357/oh-my-pi/issues/21227), [#21250](https://github.com/can1357/oh-my-pi/pull/21250) by [@Bensonluo](https://github.com/Bensonluo), [#21357](https://github.com/can1357/oh-my-pi/issues/21357)).
- TTSR rules inspect the replacement text in batch edits, so removing blocked text no longer triggers a rule and multiline replacements are checked correctly ([#21261](https://github.com/can1357/oh-my-pi/pull/21261) by [@eggpeat](https://github.com/eggpeat)).
- Automatic context compaction respects provider retry settings and quota reset waits on the final fallback without compounding retries ([#21137](https://github.com/can1357/oh-my-pi/pull/21137) by [@Maziar123](https://github.com/Maziar123)).
- Typing in the `/marketplace` plugin picker filters the plugin list to the names you type, including plugins below the first page ([#21395](https://github.com/can1357/oh-my-pi/issues/21395), [#21494](https://github.com/can1357/oh-my-pi/pull/21494) by [@JamieJ5926](https://github.com/JamieJ5926))
- ACP keeps plan mode active if the client cannot show approval forms. When the client supports them, approval waits as long as needed without opening duplicate dialogs ([#11686](https://github.com/can1357/oh-my-pi/issues/11686), [#20424](https://github.com/can1357/oh-my-pi/pull/20424) by [@JamieJ5926](https://github.com/JamieJ5926), [#21296](https://github.com/can1357/oh-my-pi/issues/21296)).
- Hindsight no longer injects memories mid-session after a failed first-turn recall, and it retains unsaved turns when the session ends, including sessions shorter than the auto-retain interval ([#21424](https://github.com/can1357/oh-my-pi/issues/21424), [#21426](https://github.com/can1357/oh-my-pi/pull/21426) by [@pedropaulovc](https://github.com/pedropaulovc), [#21290](https://github.com/can1357/oh-my-pi/pull/21290) by [@enieuwy](https://github.com/enieuwy)).
- `wait` returns promptly when a background job finishes or the wait is cancelled, even if the background service is still connecting ([#16303](https://github.com/can1357/oh-my-pi/issues/16303)).
- ACP tool permission requests emit `tool_approval_requested` and `tool_approval_resolved` so extensions can track pending approvals ([#18637](https://github.com/can1357/oh-my-pi/issues/18637)).
- Steering a vibe worker as it yields no longer stops it, and `/pause` reports readiness when only paused workers remain ([#16490](https://github.com/can1357/oh-my-pi/issues/16490), [#17381](https://github.com/can1357/oh-my-pi/issues/17381), [#21143](https://github.com/can1357/oh-my-pi/pull/21143) by [@J4ck1e2000](https://github.com/J4ck1e2000)).
- Linux headless browsers configured to present as Windows now report x86 and Windows 11 consistently in client hints ([#15979](https://github.com/can1357/oh-my-pi/issues/15979)).
- Chromium input helpers report when a field or checkable control does not retain the requested value ([#16356](https://github.com/can1357/oh-my-pi/issues/16356), [#21141](https://github.com/can1357/oh-my-pi/pull/21141) by [@J4ck1e2000](https://github.com/J4ck1e2000)).
- `tab.run` preserves the original error if cleanup fails, stops pending navigation that would stall cleanup, and reports meaningful messages for non-`Error` failures without killing the tab worker. A custom `page.on("dialog")` listener can handle a dialog before the default handler ([#16617](https://github.com/can1357/oh-my-pi/issues/16617)).
- `find` searches a single named file in full and reports an error if it is too large to search, rather than returning misleading partial results or no matches ([#16027](https://github.com/can1357/oh-my-pi/issues/16027), [#16114](https://github.com/can1357/oh-my-pi/pull/16114) by [@yuzu-octopus](https://github.com/yuzu-octopus)).
- Prompt-cache warming no longer incurs unnecessary requests after context rewrites or after a resumed subagent finishes ([#20898](https://github.com/can1357/oh-my-pi/issues/20898), [#21385](https://github.com/can1357/oh-my-pi/issues/21385)).
- When XDG directories are enabled, configuration migration and task caching respect them, preserving completed migration reviews ([#21388](https://github.com/can1357/oh-my-pi/pull/21388) by [@Parsifa1](https://github.com/Parsifa1)).
- The first snapcompact run no longer freezes the TUI, and switching a snapcompacted session to a text-only model preserves your recent instructions ([#21366](https://github.com/can1357/oh-my-pi/issues/21366), [#8792](https://github.com/can1357/oh-my-pi/issues/8792), [#21146](https://github.com/can1357/oh-my-pi/pull/21146) by [@JamieJ5926](https://github.com/JamieJ5926)).
- Sessions without an agent ID no longer see other agents' evicted background-job records ([#21268](https://github.com/can1357/oh-my-pi/pull/21268) by [@eggpeat](https://github.com/eggpeat)).
- Bash still refuses the broad `pkill -f .` pattern when zombie processes or empty command lines are present ([#21318](https://github.com/can1357/oh-my-pi/pull/21318) by [@sjawhar](https://github.com/sjawhar)).
- Marketplace plugins load their dependencies after install or upgrade. `omp plugin doctor` reports missing marketplace dependencies, and `--fix` installs them ([#16602](https://github.com/can1357/oh-my-pi/issues/16602), [#19977](https://github.com/can1357/oh-my-pi/pull/19977) by [@JamieJ5926](https://github.com/JamieJ5926)).
- `browser.open` tolerates slow Chromium startup and reports when Chrome exits before it can connect ([#21292](https://github.com/can1357/oh-my-pi/issues/21292)).
- Extensions that preserve the base system prompt no longer cause the first request to repeat the full tool inventory ([#21168](https://github.com/can1357/oh-my-pi/issues/21168)).
- ACP clients receive progress and results on the original `task` call when a completed background agent is messaged and starts another run ([#21169](https://github.com/can1357/oh-my-pi/issues/21169)).
- Home and End in `/resume` jump to the first and last session.
- Skill descriptions reach the system prompt in full so truncation does not remove trigger phrases ([#15598](https://github.com/can1357/oh-my-pi/issues/15598), [#21105](https://github.com/can1357/oh-my-pi/pull/21105) by [@JamieJ5926](https://github.com/JamieJ5926)).
- Edits to files over 4 MB no longer stall on syntax analysis. The editor also accepts quoted `Replace Block` patches and handles CRLF patch payloads without writing stray carriage returns ([#21323](https://github.com/can1357/oh-my-pi/issues/21323), [#21251](https://github.com/can1357/oh-my-pi/pull/21251) by [@eggpeat](https://github.com/eggpeat)).
- Model selection hides Claude on Vertex models when the project or location needed to build their request URL is missing. Vertex Gemini models are unaffected ([#21158](https://github.com/can1357/oh-my-pi/pull/21158) by [@sjawhar](https://github.com/sjawhar)).
- `/restart` and OSC 7577 session restore preserve the active working directory instead of reusing a stale startup path ([#21257](https://github.com/can1357/oh-my-pi/pull/21257) by [@eggpeat](https://github.com/eggpeat)).
- With `images.describeForTextModels` enabled, new prompt images are described in the current turn instead of being replaced with omission placeholders ([#21280](https://github.com/can1357/oh-my-pi/issues/21280)).
- Reading an `arxiv.org/pdf/<id>` URL returns the full paper text again ([#21297](https://github.com/can1357/oh-my-pi/pull/21297) by [@Xytronix](https://github.com/Xytronix)).
- The prompt composer keeps attachment chips, borders and the status line visible when space is tight. Spellcheck and autocorrect no longer affect skill, mention or attachment chips ([#21288](https://github.com/can1357/oh-my-pi/issues/21288), [#21377](https://github.com/can1357/oh-my-pi/pull/21377) by [@aleister1102](https://github.com/aleister1102)).
- `ast_edit` calls with a JSON-encoded `paths` value no longer crash the transcript or prevent sessions from resuming ([#21343](https://github.com/can1357/oh-my-pi/issues/21343)).
- New Hindsight seed mental models get a full refresh every Sunday at 03:00 UTC to limit growth from incremental updates. This requires Hindsight 1.1 or later; existing models keep their schedules ([#21353](https://github.com/can1357/oh-my-pi/pull/21353) by [@enieuwy](https://github.com/enieuwy)).
- Clearing the artifact cache from `/debug` removes only artifact directories from sessions unused for 30 days and preserves session transcripts ([#21361](https://github.com/can1357/oh-my-pi/issues/21361)).
- Persistent headless and WebKit tabs can close when idle after you leave their session. Forks and branches retain them, and Chrome relay tabs stay open ([#21359](https://github.com/can1357/oh-my-pi/issues/21359), [#21386](https://github.com/can1357/oh-my-pi/pull/21386) by [@joesphan](https://github.com/joesphan)).
- A subagent or `/tan` clone named after a session folder entry (`local`, `mcp`, …), a Windows device name, or another agent in different letter case now gets a numbered id such as `local-2`, so a failed `/tan` start no longer deletes the session's `local://` files ([#21518](https://github.com/can1357/oh-my-pi/pull/21518) by [@sjawhar](https://github.com/sjawhar))
- Subagent ids are cleaned to letters, digits, `-` and `_` (a task named `my task` gets the id `mytask`), and a nested subagent no longer reuses the id of an earlier child of its parent ([#21518](https://github.com/can1357/oh-my-pi/pull/21518) by [@sjawhar](https://github.com/sjawhar))
- The agent no longer re-reads an image file you attached just to look at it ([#21458](https://github.com/can1357/oh-my-pi/pull/21458) by [@koeria](https://github.com/koeria))
- `models.yml` `discovery:` providers and extension providers now refetch their model list once it is 2 hours old, like built-in providers, so a model they start serving reaches new sessions and the model picker within hours instead of staying hidden for up to a day ([#21441](https://github.com/can1357/oh-my-pi/pull/21441) by [@Xytronix](https://github.com/Xytronix))
- A failure to list the processes a session's bash calls left running no longer ends the run without its `session_stop` hooks and the other end-of-run steps; the leftover reminder and session-end cleanup are skipped with a warning instead ([#21435](https://github.com/can1357/oh-my-pi/pull/21435) by [@Xytronix](https://github.com/Xytronix))
- The push-to-talk microphone glyph shows again in the prompt while recording, also with the hardware cursor (`showHardwareCursor`, the default) and in Vim normal mode, and the hardware cursor stays hidden meanwhile ([#21422](https://github.com/can1357/oh-my-pi/pull/21422) by [@kml93](https://github.com/kml93))
- The plugin settings detail shortens a marketplace plugin's install path from the OS home directory, so native Windows shows `~/.omp/...` instead of a full `C:\Users\...` path ([#21397](https://github.com/can1357/oh-my-pi/pull/21397) by [@jchanghong023](https://github.com/jchanghong023))
- Python discovery on Windows skips the Microsoft Store `python.exe`/`python3.exe` execution aliases, so venv setup no longer fails and Eval no longer selects an interpreter that opens the Store ([#21401](https://github.com/can1357/oh-my-pi/pull/21401) by [@jchanghong023](https://github.com/jchanghong023))
- On Windows, a redirected file's stream label no longer mixes `\` and `/` in its path, showing the file with the host's separators ([#21403](https://github.com/can1357/oh-my-pi/pull/21403) by [@jchanghong023](https://github.com/jchanghong023))
- `/fast` and `/ultrafast` TUI autocomplete again show whether Fast or Ultrafast is on, instead of only the static description ([#21404](https://github.com/can1357/oh-my-pi/pull/21404) by [@jchanghong023](https://github.com/jchanghong023))
- `omp mv` no longer fails on a stale or partially written session draft marker left by a crashed session, and no longer reads dead sessions' markers ([#21398](https://github.com/can1357/oh-my-pi/pull/21398) by [@jchanghong023](https://github.com/jchanghong023))
- The status line's active-time meter and spinner stop when the session reports idle, even if no `agent_end` reaches the UI, instead of counting up for the rest of the session ([#21399](https://github.com/can1357/oh-my-pi/pull/21399) by [@jchanghong023](https://github.com/jchanghong023))

## [19.4.1] - 2026-12-01

### Added

- With `task.crossInstance`, typing in a session gives the omp instances it messaged in the last 10 minutes a fresh 20-message budget, so human-in-the-loop exchanges between sessions are no longer refused. RPC-mode sessions (`--mode rpc`) now join cross-instance messaging, and RPC client prompts also refresh the budget ([#21241](https://github.com/can1357/oh-my-pi/issues/21241))
- Transcript blocks for aborted replies now flag the interruption, including Esc interrupts
- Signing in with `/login` or the setup wizard re-discovers the provider's models and selects a default model when none is set, so the status line no longer shows `no-model`
- Added `toolInterceptor.enabled` and `toolInterceptor.rules` to catch matching tool calls before approval, using regex patterns and/or `judge`-model questions, and redirect the agent with custom guidance ([#19642](https://github.com/can1357/oh-my-pi/pull/19642) by [@asuffield](https://github.com/asuffield))
- Added `hindsight.mentalModelMaxTokens` (env `HINDSIGHT_MENTAL_MODEL_MAX_TOKENS`). The built-in seed budgets went up to 4096 tokens, so mental model refreshes no longer get cut off ([#6300](https://github.com/can1357/oh-my-pi/issues/6300))
- Added the `ssh.multiplexing` setting (env `PI_SSH_MULTIPLEXING`); turning it off uses ssh_config as written, without ControlMaster options ([#17532](https://github.com/can1357/oh-my-pi/issues/17532))
- Status line: the `full` and `nerd` presets now include the `usage` segment, `showResetCredits: false` hides the saved-reset badge, and the model segment gains `showProvider`, `display` and `maxLength` options ([#9929](https://github.com/can1357/oh-my-pi/issues/9929), [#12915](https://github.com/can1357/oh-my-pi/issues/12915), [#20559](https://github.com/can1357/oh-my-pi/pull/20559) by [@Xytronix](https://github.com/Xytronix))
- GitHub tool: added `pr_update` to edit a PR's title, body, base, reviewers, assignees, labels, draft status and open/closed state. `file_read` lists directories and reads line ranges, `search_code` shows the matched line, and `pr_create` suggests the `owner:branch` form for fork branches ([#20968](https://github.com/can1357/oh-my-pi/pull/20968) by [@asuffield](https://github.com/asuffield))
- Added an opt-in `gitlab` tool (`gitlab.enabled`) for projects, files, issues, merge requests, discussions, search and CI pipelines/logs. `mr://` URLs now also support MR listings and cached overviews ([#20396](https://github.com/can1357/oh-my-pi/pull/20396) by [@asuffield](https://github.com/asuffield))
- The shell's `rg` rejects grep-style `-rn`/`-nr` with an error explaining that `-r` means `--replace`
- `edit` accepts `*** Insert Before Block:` and `*** Insert After Block:`
- Bash cards show whether a call read files, wrote them or ran an outside program, and show a diff or the new content for each changed file
- Added the `models.yml` options `compat.promptCacheSessionHeader`/`compat.sessionHeader` to set the session id header, and `compat.neutralizeDeepseekSpecialTokens`. `omp models --json` now reports compat overrides, with `extraBody` values redacted ([#20832](https://github.com/can1357/oh-my-pi/pull/20832) by [@dany-on-demand](https://github.com/dany-on-demand), [#17092](https://github.com/can1357/oh-my-pi/issues/17092))
- Added `--preset <name>` to start a session on a saved model preset ([#20306](https://github.com/can1357/oh-my-pi/pull/20306) by [@nick-maderight](https://github.com/nick-maderight))
- Credentials in `agent.db` can be encrypted with a master key stored in the OS credential vault. Fresh installs encrypt automatically when the vault can be used without a prompt. `auth.encrypt` (or `OMP_AUTH_ENCRYPT`) forces encryption on or off, and `omp auth key` prints or installs the key
- Added OSC 7577 Program Resume Protocol reporting, so supporting terminals can restore omp sessions after a crash or restart
- Added `display.toolActivity` (`detailed`, `concise`, `hidden`), which replaces `display.hideToolActivity` and migrates its saved values. `Ctrl+Shift+O` cycles through the modes ([#2785](https://github.com/can1357/oh-my-pi/issues/2785))
- Added the settings `wait.idleTimeout`, `compaction.summaryMaxTokens`, `find.timeoutMs`, `images.questionRouting: active`, `codexResets.expirySalvage` and `git.childRepoDiscovery` ([#18485](https://github.com/can1357/oh-my-pi/issues/18485), [#20029](https://github.com/can1357/oh-my-pi/issues/20029), [#18688](https://github.com/can1357/oh-my-pi/issues/18688), [#18335](https://github.com/can1357/oh-my-pi/issues/18335), [#18308](https://github.com/can1357/oh-my-pi/issues/18308), [#18232](https://github.com/can1357/oh-my-pi/issues/18232))
- Added `tui.showLinkUrl` to hide the URL shown after clickable named Markdown links ([#13162](https://github.com/can1357/oh-my-pi/pull/13162) by [@pavel-kalmykov](https://github.com/pavel-kalmykov))
- Speech: dictation supports xAI speech-to-text models and the local `local/parakeet-tdt-0.6b-v2` model. `models.yml` speech models accept `voice` and `speechFormats`, and `speech.cloud` speaks output through cloud speech models. Codex's 17 new live voices are available in `live.voice` ([#19184](https://github.com/can1357/oh-my-pi/pull/19184) by [@Xytronix](https://github.com/Xytronix), [#19183](https://github.com/can1357/oh-my-pi/pull/19183) by [@Xytronix](https://github.com/Xytronix))
- `/fast` now switches Devin models to their fast lanes, replacing the separate Devin Fast entries; set `tier.devin: priority` to start every session in fast mode
- The glob tool header shows the globs being searched, with syntax highlighting ([#20616](https://github.com/can1357/oh-my-pi/pull/20616) by [@JustasMasiulis](https://github.com/JustasMasiulis))
- Ask forms highlight `<mark>` text in the terminal and in Tern ([#19559](https://github.com/can1357/oh-my-pi/pull/19559) by [@pavel-kalmykov](https://github.com/pavel-kalmykov))
- Added a centered `tui.titleSpinner` style and made it the default; `braille` restores the old spinner ([#20729](https://github.com/can1357/oh-my-pi/issues/20729))
- `omp gc` now includes `tool_approvals` in session statistics and purges ([#20294](https://github.com/can1357/oh-my-pi/pull/20294) by [@asuffield](https://github.com/asuffield))
- Learned skills record where they came from; review them with `/skills learned` and remove one with `/skills forget <name>`. A notice appears when auto-learn creates a skill ([#2189](https://github.com/can1357/oh-my-pi/issues/2189), [#20440](https://github.com/can1357/oh-my-pi/pull/20440) by [@BadAd84](https://github.com/BadAd84))
- Esc hides slash-command output previewed above the editor while the agent streams, without interrupting the turn ([#17954](https://github.com/can1357/oh-my-pi/issues/17954))
- The install scripts can uninstall omp (`--uninstall`/`-Uninstall`); add `--purge` to also remove `~/.omp` ([#3351](https://github.com/can1357/oh-my-pi/issues/3351))
- Added an opt-in `tui.screen: fullscreen` mode with scrollback, search (`Alt+/`), jumping between prompts, and mouse selection and copy ([#2040](https://github.com/can1357/oh-my-pi/issues/2040), [#2103](https://github.com/can1357/oh-my-pi/pull/2103) by [@shoucandanghehe](https://github.com/shoucandanghehe), [#20766](https://github.com/can1357/oh-my-pi/pull/20766) by [@camjac251](https://github.com/camjac251))
- RPC: the `logout` response includes `signOutError` when the provider could not confirm revoking the login, and a new `clear_context` command (`RpcClient.clearContext()`) is available ([#16686](https://github.com/can1357/oh-my-pi/issues/16686))
- Added the `kimi-code-global` provider (kimi.ai) for accounts outside mainland China, and relabeled `kimi-code` as "Kimi Code (China)". `KIMI_API_KEY` and `KIMI_CODE_GLOBAL_API_KEY` authenticate each provider. Quota usage accepts API keys, and web search follows your login region ([#15889](https://github.com/can1357/oh-my-pi/pull/15889) by [@z80dev](https://github.com/z80dev), [#960](https://github.com/can1357/oh-my-pi/pull/960) by [@tsubus](https://github.com/tsubus), [#12405](https://github.com/can1357/oh-my-pi/pull/12405) by [@evanmaranzano](https://github.com/evanmaranzano), [#20509](https://github.com/can1357/oh-my-pi/pull/20509) by [@digi4care](https://github.com/digi4care))
- Copilot sessions show server-reported AI credits, including subagent credits, in the footer, status line, `/session`, `/usage` and RPC stats. Billed attempts that a retry discards now count toward session usage and `omp stats` ([#20667](https://github.com/can1357/oh-my-pi/issues/20667), [#20806](https://github.com/can1357/oh-my-pi/pull/20806) by [@wapenshaw](https://github.com/wapenshaw))
- Extension API additions: `parentToolCallId`/`itemIndex` on `before_subagent_spawn`, `ctx.cancelAsyncJob(id)`, and the `agent_view_changed` event ([#19807](https://github.com/can1357/oh-my-pi/issues/19807), [#18033](https://github.com/can1357/oh-my-pi/issues/18033), [#16546](https://github.com/can1357/oh-my-pi/issues/16546))
- Added an "Insert as editable text" option to the large-paste menu ([#17037](https://github.com/can1357/oh-my-pi/issues/17037))
- `task` results include `model` and `fallback` attributes ([#16017](https://github.com/can1357/oh-my-pi/issues/16017))
- Added a terminal notification when a plan is ready for approval (controlled by `completion.notify`) ([#7724](https://github.com/can1357/oh-my-pi/issues/7724))
- MCP servers can ask you questions during tool calls, `mcp://` reads and prompt commands, shown as a form you can submit, decline or cancel ([#20270](https://github.com/can1357/oh-my-pi/pull/20270) by [@ilayu-blip](https://github.com/ilayu-blip))
- Session reports and toggles (such as `/tools`, `/context`, `/stats` and `/fast`) now run against a focused subagent instead of being refused. Sent to a headless subagent, they run against its session without using a model turn

### Changed

- The working row keeps showing the last tool's intent while the model works
- Opening a compacted session no longer shows a notice; the context gauge shows the compaction count instead
- `/move` and `/wt` interrupt a running turn instead of waiting, and tell the agent its new working directory
- Shell command previews show negation as `!` and draw `until` loops as `until`
- Tern: images the agent reads appear as cards, other files appear as chips, finished background commands show receipts with Show/Re-run, and clicking an agent opens its chat
- Pasted or dropped media shows its chip immediately with load progress instead of blocking typing
- Spotlight limits how much of long source ranges and eval output it shows, and collapses rows written by an edit
- The linux-x64 standalone binary is smaller
- Background results, notices and IRC messages that reach an idle agent within a second of each other now start a single turn
- Auto-QA reports strip personal data and secrets
- Faster rendering of grep, AST grep, LSP hover and folded shell previews; expanded grep always shows the first match ([#21200](https://github.com/can1357/oh-my-pi/pull/21200) by [@JustasMasiulis](https://github.com/JustasMasiulis), [#21199](https://github.com/can1357/oh-my-pi/pull/21199) by [@JustasMasiulis](https://github.com/JustasMasiulis))
- `statusLine.separator` now applies to the plain bar and to `top-rule-chip` ([#19084](https://github.com/can1357/oh-my-pi/issues/19084))
- `tui.motion` `reduced`/`none` skips the setup animations and the splash screen ([#18066](https://github.com/can1357/oh-my-pi/issues/18066))
- Session titles are more reliable with small local models ([#17386](https://github.com/can1357/oh-my-pi/issues/17386))
- The "Could not restore model" warning now explains how to log in again ([#12024](https://github.com/can1357/oh-my-pi/issues/12024))
- The browser tool redacts Authorization, Cookie, Set-Cookie and Proxy-Authorization header values ([#19582](https://github.com/can1357/oh-my-pi/issues/19582), [#20427](https://github.com/can1357/oh-my-pi/pull/20427) by [@JamieJ5926](https://github.com/JamieJ5926))

### Fixed

- `read` directory listings include sockets, FIFOs and device files, and show size, type and age for recently modified entries ([#16014](https://github.com/can1357/oh-my-pi/issues/16014))
- Resuming a session that continued in another file reliably opens the newer copy
- `/extensions` selection is no longer slow ([#21289](https://github.com/can1357/oh-my-pi/issues/21289), [#21101](https://github.com/can1357/oh-my-pi/issues/21101))
- In VS Code's integrated terminal, the terminal title no longer animates, so closing another terminal works on the first click ([#21270](https://github.com/can1357/oh-my-pi/pull/21270) by [@yusufgngor](https://github.com/yusufgngor))
- Esc cancels extension dialogs opened while no turn is running ([#21272](https://github.com/can1357/oh-my-pi/issues/21272))
- An image pasted after a follow-up send no longer merges into the sent message's image chip ([#21267](https://github.com/can1357/oh-my-pi/issues/21267))
- Tool-call loop guard: repeated idle `vibe_wait` calls now trip it, and `tool_result` handlers no longer reset it ([#19938](https://github.com/can1357/oh-my-pi/pull/19938) by [@JamieJ5926](https://github.com/JamieJ5926))
- MCP fixes: resource links include their MIME type, title and description; legacy and handshake-era Streamable HTTP servers connect; results keep images and save binary/audio resources ([#16561](https://github.com/can1357/oh-my-pi/pull/16561) by [@mottopanikeiku](https://github.com/mottopanikeiku), [#21053](https://github.com/can1357/oh-my-pi/pull/21053) by [@ThaddeusJiang](https://github.com/ThaddeusJiang), [#21079](https://github.com/can1357/oh-my-pi/issues/21079), [#14598](https://github.com/can1357/oh-my-pi/issues/14598))
- Session search and `/resume` rank title matches higher and open large histories faster
- Prompts sent through ACP/RPC/SDK while the agent is busy now queue instead of failing
- The first frame of a new launch shows your configured default model and thinking level again
- Tern fixes: messages and receipts are saved where they appeared, resumed sessions keep durations, SVG figures keep their colors, config warnings appear under the composer, All agents opens on phones, and Copy message includes images
- Running `/tan` agents show their current call instead of "Thinking"
- Fixed spacing when typing punctuation after a Tab word completion
- Ask forms: long questions and wide tables wrap, IME input works, forms fit the terminal, arrow keys scroll long text, and rows pushed off screen move into scrollback ([#21231](https://github.com/can1357/oh-my-pi/issues/21231), [#21176](https://github.com/can1357/oh-my-pi/issues/21176), [#21129](https://github.com/can1357/oh-my-pi/pull/21129) by [@loishi](https://github.com/loishi), [#20920](https://github.com/can1357/oh-my-pi/pull/20920) by [@loishi](https://github.com/loishi), [#20788](https://github.com/can1357/oh-my-pi/pull/20788) by [@jaredlyon](https://github.com/jaredlyon), [#20816](https://github.com/can1357/oh-my-pi/issues/20816))
- The localhost-run image backend publishes the correct tunnel URL ([#21147](https://github.com/can1357/oh-my-pi/issues/21147))
- Key hints respect the theme's `key.*` symbol overrides ([#20926](https://github.com/can1357/oh-my-pi/issues/20926), [#21128](https://github.com/can1357/oh-my-pi/pull/21128) by [@JamieJ5926](https://github.com/JamieJ5926))
- A positive `tools.maxTimeout` now caps bash and eval calls that pass `timeout: 0` ([#21164](https://github.com/can1357/oh-my-pi/issues/21164))
- Eval commit helpers: `write()` output is credited to the agent, hooks behave as with `git commit -m`, and selective commits handle deselected edits, session env vars, bare `take(path)` and files moved with `git mv` ([#21165](https://github.com/can1357/oh-my-pi/issues/21165), [#21065](https://github.com/can1357/oh-my-pi/pull/21065) by [@Dangerboi](https://github.com/Dangerboi), [#20397](https://github.com/can1357/oh-my-pi/pull/20397) by [@alphastorm](https://github.com/alphastorm), [#20364](https://github.com/can1357/oh-my-pi/issues/20364), [#20367](https://github.com/can1357/oh-my-pi/pull/20367) by [@Eridanus117](https://github.com/Eridanus117), [#20036](https://github.com/can1357/oh-my-pi/issues/20036), [#20221](https://github.com/can1357/oh-my-pi/pull/20221) by [@JamieJ5926](https://github.com/JamieJ5926), [#20298](https://github.com/can1357/oh-my-pi/issues/20298), [#20308](https://github.com/can1357/oh-my-pi/pull/20308) by [@koeria](https://github.com/koeria))
- `issue://`/`pr://` list URLs reject unsupported query parameters and say when results were truncated ([#17536](https://github.com/can1357/oh-my-pi/issues/17536))
- On Windows, sessions started in a temp folder with an 8.3 short path no longer split across two folders ([#18305](https://github.com/can1357/oh-my-pi/issues/18305), [#21127](https://github.com/can1357/oh-my-pi/pull/21127) by [@koeria](https://github.com/koeria))
- Browser fixes: URL queries and credentials are hidden in summaries, Chrome panel and profile tab handling is corrected, named CDP opens attach only matching tabs, `frame.ariaSnapshot` respects `diff`, and cmux `requests` accepts globs ([#17724](https://github.com/can1357/oh-my-pi/issues/17724), [#20447](https://github.com/can1357/oh-my-pi/issues/20447), [#20293](https://github.com/can1357/oh-my-pi/pull/20293) by [@xiaolikt](https://github.com/xiaolikt), [#20865](https://github.com/can1357/oh-my-pi/issues/20865), [#16621](https://github.com/can1357/oh-my-pi/issues/16621), [#16622](https://github.com/can1357/oh-my-pi/issues/16622), [#21007](https://github.com/can1357/oh-my-pi/pull/21007) by [@H4vC](https://github.com/H4vC))
- Table chart fixes for column sizing, label wrapping, day-first dates, non-ASCII units and spurious comparison charts ([#16331](https://github.com/can1357/oh-my-pi/issues/16331))
- Documentation: removed the defunct `PI_TUI_TSP_RECORD` variable, corrected `browser.freezeOnTurnEnd`, and clarified that the checkpoint tool marks a conversation checkpoint, not a Git one ([#21095](https://github.com/can1357/oh-my-pi/issues/21095), [#21098](https://github.com/can1357/oh-my-pi/issues/21098), [#20230](https://github.com/can1357/oh-my-pi/issues/20230), [#20404](https://github.com/can1357/oh-my-pi/pull/20404) by [@JamieJ5926](https://github.com/JamieJ5926))
- `edit` is more robust with deletions, blank lines, multi-file parse failures, empty Replace Block bodies and slightly malformed edits, and gives clearer errors
- Bash `pgrep`/`pkill`/`pidwait` use POSIX extended regex, and `pkill` refuses overly broad signals
- `--restore` and `/restart` no longer re-run interrupted tool calls, and only restart subagents from the last run ([#16868](https://github.com/can1357/oh-my-pi/issues/16868))
- Claude `reasoning_extraction` refusals are retried for unrecognized Claude model ids, including in resumed sessions ([#21172](https://github.com/can1357/oh-my-pi/issues/21172), [#21113](https://github.com/can1357/oh-my-pi/pull/21113) by [@Mannan-Goyal](https://github.com/Mannan-Goyal))
- Long advisor reviews stay within the advisor model's context window
- Recalled memories show the part that matches the task ([#21203](https://github.com/can1357/oh-my-pi/pull/21203) by [@itskaism](https://github.com/itskaism))
- JS eval syntax errors explain backtick escaping problems ([#14275](https://github.com/can1357/oh-my-pi/issues/14275), [#21106](https://github.com/can1357/oh-my-pi/pull/21106) by [@JamieJ5926](https://github.com/JamieJ5926))
- Vibe-mode wait cards no longer cause flicker ([#21243](https://github.com/can1357/oh-my-pi/issues/21243))
- Bash cards show a hoisted `cd` again, draw scripts as the command that ran them, and cap large traces ([#19627](https://github.com/can1357/oh-my-pi/issues/19627), [#20882](https://github.com/can1357/oh-my-pi/issues/20882))
- Large sessions avoid needless temporary transcript copies ([#21102](https://github.com/can1357/oh-my-pi/pull/21102) by [@joshuaswarren](https://github.com/joshuaswarren))
- Saving settings keeps comments and formatting in `config.yml` ([#11477](https://github.com/can1357/oh-my-pi/issues/11477), [#21119](https://github.com/can1357/oh-my-pi/pull/21119) by [@XYZ1024-alt](https://github.com/XYZ1024-alt))
- Ctrl+R no longer closes dialogs shown in the composer's place ([#21072](https://github.com/can1357/oh-my-pi/pull/21072) by [@Dangerboi](https://github.com/Dangerboi))
- Bash commands no longer inherit `OSC7577_TOKEN` ([#21056](https://github.com/can1357/oh-my-pi/issues/21056))
- `--offline` reads X URLs with the active provider ([#21058](https://github.com/can1357/oh-my-pi/pull/21058) by [@Dangerboi](https://github.com/Dangerboi))
- `/rewind` opens on the cancelled prompt ([#20867](https://github.com/can1357/oh-my-pi/issues/20867))
- LSP reports server exits instead of timing out, `lsp reload` restarts TypeScript analysis, and references work across symlinked checkouts ([#19238](https://github.com/can1357/oh-my-pi/issues/19238), [#20459](https://github.com/can1357/oh-my-pi/pull/20459) by [@J4ck1e2000](https://github.com/J4ck1e2000), [#20402](https://github.com/can1357/oh-my-pi/pull/20402) by [@alphastorm](https://github.com/alphastorm))
- Isolated task merge-back no longer fails on a root runtime lock ([#12328](https://github.com/can1357/oh-my-pi/issues/12328), [#20414](https://github.com/can1357/oh-my-pi/pull/20414) by [@JamieJ5926](https://github.com/JamieJ5926))
- RPC stdin rejects commands over 64 MiB and commands that are not valid UTF-8 ([#20410](https://github.com/can1357/oh-my-pi/pull/20410) by [@JamieJ5926](https://github.com/JamieJ5926))
- Switching away from an OpenAI model after a remote compaction no longer fails on long sessions ([#20099](https://github.com/can1357/oh-my-pi/issues/20099), [#20342](https://github.com/can1357/oh-my-pi/pull/20342) by [@lemonleks](https://github.com/lemonleks))
- Fixed grep output highlighting for single-file matches and near hidden context lines ([#21090](https://github.com/can1357/oh-my-pi/pull/21090) by [@JustasMasiulis](https://github.com/JustasMasiulis))
- Prompt-cache reuse works again after rewinds, forks, `/tan` clones of vibe sessions and resumed notebook sessions ([#21110](https://github.com/can1357/oh-my-pi/issues/21110), [#16855](https://github.com/can1357/oh-my-pi/issues/16855), [#18836](https://github.com/can1357/oh-my-pi/issues/18836), [#20391](https://github.com/can1357/oh-my-pi/pull/20391) by [@JamieJ5926](https://github.com/JamieJ5926))
- The model picker chart uses the selected row's scores, `/model` fallback chains accept only chat-eligible models, and thinking chips use the symbol preset ([#20897](https://github.com/can1357/oh-my-pi/issues/20897), [#20907](https://github.com/can1357/oh-my-pi/pull/20907) by [@koeria](https://github.com/koeria), [#21016](https://github.com/can1357/oh-my-pi/issues/21016))
- Running tool cards keep updating across turns, and the working row no longer names finished tools ([#11136](https://github.com/can1357/oh-my-pi/issues/11136), [#20313](https://github.com/can1357/oh-my-pi/issues/20313))
- On Linux, prompts no longer hang when `systemd-logind` doesn't respond ([#20307](https://github.com/can1357/oh-my-pi/issues/20307))
- Extension fixes: transcript presenters receive TTSR notices and todo reminders, invalid `context` hook messages are dropped with an error, tools run inside `bash` report `parentToolCallId`, and compiled binaries can import autolearn settings ([#20994](https://github.com/can1357/oh-my-pi/issues/20994), [#20910](https://github.com/can1357/oh-my-pi/issues/20910), [#21045](https://github.com/can1357/oh-my-pi/issues/21045), [#16454](https://github.com/can1357/oh-my-pi/issues/16454))
- Codex auto-reset no longer uses another Team member's saved reset ([#20619](https://github.com/can1357/oh-my-pi/issues/20619))
- Anthropic `compaction_content_mismatch` errors end the turn instead of retrying ([#15377](https://github.com/can1357/oh-my-pi/issues/15377))
- Mouse input works in fullscreen screens when `tui.mouse` is off
- Parallel `web_search` keeps results under `site:` paths and reports engines whose results fell out of scope ([#21082](https://github.com/can1357/oh-my-pi/issues/21082))
- Reduced memory use from subagents, SSE capture, file snapshots, `fd`, service logs and the subagent tray. Service logs collapse in-place redraws, and detached service logs are capped at 25 MiB ([#21030](https://github.com/can1357/oh-my-pi/pull/21030) by [@sjawhar](https://github.com/sjawhar), [#20982](https://github.com/can1357/oh-my-pi/pull/20982) by [@sjawhar](https://github.com/sjawhar), [#20983](https://github.com/can1357/oh-my-pi/pull/20983) by [@sjawhar](https://github.com/sjawhar), [#20981](https://github.com/can1357/oh-my-pi/pull/20981) by [@sjawhar](https://github.com/sjawhar), [#21050](https://github.com/can1357/oh-my-pi/issues/21050), [#21156](https://github.com/can1357/oh-my-pi/pull/21156) by [@sjawhar](https://github.com/sjawhar), [#21152](https://github.com/can1357/oh-my-pi/pull/21152) by [@sjawhar](https://github.com/sjawhar))
- Status line presets: time segments tick, and the `pr`/`cache`/`hostname` segments update ([#20911](https://github.com/can1357/oh-my-pi/issues/20911), [#21014](https://github.com/can1357/oh-my-pi/pull/21014) by [@hyeonggyu](https://github.com/hyeonggyu))
- In-process shell utilities no longer stall other tools, and `fd | head` stops early ([#21050](https://github.com/can1357/oh-my-pi/issues/21050))
- Tool command `--help` lists array item fields, array flags take multiple values, and relative or omitted paths after `cd` are rejected ([#21045](https://github.com/can1357/oh-my-pi/issues/21045), [#20271](https://github.com/can1357/oh-my-pi/issues/20271), [#20288](https://github.com/can1357/oh-my-pi/pull/20288) by [@koeria](https://github.com/koeria))
- `/skill:<name>` CLI prompts run the skill, and the session picker previews them correctly ([#16506](https://github.com/can1357/oh-my-pi/issues/16506), [#16502](https://github.com/can1357/oh-my-pi/issues/16502))
- `/review` and diff views work with reftable repos, and cached PR/MR diffs are refreshed ([#16591](https://github.com/can1357/oh-my-pi/issues/16591), [#20905](https://github.com/can1357/oh-my-pi/pull/20905) by [@anatoli-tsinovoy](https://github.com/anatoli-tsinovoy))
- Ollama models without tool support use the text tool-call dialect, LiteLLM reasoning levels follow the deployment, and llama.cpp decision models are available to `judge` ([#21041](https://github.com/can1357/oh-my-pi/issues/21041), [#11353](https://github.com/can1357/oh-my-pi/issues/11353), [#20997](https://github.com/can1357/oh-my-pi/issues/20997))
- The todo reminder no longer auto-continues after a recommendation ([#17253](https://github.com/can1357/oh-my-pi/issues/17253))
- On Windows, calling task/agent tools from Python cells fails clearly instead of deadlocking ([#18644](https://github.com/can1357/oh-my-pi/issues/18644))
- Hindsight recall caps its query length, avoiding HTTP 400 errors ([#17787](https://github.com/can1357/oh-my-pi/issues/17787))
- Eval starts even when the working directory was deleted ([#16376](https://github.com/can1357/oh-my-pi/issues/16376))
- Composer predictions work on reasoning models that can't lower effort, and resumed sessions restore the last prediction ([#20992](https://github.com/can1357/oh-my-pi/pull/20992) by [@shryu1994](https://github.com/shryu1994))
- Git app diffs wrap at word boundaries ([#21020](https://github.com/can1357/oh-my-pi/pull/21020) by [@aleister1102](https://github.com/aleister1102))
- Subagent fixes: costs are counted under `--no-session`, id reuse no longer clobbers live agents, MCP tool views are correct, revived agents stay in the Agent Hub, activity status is accurate, assignments display as written, and the Tape reopens from `/hub` ([#21029](https://github.com/can1357/oh-my-pi/pull/21029) by [@sjawhar](https://github.com/sjawhar), [#21033](https://github.com/can1357/oh-my-pi/pull/21033) by [@sjawhar](https://github.com/sjawhar), [#21031](https://github.com/can1357/oh-my-pi/pull/21031) by [@sjawhar](https://github.com/sjawhar), [#21032](https://github.com/can1357/oh-my-pi/pull/21032) by [@sjawhar](https://github.com/sjawhar), [#20989](https://github.com/can1357/oh-my-pi/pull/20989) by [@sjawhar](https://github.com/sjawhar), [#20922](https://github.com/can1357/oh-my-pi/pull/20922) by [@Xytronix](https://github.com/Xytronix), [#21155](https://github.com/can1357/oh-my-pi/pull/21155) by [@sjawhar](https://github.com/sjawhar), [#21152](https://github.com/can1357/oh-my-pi/pull/21152) by [@sjawhar](https://github.com/sjawhar))
- CPU profiles cover the whole capture and show idle time
- Large outputs with many `{`/`[` lines no longer stall
- Background processes: self-detaching daemons and macOS wrapper-launched services are left alone, reminders are more accurate, and `cmd &` servers survive exit in non-interactive modes ([#20572](https://github.com/can1357/oh-my-pi/issues/20572), [#20828](https://github.com/can1357/oh-my-pi/pull/20828) by [@koeria](https://github.com/koeria))
- `@` completion lists all folder entries and no longer flashes unrelated files
- `bash` reports when `exit` or `set -e` ended a call ([#18879](https://github.com/can1357/oh-my-pi/issues/18879), [#21002](https://github.com/can1357/oh-my-pi/pull/21002) by [@Bensonluo](https://github.com/Bensonluo))
- Sessions with missing images continue with placeholders ([#20903](https://github.com/can1357/oh-my-pi/issues/20903), [#20906](https://github.com/can1357/oh-my-pi/pull/20906) by [@koeria](https://github.com/koeria))
- `!` commands that probe the terminal no longer wait about 5 seconds ([#10214](https://github.com/can1357/oh-my-pi/issues/10214), [#19946](https://github.com/can1357/oh-my-pi/pull/19946) by [@JamieJ5926](https://github.com/JamieJ5926))
- ACP turns interrupted by signals can be resumed, and signal exit codes are reported correctly ([#20446](https://github.com/can1357/oh-my-pi/pull/20446) by [@nick-maderight](https://github.com/nick-maderight), [#20400](https://github.com/can1357/oh-my-pi/pull/20400) by [@JamieJ5926](https://github.com/JamieJ5926))
- Collaboration guests keep history, and large joins no longer close the room ([#20990](https://github.com/can1357/oh-my-pi/pull/20990) by [@sjawhar](https://github.com/sjawhar), [#17286](https://github.com/can1357/oh-my-pi/issues/17286))
- Paged SQLite reads no longer stall on row counts ([#17554](https://github.com/can1357/oh-my-pi/pull/17554) by [@Bensonluo](https://github.com/Bensonluo))
- Timed-out model discovery no longer overwrites the model cache ([#20720](https://github.com/can1357/oh-my-pi/pull/20720) by [@lij113](https://github.com/lij113))
- Cursor sessions no longer compact prematurely, and they show completed tool output after interruptions ([#20510](https://github.com/can1357/oh-my-pi/issues/20510), [#20356](https://github.com/can1357/oh-my-pi/pull/20356) by [@morali](https://github.com/morali))
- Sessions saved with a web-search model restore the default chat model ([#17314](https://github.com/can1357/oh-my-pi/issues/17314), [#20383](https://github.com/can1357/oh-my-pi/pull/20383) by [@JamieJ5926](https://github.com/JamieJ5926))
- SQL/Redis sessions stay writable during rewrites and save idle recaps ([#20740](https://github.com/can1357/oh-my-pi/pull/20740) by [@sjawhar](https://github.com/sjawhar), [#20743](https://github.com/can1357/oh-my-pi/pull/20743) by [@sjawhar](https://github.com/sjawhar))
- `omp --help` works without the native addon ([#20733](https://github.com/can1357/oh-my-pi/pull/20733) by [@Quantum-Quasar](https://github.com/Quantum-Quasar))
- `/usage` shows Z.AI quotas as percentages ([#9979](https://github.com/can1357/oh-my-pi/pull/9979) by [@aleister1102](https://github.com/aleister1102))
- Fixed startup failures when several omp processes start on the same database ([#17968](https://github.com/can1357/oh-my-pi/pull/17968) by [@sjawhar](https://github.com/sjawhar))
- The TUI no longer freezes on unresponsive filesystems or while streaming large edits under TTSR
- Tall SVG figures fit on short SIXEL/iTerm2 terminals ([#20977](https://github.com/can1357/oh-my-pi/issues/20977))
- Python eval tool results can be read as attributes (e.g. `result.text`) as well as keys, and a missing field lists the available ones ([#21210](https://github.com/can1357/oh-my-pi/pull/21210) by [@aktanazat](https://github.com/aktanazat))
- A theme that fails to load now shows a warning with the reason instead of silently falling back to `dark` ([#21185](https://github.com/can1357/oh-my-pi/pull/21185) by [@ahashim](https://github.com/ahashim))
- Interactive sessions whose parent shell and terminal are gone shut down instead of lingering as orphans ([#21135](https://github.com/can1357/oh-my-pi/pull/21135) by [@itskaism](https://github.com/itskaism))
- The bash tool's `compgen -G`/`-f`/`-d` list matching paths, and `compgen -X` matches as bash does ([#21237](https://github.com/can1357/oh-my-pi/pull/21237) by [@itskaism](https://github.com/itskaism))
- `/models` explains why a role or preset name is refused, and Tern shows the naming rule beside the field ([#21226](https://github.com/can1357/oh-my-pi/pull/21226) by [@peterrauscher](https://github.com/peterrauscher))
- Mnemopi first-turn auto-recall no longer holds the first prompt while the embedder is busy; after 10 seconds it recalls by keyword instead ([#21173](https://github.com/can1357/oh-my-pi/issues/21173))
- `timeout` in the bash tool waits for commands that handle its signal, and sends `KILL` only with `-k`, as GNU `timeout` does ([#21166](https://github.com/can1357/oh-my-pi/issues/21166))

## [19.4.0] - 2026-11-30

### Breaking Changes

- System prompt overrides and command templates now use Jinja-style syntax. Plain `{{ variable }}` placeholders and `$1` arguments still work. To migrate Handlebars blocks and helpers, see the system prompt customization guide.
- Subagents no longer start their own subagents by default because `task.maxRecursionDepth` now defaults to `1`. To allow nesting again, set it to `2` or higher, or to `-1` for no limit.

### Added

- Spotlight can rank through an auth gateway: set `spotlight.url` to `<gateway>/v1/spotlight` and `STENCIL_API_KEY` to the gateway token. `omp auth-gateway stdio` serves the route on the CLI's own Stencil login.
- Added `o2ctl mcp` shell commands so agents can mount, inspect, reconnect, and unmount MCP servers at runtime; a server that needs OAuth opens its login page in Tern or your browser
- Added `/schedule <when> <prompt>` to send a prompt later: after a duration (`2h30m`), at a clock time (`14:05`), or when your provider's usage limit resets (`reset`). `/schedule` lists scheduled prompts, `/schedule cancel <id>|all` cancels them, and the status line counts down to the next one. Scheduled prompts are kept when you quit and resume.
- Added `omp mv <source> <destination>` to move a folder on the same filesystem along with its sessions, saved prompts and recaps. Close sessions in the folder before moving it.
- `omp toks` now counts tokens for Gemma 3, Gemma 4 E4B, Qwen 2 / Xiaomi MiMo, MiniMax and Llama 4 / Meta Muse, and adds an offline Gemini 4 count.
- Added `omp debug profile|report|memory <pid>` to debug a running session from another terminal. `profile` captures the main thread and all subagent workers over the same window (`--seconds`, default 10). Results are saved to `~/.omp/reports`. Setting `OMP_JITDUMP=1` makes the dev launcher write a JavaScriptCore jitdump so native profilers can name JIT frames.
- `o2ctl services` now shows service status and recent logs, restarts services with their saved launch commands, and can unregister adopted services without stopping their processes.
- Python `eval` kernels now reclaim memory after five unused turns when usage is above 2 GB, and prompt the agent to reset the kernel at 4 GB. On macOS, freed memory is returned to the system by default.
- Tern agent and job management: tray cards are sorted by urgency, show failure reasons and offer Retry/Re-run actions. Live details can be expanded in the conversation. Finished background agents leave a receipt showing time, cost and lines changed. The card menu adds Steer…, Stop turn and Kill. A new Tape view (`/hub`) shows a timeline of all agents and jobs.
- A draft that starts with an `@agent` chip is sent to that agent without switching views. In Tern, the composer shows the addressed agent and its state, and Esc clears the address.
- Added `tab.act(intent)`/`tab.expect(condition)` for browser tabs and `win.act`/`win.expect` for computer-use windows, so the judge model can run multi-step navigation in one loop. These are controlled by `act.enabled` (default `auto`). Eval `judge()` also supports `box` questions that locate a target in an image.
- `ask` can show quick yes/no questions as a swipeable deck of cards (`<booldeck>`) with images, SVG or Mermaid diagrams, plus skip and undo. `ask` forms also render Mermaid diagrams, and the terminal now displays `<img>` pictures.
- Added the `tui.codeFrame` setting (off by default), which draws terminal code blocks between dashed lines labeled with the language ([#20913](https://github.com/can1357/oh-my-pi/pull/20913) by [@wapenshaw](https://github.com/wapenshaw)).
- In Tern, the `/model` hub can assign an icon to a provider that has no logo. The icon is saved under `providerIcons` in `models.yml`. The model switcher also shows a Frontier chart that plots models by price against intelligence.

### Changed

- `/restart` now cuts off running work the way a crash does, so the relaunch picks up the interrupted turn and every running subagent, foreground or background, exactly like `omp --restore`.
- MCP servers that connect, reconnect with new instructions, or disconnect mid-conversation no longer rewrite the system prompt; the agent learns of the change from a hidden notice before its next request, even mid-turn, so the prompt cache survives.
- When a retry fallback can't read the primary model's server compaction, compaction uses the next configured method instead, so switching back no longer re-reads the full history ([#21114](https://github.com/can1357/oh-my-pi/pull/21114) by [@Mannan-Goyal](https://github.com/Mannan-Goyal)).
- After a fork or branch, the status line's cost starts from zero and shows the session's earlier spend in brackets, such as `$0.42 [$3.10]`.
- The agent no longer refuses related work as out of scope, removes old aliases only when replacing code, and tests every edge case the request names before finishing.
- `/resume` shows compact results with highlighted matches, opens large histories faster, ranks matches better, and can group sessions by folder.
- Improved `@` completion: Tab picks the highlighted row, folder completion lists every entry, and the list no longer flickers while you type.
- `timeout` in the bash tool now also kills processes left running by its command, except `nohup` programs, self-detaching daemons and `timeout --foreground`.

### Fixed

- An HTTP MCP server that answers `resources/templates/list` (or another resource/prompt listing) with 401/403 no longer puts omp into an endless OAuth refresh and re-attach loop; after one refresh the listing is logged and skipped, and the server stays connected ([#21130](https://github.com/can1357/oh-my-pi/issues/21130)).
- `/copy` no longer lists empty assistant turns, such as a cancelled reply, that had nothing to copy ([#20869](https://github.com/can1357/oh-my-pi/issues/20869))
- Fixed mouse input in `/settings` and other fullscreen screens when `tui.mouse` is off.
- Fixed session persistence: large sessions no longer make unnecessary temporary transcript copies, SQL- and Redis-backed sessions stay writable during rewrites, and starting several `omp` processes on one database no longer fails ([#21102](https://github.com/can1357/oh-my-pi/pull/21102) by [@joshuaswarren](https://github.com/joshuaswarren), [#20740](https://github.com/can1357/oh-my-pi/pull/20740) by [@sjawhar](https://github.com/sjawhar), [#20743](https://github.com/can1357/oh-my-pi/pull/20743) by [@sjawhar](https://github.com/sjawhar), [#17968](https://github.com/can1357/oh-my-pi/pull/17968) by [@sjawhar](https://github.com/sjawhar)).
- Saving settings no longer strips comments and formatting from a hand-edited `config.yml` ([#11477](https://github.com/can1357/oh-my-pi/issues/11477), [#21119](https://github.com/can1357/oh-my-pi/pull/21119) by [@XYZ1024-alt](https://github.com/XYZ1024-alt)).
- Fixed model and provider issues: Claude `reasoning_extraction` refusals are no longer repeated after a resume, switching away from OpenAI after a remote compaction no longer fails, Anthropic `compaction_content_mismatch` errors no longer trigger useless retries, and Cursor sessions no longer compact too early ([#21113](https://github.com/can1357/oh-my-pi/pull/21113) by [@Mannan-Goyal](https://github.com/Mannan-Goyal), [#20099](https://github.com/can1357/oh-my-pi/issues/20099), [#20342](https://github.com/can1357/oh-my-pi/pull/20342) by [@lemonleks](https://github.com/lemonleks), [#15377](https://github.com/can1357/oh-my-pi/issues/15377), [#20510](https://github.com/can1357/oh-my-pi/issues/20510), [#20356](https://github.com/can1357/oh-my-pi/pull/20356) by [@morali](https://github.com/morali)).
- Ctrl+R no longer closes dialogs that are shown in place of the composer ([#21072](https://github.com/can1357/oh-my-pi/pull/21072) by [@Dangerboi](https://github.com/Dangerboi)).
- The eval `commit` helper now runs hooks the same way `git commit -m` does ([#21065](https://github.com/can1357/oh-my-pi/pull/21065) by [@Dangerboi](https://github.com/Dangerboi)).
- Commands no longer inherit the terminal's `OSC7577_TOKEN` ([#21056](https://github.com/can1357/oh-my-pi/issues/21056)).
- `--offline` now keeps reads of X URLs on the active model's provider ([#21058](https://github.com/can1357/oh-my-pi/pull/21058) by [@Dangerboi](https://github.com/Dangerboi)).
- Fixed MCP issues: connections to legacy Streamable HTTP servers and servers with empty GET listeners now work, and tool results keep images inline and save other binary content to files ([#21053](https://github.com/can1357/oh-my-pi/pull/21053) by [@ThaddeusJiang](https://github.com/ThaddeusJiang), [#21079](https://github.com/can1357/oh-my-pi/issues/21079), [#14598](https://github.com/can1357/oh-my-pi/issues/14598)).
- Fixed ask forms and dialogs: they now fit the terminal and scroll, and rows they push off screen go to scrollback ([#20920](https://github.com/can1357/oh-my-pi/pull/20920) by [@loishi](https://github.com/loishi), [#20788](https://github.com/can1357/oh-my-pi/pull/20788) by [@jaredlyon](https://github.com/jaredlyon), [#20816](https://github.com/can1357/oh-my-pi/issues/20816)).
- `/rewind` now opens on the cancelled prompt instead of an empty interrupted turn ([#20867](https://github.com/can1357/oh-my-pi/issues/20867)).
- LSP now reports server exits instead of timing out, handles checkouts reached through symlinks, and `lsp reload` restarts TypeScript analysis ([#19238](https://github.com/can1357/oh-my-pi/issues/19238), [#20459](https://github.com/can1357/oh-my-pi/pull/20459) by [@J4ck1e2000](https://github.com/J4ck1e2000), [#20402](https://github.com/can1357/oh-my-pi/pull/20402) by [@alphastorm](https://github.com/alphastorm)).
- Fixed browser tool issues: query strings are hidden from relay status, sensitive headers are redacted in `request(id)`, pages from multiple Chrome profiles are listed, named tabs attach correctly over `app.cdp_url`, `ariaSnapshot({ diff: true })` returns diffs, and `tab.requests` accepts `*` globs ([#20447](https://github.com/can1357/oh-my-pi/issues/20447), [#19582](https://github.com/can1357/oh-my-pi/issues/19582), [#20427](https://github.com/can1357/oh-my-pi/pull/20427) by [@JamieJ5926](https://github.com/JamieJ5926), [#20293](https://github.com/can1357/oh-my-pi/pull/20293) by [@xiaolikt](https://github.com/xiaolikt), [#16621](https://github.com/can1357/oh-my-pi/issues/16621), [#16622](https://github.com/can1357/oh-my-pi/issues/16622), [#21007](https://github.com/can1357/oh-my-pi/pull/21007) by [@H4vC](https://github.com/H4vC)).
- Fixed isolated task merge-back failing on a root runtime lock ([#12328](https://github.com/can1357/oh-my-pi/issues/12328), [#20414](https://github.com/can1357/oh-my-pi/pull/20414) by [@JamieJ5926](https://github.com/JamieJ5926)).
- RPC stdin now rejects oversized or invalid UTF-8 commands as parse errors ([#20410](https://github.com/can1357/oh-my-pi/pull/20410) by [@JamieJ5926](https://github.com/JamieJ5926)).
- Fixed grep output highlighting ([#21090](https://github.com/can1357/oh-my-pi/pull/21090) by [@JustasMasiulis](https://github.com/JustasMasiulis)).
- Fixed Tern on phones, where All agents didn't open the agent hub, and copying a sent prompt in Tern now includes its images.
- Fixed prompt-cache reuse after rewinds, branches, forks, clones and resumes ([#21110](https://github.com/can1357/oh-my-pi/issues/21110), [#16855](https://github.com/can1357/oh-my-pi/issues/16855), [#18836](https://github.com/can1357/oh-my-pi/issues/18836), [#20391](https://github.com/can1357/oh-my-pi/pull/20391) by [@JamieJ5926](https://github.com/JamieJ5926)).
- Fixed slow selection movement on the `/extensions` ALL tab ([#21101](https://github.com/can1357/oh-my-pi/issues/21101)).
- `web_search` on Parallel now respects `site:` paths and reports engines whose results were all out of scope ([#21082](https://github.com/can1357/oh-my-pi/issues/21082)).
- Fixed memory retention from finished subagents, debug capture, stale file snapshots and `fd` on large trees. `bash` also limits traces of large scripts ([#21030](https://github.com/can1357/oh-my-pi/pull/21030) by [@sjawhar](https://github.com/sjawhar), [#21050](https://github.com/can1357/oh-my-pi/issues/21050), [#20982](https://github.com/can1357/oh-my-pi/pull/20982) by [@sjawhar](https://github.com/sjawhar), [#20983](https://github.com/can1357/oh-my-pi/pull/20983) by [@sjawhar](https://github.com/sjawhar), [#20981](https://github.com/can1357/oh-my-pi/pull/20981) by [@sjawhar](https://github.com/sjawhar), [#20882](https://github.com/can1357/oh-my-pi/issues/20882)).
- Fixed status line segments under built-in presets ([#20911](https://github.com/can1357/oh-my-pi/issues/20911), [#21014](https://github.com/can1357/oh-my-pi/pull/21014) by [@hyeonggyu](https://github.com/hyeonggyu)).
- Fixed shell tool issues: long in-process utilities no longer stall other tools, `fd … | head` exits early, large outputs no longer stall, and `!` commands that probe the terminal no longer hang for about 5 seconds ([#21050](https://github.com/can1357/oh-my-pi/issues/21050), [#10214](https://github.com/can1357/oh-my-pi/issues/10214), [#19946](https://github.com/can1357/oh-my-pi/pull/19946) by [@JamieJ5926](https://github.com/JamieJ5926)).
- Tool commands run inside `bash` now accept multiple values for array flags, validate paths after a `cd`, show array item fields in `--help`, and report `parentToolCallId` ([#21045](https://github.com/can1357/oh-my-pi/issues/21045), [#20271](https://github.com/can1357/oh-my-pi/issues/20271), [#20288](https://github.com/can1357/oh-my-pi/pull/20288) by [@koeria](https://github.com/koeria)).
- A CLI prompt that starts with `/skill:<name>` now runs the skill ([#16506](https://github.com/can1357/oh-my-pi/issues/16506), [#16502](https://github.com/can1357/oh-my-pi/issues/16502)).
- `/review` and diff views now work with reftable repositories, and `/annotate`/`/review` check for newer PR revisions before reusing a cached diff ([#16591](https://github.com/can1357/oh-my-pi/issues/16591), [#20905](https://github.com/can1357/oh-my-pi/pull/20905) by [@anatoli-tsinovoy](https://github.com/anatoli-tsinovoy)).
- Fixed restore: `omp --restore` restarts only subagents that were active in the last run, and interrupted ACP turns can be resumed ([#16868](https://github.com/can1357/oh-my-pi/issues/16868), [#20446](https://github.com/can1357/oh-my-pi/pull/20446) by [@nick-maderight](https://github.com/nick-maderight), [#20400](https://github.com/can1357/oh-my-pi/pull/20400) by [@JamieJ5926](https://github.com/JamieJ5926)).
- Fixed model discovery: Ollama models without tool support now use text tool calls, llama.cpp exposes decision models to the `judge` role, LiteLLM shows the correct reasoning levels, and a timed-out discovery no longer overwrites the cached model list ([#21041](https://github.com/can1357/oh-my-pi/issues/21041), [#20997](https://github.com/can1357/oh-my-pi/issues/20997), [#11353](https://github.com/can1357/oh-my-pi/issues/11353), [#20720](https://github.com/can1357/oh-my-pi/pull/20720) by [@lij113](https://github.com/lij113)).
- Fixed models hub issues: thinking-level chips follow the symbol preset, and fallback chains list only chat-eligible models ([#21016](https://github.com/can1357/oh-my-pi/issues/21016), [#20897](https://github.com/can1357/oh-my-pi/issues/20897), [#20907](https://github.com/can1357/oh-my-pi/pull/20907) by [@koeria](https://github.com/koeria)).
- Extensions loaded by the compiled binary can now import `autolearn/settings` ([#16454](https://github.com/can1357/oh-my-pi/issues/16454)).
- The todo reminder no longer automatically continues a turn that ends with a recommendation ([#17253](https://github.com/can1357/oh-my-pi/issues/17253)).
- Fixed eval issues: on Windows, subagent calls that previously deadlocked now fail with an explanation, and eval starts even if the working directory was deleted ([#18644](https://github.com/can1357/oh-my-pi/issues/18644), [#16376](https://github.com/can1357/oh-my-pi/issues/16376)).
- Hindsight auto-recall now respects the server's 500-token query limit ([#17787](https://github.com/can1357/oh-my-pi/issues/17787)).
- Fixed table charts with day-first dates and non-ASCII units ([#16331](https://github.com/can1357/oh-my-pi/issues/16331)).
- The bash visualization now shows script shims as the command that ran ([#19627](https://github.com/can1357/oh-my-pi/issues/19627)).
- Composer predictions now work on more reasoning models and reappear after a resume ([#20992](https://github.com/can1357/oh-my-pi/pull/20992) by [@shryu1994](https://github.com/shryu1994)).
- Wrapped diff rows in the git app now break at word boundaries ([#21020](https://github.com/can1357/oh-my-pi/pull/21020) by [@aleister1102](https://github.com/aleister1102)).
- Fixed subagent cost totals, workspace reuse, MCP tool views, and state display in the Agent Hub, HUD and tray ([#21029](https://github.com/can1357/oh-my-pi/pull/21029) by [@sjawhar](https://github.com/sjawhar), [#21033](https://github.com/can1357/oh-my-pi/pull/21033) by [@sjawhar](https://github.com/sjawhar), [#21031](https://github.com/can1357/oh-my-pi/pull/21031) by [@sjawhar](https://github.com/sjawhar), [#21032](https://github.com/can1357/oh-my-pi/pull/21032) by [@sjawhar](https://github.com/sjawhar), [#20989](https://github.com/can1357/oh-my-pi/pull/20989) by [@sjawhar](https://github.com/sjawhar), [#20922](https://github.com/can1357/oh-my-pi/pull/20922) by [@Xytronix](https://github.com/Xytronix)).
- Fixed service logs: progress-bar redraws are collapsed into one line, memory use is bounded, and logs are cleared at 25 MiB. CPU profiles also cover the whole capture.
- Fixed `edit` patch handling and error messages.
- Fixed background process handling: daemons are no longer killed by mistake, and `cmd &` servers keep running after omp exits in non-interactive modes ([#20572](https://github.com/can1357/oh-my-pi/issues/20572), [#20828](https://github.com/can1357/oh-my-pi/pull/20828) by [@koeria](https://github.com/koeria)).
- A `bash` call that ends through `exit` or `set -e` now reports how it ended, and commands killed by a signal report the correct exit code ([#18879](https://github.com/can1357/oh-my-pi/issues/18879), [#21002](https://github.com/can1357/oh-my-pi/pull/21002) by [@Bensonluo](https://github.com/Bensonluo)).
- Sessions with missing images now show placeholders instead of failing ([#20903](https://github.com/can1357/oh-my-pi/issues/20903), [#20906](https://github.com/can1357/oh-my-pi/pull/20906) by [@koeria](https://github.com/koeria)).
- The checkpoint tool description now explains that it creates conversation checkpoints, not Git checkpoints ([#20230](https://github.com/can1357/oh-my-pi/issues/20230), [#20404](https://github.com/can1357/oh-my-pi/pull/20404) by [@JamieJ5926](https://github.com/JamieJ5926)).
- Collaboration guests keep earlier history, and joining a large session no longer closes the room ([#20990](https://github.com/can1357/oh-my-pi/pull/20990) by [@sjawhar](https://github.com/sjawhar), [#17286](https://github.com/can1357/oh-my-pi/issues/17286)).
- Fixed selective commit summaries, hook variables, `take(path)` safety, and files that were moved and then edited ([#20397](https://github.com/can1357/oh-my-pi/pull/20397) by [@alphastorm](https://github.com/alphastorm), [#20364](https://github.com/can1357/oh-my-pi/issues/20364), [#20367](https://github.com/can1357/oh-my-pi/pull/20367) by [@Eridanus117](https://github.com/Eridanus117), [#20036](https://github.com/can1357/oh-my-pi/issues/20036), [#20221](https://github.com/can1357/oh-my-pi/pull/20221) by [@JamieJ5926](https://github.com/JamieJ5926), [#20298](https://github.com/can1357/oh-my-pi/issues/20298), [#20308](https://github.com/can1357/oh-my-pi/pull/20308) by [@koeria](https://github.com/koeria)).
- Paged reads of large SQLite tables no longer stall ([#17554](https://github.com/can1357/oh-my-pi/pull/17554) by [@Bensonluo](https://github.com/Bensonluo)).
- Sessions saved with a web-search model selected now restore the default chat model ([#17314](https://github.com/can1357/oh-my-pi/issues/17314), [#20383](https://github.com/can1357/oh-my-pi/pull/20383) by [@JamieJ5926](https://github.com/JamieJ5926)).
- A notice is now shown when auto-learn creates a skill ([#20440](https://github.com/can1357/oh-my-pi/pull/20440) by [@BadAd84](https://github.com/BadAd84)).
- `omp --help` now works without the native addon ([#20733](https://github.com/can1357/oh-my-pi/pull/20733) by [@Quantum-Quasar](https://github.com/Quantum-Quasar)).
- `/usage` now shows percentage-only Z.AI quotas as percentages ([#9979](https://github.com/can1357/oh-my-pi/pull/9979) by [@aleister1102](https://github.com/aleister1102)).
- The TUI no longer freezes on unresponsive filesystems or while streaming large edits with TTSR rules.
- Tall SVG figures now fit on short SIXEL and iTerm2 terminals ([#20977](https://github.com/can1357/oh-my-pi/issues/20977)).
- Lookups by session id now find Chrome side panel sessions ([#20865](https://github.com/can1357/oh-my-pi/issues/20865)).
- Running tool cards keep updating across new turns ([#11136](https://github.com/can1357/oh-my-pi/issues/11136), [#20313](https://github.com/can1357/oh-my-pi/issues/20313)).
- On Linux, prompts no longer hang when `systemd-logind` doesn't respond ([#20307](https://github.com/can1357/oh-my-pi/issues/20307)).
- Extension presenters now receive TTSR notices and todo reminders, and invalid `context` hook output is dropped and reported ([#20994](https://github.com/can1357/oh-my-pi/issues/20994), [#20910](https://github.com/can1357/oh-my-pi/issues/20910)).
- Codex auto-reset no longer uses another Team member's reset ([#20619](https://github.com/can1357/oh-my-pi/issues/20619)).

## [18.18.8] - 2026-11-11

### Changed

- `curl -fsSL https://omp.sh/install | sh` and `install.ps1` now install the standalone binary by default, even when bun is present, so installs get delta updates; pass `--source`/`-Source` for a bun package install
- Ask forms can attach notes to selected options; those notes accompany the answers separately from submitted form values ([#18779](https://github.com/can1357/oh-my-pi/pull/18779) by [@Shadorain](https://github.com/Shadorain))

### Fixed

- Claude auto-redeem now spends a full saved reset on an account blocked by its weekly limit when the reset also clears the Fable cap; such resets were treated as Fable-only and skipped while Fable usage had room ([#18801](https://github.com/can1357/oh-my-pi/pull/18801))
- Fixed agents showing as idle in the Agent Hub while still running after a failed streaming edit preview (`edit.streamingAbort`) auto-recovered the turn ([#18790](https://github.com/can1357/oh-my-pi/pull/18790) by [@H4vC](https://github.com/H4vC))
- A browser call on a tab that is not open now says to open it with `await browser.open({ name })` (Python: `await browser.open(name=…)`) and the url and app it was opened with, instead of pointing at the removed `action:"open"` ([#18739](https://github.com/can1357/oh-my-pi/pull/18739) by [@will-bogusz](https://github.com/will-bogusz))
- Fixed `computer.window({ app })` and `computer.windows({ app })` matching similarly named apps when the exact app name has an open window, such as Google Chrome alongside Google Chrome for Testing ([#18744](https://github.com/can1357/oh-my-pi/pull/18744) by [@will-bogusz](https://github.com/will-bogusz))
- In Tern, browser `role/` selectors keep input roles and names under Turkish and Azeri locales ([#18658](https://github.com/can1357/oh-my-pi/pull/18658) by [@will-bogusz](https://github.com/will-bogusz))
- Chrome `role/RootWebArea` waits with `visible` return the document instead of failing, and `hidden` waits keep waiting ([#18658](https://github.com/can1357/oh-my-pi/pull/18658) by [@will-bogusz](https://github.com/will-bogusz))
- An `omp -p` or other omp that your session's bash tool or eval cell starts inside Tern or cmux no longer picks Tern or cmux from the pane it inherited, so its browser tabs stop floating over your pane ([#18773](https://github.com/can1357/oh-my-pi/pull/18773) by [@will-bogusz](https://github.com/will-bogusz))
- Browser relay connections sharing a tab no longer lose cross-site frames when another connection disables auto-attachment on its page; automatic children detach locally when their last armed page leaves, while explicitly attached frame subtrees remain usable after opting out ([#18657](https://github.com/can1357/oh-my-pi/pull/18657) by [@will-bogusz](https://github.com/will-bogusz))
- Browser agents now say when a step can't be done through the page, instead of patching the page with scripts and reporting the step as done ([#18761](https://github.com/can1357/oh-my-pi/pull/18761) by [@will-bogusz](https://github.com/will-bogusz))
- An extension's `assistant_message` rewrite now reaches the next Codex Responses request: same-model native replay used to resend the captured original text while the transcript showed the rewritten one ([#18312](https://github.com/can1357/oh-my-pi/issues/18312))
- MCP reconnects and tool-list refreshes now keep extension-deactivated tools inactive while enabling newly discovered tools ([#18678](https://github.com/can1357/oh-my-pi/issues/18678)).
- Exiting after aborting a `bash` command now waits for its TERM-resistant foreground processes to be killed ([#18669](https://github.com/can1357/oh-my-pi/issues/18669)).
- An `edit` touching several files that anchors lines no read displayed now reveals those lines for every file in one rejection, so the identical resend applies instead of being rejected again for the next file ([#18742](https://github.com/can1357/oh-my-pi/pull/18742) by [@MaisonnatM](https://github.com/MaisonnatM))
- `omp auth-gateway stdio` now serves judge, image, speech, embedding, rerank and video models: `/v1/models` lists them, and `/v1/systemone` answers `typesafe/jev-*` or `@judge` instead of 404, or 422 from a chat model ([#18740](https://github.com/can1357/oh-my-pi/pull/18740) by [@andyhite](https://github.com/andyhite))
- `omp auth-gateway stdio` no longer cuts its last responses off at 128 KiB when its input ends before a slow reader has read them ([#18740](https://github.com/can1357/oh-my-pi/pull/18740) by [@andyhite](https://github.com/andyhite))
- `omp --session <id> --restore` restores that session, as `omp --restore --session <id>` does, instead of opening the session picker: a bare `--restore` keeps a session `--session` or `--resume` already named ([#18685](https://github.com/can1357/oh-my-pi/pull/18685) by [@AdamDureyAtWillship](https://github.com/AdamDureyAtWillship))
- The legacy Pi virtual module now builds in an npm install that keeps the bundled Pi packages nested: it is anchored to the installed package, so its imports resolve through that package's own dependency graph ([#15208](https://github.com/can1357/oh-my-pi/issues/15208), [#18733](https://github.com/can1357/oh-my-pi/pull/18733) by [@yuzu-octopus](https://github.com/yuzu-octopus))
- User-level agents, commands, and other `~/.omp/agent` config (including agents saved from the agents hub) now follow `PI_CODING_AGENT_DIR`, matching where `omp agents unpack` writes ([#18684](https://github.com/can1357/oh-my-pi/issues/18684))
- Fixed `grep` and `glob` treating a `;` list that starts with an internal URL and includes a local path, such as `artifact://1;notes.txt`, as one address; each listed target is now searched ([#18714](https://github.com/can1357/oh-my-pi/pull/18714) by [@eggpeat](https://github.com/eggpeat))
- Isolated tasks that edit a file whose name contains spaces now commit that file, including in a nested git repository, instead of leaving it unstaged or committing a different file that shares part of the name ([#18715](https://github.com/can1357/oh-my-pi/pull/18715) by [@eggpeat](https://github.com/eggpeat))
- A disposed or switched session now releases every persistent shell it owns, including the ones a surface keeps under a name of its own (`/loop` conditions), instead of holding one native shell per surface for the life of the process ([#18717](https://github.com/can1357/oh-my-pi/pull/18717) by [@eggpeat](https://github.com/eggpeat))

## [18.18.7] - 2026-11-10

## [18.18.0] - 2026-11-07

Older entries are archived in [packages/coding-agent/CHANGELOG.md@b5de5f338a1f](https://github.com/can1357/oh-my-pi/blob/b5de5f338a1f0b261b92a53b45209b4167a94a8d/packages/coding-agent/CHANGELOG.md).
Older entries are archived in [packages/coding-agent/CHANGELOG.md@90c6a7ac2531](https://github.com/can1357/oh-my-pi/blob/90c6a7ac25315171505f03c82fa3c66dc9140c9e/packages/coding-agent/CHANGELOG.md).
