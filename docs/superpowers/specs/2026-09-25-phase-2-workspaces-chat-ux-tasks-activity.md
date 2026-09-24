# Phase 2 — Workspaces, chat UX, agent settings, tasks, activity

Date: 2026-09-25
Status: decided with Derek, ready for per-stage plans
Builds on: `2026-09-24-agent-chat-app-design.md` (stages 1–8 done)

## 1. Goal

Turn the MVP into a Slack-like workplace for agents: a left rail (Chat, Task, Activity), workspaces that map to local
project repos, agents that feel like people typing (thinking / typing states, one bubble per paragraph), richer agent
settings with image avatars, a task board, and an activity feed with unread badges.

## 2. Decisions made with Derek

Workspaces
- A **workspace = one local folder**, usually a git repo. Any folder is allowed; git is optional. Worktree features are only
  offered when the folder is a git repo.
- **Channels belong to a workspace. DMs are global** (one thread per agent across all workspaces). Agent `MEMORY.md` is global.
- **Agents inside the app never work on a repo's `main`/`master`.** All agent work happens on a non-main branch in a
  git worktree kept under `data/worktrees/<workspace-id>/<branch-slug>`. The user's real checkout is never touched.
- **One worktree per branch, shared by every agent working on that branch.** The same agent can be on several branches at
  once. The per-agent `isolation` / `repoPath` / `branch` / `workingDir` settings go away.
- **Branch is chosen per channel** (Details), later per task. A channel with no branch chosen auto-creates
  `chat/<channel-slug>` when the first agent replies. A DM auto-creates `chat/<agent-slug>` in the **currently selected
  workspace**; the DM header shows which workspace/folder the agent is in.
- A DM can be pointed at **any local folder** as an override, not limited to a workspace. In that case the agent runs
  directly in that folder (no worktree, no branch rule; the UI warns if it is a git repo on main).
- Switcher: **dropdown at the top of the channel sidebar** showing the workspace avatar and name; both are clickable.
  Menu lists workspaces plus "Add workspace".
- Folder picking: **in-app folder browser** (server lists directories from `$HOME`) plus a typed absolute path.
  A native dialog can come later with Electron.
- Existing data migrates into one "Default" workspace.

Chat UX
- Two live states, shown as a speech bubble **in the message list right under the last message** (not by the composer):
  - **thinking…** — from turn start until the first text arrives, and again whenever a tool is running (`thinking · Read`,
    `thinking · Bash`). The tool name is shown.
  - **…** (typing) — text is arriving. **No partial text is shown**; only the `…` bubble.
- When several agents are live, one row per state with the agents' avatars **stacked horizontally** next to the bubble.
- **Replies are split into bubbles live, one per paragraph**, revealed as each paragraph completes. Split follows markdown
  structure: code blocks, lists and tables stay whole even though they contain blank lines; a heading stays with the
  paragraph under it. Tool-call rows sit between bubbles as today.
- The database keeps **one message per turn**; the split happens when rendering (live and for history, same splitter), so
  cost, search and catch-up bundles are unchanged.
- Name and time on the first bubble only; cost badge on the last.

Agent settings
- New fields: `language` (preset list incl. "Same as the user", plus custom text), `replyLength` (`concise` | `medium` | `long`),
  `tone` (presets Friendly / Professional / Blunt / Playful / Mentor, plus custom text), image `avatar`.
- These are prompt instructions injected into the persona append (a `# Style` section). They apply to **conversational
  replies only**; the PM's `@Name: task` routing lines keep their fixed format. `SAY:` / `ASK:` follow the settings.
- Avatar: **image upload** stored in the agent folder, served by the server. Until Derek provides a default image set, the
  default is a **colored placeholder** (color from the agent id, initial letter on it). Emoji avatars keep working as a fallback.
- The agent form is redesigned with sections; creation and editing use the same form. `data/agents/<id>/AGENT.md`
  remains the source of truth and hand edits still work.

Task board
- Per workspace. Columns fixed: **Backlog, In progress, Review, Done**.
- Fields: title, description (markdown), status, assignee (an agent or the user), priority (low / medium / high / urgent),
  **branch (optional)** — "the issue came from this branch"; blank means it comes from main and a fresh branch will be
  created when work starts.
- **Kanban with drag-and-drop and a list view, with a toggle.** Card click opens a detail panel.
- Agents picking tasks up automatically is out of scope for this phase, but the shape anticipates it (assignee, branch,
  optional link to a conversation).

Activity
- Feed of: **mentions of the user by an agent**, **PM `ASK:` questions**, **tool approval requests**, **tasks assigned to
  the user or moved to Review**. Unread items are highlighted; the rail icon shows a red count.
- **Display name** in app settings (defaults to the Mac username), shown instead of "You", used in group bundles, and
  agents are told to address the user as `@Name`.
- Sidebar: **unread channels in bold, red count badge for mentions**, like Slack.

Build order
- 9 → 13 as below. Workspaces first because everything else hangs off them.

## 3. Data model changes (SQLite unless noted)

```
workspaces          id, name, path, color, created_at
worktrees           workspace_id, branch, path, created_at         PK (workspace_id, branch)
conversations       + workspace_id (null for DMs), + branch (null = auto chat/<slug>), + cwd_override (DMs only)
agent_sessions      PK becomes (conversation_id, agent_id, workspace_id)  -- a DM keeps one transcript but one Claude
                    session per workspace; the existing last_seen_message_id catch-up gives the agent what it missed
tasks               id, workspace_id, title, description, status, assignee ('user' | agent id | null), priority,
                    branch, conversation_id, position, created_at, updated_at
settings            key, value                                     (display_name, selected_workspace_id)
conversation_reads  conversation_id, last_read_seq
activity            id, kind ('mention'|'ask'|'approval'|'task'), conversation_id, message_id, task_id, read, created_at
```

AGENT.md frontmatter: remove `workingDir`, `isolation`, `repoPath`, `branch`; add `language`, `replyLength`, `tone`,
`avatar` (emoji, or `file:avatar.png` for an uploaded image). Old keys are ignored on read and dropped on the next save.

Worktree rule: `branch` must not be `main` or `master` (or the repo's default branch); the server refuses it.
Worktree path: `data/worktrees/<workspace-id>/<branch-slug>`. Created lazily on first agent turn; listed and removable
from the workspace's settings.

## 4. Stages

### Stage 9 — Left rail, workspaces, branch worktrees
- Rail with Chat / Task / Activity (Task and Activity are placeholders until their stages).
- `workspaces` + `worktrees` tables, migration of existing agents and channels into a "Default" workspace
  (path = the most common existing `workingDir`, else `data/workspace`).
- Workspace switcher dropdown (avatar + name), "Add workspace" modal with folder browser (`GET /api/fs/dirs?path=`)
  and typed path; shows whether the folder is a git repo and its current branch.
- Channel creation and Details get a branch field; DM header shows the current folder with an override picker.
- Turn runner takes `cwd` from the conversation's worktree (auto-created) instead of the agent. Refuse main.
- Agent form loses the isolation/working-dir fields. Old per-agent worktrees are left on disk and noted in the UI.
- Sidebar filters channels by the selected workspace; DMs always shown.

### Stage 10 — Thinking / typing states and paragraph bubbles
- Store tracks per live turn: `phase` (`thinking` | `typing`), `tool` (name while a tool runs), a text buffer, and the list
  of completed segments.
- A markdown-aware live segmenter (fence, list, table, heading-attach rules) shared by live and history rendering, with
  unit tests in `web/test`.
- Indicator rows under the last message with stacked avatars; grouped-message metadata rules (name/time first, cost last).

### Stage 11 — Agent settings and avatars
- Frontmatter + validation for `language`, `replyLength`, `tone`, `avatar`; `# Style` section in `prompt.ts`; PM routing
  turns excluded.
- Avatar upload (`PUT /api/agents/:id/avatar`, served at `GET /api/agents/:id/avatar`), colored placeholder default,
  avatars used in sidebar, messages, indicator stacks, member lists.
- Agent form redesign: Identity, Style, Permissions, Budget sections; same component for create and edit.

### Stage 12 — Task board
- `tasks` table and REST; board page under the Task rail item, per workspace.
- Kanban (drag and drop) and list views with a toggle; card detail panel; assignee picker (agents + user); priority; branch.
- WebSocket `task.changed` for multi-tab freshness.

### Stage 13 — Activity, unread, display name
- `settings` (display name), `conversation_reads`, `activity` tables; events `activity.created`, `conversation.read`.
- Producers: `@Name` detection in agent messages, PM `ASK:`, `approval.requested`, task assigned-to-user / moved-to-Review.
- Activity page with unread highlighting and mark-as-read; rail badge; sidebar bold + mention count.
- Agents are told the user's name in the persona append and group bundles use it.

## 5. Risks and notes

- Resuming a Claude session from a different `cwd` is not guaranteed, hence one session per (DM, agent, workspace).
- Two agents on one branch share a worktree and can clash on files. This is the chosen trade-off ("work together on that
  branch"); the PM's `THEN` ordering is the tool to sequence conflicting work.
- Worktrees need their own `node_modules` etc.; the app does not install dependencies for agents.
- The live segmenter must produce the same bubbles as the history renderer, otherwise a reply "jumps" when the turn ends.
- Long structured replies become many bubbles by design; a "merge one-line bubbles" rule can be added if it gets noisy.
