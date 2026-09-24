# Stage 13: Activity, Unread and Display Name Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An Activity page under the rail's third item listing what needs the user's attention: an agent mentioning them by name in a channel, a PM `ASK:` question, a tool approval request, a task assigned to them or moved to Review. Unread items are highlighted and the rail shows a red count. Conversations with unread messages are bold in the sidebar with a red badge (mentions and approvals in channels; every unread reply in a DM). Agents are told the user's name and to address them as `@Name`.

**Architecture:** A new `ActivityStore` (`server/src/activity.ts`) owns two tables in the app database: `conversation_reads` (the user's read position per conversation, as a message `seq`) and `activity` (one row per item, with the ids it points at and a text snippet captured at creation). Producers: `turn.done` and the approval events are read off the `EventBus` by `ActivityStore.attach(bus)`, so the turn code stays unchanged; task items come from the task routes, which are the only place that knows the previous state of a task. A PM reply that asks the user something is stored with the new message kind `ask`, so the producer (and later the UI) can tell it apart without re-parsing. The web keeps unread counts per conversation in the main store and the feed in its own store (`web/src/activity.ts`); the sidebar badge for a channel is the number of its unread activity items, for a DM its unread replies plus unread items.

**Tech Stack:** unchanged.

## Global Constraints

- Unread = messages with `seq` above the conversation's `last_read_seq` that were not sent by the user. On the first boot with the new table every conversation is marked read up to its last message, so old history does not light up.
- Opening a conversation (and every message that arrives while it is open and the tab is visible) marks it read, which also marks read the activity items pointing at it. Items are otherwise marked read from the Activity page (click, or Mark all as read). A resolved approval's item is read.
- A `mention` item is only produced in channels (a DM is all for the user anyway); it needs `@Name` for the current display name, matched like agent mentions (case-insensitive, whole word, multi-word names allowed). A message that is an `ask` produces one `ask` item, never a mention as well.
- Task items: assignee changes to `user` (create or edit) → `task_assigned`; status changes to `review` → `task_review`. One item per change, no actor.
- Deleting a conversation, agent, task or workspace removes the items that pointed at what was deleted (`activity.deleted` event); clearing a conversation's history removes items pointing at its messages.
- `GET /api/activity` returns the latest 200 items, newest first.
- The persona append gains a `# The user` section with the display name and the `@Name` rule; group bundles already use the name.

## Review Focus

1. **Store**: first-boot read markers; unread counts per conversation; markRead clears counts and the conversation's items; prune after deletes (Task 1 tests).
2. **Producers**: mention in a channel → item, same text in a DM → none; PM ask → `ask` kind + item; approval requested → item, resolved → read; task assigned to user / moved to review → items, other edits → none (Task 1 + 2 tests).
3. **REST + events**: `/api/unread`, `/api/activity`, mark-read routes; `activity.created`, `activity.read`, `activity.deleted`, `conversation.read` broadcast (Task 2 tests).
4. **Prompt**: `# The user` section names the user (Task 1 test).
5. **UI**: rail badges, sidebar bold + badge, Activity page (unread styling, click opens the message / approval / task, mark all), `@Name` bold in transcripts, ask label (Task 3, manual in the browser).

---

### Task 1: Data model, producers, prompt

**Files:** `shared/src/index.ts`, `server/src/activity.ts` (new), `server/src/routing.ts`, `server/src/prompt.ts`, `server/src/runner.ts`, `server/src/turns.ts`, tests.

- [ ] `ActivityKind`, `ActivityItem`, `UnreadCounts`; `MessageKind` gains `'ask'`; new `ServerEvent`s.
- [ ] `ActivityStore`: schema + first-boot markers, `unreadCounts()`, `markConversationRead()`, `list()`, `markRead(ids | all)`, `prune()`, `mentionsUser()`, `attach(bus)`, `taskChanged(prev, next)`.
- [ ] `shapeReply`: an ASK without assignments is kind `ask`.
- [ ] `TurnCoordinatorDeps.userName`, `RunTurnInput.userName`, `buildPersonaAppend(agent, memoryPath, userName)`.
- [ ] Commit `feat(server): activity items, read positions, user name in prompts`.

### Task 2: REST

**Files:** `server/src/app.ts`, `server/src/index.ts`, tests.

- [ ] `GET /api/unread`, `POST /api/conversations/:id/read`, `GET /api/activity`, `POST /api/activity/read { ids? }`.
- [ ] Task routes call `taskChanged`; delete routes call `prune`; clear history prunes.
- [ ] Commit `feat(server): activity and unread routes`.

### Task 3: Web

**Files:** `web/src/activity.ts` (new), `web/src/components/ActivityPage.tsx` (new), `Rail.tsx`, `Sidebar.tsx`, `MessageRow.tsx`, `App.tsx`, `store.ts`, `api.ts`, `theme.css`, tests.

- [ ] Main store: `unread` counts, mark read on select / incoming message / tab visible; `badgeFor(conv)`.
- [ ] Activity store: list, unread count, open item (chat + highlight, or task view + detail), mark read.
- [ ] Rail badges (Chat = sum of sidebar badges, Activity = unread items); sidebar bold + badge; Activity page; `@Name` bold; ask label.
- [ ] Commit `feat(web): activity page, unread badges`.

### Task 4: Docs and verification

- [ ] README (Activity + unread paragraph, `ask` kind), TODO (stage 13 done, deferred minors), browser check, merge into main.
