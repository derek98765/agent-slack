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
