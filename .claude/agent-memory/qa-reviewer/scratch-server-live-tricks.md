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
