# TODO

Build progress for Agent Chat. Stages 1–20 and 22 are done; stage 21 collects the deferred fixes (first pass done) (see `docs/superpowers/plans/` for each stage's plan and `docs/superpowers/specs/` for the design).

## Phase 2 (decided 2026-09-25, spec: `docs/superpowers/specs/2026-09-25-phase-2-workspaces-chat-ux-tasks-activity.md`)

- [x] Stage 9: left rail (Chat / Task / Activity), workspaces = local folders, one worktree per branch shared by agents, agents never on main, folder browser, DM folder follows the selected workspace with an override.
- [x] Stage 10: thinking / typing bubbles under the last message with stacked avatars, replies revealed live one paragraph per bubble (markdown-aware, one stored message).
- [x] Stage 11: agent settings (language, reply length, tone), image avatars with colored placeholders, agent form redesign.
- [x] Stage 12: task board per workspace (Backlog / In progress / Review / Done; kanban + list toggle; title, description, assignee, priority, optional branch).
- [x] Stage 13: activity feed (mentions, PM ASK, approvals, task changes), unread + red badges, agents told to address the user as `@Name`.
- [x] Stage 14: Codex agents (engine = OpenAI Codex CLI via @openai/codex-sdk; per-agent model, sandbox and network; persistent threads; orchestrators stay on Claude).

## Phase 3 (decided 2026-09-25)

Goal: close the loop "task → agents build → you review → merge", keep you informed while agents work, add Slack-style right-click menus, then make agents cheaper to run.

### Stage 15: channel members list (done)

- [x] The members button at the top right of a conversation (the person icon with a count) opens a **Members** modal: every agent in the conversation with their avatar, name and role. The role is the agent's description (the persona's first line when it's empty), with an "Orchestrator" tag on the channel's orchestrator. The modal has a close button and Esc closes it; clicking outside does not. Nothing else: no add/remove (that's stage 17).

### Stage 16: the PM runs the task board, review and merge in the app (done)

Moving a card is how you hand work over. The PM picks the agents, they work in a channel made for the task, and you review and merge the branch without leaving the app.

- Plan: `docs/superpowers/plans/2026-09-25-stage-16-task-board-pm.md`
- [x] **One channel per task.** The first time a card moves Backlog → In progress, the app creates `#task-<slug>` in the task's workspace, on the task's branch (its Branch field, or `task/<slug>` when blank), with the PM as orchestrator. The task stores the channel id; the card and the task detail link to it, and the channel header links back to the task.
- [x] **Backlog → In progress: the PM staffs the task.** The PM gets the task's title, description and priority, picks agents from **all** agents by their descriptions, adds them to the channel, and assigns the work with the usual `@Name: task` / `THEN` lines.
- [x] **In progress → Review: the PM starts a review.** The PM gives a reviewer-type agent (picked by description, added to the channel if needed) the branch's diff against the base branch. The reviewer's findings are posted in the task channel.
- [x] **Card shows who is working.** Stacked avatars of the agents with a running or queued turn in the task channel, a "working…" state while they run, and the channel's cost so far. The Assignee field stays as the person who owns the task.
- [x] **The channel reports back.** The PM's wrap-up (`SAY:`) and questions (`ASK:`) land in the task channel as today. The task detail shows the latest wrap-up line, and an activity item "<task> is ready for review" appears when the In progress round finishes.
- [x] **Other moves only post a note.** Review → Done, moving backwards, or any other move posts a system note in the task channel ("Derek moved this to Done") and does not start agents. The PM never moves cards itself; you do.
- [x] **Changes view.** A "Changes" tab in channel Details (any channel with a branch) and a "View changes" button on the task: commits on the branch, a list of changed files, and a unified diff against the merge base with the base branch.
- [x] **Merge into base (local).** Button in the Changes view: merges the branch into the base branch in your own checkout after a confirm. Refuses with a clear message if your checkout has uncommitted changes or is not on the base branch; on a conflict it aborts the merge and says so. Afterwards it offers to remove the branch's worktree. Only you can merge, from the UI; agents never merge or push to the base branch.
- [x] **Open PR (optional).** Shown when the repo has a GitHub remote and `gh` is signed in: pushes the branch and runs `gh pr create` after a confirm, then links the PR on the task.

Assumptions (say if any is wrong):
- If a task's branch is already checked out somewhere else, moving the card to In progress shows git's error on the card and posts nothing.
- Moving a card back to Backlog while agents are running does not stop them; use Stop in the task channel.
- Tasks already on the board get a channel only when they next move to In progress.

### Stage 17: stay informed while agents work (done)

- Plan: `docs/superpowers/plans/2026-09-25-stage-17-stay-informed.md`
- [x] **Browser notifications** (asked once; on/off in your profile) for approval requests, PM questions, @mentions and "ready for review". Sent only when the tab is hidden; clicking one opens the item.
- [x] **ASK card.** A PM `ASK:` shows as a card with a reply box and a "waiting for you" state until you answer.
- [x] **Queued work strip** above the composer: "Running: Builder · Next: Reviewer, then Tester". Stop also shows while work is only queued.
- [x] **Running cost** in the channel/DM header (total so far, next to the cost cap when one is set).
- [x] **Channel members after creation.** Add or remove agents in Details. An agent with a running turn can't be removed until it finishes; removing the orchestrator asks for a new one or turns orchestration off.
- [x] **Multi-tab freshness.** `agents.changed` / `workspaces.changed` WebSocket events, plus `conversation.created` / `conversation.changed` / `conversation.deleted` for single conversations (instead of one `conversations.changed`), so member changes, limits, avatars and the selected workspace show in every open tab.

### Stage 18: right-click menus (done)

- Plan: `docs/superpowers/plans/2026-09-25-stage-18-right-click-menus.md`

Right-click (or a `⋯` button that shows on hover) opens a small menu next to the pointer, like Slack. Menus offer what the app can already do plus a few small new actions (copy, save, mark unread, reply with quote). Mute, pin and star are not part of this stage.

- [x] **One shared menu component.** Opens at the pointer (or under the `⋯` button), stays on screen near the edges, supports submenus ("Move to →"), separators, and red destructive items. Esc, a click outside, or scrolling closes it. Arrow keys and Enter work once it's open. Destructive items still ask to confirm.
- [x] **`⋯` on hover** for messages, sidebar rows, task cards and activity items, opening the same menu.
- [x] **Agents and DMs** (sidebar DM rows; an agent's avatar or name on a message; an `@Name` mention): Open DM · View profile · Edit settings · Mention in this channel (in channels) · Mark as read / unread · Copy name · Delete agent (not the PM).
- [x] **Channels** (sidebar rows): Open · Mark as read / unread · Details · Copy name · Copy link · Clear history · Delete channel. A task channel adds Open task.
- [x] **Messages:** Copy text · Copy link · Reply with quote (puts `> text` in the composer) · Mention the sender (channels) · Mark unread from here. With text selected, Copy selection comes first.
- [x] **Images** (in messages and in the composer's attachments): Open full size · Copy image · Save image · Remove (composer only).
- [x] **Code blocks and tool calls:** Copy code; for a tool call, Copy command / input and Copy output.
- [x] **Links in messages:** Open link · Copy link.
- [x] **Task cards:** Open · Move to → (status) · Assign to → (you or an agent) · Set priority → · Open task channel (once it has one) · View changes · Delete.
- [x] **Workspaces** (the workspace bar icons): Workspace settings · Open in Finder · Copy path · Remove workspace.
- [x] **Activity items:** Open · Mark as read / unread.
- [x] **Links to conversations and messages.** URLs like `#/c/<conversation>/m/<message>` open the conversation with the message highlighted (as the activity feed already does). Copy link uses them, and back/forward keep working.
- [x] **Mark unread** for conversations and "from this message": moves the read position back, so the bold row and badge come back.

Assumptions (say if any is wrong):
- The browser's own menu stays in text boxes (the composer, forms), so spell-check and paste keep working.
- Save image downloads the file through the browser. Open in Finder asks the server to run `open <path>`.

### Stage 19: context and cost (done)

- Plan and measurements: `docs/superpowers/plans/2026-09-25-stage-19-context-and-cost.md`

Focus: long conversations and growing memory. Lean agents (skipping your global skills, MCP servers and CLAUDE.md to cut the ~$0.15–0.30 new-session cost) is **on hold**. Cheaper models for chores were not chosen: every agent keeps its own model.

- [x] **Measure first.** Store input, cache-read, cache-write and output tokens per turn (not just cost), and show per-agent and per-conversation totals. Take a baseline on a few real conversations before changing anything, and compare after each step.
- [x] **Memory as an index plus topic files.** `MEMORY.md` becomes a short index (one line per topic, with a size cap) that points to files in the agent's `memory/` folder. Only the index goes into the first turn; the agent reads a topic file when it needs it. Existing `MEMORY.md` files are split once on upgrade (the original is kept as a backup).
- [x] **Tidy memory.** A warning when an agent's memory passes the cap, and a "Tidy memory" button that has the agent merge duplicates, drop stale notes and shorten the index. The Memory tab shows the index and the topic files.
- [x] **Shared team memory per workspace.** A `TEAM.md` index plus topic files for each workspace, for project facts and decisions every agent should know. Every agent in that workspace gets the index. Agents are told: project facts go to team memory, personal lessons and preferences go to their own memory. You can edit it in Workspace settings; an agent's edit to team memory posts a short note in the conversation.
- [x] **Rolling summary for long conversations.** When a session's context passes a threshold (from the token counts above), the app writes a summary of the older turns (decisions, open questions, file and branch names), starts a fresh session with the summary plus the last few messages, and shows a "summarized up to here" divider. The summary is viewable and editable in Details.
- [x] **Use the summary for catch-ups too.** Channel catch-up bundles and a DM's first turn in a new workspace send the summary plus recent messages instead of the whole transcript.
- [x] **Keep the prompt cache warm.** Order the system prompt so the parts that change (memory index, summary) come after the stable ones, and check the cache-read share from the measurements.

Assumptions (say if any is wrong):
- A MEMORY.md that already fits the index cap (60 lines, 4000 characters) is not split; only bigger ones are.
- The summary starts at 100k tokens of context (`SUMMARY_THRESHOLD_TOKENS` to change it) and is written by the agent whose session got long, with its own model.
- Deleting a workspace leaves its team notes in `data/team/<workspace-id>/`.

## Phase 4 (decided 2026-09-25)

Goal: agents show their work, not just describe it; then clear the small fixes the reviews left behind.

### Stage 20: agents see and show their work (done)

- Plan: `docs/superpowers/plans/2026-09-25-stage-20-agents-show-their-work.md`

Like Claude Code Desktop: after changing a UI, the agent opens it, takes a screenshot to check its work, and the screenshot shows inline in the chat. Files the agent produces (a markdown report, an HTML page) show as cards you can click to open. Claude agents first.

- [x] **Browser tool for agents.** An in-process tool (Agent SDK `createSdkMcpServer` + `tool`) backed by headless Playwright: open a URL, take a screenshot (full page or a viewport size), click, type. The screenshot comes back to the agent as an image so it can check its own work.
- [x] **Keep images from tool results.** Today `flattenContent` in `server/src/runner.ts` keeps only the text of a tool result and drops images. Save each image to disk and store it on the message as an image block.
- [x] **Show them in the chat.** Inline under the agent's message, like attached images: click for full size, arrows between several.
- [x] **Tell agents to do it.** Instructions in the stable part of the agent prompt: after changing UI, open it in the browser tool, check it, and include a screenshot in the reply.
- [x] **File cards.** Files an agent produced show as cards under its message (icon, name, size, Open, Download). They come from its Write/Edit tool calls, plus file paths it mentions in the reply. Today only image paths are recognized; any other path is plain text.
- [x] **File viewer.** Open shows the file in a panel, by type: markdown rendered (with a toggle to see the source), HTML rendered in a sandboxed frame (its scripts can't reach the app) with Open in new tab, code / JSON syntax-highlighted, CSV as a table, PDF in the browser's viewer, anything else download only.
- [x] **Serve any file the agent made.** A route like `/api/local-image` (which only serves images today) for any file type, limited to the conversation's folder and the app's data folder, with a size cap.
- [x] **The app runs the dev server** (last step): starts the workspace's dev server (from `.claude/launch.json` or `package.json`) in the agent's worktree on a free port, so the browser tool knows the URL and agents don't have to start servers with Bash.
- [ ] **Codex agents** (later): the same tools through a small MCP server.

Assumptions (say if any is wrong):
- Playwright's browser engine is a one-time download of about 150 MB.
- Each screenshot the agent looks at costs roughly 1–1.5k input tokens; screenshots are saved under `data/`.
- A file card shows the file as it is now, not as it was when the message was sent (no copies are kept). If the file was moved or deleted, the card says so.

From stage 20
- [ ] Codex agents don't have the browser or dev server tools yet (the "later" item above).
- [ ] Dev servers the app starts keep running until the app stops; there is no list or Stop button in the UI, and a worktree without `node_modules` fails with the server's own error (the agent sees it and can install).
- [ ] The server started for a launch.json configuration gets `PORT`; a server that ignores it and prints no URL is only found if it happens to listen on that port.
- [ ] File cards come from Write/Edit calls and paths in the reply text; a file made by a Bash command shows only if the reply names it.
- [ ] The in-app browser pane's screenshots leave out the sandboxed HTML frame (it renders in Chrome); checked with Playwright instead.
- [ ] Screenshots under `data/screenshots/` are never cleaned up (about 50–300 KB each).
- [ ] Whether an agent screenshots is its own judgment from its role (the prompt says: only to review or verify UI); there is no per-agent switch.

### Stage 21: deferred fixes from reviews (first pass done)

The small issues each stage's review left open, grouped by the stage they came from. Ticked items were fixed later.

First pass (2026-09-25): the real bugs and cheap wins are fixed, with tests in `server/test/stage21.test.ts` and next to the code they touch. What is still open is mostly a known limit or a product choice (for example whether Always allow should widen to a prefix, whether the PM may pull in agents after the brief, or auth on the API), or a bigger piece of work (feed paging, a dev server list with Stop, screenshot cleanup, Codex tools).

From stage 1
- [x] `turns.ts`: `running.set` before setup could leave a conversation busy forever if the memory dir can't be created. (stage 21: all setup runs before the turn is marked running)
- [x] `fail()` throwing inside `.catch` would be an unhandled rejection. (stage 21: logged instead)
- [x] Composer clears the textbox before the send is confirmed (it puts the text back if the send fails).
- [x] `messages.seq` lacks its own index; FTS join and `MAX(seq)` scan. (stage 21: unique index)
- [x] Multi-word search matches as an exact phrase, not AND of words. (stage 21: every word, any order)

From stage 2
- [x] Saving memory can overwrite notes the agent wrote during a turn (no mtime check). (stage 21: the save sends the text it loaded; if the file changed meanwhile it asks before overwriting)
- [x] Failed memory load shows "Loading memory…" forever. (stage 21: shows the error with Retry)
- [x] Create success followed by refresh failure invites a duplicate create. (stage 21: the form closes once the agent exists)
- [x] `maxBudgetUsd: 0` accepted; avatar `String()` of objects. (stage 21: budget must be above 0; a list or map in AGENT.md reads as blank; the API takes strings only)

From stage 3
- [x] aria-labels on remaining icon buttons; `aria-expanded` on sidebar sections; arrow-key navigation in search hits. (stage 21)
- [x] Search hits label agent messages "agent" instead of the agent's name. (stage 21)
- [x] Search `catch` clears hits without the staleness guard. (stage 21)
- [x] `formatTime` on invalid dates; live item joins a trailing group without the 5-minute check. (stage 21)
- [ ] Fixed 260/340px columns squeeze the pane under ~900px. (The task board now goes 2×2 under 900px and one column under 480px.)
- [x] Clear history row enabled while a turn is running (gets a clean 409). (stage 21: disabled in Details and the channel menu while agents run or wait)

From stage 4
- [x] `boldMentions` rewrites inside code spans/URLs, is case-sensitive, ignores slugs, uses string replacement. (stage 21: matched like the server, not in code, links or emails)
- [x] Composer `selected` index not clamped when candidates shrink. (stage 21)
- [x] Popover and server disagree on mentions after punctuation. (stage 21: both allow `(@Name`, neither after a dot)
- [x] Session-reset fallback in a channel loses the bundle header/context. (stage 21: the fresh session gets the header and the whole history, or the summary)
- [x] Details panel blank when switching to a channel while on the Memory tab. (already fixed: it falls back to About)

From stage 5
- [x] Stop discards streamed text that was never finalized into a block (only completed blocks are persisted). (stage 21: kept as a text block)
- [ ] The policy hook is built from the agent as of turn start; a rule saved by "Always allow" mid-turn still routes through the callback (which re-reads the agent and allows) instead of skipping the hook.
- [ ] "Always allow" without SDK suggestions remembers the exact command (`Bash(rm /x)`), not a prefix; the user can widen it in the agent form.
- [ ] Approval card shows only the primary input up front (path for Write/Edit); the full input is behind "Full input".
- [ ] Cost cap counts only persisted message costs; a turn stopped before its result message is free in the total.
- [x] Limits form has no indication when another tab changed the limits (stage 17: it reloads when they change).
- [x] The Stop button appears only while a turn is live or an approval is pending; work waiting in the queue between turns has no indicator (stage 17: queue strip, Stop while queued).

From stage 6
- [x] Bash can rewrite an AGENT.md without the approval card (any Bash command naming an AGENT.md now asks, except a plain read like `cat`).
- [x] The UI shows stale name/avatar after a hand edit until something calls refresh (no file watcher). (stage 21: the server watches `data/agents/` and sends `agents.changed`)
- [x] `listAgents()` reads every file on every call; fine for tens of agents, wasteful for hundreds. (stage 21: parsed files are reused until their mtime or size changes)
- [x] Two agents can share a name (slug collision) whether created by hand or imported twice under different files. (stage 21: create, rename and import refuse a name or slug in use; files made by hand are not checked)
- [x] A restart in the middle of a code change can seed a second "Assistant" if the agents folder looks empty; orphaned direct chats are now deletable from Details. (stage 21: the Assistant is seeded once, ever)

From stage 7
- [ ] The PM's routing prompt is re-sent every orchestrating turn (members + format); fine for small teams, wasteful with many members.
- [x] A dispatched agent that @mentions the orchestrator in its reply triggers an extra PM turn before the scheduled follow-up (two PM turns in a row; the second sees nothing new and is skipped, but the first counts against the cap). (stage 21: skipped while the follow-up is queued)
- [x] An `ASK:` from the PM is a plain message; there is no card or "waiting for you" state (stage 17: ASK card).
- [x] Routing chips render from the raw text; a task containing markdown shows it unrendered. (stage 21)
- [ ] `description` is empty for agents created before stage 7 and for imports from before stage 6; the PM falls back to the persona's first line.

From stage 8
- [ ] Agents in the same wave don't see each other's replies until their next turn; only a THEN step (or a later mention) gives an agent another agent's result. (Discuss mode, stage 23, runs speakers one at a time.)
- [ ] Two agents writing to the same working directory at once can clash on files; worktree isolation avoids it but is not enforced.
- [ ] Message order in the transcript is completion order, so the reply of the agent listed second can land first.
- [ ] `whenIdle` polls the queue head; fine for tests, not a real event.

From stage 9
- [x] A DM's first turn in a new workspace re-sends the whole DM transcript as one catch-up bundle (stage 19: summary plus recent messages once there is a summary).
- [x] A branch already checked out in the user's own checkout (or another worktree) only fails at turn start with git's message; the branch field doesn't warn ahead. (stage 21: channel and task branch fields refuse it with where it is checked out)
- [ ] Changing a channel's branch leaves the old branch's worktree registered (removable from Workspace settings, not automatic).
- [x] Old per-agent worktrees (`data/worktrees/<agent-id>`) are listed in Workspace settings but not removable from the UI. (stage 21: Remove button)
- [x] Folder browser hides dotfolders and `node_modules` with no way to show them; no native dialog until Electron. (already fixed: Add workspace uses the native macOS folder picker)
- [ ] `GET /api/workspaces` shells out to git per workspace on every call; fine for a handful.
- [ ] Deleting a workspace deletes its channels and history after one confirm; no undo.

From stage 10
- [x] After an agent's last text block and before `turn.done` the indicator briefly says "thinking…" under a reply that is already fully shown. (stage 21: no row until something new starts; the queue strip still shows the agent running)
- [ ] A reply's last paragraph appears only when the turn's text block is finalized (no newline after it), so it lands a moment after the rest.
- [x] Profile: an uploaded GIF is flattened to a still PNG (the client crops to 256px on a canvas). (stage 21: a GIF up to 1.5 MB is kept as is)

From stage 11
- [ ] The new-agent form previews the placeholder in a color picked from a temporary id; the saved agent gets its own color.
- [x] Agent images are flattened to PNG like the profile image (no animated GIFs). (stage 21: same)
- [x] No `agents.changed` event: another open tab shows a new avatar or style only after it refreshes (stage 17).
- [x] Custom tone text has its whitespace collapsed to one line. (stage 21: line breaks kept)
- [x] A hand-edited `language` / `tone` isn't length-checked (only the API limits them). (stage 21: cut to the API's limits when read)

From stage 12
- [ ] Drag and drop is mouse only (HTML5 drag events); keyboard users move a card with the Status field in the detail panel, which puts it at the bottom of the column.
- [x] Card positions are fractions halved on each insert between two neighbours; thousands of reorders in one spot would eventually need a renumber. (stage 21: a column renumbers itself when a gap gets too small)
- [ ] Task edits from two tabs at once: the last save wins, field by field (no conflict warning).
- [x] The branch field only checks the name; it does not create the branch or warn if it is checked out elsewhere (work starting from a task is out of scope). (stage 21: warns now)

From stage 13
- [ ] A mention needs the agent to write `@Name` exactly; a reply that says "Hi Derek" without the @ makes no item (the prompt asks for the exact form, but a model may still shorten it).
- [ ] Reading a conversation marks every item in it read, including an approval not answered yet (the card stays until it is).
- [ ] The feed shows the latest 200 items; nothing pages further back.
- [ ] Task items are also made for changes the user makes themselves (agents don't pick tasks up yet), and carry no actor.
- [ ] The rail's Chat count includes channels of every workspace while the sidebar lists only the selected one, so a count can show with no bold row in sight.
- [ ] An item's snippet is captured when it is made; a later edit to the message or task title is not reflected.
- [ ] In dev, saving a file under `server/src` restarts `tsx watch` and kills any running turn (a "server restarted" note is posted).

From stage 16
- [ ] In a task channel the PM may assign any agent on every turn (not only for the brief), so a plain message there can also pull new agents in.
- [x] Changing a task's Branch after its channel exists doesn't move the channel to the new branch. (stage 21: it moves the channel, refused while agents work there)
- [ ] The app's API has no auth, so an agent with Bash could call the merge or PR route; the same is true of every route today.
- [x] The Branch field on a task stays blank when the channel made `task/<slug>`; the branch shows in the channel header and the Changes tab. (stage 21: filled in)
- [ ] "Ready for review" only fires when an agent other than the PM replied without an error in the In progress round; a round stopped halfway makes none.
- [ ] Open PR was only tested up to "is it offered" (no GitHub remote in the live check); the push and `gh pr create` path is untested.

From stage 17
- [ ] Notifications need an open tab of the app (no service worker or push). The in-app browser pane denies them, so the live check covered the settings UI and the rules are unit-tested; a real notification in Chrome was not seen.
- [ ] An ASK counts as answered after any message from you in that conversation, even one about something else.
- [ ] The queue strip lists every queued agent, including one that turns out to have nothing new to read and skips its turn.
- [ ] Removing an agent keeps its Claude session; if it is added back, it resumes and catches up on what it missed.
- [x] A change from another tab reloads the limits form, dropping edits you hadn't saved there. (stage 21: untouched fields update, edits stay)
- [x] A hand edit to AGENT.md still sends no `agents.changed` (no file watcher). (stage 21)

From stage 18
- [x] Submenus switch as soon as the pointer crosses another row (no hover delay or "safe triangle"), so a diagonal move toward a submenu can close it. (stage 21: 300 ms delay, cancelled on reaching the submenu)
- [ ] The ⋯ on activity rows and list rows is hidden until hover; keyboard users reach it by Tab (it shows while focused).
- [ ] Copy image needs the async clipboard with `ClipboardItem` (fine in Chrome and Safari); elsewhere it shows an error.
- [ ] "Mark unread from here" on your own last message does nothing when no reply follows it (only replies count as unread).
- [ ] Links (`#/c/<conversation>/m/<message>`) only work in this app on this machine; a link to a deleted conversation shows a toast.
- [ ] Tool calls offer Copy command / output only on their expanded rows, not on the collapsed "Ran 3 commands" line.

From stage 19
- [ ] Each agent in a channel gets summarized on its own when its own context passes the threshold; the stored summary is the latest one, so an agent summarized earlier starts its next fresh session from a newer summary written by someone else.
- [ ] Codex reports tokens per turn, not per model call, so its "context" is an upper bound and may start a summary early.
- [ ] A summary's cost sits on the divider (a system message): it counts toward the cost cap and the header, but not toward the agent page's "Total cost" (the token tiles include it).
- [ ] The team-memory note needs the turn's own tool calls to name the team folder; an edit made another way (a script, a `cd` then a relative path) changes the notes silently.
- [ ] Tidy memory is for agents only; team memory has the cap warning but no tidy button.
- [ ] The measure script is a fixed synthetic scenario on Haiku; real conversations were not re-measured (usage is recorded from now on, so the Usage section will show it).
- [ ] Details' Memory tab refreshes when shown again, not while it is open.

### Stage 22: stop one agent (done)

Today Stop in the header stops everything in the conversation: it aborts every running turn, denies every pending approval, drops the queued waves, and stops replies from chaining (the PM's wrap-up included). This stage adds stopping just the agents you pick, while the others keep working. The header's Stop stays as "stop everything".

- [x] **Where you click.** A small × next to each name in the queue strip above the composer ("Running: Builder ×, Designer × · Next: Reviewer ×"), and "Stop" in the agent's right-click menu (on its avatar or name in the conversation, and on its sidebar DM row).
- [x] **Stop a running agent.** Only its turn is aborted and only its pending approvals are denied (the approval broker denies per agent, not only per conversation). Its "Builder was stopped." note and partial text work as today.
- [x] **Stop a queued agent.** It is taken out of the waiting waves. A wave left empty is dropped, so the next step moves up.
- [x] **After a stop.** The stopped agent's partial reply is kept but does not chain: its @mentions start no one. Everyone else carries on as planned, including the PM's follow-up, which sees that the agent was stopped and is told not to assign it again.
- [x] **Later steps still run.** When the stopped agent was in a step that a later step waits on ("Builder THEN Tester"), the later step still runs; the PM sorts it out in its wrap-up.
- [x] **Stopping the PM stops the round.** Stopping the orchestrator acts like the header's Stop: the work it assigned is cancelled too, since nobody would wrap up the round.
- [x] **Server.** A per-agent stop route (e.g. `POST /api/conversations/:id/stop` with `{ agentId }`), `queue.changed` after removing a queued agent, and tests for: running agent stopped while another continues, queued agent removed, empty wave dropped, no chaining from a stopped reply, PM stop = stop all.

Assumptions (say if any is wrong):
- In a DM there is only one agent, so its Stop stays as it is.
- One Stop covers the agent's running turn and all its queued steps (there is no "just this step").
- A stopped agent stays stopped for the rest of the round: another agent's @mention or a PM assignment doesn't start it (found live: the builder copied the PM's `@Reviewer:` line into its reply). Your next message, with an @mention or through the PM, can ask it again.
- Taking a queued agent out also posts "Name was stopped.", and the PM sees these notes (other system notes stay out of catch-ups).
- The header button reads **Stop all** in channels.

From stage 22
- [ ] The × buttons are only in the strip and the agent menu; the thinking/typing rows under the last message have none.
- [ ] A PM that assigns a stopped agent anyway gets no feedback: the assignment is silently skipped for the round.

### Stage 23: Work and Discuss modes for channels (done)

Today a channel only hands out work. Agents answer at the same time, none sees the others' replies first, and nothing tells them to respond to each other. So an open question gets a panel of separate answers, not a discussion. This stage gives each channel one of two modes that the user can switch between.

- [x] **Two named modes.** **Work** is how channels behave today and stays the default: the PM assigns tasks, agents run together or in THEN steps, and @mentions in replies chain. **Discuss** is new: agents take turns talking about the topic.
- [x] **Switching.** A Work / Discuss toggle in the channel header, the same setting in Details, and a choice in the new-channel form. The switch applies from the next message; anything already running finishes in the old mode. A system note says "Switched to Discuss mode."
- [x] **Who speaks in Discuss.** A message with @mentions: only those agents take part, in the order they were mentioned. A message without: every member except the PM, in member order. No PM and no mentions: all members still take part, since the user clearly wants a discussion.
- [x] **One at a time.** Speakers go strictly one after another, so each one reads everything said before its turn, including the replies just before it. The queue strip shows the order ("Speaking: Designer · Next: Builder, Reviewer").
- [x] **Rounds.** Everyone speaks once per round. The default is 2 rounds, set per channel in Details (1–5). This replaces the agent-to-agent turn cap in Discuss mode. The cost cap still applies.
- [x] **How agents talk.** In Discuss mode each turn's prompt says: this is a discussion; respond to what the others said, agree or push back with reasons, add something new, don't repeat points already made, keep it short. An agent with nothing to add replies `PASS`, which is not shown in the chat. If a whole round passes, the discussion ends early.
- [x] **@mentions don't reorder.** In Discuss mode a reply that @mentions another agent addresses it but starts no extra turn; the speaking order stays as planned.
- [x] **PM wrap-up.** If the channel has a PM, it gets one turn after the last round to sum up: where the agents agree, where they differ, and a recommendation or a question for the user (`SAY:` / `ASK:`). The PM doesn't speak during the rounds.
- [x] **You can join in.** A message from you mid-discussion doesn't stop it: agents who haven't spoken yet read it on their turn. Stop and per-agent stop work as today; a stopped speaker is skipped for the rest of the discussion.
- [x] **Server.** A `mode` column on conversations (`work` | `discuss`, default `work`) and a `discuss_rounds` column; the route to change them; the orchestrator plans one wave per speaker for a Discuss message; `PASS` dropped like a quiet `DONE`. Tests for: speaker order, each speaker sees the previous reply, mentions pick the speakers, a round of all PASS ends early, no chaining from mentions, PM wrap-up runs once, the mode switch applies to the next message only.

Assumptions (say if any is wrong):
- Task channels have both modes too, Work by default. The task brief is always handled in Work mode (it is the work itself); Discuss applies to your messages. If only the PM is in the task channel so far, the PM first picks who joins, then they discuss. A Discuss round doesn't move the task to Ready for review.
- DMs have no mode.
- Speaking order is fixed (members, or mentions), not picked by the PM each turn. Letting the PM pick the next speaker would cost a PM turn between every reply.
- The mode belongs to the channel, not to a single message. There is no one-off "discuss this" command.
- In Work mode nothing changes, including the default turn cap of 4.

From stage 23
- [ ] A message sent mid-discussion that @mentions an agent not taking part doesn't add it; it is only read by the speakers still to come.
- [ ] A speaker with nothing new to read since its last turn (everyone after it passed) gets no turn; it counts as a pass.
- [ ] The queue strip shows one round at a time ("Next:" lists the rest of this round, not later rounds).
- [ ] The strip says "Speaking" for anyone running while the channel is in Discuss mode, including a Work round still finishing after a switch.
- [ ] In a task channel the PM's wrap-up SAY: also becomes the task card's latest report, like a Work round's.
- [ ] Checked live with Haiku agents on a copy of the data (two rounds, real push-back, PM summary, about $0.13); not yet with the default models.

### Stage 24: agent templates and team packs (done)

Today "New agent" opens an empty form, so every agent is written from scratch. This stage adds ready-made templates for common web/app roles, plus team packs that set up a whole channel in one click.

- [x] **Picker first.** "New agent" opens a grid of template cards (avatar, name, one-line description) with a **Blank** card first. Picking one opens today's form filled in; everything stays editable before Create.
- [x] **Starter templates (15).** Each sets name, avatar, description, persona, reply length, tone, permissions and model:
  - Builders: 🎨 Frontend Engineer, ⚙️ Backend Engineer, 🛠️ Full-stack Builder, 📱 Mobile Engineer, ✏️ UI/UX Designer (mockups, not production code).
  - Quality: 🦉 Code Reviewer (never edits), 🐞 QA Tester, 🔒 Security Reviewer (read-only).
  - Ship & ops: 🚀 DevOps / Release (asks before push and deploy), 📚 Docs Writer.
  - Content & research: ✍️ UX Writer, 🔎 Researcher (web search, no edits), 📈 SEO / Growth, 📊 Data / Analytics.
  - Media: 🖼️ Image artist (on Codex).
- [x] **Model per role.** Opus for Code Reviewer and Security Reviewer, Sonnet for builders, Haiku for UX Writer and Docs Writer (final picks when writing the personas).
- [x] **Engine.** All on Claude except Image artist on Codex. When Codex isn't available, its card says so and picking it opens the form on Claude.
- [x] **Your own templates.** Besides the built-in ones, `data/templates/<name>/AGENT.md` files show up in the grid under "Yours" (same format as an agent's AGENT.md). "Save as template" in an agent's menu/Details writes one from that agent (without its id, dates and working dir).
- [x] **Name clash.** If an agent with the template's name exists, the form pre-fills "Frontend Engineer 2"; you can rename it.
- [x] **Team packs.** A "Teams" row above the templates. Picking one shows its members and a channel name, then Create makes the missing agents and a new channel with the PM:
  - **Web app team:** Designer, Frontend, Backend, Code Reviewer, QA.
  - **Solo builder:** Full-stack Builder, Code Reviewer.
  - **Landing page team:** Designer, Frontend, UX Writer, Image artist.
  - **Launch / ship team:** QA, Security Reviewer, DevOps, Docs Writer.
- [x] **Reuse in packs.** A pack member whose name matches an existing agent reuses that agent instead of making a copy; the pack screen marks it "already have".
- [x] **Server.** `GET /api/templates` (built-in + files), `POST /api/templates` (save from an agent), and a pack create route that makes agents + channel in one go. Tests for: templates list merges both sources, name auto-numbering, pack reuses existing agents by name, a Codex template falls back to Claude when Codex is missing.

Assumptions (say if any is wrong):
- Built-in templates live in `shared/src/templates.ts` and can't be deleted or edited in the app. To change one: create an agent from it, edit it, then "Save as template".
- A template has no working dir or repo; where it works is decided per conversation as today.
- Name matching for pack reuse ignores case.
- Packs are fixed in the code for now; no user-made packs.

From stage 24
- [ ] "Yours" templates can't be deleted or renamed in the app; remove or edit the folder in `data/templates/`.
- [ ] "Save as template" is in the agent's right-click menu only, not in Details. An uploaded image avatar isn't copied (the template uses the initial).
- [ ] The pack screen has no branch field: the channel gets the default branch named after it (change it later in Details).
- [ ] The plan said 16 templates; the list has 15 (Image artist was counted twice).
- [ ] Checked live on a copy of the data: picker, a filled-in form, "Code Reviewer 2" numbering, a pack reusing an agent, Save as template. No agent turns were run with the new personas.

### Stage 25: Minds agents (done)

Agents run on Claude or Codex today. This stage adds a third engine, **Minds**: an agent that is one of your existing HelloMinds Minds, reached through the installed `minds` CLI. A Mind runs on HelloMinds' servers, not on this Mac, so it can't read the repo, run commands or edit files here. It can still use its own skills and apps on HelloMinds (Notion, Linear, research and so on) while it thinks. In the app it's a talking member, not a coder.

- [x] **Engine setting.** `engine: 'minds'` beside `claude` and `codex`, plus `mindId` (which Mind) in AGENT.md frontmatter. Codex and Claude-only fields stay in the file untouched and are ignored.
- [x] **Pick a Mind.** The Engine switch in the agent form gets a third option, Minds. It shows a dropdown of your Minds from `minds list` (name, model, and "turned off" when `isEnabled` is false). No Minds are created or awakened from the app. The model field is hidden: the Mind's model is set on HelloMinds and shown read-only.
- [x] **Availability.** `GET /api/engines` gains `minds: { available, version, minds[], reason }`, from `minds doctor` and `minds list` (cached about 60s like Codex). When the CLI is missing or the key doesn't work, Minds is greyed out with the reason.
- [x] **One Minds conversation per chat.** Each app conversation (DM or channel) gets its own Minds conversation, made with `minds chat create` (safe to re-run). Alias `as-<agent slug>-<conv id>-<random>`, lowercased, only `a-z 0-9 _ -`, cut to 64 characters (the API's rules). The session id is stored as `minds:<alias>` so it's never resumed by another engine. Clear chat, or switching the engine or the Mind, starts a new alias.
- [x] **A turn.** `server/src/mindsRunner.ts` → `runMindsTurn(input)`, same contract as `runTurn`. Steps: note the newest history fingerprint, `minds send <alias> - --wait --timeout 180000` with the prompt on stdin, then read `minds history <alias> --limit 20` and take every Mind reply after that fingerprint. More than one reply becomes one message with the texts joined. No tool rows, no token counts, `costUsd: null`. Stop kills the process.
- [x] **Errors in plain words.** A turned-off Mind is refused before sending ("mind99 is turned off on HelloMinds"). `ok: false` shows the CLI's hint. A 401/403 says the Minds key is missing or revoked. A 429 says HelloMinds is rate-limiting, try again shortly. A timeout says "mind99 didn't reply within 3 minutes; if it answers later, the reply will show up here", and if the Mind's cognition balance is 0 it says that instead. A missing alias (404) sets `sessionNotFound` so the coordinator starts fresh.
- [x] **Late replies aren't lost.** A Mind can answer after the wait times out, or send a second message later. Before each turn, and when the agent page or chat is opened, the runner checks the history for Mind messages after the last one the app stored (the fingerprint is kept with the session) and posts them into the chat as that agent's messages.
- [x] **Images and files.** Pasted images (the attachment lines from `splitAttachments`) go to the Mind with `--attachments`, as base64 `content` with `fileName`, `mimeType` and `extension`. A file over 10 MB is skipped, with a note to the Mind and in the chat. Files the Mind sends back (base64 `artifact` in a reply's `attachments`) are saved under `data/uploads/` and shown in its message like other agents' images and files.
- [x] **What the Mind is told.** The Mind keeps its own personality. On the first turn it gets a short intro: its role in this app (the agent's description), who else is in the chat, the user's name, to address people as @Name, and that it can't see the project's files or run anything on this Mac. Then the usual history/catch-up text, as other agents get. Later turns send only the catch-up. No MEMORY.md or team notes (it can't read them); Discuss-mode and `PASS` wording apply as for everyone.
- [x] **Talking member in channels.** Minds agents skip the worktree/branch (no `ensureCwd`), approvals, the browser tool and file tools. The PM's member list marks them "Mind: can discuss, advise, research and write text, can't touch the code or files", plus the skills and apps it has equipped (from `minds mind skills list` / `apps list`), and the PM is told not to assign code tasks to them. A Minds agent can't be a channel's PM (same guards as Codex).
- [x] **Agent page.** "Minds · <Mind name> · <model>" label on the agent page and edit modal header. The page shows the Mind's cognition balance, and its equipped skills and apps (read-only; change them on HelloMinds). No dollar figures for Minds messages; the cost tiles say usage is billed as Minds cognition. A channel's cost cap doesn't limit them.
- [x] **Server.** Shared types, `agents.ts` parse/write, `parseAgentBody` validation (a Minds agent needs a `mindId` from the list), `turns.ts` dispatch and session-prefix check, the orchestrator guards, `prompt.ts` Minds intro and PM roster note, late-reply check. Tests for: AGENT.md round-trip, alias shaping, runner driven by a fake `minds` binary (one reply, two replies, reply with a file, `ok:false`, 429, timeout, turned-off Mind, stop, missing alias → fresh start), late replies posted once, dispatch skips the worktree, PM guard, `/api/engines` with a fake CLI.

Assumptions (say if any is wrong):
- The Minds API key stays in `MINDS_BUILDER_API_KEY` from your shell; the app never shows or stores it. The server must be started from a shell that has it (or it's read from `~/.zshenv`).
- Messages reach the Mind as you (the key's owner, its Steward), so circles need no setup. The Mind sees one person talking; the intro and catch-up text say who in the channel said what.
- No streaming: the reply appears when the Mind finishes (typing indicator until then). HelloMinds has a live "Mind activity" stream (`/v1/messaging/minds/{mindId}/activity`) that could later show what the Mind is doing, like tool rows; the CLI doesn't expose it.
- The runner uses the CLI (about a second of process start per call, a few calls per turn). The `@animocabrands` client library would be faster and typed, if you'd rather.
- Minds agents aren't added to the templates or team packs. No cognition usage chart, only the balance.

From stage 25
- [ ] Not yet checked with a real Mind reply end to end (it spends cognition). mind99, the first Mind in the list, has a negative cognition balance (−2.77), so pick a funded Mind for the first live test.
- [ ] The Minds probe runs `minds list` synchronously (about a second) once a minute when the agent form or engines are asked for; the codex probe works the same way.
- [ ] A Mind's skills and apps reach the PM's member list only after they were read once (a Minds turn, or opening its agent page) since the server started.
- [ ] Late replies are looked for 30s, 2 min and 10 min after each Minds turn, and whenever the chat is opened; not while the app is idle otherwise.
- [ ] "Save as template" on a Minds agent saves `engine: minds` without the Mind; creating from it asks you to pick one.

## Phase 5 (decided 2026-09-26)

Goal: the same agents, workspaces, channels and chat history on both laptops, sometimes open at once. Data moves to Supabase (Postgres, Storage, Realtime). Each laptop still runs its own server, because agents need the local repos and the claude, codex and minds CLIs. Per laptop, never synced: git worktrees, Claude and Codex session files (`~/.claude`, `~/.codex`), dev servers, turn queues.

Plan: `~/.claude/plans/let-s-go-with-super-majestic-cocoa.md`

### Stage 26: Postgres instead of SQLite (still local) (done)

The database code moved to Postgres SQL and async calls, running on **PGlite** (Postgres inside the app, stored at `data/pg/`). The app works the same as before on a different engine.

- [x] **Driver.** `server/src/pg.ts`: a small `Sql` interface (`many`, `one`, `run`, `exec`, `tx`) over PGlite (no `DATABASE_URL`) or postgres.js (`DATABASE_URL`). Inside `tx()` every call joins the transaction, so helpers can call each other (AsyncLocalStorage). Counts and sums come back as numbers.
- [x] **Schema as migration files.** `server/migrations/001_initial.sql` (the whole stage 25 schema) plus `migrate()`, which records applied files in `schema_migrations`. The `PRAGMA table_info` / `sqlite_master` checks are gone.
- [x] **SQLite-only SQL.** `ON CONFLICT` upserts, `created_at, id` instead of `rowid`, `RETURNING` instead of re-reads, `activity.read` a real boolean, quoted camelCase aliases. Timestamps stay ISO text.
- [x] **Message numbering.** `messages.seq` is an identity column; `upsertSession` is one statement, so two turns finishing together can't lose each other's fields.
- [x] **Search.** A stored `tsv` column (`to_tsvector('simple', text)`) with a GIN index. Same behaviour: every word must match, newest first, limit 50.
- [x] **Async everywhere.** Every store method returns a Promise. `startTurn` and `handleUserMessage` keep their synchronous contract (busy is marked, the first wave queued) and read the database inside the turn. The user's name comes from `ProfileStore`, which keeps the two settings in memory. Bus listeners that write log their errors.
- [x] **Fewer queries.** Conversations load with their members and task in one query, tasks with their channel info in one, and boot finds each conversation's last message in one.
- [x] **Races that async opened, fixed.** Agents of one wave creating the same worktree at once (one lock per folder). A DM's "one turn at a time" and agent delete also count queued work, since the turn registers a moment later. An approval aborted while it was being saved is denied.
- [x] **Tests.** Each test gets a clone of a migrated in-memory PGlite (`openTestDb()`, ~150 ms). Old SQLite upgrade tests became import tests. 281 pass; the timeout is 15 s because PGlite is CPU-heavy with every worker busy.
- [x] **Bring the old data over.** `server/src/importSqlite.ts` copies `data/app.db` into Postgres, keeping ids and message numbers, and moves a pre-stage-6 agents table into files. It runs by itself on the first start when the database is empty, then renames the file to `app.db.imported`. `npx tsx scripts/import-sqlite.ts <app.db> --merge` adds another machine's data later (ids already there are skipped, its messages get new numbers). Checked on a copy of the real data: 10 conversations, 57 messages, the same order and the same search hits.

From stage 26
- [ ] Orchestrator turns still read the whole transcript per turn (one query now, but it grows). Reading only what's new needs the catch-up code to work from the last seen message instead of the full list.
- [ ] `better-sqlite3` stays as a dependency, only for the importer. Drop it once no machine has an old `app.db` left.
- [ ] The first start after merging imports `data/app.db` of whatever checkout runs it; the other laptop's data comes in with `--merge` once stage 27 points both at Supabase.

### Stage 27: Per-laptop state, and a git data sync until Supabase (done)

Supabase wasn't set up: the free plan allows 2 active projects and both are in use (decided 2026-09-26). The laptops are used one at a time, never both at once, so until a Supabase slot is free the data moves between them on a `data` branch of a separate private repo (`derek98765/agent-slack-data`). Not this app's repo: others may clone it to use the app offline, so setup refuses the app's own remotes and has no default. Everything per-laptop is built so that switching to Supabase later only needs `.env`.

- [x] **Laptop identity.** `data/machine.json` holds `{ id, name }` (`server/src/machine.ts`), created on first start and never synced.
- [x] **Per-laptop fields.** Migration `002_per_machine.sql`: `workspace_paths(workspace_id, machine_id, path)` replaces `workspaces.path`, and `conversation_paths` replaces `cwd_override`. `machine_id` is on `worktrees`, in the `agent_sessions` key and on `approvals`; `messages` has `origin_machine`. Rows from before get `''` and are claimed at start by the laptop that migrates (`claimRows`, also run after an SQLite import). `Db` takes the machine id and reads and writes this laptop's rows only.
- [x] **Path not set on this laptop.** `Workspace.path` is null there. `/target` returns `needsPath`, a turn fails with "Where is *name* on this laptop?", and branch routes answer 409 `{ needsPath }`. The web shows that question as a banner with **Choose folder…** (Finder picker → `PUT /api/workspaces/:id/path`). Workspace settings has **Change…** for the folder, and the workspace menu has "Choose its folder on this laptop…".
- [x] **Fresh sessions.** The other laptop's session rows are never read or written, so an agent starts a fresh session and catches up from history (checked live: "You asked me to say hi and include the output of pwd"). Resetting sessions (engine switch, new branch, cleared history) clears both laptops' rows, since the reason holds on both.
- [x] **Don't run things twice.** `recoverOrphanedTurns` only acts on messages with `origin_machine = me`. `denyStale`, pending approvals and answering them are this laptop's only. Minds late-reply checks only find this laptop's session.
- [x] **RLS and `.env`.** Migration 002 turns RLS on for every table (no policies), so the public key can't read anything once this is on Supabase. The server loads the repo root's `.env` (`server/src/env.ts`); `.env.example` lists `DATABASE_URL` (session pooler), `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`.
- [x] **Paused project.** With `DATABASE_URL` set, a database that can't be reached at start stops the server with "the project may be paused: restore it in the Supabase dashboard". There's no fallback to local data.
- [x] **Git data sync** (`server/src/sync.ts`). `<data>/sync` is a clone of just the `data` branch, holding `meta.json` (applied migrations), `db/<table>.jsonl` (one row per line, sorted by key; messages, usage and activity split per conversation or month) and `files/` (agents, team, uploads, profile, workspace logos). About 3 s after data changes (once no agent is working), every minute anyway, and on start and Ctrl-C, the server writes its data there, commits, fetches, then pushes, or loads the other laptop's data (open tabs reload), or shows a banner when both laptops changed data: **Keep this laptop's** / **Keep the other's**, with the losing side saved as a `data-backup-<time>` branch. It won't load data from a different app version (banner: update the other laptop). Offline, it keeps working and retries. Local changes are committed before migrations run, so an app update on one laptop doesn't look like a conflict. Set up with the server stopped: `npm run sync -- init <repo>` on the first laptop, `npm run sync -- join <repo>` on the second (its current data is saved to `data/sync-backup-*`, and its own agent files are kept and sent up). Off when `DATABASE_URL` is set or `DATA_SYNC=off`.
- [x] **Sharing the app.** Others who clone it get local PGlite in their own gitignored `data/`, and nothing is sent anywhere; the sync is opt-in. The README explains it. `checkSyncRemote` refuses any of the app repo's own remotes (compared in any URL form).
- [x] **Tests.** `stage27.test.ts` covers two laptops on one database, the needs-path API, the dump round trip and the whole sync against a local bare repo (join, both directions, waiting for agents, conflicts both ways, version mismatch, offline). 296 server tests pass.
- [x] **Checked live** with two scratch copies of the real data (as "work-laptop" and "home-laptop") and a local bare repo: init, join, the folder banner, a Haiku turn in a throwaway repo on one, stop, then the other loading it and starting a fresh session. It also covered a change killed before it was sent turning into the conflict banner, and resolving it from the banner. The first run showed that changes were only sent every minute and on shutdown (a stopped preview doesn't run shutdown). That's why they now go up a few seconds after they settle.
- [ ] **Setup.** A Supabase project on the free plan, in ap-northeast-1 like the others. Needs a free slot: pause afc-virtual-league or minds-new-homepage. Then fill `.env` and copy the data up (see the follow-ups).

From stage 27
- [ ] Turn the sync on for real: with the server stopped, `npm run sync -- init https://github.com/derek98765/agent-slack-data.git` here, then on the other laptop pull main, stop its server, `npm run sync -- join <same>`, and (on that laptop) `npx tsx server/scripts/import-sqlite.ts data/app.db --merge` for its old data.
- [ ] Moving to Supabase: a command that loads the current data into `DATABASE_URL` (the sync's `dumpDb`/`loadDb` already do the copy), then set `DATA_SYNC=off` or delete `data/sync`, and delete the agent-slack-data repo.
- [ ] Attachments are stored as absolute paths (`[Attached image: /Users/…/data/uploads/x.png]`). They break on a laptop where the app lives somewhere else. Stage 28's `upload:<name>` fixes this.
- [ ] The needs-path and sync banners sit over the top of the channel header (same spot as the notifications banner). Fine while rare; an inline strip would be tidier.
- [ ] Every new table in a later migration must turn RLS on itself (002 only covered the tables that existed).
- [ ] If a laptop's lid closes within ~3 s of a change, that change isn't sent until the laptop wakes. If the other laptop was used meanwhile, it shows as a conflict.

### Stage 28: Files in Supabase

- [ ] **Images → Storage.** Private bucket `app-files` with `uploads/`, `logos/`, `avatars/agents/`, `avatars/profile/`. Uploads, agent avatars, logos and the profile avatar are written there. The existing `GET` routes keep their URLs and serve from a local cache in `data/cache/`, filled from Storage when missing.
- [ ] **Attachments.** Messages store `upload:<name>` instead of an absolute path. The server resolves it to the cached file when building a prompt. `MessageRow.tsx` handles both, so old messages still show.
- [ ] **Agent and team files in the database.** `agent_files(owner_kind, owner_id, path, content, updated_at, updated_by_machine)` holds AGENT.md, MEMORY.md, `memory/*` and `data/team/<ws>/**`. They're written to disk at start and when the other laptop changes one, because the runners need real files. Local changes (the `AgentStore.watch` watcher plus the app's own writes) go up to the database. The newest write wins per file.
- [ ] **Agent-made images** from `/api/local-image` stay on the laptop that made them. The other laptop shows "image not on this laptop".

### Stage 29: Live updates across laptops

- [ ] **Relay.** New `server/src/relay.ts` joins one Supabase Realtime broadcast channel (`@supabase/supabase-js`). Every `EventBus` event goes out as `{ machineId, event }`. Events from the other laptop are re-emitted on the local bus, so the websocket and the web need no change. Streaming events are relayed too, so you can watch the other laptop's agent typing. `agents.changed` from the other laptop triggers the agent-file download.
- [ ] **Catch up after a gap.** Broadcasts sent while a laptop is asleep or offline are lost. On reconnect, the web reloads what it has open, and the server pulls agent files changed since it last looked.

Assumptions (say if any is wrong):
- This laptop's data is the starting point. The other laptop's data can be merged later with `import-sqlite.ts` in merge mode, which skips ids that already exist.
- No sign-in yet. Access relies on the keys in each laptop's `.env`. Supabase Auth comes when other people join.
- Local mode (PGlite) and Supabase don't sync with each other. Local mode is for tests and offline work.
- The free plan pauses after 7 days idle. Unpausing is a click in the Supabase dashboard.
- If both laptops @mention the same agent at the same moment, both may run it. That's rare, and acceptable for now.
- The Supabase MCP connector needs authorizing in claude.ai connector settings before I can create the project and check it from here.

## Composer formatting (planned 2026-09-26)

What's wrong today: the toolbar buttons do run, but the message box is a plain `<textarea>`. Selecting "world" and pressing **B** gives `hello **world**`, and nothing looks bold until the message is sent. It feels broken. Also:
- A second press adds more markers (`****world****`) instead of removing the format.
- The buttons never show which formats are on.
- Cmd+B, Cmd+I and the other shortcuts do nothing.
- **Link** inserts a literal `(url)` to replace by hand.
- **Code block** adds blank lines around the text.

Built 2026-09-26 on branch `composer-formatting`. Notes:
- Used the official `@tiptap/markdown` (v3, on `marked`) instead of `tiptap-markdown`. It does the same job and is lighter. The editor adds about 160 KB gzipped (ProseMirror alone is about 86 KB), not 80 KB. That's fine for a localhost app.
- Typed text is sent as typed (`snake_case`, `a < b`), not escaped, so agents read what you wrote. Text that looks like markdown renders as markdown, as before.
- Shift+Enter starts a new paragraph, so `- ` and `> ` work on any line. On an empty line in a quote, it leaves the quote. ``` then Enter opens a code block.
- Chat now styles quotes (`.msg-body blockquote`). Before this, `> ` rendered as plain text.
- Autolink is off because it made text typed after a link join the link. Bare URLs still link in the chat.

Plan: swap the textarea for a small rich-text editor that shows the format as you type, like Slack, and still sends **markdown**. The server, the agents' prompts and `MessageRow` stay the same.

- [x] **Editor.** Tiptap (ProseMirror) with StarterKit (bold, italic, strike, inline code, code block, quote, bulleted and numbered lists), Link and Placeholder. `tiptap-markdown` turns the content into markdown when sending and back when a draft is restored. Worth checking first: bundle size (about 80 KB gzipped) and the markdown round trip.
- [x] **Toolbar.** Each button toggles its format on the selection, or at the caret for the next characters. It looks pressed (`aria-pressed`) when the format is on there. The list and quote buttons act on the lines the selection touches.
- [x] **Shortcuts.** Cmd+B, Cmd+I, Cmd+Shift+X (strike), Cmd+Shift+7 / 8 (numbered / bulleted list), Cmd+Shift+9 (quote), Cmd+E (code), Cmd+Alt+Shift+C (code block). Each button's tooltip shows its shortcut.
- [x] **Typing markdown still works.** `**x**`, `_x_`, `` `x` ``, `- `, `1. `, `> ` and ```` ``` ```` turn into the format as you type (Tiptap input rules).
- [x] **Link.** The button opens a small box for the address. With text selected it links that text, otherwise it inserts the address as the text. Pasting a URL over selected text makes it a link.
- [x] **Keep what the composer does now:**
  - Enter sends and Shift+Enter makes a new line. Inside a code block or a list, Enter adds a line or an item.
  - The @mention popover: Tiptap's Mention suggestion, drawn with the existing `MentionPopover`, sent as plain `@Name` so the server's `parseMentions` still works.
  - Emoji go in at the caret.
  - Pasting or attaching images.
  - "Reply with quote" and "Mention" from menus (`composer.ts`).
  - The Work / Discuss switch.
  - A DM being busy.
  - The draft coming back when sending fails.
- [x] **Tests.** Markdown round trips (each format, nested lists, a code block with blank lines, a link, a mention next to bold). Enter vs Shift+Enter, including in a code block. Toggling a format off. Then a live check: format a message, send it, and see it render the same in the chat.

Option not picked: keep the textarea and fix the buttons (remove markers on a second press, add shortcuts, a link box). Cheaper, but you'd still see `**` while typing, which is the main complaint.

## Agents page (planned 2026-09-26)

### Stage 30: Agents page in the rail

Today your agents are only DM rows in the sidebar, and templates only show in the "New agent" picker (stage 24). This stage adds an **Agents** page: your agents at the top, templates and teams to browse below. Reference: Tencent WorkBuddy's 专家 page, without its featured carousel and hot/new sorting.

- [x] **Rail item.** Agents is the 4th item after Chat, Task and Activity. No badge.
- [x] **Your agents (top).** One row of cards, as many as fit: avatar, name, one-line description, and a dot while the agent is running. Click opens its DM. On hover, a `⋯` button opens the existing agent menu (profile, settings, stop, remove…). A "+ New agent" card opens the create agent modal (below).
- [x] **Show all (N).** Opens a full-page grid of every agent with a back button. Sort: last used (default), last created, A–Z, Z–A. "Last used" is the agent's latest turn in any conversation.
- [x] **Templates (main part).** Category chips (All · Coding · Product · Design · Creative · Research · Teams), a search box over name and description, and a card grid (avatar, name, description, model). "Use" opens the new-agent form filled in, as today, including the name clash rule ("Code Reviewer 2").
- [x] **Reshape the built-in templates to 12, more varied.** Each sets the same fields as today: name, avatar, description, persona, reply length, tone, engine, model, permissions (ask / disallowed tools), sandbox and network for Codex. Proposed set (final picks when writing the personas):
  - Coding: 🎨 Frontend Engineer, ⚙️ Backend Engineer, 🦉 Code Reviewer (also covers security; never edits), 🐞 QA Tester.
  - Product: 🧭 Product Strategist (specs, user stories, priorities; not the orchestrator "PM"), 📈 Growth Marketer (replaces SEO / Growth).
  - Design: ✏️ UI/UX Designer, ✍️ UX Writer.
  - Creative: 🖼️ Image Artist (Codex), 📝 Content Writer (blog posts, social posts, newsletters, docs).
  - Research: 🔎 Researcher, 📊 Data Analyst.
  - Dropped: Full-stack Builder, Mobile Engineer, Security Reviewer, DevOps / Release, Docs Writer. Agents you already made from them are not touched.
- [x] **Teams, rewritten on the new set.** A card per team under the Teams chip. "Use team" shows the members (marking ones you "already have", matched by name) and the channel name, then creates the missing agents and a channel with the PM, as stage 24 does. Proposed:
  - **Web app team:** UI/UX Designer, Frontend, Backend, Code Reviewer, QA.
  - **Landing page team:** UX Writer, UI/UX Designer, Frontend, Image Artist.
  - **Product discovery:** Researcher, Data Analyst, Product Strategist.
  - **Content studio:** Content Writer, Image Artist, Growth Marketer.
- [x] **Remove your own templates.** Take out "Save as template", the "Yours" section, `POST /api/templates` and reading `data/templates/`. Any files already there are left alone on disk.
- [x] **Remove the pen button** next to the workspace name. The Agents rail item replaces it.
- [x] **Create agent modal with side tabs.** The `+` shown on hover of the sidebar's "My Agents" header, the "Add agent" row, and the "+ New agent" card on the Agents page all open one modal: tabs on the left, the selected tab's content on the right. It replaces the stage 24 picker grid (its Teams row goes; teams live on the Agents page).
  - **Custom** (default): the new-agent form, empty.
  - **Templates:** the 12 templates as a grid of cards (avatar, name, description, model), with a search box. Picking one switches to Custom with the form filled in. If the form already has typed text, it asks before replacing it. A "Teams are on the Agents page →" link at the bottom.
  - **Import:** pick a source (Claude Code subagents in `~/.claude/agents`, Codex custom agents in `~/.codex/agents/*.toml`, or your Minds on HelloMinds), then tick what to add. Minds are added only here; Custom offers Claude Code and Codex.
- [x] **Import leaves the sidebar.** Remove the download icon from the "My Agents" header and the "Import from ~/.claude" row. On the Agents page, an "Import from ~/.claude" button next to "Show all" opens the create modal on the Import tab.
- [x] **Modal corners.** Some modals lose their rounded top-right and bottom-right corners when they scroll: the rounded box is itself the scroller (`rounded-xl … overflow-y-auto` in NewAgentModal, AddWorkspaceModal, NewChannelModal, WorkspaceSettingsModal), and the browser paints its scrollbar square over the corners. Fix: the rounded box gets `overflow-hidden` and a flex column; an inner body scrolls (as DetailsModal, ProfileModal and MembersModal already do). Check every modal, including the new create agent modal.
- [x] **Themed scrollbars everywhere.** Replace the grey default scrollbar in the whole app: thin (about 8px), rounded thumb, transparent track, a small track margin so the thumb never reaches a rounded corner. Light surfaces: a dark translucent thumb (like `rgba(29,28,29,.25)`, darker on hover). Dark surfaces (sidebar, rail, workspace bar): a white translucent thumb. Done once in `theme.css` with `::-webkit-scrollbar` rules, plus `scrollbar-color` for Firefox only (in Chrome, `scrollbar-color` would override the webkit rules). Places that hide their scrollbar on purpose (`.act-tabs`) keep it hidden.
- [x] **Tests.** Templates list has only built-ins; each team's members are real template ids; sort orders; search matches name and description. Then a live check: open the page, use a template, use a team, Show all and back, `+` and "Add agent" opening the modal on Custom, a template filling the form, importing from the Import tab and from the page's button, and a screenshot of each modal scrolled (corners stay rounded) plus the sidebar, message list and Agents page scrollbars.

Assumptions (say if any is wrong):
- The page is the same for every workspace; agents aren't tied to a workspace.
- Clicking a template card anywhere (not just "Use") opens the filled-in form. There's no separate detail view.
- The rail has room for a 4th item at the window heights you use.

## Onboarding (planned 2026-09-26)

### Stage 31: the Assistant, a welcome page, and empty states that explain themselves

Build after stage 30: it uses the new templates and the Agents page.

Built 2026-09-27 on branch `worktree-agent-ae10f876d28983118` (parts A and B together). Notes:
- The app tools call the app's own HTTP routes in-process (`app.request`), so they run exactly the UI's code and events.
  The ask-first ones are ask patterns built into `decide()` (permissions.ts), so they get the normal approval card; the
  card says what the tool does ("wants to: Remove an agent") instead of the raw tool name.
- `change_settings` covers your display name, the selected workspace and "Show tips again". Editing a channel covers
  mode, orchestrator, members and limits (the app has no channel rename).
- The Assistant's knowledge of the app is added to its prompt by code (prompt.ts), not written into its persona, so
  editing the persona never makes it forget the app. The migrated old "Assistant" gets the new persona only if it still
  had the old seed's default one; its name, avatar, model, chats, memory, sessions and tasks are kept (its id changes
  to `assistant`, and its folder moves with it).
- A message the Assistant posts reads as yours in every agent's catch-up (`[Derek]: …`), as the plan's assumption says.
- New users land on the welcome page instead of the first conversation. Once the checklist is done or dismissed, the app
  opens on a conversation as before. A **Home** row at the top of the sidebar brings the welcome page (or the short
  home) back. The short home has "Show Getting started again" after a Dismiss.
- "Show tips again" lives in the profile modal (Profile and settings), next to Notifications: the app has no other
  settings page. A tip counts as seen when it first shows; it stays in that conversation until closed with ×.
- Tips skip Codex and Minds DMs (they never ask before running commands).
- Live check: the Claude CLI's login had expired on this Mac ("OAuth session expired"), so no real agent turn could run.
  The checklist path was clicked through for real (the workspace folder was added by API, since its picker is a native
  dialog). The Assistant path ran the Assistant's own app tools against the live server and watched the page tick each
  step live. The approval card for ask-first tools is covered by tests only.

Today, a new user sees an "Assistant" and the PM in My Agents, a greyed-out "Add a workspace first" row, and one grey line in the main pane: "Pick a conversation, or add an agent." Nothing explains what a workspace, a channel or the PM is. This stage is for people who have never seen the app. It can ship as two branches: part A, then part B.

#### Part A: the Assistant

The Assistant becomes a special agent: your personal assistant, and the only agent that can change the app. It is a full Claude session like any other Claude agent. It never messages you first; you start the chat.

- [x] **One Assistant, always there.** Fixed id `assistant`, created on start when missing (like `ensurePm`), with its own DM. It can't be removed: Remove is hidden in its menu and the API refuses. You can edit its name, avatar, persona and model. Its engine stays Claude, and it isn't offered as a channel member.
- [x] **Existing installs.** On first start after this change, an agent named "Assistant" (the old seed) becomes the special one and keeps its DM history. If there isn't one, a fresh Assistant is made. Do this on one laptop, then sync.
- [x] **App tools.** An in-process MCP server (`appTool.ts`, same pattern as `browserTool.ts`), given only to the Assistant:
  - Runs without asking: list workspaces, agents, templates, teams, channels and tasks; add a workspace from a folder path; create an agent (blank or from a template); use a team; create a channel (workspace, name, members, orchestrator, Work or Discuss); create a task; post a message in a channel.
  - Asks first, with the usual approval card: edit or remove an agent, edit or remove a channel, remove a workspace, change settings.
  - Each change goes through the same code as the UI, so the sidebar and other pages update live.
- [x] **Persona.** It knows the app: what workspaces, channels, the PM, Work and Discuss, tasks and templates are, and that it can set them up. When you tell it what you're building, it suggests a setup (workspace, team, channel), says what it will create, and then creates it.
- [x] **Looks special.** Always the first row in My Agents, with a small "app" badge. Its profile has a "What it can do in the app" section listing the tools above.
- [x] **Starter agents for new installs.** The first boot seeds the Assistant, the PM, 🎨 Frontend Engineer, ✏️ UI/UX Designer and 🦉 Code Reviewer from the stage 30 templates. This happens only once (the `seeded` setting), as today. Existing installs don't get new agents.
- [x] **Tests.** Can't remove the Assistant (menu and API); the old Assistant migrates with its history; each app tool does what it says; the ask-first tools produce an approval card and do nothing when denied; other agents don't get the tools. Live check: ask it "set me up for a web app in ~/Projects/foo" and watch the workspace, agents and channel appear.

#### Part B: welcome page, empty states and tips

- [x] **Welcome page.** When no conversation is selected, the main pane shows a welcome page instead of "Pick a conversation". It has a short intro (what the app is, in two lines) and a **Getting started** checklist:
  1. **Add a workspace:** a project folder your agents work in. Button: Add workspace.
  2. **Meet your agents:** Button: open the Agents page. Ticks off once you've opened it or messaged any agent.
  3. **Start a channel:** a team of agents on one project, with the PM handing out the work. Button: Add channel (Add workspace first if there's none).
  4. **Send your first request:** say what you need in a channel. Ticks off on your first message in a channel.

  Next to the checklist: "Or just tell the Assistant what you're building and it sets this up for you." with an Open Assistant button. Steps tick off from real data, whichever way they were done. So on a second laptop that joined the sync, the list is already done. When every step is done, or you click Dismiss, the page becomes a short home: the Assistant button and your recent conversations.
- [x] **Sidebar empty states.** These replace the greyed-out rows:
  - No workspace: "Workspaces are project folders. Add one to create channels." plus an Add workspace button.
  - Workspace with no channels: "Channels are where a team of agents works on this project." plus an Add channel button.
  - No agents besides the Assistant and the PM: "Add agents from templates, or ask the Assistant." plus a link to the Agents page.
  - The switcher's "No workspace" menu gets the same one-line explanation.
- [x] **Task board.** Empty board: explain that tasks come from the PM when you ask for work in a channel, and that you can add one yourself. Buttons: New task and Go to a channel. With no workspace, it says to add one first.
- [x] **Activity.** Replace the long sentence with a short title, a line on what shows up here, and 3–4 small examples (an agent's reply, a PM question, an approval request, a task for review).
- [x] **Agents page.** When you have no agents besides the Assistant and the PM, the "Your agents" row shows a hint pointing to the templates below.
- [x] **Tips in chat, shown once.** A small tip card above the message box. It is shown once per kind and closes with ×:
  - First channel: "Say what you need and the PM assigns it. @mention an agent to talk to just it. Switch to Discuss to hear every agent's view."
  - First DM with an agent (not the Assistant): "This agent works in [folder]. It asks before running risky commands."
  - First approval card: what Allow, Always allow and Deny do.

  Tips you've seen are stored as a setting (`tips_seen`), so they sync between laptops. Settings gets "Show tips again".
- [x] **Tests.** The checklist ticks from data (each step on its own, and all done on a synced install); Dismiss sticks; each empty state shows its button and the button opens the right modal; each tip shows once and "Show tips again" brings them back. Live check with a fresh `data/` folder: go from first launch to a first channel message both ways, by clicking through the checklist and by asking the Assistant, with screenshots of each empty state.

Assumptions (say if any is wrong):
- The Assistant's working folder is `data/workspace`, as for any agent without a workspace. It reaches your projects through the app tools, not by editing their files.
- When the Assistant posts in a channel, the message shows as from the Assistant, and the PM treats it like your message.
- The checklist and welcome page are per install (synced), not per laptop.
- "Engineer" in the starter set means Frontend Engineer. Backend Engineer is one click away on the Agents page.

## Questions with choices (planned 2026-09-27)

### Stage 32: agents ask you questions with options, like Claude

Built 2026-09-27 on branch `worktree-agent-a11709503fda200ce`. Notes:
- What `AskUserQuestion` did before: the SDK's `checkPermissions` returns "ask", so the call reached our `canUseTool`, which allowed it with no answers. The CLI then told the agent "The user did not answer the questions." and it carried on guessing. Now `canUseTool` shows the card and returns `updatedInput: { ...input, answers }` (question text → chosen labels joined with ", ", Other text included), which is the SDK's documented shape.
- "Let the agent decide" answers every question with "Let the agent decide. Use your best judgment: go with the options you recommend." The SDK's `response` field looked cleaner, but it isn't in the tool's input schema, so it could be dropped.
- A question is an `ask` message with a `question` block (no new table or migration). Its status is `waiting` (a Claude turn is paused on it), `open` (Codex, Minds, the PM), `answered`, `cancelled` (Stop) or `orphaned` (restart). Answering rewrites the message's text too (questions + "Answer:" lines) and sends a new `message.updated` event.
- The text block is `QUESTION: …`, optional `HEADER: …` and `MULTI` lines, then 2–4 `- label: description` lines; up to 4 blocks per reply. The PM writes the options under its `ASK:` line. In a channel, the answer to an open question is posted as "@Agent My answers: …" (no mention when the PM asked).
- The Activity item is the existing `ask` kind; its headline is now "X has a question" for PM questions too. It is marked read once the question is answered or stopped.
- The open card is pinned above the message box; the copy in the message list shows only the questions and "Answer it above the message box". A Codex/Minds question stops being pinned once you post anything after it (it stays answerable in the list), like the old PM card.
- In a DM you still can't send a message while the agent's turn is running (paused on a question counts), as before: answer on the card or press Stop. In a channel you can keep chatting and other agents keep working.
- Live check: Codex asked real questions in a DM and in #launch; answered by keyboard and by mouse, and it carried on both times. The Claude path was checked with a simulated turn (the real app, broker and `canUseTool`, but a fake SDK turn), because the Agent SDK couldn't sign in from the build environment ("OAuth session expired"). Worth one real Claude run.

Today, only the PM's `ASK:` gets a card ("Question for you", with a free-text reply box). Other agents ask in plain text. There are no options, no Recommended pick, no checkboxes and no "Other". This stage gives every agent Claude's question card.

- [x] **Claude agents use the real tool.** The SDK's `AskUserQuestion` (1–4 questions, 2–4 options each, a label and a description per option, and a `multiSelect` flag) goes through `canUseTool` as today. There, instead of an approval card, the app shows a question card and returns your answers as the tool's answer. The agent pauses mid-turn and carries on with your choices in the same turn. First, check what happens to the tool today. It's probably auto-allowed with no answers.
- [x] **Codex agents and Minds use a text block.** They can't pause mid-turn. Their instructions describe a small `QUESTION` block (questions, options, multi or single). The app shows it as the same card, and your answer comes back to them as a new message. The PM's `ASK:` can carry options the same way. Without options it stays the free-text card.
- [x] **The card.**
  - Single choice uses radio buttons, multi-select uses checkboxes, and the first option can be marked "Recommended".
  - Every question gets an **Other** option with a text box.
  - Several questions show on one card, each with a short header, and one Submit button answers all of them.
  - A **Let the agent decide** button answers "use your best judgment", so the agent goes with its recommended options.
  - Keyboard: number keys pick an option, Tab moves to the next question, Cmd+Enter submits.
- [x] **Answered summary.** After you answer, the card collapses into one line per question (header: what you chose), with the Other text in full. It stays in the history, and the agent and the summaries see the same text.
- [x] **While it waits.**
  - Only the asking agent waits. Other agents keep working, and you can keep chatting.
  - The open card is pinned above the message box until you answer, and it also stays in the message list.
  - Stop cancels the question along with the turn, as it denies approvals today.
  - It is an Activity item and a notification ("Frontend Engineer has a question"), and the conversation gets the waiting badge that approvals use.
- [x] **After a restart.** A question from a turn that died with the server shows as "No longer waiting: the agent stopped". Answering it sends your choices as a normal message, so nothing is lost.
- [x] **Prompts.** Tell agents when to ask: only when they're truly unsure and the choice matters, with 2–4 concrete options and their pick first as Recommended. Otherwise, make the call and say what they assumed.
- [x] **Tests.** The tool's answer shape round-trips (single, multi, Other, several questions, "let the agent decide"); the text block parses for Codex, Minds and the PM, and bad blocks fall back to plain text; Stop cancels; the orphaned card after a restart. Live check: in a DM and in a channel, get an agent to ask a question with multiple choice plus Other, answer it, see it carry on, and screenshot the open card and the answered summary.

Not in this stage: option previews (a code snippet or mockup shown when you hover over an option). Add them later if agents start asking about layouts.

## Import polish (planned 2026-09-27)

### Stage 33: nicer import list, and tell Minds apart (done)

Today, the Import tab in the create agent modal is a plain list of checkboxes (name, then model). For Minds, 44 of them show only a name and a model, most say `xiaomi/mimo-v2.6-flash`, and some names are the same ("Christopher.Matthew." twice), so you can't tell which Mind is which.

- [x] **Rows as selectable cards.** Each row becomes a card like the source cards above it (Claude Code / Codex / Minds): the agent's initial avatar on the left, the name in bold, a second line under it, and a round check in the top right instead of a checkbox. Clicking anywhere on the card picks it. A picked card gets the accent border and the light blue fill that the picked source card uses. The native checkbox stays hidden but in place, so Space, Tab and screen readers still work.
- [x] **Already added.** The card is greyed out with a small "Added" pill instead of a greyed-out ticked checkbox, and it can't be clicked.
- [x] **Header row.** Above the list: "Select all" / "Clear" and a count ("3 of 44 selected"). Also a search box when the list has more than 8 items, to filter by name, and for Minds by mind id too.
- [x] **Minds cards show:**
  - Name, not cut off. If the name is long, it wraps to two lines, and hovering shows the full name.
  - Model, as a small grey chip.
  - **Mind id**, short form (first 8 characters, monospace), e.g. `3f9a1c2e`. Hovering shows the full id. A small copy button copies the full id.
  - **Cognition balance**, e.g. "12.4 cognition". Shown in red when it's 0 or below (mind99 is at −2.77), with the hint "out of cognition: it won't reply until topped up". Shows a small grey placeholder while loading, and "—" if it couldn't be read.
  - "Turned off on HelloMinds" as an amber pill, when `isEnabled` is false.
  - Created date ("created Aug 2026"), since `minds list` already returns `createdAt`. This helps when two Minds share a name.
- [x] **Sort Minds.** Not-yet-added Minds first, then by name. Two Minds with the same name sit next to each other, and their ids tell them apart.
- [x] **Server: balances.** `minds list` has no balance, so it takes one `minds cognition balance --mind <id>` per Mind (`mindCognition` in `server/src/minds.ts`, about a second each). New `GET /api/import/minds/cognition` runs them at most 6 at a time and returns `{ [mindId]: number | null }`, cached about 60s like the Minds list. The list loads first as it does now, and the balances fill in when they arrive, so opening the tab isn't slower. `/api/import/minds` also passes `createdAt` through (add it to `MindSummary`).
- [x] **Claude Code and Codex cards** get the same card style. The second line is the description (cut to two lines) and the model chip. There's no id or balance.
- [x] **Tests and check.** `MindSummary` carries `createdAt`. The cognition endpoint with a fake `minds` binary: several Minds, one failing (gives `null`), and the cache. Live check: open Import → Minds, see the balances fill in, pick two cards, import them, and screenshot the list before and after.

Assumptions (say if any is wrong):
- "Cognitions" means the Mind's cognition balance (what's left), not how much it has used. Usage over a period (`minds usage show`) would be one more call per Mind. Leave it out unless you want it.
- The short id is the first 8 characters of `mindId`. The full id is one hover or one click away.
- The same id and balance could also show in the Mind dropdown of the agent form (Engine → Minds). That's not in this stage.

From stage 33
- [ ] Changed after review (2026-09-27): the Import tab is wider (1120px; Custom and Templates keep 860px). A Mind card shows only the avatar, name, model, short id and cognition. The created date and the "Turned off" pill were dropped, and `createdAt` isn't passed through any more. The model shows without its provider ("minimax-m3"; hover for the full name). Cognition is a bold number on the right with no box: dark ink, or a muted red with "cognition · out" at 0 or below.
- [ ] Mind names come from HelloMinds already cut to 20 characters ("Christopher.Matthew." is the whole name there), so same-name Minds are told apart by the id.
- [ ] A long name with no spaces (AFCCoachMindforderekfung) breaks onto a second line mid-word.
- [ ] A turned-off Mind no longer looks different in the import list. Its agent page still says so, and a turn to it is refused with a clear message.
- [ ] 44 balances took about 7 seconds on a busy Mac. The list shows at once, and each balance block shows a grey bar until it arrives.
- [ ] Checked live on scratch data (not the real data): search by name, pick with a click and with Space, copy an id (toast "Mind id copied"), import two Minds, and see them as "Added" when the tab is reopened. Screenshots at 1600 and 1024 wide.

## Design system (planned 2026-09-27)

### Stage 34: audit the UI and turn one-offs into reusable pieces (done)

The app has no component library, and that stays: we keep our own CSS classes (`web/src/theme.css`,
`web/src/index.css`) plus Tailwind for layout. But the styles have drifted. A quick count on 2026-09-27:
- 115 different hex colours in the CSS, and 57 hex colours written straight into 27 TSX files.
- 223 inline `style={{…}}`, most of them for colour (`color: 'var(--ink-muted)'`) or size.
- 13 font sizes as `text-[Npx]` one-offs (116 × 14px, 47 × 13px, and single uses of 17, 18, 19, 21, 22, 23, 27px).
- 11 different border radii (2, 3, 4, 5, 6, 8, 9, 10, 12, 14, 999px).
- 9 modals that each copy the same backdrop (`fixed inset-0 bg-black/40 …`) and their own close handling.
- About 10 pill or tag classes that look almost the same (`.chip`, `.status-pill`, `.prio-badge`, `.ask-state`,
  `.qc-state`, `.imp-pill`, `.pack-tag`, `.tpl-model`, `.imp-chip`, `.qc-rec`).
- 6 card classes with the same "border, hover blue, picked blue" pattern (`.tpl-small`, `.tpl-big`,
  `.import-source`, `.imp-card`, `.agent-card`, `.welcome-card`).
- 5 "light box with a message" classes (`.tip-card`, `.agents-hint`, `.empty-hint`, `.act-empty`, `.sb-hint`).
- Two icon sets: our `Icon.tsx` and `react-icons` (Rail, Activity, Task pages).
- The PM's plain-text question card is still yellow (`.ask-card`, `.ask-tag`), and yellow shouldn't be used for
  normal UI.

The look should stay the same except where two near-copies are merged into one; call out every visible change in
the notes.

- [x] **Write `DESIGN.md`** (repo root) first, as the target for the rest of the stage. Keep it short and plain:
  - How styling works: Tailwind for layout only, our own CSS classes for looks, tokens for every colour, radius and
    shadow. No shadcn or other component library.
  - Rules: no raw colours (use a token); no inline styles for looks (only runtime values); reuse or add a variant
    before adding a class; a class becomes shared once a second screen uses it; sizes only from the type scale;
    a focus ring on everything clickable; no yellow or amber for normal UI; icons only from `Icon.tsx`.
  - Tokens: the colours in use today with plain names (`--ink`, `--ink-muted`, `--line`, `--accent`, …) plus the
    missing ones (`--ink-faint`, `--line-soft`, `--surface`, `--surface-muted`, `--accent-soft`, `--success`,
    `--success-soft`, `--danger`, `--danger-soft`, `--info-soft`), radius (`--r-sm` 4, `--r-md` 8, `--r-lg` 12,
    `--r-pill`) and shadow (`--shadow-card`, `--shadow-pop`, `--shadow-modal`).
  - Type scale: 25 / 18 / 17 / 15 / 14 / 13 / 12px with Tailwind names, and when to use 400 / 700 / 900.
  - The shared components (buttons, inputs, pill, card, hint, empty, banner, `<Modal>`, menus, chat pieces, icons).
  - States (hover, focus, picked, disabled, loading, done), layout rules (padding, max widths, only the overflowing
    list scrolls, works at 1024px), and how to check a UI change.
  Show me the draft before the code changes start.
- [x] **Point `CLAUDE.md` at it.** A short "Designing UI" section: read `DESIGN.md` before designing or changing any
  UI, follow it, and add to it in the same change when something isn't covered.

- [x] **Audit first, then fix.** Go through every screen and component and write `docs/design-audit.md`: each
  hard-coded colour, size, radius and shadow, each inline style, and each class or component used only once, with
  the file and line and what it should become (a token, a shared class, a variant, or "keep: runtime value").
  Group it by screen. Show me the list before changing code, and flag anything where merging would change the look.
- [x] **Tokens.** Add the new tokens from `DESIGN.md` to `:root` (colours, radius, shadow). Replace every raw hex
  in CSS and TSX with a token. Values that are really the same colour a shade apart (`#EDEDED`, `#EEEDEE`,
  `#EDEBED`, `#EFEFEF`) become one token.
- [x] **Type scale.** Add `text-title`, `text-heading`, `text-lead`, `text-ui`, `text-2xs` to the `@theme` block
  in `index.css`. Replace the `text-[Npx]` one-offs. Sizes off the scale move to the nearest step.
- [x] **Inline styles.** Replace inline styles used for looks with classes (`style={{ color: 'var(--ink-muted)' }}`
  → a `.muted` class or `text-[--ink-muted]`). Keep the ones that hold runtime values, and list them in the audit.
- [x] **`<Modal>` component.** One component for the backdrop, the box, the title row with a close button, Esc and
  backdrop click to close, and focus kept inside. Move all 9 modals onto it (Details, Team, Profile, Members, New
  agent, New channel, Add workspace, Workspace settings, Changes).
- [x] **One `.pill`.** Merge the pill and tag classes into `.pill` with tone variants (`accent`, `success`,
  `danger`, `dark`, `square`).
- [x] **One `.card`.** Merge the card classes into `.card` / `.card.pickable` with hover, picked and focus states.
  Page classes keep only what's really theirs (sizes, layout inside).
- [x] **One `.hint` and one `.empty`.** Merge the message boxes.
- [x] **Buttons.** Check the 36 buttons styled with Tailwind only. The ones that look like buttons use `.btn` /
  `.icon-btn` / `.link-btn`. Add a `.btn.ghost` if several need a borderless button.
- [x] **PM question card.** Restyle `.ask-card` to match the new question card (`.qc`): no yellow.
- [x] **Icons.** Move the `react-icons` uses into `Icon.tsx` (draw the same shapes in our line style, filled
  variants where the rail needs them) and drop the `react-icons` package.
- [x] **Remove dead CSS.** Delete classes no component uses any more.
- [x] **Keep it from drifting.** A test (`web/test/design.test.ts`) that fails when a hex colour appears outside
  `:root`, or a `text-[Npx]` appears in a component. A short allowlist covers the real exceptions (the provider
  logos, the user's own colours).
- [x] **Update `DESIGN.md`** at the end so the component list matches what was built.
- [x] **Check.** Screenshot every screen before starting (Welcome, a DM, a channel with a question and an approval,
  Agents page, agent page, Task board and list, task detail, Activity, every modal, the import list, the sidebar
  menus) at 1024px and 1600px wide. Take the same shots after and compare them side by side. Use every modal with
  the keyboard only. `npx tsc` and all web tests pass.

Assumptions (say if any is wrong):
- Tailwind stays for layout. We don't move layout into CSS classes.
- Small shifts (a 9px radius becoming 8px, a 14px text becoming 15px) are fine without asking one by one; bigger
  visible changes are listed in the audit for you to approve.
- No dark mode in this stage. The tokens make it possible later.
- The purple frame (rail, sidebar, top bar) keeps its own `--sb-*` tokens.

Notes (2026-09-27):
- Greys are two sets, neutral (10 steps) and purple (8), with role tokens (`--ink`, `--line`, `--surface-*`) on top;
  35 greys became 18. Tailwind colour utilities come from the tokens (`text-ink-muted`, `border-line`, `bg-surface-muted`).
- Visible changes: 6px corners are 8px; near-copies of a grey or tint became one; off-scale sizes moved (welcome title
  29 → 25, modal titles 23 → 25, template and team titles 22 → 18, task title 21 → 18, badges 10/11 → 12); rows that
  used `text-[13px]`/`text-[15px]` now take the scale's tighter line height; header chips, tags and status pills are one
  `.pill`; the PM's question card is white with a blue "Waiting for you" pill; the picked-card blue is #EEF3FF; the
  import source cards get the hover shadow; real Lato italic; rail and task-view icons redrawn in `Icon.tsx`.
- Fixed on the way: the agent page's sections were centred (a second `.agent-card` rule), which also hid the cost
  bars; they now show. New channel, Add workspace and Workspace settings now close on Esc.
- Every modal closes on a click on the backdrop; New agent asks first when the form has something typed, Details when
  it has unsaved changes.
- Before/after screenshots of 24 screens at 1024 and 1600px were compared; all 9 modals checked with the keyboard only
  (Tab stays inside, focus ring shows, Esc closes the top one).

## More engines (planned 2026-09-27)

### Stage 35: Gemini and Grok agents (Grok done; Gemini waits on sign-in)

Agents can run on Claude, Codex or Minds today. This stage adds **Gemini** (Google's Gemini CLI) and **Grok** (xAI's
Grok CLI). They work like Codex, not like Minds: a CLI on this laptop runs the turn in the agent's worktree, edits
files and runs commands, and the app streams what it does.

Install (both need Node 20+, and we have 22):

    npm install -g @google/gemini-cli     # `gemini`, v0.61.0 on 2026-09-27
    npm install -g @xai-official/grok     # `grok`, v1.0.41; a native binary, macOS arm64 is supported

- [x] **Try both CLIs first.** Grok: real lines saved in `server/test/fixtures/grok/` (text, tools with a failed
  command, resume, missing session, bad model, signed out, Stop); images work through `--prompt-json`.
  **Decision: headless mode, one runner per CLI** (`grokRunner.ts`, `geminiRunner.ts`, sharing `cliProcess.ts`), not
  ACP. Why: Grok's headless `streaming-json` already gives everything we show (text deltas, tool calls with diffs and
  exit codes, per-response usage, the session id); approvals are out of scope for this stage, so ACP's one advantage
  buys nothing yet; and Gemini's ACP couldn't be tried (not signed in). Worth another look when we want their
  approvals as our approval cards.
- [x] **One list of engines first.** `shared/src/engines.ts`: `ENGINES` holds each engine's label, provider, session
  prefix and facts (approvals, ask tool, orchestrate, Assistant, browser tools, $ cost, sandbox, network switch,
  billing, local files, install command). The `engine === 'codex'` checks now read those facts. Existing tests pass.
- [x] **Runners.** Both run in the worktree with the notes, team notes and the repo's `.git` reachable; map tools to
  our blocks (shell → Bash, edits → Edit/Write, read/grep/ls/web → their names); store `gemini:<id>` / `grok:<id>`
  and start over when the session is gone; Stop kills the CLI's whole process group; AGENT.md guard; tokens, no $.
  Persona: Grok `--rules` every turn; Gemini has no flag for it, so it opens the session's first message (never a
  GEMINI.md in the repo). A CLI that stops at a terminal prompt (a sign-in page, a y/n) is killed and the turn says why.
- [x] **Safety setting.** The same three levels as Codex. Grok: `--sandbox read-only`, workspace write =
  `--sandbox agent-slack` (a profile the app keeps in its own marked block of `~/.grok/sandbox.toml`, because Grok's
  `workspace` profile blocks commits from a worktree and writing notes), full access = no sandbox; always
  `--always-approve`, and its ask/plan-mode tools are turned off. Gemini: `--approval-mode plan` / `yolo --sandbox`
  (macOS seatbelt; `--include-directories` are writable) / `yolo`.
- [x] **Installed and signed in.** `enginesInfo()` probes `grok --version` + `grok models` (sign-in, models) and
  `gemini --version` + its settings, `.env` and saved login. `$GEMINI_BIN` / `$GROK_BIN`, then PATH. A missing or
  signed-out engine is greyed out with the reason (and the install command) in the tooltip.
- [x] **Questions.** Both use the QUESTION block (the engine table says they have no ask tool).
- [x] **UI.** Engine switch Claude / Codex / Gemini / Grok (+ Minds for a Mind), logos, labels, sandbox and model
  fields per engine, agent page ("Plan" cost), templates fall back to Claude.
- [x] **Import.** Both have agent files with Claude-style frontmatter: `~/.gemini/agents/*.md`, `~/.grok/agents/*.md`.
  Added as import sources.
- [x] **Tests.** `grokRunner.test.ts`, `geminiRunner.test.ts`, engine table and probes in `engines.test.ts`, import.
  Live check (Grok): a Grok DM edited `math.js`, ran it and committed; in a channel with a Claude agent both answered
  and Grok committed.

**Gemini: come back to this later** (parked 2026-09-27 at Derek's request)
- [ ] Get the Gemini CLI signed in on this laptop. Headless `gemini -p` failed three ways: the Google login is
  refused as the retired free tier ("no longer supported for Gemini Code Assist for individuals"); with Vertex AI
  in `~/.gemini/.env` it asked for a browser sign-in (no `gcloud auth application-default login` yet); back on the
  Google login: "You do not have a valid license of this product" (the account has no Code Assist licence). Needs
  the licensed account/project, or a `GEMINI_API_KEY`. Check with `gemini -p "say hi" --skip-trust`.
- [ ] Capture real Gemini lines and replace the fixtures in `server/test/fixtures/gemini/` that were written from
  the CLI's source (see its README); fix `geminiRunner.ts` where they differ.
- [ ] Check live: resume inside `--sandbox` (the seatbelt profile blocks writes to `~/.gemini`, where sessions are
  kept), `@path` images, the persona in the first message, plan mode for read-only.
- [ ] The probe counts a saved Google login as signed in, but only a real turn finds a missing licence: consider a
  cheap check, or showing the last sign-in error on the engine button.
- [ ] Live check: a Gemini DM that edits and runs something, and Gemini in the channel with Grok and Claude.

Not in this stage: orchestrating a channel or being the Assistant (stays Claude), browser and dev-server tools, and
routing their approvals into the app.

## Motion and colour polish (planned 2026-09-27)

### Stage 36: add motion to the whole app and give it a modern, polished colour set

Stage 34 made the styles consistent. They still feel flat and dated: plain greys, Slack's 2016 blue link colour and
green primary button, hard 1px borders everywhere, and almost no motion. On 2026-09-27 the CSS has 4 `@keyframes` and
5 `transition` rules; pages, modals, menus and popovers appear and vanish in one frame. This stage adds motion
everywhere it helps and moves the colours to a modern look with gradients, while keeping the stage 34 rules
(tokens only, shared classes, `DESIGN.md` first).

- [x] **Pick a direction first.** Picked **B, plum and teal** (2026-09-27), from `docs/design-directions.html`. Then: teal only for the primary button and Send; accent, picked and selected states are purple. Make one page (an Artifact or `docs/design-directions.html`) that shows 2–3 colour
  directions side by side, each applied to the same pieces: the purple frame, a DM with a tool call and an approval
  card, a primary and a plain button, a picked card, pills, a modal, a menu, the task board, Welcome. Each direction
  lists its tokens. Also show the motion on the same page (modal open/close, menu open, page switch, button press)
  so I can feel the timing. Show me before any code changes, and wait for my pick.
- [ ] **Update `DESIGN.md` first**, as the target for the rest of the stage:
  - New colour tokens for the chosen direction: accent, primary button, neutrals, surfaces, lines, success, danger,
    warn. Neutrals can be tinted (slightly cool or slightly purple) instead of pure grey.
  - Gradient tokens (`--grad-accent`, `--grad-primary`, `--grad-surface`, `--grad-brand`, …) and where each one may
    be used. Rules: gradients for brand surfaces, primary buttons, picked states, avatars, headers and empty states;
    not behind body text or inside dense lists. Text on a gradient passes AA contrast.
  - Shadows: softer, layered shadows to replace some hard borders (cards at rest, menus, modals).
  - A **Motion** section: duration tokens (`--dur-fast` ~120ms, `--dur-base` ~180ms, `--dur-slow` ~260ms), easing
    tokens (`--ease-out`, `--ease-in`, `--ease-spring`), what moves and how (enter / exit / hover / press / page
    switch / list add and remove), and `prefers-reduced-motion`: fades only, no movement.
- [x] **Colour tokens.** (B in `:root`; buttons, Send, sidebar item, `.seg`, picked cards, menus, empty states, bars and focus glow moved to it. Still to go through every screen.) Swap the token values in `:root` to the chosen direction and add the gradient tokens. Most
  of the change should come from the tokens alone; go through every screen after and fix what the token swap
  didn't cover (hover and picked states, pills, the question and approval cards, the task board columns, avatars
  placeholders, provider badges).
- [ ] **Gradients where they lift the look.** Primary buttons, the picked card and selected sidebar item, the rail
  and sidebar (refresh the existing `--app-grad` / `--rail-grad` / `--sb-grad`), page headers, the Welcome page,
  empty states, avatar placeholders, the Assistant card, progress and cost bars. Subtle, not everywhere.
- [ ] **Page transitions.** Switching between Chat, Task and Activity on the rail, opening the Agents page, an agent
  page, a task detail, and switching conversations: the new content fades and slides in a few px; the frame (rail,
  sidebar, top bar) stays still. Kanban ↔ list and tab switches inside modals cross-fade. No layout jump, and a fast
  click-through never leaves half-faded content.
- [ ] **Enter and exit for overlays.** `<Modal>`: backdrop fades, box scales from ~96% and fades, and plays it
  backwards on close (the modal stays mounted until the exit ends). Menus (`menu.tsx`), popovers (`.ws-menu`,
  `.mode-pop`, `.link-box`, `.emoji-picker`), dropdowns and selects, tooltips, banners and toasts: fade and move a
  few px from where they open. One shared helper (e.g. `usePresence` or a `<Presence>` wrapper) handles "keep
  mounted until the exit animation ends" for all of them.
- [ ] **Micro-interactions.** Buttons: hover lift or glow, press scales to ~98%. Icon buttons and rows: smooth hover
  fill. Cards: hover lift with shadow. Pills and badges: pop in when they appear (unread badge, "added"). Checkbox,
  switch and `.seg` toggle animate. Inputs: focus ring fades in. Tabs: the underline slides to the picked tab.
  Sidebar selected item: the highlight moves. Copy / done: the icon swaps to a check with a short pop.
- [ ] **Chat motion.** New messages and tool rows slide up and fade in; the thinking / typing bubble breathes; the
  approval and question cards appear with a small pop; the highlight flash on a linked message eases out. Messages
  loaded from history don't animate, only new ones.
- [ ] **Lists.** Tasks moving between board columns, rows added or removed (sidebar channels, agents, activity
  items) fade and collapse instead of jumping. Keep it cheap on long lists.
- [ ] **Performance.** Animate only `opacity` and `transform` (no animating height, width or box-shadow on big
  lists). No motion library unless CSS plus the small presence helper can't do something; if one is needed, say
  which and why before adding it.
- [ ] **Keep it from drifting.** Extend `web/test/design.test.ts`: fails on a raw duration or easing in a
  `transition` / `animation` outside `:root` (use the tokens), and on a raw gradient outside `:root`.
- [ ] **Update `DESIGN.md`** at the end so the tokens, gradients and motion rules match what was built.
- [ ] **Check.** Screenshot every screen before and after (the same list as stage 34) at 1024px and 1600px and
  compare side by side. Record short clips (or a GIF) of: rail page switches, a modal open/close, a menu, a new
  message arriving, a task moving columns. Turn on "reduce motion" in macOS and check nothing slides. Check contrast
  of text on every gradient. Keyboard-only pass on every modal and menu (focus still lands right while animating).
  `npx tsc` and all web tests pass.

Assumptions (say if any is wrong):
- The app stays recognisably ours: the purple frame stays purple (refreshed, not replaced). The blue accent and the
  green primary button can change if the chosen direction wants it.
- CSS transitions and keyframes plus one small presence helper; no Framer Motion / `motion` package by default.
- Motion is quick and quiet (mostly 120–260ms). Nothing loops except the thinking bubble and loading shimmers.
- No dark mode in this stage, but the new tokens are set up so a dark set can be added later.
- Colour changes are bigger than stage 34's, so I pick the direction up front instead of approving changes one by one.

## Sidebar reordering (planned 2026-09-28)

### Stage 37: drag-to-reorder the sidebar, and Enter in a list sends

Today channels and DMs list in creation order with no way to change it. This stage adds drag-to-reorder for the
"Channels" and "My Agents" sidebar sections, synced between your two laptops like everything else (agreed
2026-09-28: synced, not a local-only preference; the Assistant stays pinned first; Task channels stay in creation
order for now).

- [x] **`position` field.** (Migration is `004_conversation_position.sql`: 003 was taken by starred channels. The helpers `sidebarColumn` / `sidebarColumnOf` are in `shared`, so client and server agree on what a section is; starred channels are their own section.) Add `position: number` to `Conversation` (`shared/src/index.ts`), reusing the
  `positionBetween` / `positionAt` fractional-ordering helpers already built for the task board. A migration
  (`server/migrations/003_conversation_position.sql`) adds the column and backfills it from `created_at`.
- [x] **Server.** `Db` gets a `placeAt` / `column` helper shaped like `TaskStore`'s (a workspace's own channels, its
  task channels, and every DM but the Assistant are each their own "column"; a gap renumbers itself the same way
  tasks already do). New conversations are placed at the end of their column. `POST /api/conversations/:id/move`
  with `{ index }` moves a channel or DM; refused for the Assistant's DM.
- [x] **Client.** `api.ts` + `store.ts` get a `moveConversation` action with an optimistic local reorder (same shape
  as `tasks.ts`'s `move`), so a row snaps into place immediately and reconciles with the server's answer.
- [x] **Sidebar drag-and-drop.** Native HTML5 drag events on the Channels and My Agents rows, the same mechanism as
  the task board's Kanban cards (draggable rows, a drop-line indicator) — no new library. The Assistant's row is not
  draggable and nothing can drop above it.
- [x] **Scope.** Reordering is mouse-only for now (like the task board). Task channels are not draggable and keep
  today's creation order.
- [x] **`DESIGN.md`.** (`.drop-line.on-dark`, white, in the Shared pieces table.) Document the drop-line look: the task board's `.drop-line` uses `--accent`, which won't show
  on the sidebar's dark purple background, so the sidebar gets a lighter variant.
- [x] **Tests.** (`addableAgents` in `web/test/stage37.test.ts`. Live: the row opens the picker; I didn't add an agent to a real channel.) (In `web/test/composer.test.ts`: bullets and numbers, empty item, nested list.) (`server/test/stage37.test.ts`, `web/test/stage37.test.ts`. Live: dragged vanc above Reviewer, reloaded, order stuck; then put it back.) Server: position assignment on create and move, the too-small-gap renumbering, the Assistant-move
  refusal, a workspace's channels never mixing order with another workspace's. Live check: drag a channel and a DM
  to a new spot, reload, and confirm the order stuck.

Also in this stage: the composer's Enter key inside a bullet or numbered list (requested 2026-09-28). Today, inside
a list, Enter adds a new item and only Cmd+Enter sends (`inList` in `web/src/editor.ts`'s `Enter` handler falls
through to Tiptap's default `splitListItem`; `Shift-Enter` there does `setHardBreak`, a line inside the same item).
This flips it to match plain paragraphs: Enter always sends, Shift+Enter makes the new line.

- [x] **Enter sends from a list too.** Drop the `inList(editor)` case from the `Enter` handler in `composerKeys()`
  (`web/src/editor.ts`), so Enter submits the message from inside a bullet or numbered list exactly as it does
  outside one. `Mod-Enter` keeps working everywhere as today.
- [x] **Shift+Enter makes the new bullet/line.** (Empty item: `splitListItem` gives up there, so it falls back to `liftListItem`, which leaves the list.) In list, `Shift-Enter` moves from `setHardBreak()` (today: a soft
  line break inside the same item) to `splitListItem('listItem')` (a new item) — so it does inside a list what plain
  Enter did before this change. Check the empty-item case: Tiptap's default `splitListItem` also lifts out of the
  list when pressed on an empty item (the old way to leave a list); confirm Shift+Enter on an empty bullet still
  exits the list, the same way Enter on an empty blockquote line already steps out of the quote just above this in
  the same handler.
- [x] **Code blocks are unchanged.** This is about lists only; Enter inside a code block still adds a line
  (`inCode` keeps its own branch), matching the assumption that already held for lists before this change.
- [x] **Tests.** Extend the Composer formatting stage's Enter/Shift+Enter tests in `web/test` for: Enter inside a
  bullet and a numbered list sends the message; Shift+Enter inside a list adds a new item, not a soft line break;
  Shift+Enter on an empty list item exits the list; typing `- ` / `1. ` still turns into a list as today. Live
  check: type a few bullets, press Enter mid-list and confirm it sends, then redo it with Shift+Enter to add a
  bullet instead.

Also in this stage: an "Add agents" button in the Members modal (requested 2026-09-28), like Slack's "Add people or
agents" row at the top of its Members panel. Today `MembersModal.tsx` (opened from the header's member-count
button, channels only) is read-only, as stage 15 originally scoped it; adding and removing an agent only exists in
Details' Members tab (`MembersEditor.tsx`, stage 17), which has its own picker (`<select>` of agents not yet in the
channel + Add) and Remove buttons, and handles the orchestrator-leaving case (pick an heir, or turn orchestration
off).

- [x] **Add button in the Members modal.** (`AddAgentPicker.tsx`, used by the modal and `MembersEditor.tsx`.) An "Add agents" row or button at the top of `MembersModal.tsx`'s list
  (matching Slack's placement in the screenshot), opening the same add-agent picker `MembersEditor.tsx` already has
  — pull that picker (and the `addMember` call from `store.ts`, which posts the "X added Y to the channel." note) out
  of `MembersEditor.tsx` into a piece both components use, rather than duplicating the `<select>` + Add button and
  its error handling.
- [x] **Remove moves into the Members modal too** (Derek, 2026-09-28). Each member has a `⋯` with View details and
  Remove from channel (red); the orchestrator-heir question shows inside the modal. Details no longer has a members
  section: it shows a "Manage members (n)" row that opens the Members modal (its open state moved to the store,
  `membersFor` / `openMembers`). `MembersEditor.tsx` is gone.
- [x] **Members modal polish** (Derek, 2026-09-28): purple "Add agents"; a solid purple Orchestrator pill; "Add agents"
  turns into a search that lists every matching agent, added ones dimmed with a disabled "✓ Added", the rest with
  "+ Add" (`searchAgents` in `web/src/members.ts`; `AddAgentPicker.tsx` is gone).
- [x] **Details modal styled like Slack's** (Derek, 2026-09-28): grey body, each section in a white card
  (`.details-card`), the action rows in one `.rows` card. In `DESIGN.md`.
## Live replies and progress updates (planned 2026-09-28)

### Stage 38: a live reply keeps its time and place, and agents stop thinking aloud (done)

A live turn's time used to be "now" on every render, so it crept forward while the agent worked, and a message sent
mid-turn showed above the reply still being written. Now the live row is timed and placed by when the turn started
(`startedAt` on `turn.started` and `LiveTurn`; `groupMessages` in `web/src/format.ts`).

- [x] **The saved reply stays put too** (Derek, 2026-09-28: a message sent mid-turn jumped back up under his first one
  when the reply was saved). An agent's reply is now dated when its turn started (`createdAt` on `insertMessage`, from
  `turns.ts`), and the chat sorts messages by time (seq breaks ties), so the reply keeps the spot it had while live.
  Stored order (seq) is unchanged, so agents still read the transcript in the order things were saved.
- [x] **A reply is split around a message sent while it was written** (Derek, 2026-09-28: keep the real order). The
  server stamps each block with when it arrived (`at`, in `turns.ts`, kept in the saved reply). The chat cuts an agent's
  reply at each user message sent between its start and its last block: the work done before stays above the message,
  the rest (the answer) shows below it, then the queued turn answers the new message. Tool results go with every piece;
  only the last piece shows the cost; later pieces keep the message's id for its menu. Replies saved before blocks had
  times are never split. Live: in the vanc DM, "Ran 1 command" stayed above the mid-turn question and the answer came below.
- [x] **You can send in a DM while the agent works** (Derek, 2026-09-28). The DM lock is gone (server 409 and the
  composer's "Wait for X to finish…"); a message sent mid-turn queues and the agent answers it next, like a channel.
  Live: sent a second question mid-turn in the Reviewer DM; the first reply stayed above it and the second came after.

- [x] **Tests.** (`web/test/format.test.ts`, "keeps a live turn in place". Live: the reply kept 15:35 through a turn of a minute or more; a DM's message box is locked while the agent runs, so the mid-turn message is covered by the unit test only.) Unit tests for `groupMessages` in `web/test`: a live turn's time stays the same over several calls
  a few minutes apart; a user message posted after a live turn started lands after it, in a new group with its own
  time; two user messages with no agent turn between them still group as today. Live check: send a message to an
  agent with a long task, wait a few minutes and confirm the reply's time stays put, then send a second message
  and confirm it shows at the bottom with its own time.

Agents stop thinking aloud in the chat (requested 2026-09-28). Today every bit of text an agent
writes between tool calls shows as a paragraph in the channel ("Now let me look at where the primary Equip button
is rendered…", "That DESIGN.md instruction is from…"). Derek wants short, structured updates instead:
1. A short, natural confirmation that it understood (worded differently each time, never a stock "Got it") plus
   what it will do (a short list of steps for a big job).
2. After each step, one line saying what was done.
3. A final summary when everything is done.

Why prompting alone isn't enough: Claude Code (and Codex) narrate between tool calls out of habit, and a prompt rule
only reduces that. So this has two parts: the prompt asks for the right shape, and the app folds away whatever
narration still slips through. Nothing is deleted; it's one click away.

- [x] **Prompt: a "# Progress updates" section** (`progressLines` in `prompt.ts`. Not for Minds, which never use tools here.) in `buildPersonaAppend` (`server/src/prompt.ts`), for every engine:
  start with a one-line confirmation in its own words, natural and varied, that fits the request and the agent's
  persona (no stock opener like "Got it" every time), then the plan (numbered steps if more than one); after each
  step, one line saying what's done; end with a short summary of what changed and anything for the user (@name) to check. No commentary
  between tool calls. Discuss mode and plain questions are unchanged: a normal answer is still just the answer.
- [x] **A `post_update` tool for Claude agents.** (`server/src/updateTool.ts`, engine flag `updateTool`. It's `alwaysLoad`: with the user's own MCP servers, Claude Code otherwise defers it behind tool search and agents skip it. The runner turns each call into an `update` block and drops its result; update text is part of the message's text. Left out of no-tools turns.) An MCP tool shaped like the ask-a-question tool (stage 32, the
  engines with `askTool: true`): `post_update({ text, kind: 'plan' | 'done' })`. It gives each update a block type
  of its own (`{ type: 'update'; kind; text }` in `MessageBlock`), so the app knows for sure which text is an update
  and which is narration. Codex/Gemini/Grok have no tools, so they get the prompt rule only, and the fold below
  treats their first and last text as the updates.
- [x] **Fold the narration (web).** (The tools row's head says "Show details" on hover; text before the first call stays visible too, as the confirmation.) In `messageParts` (`web/src/format.ts`), a working turn shows: update blocks
  (the plan as a list, "done" lines with a check), the turn's final text (the summary), and the tool rows. Any other
  text between tool calls goes into the existing collapsed "Read 1 file, ran 3 commands" row, which gets a
  "Show details" expander showing the tool calls and the folded text in order. This applies to live and saved
  messages alike.
- [x] **`DESIGN.md`.** (Progress updates row in Shared pieces.) Document the update line (check icon + one line), the plan list, and the folded-details row.
- [x] **Tests.** (`server/test/stage38.test.ts`, `web/test/format.test.ts`. Live: Reviewer posted a plan update, a "done" line and a summary; the Assistant's older resumed session still saw the tool as deferred and wrote plain text.) Prompt test: the section is present for every engine. `messageParts` tests: narration between tool
  calls is folded into the tools row, update blocks and the final text stay visible, a turn with no tool calls (a
  plain answer) shows all its text as today. Live check: give an agent a multi-step job and confirm the channel shows
  the plan, one "done" line per step and a summary, with the thinking aloud behind "Show details".

Assumptions (say if any is wrong):
- Saved messages keep today's `seq` order in the database and today's 5-minute grouping; the chat shows them by time.
- A finished reply is placed by when its turn started, where it showed while live (changed 2026-09-28 at Derek's request).
- Folded narration stays in the saved message (expandable), not deleted.
- Messages saved before this stage get the same fold, since it's done when the message is drawn.

## Admin, tasks and channels (planned 2026-09-29)

### Stage 39: one admin runs every channel, and each work task is its own channel (done)

Too many overlapping terms today (the Assistant, "Admin", the PM, the orchestrator and the "Project Manager" template), and
channels and tasks drift apart: four ways to create a channel with different rules, no archive, and task channels
piling up after Done. Decided with Derek on 2026-09-29.

**The admin: one agent that sets up the app and runs every channel**
- [x] **Admin is a badge, not a fixed agent.** Right-click any agent → **Set as admin** (agent menu in `menus.ts`).
  Exactly one agent holds it, always: the badge moves but can't be removed. The admin can't be deleted or put on
  vacation until the badge moves to someone else. Claude agents only (app tools need Claude); for others the menu item
  is greyed out with the reason.
- [x] **Warn before making a writing agent admin.** If the agent can normally edit files or run Bash, confirm first:
  "The admin only reads in channels; it won't do hands-on work there." It keeps its normal permissions in its DM.
- [x] **The admin is in every channel and is always its orchestrator.** It joins every new channel automatically and
  can't be removed; the members list shows it as "Admin · Orchestrator" with no Remove button. The orchestrator
  picker goes away (new channel modal, Details, `MembersModal`), along with the "must stay on Claude to orchestrate"
  checks, the heir-on-removal step, and "no orchestrator → router" for channels. The word "Orchestrator" stays in the UI.
- [x] **Read-only in channels, full setup only in your DM.** In a channel the admin runs read-only (no Edit/Write/Bash)
  and gets only channel-level app tools: add or remove members, create a task. Workspaces, agents and settings can only
  be changed from your DM with it. It uses its own model everywhere.
- [x] **Moving the badge.** The old admin leaves every channel (its past messages stay), and the new admin joins every
  channel and takes over as orchestrator. The app tools and app guide (`prompt.ts`) follow the badge, not
  `ASSISTANT_ID`.
- [x] **Upgrade.** The badge goes to the built-in PM ("oscary"), which switches from Haiku to Sonnet. The Assistant
  becomes a normal agent (deletable, can join channels). The PM loses its special status as a separate thing: it's
  special only while it holds the badge. The "Project Manager" template stays as it is.
- [x] **Staffing uses the proper tools.** The admin adds agents to a task channel through the add-member tool and its
  checks, not `db.addMember` directly (today the PM can pull the Assistant into a task channel, `orchestrator.ts:484`).
  Every agent it adds is announced in the channel ("added @QA Reviewer").
- [x] **Discussion channels:** the admin stays silent during the rounds and posts a wrap-up at the end (as today).
- [x] **Members list shows you** as "Derek (You)" (your profile name).

**Channels: one way to create them**
- [x] **A new channel needs at least 1 agent besides the admin.** Task channels are the exception: they start with just
  the admin, which picks the team when the task starts.
- [x] **One server function creates every channel**: the new channel modal, team packs, the admin's `create_channel` /
  `use_team`, and task channels all go through it, with the same rules (admin added, branch handling, minimum members).

**Tasks and channels mirror each other 1:1 for work**
- [x] **Every work channel has a card, and every card has a channel.** Channels without a card are for discussion only
  (Discuss, no branch). Creating a work channel creates its card; a task's channel is still created when the card
  first moves to In progress, and the admin picks the team then (same as today).
- [x] **One object, two views.** Archive, unarchive, delete and rename do the same thing to both, whichever side you
  start from. Renaming keeps the branch name.
- [x] **Archive.** Stops any running agents (after a confirm), makes the channel read-only, and moves it out of the
  sidebar into an "Archived" list. The worktree is removed only if the branch is merged; unmerged work keeps its
  worktree, with a warning. The git branch is never deleted. Posting in an archived channel is blocked, with an
  "Unarchive to reply" button.
- [x] **Unarchive** brings both back; the card returns to its old column, and the worktree is recreated when next needed.
- [x] **Delete** removes both, with a warning when the branch has unmerged work.
- [x] **Done keeps the channel open** so you can ask follow-ups. Reopening (Done → In progress) uses the same channel and
  branch; if the branch is gone, it starts fresh from the base branch.
- [x] **"Make this a task"** in a discussion channel creates the card and a branch in the same channel.
- [x] **Assignee becomes the channel's members** on the card. "Assigned to you" becomes a "Waiting on you" flag.
- [x] **Existing work channels without a card** each get an In progress card on their current branch.

**Cleanup reminder instead of auto-archive**
- [x] **When:** a channel's task is Done and nobody (you or agents) has posted in it for **30 days** (fixed, no setting).
  Checked when the server starts, then once a day. Discussion channels are never included.
- [x] **What:** one bundled message from the admin in your DM, plus an Activity item linking to it: "You have 3
  inactive channels. Want to clean them up?" with **[Clean up all]** and **[Take a look]**. No decline or close button;
  you can ignore it.
- [x] **One message, kept up to date.** New inactive channels update the same message's count instead of posting again.
  A channel drops out if someone posts in it or its task is reopened.
- [x] **Clean up all** archives each one (rules above), then the message reads "Cleaned up 3 channels · Undo". Channels
  with unmerged work are archived but keep their worktree, and the message names them.
- [x] **Take a look** opens a list: each channel's name, last activity and merged / not merged, each with its own
  Clean up button.
- [x] **Two laptops:** the check runs on whichever laptop is open; there's only one reminder message, so no duplicates.

**Fixes along the way**
- [x] The Tasks page and the app guide say the PM adds tasks (`TaskPage.tsx:26`, `prompt.ts:43-44`); it can't. Reword
  for the admin, which can.
- [x] Copy that uses "PM" to mean the orchestrator (`Welcome.tsx:66`, `onboarding.ts:30,60`, `ActivityPage.tsx:120`)
  says "admin" or "orchestrator" instead.

- [x] **`DESIGN.md`.** The "Set as admin" menu item and warning, the "Admin · Orchestrator" member row, "(You)", the
  archived state and Archived list, the cleanup reminder message with its two buttons, and the Take a look list.
- [x] **Tests.** Badge: always exactly one, moves with channel membership, can't delete or put the admin on vacation,
  Claude only. Channel creation: every path adds the admin and needs 1+ agents (task channels exempt). Admin in a
  channel is read-only with channel tools only. Archive / unarchive / delete / rename from either side. Cleanup: 30-day
  rule, Done only, one message updated in place, drops out on a new post or reopen. Live check: set a different agent as
  admin and watch it take over every channel; archive a Done task and see its channel leave the sidebar.

Assumptions (say if any is wrong):
- Channels are per workspace as today; a discussion channel still belongs to a workspace but has no branch.
- DMs are unchanged: no card, no admin, no archive reminder.
- The uncommitted new channel modal (no Work / Discuss switch, orchestrator section) gets reworked here: the
  orchestrator section goes, and the modal gets a choice between a work channel (creates a card) and a discussion.
- Agents made from the "Project Manager" template before this stay as they are.

Built on 2026-09-29. Where it differs from the plan above, or fills a gap:
- The sidebar's sections are Starred, Channels (work channels, which all have a card now), Discussions (no card) and
  My Agents; all of them drag. The old "Task channels" section is gone: every work channel is one.
- A discussion channel shows no branch and has no Branch field, but its agents still run in a `chat/<slug>` worktree
  (never main), as before. "Make this a task" keeps that branch.
- Staffing uses the same server function as the add_member tool (`addChannelMembers` in `channels.ts`, same checks and
  note), called by the orchestrator when the admin assigns someone new, not a tool call by the admin itself.
- The hidden router (`router.ts`) is deleted: every channel has the admin to route.
- The Assistant is no longer recreated on start. A fresh install starts with the PM as admin plus the three starters.
- Rename is a prompt from the channel menu (or the admin's `update_channel` tool); the task panel's title renames the
  channel too.
- Reopening a Done card (Done → In progress) sends the admin a new brief in the same channel.
- The admin's post_message is a `relay` message: agents (and the admin itself) read it as the user's.

## Plan mode (planned 2026-09-30)

### Stage 40: Plan mode in the composer, like Claude Code (done)

Work and Discuss get a third mode, **Plan**. Like Claude Code's plan mode: the agent reads but doesn't change
anything, asks you about whatever is unclear (the question card from stage 32), then shows a plan. You approve it
or send it back. Approving auto-accepts edits by default. Decided with Derek on 2026-09-30.

- [x] **Where.** Work channels: the composer's mode menu gets Work / Discuss / Plan. DMs get the menu too, with
  Work / Plan. Discussion channels keep no menu (always Discuss). The mode is stored on the conversation as today
  (`ConversationMode` gains `'plan'`).
- [x] **Claude agents use the real plan mode.** A turn in Plan mode runs with the SDK's `permissionMode: 'plan'`. The
  agent writes its plan to `~/.claude/plans/*.md` and calls `ExitPlanMode`, which reaches `canUseTool` with
  `{ plan, planFilePath }` (checked with a real SDK turn). There the app shows the plan card and the turn waits.
  Writing the plan file never asks for approval, even when the agent has Edit/Write ask patterns.
- [x] **The plan card.** Pinned above the composer until answered, and also kept in the message list. The plan is
  rendered as markdown. Buttons: **Approve** (primary: auto-accept edits), **Approve, ask before edits** (only when
  the agents doing the work can ask for approval), and **Keep planning**, which opens a box for what to change.
  Once answered it collapses to one line ("Approved · auto-accept edits" / "Sent back: …"). It is an Activity item and a
  notification ("X has a plan for you"), and it counts as waiting on you, like questions.
- [x] **Approve.** The conversation switches to Work mode ("Plan approved. Switched to Work mode."). In a DM, a Claude
  agent carries on in the same turn: auto-accept lets its file edits skip ask patterns (AGENT.md edits still ask);
  "ask before edits" makes every Edit/Write ask on an approval card.
- [x] **Keep planning.** The agent gets your note as the tool's answer and keeps planning in the same turn, then shows
  a new plan. Stop cancels the card with the turn. After a restart, a waiting card shows "No longer waiting";
  answering it sends a message instead.
- [x] **Channels: the admin plans.** In Plan mode the admin (orchestrator) answers your message itself, read-only,
  on **Opus** for that turn, and assigns nobody. After you approve, the channel switches to Work and the admin
  gets a normal routing turn, on its own model, to assign agents to carry out the plan. "Auto-accept edits" / "ask
  before edits" applies to those agents' turns for that round.
- [x] **Other engines (Codex, Gemini, Grok, Minds) use a PLAN block.** They can't pause mid-turn. In Plan mode they
  are told not to change files, to ask in QUESTION blocks, and to finish with a `PLAN:` line followed by the plan.
  Codex runs read-only for that turn. The same card shows. Approve posts "Plan approved. Carry it out." (the DM
  switches to Work first); Keep planning posts your note, and the DM stays in Plan.
- [x] **The admin uses the Auto model by default.** The seeded PM and the old Haiku upgrade get `model: null` (Auto)
  instead of Sonnet. Plan turns switch it to Opus.
- [x] **`DESIGN.md`.** The Plan item in the mode menu, the DM mode menu and the plan card.
- [x] **Tests.** The plan block parses, and bad blocks fall back to plain text. `ExitPlanMode` approve / auto-accept /
  ask-before-edits / keep planning answers. Plan mode switches to Work on approval. The admin plans on Opus, then
  routes. Stop cancels the card. Live check: a Claude DM and a channel in Plan mode, with a question, a plan sent
  back once, then approved; screenshots of the menu and the card.

Built on 2026-09-30. Where it differs from the plan above, or fills a gap:
- Claude Code writes the plan to `~/.claude/plans/<name>.md` before calling `ExitPlanMode`. Agents that can't normally
  write (the built-in PM disallows Edit/Write) couldn't do that, so a planning turn lifts Write/Edit from the hard deny
  list, and the turn's policy (`TurnPolicy` in `permissions.ts`) allows only the plan file. After approval, an agent that
  couldn't write before still can't.
- In a channel, approving answers the admin's ExitPlanMode with "don't carry it out yourself". The app then posts
  "Plan approved. Carry it out." as your message, which starts the Work round. The admin routes it on its own model.
- A plan is an `ask` message with a `plan` block (`shared/src/plans.ts`), held by the same broker as questions. Its
  Activity kind is the new `plan` ("X has a plan for you").
- In Plan mode a channel message goes to the admin even when it @mentions agents.
- Live check on scratch data (a fresh install, so the admin was on Auto). DM with a Haiku Claude agent: the plan was sent
  back once, the revised plan approved, and the same turn wrote the file with no approval prompts. Channel: the admin
  asked two questions on a card, then showed a team plan naming Developer. On approval it assigned Developer (and pulled
  in QA Reviewer), who carried out the plan.
- Your own admin keeps the model it has now: only the seed and the old Haiku upgrade use Auto. Set it to Auto on its
  agent page if you want that.
- Not done: the PLAN block live with Codex, Gemini, Grok or Minds (covered by tests only).

## Later / ideas

Planned next (from the orchestrator design):
- [ ] Agent-to-agent messaging tools (an agent asking another a question mid-turn instead of via the transcript).
- [ ] The PM running a discussion when agents disagree in a Work round (stage 23 added Discuss mode, which the user switches on; the PM can't start one itself).


- [ ] Electron or Tauri wrapper.
- [ ] On hold (from stage 19): per-agent "light setup" option (`settingSources: []`) that skips inheriting the user's skills/MCP servers/permission rules to cut the ~$0.15–0.30 new-session cost.
- [ ] Global "stop everything" (the current Stop is per conversation; `TurnCoordinator.stopAll` only runs on shutdown).
- [x] Watch `data/agents/` and push `agents.changed` so a hand edit to AGENT.md shows in the sidebar without a reload. (stage 21)
- [ ] Import from a project's `.claude/agents/` too, and carry `tools` allowlists over as disallow rules for everything else.

Codex follow-ups (from stage 14):
- [ ] Per-agent reasoning effort for Codex agents.
- [ ] Keep a warm `codex app-server` to skip the ~1s process start per turn.
- [ ] Route Codex's own approval requests into the app (today the sandbox is the only guardrail).
- [ ] Live-verify the PM routing a channel task to a Codex agent, and `git push` failing cleanly with network off.
