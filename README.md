# Agent Chat

A local messaging-style app where each contact is a Claude Code agent (via the Claude Agent SDK, using your existing `claude` login).

## Run

    npm install
    npm run dev        # server on :3001, UI on http://localhost:5173

## Test

    npm test           # unit + API tests (no network)
    npm run smoke      # one real SDK turn + resume check (uses your claude login)
    npm run typecheck

## Features

- Direct chats with each agent, tool calls as collapsible rows, persisted history that resumes across restarts.
- Agents feel like people typing: a **thinking…** bubble (with the tool name while a tool runs) and a **…** typing bubble sit under the last message, with the avatars of the agents in each state stacked. Replies appear one bubble per paragraph as each paragraph finishes; code blocks, lists and tables stay whole and a heading stays with what follows (`web/src/segments.ts`, same split for live and history).
- **Your profile** (avatar at the top right): display name (defaults to your Mac username; agents see it in group chats) and an avatar picked from templates or uploaded (cropped to 256px, stored in `data/profile/`).
- Channels: `@mention` agents to have them reply. Agents mentioned in one message (or assigned in one PM round) run **at the same time**; the mentions in their replies form the next round, which starts once they have all finished. Agents can `@mention` each other; the per-channel "max agent-to-agent turns" cap (default 4) and an optional per-conversation cost cap (both in Details → Limits) keep that bounded.
- Permissions per agent: *disallowed tools* are blocked, *ask patterns* (default `Bash(rm *)`, `Bash(git push *)`) pause the turn with an approval card (Allow / Always allow / Deny), everything else runs hands-off. "Always allow" saves a rule onto the agent. Rules use Claude Code's `Tool(pattern)` syntax with `*` wildcards.
- **Stop** in the header aborts the running turn, drops queued replies, and denies pending approvals for that conversation.
- Isolation: an agent runs in a plain directory, or in its own git worktree (`data/worktrees/<agent-id>` on branch `agent/<slug>`, created on the repo you point it at and removed when the agent is deleted). Merging the branch back is up to you.

## Orchestrator (PM)

A channel can name one member as its **orchestrator**. Messages with no `@mention` go to it; it reads the message and every member's one-line `description`, then assigns the work as `@Name: what to do` lines, which show as compact "→ Name: task" chips. Assignments in one block run at the same time; a `THEN` line between blocks makes the next block wait for the previous one, so the orchestrator decides what runs in parallel and what runs in order. Afterwards it gets one follow-up turn to wrap up (`SAY: …`), ask you something (`ASK: …`), route further, or stay quiet (`DONE`). `@mentions` bypass it; mention it directly ("@PM put Reviewer on this first") to steer it. A **PM** agent always exists for this (editable, not deletable) and is preselected when you create a channel. Each un-mentioned message costs the orchestrator a turn before and after the work.

## Agents are files

Each agent is `data/agents/<id>/AGENT.md`: YAML frontmatter for the settings, the persona as the body, next to the agent's `MEMORY.md`.

    ---
    name: Reviewer
    description: Reviews plans critically, finds problems   # used by the orchestrator
    avatar: 🔍
    model: null            # null = SDK default
    workingDir: /path/to/project
    isolation: dir         # or worktree (+ repoPath, branch)
    askPatterns: [Bash(rm *), Bash(git push *)]
    disallowedTools: []
    alwaysAllow: []
    maxBudgetUsd: null
    ---
    You review plans critically but briefly.

Edit the file with any editor; the next reply uses it. An agent can also edit its own file when you ask it to (an approval card appears first). **Import from ~/.claude** in the sidebar turns your Claude Code subagents (`~/.claude/agents/*.md`) into contacts: name, model, and the system prompt come across; tool allowlists and skills do not.

## Layout

- `shared/` types shared by server and web
- `server/` Node + Hono + SQLite. `agents.ts` reads and writes AGENT.md files; `runner.ts` runs one SDK turn; `turns.ts` coordinates turns per conversation; `orchestrator.ts` routes group chats, chained replies, PM rounds, and caps; `routing.ts` parses the PM's assignment lines; `permissions.ts` holds the tool policy and approval broker; `importer.ts` maps subagent files; `worktrees.ts` wraps git; `db.ts` is SQLite for conversations, messages, sessions and approvals; `app.ts` is the REST API; `ws.ts` broadcasts events.
- `web/` React + Vite UI
- `data/` (gitignored) `app.db`, `agents/<id>/AGENT.md` + `MEMORY.md`, default workspace, worktrees

Design: `docs/superpowers/specs/2026-09-24-agent-chat-app-design.md`
