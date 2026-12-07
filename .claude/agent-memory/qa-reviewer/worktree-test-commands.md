---
name: worktree-test-commands
description: How to run vitest and tsc against a sibling worktree (agent-slack-develop-2nd etc.) when Bash cwd resets to the main repo
metadata:
  type: reference
---

Bash cwd resets to /Users/derekfung/Projects/agent-slack (main) between calls, so a plain `npx vitest run test/x.test.ts`
tests main, not the worktree. Orchestrators also forbid `cd && ...` chains.

**How to apply:** point the tools at the worktree folder instead:
- `npx vitest run --root /Users/derekfung/Projects/agent-slack-develop-2nd/server test/activity.test.ts`
- `npx tsc --noEmit -p /Users/derekfung/Projects/agent-slack-develop-2nd/web` (same for shared, server)

Both worked on 2026-12-06 and need no permission prompt.
