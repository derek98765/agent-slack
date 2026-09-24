# Stage 9: Left Rail, Workspaces, Branch Worktrees Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A workspace is a local folder (usually a git repo). Channels belong to a workspace; DMs are global. Agents never run on a repo's `main`: every agent turn in a git workspace runs in a worktree under `data/worktrees/<workspace-id>/<branch-slug>`, one worktree per branch shared by every agent on that branch. The per-agent working-dir / isolation settings go away. The UI gets a left rail (Chat / Task / Activity), a workspace switcher at the top of the sidebar, an "Add workspace" modal with a folder browser, a branch field on channels, and a folder override on DMs.

**Architecture:** A new `WorkspaceService` (`server/src/workspaces.ts`) answers two questions for a conversation: *where does an agent run* (`targetFor` → cwd, mode, branch; `ensureCwd` creates the worktree lazily) and *which Claude session does it resume* (`scopeFor` → the workspace id, or the override folder for a DM). `TurnCoordinator.startTurn` resolves both before running; a refusal (branch is `main`, git failed) surfaces as the usual system error message. `agent_sessions` is keyed by `(conversation, agent, workspace)` so a DM keeps one transcript but one Claude session per workspace. The selected workspace lives server-side in a `settings` table so DM turns know it.

**Tech Stack:** unchanged.

## Global Constraints

- `Agent` loses `workingDir`, `isolation`, `repoPath`, `branch`. Old frontmatter keys are ignored on read and dropped on save.
- Worktree rule: the branch must not be `main`, `master`, or the repo's default branch; the server refuses it both when saved on a channel and at turn start.
- A workspace that is not a git repo runs agents directly in the folder (no branch, no worktree). A DM folder override also runs directly in that folder; the UI warns when it is a git repo on its default branch.
- Migration: an existing database gets one "Default" workspace whose path is the most common old `workingDir` (else `data/workspace`); existing channels and session rows move into it.
- Changing a channel's branch resets its sessions (new cwd, new Claude sessions; the catch-up bundle re-sends the history).
- Tests that build conversations directly keep working: `workspaceId` is optional in `Db.createConversation`, and a conversation without a workspace and without a selected workspace runs in `data/workspace`.

## Review Focus

1. **Migration**: a pre-stage-9 database (sessions without `workspace_id`, agents with `workingDir`) boots into one Default workspace with channels and sessions attached (Task 1 test).
2. **cwd resolution**: channel in a git workspace → worktree on `chat/<slug>` (created once, reused); channel branch `main` → refused; non-git workspace → the folder itself; DM → `chat/<agent-slug>` in the selected workspace; DM override → that folder (Task 2 tests).
3. **Sessions per scope**: the same DM resumes a different Claude session in another workspace (Task 2 test).
4. **REST**: workspaces CRUD, folder browser, channel branch validation, DM override validation, worktree list/remove (Task 3 tests).
5. **UI**: rail, switcher filters channels, add-workspace modal with browser, branch on channels, DM header shows the folder (Task 4 manual).

---

### Task 1: Data model — agents without working dirs, workspaces, worktrees, settings, session scope

**Files:** `shared/src/index.ts`, `server/src/agents.ts`, `server/src/db.ts`, `server/src/seed.ts`, `server/src/importer.ts`, tests.

- [ ] `Agent` drops the four fields; `Workspace { id, name, path, color, createdAt }`; `Conversation` gains `workspaceId`, `branch`, `cwdOverride`; `AgentSession` gains `workspaceId`.
- [ ] `agents.ts`: parse/serialize without the fields; `NewAgent` needs only `name`; `AgentStore.legacyWorkingDirs()` reads the raw `workingDir` keys for the migration.
- [ ] `db.ts`: `workspaces`, `worktrees`, `settings` tables; `conversations` columns; `agent_sessions` rebuilt with `workspace_id` in the PK (rows copied with `''`); `ensureDefaultWorkspace(fallbackPath)` fills channels and sessions in. Session methods take a `scope` (default `''`).
- [ ] Seed and importer no longer take a working dir.
- [ ] Tests: agents round-trip ignores/drops old keys; db migration test; commit `feat(server): workspaces, worktrees and settings tables; agents lose working dirs`.

### Task 2: WorkspaceService and turn cwd

**Files:** `server/src/workspaces.ts` (new), `server/src/worktrees.ts`, `server/src/turns.ts`, `server/src/runner.ts`, `server/src/orchestrator.ts`, tests.

- [ ] `worktrees.ts`: `currentBranch`, `defaultBranch`, `pruneWorktrees`.
- [ ] `WorkspaceService`: `scopeFor(conv)`, `targetFor(conv)`, `ensureCwd(conv)`, `listWorktrees(ws)`, `removeWorktree(ws, branch)`, `removeAllWorktrees(ws)`.
- [ ] `RunTurnInput.cwd`; `TurnCoordinator` resolves cwd + scope in `startTurn`; orchestrator session reads/writes use the scope.
- [ ] Tests for review-focus 2 and 3; commit `feat(server): agents run in a worktree per branch, never on main`.

### Task 3: REST

**Files:** `server/src/app.ts`, `server/src/fs.ts` (new), tests.

- [ ] `GET/POST /api/workspaces`, `PUT/DELETE /api/workspaces/:id`, `GET /api/workspaces/:id/worktrees`, `DELETE /api/workspaces/:id/worktrees?branch=`, `GET/PUT /api/settings`, `GET /api/fs/dirs?path=`, `GET /api/conversations/:id/target`.
- [ ] `POST /api/conversations` takes `workspaceId` (required for channels) and `branch`; `PUT` takes `branch` (channels) and `cwdOverride` (DMs).
- [ ] Agent routes drop isolation handling; import drops `workingDir`.
- [ ] Commit `feat(server): workspace, folder browser and branch routes`.

### Task 4: Web

**Files:** `web/src/App.tsx`, `web/src/components/Rail.tsx` (new), `WorkspaceSwitcher.tsx` (new), `AddWorkspaceModal.tsx` (new), `FolderBrowser.tsx` (new), `WorkspaceSettingsModal.tsx` (new), `Sidebar.tsx`, `NewChannelModal.tsx`, `DetailsPanel.tsx`, `LimitsForm.tsx`, `MessagePane.tsx`, `AgentForm.tsx`, `ImportAgentsModal.tsx`, `store.ts`, `api.ts`, `theme.css`, tests.

- [ ] Rail with Chat / Task / Activity; Task and Activity render placeholders.
- [ ] Store: `workspaces`, `selectedWorkspaceId`, `targets`, `view`; `selectWorkspace` refetches DM targets.
- [ ] Switcher dropdown; add-workspace modal with folder browser + typed path + git info; workspace settings (worktrees, legacy worktrees note, delete).
- [ ] Channel creation and Details get a branch field; DM Details gets the folder override; DM header shows the folder.
- [ ] Agent form and import lose the working-dir fields. Sidebar filters channels by workspace.
- [ ] Commit `feat(web): left rail, workspace switcher, branches and folders`.

### Task 5: Docs — README, TODO. Commit `docs: stage 9 done`.
