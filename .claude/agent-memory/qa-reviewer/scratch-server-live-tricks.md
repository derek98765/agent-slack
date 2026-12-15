---
name: scratch-server-live-tricks
description: Cheap live checks of DM turns on a scratch agent-slack server; folder pickers are native macOS dialogs QA can't drive
metadata:
  type: reference
---

Worked on 2026-12-11 (scratch server on 3049 + `PORT=5049 API_PORT=3049 npx vite` from web/):

- `PUT /api/conversations/:id {maxCostUsd:0}` on a DM: a turn that starts posts "Cost cap of $0.00 reached", so you can
  see whether and when a message was handed to the agent at no cost. One real haiku turn ("run pwd and git branch")
  proves which folder/branch a turn ran in.
- "Choose new location…" (resolveMissingFolder) runs a native `osascript choose folder` on the user's screen: you can't
  drive it. Kill that osascript pid (your own server spawned it), then set the folder with
  `PUT /api/workspaces/:id/path {path}`, which is what the picker would do.
- Make a project's folder "missing" by renaming it; the web store only learns that on reload. See [[lane-live-check]].

Worked on 2026-12-14 (stage 51):

- No cd needed: `env -u DATABASE_URL PORT=3049 DATA_DIR=<scratch> DATA_SYNC=off npx tsx <repo>/server/src/index.ts` and
  `env PORT=5049 API_PORT=3049 npx vite <repo>/web`, both run_in_background.
- Fresh data goes through the real onboarding in a few clicks (Get started, Connect your AI, pick **Claude Haiku** in
  the model list, Create now, a nickname, Add agents): every starter then runs on haiku, so a test turn costs ~$0.02.
- A state that needs another laptop (e.g. a `bundled` skill pill when your ~/.claude has every skill): stage it in a
  same-origin iframe by wrapping `iframe.contentWindow.fetch` to edit that one API reply, and label the capture STAGED.

Worked on 2026-12-15 (push with no network):

- Open PR only needs `github.com/` somewhere in the origin URL, so `git remote add origin https://127.0.0.1:9/github.com/x.git`
  on the scratch repo reaches the real `git push` and fails at once. POST `/api/conversations/:id/pr` needs a JSON content-type
  header, or it answers 415 before pushing. Remove the remote after.
