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

- Direct chats with each agent, streaming replies, tool calls as collapsible rows, persisted history that resumes across restarts.
- Channels: `@mention` agents to have them reply in turn. Agents can `@mention` each other; the per-channel "max agent-to-agent turns" cap (default 4) and an optional per-conversation cost cap (both in Details → Limits) keep that bounded.
- Permissions per agent: *disallowed tools* are blocked, *ask patterns* (default `Bash(rm *)`, `Bash(git push *)`) pause the turn with an approval card (Allow / Always allow / Deny), everything else runs hands-off. "Always allow" saves a rule onto the agent. Rules use Claude Code's `Tool(pattern)` syntax with `*` wildcards.
- **Stop** in the header aborts the running turn, drops queued replies, and denies pending approvals for that conversation.
- Isolation: an agent runs in a plain directory, or in its own git worktree (`data/worktrees/<agent-id>` on branch `agent/<slug>`, created on the repo you point it at and removed when the agent is deleted). Merging the branch back is up to you.

## Layout

- `shared/` types shared by server and web
- `server/` Node + Hono + SQLite. `runner.ts` runs one SDK turn; `turns.ts` coordinates turns per conversation; `orchestrator.ts` routes group chats, chained replies, and caps; `permissions.ts` holds the tool policy and approval broker; `worktrees.ts` wraps git; `app.ts` is the REST API; `ws.ts` broadcasts events.
- `web/` React + Vite UI
- `data/` (gitignored) SQLite db, per-agent `MEMORY.md`, default workspace, worktrees

Design: `docs/superpowers/specs/2026-09-24-agent-chat-app-design.md`
