# Stage 17: stay informed while agents work

## Context
Agents now run for minutes at a time (stage 16). While they work, you can't tell what is queued, what it has cost so far, or that the PM is waiting on your answer, unless you watch the channel. A second open tab also misses member, limit, agent and workspace changes until it reloads.

## Design

### Browser notifications (web only: `web/src/notify.ts`)
- A one-time banner asks to turn them on ("Turn on" / "Not now"). Either answer hides it for good. The switch is in the profile modal. It is stored per browser in `localStorage`, because the browser's permission is per browser too.
- Only these activity items notify: approval requests, PM questions (`ask`), @mentions, and "ready for review". A notification is shown only while the tab is hidden.
- Every open tab gets the event. The item id is the notification's `tag`, so the browser keeps one notification per item.
- Clicking a notification focuses the tab and opens the item. This uses `openActivityItem`, which the Activity page uses too.

### ASK card (`MessageRow.tsx`)
- A PM message of kind `ask` is shown as a card: "Question for you", "Waiting for you", the question, and a reply box.
- It is waiting until the user posts anything after it in the conversation (`waitingAskIds`). After that, it shows "Answered".
- The reply is an ordinary message, so it goes to the PM, or to whoever it @mentions.

### Queued work strip (`orchestrator.ts`, `QueueStrip.tsx`)
- The orchestrator records each wave's agent ids when the wave is queued, and drops the wave when it starts or when Stop is pressed.
- Each change sends `queue.changed { conversationId, waves }`. `GET /api/queues` returns every queue, so the page can load it on start and after a reconnect.
- The strip sits above the composer: "Running: Builder · Next: Reviewer & Tester, then PM". Running comes from the live turns. In a DM, the strip only shows when something is queued.
- Stop also shows while work is only queued.

### Running cost (`MessagePane.tsx`)
- A chip in the header shows the conversation's spend: the same sum of message costs that the cost cap uses.
- When a cap is set, the chip reads `$0.36 / $3.00`. It turns amber from 80% of the cap and red once the cap is reached. Clicking it opens Details.

### Channel members after creation (`app.ts`, `MembersEditor.tsx`)
- `POST /api/conversations/:id/members { agentId }` adds an agent.
- `DELETE /api/conversations/:id/members/:agentId` removes one. It refuses with 409 while that agent has a turn running in the channel, and it keeps at least one agent.
- Removing the orchestrator needs `{ orchestratorId }`: another Claude member takes over, or `null` turns orchestration off.
- Every member change posts a note in the channel and sends `conversation.changed`.
- In Details, the channel's members list has Remove buttons and an "Add an agent…" picker. Removing the orchestrator first asks who takes over.

### Multi-tab freshness
- New events:
  - `agents.changed`: sent when an agent is created, edited, given a new avatar, deleted or imported. Other tabs reload the conversation list, since members carry the agents, and the task board reloads its agent list.
  - `workspaces.changed`: sent when a workspace is added, edited, gets a new logo, is deleted, or another one is selected. Other tabs reload the list and follow the new selection.
  - `conversation.deleted`: other tabs drop the conversation, and move off it if it was open.
  - `conversation.changed`: now also sent when a conversation is edited (limits, orchestrator, branch).
- Details' limits form is keyed by the values it edits, so a change made in another tab shows up instead of stale values.
- After a WebSocket reconnect, the page reloads conversations, workspaces and queues.

## Tests
- Server (`server/test/stage17.test.ts`):
  - queued waves in order, and cleared by Stop
  - adding and removing members, including the busy, last-member and orchestrator rules
  - the new events
- Web (`web/test/stage17.test.ts`):
  - the waiting-ask rule
  - the queue text
  - the cost levels
  - which items notify
  - the store's handling of `queue.changed` and `conversation.deleted`
