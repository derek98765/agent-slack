---
name: agent-reply-live-checks
description: How to check agent replies, Manager wrap-ups and agent settings with real haiku turns, and the traps that hide problems
metadata:
  type: reference
---

Learned on 2026-12-15 (stage 57, tone and wrap-ups):

- Agents @mention each other in their final replies. Those turns run **after** the Manager's follow-up turn, so check what is posted
  after a wrap-up, not only that one exists. A two-agent request ("do X, have someone check it") shows it.
- Did the app ask the Manager, or did it speak by itself? `grep` the prompt text in
  `~/.claude/projects/*<channel branch>*/*.jsonl`; a silent `DONE` is only visible there.
- Force a silent Manager: `PUT /api/agents/pm {persona:"...answer exactly DONE..."}`, then restore the persona.
- Test a language setting on the `post_update` first reply too, in a fresh channel. The final text can be right while the first reply isn't.
- Judge openers side by side over 5+ requests: one reply looks fine, the list shows the template.
- Don't message an agent while its "Summarized up to here" turn may be running: the message can go unanswered.
- Cost: haiku turn $0.005 to $0.05, Codex $0.08 to $0.19, default-model Manager $0.41 first turn, then $0.03 to $0.04.
- No-server prompt A/B: a `.mts` script (plain `.ts` in scratchpad fails with ERR_REQUIRE_ASYNC_MODULE) run with `npx tsx` from
  the worktree's `server/` imports `buildOrchestratorPrompt` and writes the prompt (relative paths land in `server/`, move them
  out). Pipe it 5x per version into `claude -p --model haiku --output-format json`: ~$0.005 to $0.01 each. Body only, no persona.
- A haiku wrap-up with branch + hash in the bundle named neither in 10/10 tries, old and new prompt alike: that setup doesn't
  reproduce "names a branch". A real channel run is needed to show it.

See [[codex-and-real-lane-runs]] and [[real-failure-states]].
