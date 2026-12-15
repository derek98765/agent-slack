---
name: real-failure-states
description: Cheap ways to get real failed starts and failed runs on a scratch agent-slack server, and why Claude and Codex failures differ
metadata:
  type: reference
---

Learned on 2026-12-15 (stage 52, task cards):

- **Failed run, real:** `PUT /api/agents/:id {model:"no-such-model-qa"}`, start the work, then put the model back. No cost.
  Try it on Claude **and** Codex: Codex ends with `turn.error`, but Claude's API errors (bad model, probably usage limits too) come back
  as ordinary reply text with `apiError` on the runner result, and no `turn.error`. Code that waits for `turn.error` calls that run done.
- **Refused action, real:** `PUT /api/agents/:id {status:"vacation"}` makes card actions answer 409; `"working"` undoes it.
- **Model check in `~/.claude/projects/<cwd>/*.jsonl`:** one `"model":"claude-opus-5-5"` per session sits in an `api-request-shape`
  record. Judge the model from the other entries, not from a grep for opus.

See [[scratch-server-live-tricks]] and [[codex-and-real-lane-runs]].
