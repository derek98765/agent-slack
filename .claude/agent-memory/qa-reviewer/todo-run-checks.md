---
name: todo-run-checks
description: Checking TODO runs (stage 54) cheaply - free probes with fake agents outside the worktree, and what real haiku runs cost
metadata:
  type: reference
---

Worked on 2026-12-15:

- **Free probes:** a scratch folder with `package.json` (`"type":"module"`), a `node_modules` symlink to the worktree's, and
  `test/x.test.ts` importing the worktree's `server/src/*.ts` by absolute path; run `npx vitest run --root <scratch>`. The
  `setup()` in `server/test/stage54.test.ts` (fake Manager that only ASKs, agents that do what the test says) is the base.
  Set each lane's `nudges: -20` so the app doesn't give up on it while the test speaks for the Manager.
- **Probes that found something:** archive lane 1 while lane 2 works; report an item nobody built; a review that says
  "Verdict: FAIL"; Stop with uncommitted work in lane 1 in a project whose build fails; Manager replies that are only DONE.
- **Real runs:** 2 lanes on haiku cost about $0.05 to $0.07 for 2 or 3 one-line items, so a limit of $0.06 trips mid-run.
- SIGKILL of your own server mid-run is a fair restart test. See [[lane-live-check]] and [[scratch-server-live-tricks]].

Worked on 2026-12-15 (open task panel vs TODO.md on disk):

- A scratch project's TODO.md can be edited with `perl -pi` while the panel is open; the server's folder watcher picks it up in
  about 1s. Check `GET /api/tasks/:id/todo` to see what the server holds next to what the panel shows.
- The server sends `todo.changed` only when a card field (title, details, status) or the order changes. An edit to the Solution
  cell alone sends nothing, so test a Solution-only edit on its own, not together with a title change.
- With no `<!-- id -->` stamps (project-folder files), changing title and status in one save can match the row as a new card.
- Reload-loop check: wrap `window.fetch` in the page to push `[performance.now(), url]` into `window.__log`, reset it before
  each save, read it 8s later. One reload is `/tasks /agents /todos /todo-run` and then the panel's `/tasks/:id/todo`; an idle
  15s should log nothing. Card moves by synthetic drag don't register (native DnD): use the card's ⋯ > Move to, or PUT /api/tasks/:id.


Worked on 2026-12-15 (stage 54 fixes, real runs on a scratch server, about $0.80 in all):

- **All-Codex team** (Manager, builder, read-only reviewer on gpt-5.6-luna low, the Claude agent on vacation): a 3-lane run
  costs about $0.05 to $0.07 in Codex estimates only, so a $0.07 limit proves estimates count toward the limit.
- **Stop with uncommitted work:** a watcher script that appends to a tracked file in lane 1's worktree once another lane is
  `finished`, then press Stop at once. If you wait, the app's done-check makes the Manager tell the builder to remove it.
- Archiving or deleting a running run's channel (sidebar, task card, lane) is refused with 409 "Stop the TODO run first".
- Previews of the scratch site start on their own (ports 528x) inside your API process: stopping it ends them.
