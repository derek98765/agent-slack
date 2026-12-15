---
name: preview-live-checks
description: Cheap live checks of stage 58 previews and the preview-safety Allow card on a scratch server, and the bypasses worth probing
metadata:
  type: reference
---

Worked on 2026-12-15 (preview safety, lane 2 QA):

- A card needs a real Manager message: on haiku, "@Oscar Nothing to build. Just show me the project home page (/) as a
  preview card now, with your show_preview tool" costs ~$0.02. After that, drive everything over REST:
  `POST /api/messages/<cardMsgId>/preview/{start,stop,allow,decline}`; state is in `<data>/previews/previews.json`.
- Prove what ran with a dev script `node server.mjs` that appends `npm_lifecycle_script` to a marks file.
- Edit the channel's worktree (`<data>/worktrees/<wsId>/<branch>`), not the project folder.
- Bypasses that worked in round 1: change a script the dev script calls (`dev: npm run serve`), change `dev` during a
  slow allowed install (`preinstall: sleep 12` + `npm install --package-lock-only --offline`), and blank lines in a
  script that push the rest out of the 180px command box. Also look at the agents' `mcp__browser__dev_server` tool.
- Round 2 (7faa5b0) closed all three. To test the install fallback, use `preinstall: sleep 8; exit 1`: `npm ci` fails,
  then the fallback would run. Change a script during the sleep and watch `pgrep -f "npm install --no-package-lock"`.
- `/c/<id>` URLs open the Manager DM on load: in an iframe click Work, then the channel.
- `DELETE /api/workspaces/:id` needs a JSON content-type header.

Learned on 2026-12-15 (stage 52/58 never-tried checks):

- Previews need a work channel: `POST /api/conversations {title, workspaceId, memberIds:[<non-pm agent>]}`; #general has no show_preview.
  A "planning channel" is the project's #general (or a discuss channel), not a Plan-mode channel.
- A failing dev script beside a root index.html silently falls back to serving the folder (Running). For a real
  "Didn't open", remove the HTML from the worktree, Stop, Start again.
- `pnpm` on this Mac is a broken corepack shim (missing pnpm.cjs); yarn 4 (PnP) and bun installs work.
- In a 1440 iframe, sidebar rows need pointerdown/mousedown before click, and wait ~1.5s after load; or set
  `iframe.contentWindow.location.hash = '#/c/<id>'` after load. Agent rows read "DDana" (avatar letter).
- A haiku Design Engineer turn reached 128k context and cost ~$0.25; a plain agent (POST /api/agents {name, model:"haiku"}) is cheaper.

See [[scratch-server-live-tricks]] and [[real-failure-states]].
