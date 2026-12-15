---
name: deletion-and-sync-checks
description: How to check a feature that deletes data - dump and compare the database, SIGKILL at set moments, and two real laptops through a local bare repo
metadata:
  type: reference
---

Learned on 2026-12-15 (stage 56, deleting channels after a backup):

- **Prove a backup is complete:** with the server stopped, dump every table (`openPglite` from `server/src/pg.ts`) before and after, then
  compare rows: each deleted row is in the backup, and no other row changed. A copied data folder keeps absolute upload paths in messages.
- **Restart mid-way:** spawn `node --import <repo>/node_modules/tsx/dist/loader.mjs server/src/index.ts`, send the request, `SIGKILL` after
  N ms, restart and list. Steps of 3 to 10 ms found both sides of the commit. (`npx tsx` starts a child, so a kill may miss it.)
- **Blocked paths to try:** parent folder `chmod 500`, the folder's path as a *file* (a cleanup call outside the `try` answered a bare 500), an
  unreadable attachment, and the small state file written *after* the delete.
- **Two laptops:** `server/scripts/sync.ts init|join <bare repo>` with `DATA_DIR` and `PORT` (make the `DATA_DIR` folder first). Rename the bare
  repo to make both laptops offline. After one laptop resolves a conflict with "this", the other gets a conflict too: resolve both sides.
- Set `maxCostUsd: 0` on every conversation before sending messages in sync tests. `PUT /api/settings/project-location` works before first run.

See [[scratch-server-live-tricks]] and [[real-failure-states]].
