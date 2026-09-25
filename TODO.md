# TODO

Build progress for Agent Chat. Stages 1–14 are done (see `docs/superpowers/plans/` for each stage's plan and `docs/superpowers/specs/` for the design).

## Phase 2 (decided 2026-09-25, spec: `docs/superpowers/specs/2026-09-25-phase-2-workspaces-chat-ux-tasks-activity.md`)

- [x] Stage 9: left rail (Chat / Task / Activity), workspaces = local folders, one worktree per branch shared by agents, agents never on main, folder browser, DM folder follows the selected workspace with an override.
- [x] Stage 10: thinking / typing bubbles under the last message with stacked avatars, replies revealed live one paragraph per bubble (markdown-aware, one stored message).
- [x] Stage 11: agent settings (language, reply length, tone), image avatars with colored placeholders, agent form redesign.
- [x] Stage 12: task board per workspace (Backlog / In progress / Review / Done; kanban + list toggle; title, description, assignee, priority, optional branch).
- [x] Stage 13: activity feed (mentions, PM ASK, approvals, task changes), unread + red badges, agents told to address the user as `@Name`.
- [x] Stage 14: Codex agents (engine = OpenAI Codex CLI via @openai/codex-sdk; per-agent model, sandbox and network; persistent threads; orchestrators stay on Claude).

## Later / ideas

Planned next (from the orchestrator design):
- [ ] Agent-to-agent messaging tools (an agent asking another a question mid-turn instead of via the transcript).
- [ ] The PM running a discussion when agents disagree (today it can only report a disagreement with SAY:).


- [ ] Electron or Tauri wrapper.
- [ ] Per-agent "light setup" option (`settingSources: []`) that skips inheriting the user's skills/MCP servers/permission rules to cut the ~$0.15–0.30 new-session cost.
- [ ] Rolling summary when a channel catch-up bundle grows past N messages.
- [ ] Multi-tab freshness: `agents.changed` / `conversations.changed` / `workspaces.changed` WebSocket events (the selected workspace is server-side, so two tabs share it).
- [ ] Channel membership editing (add/remove agents after creation).
- [ ] Global "stop everything" (the current Stop is per conversation; `TurnCoordinator.stopAll` only runs on shutdown).
- [ ] Watch `data/agents/` and push `agents.changed` so a hand edit to AGENT.md shows in the sidebar without a reload.
- [ ] Import from a project's `.claude/agents/` too, and carry `tools` allowlists over as disallow rules for everything else.

Codex follow-ups (from stage 14):
- [ ] Per-agent reasoning effort for Codex agents.
- [ ] Keep a warm `codex app-server` to skip the ~1s process start per turn.
- [ ] Route Codex's own approval requests into the app (today the sandbox is the only guardrail).
- [ ] Live-verify the PM routing a channel task to a Codex agent, and `git push` failing cleanly with network off.

## Deferred minors from reviews

Stage 1
- [ ] `turns.ts`: `running.set` before setup could leave a conversation busy forever if the memory dir can't be created.
- [ ] `fail()` throwing inside `.catch` would be an unhandled rejection.
- [x] Composer clears the textbox before the send is confirmed (it puts the text back if the send fails).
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
- [ ] Fixed 260/340px columns squeeze the pane under ~900px. (The task board now goes 2×2 under 900px and one column under 480px.)
- [ ] Clear history row enabled while a turn is running (gets a clean 409).

Stage 4
- [ ] `boldMentions` rewrites inside code spans/URLs, is case-sensitive, ignores slugs, uses string replacement.
- [ ] Composer `selected` index not clamped when candidates shrink.
- [ ] Popover and server disagree on mentions after punctuation.
- [ ] Session-reset fallback in a channel loses the bundle header/context.
- [ ] Details panel blank when switching to a channel while on the Memory tab.

Stage 5
- [ ] Stop discards streamed text that was never finalized into a block (only completed blocks are persisted).
- [ ] The policy hook is built from the agent as of turn start; a rule saved by "Always allow" mid-turn still routes through the callback (which re-reads the agent and allows) instead of skipping the hook.
- [ ] "Always allow" without SDK suggestions remembers the exact command (`Bash(rm /x)`), not a prefix; the user can widen it in the agent form.
- [ ] Approval card shows only the primary input up front (path for Write/Edit); the full input is behind "Full input".
- [ ] Cost cap counts only persisted message costs; a turn stopped before its result message is free in the total.
- [ ] Limits form has no indication when another tab changed the limits (no `conversations.changed` event).
- [ ] The Stop button appears only while a turn is live or an approval is pending; work waiting in the queue between turns has no indicator.

Stage 6
- [x] Bash can rewrite an AGENT.md without the approval card (any Bash command naming an AGENT.md now asks, except a plain read like `cat`).
- [ ] The UI shows stale name/avatar after a hand edit until something calls refresh (no file watcher).
- [ ] `listAgents()` reads every file on every call; fine for tens of agents, wasteful for hundreds.
- [ ] Two agents can share a name (slug collision) whether created by hand or imported twice under different files.
- [ ] A restart in the middle of a code change can seed a second "Assistant" if the agents folder looks empty; orphaned direct chats are now deletable from Details.

Stage 7
- [ ] The PM's routing prompt is re-sent every orchestrating turn (members + format); fine for small teams, wasteful with many members.
- [ ] A dispatched agent that @mentions the orchestrator in its reply triggers an extra PM turn before the scheduled follow-up (two PM turns in a row; the second sees nothing new and is skipped, but the first counts against the cap).
- [ ] An `ASK:` from the PM is a plain message; there is no card or "waiting for you" state.
- [ ] Routing chips render from the raw text; a task containing markdown shows it unrendered.
- [ ] `description` is empty for agents created before stage 7 and for imports from before stage 6; the PM falls back to the persona's first line.

Stage 8
- [ ] Agents in the same wave don't see each other's replies until their next turn; only a THEN step (or a later mention) gives an agent another agent's result.
- [ ] Two agents writing to the same working directory at once can clash on files; worktree isolation avoids it but is not enforced.
- [ ] Message order in the transcript is completion order, so the reply of the agent listed second can land first.
- [ ] `whenIdle` polls the queue head; fine for tests, not a real event.

Stage 9
- [ ] A DM's first turn in a new workspace re-sends the whole DM transcript as one catch-up bundle (no rolling summary).
- [ ] A branch already checked out in the user's own checkout (or another worktree) only fails at turn start with git's message; the branch field doesn't warn ahead.
- [ ] Changing a channel's branch leaves the old branch's worktree registered (removable from Workspace settings, not automatic).
- [ ] Old per-agent worktrees (`data/worktrees/<agent-id>`) are listed in Workspace settings but not removable from the UI.
- [ ] Folder browser hides dotfolders and `node_modules` with no way to show them; no native dialog until Electron.
- [ ] `GET /api/workspaces` shells out to git per workspace on every call; fine for a handful.
- [ ] Deleting a workspace deletes its channels and history after one confirm; no undo.

Stage 10
- [ ] After an agent's last text block and before `turn.done` the indicator briefly says "thinking…" under a reply that is already fully shown.
- [ ] A reply's last paragraph appears only when the turn's text block is finalized (no newline after it), so it lands a moment after the rest.
- [ ] Profile: an uploaded GIF is flattened to a still PNG (the client crops to 256px on a canvas).

Stage 11
- [ ] The new-agent form previews the placeholder in a color picked from a temporary id; the saved agent gets its own color.
- [ ] Agent images are flattened to PNG like the profile image (no animated GIFs).
- [ ] No `agents.changed` event: another open tab shows a new avatar or style only after it refreshes.
- [ ] Custom tone text has its whitespace collapsed to one line.
- [ ] A hand-edited `language` / `tone` isn't length-checked (only the API limits them).

Stage 12
- [ ] Drag and drop is mouse only (HTML5 drag events); keyboard users move a card with the Status field in the detail panel, which puts it at the bottom of the column.
- [ ] Card positions are fractions halved on each insert between two neighbours; thousands of reorders in one spot would eventually need a renumber.
- [ ] Task edits from two tabs at once: the last save wins, field by field (no conflict warning).
- [ ] The branch field only checks the name; it does not create the branch or warn if it is checked out elsewhere (work starting from a task is out of scope).

Stage 13
- [ ] A mention needs the agent to write `@Name` exactly; a reply that says "Hi Derek" without the @ makes no item (the prompt asks for the exact form, but a model may still shorten it).
- [ ] Reading a conversation marks every item in it read, including an approval not answered yet (the card stays until it is).
- [ ] The feed shows the latest 200 items; nothing pages further back.
- [ ] Task items are also made for changes the user makes themselves (agents don't pick tasks up yet), and carry no actor.
- [ ] The rail's Chat count includes channels of every workspace while the sidebar lists only the selected one, so a count can show with no bold row in sight.
- [ ] An item's snippet is captured when it is made; a later edit to the message or task title is not reflected.
- [ ] In dev, saving a file under `server/src` restarts `tsx watch` and kills any running turn (a "server restarted" note is posted).
