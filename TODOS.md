# TODOS

Features Korev does not have yet, roughly in the order they would help.

- **Tool approvals for Codex.** `codex exec` cannot ask before a tool call. Korev runs Codex in its
  `workspace-write` sandbox (`read-only` in plan mode) instead, and lets Codex's auto-reviewer decide
  requests to leave the sandbox (**Codex reviews its own escalations**).
- **Read-only linked workspaces for Codex.** Codex gets every linked worktree as a `writable_roots`
  entry (`agents.ts`), so a Codex lead that plans a task across repositories can edit the other
  repositories before their lanes start. Split `addDirs` into readable and writable directories, and
  keep the git directories writable so Codex can still commit.
- **Board by stage on the phone.** The iPhone app has no By stage layout. `taskSwimlanes` and
  `workspaceStage` are in `shared/`, so the phone can use the same rows and columns.
- **Time in stage.** A Board card does not say how long it has been in its column. Korev would
  need to save when each workspace entered its stage.
- **Next step for each Board row.** A swimlane header could say what the task waits for next,
  for example "2 lanes to test, then merge #41". Decide the rule after more use of the Board.
- **Show invalid `.korev/settings.toml` values.** A key with a wrong type, for example
  `agent_review = "true"`, silently falls back to its default (`flag()` in
  `shared/repo-settings.ts`). The repository settings page could show the bad value.
- **Keyboard jump between Board rows.** On a long Board, moving between swimlanes takes many Tab
  presses. A shortcut could move to the next or previous swimlane.
