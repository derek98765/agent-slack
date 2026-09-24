# Agent Chat App — Design Spec

Date: 2026-09-24
Status: proposed, awaiting approval

## 1. Goal

A local, single-user app that looks like a messaging app. Each contact is a Claude Code agent
driven through the Claude Agent SDK (`@anthropic-ai/claude-agent-sdk` 0.3.x, uses the existing
`claude` login). Direct chats and group chats, persisted history, per-agent permanent memory,
tool approvals in the thread, and loop/cost limits for agent-to-agent conversation.

## 2. Decisions already made with Derek

- Agents are mostly code-working. Each agent points at a plain directory or a git worktree of a
  shared repo (configurable per agent).
- Permissions are hands-off by default with a short "ask" list; approvals appear as cards in chat.
- Agents inherit the whole global Claude Code setup (settings, CLAUDE.md, skills, MCP servers).
- Runtime: one Node server + browser UI (Vite). Electron is a later wrapper.
- Process model: **spawn one `query()` per turn, resume by session id** (Option 1).
- Group orchestration is plain code (`@mention` parsing), not a model.
- SQLite is the display/group source of truth. Claude's own session files are each agent's
  private context. We never parse them.
- Two kinds of memory: `MEMORY.md` per agent (permanent notes, never auto-cleared) and chat
  history (clearable; clearing starts a fresh Claude session).

## 3. Architecture

```
web/  (React + Vite + Tailwind)  <── WebSocket + REST ──>  server/ (Node + TypeScript)
                                                             ├── db.ts           SQLite (better-sqlite3), FTS5 search
                                                             ├── agents.ts       agent CRUD, memory folder, avatar
                                                             ├── runner.ts       one turn = one SDK query(); streams events
                                                             ├── permissions.ts  policy -> canUseTool decisions + approval cards
                                                             ├── orchestrator.ts group chat routing, loop + cost limits, stop-all
                                                             ├── worktrees.ts    git worktree add/remove
                                                             └── events.ts       in-process event bus -> WebSocket fan-out
shared/ (TypeScript types for models + WS events, used by both)
data/   (gitignored) app.db, agents/<id>/MEMORY.md, worktrees/<id>/
```

Single npm workspace, three packages: `shared`, `server`, `web`. `npm run dev` starts both.

### 3.1 One turn (runner.ts)

1. User message is inserted into `messages`.
2. Runner builds SDK options for the agent:
   - `cwd`: agent working dir (or its worktree path)
   - `additionalDirectories: [data/agents/<id>]` so the agent can read/write `MEMORY.md`
   - `systemPrompt: { type: 'preset', preset: 'claude_code', append: personaBlock }` where
     personaBlock = agent persona + house rules (who you are, where MEMORY.md is, how to read
     `[Name]:` prefixed group messages, how to `@mention` other agents)
   - `resume: session.claude_session_id` when present; otherwise the prompt is prefixed with the
     current contents of `MEMORY.md` so a fresh session starts with the agent's notes
   - `permissionMode: 'default'`, `disallowedTools`, `canUseTool` (see §5), `maxBudgetUsd`
   - `includePartialMessages: true`, `abortController` (for Stop)
   - `settingSources` left at default (inherit everything)
3. Runner streams SDK messages to the event bus:
   - `stream_event` text deltas -> `turn.delta`
   - assistant `tool_use` blocks -> `turn.tool_use`; user `tool_result` blocks -> `turn.tool_result`
   - `result` -> `turn.done` with cost/usage; saves `claude_session_id`, cumulative cost
4. On completion the agent's message is written to `messages` with `text` (final visible text)
   and `blocks` (ordered JSON trace: text, tool_use, tool_result) for the collapsible tool UI.

Startup latency per turn (~1–2 s process spawn) is accepted. The runner is behind a small
`AgentRunner` interface so a long-lived-process variant can replace it later.

### 3.2 Group chat (orchestrator.ts)

> **Amended in stage 7:** a channel may name a member as its orchestrator (the always-present `pm` agent by default).
> Mention-less messages go to it; it replies in `@Name: task` lines that the server dispatches, then gets a follow-up turn.
> See `docs/superpowers/plans/2026-09-25-stage-7-orchestrator.md`.

- A group conversation has members (agents). The shared transcript is the `messages` table.
- On a user message: parse `@Name` mentions. Mentioned agents are queued **sequentially** in
  mention order (one agent runs at a time per conversation; parallel is a later option).
- Each agent's prompt is its **catch-up bundle**: messages since its `last_seen_message_id`,
  excluding its own, formatted `[Derek]: ...` / `[Reviewer]: ...`. Agents see other agents'
  final text only, never their tool calls. `last_seen_message_id` advances after each run.
- Agent-to-agent: if an agent's reply contains `@OtherAgent`, that agent is queued, subject to
  `max_agent_turns` per user message (default 4, per conversation). At the cap a system message
  is posted and the queue is cleared. The counter resets on every user message.
- Optional `max_cost_usd` per conversation: the orchestrator sums per-run cost and stops
  dispatching when exceeded.
- **Stop all**: aborts every in-flight runner (AbortController), clears queues, resolves any
  pending approval cards as denied.
- Turn-taking strategy is an interface (`pickResponders(message, members)`); v1 ships
  `MentionStrategy`. Auto turn-taking is a later strategy.
- Context growth: each agent only ever receives unseen messages, and Claude Code's own
  auto-compaction handles long private sessions. Later mitigation: a rolling summary injected
  when a catch-up bundle exceeds N messages.

## 4. Data model (SQLite)

> **Amended in stage 6:** the `agents` table below was replaced by one file per agent, `data/agents/<id>/AGENT.md`
> (YAML frontmatter = the columns, body = persona). Everything else in this section still lives in SQLite.
> See `docs/superpowers/plans/2026-09-25-stage-6-agent-files.md`.

```
agents            id, name, slug, avatar, persona, model, working_dir, isolation('dir'|'worktree'),
                  repo_path, branch, disallowed_tools(json), ask_patterns(json), always_allow(json),
                  max_budget_usd, created_at, updated_at
conversations     id, kind('direct'|'group'), title, max_agent_turns, max_cost_usd, created_at
conversation_members  conversation_id, agent_id
agent_sessions    conversation_id, agent_id, claude_session_id, last_seen_message_id, cost_usd, updated_at
messages          id, conversation_id, sender('user'|'agent'|'system'), agent_id, text, blocks(json),
                  cost_usd, created_at
messages_fts      FTS5 over messages.text (search)
approvals         id, conversation_id, agent_id, tool_name, input(json), status('pending'|'allowed'|
                  'denied'), created_at, resolved_at
```

Memory lives on disk, not in the DB: `data/agents/<id>/MEMORY.md` (UI shows a text editor).
"Clear chat" deletes the conversation's messages and nulls `claude_session_id` for its agents.

## 5. Permissions

Per agent:
- `disallowed_tools` — hard deny, passed straight to the SDK.
- `ask_patterns` — tool patterns (same syntax as Claude Code rules, e.g. `Bash(git push *)`,
  `Bash(rm *)`) that must be approved in the UI. Default: `Bash(rm *)`, `Bash(git push *)`.
- `always_allow` — patterns previously approved with "Always allow" (persisted from the SDK's
  `updatedPermissions` suggestions).
- Everything else auto-allows (hands-off default).

Implementation: `permissionMode: 'default'` so the SDK calls `canUseTool` for anything not
already allowed by settings. The callback: deny if disallowed; auto-allow unless an ask pattern
matches; otherwise insert an `approvals` row, emit `approval.requested`, and await the UI's
answer. Allow -> `{ behavior: 'allow' }` (plus `updatedPermissions` for "Always allow").
Deny -> `{ behavior: 'deny', message: 'Derek denied this action' }`. Stop-all aborts the wait.

## 6. Worktree isolation (worktrees.ts)

Agent with `isolation = 'worktree'`: on create, `git worktree add data/worktrees/<agent-id> -b
<branch>` (default branch `agent/<slug>`; reuse if it exists). `cwd` = that path. On delete,
`git worktree remove`. Merging back is the user's job (or a task given to an agent).

## 7. UI (web/)

- Sidebar: conversations (direct + groups) with avatar, last message, running indicator.
- Thread: bubbles; agent text rendered as Markdown with syntax-highlighted code; tool calls as
  collapsed rows ("Read src/app.ts", "Ran `npm test`") that expand to input/output; approval
  cards with Allow / Always allow / Deny; streaming text.
- Header: title, members, cost so far, **Stop all**.
- Composer: `@mention` autocomplete in groups.
- Agents screen: create/edit/delete (name, avatar, persona, model, working dir or repo +
  branch, ask patterns, disallowed tools, budget) and a MEMORY.md editor.
- Search: FTS box in the sidebar, results jump to the message.

## 8. Testing

- `vitest` in `server/`: mention parsing, catch-up bundle building, loop cap, cost cap,
  permission policy, DB queries, runner event mapping against a fake `query()`.
- One real smoke script (`npm run smoke`) that runs a single turn against the SDK.
- UI verified manually in the browser at each stage.

## 9. Build stages (each run and tested before the next)

1. One agent, one chat, streaming, persisted history, resume across restart.
2. Agent profiles: persona, working dir, MEMORY.md folder + editor.
3. Multiple agents, each with a separate chat; search.
4. Group chat: `@mention` routing, shared transcript, catch-up bundles.
5. Agent-to-agent replies with loop/cost limits, tool-call display, approval cards, Stop all,
   worktree isolation.

## 10. Risks and mitigations

- Per-turn startup latency: accepted; long-lived runner is a drop-in later.
- Cost from chatty groups: loop cap + optional cost cap + visible cost badge.
- Context growth in groups: unseen-only bundles now; rolling summary later.
- Two agents editing one repo: worktree isolation; merging is explicit.
- Approval cards left unanswered block that agent's turn: Stop all resolves them.
- Personas as system-prompt appends, not CLAUDE.md, to avoid colliding with real repos.
