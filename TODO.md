# TODO

Build progress for Agent Chat. Stages 1–4 are done (see `docs/superpowers/plans/` for each stage's plan and `docs/superpowers/specs/` for the design).

## Stage 5: Agent-to-agent replies and safety (next)

- [ ] Agent-to-agent mentions: when an agent's reply `@mentions` another member, queue that agent (orchestrator already has the queue; add the trigger).
- [ ] Loop cap: `max_agent_turns` per user message (default 4, per conversation, editable in channel Details). Post a system note when the cap is hit and drain the queue.
- [ ] Cost cap: optional `max_cost_usd` per conversation; stop dispatching when the running total exceeds it.
- [ ] **Stop all** button in the header: abort in-flight turns (`TurnCoordinator.stopAll`), clear queues, resolve pending approvals as denied.
- [ ] Permission policy: replace the stage-1 allow-all `canUseTool` with the real policy — `disallowed_tools` deny, `ask_patterns` → approval card in the thread (Allow / Always allow / Deny), everything else auto-allow. Persist "Always allow" into `always_allow`.
- [ ] Approval cards in the UI (pending state per agent, WebSocket events `approval.requested` / `approval.resolved`).
- [ ] Worktree isolation: agents with `isolation = 'worktree'` get `git worktree add data/worktrees/<agent-id> -b agent/<slug>` on create and `git worktree remove` on delete; expose repo path + branch in the agent form.
- [ ] Optional: auto turn-taking strategy (`pickResponders`) beyond explicit mentions.

## Later / ideas

- [ ] Electron or Tauri wrapper.
- [ ] User display name setting (currently "You" in the UI and the OS username / `USER_NAME` env in group bundles).
- [ ] Per-agent "light setup" option that skips inheriting skills/MCP servers to cut the ~$0.15–0.30 new-session cost.
- [ ] Rolling summary when a channel catch-up bundle grows past N messages.
- [ ] Multi-tab freshness: `agents.changed` / `conversations.changed` WebSocket events.
- [ ] Channel membership editing (add/remove agents after creation).

## Deferred minors from reviews

Stage 1
- [ ] `turns.ts`: `running.set` before setup could leave a conversation busy forever if the memory dir can't be created.
- [ ] `fail()` throwing inside `.catch` would be an unhandled rejection.
- [ ] Composer clears the textbox before the send is confirmed.
- [ ] `messages.seq` lacks its own index; FTS join and `MAX(seq)` scan.
- [ ] Multi-word search matches as an exact phrase, not AND of words.

Stage 2
- [ ] Saving memory can overwrite notes the agent wrote during a turn (no mtime check).
- [ ] Failed memory load shows "Loading memory…" forever.
- [ ] Create success followed by refresh failure invites a duplicate create.
- [ ] `maxBudgetUsd: 0` accepted; avatar `String()` of objects.

Stage 3
- [ ] aria-labels on remaining icon buttons; `aria-expanded` on sidebar sections; arrow-key navigation in search hits.
- [ ] Search hits label agent messages "agent" instead of the agent's name.
- [ ] Search `catch` clears hits without the staleness guard.
- [ ] `formatTime` on invalid dates; live item joins a trailing group without the 5-minute check.
- [ ] Fixed 260/340px columns squeeze the pane under ~900px.
- [ ] Clear history row enabled while a turn is running (gets a clean 409).

Stage 4
- [ ] Queue job errors are swallowed silently (log or system note).
- [ ] `boldMentions` rewrites inside code spans/URLs, is case-sensitive, ignores slugs, uses string replacement.
- [ ] Composer `selected` index not clamped when candidates shrink.
- [ ] Popover and server disagree on mentions after punctuation.
- [ ] Session-reset fallback in a channel loses the bundle header/context.
- [ ] Details panel blank when switching to a channel while on the Memory tab.
