---
name: parallel-chrome-and-codex-checks
description: Standalone navigate can hijack another reviewer's Chrome tab; how to prove which model/effort a Codex turn really used
metadata:
  type: reference
---

Learned on 2026-12-15 (Codex reasoning effort review, several reviewers running at once):

- A standalone `navigate` without `tabId` loads the **first tab of the shared group**, which can be another reviewer's.
  **How to apply:** when other reviewers may be running, call `tabs_context_mcp {createIfEmpty:true}` first and navigate only
  a blank tab or one you made. If you hit someone's tab, send it `back` and say so in the report.
- Another reviewer closing its last tab can delete the shared group, and your tab with it (2026-12-15, twice). Re-run
  `tabs_context_mcp {createIfEmpty:true}` and re-label; say in the report if an old tab could not be closed.
- What Codex really got is in `~/.codex/sessions/<y>/<m>/<d>/rollout-*.jsonl` of that turn (`find -mmin -3`, then
  `grep -oE '"(effort|model|cwd)":"[^"]*"'`). The `cwd` proves it is the scratch server's turn. Compare with
  `~/.codex/config.toml`, and test a level that differs from it. See [[scratch-server-live-tricks]].
