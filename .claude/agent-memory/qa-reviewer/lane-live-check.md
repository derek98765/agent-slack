---
name: lane-live-check
description: Cheap live check of stage 49 lane runs (loop, merge, report, lane tags) on a scratch server, staging lanes over REST
metadata:
  type: reference
---

Worked on 2026-12-07 (scratch server set up as in design-engineer's live-check-scratch-server note):

- Create the original with `POST /api/conversations {title, memberIds, workspaceId}`, then open lanes straight through
  `POST /api/conversations/:id/lanes {items, lanes:[{items}], alone?, brief}` (the open_lanes tool's route): no Manager turn.
- **$0 runs:** first `PUT /api/conversations/:id {maxCostUsd:0}` (PUT, not PATCH) on the original. Lanes inherit the cap,
  so every lane start only posts "Cost cap of $0.00 reached" and no turn runs. Merge and the report still work.
- Stage a lane's report with `POST /api/conversations/:id/lane-finish {items:[{n, done, issues}]}` (finish_lane's route);
  lane 1 (the original) never starts by itself, so finish it this way. An open item makes the lane "skipped" at merge.
- Two runs show every lane-tag state at once: run A (lane 3 alone, finish lane 2 only) = running, finished, waits;
  run B (commit in lane 3's worktree, finish all, lane 2 not done) = finished, skipped, merged.
- For a conflict, commit to the original's worktree (`<data>/worktrees/<wsId>/<branch>`) after opening the lanes.
  A Makefile `build:` target exercises the build step.
- REST replies hold raw control chars: parse with `json.loads(..., strict=False)`.
- Logic edge cases (turn caps, nudges) are cheaper in a copied test harness with fake turns; see [[worktree-test-commands]].
