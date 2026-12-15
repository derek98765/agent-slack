---
name: codex-and-real-lane-runs
description: Live checks with real turns - which Manager model opens lanes, cost per turn, and free ways to probe Codex sandbox and context problems
metadata:
  type: reference
---

Learned on 2026-12-15 (real turns on a scratch server):

- A haiku Manager assigned a 4-item TODO in the channel itself (2 of 2 tries); the default-model Manager opened 3 lanes
  on the same text (1 of 1). Check both before calling it a prompt or a model issue.
- Cost: a default-model Manager's first turn is $0.20 to $0.56, a haiku turn about $0.01. Open the lanes on the default model,
  then `PUT /api/agents/pm {model:"haiku"}` for the loops. A full 3-lane run cost about $1.15.
- The Manager can recruit any agent into a work channel, so a Codex agent may land in a lane you staffed with Claude only.
- Probe Codex's sandbox without a model turn: from a throwaway worktree, `codex sandbox -c 'sandbox_mode="workspace-write"'
  -c 'sandbox_workspace_write.writable_roots=["<repo>/.git"]' -- git commit --allow-empty -m x`.
- Codex's true context size is `last_token_usage` in the `token_count` lines of `~/.codex/sessions/<date>/rollout-*.jsonl`;
  `total_token_usage` adds up the whole thread. Compare the two when a "context reached" note looks too high.
- Codex compresses logs to `.jsonl.zst` after about a week, so code that looks for `.jsonl` misses older threads.
- Test the summary path cheaply: an own server with a new `DATA_DIR`, `DATA_SYNC=off` and `SUMMARY_THRESHOLD_TOKENS=20000`.
  The second turn in a DM triggers it (a fresh session never does). A short Codex turn costs $0.01 to $0.07.

See [[lane-live-check]] for $0 lane runs.
