# Agent Chat

A local messaging-style app where each contact is a Claude Code agent (via the Claude Agent SDK, using your existing `claude` login).

## Run

    npm install
    npm run dev        # server on :3001, UI on http://localhost:5173

## Test

    npm test           # unit + API tests (no network)
    npm run smoke      # one real SDK turn + resume check (uses your claude login)
    npm run typecheck

## Layout

- `shared/` types shared by server and web
- `server/` Node + Hono + SQLite. `runner.ts` runs one SDK turn; `turns.ts` coordinates turns per conversation; `app.ts` is the REST API; `ws.ts` broadcasts events.
- `web/` React + Vite UI
- `data/` (gitignored) SQLite db, per-agent `MEMORY.md`, default workspace

Design: `docs/superpowers/specs/2026-09-24-agent-chat-app-design.md`
