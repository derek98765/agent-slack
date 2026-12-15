---
name: live-check-scratch-server
description: How to run a throw-away agent-slack server for live agent checks without touching the owner's data or dev servers
metadata:
  type: reference
---

For a live check of server changes built in a worktree (stage 49, 2026-12-07):

- Run the worktree's server on its own port with scratch data: from `<worktree>/server`,
  `env -u DATABASE_URL PORT=3049 DATA_DIR=<scratchpad>/live/data DATA_SYNC=off npx tsx src/index.ts` (background).
- Fresh data is a "first run": no Manager. Create one agent (`POST /api/agents {name, model:"haiku"}`), stop the server
  with `kill -INT` on its port, start it again: boot then makes the Manager (`pm`). Set `pm` to haiku too
  (`PUT /api/agents/pm {model:"haiku"}`) before anything starts a Manager turn.
- Don't override HOME to fake a laptop without ~/.claude (stage 51, 2026-12-14): Claude then reads as signed out and
  the web app stops on "Choose a provider". Check HOME-dependent things over the API instead (`/api/skills/inspect`).
- With `npm run dev:server` (tsx watch), stopping means `kill -INT` the port's listener AND its watcher
  (`pgrep -f "<worktree>/node_modules/.bin/tsx watch"`); the owner's 3001 watcher shows in the same pgrep, so match
  the worktree path. A preview card needs no Manager turn: `@Dana` edits a page and the app adds the card (2026-12-15).
- Project = a throw-away git repo in the scratchpad (`POST /api/workspaces {path}`). `@Name` messages skip the Manager.
- A merge into the main folder's branch restarts the owner's 3001 server (tsx watch) and runs new migrations on real
  data, so leave that to the caller. Delete the scratch folder after. See [[dev-server-ports]].
