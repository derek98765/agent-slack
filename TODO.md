# TODO

**Run of 2026-12-15:** stages 52 to 54 and 56 to 58, and the Codex fixes, are merged into `develop` (`2a408af`), not pushed. All 798 server tests pass. 10 web tests fail, as they did before the run (`themeContrast`, 8; `firstChat`, 2). Both laptops need this version before they sync again.

Open items first, in the order to pick them up: stage 52 (DMs first), then stages 57 and 58, the rest of 52, stage 56, stages 53 and 54, the follow-ups from finished stages, then the older open lists (stage 41 and 1 to 8). Finished stages come after them, newest first, kept for the notes that open rows link to. Older finished stages and their notes are in git history (up to `c959e00`).

## Stage 52: "Start as task" card

Planned with the owner on 2026-12-15. A chat answers one message at a time, so a long task there blocks it. When a request is real task work, the agent or the Manager suggests running it as its own task under Projects. Stages 53 and 54 build on this.

**Decided:**

- **Where it applies:** every agent's DM, the Manager's DM, planning channels, and work channels. Minds are left out at first.
- **Shared rule:** added in code (`server/src/prompt.ts`), not to each `AGENT.md`. The agent judges the intent itself.
- **Just do it:** questions, explanations, reviews and small quick edits. When unsure, do it.
- **Suggest a task:** work that changes a project and takes several steps. It isn't started; the reply ends with a `TASK: <title>` block and a brief that stands alone, since the new channel hasn't read this chat.
- **The card:** the app reads the block and draws the card, like `QUESTION` and `PLAN` blocks, so it works on every engine.
- **Planning channels:** the card replaces the Manager opening a work channel without asking.
- **Manager DM:** starting the task opens the channel, and the Manager picks the team.
- **Work channel, related request** (a fix or follow-up): the Manager says it has queued it, then does it after the current work. For example: "Got it, that's part of this work. I've queued it and will get on it once the current step is done."
- **Work channel, unrelated request:** the card shows **Start as new task** (recommended) or **Queue it here**. A message that `@mentions` an agent skips the Manager, so work channel agents follow the same rule.

**From reading the code:**

- A new message waits for the running agents, including the Manager's reply to it (`enqueueWave` in `orchestrator.ts`). The Manager needs to read new messages right away, alongside the working agent, or the queue message and the card arrive too late.
- A `work` channel from `createChannel` already makes its task card and includes the Manager. For another agent's DM, the brief must `@mention` that agent.
- Don't use `TaskFlow.start` for a DM agent's task: it has the Manager pick the agents.

**The card's buttons** (decided 2026-12-15):

- **Start as task,** and from stage 53, **Add to TODO**.
- **Do it here:** a text link under the buttons, in agents' DMs only. The agent does the work in that chat and doesn't suggest a task for it again. Not in the Manager's DM (it can't edit files) or in planning channels.
- **Tip in agents' DMs:** "Start it as a task and we can keep planning here while it runs. If I do it here, this chat has to wait until I'm done." Shown until the user has used **Start as task** once.
- **One tip per card.** Stage 53's TODO tip waits until this one has stopped showing.

In the order to build. DMs come first; the owner dropped the trial with the dev on 2026-12-15, so the rest follows straight on:

| Status | Task | Solution |
| --- | --- | --- |
| Done | **Shared rule.** DM turns of every agent, the Manager included, get the rule above. | |
| Done | **The card.** Parse the `TASK:` block and show the card. Check `DESIGN.md` and add the card to it. | |
| Done | **Start as task.** Creates a work channel in the chat's project with the right agents, posts the brief, starts the work and links it from the chat. With No project, the card asks for one first. | |
| Done | **Do it here,** and the tip, in agents' DMs. | |
| Done | **Report back.** When a task started from a chat finishes, a short result is posted in that chat with a link to the channel. A failed or stopped run says so. | |
| Done | **Review and merge.** The result has **Review changes** and **Merge** buttons, then offers Archive. A project without git has no Merge button. | |
| Done | **Check the DM version live** with a Claude agent, the Manager and one other engine: a question gets no card, a feature request does, each button works, and the result comes back. | |
| Done | **Planning channels.** The Manager shows the card instead of opening work on its own. | |
| Done | **Work channels.** The Manager reads new messages while agents work, answers related ones with the queue message and shows the card for unrelated ones. | |
| Done | **Check live** in a planning channel and a work channel: the card, the queue message and both buttons. | |

#### Stage 52 build notes

DM version on `develop-2nd`: `0bb5c94`, `76c6eb2`, `ceab6d5`. QA round 1 (2026-12-15, default theme, 1440px): the rule, the card, Start as task, and Review and merge passed. Sent back: a failed Claude run was reported as Done, "Try again" after a failed Do it here started a task, and the card said Working while the task waited for an answer. Fixed in `1bc29a0`; everything passed in round 2, after 1 revision. A new "Waiting for you" state covers the third one.

Planning and work channels: `4723a45`, `a63b5a6`. Checked live on 2026-12-15: the planning card, a related message queued, an unrelated one carded, and **Queue it here** (a double click queued it once, built after the current work). When nobody is working, the Manager just takes an unrelated request, with no card. Stop all drops queued requests and says so; an app restart loses them.

Notes for the owner, not fixed:

- If an agent hits an API error and the Manager then posts a wrap-up, the result shows a green Done with the Manager's text. Stage 57's wrap-up should say it isn't done.
- A reminder of about 100 words goes with every DM message, because agents ignored the rule without it.
- One report per started task: if a failed or stopped task is finished later in its channel, the chat isn't told.
- Small edits made in a DM stay uncommitted on `chat/<agent>`, so a task started next doesn't have them.
- The raw `TASK:` text shows for about 3 seconds on Claude before it becomes the card.
- File links written by Codex in a result (`[list.md](list.md)`) probably open an app address, not the file; chat messages do the same.

## Stage 57: Agents reply like a colleague

Asked by the owner on 2026-12-15, approved the same day. When given a task, an agent should show it understood what the user wants and is getting on with it, in a human tone, not like a system message. The rules are in code (`progressLines` in `server/src/prompt.ts`), not in each `AGENT.md`.

**Decided:**

- **First reply:** two or three full sentences in the first person: what the user wants, how the agent will do it, and what it starts with. "Got it" is fine, just not every time (today it's banned).
- **No technical details in it:** no file names, branches, commands or tool names, unless the user brought them up.
- **Numbered steps only for big jobs,** after the sentences.
- **Good and bad examples** in the rules, for a small fix, a big task and an unclear request.
- **Progress updates and the final summary** in the same style: what changed for the user first, technical details below.
- **The Manager** tells the user who is doing what before it assigns the work.
- **Several short messages,** like a person in a chat, instead of one message with a long paragraph.
- Each agent's own tone, length and language settings still apply on top.

Example: "Got it, you want a landing page that gets collectors to join the waitlist." / "I'll work out the layout and look first, then write it up so chrisw can build it." / "I'm starting with the top section, since that's what people see first."

| Status | Task | Solution |
| --- | --- | --- |
| Done | **Human tone.** Rewrite the rules as above, for every engine, with a matching short version for Minds. Compare replies to the same few requests before and after, on Claude and Codex. | |
| Done | **Several short messages.** A conversational reply shows as separate short messages. Code, lists, tables, cards and reports stay whole, and one reply still makes one notification. | |
| Done | **The Manager always wraps up.** After agents did work in a work channel, the Manager ends with a short wrap-up in the same tone: what's done, what isn't and why, and what it needs from the user. If it stays silent (`DONE`) after real work, the app asks it once for the wrap-up. Quick questions get none, and a run in parallel lanes keeps its own report. Today it's only told to say when a review passed or failed (`reviewLoop` in `server/src/routing.ts`). | |

#### Stage 57 build notes

On `develop-2nd`: `38d139e`, `e83706b`, `68e3146`. QA round 1 (2026-12-15): short messages passed. Sent back: the Manager wrapped up twice, the first reply ignored the agent's language setting, the Manager opened every assignment with the example's wording, and one reply could show 8 short messages in a row. Fixed in `35bd027` (round 1). The re-check passed the tone, language and message limit; sent back for round 2: a second look one agent asks another for can be dropped while the Manager says it is coming. Fixed in `332bf4e`; everything passed in round 3, after 2 revisions.

For the owner to review:

- An agent's first reply now shows in channels; it was hidden for Claude agents before.
- No wrap-up after a direct `@mention` of an agent, or after Stop all.
- A message stops splitting after the 4th, after a paragraph over 400 characters, or at the first list, code block, table, quote or heading.
- The prompts are longer, mostly because of the examples.
- Codex often opens with "I'll…", and a haiku Manager sometimes names a branch or commit in its wrap-up.
- Rare gap: when the limit on agent replies cuts a round short, the wrap-up isn't told about a second look nobody started.

## Stage 58: The Manager shows a preview

Asked by the owner on 2026-12-15. Many users don't know what a dev server is. The Manager decides when there is something to look at, starts what is needed without being asked, and posts a preview the user can click.

**Decided by the owner:**

- The Manager decides when to start a server, even if the user didn't ask.
- It posts the localhost link, styled nicely, and the user clicks to open it.
- The wrap-up at the end shows what the user can open in the browser.
- Link or file: whichever looks better and is easier to open.

**Claude's defaults** (to review after):

- **Web pages are always a link,** also a plain HTML page with no dev server: the app serves its folder, so styles and images work. Documents, images and other files keep today's file cards.
- **One preview card:** a picture of the page, its name, the address (`localhost:5180`), its state (getting ready, running, stopped, failed) and one main button, **Open preview**, which opens a new browser tab. Up to 3 pages when the work changed several.
- **When:** once when there is a first version worth seeing, and again in the wrap-up. Never for work with nothing to see. The app checks the page really loads before the card says it's running.
- **Plain words:** "Here's your page" instead of "dev server started". A failure says what it means for the user, with technical details folded away.
- **How:** an app tool for the Manager (`server/src/appTool.ts`) on top of `DevServers`, so it works with the Manager on Claude and on Codex. The app runs the server, because the Manager is read-only in channels.

| Status | Task | Solution |
| --- | --- | --- |
| Done | **The Manager starts the preview by itself** when the work has something to see, from the channel's own branch folder. | |
| Done | **Preview card** with the picture, the state and **Open preview**. Add it to `DESIGN.md`. | |
| Done | **Links in the wrap-up** (stage 57), and in the result posted back to the chat a task was started from (stage 52). | |
| Done | **Keep previews working:** install missing packages first, reuse a running server and its port, **Start again** on a stopped one (also after the app restarts), **Stop** on the card, and stop it when the channel is archived. Replaces the known limit that dev servers have no Stop button. | |

#### Stage 58 build notes

On `develop-2nd`: `2f5cb58`, `1639eab`, and the port change after them (previews use 5280 and up, because AI Battle Commander is fixed on 5180). Light check on 2026-12-15 at the owner's request: the card, Open preview, Stop and Start again work, and hidden files are refused.

For the owner to review:

- **The app runs a project's `dev` script outside the agent's sandbox,** and an agent can edit that script. Claude agents could already do this; Codex agents now can too.
- One preview per channel. None in planning channels. Lane channels get theirs with the merged lanes' report.
- Not checked live: the card on a task's result, several pages, the failed state, installing packages with pnpm, yarn or bun, and a Manager on Codex.

## Stage 56: Home holds Chat and Work

Decided with the owner on 2026-12-15. It replaces stage 50's names (rail "Chat", switch "HQ | Projects").

**Decided:**

- **Rail:** "Chat" becomes **Home**. This renames the screen; it doesn't bring back the removed Home page.
- **Switch:** **Chat | Work**. Chat holds the direct messages; Work holds the projects and their channels.
- **HQ channels go,** existing ones included, with their history. No new ones can be made, and first run no longer creates HQ `#general`.
- **Channels always belong to a project.** A group discussion happens in a project; a new one can be created from just a name.
- **Mode:** **Work** becomes **Build**, so the modes read Build, Discuss, Plan. Only the label has to change.

Deleting the HQ channels also replaces the 2026-12-07 decision to keep the no-project `#general`.

In the order to build:

| Status | Task | Solution |
| --- | --- | --- |
| Done | **Stop making HQ channels:** first run, the Create menu, **Create a channel** ("No project") and the Manager's tools. | |
| Partial | **Delete the existing HQ channels** and their history, after a backup. Built and passed QA; the deletion itself waits for the owner's click in the Chat tab. Starred project channels and DMs stay. Check links from Activity, search and tasks. | |
| Done | **Rename** the rail to Home and the switch to Chat and Work, keeping the saved choice in this browser. | |
| Done | **Remove the "Direct messages" header** in the Chat tab: with no channels there, the list speaks for itself. **Create agent** stays as the button at the top of the list. When Starred has rows, a thin divider separates them from the rest. A list saved as closed shows open. | |
| Done | **Rename the Work mode to Build** everywhere people read it, and in what agents are told. | |
| Done | **Update `DESIGN.md`,** `README.md` and the tests. | |

#### Stage 56 build notes

On `develop-3rd`: `d6c513e`, `06c53f9`, `04e98da`, `0fd696a`, `d8b7d1c`, `07b9daa`, `480a248`. QA round 1 (2026-12-15) passed everything but `DESIGN.md`, which had two old names. Fixed in `55237b5` with the rare error cases in the deletion (1 revision, checked by reading the diff and running its tests).

For the owner to review:

- The Chat tab shows a notice while channels with no project exist. They are deleted only after you confirm there, with a backup in `data/backups/`.
- This laptop remembers the deleted channels, so a sync from the other laptop doesn't bring them back. A channel with a message that isn't in the backup stays.
- After the deletion, Starred is always empty: only channels with no project can be starred today. Starring project channels or DMs would be new work.
- Usage totals drop by what the deleted channels cost.

## Stage 53: TODO.md and the board

Planned with the owner on 2026-12-15. The owner keeps the TODO workflow from Claude Code and Codex. `TODO.md` is the only real list and the board is a view of it. Nobody has to type a command; the cards and buttons lead the way (typing still works).

**Decided:**

- **One source of truth:** the board reads the project's `TODO.md`. Moving or editing a card rewrites its row. Each row has a fixed ID, so its card stays linked when rows are reordered or merged.
- **One writer in the app:** only the Manager edits `TODO.md`, and it edits no other file. It follows the shared TODO format and can capture and clean up items.
- **Add to TODO:** the second button on the stage 52 card. Until the user has used the TODO once, the card also shows the tip: "Got multiple items to work on? Add them to your TODO so your team builds them all in one go."
- **Clean-up suggestion:** shown by the Manager above 10 open items. If declined, it stays hidden until the user next starts the TODO. The app counts, not the model.
- **Skill files stay unchanged.** The app's rules live in the Manager's built-in guide.

**Carrying it across laptops** (decided 2026-12-15):

- **The real file lives in the app's data,** not in the app's code repo: `data/todos/<project-name>-<short project id>/TODO.md`. The name is readable and the ID, the same on both laptops, makes it unique.
- **The project folder has a link to it** named `TODO.md`, so Claude Code and Codex open it as before. The app makes the link on each laptop once it knows the project's folder.
- **Sync:** add `todos` to `SYNCED_DIRS` in `server/src/sync.ts`. Edits made while the app is closed sync the next time the server runs.
- **A `TODO.md` committed to git** stays where it is; the app asks first.
- **A different `TODO.md` on each laptop:** merge them the first time and keep a backup of both.

**Claude's defaults** (2026-12-15, the owner said to go ahead and build; to review after):

- **Row IDs:** a hidden comment at the end of the Task cell, `<!-- id:ab12cd -->`. It doesn't show in rendered markdown and needs no new column, so the skill files stay unchanged.
- **Statuses:** Open is To-do, Partial is In progress, Blocked is Blocked, Done is Done.
- **Nothing moves by itself:** the app offers to move a project's `TODO.md` and moves it only on a click, with a backup.
- **Folder access** ([link test](#stage-53-link-test)): the same offer names the exact Claude Code and Codex settings to change, and changes them only if the owner agrees.
- **Cards with no row** stay on the board as they are, marked as not in the TODO.
- **Supabase:** if stage 28's files move to the database, `data/todos` goes with them.

In the order to build:

| Status | Task | Solution |
| --- | --- | --- |
| Done | **Test the link first:** Claude Code and Codex edits must change the linked file, not replace the link with a separate copy. [Link test](#stage-53-link-test) | |
| Done | **Move `TODO.md` into the app's data** with the link, the first-time merge and the sync. | |
| Done | **Board reads `TODO.md`,** and refreshes when the file changes. Plan what happens to existing cards that have no row. | |
| Done | **Board edits write back** to the row. | |
| Done | **Manager writes `TODO.md`** and only that file. | |
| Done | **Add to TODO** on the card, with the tip. | |
| Done | **Clean-up suggestion** and running the clean-up, with the board updated after. | |

#### Stage 53 build notes

On `develop-3rd`: `4d9f632`, `061b646`. QA round 1 (2026-12-15): the Manager's tools passed. Sent back: rows with the same text swap cards and the board reloads endlessly, links and code lost from titles, a newer disk edit overwritten on save, edits lost while the file is missing, and text lost in the two-laptop merge and in a clean-up. Fixed in `720a270` (round 1). The re-check passed the board; sent back for round 2: two same-text items in different sections joined in a merge, a clean-up that emptied a recorded solution, Claude agents blocked from any file named `TODO.md`, a solution lost when deleting a card, and a permanent missing-file notice on the second laptop. Fixed in `1bae37e`; everything passed in round 3, after 2 revisions. It also fixes a sync bug: a status change made right after a sync could be skipped, because the file kept the same size and second.

For the owner to know or review:

- **Both laptops need this version before they sync again.**
- A `TODO.md` still in the project folder isn't changed by viewing it; its rows get hidden IDs only when edited, moved or cleaned up.
- Priority, branch and "waiting on you" stay on the card and aren't written to the file. Dragging within a column doesn't reorder the file.
- No agent starts from a file edit, only from moving the card on the board.
- Codex, Grok and Gemini agents can't be blocked from editing `TODO.md`; they are only told not to.
- **Sync:** the same weakness (a file with the same size saved in the same second is skipped) is still there for agents, team notes and images. Rare and older than this stage; comparing agents and team notes by content would close it.
- A solution changed on disk doesn't show in an open task panel until it is reopened.
- After a move, `git add -A` in the project would commit the link, which only works on that laptop.

**Add to TODO** (`a0f850b`): checked live from a DM card; a double click adds one row. The TODO counts as used after adding from a card or pressing Start.

#### Stage 53 link test

Run on 2026-12-15 in a scratch folder with Claude Code (haiku) and Codex 0.173.0:

- **The link holds.** Both changed the real file and left the link in place.
- **Both need access to the real file's folder.** Without it, both refused and changed nothing. So linking a project's `TODO.md` into `data/todos/` breaks editing from Claude Code (accept edits mode) and Codex (workspace-write) until that folder is allowed: `additionalDirectories` in Claude Code's settings, `writable_roots` in Codex's `config.toml`. Decide who sets that before building the move.
- **Watch the folder, not the file.** Claude Code's edit replaces the real file with a new one (new inode), so a watcher on the file itself would go quiet.

## Stage 54: Run the TODO with the team

Planned with the owner on 2026-12-15, based on the `execute-review-loop` skill. After stage 53. The owner said on 2026-12-15 not to wait for stage 49's live check.

**Decided:**

- **TODO bar:** above the message box in planning channels while there are open items, with the same button on the Tasks page. Before: "TODO · 7 open [Start]". Running: "TODO · 3 of 7 done · 2 working [Stop]".
- **Start approves what was open then.** Items added while running wait for the next Start, and the bar says how many are waiting.
- **Clean-up first:** above 10 open items, the Manager cleans up and goes straight on to building. It pauses only when two items conflict or one is too unclear to build.
- **The run:** up to 3 lanes, a builder picked per item (design, visual or bug fix), QA with up to 3 fix rounds, rows marked `Done` only after review passes, passed lanes merged, one report with screenshots.
- **No new skill:** the Manager's built-in guide grows from `laneSplitLines`. The app's lanes are used, not subagents.

In the order to build:

| Status | Task | Solution |
| --- | --- | --- |
| Done | **Check stage 49 live** with 3 real lanes on a small project, in the default theme only. [Live check](#stage-49-live-check-with-real-lanes) | Skipped on the owner's request when PR #9 merged. A staged run over REST on a scratch server passed (qa-reviewer's `lane-live-check` note). |
| Done | **Manager's run rules:** read the open rows, group them into lanes, mark passed rows `Done`. From a DM, open a work channel first. | |
| Done | **A builder per item.** Lanes get the agents their items need, not the same agents for every lane. | |
| Done | **TODO bar** with Start and Stop, in planning channels and on the Tasks page. | |
| Done | **Confirm before a run.** Start shows the number of items and lanes and a cost limit for the whole run, with one confirm (our modal). The run stops at the limit and says so. | |
| Done | **Clean-up before a run** above 10 open items. | |
| Done | **QA report with screenshots** at the end of a run. | |
| Done | **Check live** with a small TODO: two lanes, one item added while running, one Stop. | |

#### Stage 49 live check with real lanes

Run on 2026-12-15 on a scratch server. With the Manager on its default model, a 4-item TODO became 3 lanes, all were built, reviewed and merged, and the report said 4 of 4. Only the opening and first assignments ran on the default model; the rest ran on haiku. Issues found:

1. **Codex agents can't `git add` or `git commit` in a channel's worktree** (high): the sandbox allows the shared `.git` but not the worktree's own git folder (`gitCommonDir` in `codexRunner.ts`). One lane stalled on it until answered. Fixed in `67dcd32`. Grok's and Gemini's runners still allow only the shared `.git`; not checked whether they have the same bug.
2. **Codex context size counts the whole thread's running total** (medium, `codexRunner.ts`), so small chats are summarized far too early. Cost estimates probably count earlier turns again too. Fixed in `d6766d2`, see [Codex agents](#6-codex-agents).
3. **A haiku Manager doesn't open lanes** (medium, 2 of 2 tries): `laneSplitLines` says "when that helps". Goes into stage 54's run rules.
4. **Codex spend is missing from the cost cap and the lane report** (low): `conversationCost` adds only `cost_usd`. Matters for stage 54's cost limit.

#### Stage 54 build notes

On `develop-3rd`: `2ac5abf`, `edabdd2`, `bd39b62`. Live run on 2026-12-15: two lanes, both items reviewed, merged and marked Done. The short QA pass found four bugs: Stop could delete uncommitted work in lane 1, archiving the run's channel removed the limit and Stop, a row could turn Done without being built or after a failed review, and some Codex spending wasn't counted. All fixed in `a4e5bc8` (1 revision, checked with QA's probes and by reading the diff, not in another live run).

For the owner to review:

- Start takes Open rows only, not Partial or Blocked. It needs two agents: one to build and one to check.
- A row turns Done at the end of the run, after its review passed and its work was merged.
- The suggested cost limit is $3 per item, between $5 and $50. Codex costs are estimates. A reply cut off by Stop isn't counted, and Grok, Gemini and Minds have no known cost.
- The next Start carries on from the last run's branch while it isn't merged.
- A run started on the other laptop can't be stopped from this one.

## Follow-ups from finished stages

Open and blocked rows left over from finished stages, gathered here so they aren't buried in Done rows. Their details stay with their stages below. Open and blocked rows come first.

| Status | Task | Solution |
| --- | --- | --- |
| Open | **Before Agent Slack is shared:** `taste-skill` is still 39 MB, several bundled skills have no recorded licence or source (`bundled/LICENSES.md`), and `ui-design` points to the private design-harness template. | From [stage 51](#stage-51-six-template-agents-built-from-opstack). |
| Blocked | **Working dot contrast.** The working dot on the coral rail in the Sunset theme is 2.8:1 (3:1 needed), and the green working dots are 2.89:1 against white. | Waits on the owner: the builder proposes a `--rail-live` token (stage 48), not approved yet. Stage 50 moves the rail's Projects dot onto the Projects segment, so decide with it. |
| Blocked | **Archive after a GitHub merge.** Check that a work channel's Archive button appears when its PR is merged on GitHub. [Details](#finishing-a-work-channel) | The rest of stage 43's "Report back and archive" (Partial; the local Git merge is verified). Waits on a merged PR tied to a test work channel. |
| Blocked | **Manager on Grok**, after the first version. Remove its "Coming soon" label. | From [stage 42](#stage-42-new-onboarding-with-the-manager). Grok 1.0.41 refused the test tool session because sign-in is needed. |
| Blocked | **Manager on Gemini**, after Grok. Waits on the [Gemini sign-in](#5-gemini-agents-stage-35). | Deferred at the owner’s request after Google sign-in returned licence error #3501. |
| Blocked | **A DM for agents that have none.** Assistant, Code Reviewer and Codex Tester have a disabled Message button on the Agents page, because the app can't start a DM for an existing agent (a small new server feature). Teams can't be reached from anywhere now either. | Waits on the owner. From the Agents page row in [Feedback — 2026-12-06](#feedback--2026-12-06). |
| Blocked | **Activity's rail badge can be higher than Needs you.** The badge also counts DMs, mentions and cleanup reminders, and nothing on the page explains the gap. Opening a tab still marks its top item read, an older rule. | Waits on the owner to pick: a count on Messages, or cleanup reminders move into Needs you. From the Activity rows in [Feedback — 2026-12-06](#feedback--2026-12-06). |
| Blocked | **Renaming a task card.** Claude's default: renaming a channel never renames its card, and a card is renamed only from its detail panel (this replaced stage 39's "rename together"). So the Manager can't rename a card: it has no task-update tool. | Waits on the owner's review. From the readable titles row in [Feedback — 2026-12-06](#feedback--2026-12-06). |
| Blocked | **Drag a task card once by hand** on the restyled Tasks page. The review's tool couldn't fully test real mouse drags. | Waits on the owner. |
| Done | **An agent can miss a message.** A message sent just before a "Summarized up to here" line was never answered: the summary probably marks everything up to its line as read (`orchestrator.ts`, near `upToMessageId`), so the queued turn finds nothing new. Seen once with a Codex agent. | Found by QA in stage 57 on 2026-12-15; older than that stage. Fixed on `develop-2nd` (`7c28363`) with the owner's approval: the summary covers only what the agent had read. It happened on Claude too. Checked by tests for DMs and channels on Claude and Codex. |
| Done | **Wording left over from stage 48.** The archive confirmations (`menus.ts`, `CleanupCard.tsx`) say a channel "leaves the sidebar" and the delete dialog says "the git branch" for a channel with no branch; the empty Channels hint (`onboarding.ts`) talks about "this project"; `shownChannels` / `SHOWN_CHANNELS` in `sidebarOrder.ts` are dead code; two test titles still say "Home" (`agentStatus.test.ts`, `engineSwitch.test.ts`). Also open: the two `#general` chats. Owner, 2026-12-07: keep the no-project `#general` as it is (it's Personal Workspace's old one, moved out of the project by stage 48; it has no messages). Built on `develop` (`7ab129a`, fix `c171352`); QA passed after 1 revision (live wording checked in every confirmation at 1600px; the fix only removed a test of deleted code and the unused `sidebarHints().channels`, checked by running the tests). Archive says "leaves the Projects list (and the board)" or "leaves the General list"; Delete only mentions the git branch for channels that have one. The HQ rename changes "General list". | Found by QA and the builders in [stage 48](#stage-48-projects-get-their-own-page-the-sidebar-is-for-chats), not fixed. After stage 50, which renames the sidebar's lists: match the wording to General and Projects. |
| Done | **Small lane fixes from stage 49's QA.** The lane turn cap is slightly low (`12 × items − 2` would avoid one nudge), and narrow task cards cut the channel link at 1024px. | Not blocking, from PR #9's QA. Built on `develop-2nd` (`d0e717f`, fix `b544d67`); QA passed after 1 revision (default theme, 1024px and 1440px, staged cards). `laneTurnCap` is `min(100, max(base, items × 12 − 2))`. The card's links row wraps: a long channel name takes its own line with an ellipsis, and the lane tag, PR and cost go below it. Waits to be merged into `develop` at the end of the run. |

## In progress

### Stage 41: opstack agents in Agent Slack

Agents come from two places: linked from opstack (instructions read live, memory in `opstack/agent-memory/<name>/`), or
created in the app (everything in `data/agents/<id>/`). Built on the `stage-41` branch.

| Status | Task | Solution |
| --- | --- | --- |
| Open | Try it with Chrome really closed (the backup was only tested with the Chrome tools blocked), and with `design-engineer` building a screen. | |
| Open | Import `visual-designer`, `ux-auditor` and `mobbin-researcher` once the first three have done real work. | |
| Done | Check that the updated `codex` (0.173.0) accepts `gpt-6.2-sol`, the model in `~/.codex/config.toml` and in the Codex agents. 0.144.1 refused it. Checked 2026-12-15: a real `codex exec -m gpt-6.2-sol` turn answered. | |

- Codex agents can't use Chrome from here: only the ChatGPT app can open that connection. They skip visual checks and say so, so QA runs on Claude.

## 1. Check what is already done

These may be partly or fully finished. Check before building.

| Status | Task | Solution |
| --- | --- | --- |
| Partial | Turn the sync on for real: with the server stopped, `npm run sync -- init https://github.com/derek98765/agent-slack-data.git` here, then on the other laptop pull main, stop its server, `npm run sync -- join <same>`, and (on that laptop) `npx tsx server/scripts/import-sqlite.ts data/app.db --merge` for its old data. |Set up: `data/sync` exists and is pushed (last sync 2026-12-11, checked 2026-12-15). Not checked: the other laptop's join and import. |

## 2. Safety

| Status | Task | Solution |
| --- | --- | --- |
| Open | The app's API has no auth, so an agent with Bash could call the merge or PR route; the same is true of every route today. | |
| Open | **Agents can use the owner's connected tools without asking.** On 2026-12-15 a scratch Claude agent called an edit tool of the owner's artifact connector, with empty values; the server refused it and nothing changed. Agents inherit the owner's connectors (Slack, Notion, Figma…). Checked in the code: for Claude agents in DMs and work channels, every connector call goes through unless the agent has its own ask rule (`decide` in `permissions.ts`); planning channels are safe; Codex agents not checked. Suggested: an approval card before anything that sends, creates, edits or deletes; reading stays free. The owner said to leave it for now (2026-12-15). | |
| Open | The policy hook is built from the agent as of turn start; a rule saved by "Always allow" mid-turn still routes through the callback (which re-reads the agent and allows) instead of skipping the hook. | |

## 3. Never tested live

| Status | Task | Solution |
| --- | --- | --- |
| Open | Open PR was only tested up to "is it offered" (no GitHub remote in the live check); the push and `gh pr create` path is untested. | |
| Open | Minds: not yet checked with a real Mind reply end to end (it spends cognition). mind99, the first Mind in the list, has a negative cognition balance (−2.77), so pick a funded Mind for the first live test. | |
| Open | Notifications need an open tab of the app (no service worker or push). The in-app browser pane denies them, so the live check covered the settings UI and the rules are unit-tested; a real notification in Chrome was not seen. | |
| Done | Discuss mode: checked live with Haiku agents on a copy of the data (two rounds, real push-back, PM summary, about $0.13). With the default models on 2026-12-15: one round, both views and the Manager's summary, $0.67. | |
| Open | Templates and packs: checked live on a copy of the data: picker, a filled-in form, "Code Reviewer 2" numbering, a pack reusing an agent, Save as template. No agent turns were run with the new personas. |Stage 51 has since removed packs and replaced the templates, so only the agent turns with the new personas are left. |
| Done | Live-verify the PM routing a channel task to a Codex agent, and `git push` failing cleanly with network off. 2026-12-15: routing and the wrap-up work, but the Codex agent couldn't commit normally (see [Live check](#stage-49-live-check-with-real-lanes), issue 1). Fixed on `develop-3rd` (`67dcd32`); QA passed after 1 revision: two normal commits by Codex, one in a resumed chat. A push to an unreachable remote fails with a clear error and changes nothing. Not checked: the Mac fully offline (the app may then wrongly say `gh` is signed out), and `openPr` pushes with no timeout, so a hanging network could freeze the server. | |
| Partial | The PLAN block live with Codex, Gemini, Grok or Minds (covered by tests only). Codex passed on 2026-12-15 (card, nothing changed before approval, then carried out). Gemini, Grok and Minds not checked. | |

## 4. Supabase

Parked by the owner on 2026-12-15: not urgent. The app uses a local database and the git data sync instead. When picked up again: in order, each step needs the one above, and it needs a free project slot.

| Status | Task | Solution |
| --- | --- | --- |
| Blocked | **Setup.** A Supabase project on the free plan, in ap-northeast-1 like the others. Needs a free slot: pause afc-virtual-league or minds-new-homepage. Then fill `.env` and copy the data up (see the next task). | |
| Blocked | Moving to Supabase: a command that loads the current data into `DATABASE_URL` (the sync's `dumpDb`/`loadDb` already do the copy), then set `DATA_SYNC=off` or delete `data/sync`, and delete the agent-slack-data repo. | |
| Blocked | Every new table in a later migration must turn RLS on itself (002 only covered the tables that existed). | |

### Stage 28: files in Supabase

| Status | Task | Solution |
| --- | --- | --- |
| Blocked | **Images → Storage.** Private bucket `app-files` with `uploads/`, `logos/`, `avatars/agents/`, `avatars/profile/`. Uploads, agent avatars, logos and the profile avatar are written there. The existing `GET` routes keep their URLs and serve from a local cache in `data/cache/`, filled from Storage when missing. | |
| Blocked | **Attachments.** Messages store `upload:<name>` instead of an absolute path (today `[Attached image: /Users/…/data/uploads/x.png]`, which breaks on a laptop where the app lives somewhere else). The server resolves it to the cached file when building a prompt. `MessageRow.tsx` handles both, so old messages still show. | |
| Blocked | **Agent and team files in the database.** `agent_files(owner_kind, owner_id, path, content, updated_at, updated_by_machine)` holds AGENT.md, MEMORY.md, `memory/*` and `data/team/<ws>/**`. They're written to disk at start and when the other laptop changes one, because the runners need real files. Local changes (the `AgentStore.watch` watcher plus the app's own writes) go up to the database. The newest write wins per file. | |
| Blocked | **Agent-made images** from `/api/local-image` stay on the laptop that made them. The other laptop shows "image not on this laptop". | |

### Stage 29: live updates across laptops

| Status | Task | Solution |
| --- | --- | --- |
| Blocked | **Relay.** New `server/src/relay.ts` joins one Supabase Realtime broadcast channel (`@supabase/supabase-js`). Every `EventBus` event goes out as `{ machineId, event }`. Events from the other laptop are re-emitted on the local bus, so the websocket and the web need no change. Streaming events are relayed too, so you can watch the other laptop's agent typing. `agents.changed` from the other laptop triggers the agent-file download. | |
| Blocked | **Catch up after a gap.** Broadcasts sent while a laptop is asleep or offline are lost. On reconnect, the web reloads what it has open, and the server pulls agent files changed since it last looked. | |

### After both laptops are moved over

| Status | Task | Solution |
| --- | --- | --- |
| Blocked | The first start after merging imports `data/app.db` of whatever checkout runs it; the other laptop's data comes in with `--merge` once stage 27 points both at Supabase. | |
| Blocked | `better-sqlite3` stays as a dependency, only for the importer. Drop it once no machine has an old `app.db` left. | |

## 5. Gemini agents (stage 35)

Parked 2026-09-27: waits on a Gemini CLI sign-in.

| Status | Task | Solution |
| --- | --- | --- |
| Blocked | Get the Gemini CLI signed in on this laptop. Headless `gemini -p` failed three ways: the Google login is refused as the retired free tier ("no longer supported for Gemini Code Assist for individuals"); with Vertex AI in `~/.gemini/.env` it asked for a browser sign-in (no `gcloud auth application-default login` yet); back on the Google login: "You do not have a valid license of this product" (the account has no Code Assist licence). Needs the licensed account/project, or a `GEMINI_API_KEY`. Check with `gemini -p "say hi" --skip-trust`. | |
| Blocked | Capture real Gemini lines and replace the fixtures in `server/test/fixtures/gemini/` that were written from the CLI's source (see its README); fix `geminiRunner.ts` where they differ. | |
| Blocked | Check live: resume inside `--sandbox` (the seatbelt profile blocks writes to `~/.gemini`, where sessions are kept), `@path` images, the persona in the first message, plan mode for read-only. | |
| Blocked | The probe counts a saved Google login as signed in, but only a real turn finds a missing licence: consider a cheap check, or showing the last sign-in error on the engine button. | |
| Blocked | Live check: a Gemini DM that edits and runs something, and Gemini in the channel with Grok and Claude. | |

## 6. Codex agents

| Status | Task | Solution |
| --- | --- | --- |
| Open | **Browser and dev-server tools for Codex agents** (later): the same tools Claude agents have, through a small MCP server. | |
| Done | Per-agent reasoning effort for Codex agents. Built on `develop-3rd` (`b575426`); QA passed with no revisions (default theme, 1440px, 2026-12-15). Auto uses the Codex config; the levels come from Codex's own model list. Notes: the server checks the level against the full list, not per model; "Learn from this session" ignores the effort; `persistent` exists for `gpt-6.3-astra` but isn't offered, and the code comment saying no model takes it is wrong. | |
| Done | **Codex chats are summarized too early.** The app takes the thread's running total as the current context size (319k counted, about 37k real), so it summarizes after a couple of small requests. Use the last model call's size, and check that a resumed turn's cost estimate counts only that turn. Approved by the owner on 2026-12-15. Found in [Live check](#stage-49-live-check-with-real-lanes), issue 2. Built on `develop-3rd` (`d6766d2`); QA passed with no revisions: in 5 live turns the app's context, tokens and cost matched Codex's own log, and no early summary appeared. Notes: after about a week Codex compresses its log (`.jsonl.zst`), which the app can't read, so the first turn back probably shows no tokens or cost; figures recorded before the fix stay too high. | |
| Open | Keep a warm `codex app-server` to skip the ~1s process start per turn. | |
| Open | Route Codex's own approval requests into the app (today the sandbox is the only guardrail). | |

## 7. Known limits

Small issues and product choices left open by reviews, grouped by area.

### Agents, routing and turns

| Status | Task | Solution |
| --- | --- | --- |
| Open | "Always allow" without SDK suggestions remembers the exact command (`Bash(rm /x)`), not a prefix; the user can widen it in the agent form. | |
| Open | Approval card shows only the primary input up front (path for Write/Edit); the full input is behind "Full input". | |
| Open | Cost cap counts only persisted message costs; a turn stopped before its result message is free in the total. | |
| Open | `description` is empty for agents created before stage 7 and for imports from before stage 6; the PM falls back to the persona's first line. | |
| Open | Agents in the same wave don't see each other's replies until their next turn; only a THEN step (or a later mention) gives an agent another agent's result. (Discuss mode, stage 23, runs speakers one at a time.) | |
| Open | Two agents writing to the same working directory at once can clash on files; worktree isolation avoids it but is not enforced. | |
| Open | Message order in the transcript is completion order, so the reply of the agent listed second can land first. | |
| Open | `whenIdle` polls the queue head; fine for tests, not a real event. | |
| Open | In dev, saving a file under `server/src` restarts `tsx watch` and kills any running turn (a "server restarted" note is posted). | |
| Open | In a task channel the PM may assign any agent on every turn (not only for the brief), so a plain message there can also pull new agents in. | |
| Open | An ASK counts as answered after any message from you in that conversation, even one about something else. | |
| Open | The queue strip lists every queued agent, including one that turns out to have nothing new to read and skips its turn. | |
| Open | Removing an agent keeps its Claude session; if it is added back, it resumes and catches up on what it missed. | |
| Open | Each agent in a channel gets summarized on its own when its own context passes the threshold; the stored summary is the latest one, so an agent summarized earlier starts its next fresh session from a newer summary written by someone else. | |
| Open | Codex reports tokens per turn, not per model call, so its "context" is an upper bound and may start a summary early. | |
| Open | A summary's cost sits on the divider (a system message): it counts toward the cost cap and the header, but not toward the agent page's "Total cost" (the token tiles include it). | |
| Open | The team-memory note needs the turn's own tool calls to name the team folder; an edit made another way (a script, a `cd` then a relative path) changes the notes silently. | |
| Open | Tidy memory is for agents only; team memory has the cap warning but no tidy button. | |
| Open | The measure script is a fixed synthetic scenario on Haiku; real conversations were not re-measured (usage is recorded from now on, so the Usage section will show it). | |
| Open | Details' Memory tab refreshes when shown again, not while it is open. | |
| Open | The × buttons are only in the strip and the agent menu; the thinking/typing rows under the last message have none. | |
| Open | A PM that assigns a stopped agent anyway gets no feedback: the assignment is silently skipped for the round. | |
| Open | A message sent mid-discussion that @mentions an agent not taking part doesn't add it; it is only read by the speakers still to come. | |
| Open | A speaker with nothing new to read since its last turn (everyone after it passed) gets no turn; it counts as a pass. | |
| Open | The queue strip shows one round at a time ("Next:" lists the rest of this round, not later rounds). | |
| Open | The strip says "Speaking" for anyone running while the channel is in Discuss mode, including a Work round still finishing after a switch. | |
| Open | In a task channel the PM's wrap-up SAY: also becomes the task card's latest report, like a Work round's. | |

### Chat and layout

| Status | Task | Solution |
| --- | --- | --- |
| Open | Fixed 260/340px columns squeeze the pane under ~900px. (The task board now goes 2×2 under 900px and one column under 480px.) | |
| Open | A reply's last paragraph appears only when the turn's text block is finalized (no newline after it), so it lands a moment after the rest. | |
| Open | The new-agent form previews the placeholder in a color picked from a temporary id; the saved agent gets its own color. | |
| Open | The ⋯ on activity rows and list rows is hidden until hover; keyboard users reach it by Tab (it shows while focused). | |
| Open | Copy image needs the async clipboard with `ClipboardItem` (fine in Chrome and Safari); elsewhere it shows an error. | |
| Done | "Mark unread from here" on your own last message does nothing when no reply follows it (only replies count as unread). Goes away with [the message quick actions](#message-quick-actions), which remove that action. | Gone: the message quick actions (Done, merged in PR #3) removed Mark unread from here. |
| Open | Links (`#/c/<conversation>/m/<message>`) only work in this app on this machine; a link to a deleted conversation shows a toast. | |
| Open | Tool calls offer Copy command / output only on their expanded rows, not on the collapsed "Ran 3 commands" line. | |
| Open | The needs-path and sync banners sit over the top of the channel header (same spot as the notifications banner). Fine while rare; an inline strip would be tidier. | |

### Tasks, activity and notifications

| Status | Task | Solution |
| --- | --- | --- |
| Open | Drag and drop is mouse only (HTML5 drag events); keyboard users move a card with the Status field in the detail panel, which puts it at the bottom of the column. | |
| Open | Task edits from two tabs at once: the last save wins, field by field (no conflict warning). | |
| Open | A mention needs the agent to write `@Name` exactly; a reply that says "Hi Derek" without the @ makes no item (the prompt asks for the exact form, but a model may still shorten it). | |
| Open | Reading a conversation marks every item in it read, including an approval not answered yet (the card stays until it is). | |
| Open | The feed shows the latest 200 items; nothing pages further back. | |
| Open | Task items are also made for changes the user makes themselves (agents don't pick tasks up yet), and carry no actor. | |
| Done | The rail's Chat count includes channels of every workspace while the sidebar lists only the selected one, so a count can show with no bold row in sight. | Gone: stage 47 removed the selected project, and stage 48 made Chat's rail badge count only what the sidebar shows. Stage 50 changes the count again. |
| Open | A PR opened or a branch merged makes an Activity item only when you click it in the app, not when an agent does it or GitHub merges. | From the Activity server row ([Feedback — 2026-12-06](#feedback--2026-12-06)), left for the owner to review. |
| Open | "Files created" counts only successful Write calls with doc or image extensions, so Codex edits and files made through Bash make no item. | From the Activity server row, left for the owner to review. |
| Open | An item's snippet is captured when it is made; a later edit to the message or task title is not reflected. | |
| Open | "Ready for review" only fires when an agent other than the PM replied without an error in the In progress round; a round stopped halfway makes none. | |

### Workspaces and sync

| Status | Task | Solution |
| --- | --- | --- |
| Open | Changing a channel's branch leaves the old branch's worktree registered (removable from Workspace settings, not automatic). | |
| Open | `GET /api/workspaces` shells out to git per workspace on every call; fine for a handful. | |
| Open | Deleting a workspace deletes its channels and history after one confirm; no undo. | |
| Open | If a laptop's lid closes within ~3 s of a change, that change isn't sent until the laptop wakes. If the other laptop was used meanwhile, it shows as a conflict. | |

### Browser, dev server and files

| Status | Task | Solution |
| --- | --- | --- |
| Open | Dev servers the app starts keep running until the app stops; there is no list or Stop button in the UI, and a worktree without `node_modules` fails with the server's own error (the agent sees it and can install). | |
| Open | The server started for a launch.json configuration gets `PORT`; a server that ignores it and prints no URL is only found if it happens to listen on that port. | |
| Open | File cards come from Write/Edit calls and paths in the reply text; a file made by a Bash command shows only if the reply names it. | |
| Open | The in-app browser pane's screenshots leave out the sandboxed HTML frame (it renders in Chrome); checked with Playwright instead. | |
| Open | Screenshots under `data/screenshots/` are never cleaned up (about 50–300 KB each). | |
| Open | Whether an agent screenshots is its own judgment from its role (the prompt says: only to review or verify UI); there is no per-agent switch. | |

### Templates and import

| Status | Task | Solution |
| --- | --- | --- |
| Open | "Yours" templates can't be deleted or renamed in the app; remove or edit the folder in `data/templates/`. | |
| Open | "Save as template" is in the agent's right-click menu only, not in Details. An uploaded image avatar isn't copied (the template uses the initial). | |
| Done | The pack screen has no branch field: the channel gets the default branch named after it (change it later in Details). |Gone: stage 51 removed team packs and their screen. |
| Open | Mind names come from HelloMinds already cut to 20 characters ("Christopher.Matthew." is the whole name there), so same-name Minds are told apart by the id. | |
| Open | A long name with no spaces (AFCCoachMindforderekfung) breaks onto a second line mid-word. | |
| Open | A turned-off Mind no longer looks different in the import list. Its agent page still says so, and a turn to it is refused with a clear message. | |
| Open | 44 balances took about 7 seconds on a busy Mac. The list shows at once, and each balance block shows a grey bar until it arrives. | |

### Minds

| Status | Task | Solution |
| --- | --- | --- |
| Open | The Minds probe runs `minds list` synchronously (about a second) once a minute when the agent form or engines are asked for; the codex probe works the same way. | |
| Open | A Mind's skills and apps reach the PM's member list only after they were read once (a Minds turn, or opening its agent page) since the server started. | |
| Open | Late replies are looked for 30s, 2 min and 10 min after each Minds turn, and whenever the chat is opened; not while the app is idle otherwise. | |
| Open | "Save as template" on a Minds agent saves `engine: minds` without the Mind; creating from it asks you to pick one. | |

### Orchestrator performance

| Status | Task | Solution |
| --- | --- | --- |
| Open | Orchestrator turns still read the whole transcript per turn (one query now, but it grows). Reading only what's new needs the catch-up code to work from the last seen message instead of the full list. | |
| Open | The PM's routing prompt is re-sent every orchestrating turn (members + format); fine for small teams, wasteful with many members. | |

## 8. Ideas

| Status | Task | Solution |
| --- | --- | --- |
| Open | Agent-to-agent messaging tools (an agent asking another a question mid-turn instead of via the transcript). | |
| Open | The PM running a discussion when agents disagree in a Work round (stage 23 added Discuss mode, which the user switches on; the PM can't start one itself). | |
| Open | Electron or Tauri wrapper. | |
| Blocked | On hold (from stage 19): per-agent "light setup" option (`settingSources: []`) that skips inheriting the user's skills/MCP servers/permission rules to cut the ~$0.15–0.30 new-session cost. | |
| Open | Global "stop everything" (the current Stop is per conversation; `TurnCoordinator.stopAll` only runs on shutdown). | |
| Open | Import from a project's `.claude/agents/` too, and carry `tools` allowlists over as disallow rules for everything else. | |

## Finished stages

Everything below is done, apart from the rows moved to [Follow-ups from finished stages](#follow-ups-from-finished-stages). Newest first.

## Stage 51: Six template agents, built from opstack

**Done** (2026-12-14) on `develop`: `f2c3574` and `89cc613`; opstack `sync.sh` in `c94dc45`. Not pushed. QA passed in round 2 (one theme, 1440px). Before sharing: `taste-skill` is still 39 MB; several skills have no recorded licence or source (`bundled/LICENSES.md`); `ui-design` points to the private design-harness template.

Planned with the owner on 2026-12-14. Templates are for people who may not have opstack, so creating from one always makes a standalone agent in Agent Slack. Import stays linked. opstack stays the only place the owner edits.

**Decided by the owner:**

- **Only six templates:**

| Template | From | Portrait | Skills |
|---|---|---|---|
| design-engineer | opstack | `derek-fung.webp` | as in opstack |
| qa-reviewer | opstack | `tung-gor.webp` | as in opstack |
| visual-designer | opstack | `keung-mak.webp` | as in opstack |
| 2d-artist | today's template | `venus-lau-1.webp` | none yet |
| 3d-artist | today's template | `chris-wong.webp` | none yet |
| video-animator | today's template | `felix-wong.webp` | none yet |

- **A created agent is a copy.** Its instructions and settings live in Agent Slack and don't change when opstack does.
- **Skills: yours first, bundled as fallback.** A template agent uses the global skill of that name when the laptop has it, and the copy bundled with Agent Slack when it doesn't. Nothing is hidden or switched off.
- **opstack's `sync.sh` refreshes Agent Slack:** the bundled skills, and the instructions and skill lists of the three opstack templates. The owner commits the changes in Agent Slack to release them.
- **First-run team:** design-engineer, visual-designer and qa-reviewer.
- **Team packs are removed**, with their unreachable screen. User-saved templates and existing agents are untouched.

**From reading the code (to settle when building):**

- Templates have no `skills` field. The stored form must work on both laptops and resolve to the global or bundled folder.
- The three agents name 18 skills. `anthropic-skills:chrome-browser` isn't a folder: it turns on Chrome instead, as import does.
- Bundled skills point to `~/.claude/skills/conventions.md`, files in `~/.claude/references/` and each other. The copy script must bundle what they need and rewrite those paths.
- `taste-skill` is 40 MB: bundle only what it needs.
- Before Agent Slack is shared: check the bundled text for personal details, and third-party skill licences.
- Removed template ids are used by `STARTER_AGENTS` (`shared/src/firstChat.ts`), the demo backends, `/api/packs`, `TeamModal.tsx` and `stage30.test.ts`. Template categories drop to Build, Design and Creative, plus QA for qa-reviewer (owner, after the build).

## Stage 50: Chat holds General and Projects, switched at the top of the sidebar

Planned with the owner on 2026-12-07. Stage 48 gave projects their own page, but a project thread opens in Chat, where the sidebar doesn't list it, so you lose your place and go back to the Projects page for the next thread. Like the Claude desktop app's Chat | Code switch, one rail item now holds both lists, and a switch at the top of the sidebar picks which one shows. The thread stays beside its list.

**Decided by the owner:**

- **Rail: Chat**, with today's chat icon. The Projects rail item goes; the rail has 4 items. No Home on the rail: Chat is the home.
- **Renamed: HQ | Projects** (owner, 2026-12-07, after the build): "General" becomes **HQ**, with an office-building icon, and Projects gets a folder icon, both before the label as in the owner's reference: the picked half is a solid dark plum pill with white text and icon, the other half grey text on the light track. Every "General" below means HQ. `#general` channels keep their name.
- **Switch: General | Projects**, General first. A segmented control (reuse `.seg` / `ModeSwitch`), not new tabs. General is what the sidebar shows today (Channels with no project, Starred, Direct messages). Not chosen: Chats (repeats Chat), Messages (it's more than messages), Personal, Others (reads as the last item), Work for the rail item (blurs with Task, and "work channel" is taken).
- **Opening the app:** the last mode and conversation. The first time ever: General, on the Manager DM. Coming back from Tasks, Agents or Activity keeps the last mode.
- **The Projects switch shows what needs you.** The red needs-you badge, else the working dot, on the Projects segment. Chat's rail badge adds them to its own count, and keeps the working dot when only a project is busy.
- **It switches by itself.** A project thread opened from a link, Activity, search, a task or Back switches the sidebar to Projects, opens the thread's group and marks it. A no-project channel switches to General.
- **Project groups fit the sidebar's width.** The rows keep the name, lane tag and badge; the time and the project's actions move to hover or the "⋯" menu. Drag to reorder and open/closed groups (`closedProjects`) stay.
- **Create project** is the "+" on the Projects header, and the "No projects yet" explanation moves into the Projects list.
- **The Projects page becomes Home, the first row of the Projects list,** opened in the main pane. The `#general` clash with the General switch is accepted: renaming the main channel touches the server, agent tools and every project's data.
- **Home shows the projects as cards, 2 per row** (one per row when the pane is too narrow for two). Each card shows the project's 3 most recent channels, not all of them, with no date per channel; `#general` gets no fixed place there and shows only when it's one of the 3; the full list is in the sidebar. The card's head shows the project's last activity: the newest message in any of its channels, by you or an agent (e.g. "Active 2h ago", "Active Sep 25"). When work is happening, the card's head shows one stack of avatars: every agent working anywhere in the project (Claude's call: one stack per card is calmer than one per row). A channel row with work running keeps the working dot, as in the sidebar. The card's head has a larger project logo than today's, and the project's local folder path below its name. On the right of the head: a "Go to project" text button with a chevron-right icon. It opens the project's channel with the latest activity, and the sidebar opens that project's group and marks the channel. The column is wider than today's 920px, so `DESIGN.md`'s Layout widths change.

**From reading the code:**

- `ProjectsPage.tsx` holds the groups today; the sidebar version can share its rows. `Sidebar.tsx` notes "A project's thread has no row here: the Projects page marks it", which changes.
- Back and Forward (`nav.ts`) remember a view; a place now also needs the mode, or Back lands on the wrong list.
- Home's "Active" date is the newest `lastMessageAt` among the project's channels, already stored; no migration.
- The rail's Projects dot uses `--sb-live` (`.rail-dot`); the open Sunset contrast question moves with it ("Working dot contrast" in [Follow-ups from finished stages](#follow-ups-from-finished-stages)).

**Build notes for rows 1, 3, 4 and 5** (design-engineer's own plan, built together in `1fdf8f8` on `develop`):

- The switch replaces the "Chats" title, with Create + on the right: a `.seg.frame` variant (no new tokens), a radio group for the keyboard.
- Projects list: a Home row (opens the old Projects page, retitled Home, in the main pane), a "Projects" section header with + for Create project, then the groups. Bold project names, thread rows indented 32px, hover actions positioned over the row's end so they take no space. The list is saved as `agent-chat.chatMode`.
- `select(id, true)` switches the list for every open (sidebar, links, Activity, search, notifications, tasks, a new channel, the Agents page); `nav.ts` places store `home` and the list.
- New `home` icon in `Icon.tsx`: the owner should check the house shape.
- For the owner: a DM opened from elsewhere switches to General (DMs only have rows there). General has no badge of its own, so a DM that needs you while you're on Projects shows only on the rail's Chat badge. At 260px, a lane row with a badge cuts its tag to "Lane 1…".

In the order to build:

| Status | Task | Solution |
| --- | --- | --- |
| Done | **The General \| Projects switch in Chat's sidebar.** General shows today's sidebar; Projects shows the project groups at sidebar width, with the Home row first. The mode is remembered in this browser. `visual-designer` plans the sidebar layout. | First. Built with rows 3, 4 and 5 on `develop` (`1fdf8f8`, fixes `5e8a1df`, `308a686`, `2d55283`); QA passed after 3 revisions (default theme, 1440px, one 1024px look, sidebar at 230, 260 and 360px). Fixed in review: Activity's own first pick no longer switches the list; a new agent's DM closes Home; lane tags never show an empty box. In a narrow sidebar a lane row's tag hides on hover so the time, badge and ⋯ fit (the name gives way before the time; QA accepted it); under 240px no tag or time shows. See the build notes above. |
| Done | **Home: project cards, 2 per row.** A larger project logo, the local folder path below the name, a "Go to project ›" text button on the right of the head, the project's last activity ("Active 2h ago"), the 3 most recent channels in each card (no dates), and stacked avatars of the agents working on it while work is happening. `visual-designer` plans the card. | After the switch, so Home has its row. Built on `develop` (`afed426`, design-engineer's own plan); QA passed in round 1 (default theme, 1440px and 1024px). Column 1180px; 2 cards per row, 1 under 840px (so 1 at 1024px with the sidebar). Path and "Active …" share the line under the name; avatar stack shows 3, then +N. A project with no channels says "Nothing here yet. Create channel" and has no Go to project. Home lost drag, folding and the row ⋯ (the sidebar has them). **For the owner (QA notes):** the folder path is often cut short, losing its useful end (cut in the middle?); "recent" counts a channel's creation date when it has no messages, so an empty `#general` can top the list; Go to project is a small target (about 100×21px); the avatar stack only finds agents that are members of a channel; an empty Home shows Create project twice. |
| Done | **Opening a thread switches the mode by itself,** from links, Activity, search, tasks and Back/Forward (`nav.ts` keeps the mode). | After the switch. Built and passed QA with row 1. A clicked Activity item switches the list; the page's own first pick doesn't. The app's own reopens (after a delete, a refresh) keep Home if it's showing. |
| Done | **Badges move.** The needs-you badge and working dot go on the Projects segment and into Chat's rail count. | After the switch. Built and passed QA with row 1 (staged badges). The rail's label reads "Chat, N unread or need you". |
| Done | **Remove the Projects rail item.** Its page becomes Home. Fix every link to the `projects` view. | After the badges move, so no project work is ever unseen. Built and passed QA with row 1. The rail is Chat, Agents, Task, Activity; `'projects'` left the store's `View`. Nothing else opened that view. |
| Done | **Rename General to HQ, with icons.** The switch reads HQ \| Projects: an office-building icon before HQ and a folder icon before Projects. The picked half is a solid dark plum pill with white text and icon, the other half grey on the light track, as in the owner's reference. Rename "General" everywhere a user reads it (the switch, aria-labels, archive confirmations from the wording follow-up, `DESIGN.md`, tests). `#general` channels keep their name. | Owner, 2026-12-07. Reference image: the owner's screenshot of the switch in the chat (HQ picked). Built on `develop` (`cd12b20`, fix `df44966`, `visual-designer`); QA passed after 1 revision (default theme, 1440px, 1024px, sidebar 200–260px with badge, dot and no mark). New `building` icon; six `--switch-*` tokens set in every theme (Slack: `--purple-100` track, `--purple-800` pill). A badged Projects takes room from HQ; under 250px the icons hide; under 240px each half sizes to its content. Internal `'general'` mode value and its saved value kept. **For the owner:** the label stays 700, since `DESIGN.md` allows only 400, 700 and 900 (the reference looks medium weight); in the dark theme the working dot on the picked half is under 3:1, the picked row's existing known failure. |
| Done | **Update `DESIGN.md`** (rail, sidebar, the switch, Home and its cards, Layout widths) and the tests that read the rail and the sidebar. | With the rows above. Done in each row's commits; the final check found `DESIGN.md` matches what's built. The HQ rename updates it again. |
| Done | **Check live** with several projects and no-project channels, at 1024px and 1600px, in the default theme only. | Last. QA passed on `develop` (`7ab129a`), 1600px and 1024px (iframe), staged badges: rail, switch and the remembered list across a reload, Home and Go to project, Activity / task card / link opens switching the list, Back and Forward, badges, every Create entry point. Not checked: opening from search or a notification, dragging groups. **For the owner:** switching the list by hand leaves the open thread, so a reload can open a no-project channel beside the Projects list with no row marked, and Home isn't restored after a reload. |

## Stage 49: parallel lanes, one channel per lane

Planned with the owner on 2026-12-07. The opstack skill `execute-review-loop` runs up to 3 lanes at once: 3 builders and 3 reviewers, each lane in its own worktree and branch, merged at the end. In the app today, a channel has one builder and one reviewer, they take turns, and the app tells agents not to make worktrees or start subagents. So a TODO run here is one lane at a time, which is slower than running the skill in Claude Code or Codex alone. Hidden subagents don't fix it: the runner drops their messages (`runner.ts`, "subagent frames"), so the owner would see silence and then a summary.

**Decided by the owner:**

- **One channel per lane.** The Manager opens up to 3 work channels, each with its own branch and worktree (what a work channel already has). The same builder and reviewer agents join all of them: an agent stays one individual, working in several channels at once. Each lane is visible, with its own messages, working dot and task card.
- Not chosen: agents spawning copies of themselves with the chat showing them as nested lanes (breaks one agent, one individual), and staying sequential.

In the order to build:

| Status | Task | Solution |
| --- | --- | --- |
| Done | **Check that one agent can work in 3 channels at once.** The same builder and reviewer, 3 channels, each on its own branch, turns running together. Note what breaks (agent memory, session, usage, the orchestrator's per-agent job count). | First. Decides the rest. Result: yes, it works. A live test with one builder and one reviewer in 3 channels (about $0.12) ran the turns together, each on its own branch and worktree, with its own session and cost. What breaks and what the later rows must include is in [Stage 49 findings](#stage-49-findings). |
| Done | **Split a TODO into lanes.** The Manager groups the items: items that touch the same files or depend on each other go in one lane, in order. At most 3 lanes; an item that changes sign-in, dependencies or project-wide config runs alone. | Built on `stage49-lanes` (`1b86baf`); QA passed in round 1. Open question: "runs alone" now gets a lane of its own that runs beside the others; the opstack skill means nothing else runs at the same time. Settled in the loop row below. |
| Done | **Open a work channel per lane.** The Manager opens each lane's channel with the builder and reviewer and its items, from the original branch (`<original>-2nd`, `<original>-3rd`). The original channel is lane 1. | Built on `stage49-lanes` (`21be497`, migration `016_lanes.sql`); QA passed in round 1. The tool is `open_lanes` (one call with the whole plan, so the server can check it); lanes start work at once. Merged into `develop` with PR #9 (migrations `016_lanes.sql` and `017_lane_runs.sql`). |
| Done | **Agents' notes survive lanes writing at once.** Create an empty `MEMORY.md` when an agent's notes folder is made, and hold a per-agent lock for edits under the notes folder; check team memory's shared folder the same way. [Details](#stage-49-findings) | Before the loop row. Built on `stage49-lanes` (`dbe7b66`, worktree `/Users/derekfung/Projects/agent-slack-stage49`); QA passed in round 1 (live, scratch server). Not covered: Codex, Gemini and Grok agents (no hooks) and notes written through Bash. |
| Done | **Each lane runs its own loop.** Builder, then reviewer, up to 3 fix rounds, as a single channel does today. The "no worktrees, no subagents" rule stays for agents; only the Manager makes lane channels. | Built on `stage49-lanes` (`7a834d0`, fix `afc51f2`: a lane's pauses no longer throw away its results; `finish_lane` tells the app a lane has finished); QA passed. Merged into `develop` with PR #9. |
| Done | **Merge the lanes.** When every lane has finished, the Manager merges each fully verified lane branch into the original, one at a time, building after each. Lanes with failures or open issues are skipped and reported. Local only, never pushed. | Built on `stage49-lanes` (`28a0145`); QA passed. Merged with PR #9. |
| Done | **One report.** The Manager posts, in the original channel, which items are done, which are open and why, and which lane branches merged or were skipped. | Built on `stage49-lanes` (`2cd0207`); QA passed. Merged with PR #9. |
| Done | **Update `DESIGN.md`** (how lanes look in the sidebar and on the board) and the tests. | With the rows above. Done in `b4e31d5`, with a "Lane N of M" tag on Projects thread rows and task cards; QA passed. Merged with PR #9. |

#### Stage 49 findings

From the first row (2026-12-07). Works: the turn queue (per channel, no cap or lock across channels), a session per channel, cost per channel, one worktree per branch, the engine switch and the status UI. Breaks or missing, and the row that must fix it:

- **Agent memory is lost when lanes write at once** (`MEMORY.md`, one shared file per agent, no lock; 3 writes lost one line live). Fix: create an empty `MEMORY.md` when the notes folder is made, so Claude reads before it edits; also a per-agent lock for edits under the notes folder. Team memory has the same race. New row below, before "Each lane runs its own loop".
- **A lane branch starts from the main folder's checked-out branch,** not from the original channel's. `addWorktree` needs a start point, and a channel needs to carry its base branch. In "Open a work channel per lane".
- **The Manager can't open lanes** (its work-channel tools are only `list_agents`, `list_tasks`, `create_task`, `add_member`, `remove_member`). Add an `open_lane` channel tool (`shared/src/appTools.ts`). In "Open a work channel per lane".
- **The Manager can't merge or build,** and the merge route always merges into the default branch in the user's own checkout. The merge is server code that merges into the original lane's branch in its own worktree and builds after each one. In "Merge the lanes".
- **Spend triples quietly:** caps are per channel (`maxCostUsd`, 10 turns each). The report shows the combined cost of all lanes. In "One report".
- **The "no worktrees, no subagents" rule** is only given to linked agents. Decision (2026-12-07): give it to every agent in a lane channel.

## Stage 48: projects get their own page, the sidebar is for chats

Planned with the owner on 2026-12-06. Stage 47 put every project and its channels in the sidebar. That leaves no home for a chat with no project (brainstorming, thinking a task through), and the sidebar grows with every project. So the sidebar keeps only chats, and projects move to a page of their own.

**Decided by the owner:**

- **The sidebar has three groups:** Channels (chats with no project), Starred and Direct messages.
- **Projects get a page.** It has a rail item (the `folder` icon). Each project is a group on that page, with its threads inside. A thread is what a channel and a work channel are today; there are no separate "channels" and "branches" inside a project.
- **Starred stays channels only.** A project's thread can't be starred into the sidebar. The two stay separate.
- **Icons carry the difference, not words.** A thread is a `#` (a discussion) or a `branch` (work with a branch, worktree and task card). The word "thread" or "channel" is internal and isn't shown. If the two ever confuse, project threads can use the `#` icon too.
- **Active project work must not get lost.** The rail's Projects icon shows the red needs-you badge and the working dot, and the rail's Activity item keeps counting what needs you.

**From reading the code:**

- Every channel belongs to a project today (`workspaceId`), so a channel has to be allowed to have none. A no-project channel has no folder, branch or worktree, so it never appears on the task board or in a project's usage.
- The "Personal Workspace" project's channels `pm-test`, `qa-channel` and `launch` have branches, so they can't lose their project. Only its `#` discussions (`general`, `Council`) can move to Channels. Check with the owner what to do with the project itself when building.
- **Home is removed** (owner, 2026-12-07: it's not useful now): its rail item, page and route go, and the app opens on Chat. Check what links to it (Home's board links, "Back to Home", the rail's first slot, `DESIGN.md` Home sections, tests) and move or drop each. Its needs-you line has no new home: Activity's badge already counts it.
- A DM's sticky project (the chip above the message box) and the Tasks page's Project filter don't change.
- Opening a channel from Home, Activity, search or a task no longer opens a sidebar group (`revealConversation`). A project thread opens and the Projects page marks it; a no-project channel opens and the sidebar marks it.
- Existing stars on project threads are cleared when this ships; their data is kept.

In the order to build:

| Status | Task | Solution |
| --- | --- | --- |
| Done | **A channel can have no project (server).** Create, list, rename, star and archive work for a channel with `workspaceId` empty. No branch, worktree or card for it. Existing `#` discussions of "Personal Workspace" move to it. | Details above. Built on `develop` (`09edfe9`); QA passed in round 1 (default theme, 1440px). Migration `014`; the old `#general` of Personal Workspace moved, and the project got a new empty main `#general`. No-project channels are always Discuss mode and run in `data/scratch/<id>`. |
| Done | **Create thread asks for the project, or "No project".** The Create menu's channel step offers every project and "No project" (the default when opened from Channels). | After the server row. Built with the row above (`09edfe9`); QA passed in round 1. Create channel never starts on the last project used from the Create menu. A temporary "Channels" group in the sidebar (`loose` in `Sidebar.tsx`) is replaced by the sidebar row. |
| Done | **A Projects page with a rail item.** Each project is a group with its threads (`#` or `branch` icon, working dot, needs-you badge, unread count), opening and closing like today's sidebar groups. The project's menu (settings, team memory, board, create thread, usage, folder) moves to the group head. `visual-designer` plans the layout. | After the Create thread row, and before the sidebar loses its projects. Built on `develop` (`7ff8d44`, fixes `d11735d`, `5027fed`, `761ab8c`); QA passed after 1 revision (default theme, 1440px, one 1024px look). A project thread opened from elsewhere opens its group on the page and is marked. `revealConversation` is gone. |
| Done | **The sidebar shows Channels, Starred and Direct messages.** Projects leave the sidebar. Starring is only offered on no-project channels, and existing stars on project threads are cleared. | After the Projects page exists, so no project is ever unreachable. Built on `develop` (`69774bf`, migration `015` cleared stars on project threads, data kept; `hk-artists` lost its star); QA passed in round 1. Chat's rail badge now counts only what the sidebar shows. |
| Done | **The rail's Projects icon shows what needs you.** The red badge when a project thread needs you, else the working dot. Links to a project thread open it and mark it on the page. | After the Projects page. Built on `develop` (`7f33031`); QA passed after 1 revision. Open: the working dot on the coral rail in the Sunset theme is 2.8:1 (3:1 needed); the builder proposes a `--rail-live` token, waiting for the owner. |
| Done | **A "write" icon for a project's create button.** In a project's group head on the Projects page, the hover + (Create thread in this project) becomes a "write" icon (a square with a pencil, like Slack's compose; add it to `Icon.tsx`). | After the Projects page; queued at the end of the build rows. Built on `develop` (`f7e1b99`); QA passed in round 1. |
| Done | **Remove Home.** Delete its rail item, page and route; the app opens on Chat. Fix every link and `DESIGN.md` section that pointed at it. | Details above. Last of the build rows, before the `DESIGN.md` update. Built on `develop` (`6149d07`); QA passed in round 1. Home-only code is gone (`/api/last-lines`, `/api/conversations-recent`, the Change Manager picker); `home.ts` became `usage.ts` and its saved period key is unchanged. `GET /api/tasks` no longer has an open-only mode. |
| Done | **Update `DESIGN.md`** (Sidebar, Projects page, rail, Create menu, Starred) and the tests that read the sidebar's groups. | With the rows above. Done in `e60189a`, with the rows above; QA passed. |
| Done | **Check live** with a project and a no-project channel, at 1024px, in the default theme only. | Last. QA passed in round 1 on `develop` (`e60189a`): default theme, 1440px (in an iframe, the window can't go below 1600px) and one 1024px look. Rail badges and dots were staged in the page's store, since the real data had nothing waiting. |

## Feedback — 2026-12-06

UX redesigns of four pages, planned with the owner on 2026-12-06: Agents, Home, Activity and Tasks (whose details stay under [Stage 45](#stage-45-a-better-looking-tasks-page)).

**How to build them (owner, 2026-12-06):**

- `visual-designer` plans and builds the UI and layout of each screen, within the decisions in its details. This replaces "plan the screens with the owner first".
- The server and data work each screen needs is its own row below, for a builder, done before the screen that uses it.
- **Don't spend time on the other themes.** Build and check in the default Slack theme only. This overrides "check every theme" in the older notes and in `DESIGN.md`'s checking steps for this work. New colours still come from tokens, so the other themes keep working.

In the order to build. Rows that share files or depend on each other are in one lane, in order:

- **Lane 1:** the Agents page, then Home (both use the status helper that moves out of Home's Team card).
- **Lane 2:** Activity's new items on the server, then the Activity page.
- **Lane 3:** readable task titles on the server, then the Tasks page.

| Status | Task | Solution |
| --- | --- | --- |
| Done | **Lane 1 · The Agents page is a grid of your own agents, like a contact list.** Today your agents are one small row at the top and the expert templates fill the page under it. Instead, the page shows every agent you have as a card, so you can see at a glance what agents you have, how their roles differ, and what they are working on or last worked on. The templates move to the Create agent page. [Details](#agents-page-redesign) | Decisions in the details, approved by the owner on 2026-12-06. `visual-designer` plans the layout. Built on `develop` (`02c92b0`, `7cc4fab`, `e04014d`); QA passed in round 3. The grid shows all 14 agents. A profile opens in place, and Back returns to the grid. The Templates tab has category chips. **For the owner:** the 3 agents with no DM (Assistant, Code Reviewer, Codex Tester) have a disabled Message button, because the app can't start a DM for an existing agent. Adding that is a small new server feature. Teams can't be reached from anywhere now. Follow-up: the faded focus ring on a disabled button is about 2.4:1. |
| Done | **Lane 1 · Home is a quick overview with quick ways back into work.** Today it's overwhelming and not very useful, and its styling doesn't look good. It shows only what needs you (one line), your latest conversations and your projects. Stats and costs move to Account settings, and each project gets its own usage view. After the Agents page. [Details](#home-redesign) | Information approved by the owner on 2026-12-06. `visual-designer` plans the layout and styling. Built on `develop` (`be1b7f3`). QA passed in round 1.<br>• **Home** has a Needs you line, Continue (5 rows) and project cards with Continue in #channel, Create channel and Usage.<br>• **Usage** is a section in Account settings and in Project settings, with a new `&workspace=` filter on `/api/overview` and a new `/api/last-lines`.<br>• **Disabled buttons** fade under a veil, so their focus ring stays at full strength.<br>**For the owner:**<br>• Home's header has a "Usage" link, which Claude added.<br>• A project's Usage leaves out DM replies from before `ran_in` was recorded.<br>• The Manager "Change" picker list has no way in now; use "Set as Manager" in an agent's menu.<br>**Small follow-ups:**<br>• "3 open tasks" doesn't look like a link until you hover.<br>• The green working dots are 2.89:1 against white.<br>• Home counts only live turns as working, while the sidebar also counts queued agents. |
| Done | **Lane 2 · Activity items for what agents do without messaging you (server).** New kinds for problems, work delivered, files created and the Manager's actions, and only the "Needs you" kinds count towards the rail's badge and Home's Needs you. [Details](#activity-page-more-cases) | Decisions in the details, approved by the owner on 2026-12-06. Built on `develop-2nd` (`39e7bbf`, `f7493d0`); QA passed in round 2. The new kinds are `problem`, `pr_opened`, `branch_merged`, `work_done`, `files` and `staff_action`; the Needs you kinds are in `NEEDS_YOU_KINDS` in `shared`. `work_done` stays quiet after a stopped or failed round, or when you watched the round. **Limits for the owner to review:** a PR opened or a branch merged makes an item only when you click in the app, not when an agent does it or GitHub merges. "Files created" counts only successful Write calls with doc or image extensions, so Codex edits and files made through Bash are missed. Cleanup reminders still count as Needs you. |
| Done | **Lane 2 · The Activity page shows the new items, under four tabs.** It keeps Slack's layout and its DMs and @mentions: All · Messages · Needs you · Work. After the server row. [Details](#activity-page-more-cases) | Decisions in the details, approved by the owner on 2026-12-06. `visual-designer` plans how each kind looks. Built on `develop-2nd` (`5beffd5`, `324b23b`). QA passed in round 2. Each kind has its own icon and label. Problems get a red label and a soft red edge. The tabs hold:<br>• **Needs you:** questions, plans, approvals, problems and task events. No DMs or mentions.<br>• **Work:** finished work, PRs, merges, files, task events, Manager actions and cleanup reminders.<br>Only Needs you shows a count. **For the owner:** the rail badge also counts DMs, mentions and cleanup, so it can be higher than the Needs you count, and no number on the page explains the gap. Fixes: a count on Messages, or move cleanup into Needs you. Opening a tab still marks its top item read, an older rule. |
| Done | **Lane 3 · Readable task titles (server).** A task gets a short title like a session name ("Launch page for Hello Minds"), not the channel's slug. [Details](#tasks-page-feedback-2026-12-06) | See "Defaults" in the details. Built on `develop-3rd` (`e1ad962`, `2acf934`, `7dab940`); QA passed in round 3. Both work tools take an optional `title`, trimmed to 80 characters. **Changed rule (Claude's default, for the owner to review):** renaming a channel never renames its card, and a card is renamed only from its detail panel. This replaces stage 39's "rename together". Side effect: the Manager can't rename a task card any more, since it has no task-update tool. |
| Done | **Lane 3 · The Tasks page: better contrast, a clear hierarchy and "Card view".** After readable titles. [Details](#tasks-page-feedback-2026-12-06) | Owner's points in the details. `visual-designer` plans the layout and styling. Built on `develop-3rd` (`84ffafc`, `ec755f4`); QA passed in round 2. The page now has neutral grey lanes (a new `--surface-lane` token, Slack theme only), white cards, and a 17px title that leads, with `lastReport` as one quiet line. The tabs read Card / List, with "Card view" in the tooltip. High priority is soft red, and Medium and Low are grey, in the shared `PriorityBadge`. Portrait faces on task cards are fixed. **For the owner:** please drag a card once by hand, since the review's tool couldn't fully test real mouse drags. |

#### Agents page redesign

Where: `web/src/components/AgentsPage.tsx`, `web/src/agentsPage.ts` and the Agents page rules in `DESIGN.md`.

**Decided by the owner:**

- **One grid of your agents.** Every agent you have, as cards in a grid sized like today's expert cards. There is no separate home row and no "Show all" page: the grid is the page. The Manager always comes first.
- **Profile card, light on status.** Each card shows the face, the name, the role, and a longer description, so roles are easy to compare. Status is light: a dot on the face while the agent works, plus one short line such as "Idle · 2h ago", "Working 4m" or "🌴 On vacation". The card shows the model too, as the expert cards do.
- **A click on the card opens the agent's profile** (`AgentPage.tsx`). Each card also has its own **Message** button, which opens the DM.
- **Create agent** is a primary button in the page's head. It opens the Create agent page on its **Templates** tab, so the experts are still the first thing you see. An **Import** button beside it opens the same page on its Import tab.
- **Toolbar:** a search box (name and description), status chips with counts (All, Working, Idle, On vacation), and today's Sort (Last used, Last created, A–Z, Z–A).
- **"Explore our experts" leaves the Agents page.** The Create agent page's Templates tab already has the same grid, chips and search (`TemplatesTab` in `NewAgentPage.tsx`).

**From reading the code:**

- Home's Team card (`Team` in `HomePage.tsx`) already works out Working (with the channel and its last line), Idle (channel count, last reply) and On vacation. Move that into one shared helper for both pages, so they never disagree.
- "Idle · 2h ago" comes from `GET /api/agents-last-used`, which exists. The status line needs no new endpoint.
- `NewAgentPage` has a path "opened from a template card on the Agents page: just the form, no side tabs", and the hidden Teams link points back to the Agents page (`toTeams`). Both lose their reason once the templates leave. Check them when building.
- `AdminModal.tsx` says "Create one on the Agents page first". It still holds, since Create agent stays on the page.
- Tests: `web/test/stage30.test.ts` covers the sort and the template search.

**Also approved by the owner (suggested by Claude):**

- The card's `⋯` menu (View profile, Edit settings, Status, Delete agent) stays visible instead of showing only on hover.
- The name and the Manager badge never cut each other off. Today the card shows "oscary…".
- Sorting by Last used shouldn't move cards while you look at the page. Today the row reorders each time a turn starts or ends.
- With only the Manager, a hint points to Create agent. Loading uses skeletons shaped like the cards.
- Update `DESIGN.md`: the Expert cards, All agents grid and Card rows, and the "Your agents row" line under Motion.

#### Home redesign

Where: `web/src/components/HomePage.tsx`, `web/src/home.ts`, `web/src/components/AccountSettingsModal.tsx` and the Home row in `DESIGN.md`.

Why, from the owner: Home isn't really useful and is a bit overwhelming. It should give a quick overview of the projects and agents, and a quick way to continue a project or a chat with an agent. The current styling doesn't look good either and needs better styling.

**Decided by the owner (the information, not the layout yet):**

- **Needs you, as one line:** "2 things need you →", which opens Activity, or a quiet "All caught up". Not a list.
- **Continue:** your latest conversations, channels and DMs mixed, newest first. Each shows its project, its last line, and whether an agent is working there or waiting on you. One click reopens it. Suggested: 5 rows.
- **Projects overview:** one per project, with what's happening (agents working, open tasks, waiting on you), when it was last active, a way to continue its latest channel, and Create channel. A project isn't a page (stage 47), so "continue" opens its latest channel.
- **Stats and costs leave Home** for a **Usage** section in Account settings (`AccountSettingsModal.tsx`): the Weekly / Monthly / All time switch, cost, replies, tasks finished and cost by channel, as on Home today.
- **Each project also has a detail view of its own usage:** the same figures for that project only. Suggested, not yet confirmed: a Usage section in Project settings (`WorkspaceSettingsModal.tsx`) that matches the one in Account settings, opened from the project's ⋯ menu and from its line on Home. Stage 47 says a project is a group, never a page, so a full project page would change that rule: decide with the owner.
- **Everything else leaves Home too:** the Open tasks card (Tasks covers it), the Team card (the [Agents page](#agents-page-redesign) covers it) and the Manager card with its portrait. The owner didn't pick a message box to the Manager.

**From reading the code:**

- Home today is `NeedsYou`, `Stats`, `Tasks` and `Team` in a left column, and `AssistantCard` on the right (`HomePage.tsx`).
- The Manager card's **Change** link opens `AdminModal.tsx`. Every agent's menu still has Set as Manager, so that stays reachable. Check that nothing else only lives on that card.
- The Team card's working / idle / vacation logic moves to a shared helper for the Agents page (see [Agents page redesign](#agents-page-redesign)). Continue and Projects can use it for "working" and "waiting on you".
- Needs you counts every unread Activity item today. Keep it in step with the [Activity](#activity-page-more-cases) decision on which kinds count.

**Defaults for the build (Claude's, under the owner's 2026-12-06 instruction to build; the owner can revise them):**

- `visual-designer` plans the layout, the styling and the empty states (no project yet, no conversations yet).
- Continue shows 5 rows.
- A project's usage is a **Usage section in Project settings** (`WorkspaceSettingsModal.tsx`), not a page, which keeps stage 47's rule. Its line on Home and its ⋯ menu open it.
- Account settings' Usage section reuses Home's Stats code (`Stats` in `HomePage.tsx`, the stats endpoint) for every project together.

#### Activity page: more cases

Where: `web/src/components/ActivityPage.tsx`, `web/src/activity.ts`, `server/src/activity.ts` and `ActivityKind` in `shared/src/index.ts`.

Why: the page came from Slack and only covers messages. Today the owner's feed has 39 items: 25 mentions, 8 DM replies, 5 questions, 1 approval and no task events. Most of what agents do never reaches it, because it doesn't come as a mention or a DM.

**Decided by the owner:**

- **Keep Slack's behaviour.** DMs and @mentions stay in the left column, with the chat on the right.
- **Rule for a new case:** something happened that you'd want to know about, and it has a conversation to open on the right.
- **Add these four:**
  - **Problems:** a reply that failed or stopped (usage limit, missing engine, crash), a task that couldn't start (a busy branch, say), an agent that hit its cost cap.
  - **Work delivered:** a PR opened, a branch merged and ready to archive, agents finishing work in a channel (today a finished reply only counts in a DM).
  - **Files created:** an agent creates a deliverable such as an image, mockup, doc or PDF. Code edits don't count: Code changes covers them. Opening the item shows the chat at that message.
  - **Manager actions:** it opened a work channel for your request, with who it added. Lesson reviews and cleanup reminders are already items.
- **Tabs, by what you do with the item:** All · Messages (DMs and @mentions) · Needs you (approvals, questions, plans, problems) · Work (delivered, files, task events, Manager actions). Unreads only stays.
- **Left out on purpose:** every task status change (that's Tasks), "agent started working" (the status bar) and cost summaries (Home).

**From reading the code:**

- Items are made in `server/src/activity.ts`: agent messages through `kindOf` (ask, plan, cleanup, mention, DM reply), approvals from the event bus, task items from `taskChanged` and `taskReady`.
- Problems are already known to the server but make no item: `turn.error`, `turn.done` with `outcome: 'failed'` or `'stopped'`, and the task's `startError`.
- Files an agent wrote come from its tool calls (`FileCards.tsx` builds cards from a message's blocks), so "files created" can be found from a finished reply.
- A PR opened sets the task's `prUrl`. Merged and "ready to archive" come from the stage 43 report-back (`server/src/taskFlow.ts`).
- Home's Needs you card and the rail's badge count every unread item. The new kinds would add to them.

**Defaults for the build (Claude's, under the owner's 2026-12-06 instruction to build; the owner can revise them):**

- **The rail's badge and Home's Needs you count only the Needs you kinds** (approvals, questions, plans, problems, tasks waiting on you or in review), plus DMs and @mentions as today. A file, a PR or a Manager action never shows as needing you.
- **Every item opens a conversation on the right:** the one it happened in, scrolled to its message when it has one. A failed start opens the task's channel.
- **"Files created" means files an agent wrote that aren't code:** images, PDFs, HTML, Office documents and Markdown. At most one item per reply, listing every file.
- `visual-designer` plans how each kind looks in the list (icon, label).

## Feedback — 2026-12-05

Everything planned with the owner on 2026-12-05, in the order to build. The stage numbers are only names.

1. [The modal close button](#modal-close-button): small, and it changes one shared component.
2. [Stage 46](#stage-46-styles-from-tokens-ui-from-shared-components), tokens and shared components: before the new screens, so they are built from them.
3. [Stage 45](#stage-45-a-better-looking-tasks-page), the Tasks page. Its concept images can be made at any time.
4. [Stage 44](#stage-44-see-what-agents-are-working-on), what agents are working on: needs nothing from stages 42 and 43.
5. [Stage 42](#stage-42-new-onboarding-with-the-manager), onboarding: brings the Manager on Codex, My Workspace and the new names.
6. [Stage 43](#stage-43-a-channel-is-one-piece-of-work), channels: builds on stage 42.
7. [Stage 47](#stage-47-all-projects-in-one-sidebar), all projects in one sidebar: after stage 43, and built from stage 46's shared components. Its Tasks change (every project on one board) touches the same page as stage 45, so build stage 45 first or do both together.

Items 1 and 2 wait until the `feedback-2026-12-04-todo` branches are merged, because they change the same files. "Manager" and "project" are the names from stage 42. Until it is built, the app says "admin" and "workspace".

| Status | Task | Solution |
| --- | --- | --- |
| Done | **Move the close button into the top right corner of every modal.** Today it sits away from the corner, with a lot of empty space above it and to its right. [Details](#modal-close-button) | |

#### Modal close button

- **Cause, from reading the code:** the button sits inside the title row (`ModalHead` in `web/src/components/Modal.tsx`), so it gets the title's 20 to 28px padding, plus 6px of empty space around the × in its own box. The × ends up 26 to 34px from the edges, and it differs per modal because each one sets its own padding.
- **Fix it once in `ModalHead`:** the button has its own place in the corner, with the same small distance to the top and the right edge in every modal (suggested: 12px), whatever the title's padding is.
- The title keeps its place, and a long title never runs under the button. With a title of two lines, the button stays in the corner.
- `TeamModal.tsx` builds its own title row. Give it the shared one. Check the file panel (`Viewer.tsx`) and the task detail panel (`TaskDetail.tsx`) too, so their close buttons match.
- Check every modal, the small confirm dialogs included, and add the position to the Modal row in `DESIGN.md`.

**Review on `codex/dec-05-todo`:** Chrome checked the shared modal variants, the file and task panels, the image lightbox, and a four-line title. The close target kept a 12px inset. Team and Viewer cases used a scratch fixture.

## Stage 47: all projects in one sidebar

Planned with the owner on 2026-12-05. Today the app shows one project at a time, like Slack's workspaces: you switch with the logo on the rail or the name at the top of the sidebar. But projects here are small and all the owner's, agents already work across projects, and since stage 43 a channel is one piece of work, much like a Codex thread. Switching costs a click and hides what happens elsewhere. So Chats shows every project at once, each as a group with its channels under it, like Codex.

In the order to build:

| Status | Task | Solution |
| --- | --- | --- |
| Done | **Every project in the sidebar, as groups.** Starred, Direct messages, then Projects; each project opens and closes, with its channels ordered by what's active. [Details](#sidebar-groups) | |
| Done | **No more switching.** The project logo leaves the rail and the sidebar's top reads "Chats". Nothing depends on a selected project. [Details](#no-selected-project) | Rail, sidebar and links in `6489805`/`ab6b04b`; the selected project removed everywhere (store, API, server setting, Manager tools) in `a78b6ff`. |
| Done | **Direct messages without a project.** Each DM has a sticky project, shown and changed with a chip above the message box or a `#project` mention; "No project" is a scratch folder. [Details](#direct-messages-without-a-project) | |
| Done | **Tasks covers every project**, with a Project filter. [Details](#tasks-across-projects) | |
| Done | **Create channel asks for the project.** [Details](#create-channel-in-a-project) | |
| Done | **Archived channels leave the UI.** Data kept, no list, no Unarchive. [Details](#archived-out-of-sight) | |
| Done | **Links open the right group.** A channel opened from Home, Activity, search or a task opens its project's group and marks the row. [Details](#links-open-the-group) | |
| Done | **Update `DESIGN.md`**: Project switcher, Create menu, Manager, archive and cleanup, Drag to reorder, Home's board links, the Tasks page and task cards, the rail's icons. | |
| Done | **Check live** with two projects. [Details](#stage-47-live-check) | Final QA on merged `develop` (`a78b6ff`): all seven themes, Claude and Codex DMs, 1024px. Add project… from the DM chip was staged (the native folder dialog can't be driven). |

```
Chats                         [+]
★ Starred
   ⎇ dec-05-todo     agent-slack
   Builder
Direct messages
   👑 Manager
   Builder  ●
Projects                      [+]
 ▾ agent-slack       ● 2   [+][⋯]   ← + and ⋯ show on hover
     # general            2         ← always first
     ⎇ dec-05-todo        ⚠
     ⎇ stage-44-activity  ●
     ⎇ fix-modal
     ⎇ tokens
     Show more (4)
 ▸ opstack           ● 1
```

**Stage 43 stays as it is.** The owner first asked for channels that switch between discussion and work at any time, then left the choice to Claude when it was pointed out that stage 43 had just dropped discussion channels. Claude kept stage 43: it is built and the server enforces it, and with a project now only a group and never a page, the pinned `#general` is the project's front door, where you ask the Manager for work. Discuss and Plan modes already let any channel talk without changing files. The owner can still reverse this.

#### Sidebar groups

- **Sections, top to bottom:** Starred, Direct messages (the Manager first), Projects. No Channels or Discussions sections, and no Archived row.
- **Starred covers every project.** A starred channel shows its project in small text after its name, and is still listed in its project.
- **A project is only a group, never a page.** The chevron and the name both open and close it. On hover its row shows a + (create a channel in this project) and a ⋯: Project settings, Team memory, Open board, Create channel, and what `workspaceMenu` in `menus.ts` has today.
- **Projects are in the owner's own order**, dragged like the other rows. A new project goes to the bottom. Needs a saved position on projects: today only conversations have one.
- **Inside a project:** `#general` first, then the channels that need you or where an agent is working, then the rest by latest message. These rows aren't dragged.
- **Show more:** an open project shows 5 channels, then "Show more (n)". A channel that needs you or has an agent working is never hidden behind it, even if that makes 6 or 7.
- **A channel row** is its icon (`#` for `#general`, a branch for a work channel), its name, and one thing on the right: the needs-you mark, else the working dot, else the unread count. One line.
- **A closed project row** shows a working dot when an agent is busy in any of its channels, and the count of unread and needs-you items in it. `RowEnd` and `badgeFor` already give these per channel; add them up.
- **Which groups are open is remembered** in this browser. Today the sections' open state is only `useState` in `Sidebar.tsx`.
- A project whose folder is missing on this laptop gets a warn mark on its row, which opens the same Fix it prompt as the banner (`resolveMissingFolder`).
- **Code:** `visibleConversations` in `web/src/store.ts` filters to the selected project; group by `workspaceId` instead. Order is `conversations.position` per `sidebarColumn()` in `shared/src/index.ts`: keep it for Direct messages and Starred.

#### No selected project

- Remove the logo stack (`WorkspaceSwitcher`) from the rail and the name (`WorkspaceName`) from the sidebar's top. The rail starts with Home.
- The sidebar's top reads "Chats", with the + Create menu as today (Create agent, Create channel, Create project). Create channel is never greyed out while a project exists. Projects' + creates a project.
- `selectedWorkspaceId`, `selectWorkspace` and `applyWorkspace` in `store.ts`, and the `selected_workspace_id` setting on the server, go. These switch project before opening something and lose that step: `showInChat`, `jumpToMessage`, `openTask`, back and forward in `nav.ts`, hash links, `notify.ts` and Home's board links.
- Project settings (`WorkspaceSettingsModal.tsx`) and Team memory open for the project they were opened from, not a selected one.
- The missing-folder and needs-path banners (`LaptopBanners.tsx`) use the open channel's project only.
- Also check `deleteWorkspace` and `addWorkspace` in `store.ts`, `sidebarHints` in `onboarding.ts`, first-run setup, and the task reload on reconnect, which all read the selected project.

#### Direct messages without a project

- Today a DM runs in the selected project: `Conversation.workspaceId` is null for DMs, and they "follow the selected workspace" (`selected()`, `workspaceFor` and `pin` in `server/src/workspaces.ts`; `FolderField.tsx`). Each turn runs in that project's worktree on `chat/<agent>`, and resumes one engine session per project (`scopeFor`). An engine can't change folder mid-turn, so the project is settled **before** each turn.
- Decided by the owner on 2026-12-05, after going through the options:
  1. **Sticky project.** A DM stays in the last project it used. No extra model call to guess.
  2. **A chip above the message box** shows it ("in agent-slack ▾") and changes it on click. Typing a project as a `#mention` in a message (`#opstack`, picked from a popover like the @ mentions) also moves it, for that message and after. Each move is a centred system note in the chat ("Moved to opstack"), and replies show the project next to the agent's name.
  3. **The recent chat goes along.** Moving to a project gives the agent the last messages of this DM (a short summary when it's long) as it starts there. Coming back resumes that project's old session, plus what was said elsewhere since.
  4. **"No project" is allowed**, last in the chip's menu. The agent runs in its own empty scratch folder in the app's data folder and can't touch a repo. A new DM starts here, so nothing asks before the first message.
  5. **Work stays where it is today:** small changes happen right in the DM, on `chat/<agent>` in that project's worktree. Bigger work moves to a work channel when you ask.
- To check while building:
  - Save the DM's project on the conversation (a `workspaceId` that the DM now owns, instead of following a selection), so it survives reloads and syncs to the other laptop.
  - **The per-DM folder override (`cwdOverride`) goes** (owner, 2026-12-05). The chip's menu ends with "Add project…", which opens Create project with its folder picker and moves the DM into the new project. An existing override becomes the project with that folder, adding it as a project when there is none.
  - Every engine (Claude, Codex, Gemini, Grok) runs in the scratch folder and in each project's worktree, with its sandbox allowing that folder only.
  - A `#mention` of a project whose folder is missing on this laptop asks to fix it first (`resolveMissingFolder`).

#### Tasks across projects

- One board with every project's tasks. Each card shows its project (the `.ws-tag` that Home uses), and a Project filter (`Select.tsx`, "All projects" first) narrows it. A project's ⋯ → Open board opens it filtered to that project.
- `useTasks` in `web/src/tasks.ts` holds one `workspaceId`, and `handle` drops events from other projects. `GET /api/tasks` (`tasks.listOpen`) returns only open tasks, so the board needs an endpoint for all of them. New task needs a project field, filled in from the filter when it is set.
- `TaskDetail.tsx` reads the selected project too.
- Fits with [stage 45](#stage-45-a-better-looking-tasks-page): its concept should show cards from two projects.

#### Create channel in a project

- `NewChannelModal.tsx` shows the selected project read-only. Make it a Project select, filled in with the project whose + opened it, or else the last one used. Same for `TeamModal.tsx`.
- The store's `createChannel` uses the selected project; give it the project as an argument.

#### Archived out of sight

- **Decided by the owner:** archived channels keep their data (summaries, cost, the learning review), but there is no way back to them in the UI.
- Remove the Archived row, `ArchivedModal.tsx`, Unarchive in menus, and the "Unarchive to reply" button on `.archived-bar`. An archived channel opened from an old link or from search stays read-only.
- Keep the archive endpoints and the cleanup card, including its Undo, which works right after cleaning up.
- Stage 43's [archive confirmation](#archive-confirmation) says the channel and card "can be brought back". Change it to say they leave the sidebar and the board for good, and that the history is kept.

#### Links open the group

- Opening a channel from Home, Activity, search, a notification, a task or a link opens its project's group if it was closed, marks the row, and scrolls it into view. Other groups stay as they were.

#### Stage 47 live check

- With two projects in Chrome on 4999: both show at once; closing a group shows its badges; an agent starting work moves its channel up and keeps it above Show more; Starred works across projects; dragged projects keep their order after a reload.
- Tasks shows both projects, the filter works, and Open board from a project's ⋯ opens it filtered.
- A new DM starts in No project (scratch folder). The chip and a `#project` mention move it, with a note in the chat; the agent remembers what was said before the move; it works on `chat/<agent>` in that project, never on main. Checked on Claude and Codex at least.
- A link into a closed project opens its group and marks the row. Nothing archived shows anywhere.
- All seven themes, and `npm test` passes, `themeContrast.test.ts` included if a token is added.

## Stage 46: styles from tokens, UI from shared components

Asked by the owner on 2026-12-05: styles come from the token CSS and UI from the component library, with no hard-coded styles or one-off components. Whoever does this decides whether to reuse, merge or create, using the [rules below](#reuse-or-create).

**When:** after the `feedback-2026-12-04-todo` branches are merged, because this touches almost every UI file, and before the new screens in stages 42 to 45. Stage 36 adds its own checks to `web/test/design.test.ts`, for motion and gradients: keep them together.

| Status | Task | Solution |
| --- | --- | --- |
| Done | **Audit.** Go through every component and stylesheet and list each hard-coded value and one-off component, with the decision for it: reuse, merge or create. Save it in `docs/`. [Starting point](#audit-starting-point) | |
| Done | **Tokens.** Replace the hard-coded values and add the few tokens that are missing. | |
| Done | **Components.** Build the shared ones, move every screen to them, and delete the one-offs and unused CSS. | |
| Done | **Keep it from drifting.** Extend `web/test/design.test.ts` so new hard-coded values and one-off buttons or inputs fail the tests. Update `DESIGN.md` with every shared component and when to use it. | |
| Done | **Check.** Every screen before and after, at 1024px and 1600px, in every theme. Apart from small shifts to the nearest token, nothing should look or behave differently. | Compared every theme at both widths on the main screens and nine dialog/editor states. Seven secondary states were sampled in Slack and Dark. No material regressions found. |

**Review on `codex/dec-05-todo`:** the [audit](/private/tmp/agent-slack-dec05/docs/stage-46-style-audit.md) inventories the baseline. Chrome checks found the existing keyboard flows working. The main-screen screenshot matrix is captured at both widths in seven themes. Additional dialog and editor combinations still need matching captures. The Check row remains open.

#### Audit starting point

Rough counts from `main` on 2026-12-05. The audit should recount.

- **Colours are in good shape.** A test already stops raw hex colours. About 11 lines in `theme.css` still have see-through colours written by hand, some of which may be fine.
- **Spacing has no tokens.** `DESIGN.md` lists the steps (4, 6, 8, 10, 12, 16, 20, 24, 32px), but the CSS writes them by hand and also uses others, such as 14px (36 times), 3, 5, 9, 18, 22 and 28px.
- **Type and shadows:** about 10 font sizes and 10 shadows are written by hand.
- **Buttons:** of about 200, some 70 don't use a shared button class, and they have about 50 different class names between them. Some are right as they are, such as clickable cards and menu rows.
- **Most shared pieces are only CSS classes.** There is no Button, Pill, Card, Tabs or text field component, so each screen puts them together itself.
- **CSS classes:** about 430 of 585 are used in only one component file. Many are just page layout. Look for the ones that redo something shared.
- **Inline styles:** about 30. Those set at run time are allowed (an agent's colour, a dragged width).

#### Reuse or create

- **Reuse** when an existing token or component does the job, or when the value is so close that nobody would notice the change. 14px spacing becomes 12 or 16px.
- **Merge** components that do the same thing with small differences into one, with variants.
- **Create a token** only when the value has a role of its own and is needed in two or more places. Name it for its role, and give it a value in every theme that needs one.
- **Create a component** when the same thing is built in two or more places, or when it has behaviour that must be the same everywhere, such as focus, keyboard or loading.
- **Leave it** when it is really used once and only does layout, built from tokens and shared components.

Decided from the counts above:

- Add spacing tokens for the steps in `DESIGN.md`.
- Make real components of the basic pieces: Button, IconButton, text field and text area, Tabs, Pill and Card. They start from today's classes, so the look stays.

Assumed, not stated by the owner: "component library" means our own shared components. `DESIGN.md` rules out shadcn and other outside libraries, and that stays.

## Stage 45: a better looking Tasks page

Asked by the owner on 2026-12-05: the page looks ugly, the colour contrast is poor, and it doesn't look like Notion or Linear.

Re-planned with the owner on 2026-12-06. The first concept images (from a Codex session) were rejected, and the WIP branch built toward them, `stage-45-tasks-restyle` (`bee1a7c`), was never merged and is not to be merged. It also conflicts with stage 47 now. The open work moved to [Feedback — 2026-12-06](#feedback--2026-12-06) (Lane 3), and its details stay here.

| Status | Task | Solution |
| --- | --- | --- |
| Dropped | ~~Concept images with `generate-concept-ui`, then build them with `image-to-code`.~~ The images ([card](ref/output/tasks-card-desktop-v1.png), [list](ref/output/tasks-list-desktop-v1.png)) were rejected on 2026-12-06. | |

#### Tasks page feedback (2026-12-06)

**From the owner, about the live page:**

- **The colour contrast is poor.**
- **"Board" becomes "Card view"**, with the `grid` icon (four rounded squares, already in `Icon.tsx`).
- **The information is grouped messily and the hierarchy is weak.** It needs better styling. Important information is larger and stands out more.
- **There's not enough context about what a task is.** Today a card only has the branch name ("launch", `chat/launch`), so you can't tell what it is about.

**Decided by the owner:** the context is a **short, readable task title, like a session name** ("Launch page for Hello Minds", not "launch"), not a longer summary. The channel name and branch become secondary details.

**From reading the code:**

- Today every task made automatically gets the channel's name as its title and an empty description: a work channel opened by the Manager (`server/src/channels.ts`, ~line 172), "Make this a task" (~line 334) and the migration of older work channels (`server/src/admin.ts`, line 76). The owner's four tasks came from that migration. Only the New task form takes a description. So a readable title has to be **written by something new**, such as the Manager when it opens the work channel. Existing tasks need one too.
- `lastReport` exists: the first line of the Manager's latest message in the task channel (`server/src/taskFlow.ts`, line 62). The card doesn't show it today. It's empty on the owner's tasks because the Manager hasn't spoken in those channels since.
- The card is `TaskCard` in `web/src/components/TaskBoard.tsx`. It shows the title, project, priority, branch, channel, PR, cost, who works on it, "Waiting on you" and a start error.

**Defaults for the build (Claude's, under the owner's 2026-12-06 instruction to build; the owner can revise them):**

- **Who writes the readable title:** the Manager, when it opens a work channel. Its tool takes a short title (a few words, like a session name) as well as the channel's slug. The task gets the title, and the channel and branch keep the slug. "Make this a task" and the New task form already take a title. Existing tasks keep their names until renamed by hand in the detail panel; there's no automatic backfill.
- **The card shows the latest update** (`lastReport`) as one quiet line when there is one.
- `visual-designer` plans the card's layout and hierarchy, the columns and contrast, and the List view, in the default Slack theme only.

#### Tasks page concept

- **Look:** clean and calm like Notion and Linear, but still our app: our tokens, type and components from `DESIGN.md`. Use Notion and Linear for layout and feel only, not their brand.
- **Reference from the owner:** `.ref/tasks.png`, a task board from another app. Attach it to the Card view concept as a layout and style reference.
  - **Take from it:** full-height neutral grey columns with white cards that stand out from them, a small status dot and a count in each column head, short cards with a title and one quiet line under it, round soft corners, and a board that uses the full width.
  - **Don't copy:** its brand, its black buttons (ours come from `DESIGN.md`), or its light grey small text and faded Done cards, which are hard to read.
  - **It shows things our tasks don't have:** a "Needs you" column, progress bars, Approve and Review buttons on cards, start times and filters. They stay out of the concept unless the owner asks for them.
- **To decide by the owner:** a "Needs you" column. Tasks that wait on the user only have a small "Waiting on you" label today. Until the owner answers, the concept keeps today's four columns.
- **Views:** "Board / List" becomes "Card / List", with better icons for both.
- **Contrast, seen on the live page:** the column colours are so pale they hardly stand out from the white page, the cards blend into them, and the priority, status and branch labels are all pale too, so nothing leads the eye.
- **Content stays the same** as today: title, priority, branch, channel, PR link, cost, who is working, "Waiting on you" and a start error. No new features in the concept.
- Show it with enough tasks in every column to judge it. The owner's real workspaces have only a few, all in In progress.
- Images go to `ref/output/`, where the skill saves them. The owner doesn't want this in `.gitignore`: add `/ref/` to `.git/info/exclude`, where `/.ref/` already is. That file isn't shared, so the other laptop needs it too.
- Assumed, not stated by the owner: the Card view keeps the four status columns and dragging cards between them, as in the reference. Only its name, icon and look change.

#### Tasks page build

- Everything that works today keeps working: dragging, right-click menus, the detail panel, keyboard use, and the empty and loading states. Give the detail panel the same look.
- Text has at least 4.5:1 contrast and icons 3:1. Owner, 2026-12-06: check the default Slack theme only; don't spend time on the other themes.
- Check it at 1024px and 1600px, with no tasks, a few, and many.
- Update the Tasks parts of `DESIGN.md`: the view tabs and their icons, and the task cards.

## Stage 44: see what agents are working on

Planned with the owner on 2026-12-05. Agents say they are taking a task before they start, a status bar shows who is working on what, and clicking an agent opens a panel with its work, like in Claude Code. It works the same in channels and direct chats.

In the order to build. The first version is everything up to and including the panel's Activity. The team map and Changes come right after.

| Status | Task | Solution |
| --- | --- | --- |
| Done | **Live work survives a reload.** Today a running agent disappears from the screen after a page reload until it finishes. The bar and the panel both need this. [Details](#live-work-after-a-reload) | |
| Done | **Agents reply before they start.** One line saying what they'll do, then the work. [Details](#reply-before-starting) | |
| Done | **Status bar above the message box.** Stacked avatars, how many agents are working, and a loading animation. Clicking it expands to one row per agent with what it is doing. [Details](#status-bar) | |
| Done | **Right panel: Activity.** Clicking an agent's row opens its plan, steps and commands, live. [Details](#right-panel) | |
| Done | **Right panel: team map.** A live picture of who gave work to whom. Dots travel along the lines when a task is handed out, and back when it's done. [Details](#team-map) | |
| Done | **Right panel: Changes.** The files the agent edited, with added and removed lines in color. [Details](#changes-in-the-panel) | |
| Done | **Check live** with Claude and Codex agents, in a channel with three agents working at once and in a direct chat: the first reply, the bar, the panel, the team map (a task in steps, and an @mention), a reload halfway, and stopping one agent. | |

**Review on `codex/dec-05-todo`:** transport and store tests covered snapshot ordering. Staged Chrome checks covered restoration, keyboard disclosure, direct-chat typing, separate worker Stop, command output and reopening a completed trace. A real Claude SDK turn posted its own update before its command could run. The separate live Chrome check passed three concurrent Claude and Codex turns, refresh and reconnect, an individual stop, a THEN dependency, @mentions, a quick direct reply, and a persisted direct-chat diff.

#### Live work after a reload

- The browser is the only place that keeps a running agent's steps (`liveTurns` in `web/src/store.ts`). After a reload or a lost connection it starts empty, and new steps of an agent it doesn't know are ignored.
- The server keeps the steps and text of every running agent, and sends them when a page connects. No step may be lost or shown twice between that and the live events.

#### Reply before starting

- The rule exists (`progressLines` in `server/src/prompt.ts`: start with one line confirming what you'll do), but it is only an instruction, so agents can skip it.
- **Claude agents:** enforce it. Until the agent has posted that line with `post_update`, changing files and running commands is refused, with a message telling it to post first. This goes for every turn that does work, fix rounds included.
- **Codex, Gemini and Grok:** they can't be blocked this way, so it stays an instruction. The status bar shows what they are doing either way.
- The line is the agent's own words. The app never writes one in its name.
- A question, a discussion or advice with no work gets a normal answer, as today.

#### Status bar

```
(D)(Q)(U)  3 agents working ◌                              ⌄
─────────────────────────────────────────────────────────────
(D) Developer    Build the login form · editing login.tsx   ›
(Q) QA Reviewer  Write the login tests · running tests      ›
(U) Designer     Check the spacing · reading theme.css      ›
Next: Copywriter
```

- It replaces the "thinking…" bubble (`LiveIndicators.tsx`) and the "Running: … · Next: …" line (`QueueStrip.tsx`), so there is one place to look. Three [known limits](#agents-routing-and-turns) about the queue strip (who it lists, one round at a time, the × only there) may go away with it: check them and close the ones that do.
- **Collapsed:** stacked avatars, the number of agents working, and the loading animation.
- **Expanded, inline:** one row per agent with its task and what it is doing right now, in plain words. Agents still waiting are listed after "Next".
- **The task** is what the Manager assigned. Without an assignment, it is the agent's own first line.
- **Stopping one agent** moves from the × in today's line to its row. Stop in the header still stops everyone.
- An agent waiting for an answer or an approval says so, and doesn't count as working.
- In a channel the bar shows as soon as anyone starts, the Manager included while it decides who takes the work.
- In a direct chat it shows once the agent does real work. For a quick answer, the typing dots are enough.
- With reduced motion turned on, the animation doesn't move. The bar and its rows work with the keyboard.

#### Right panel

- It sits beside the chat, so the user can keep reading and typing. Today's file panel covers the chat, so this needs a new layout. In a narrow window it opens over the chat instead.
- **Header:** the agent, its task, how long it has been working, and Stop.
- **Activity:** the plan, each step, and the commands with their output, in order and live. It follows the newest step until the user scrolls up.
- Clicking another agent's row switches the panel to that agent. When the agent finishes, the panel stays open and shows that it is done.
- It also opens from a finished reply, to see how the work was done.
- A Mind doesn't work on this Mac, so it has no commands or file changes to show.
- Add the status bar and the panel to `DESIGN.md`.

#### Team map

```
                    You
                     │
              (Manager)
             ╱       │        ╲
         ● ↓       ↑ ●         ┆
         ╱           │          ┆
   (Developer)  (Designer)  (QA Reviewer)
    ◌ working     ✓ done      waiting
   Login form   Spacing check  after Developer
```

- **Two levels in one panel.** "Team view" in the status bar opens the map. Clicking an agent in the map, or its row in the bar, opens its Activity, with a way back to the map. A direct chat has no team, so it goes straight to Activity.
- **Who is on it:** the user, the Manager, and the agents taking part in the current round. Other channel members are left out.
- **Lines show who really gave the work.** From the Manager when it assigned it, from the user when they wrote `@Developer`, and between two agents when one brought in the other.

| What happens | What the map shows |
| --- | --- |
| A task is handed out | Dots run from the giver to the agent |
| The agent works | Its line stays lit and a ring moves around its avatar |
| It finishes | Dots run back to the giver, and the agent gets a check |
| It waits for another agent | A dashed line, with who it waits for |
| It waits for the user | It says so, like its row in the bar |
| It fails or is stopped | It says so, with no dots and no check |

- **Dots move only on a hand-over or a return**, for a second or two. They never run all the time: with several agents that is too much motion, and it hides when something really happens.
- A fix round hands work to the same agent again, so its dots run again.
- Opened halfway or after a reload, the map shows how things stand now and doesn't replay old dots.
- After the round, the map stays as it ended until the next one starts.
- The server has to send hand-overs and returns as events of their own. Today an assignment is only text in the Manager's message (`parseRoutingReply` in `server/src/routing.ts`), and the browser knows which agents run and wait, but not who gave them the work.
- With reduced motion turned on there are no moving dots or rings: the line and the status change instead.
- It has to fit the panel's width with one agent and with eight. Add the map and its motion to `DESIGN.md`.

#### Changes in the panel

- It shows this agent's own edits. The channel's Changes tab (`ChangesPanel.tsx`) stays the full picture of the branch, and the panel links to it.
- Claude's edits include the old and new text. Codex only reports which files changed, so the app has to compare the file before and after. Check what Grok and Gemini report.
- It has to work without git too, for My Workspace.
- **Limit:** agents in a channel share one folder. A change made by a command, or two agents editing the same file at once, can't always be tied to one agent. Don't guess: leave it to the Changes tab.
- Save the changes with the reply, so they still show when it is opened later. Very large ones are cut, and say so.

## Stage 43: a channel is one piece of work

Planned with the owner on 2026-12-05, after Stage 42, and written with its new names (Project, Manager). A channel opens when a piece of work starts and is archived when it's done. Each project also has one main channel that always stays, for everything that isn't work yet.

| | Main channel | Work channel |
| --- | --- | --- |
| How many | One per project, created with it | One per piece of work |
| For | Ideas, questions, planning, requests | Doing the work |
| Branch | None | Its own, with the same name as the channel |
| Task card | None | One |
| Ends | Never | Archived when the work is done |

In the order to build:

| Status | Task | Solution |
| --- | --- | --- |
| Done | **A main channel in every project.** Created with the project. Existing projects get one too. [Details](#main-channel) | |
| Done | **Drop discussion channels.** Discuss mode stays, in `#general` too. [Details](#discussion-channels) | |
| Done | **Same name for the channel and its branch.** `#login-page` works on the branch `login-page`. [Details](#opening-a-work-channel) | |
| Done | **The Manager opens work channels.** Asked for work in the main channel, it opens a channel for it, adds the right agents and posts a link. [Details](#opening-a-work-channel) | |
| Partial | **Report back and archive.** The result is posted in the main channel, and an Archive button shows as soon as the work is merged. [Details](#finishing-a-work-channel) | Local Git merge verified. The GitHub merge check is in [Follow-ups from finished stages](#follow-ups-from-finished-stages). |
| Done | **Confirm before archiving, and offer to learn from the session.** Archiving a channel always shows a confirmation. If the channel hasn't been reviewed with the `learn-from-session` skill yet, the confirmation includes a review, which the user can opt out of. [The confirmation](#archive-confirmation), [the review](#learning-from-a-session) | |
| Done | **Learn from 👍 and 💩.** The review looks at the messages the user reacted to and why. Needs the [message quick actions](#message-quick-actions) merged into main. [Details](#reactions-in-the-review) | |
| Done | **Check live** in a git project and in My Workspace (no git): ask for work, follow it to the end, react to two replies (👍 and 💩), archive it with a review and approve one lesson. Also ask a plain question and ask for a follow-up fix: neither opens a channel. | Real Codex runs verified work, tagged follow-up edits in the existing channel, both reactions, archive with review, and approval of one saved lesson in both projects. #general pointed to the existing channel. |

**Verification:** Chrome checked the pinned main channel, Discuss mode, the work-channel form, archive confirmation and selecting individual lessons. Integration tests cover opening work with its original request, collision suffixes, plain-project archive offers and approval scope. Live Codex checks completed the channel lifecycle in both Git and plain-folder projects. The GitHub merge case is deferred.

#### Main channel

- The Manager answers or brings in the right agent. Nobody changes project files here.
- **Watch out: "no branch" isn't true today.** In a git project, a channel without a branch still gets a worktree on `chat/<name>` (`branchFor` in `server/src/workspaces.ts`), which would fall behind the project over time. Agents here need to read the project's current files without being able to change them.
- A channel needs at least one agent besides the Manager today. The main channel shouldn't.
- It is called `#general` ("main" would be confused with the git branch) and sits first in the project's channel list.
- It can't be archived or deleted on its own. It goes when the project is removed.
- The starter agents are in it from the start, and the Manager can invite others.

#### Discussion channels

`#general` covers what they are for, so there is one kind of channel to create.

- Remove the "Work channel / Discussion" choice from the create form and the team form, and from the Manager's tools.
- Existing discussion channels stay as they are, with "Make this a task" in their menu.
- To hear every agent's view, the user switches on Discuss mode in `#general` or in a work channel.

#### Opening a work channel

- **When:** files need to change for something new. Questions, reviews and planning stay in the main channel. Follow-up fixes stay in the work channel they belong to.
- **Without asking** when the user asked for the work.
- **Asking first** when the work is the agents' own idea, or when the Manager wants to split one request into several channels.
- **Only the Manager opens channels.** Other agents can suggest one. Today it can create channels only from its direct chat. In a channel it can only add a task to the Backlog (the `channel` tools in `shared/src/appTools.ts`).
- The new channel starts with the request and what was decided in the main channel, so the user doesn't have to repeat it.
- **Every work channel belongs to a task, not to a branch.** A project without git has no branches, and this works the same there.
- Names today are `#task-<name>` on `task/<name>`, or a channel on `chat/<name>`. New channels use one name for both, with a number added when it is taken. Existing channels and branches keep theirs.
- Moving a card to In progress on the board still opens its channel, and its link is posted in the main channel too.
- The user can still create a work channel by hand.

#### Finishing a work channel

- The Manager's closing summary is also posted in the main channel, with a link to the work channel.
- **Offer Archive right after the merge**, in the work channel. The user clicks it: nothing is archived automatically. Without git, offer it when the task moves to Done.
- Check how the app finds out about a pull request merged on GitHub, so Archive is offered then too.
- Archiving works as it does today: the card goes with the channel, the worktree is removed only when the branch is merged and nothing is uncommitted, and the branch is kept.
- The reminder about finished channels that have been quiet for 30 days stays, for the ones the user didn't archive.

#### Archive confirmation

- It shows every time, wherever the user archives from: the channel, its task card, the offer after a merge, or the cleanup reminder. Today archiving happens without one, unless agents are still working.
- It says what happens: the channel and its card are archived and the channel becomes read-only. Since stage 47 they leave the sidebar and the board for good; the history is kept. It also warns about unmerged work and agents still working, so there is one modal and not several.
- **Not reviewed yet:** it has a checkbox, "Learn from this session", ticked to start with. Unticking it is the opt-out, and archives without a review.
- **Already reviewed:** it says so and has no checkbox. One review per channel is enough, so the app remembers which channels had one.
- **No agent ever replied:** no checkbox, because there is nothing to review.
- "Clean up all" in the reminder shows one confirmation for all its channels, and says how many would be reviewed.
- Use our own modal. The shared `ask` in `web/src/dialog.tsx` has no checkbox yet: add it there and to `DESIGN.md`.

#### Learning from a session

The goal is that agents improve from finished work. `learn-from-session` (in opstack) reviews a session, proposes a few lessons that are likely to matter again, and changes nothing until the user approves.

- The channel is archived right away. The Manager reads its history and posts the proposed lessons in its direct chat, as a card where the user ticks the ones to keep. An archived channel is read-only, so the answer can't happen there.
- "Learn from this session" is also in the menu of channels and direct chats, to run at any time. A channel reviewed this way counts as reviewed. Direct chats can't be archived, so the menu is their only way.
- **Nothing is saved without approval.** "No lessons worth keeping" is a fine result, and counts as reviewed. A review that fails doesn't.
- **The skill can't be used as it is for everyone.** It lives in the owner's opstack and names folders there. The app needs its own copy that saves to places every user has: an agent's notes, its instructions, or the project's team notes. Agents linked from opstack keep saving to opstack.
- The review has to work with a Manager on Codex too.

#### Reactions in the review

Each message already saves its 👍 or 💩 (`reaction` in the `messages` table, on `feedback-2026-12-04-todo-3rd`), but no agent sees it. The review is the first thing to use it.

- The review gets every agent message with a reaction, together with the request before it and what the user said next. That is where the reason usually is.
- **👍** points to something to keep doing, **💩** to something to avoid. No reaction means nothing either way.
- **A reaction is a clue, not a lesson.** It still has to be something likely to matter again. One 👍 on a routine reply isn't a rule.
- Suggested, not yet confirmed by the owner:
  - When the chat doesn't say why a message got a 💩, the review doesn't guess. It shows the message and asks "What was wrong with this one?", which the user can skip.
  - A lesson goes to the agent that wrote the message, unless it applies to the whole project.
  - Each proposed lesson links to the messages it came from, so the user can check it.
- This goes in the app's own copy of the skill. The opstack one doesn't change.

## Stage 42: new onboarding with the Manager

Planned with the owner on 2026-12-05. A new user gets two setup screens, then lands in a chat with their Manager (today's admin, the PM), who helps with the rest. It replaces the Welcome page and its Getting started checklist.

In the order to build. The live test comes first: the provider picker depends on a Manager that runs on Codex.

| Status | Task | Solution |
| --- | --- | --- |
| Done | **Live test: can Codex run the Manager?** One real Codex turn calls an app tool through a local tool server (MCP), and one ask-first tool waits for the user's click on the approval card. If either fails, go back to the owner before building the rest. [Details](#manager-on-codex) | |
| Done | **Manager on Codex.** It does everything the Claude one does: sets up the app from its chat, hands out work in channels, and asks before edits and removals. [Details](#manager-on-codex) | |
| Done | **New names across the app.** "Workspace" becomes "Project", and "Admin" and "PM" become "Manager". [Details](#new-names) | |
| Done | **Provider checks.** Show whether Claude, Codex, Gemini, Grok and Minds are Ready, Sign in needed or Not installed, with a fix for each. The Claude check is new. [Details](#provider-checks) | |
| Done | **Ready on day one.** Setup creates the starter agents on a provider that works, and a first project called "My Workspace". [Details](#ready-on-day-one) | |
| Done | **Two setup screens.** Welcome, then Meet your Manager. [Details](#setup-screens) | |
| Done | **Onboarding in the Manager's chat.** The user's name, the starter agents, then a local project. Everything can be skipped or interrupted. [Details](#onboarding-chat) | Chrome verified the Claude skip path, Codex name and starter steps, and local project creation across reloads. Chrome opened the macOS folder picker. The folder selection and creation were verified with an isolated picker response. |
| Done | **Introduce other features when they become useful**, and remove the Getting started checklist. [Details](#later-features) | |
| Done | **Check live** with an empty data folder: once with only Claude working, once with only Codex, once with neither. Also check that an existing install skips the setup. | Chrome verified fresh Claude-only, Codex-only, neither-provider and existing-install cases. The single-provider runs used real readiness calls and fixture overrides for the inactive provider. |

**Feasibility result:** Codex 0.173.0 listed a scratch workspace through the app’s MCP tools. An edit stayed pending for 35 seconds until Allow was clicked in the actual approval card, then the same turn received the success result. The test used a 120-second MCP timeout and two scoped tool approval settings.

#### Manager on Codex

Handing out work in channels is already plain text that any engine can write. What is tied to Claude today:

- **App tools.** The 19 tools in `server/src/appTool.ts` are built with the Claude SDK. Offer the same tools through a local MCP server, which the Codex, Gemini and Grok CLIs all support. The [browser and dev-server tools for Codex agents](#6-codex-agents) need a server like it, so build it so they can be added later. Only the Manager's own turn may use it, and in a channel it gets only the channel tools, as today.
- **Approvals.** Ask-first tools pause through Claude's permission callback (`server/src/permissions.ts`). For Codex, the tool server shows the approval card and waits. Check how long Codex waits for a tool before it gives up.
- **No hands-on work in channels.** Claude's writing tools are removed there. Codex has a read-only sandbox, but that also stops it saving its own notes, so it needs another way to save them.
- **Planning model.** The admin always plans on `opus` (`ADMIN_PLAN_MODEL` in `server/src/turns.ts`), which Codex doesn't have. Pick one per engine.
- **The rules that say "Claude only":** `orchestrate` and `assistant` in `shared/src/engines.ts`, `adminBlocker` in `shared/src/index.ts`, and `ensureAdmin` in `server/src/admin.ts`, which moves the built-in PM back to Claude.

Minds can't be the Manager.

**Verification:** both real provider checks returned READY. Chrome covered an existing install and fresh setups with Claude only, Codex only, and neither provider ready. Real readiness checks ran for the selected providers. Guided onboarding persisted across reloads. macOS opened the folder picker; the isolated browser fixture supplied the selected path for local project creation. Grok 1.0.41 refused the test MCP session before starting because sign-in is needed.

#### New names

- Change what people read: labels, messages, empty states, tips, `README.md` and `DESIGN.md`. Change what agents read too (their instructions and the app tools), so they use the same words as the app.
- "Create workspace" in the ["+" menu](#create-menu-and-wording) becomes "Create project".
- Assumed, not stated by the owner: names in the code, the database and the API stay as they are, and an existing admin keeps its own name.

#### Provider checks

- Start them when the Welcome screen opens, so the results are usually there by the second screen. They must not block the app while they run.
- Claude is always treated as available today (`engineStatus` in `shared/src/engines.ts`). Check that it is signed in, and whether the app needs the Claude CLI installed or only its login.
- Each problem has its fix next to it: a button where the app can do it (as it does for Codex today), otherwise a command to copy. Then "Check again".
- **"Signed in" doesn't prove it works.** Gemini accepted a login here and then refused real messages. The chosen provider has to answer one tiny real message before setup finishes. If it doesn't, say what went wrong and how to fix it.

#### Ready on day one

- **Starter agents:** Developer, UX UI Designer and QA Reviewer, as today, but created once the Manager's provider is known. They use that provider. Today they are made on the first start and always run on Claude (`server/src/seed.ts`).
- **My Workspace:** a normal folder at `~/Agent Chat/My Workspace`, created during setup and selected, so channels and tasks work right away. [Stage 43](#stage-43-a-channel-is-one-piece-of-work) later gives it a main channel, like every project.
- **Not inside the agent-slack folder.** That is a git repo: agents could run git commands on the app's own code or pick up its `CLAUDE.md`, and people wouldn't find their files there.
- Assumed, not stated by the owner:
  - My Workspace isn't a git repo. With git, agents work in copies inside the app's data folder, and the user would find the project empty. Two agents editing it at once can clash.
  - It can be removed like any project.
  - If the folder already exists, use it and leave its files alone.

#### Setup screens

1. **Welcome.** A short intro to the app and what comes next, with one button: Get started.
2. **Meet your Manager.** Explains the role, then sets it up:
   - **Name:** required, with a suggestion filled in.
   - **Provider and model:** required, with a working provider and a recommended model already picked. Claude and Codex can be chosen. Gemini and Grok say "Coming soon". Minds is shown as not available for this role.
   - **Description, avatar and portrait:** filled in, optional to change.
   - Nothing else. Skills and other settings can wait.

Draft copy for the second screen:

> **Meet your Manager**
> Your Manager runs your team of AI agents. Say what you need in plain words, and it gets the right agents on it.
> - **Hands out the work** to the agents best suited for it
> - **Keeps you posted** and asks when a decision is yours
> - **Sets things up** for you, like new agents, channels and tasks

- The Manager is required and can't be deleted. Its settings can be changed later.
- If neither Claude nor Codex works, the user can't continue until one does. The screen says so and shows the fixes.
- Closing the app halfway brings the user back to the setup.
- **Who skips it:** anyone already set up, including a second laptop that joined the data sync. If the Manager's provider doesn't work on that laptop, show only the provider part.
- Assumed, not stated by the owner: the role can still be moved to another agent, as today.

#### Onboarding chat

Setup ends in the Manager's chat, with its first message already there. One question at a time:

1. **Greeting and name.** "What should I call you?" with the Mac's name filled in, and an optional avatar.
2. **Starter agents.** They are set up and ready to chat or take on a task anytime. Each is a small card that opens its chat. Buttons: **Great, thanks** and **View more agents**. The second opens the Agents page, and question 3 is waiting when the user comes back.
3. **Local project.** "Do you have a project on this Mac?" Buttons: **Choose a folder**, which adds it as a project and switches to it, and **Not now**, which stays in My Workspace.

How it behaves:

- **The questions and buttons are prewritten**, so they are instant, cost nothing and are the same every time.
- **The user can ignore them and type anything.** The Manager gives a real reply, and the open question stays clickable. It doesn't repeat the question or push the user back to it.
- **A typed answer counts.** "Call me D" sets the name and moves on. The Manager has to know which questions are open, and setting the name must not ask for approval (`change_settings` does today).
- It continues where it stopped after a restart.
- New cards are needed in the chat for the name and avatar, the starter agents, and choosing a folder. Add them to `DESIGN.md`.
- **Watch out:** a direct chat has a separate agent session per selected workspace (`scopeFor` in `server/src/workspaces.ts`). Adding a project in question 3 would start a new one, so check that the Manager still knows what was said.
- Suggested, not yet confirmed by the owner: after question 3 it offers one thing to try. With a project, the team looks through it and suggests three improvements without changing files. In My Workspace, it is a small starter task.

#### Later features

- Explain a feature the first time it matters, not during setup. Examples: the task board when the first task is created, skills when an agent's settings are first opened, memory when an agent first saves a note.
- The Manager can mention other working providers: "You also have Grok installed. Want an agent that uses it?"
- Build on the one-time tips the app already has (`TipCard.tsx`), and keep "Show tips again" in Account settings.
- Remove the Welcome page and the Getting started checklist, with the settings and API behind them.

## Stage 36: motion and colour polish

**Queued after stage 50** (owner, 2026-12-07): once stage 50 is merged, check each open row against the current app and close what's already built, then build what's left.

#### Stage 36 audit (2026-12-07, after PR #10)

Read-only audit of every open row against `develop` (= `main`). Enter and exit for overlays and Performance are done; the "no motion library" clause and Kanban ↔ list (there is no list toggle; `TaskList.tsx` is dead code) are superseded by `DESIGN.md`. What's left, in lanes that don't share files:

- **Lane A, chat-surface polish (visual-only):** switching conversations fades **and lifts 6px**, as `DESIGN.md` says (`MessagePane.tsx:242`); the Details modal's tabs fade the shown pane in (`DetailsModal.tsx:91-112`); the activity panel's tabs get a sliding `TabMark` and a pane fade (`AgentActivity.tsx:238-252`); the `.seg` pick fades in through a `::before` with opacity, since a gradient can't transition (`theme.css:882`); copy → check gets a small `pop-in` (`CodexSetupModal.tsx:88`, `NewAgentPage.tsx:348`); new tool rows and steps in the live activity panel slide in, history doesn't (`TraceBlocks`, `AgentActivity.tsx:117-133`); the usage bar moves from inline colours to classes (`UsagePanel.tsx:35`), colour waiting on the owner.
  - **Lane A result:** built on `develop` (`d7ccbdc`, `visual-designer`); QA passed in round 1 (default theme, 1440px, one 1024px look; motion sampled frame by frame). Also fixed: under `<AnimatePresence initial={false}>`, a page that was there on first render kept `initial:false` for life, so the conversation switch, new messages and new activity rows never animated after a fresh load; the new `LaterEnters.tsx` wraps the stage page and Chat's main pane. First load still plays no list enters, and a fast rail click-through leaves nothing half-faded. Checked in code only: reduced motion (the OS setting can't be switched from the browser) and the two real copy buttons (a fixture ran the same pop). Notes: the Details modal's About footer doesn't fade with its pane; a finished-trace header read "Done · 1693h 3m" for an old turn (older bug).
  - **Checkbox result:** built on `develop` (`c71c6ab`, `design-engineer`); QA passed in round 1. A shared `ui/Checkbox.tsx` replaces every native checkbox: a real hidden input over a drawn box with an SVG tick drawn in by `stroke-dashoffset`; 13px by default, 16px on task detail, 20px on import cards; a new `--line-check` token (3:1 in every theme); `design.test.ts` bans bare checkbox inputs. Checked in code only: ChangesPanel's merge dialog (no git branch to reach it) and reduced motion. QA notes (Lane C): a focused import card shows two focus rings; the added card's hidden checkbox is placed against the page because `.imp-card` isn't `position:relative` (`index.css:229`). **Incident:** during the builder's live check the real `#pm-test` was archived by a Space press on the confirm button (its write guard had been replaced) and restored a minute later by its unarchive route; two system notes ("archived", "unarchived") stay in its history, and no review was queued.
  - **Lane C result:** built on `develop` (`691d93b`, `bug-fixer`); checked by the orchestrator (tests, diff, leftover grep) since it's tests, docs and two one-line CSS fixes the builder looked at live. `design.test.ts` now fails on raw easings in CSS (`step-end`/`step-start` allowed) and raw motion numbers in TS/TSX outside `motion.ts`; it found none. `--grad-brand`, `--grad-green`, `--grad-green-hover` and `--shadow-green` are gone from every theme; page headers stay plain; `TaskList.tsx` and its CSS are deleted; import cards are `position:relative` and show only the card's focus ring. Open: `DESIGN.md`'s Tasks page row still mentions a "List view" that no longer exists. Note: `design.test.ts`'s raw-colour test fails on `web/src/demo/backend.ts:65` (`#1264A3`), an untracked first-run demo from another session (`agent-slack-07`), not this run.
- **Lane B, sidebar rows enter and exit (touches behaviour a little):** channel, thread and DM rows and project groups fade and collapse when added or removed (`AnimatePresence initial={false}` with `listItem`; `Sidebar.tsx`, `GroupBits.tsx`), without breaking drag-reorder, the drop line or focus.
- **Lane C, guard and docs (last):** `design.test.ts` also fails on raw easings (`cubic-bezier(`, `ease-in-out`, `linear`) outside `:root` and on raw motion numbers in TSX outside `motion.ts`, with a "finds one when added" case; `DESIGN.md` loses its stale lines (`--grad-brand` "Welcome hero", unused `--grad-green`, the usage bar's two colours) and records lanes A and B.
  - **Lane B result:** built on `develop-2nd` (`ad8e171`, fixes `fb92d3b`, `ee60566`, `design-engineer`); QA passed after 2 revisions (per-frame overlap and squash sampling at real speed, real-mouse DM drag). Rows and groups grow from their top edge and shrink back into it on the same spring the rows below glide on; a row's opacity follows its scale over the last 12%, so the gap opens first and no text is drawn over other text or squashed. One sidebar-wide `LayoutKey` measures everything together, so drags and folds don't set rows moving. Also fixed: thread rows flying 140–170px on a project drop (older), and a fold keeping `overflow:hidden` and drifting 4px. Focus hands on to the next row, never to a hint still appearing. Merged into `develop` (`6f9306a`; the `DESIGN.md` Motion rows conflicted with lanes A and C and were combined). **For the owner:** an added row is fully shown at about 350ms, over the 240–300ms budget in `motion.ts` and `DESIGN.md` (readable from about 230ms); a real-mouse project-group drop couldn't be tested (the tool loses long drops), so try one by hand.
- **Decided by the owner (2026-12-07):**
  - **Page headers stay plain:** "headers" and the unused `--grad-brand` leave `DESIGN.md` (Lane C).
  - **The usage bar uses `--grad-accent`, and the unused `--grad-warn` from 80% of the cap,** through classes instead of inline colours (Lane A).
  - **Build a custom checkbox:** a shared `Checkbox` in `web/src/components/ui` with an animated tick, replacing the native checkboxes in `AccountSettingsModal`, `ActivityPage`, `AgentForm`, `ChangesPanel`, `NewAgentPage`, `SessionReviewCard`, `TaskDetail` and `dialog.tsx` (and their `theme.css` rule). Keyboard, label click, focus ring, disabled and indeterminate (if used) keep working. It runs in Lane A after its current work, since both touch `NewAgentPage.tsx` and `theme.css`.
- **Final check:** tsc and the web tests; screenshots of the changed screens at 1024px and 1600px; a fast click-through of the rail (nothing left half-faded); macOS Reduce Motion leaves only fades; a keyboard pass on a modal, a menu and the Details tabs. Gradient contrast is already covered by `themeContrast.test.ts`.

Much of the motion appears built (`b071a2b`, Motion section in `DESIGN.md`), but the boxes were never ticked. Also still open from the colour tokens task: go through every screen after the token swap.

Where a row below differs from the Motion section in `DESIGN.md`, `DESIGN.md` is newer. For example, the sidebar highlight no longer moves between items, menus close at once, and the app now uses a motion library. Tooltips are in [their own task](#tooltips), which wants them with no delay.

| Status | Task | Solution |
| --- | --- | --- |
| Done | **Update `DESIGN.md` first**, as the target for the rest of the stage: [Details](#stage-36-designmd-targets) | |
| Done | **Gradients where they lift the look.** Primary buttons, the picked card and selected sidebar item, the rail and sidebar (refresh the existing `--app-grad` / `--rail-grad` / `--sb-grad`), page headers, the Welcome page, empty states, avatar placeholders, the Assistant card, progress and cost bars. Subtle, not everywhere. | |
| Done | **Page transitions.** Switching between Chat, Task and Activity on the rail, opening the Agents page, an agent page, a task detail, and switching conversations: the new content fades and slides in a few px; the frame (rail, sidebar, top bar) stays still. Kanban ↔ list and tab switches inside modals cross-fade. No layout jump, and a fast click-through never leaves half-faded content. | |
| Done | **Enter and exit for overlays.** `<Modal>`: backdrop fades, box scales from ~96% and fades, and plays it backwards on close (the modal stays mounted until the exit ends). Menus (`menu.tsx`), popovers (`.ws-menu`, `.mode-pop`, `.link-box`, `.emoji-picker`), dropdowns and selects, tooltips, banners and toasts: fade and move a few px from where they open. One shared helper (e.g. `usePresence` or a `<Presence>` wrapper) handles "keep mounted until the exit animation ends" for all of them. | |
| Done | **Micro-interactions.** Buttons: hover lift or glow, press scales to ~98%. Icon buttons and rows: smooth hover fill. Cards: hover lift with shadow. Pills and badges: pop in when they appear (unread badge, "added"). Checkbox, switch and `.seg` toggle animate. Inputs: focus ring fades in. Tabs: the underline slides to the picked tab. Sidebar selected item: the highlight moves. Copy / done: the icon swaps to a check with a short pop. | |
| Done | **Chat motion.** New messages and tool rows slide up and fade in; the thinking / typing bubble breathes; the approval and question cards appear with a small pop; the highlight flash on a linked message eases out. Messages loaded from history don't animate, only new ones. | |
| Done | **Lists.** Tasks moving between board columns, rows added or removed (sidebar channels, agents, activity items) fade and collapse instead of jumping. Keep it cheap on long lists. | |
| Done | **Performance.** Animate only `opacity` and `transform` (no animating height, width or box-shadow on big lists). No motion library unless CSS plus the small presence helper can't do something; if one is needed, say which and why before adding it. | |
| Done | **Keep it from drifting.** Extend `web/test/design.test.ts`: fails on a raw duration or easing in a `transition` / `animation` outside `:root` (use the tokens), and on a raw gradient outside `:root`. | |
| Done | **Update `DESIGN.md`** at the end so the tokens, gradients and motion rules match what was built. | |
| Done | **Check.** Screenshot every screen before and after (the same list as stage 34) at 1024px and 1600px and compare side by side. Record short clips (or a GIF) of: rail page switches, a modal open/close, a menu, a new message arriving, a task moving columns. Turn on "reduce motion" in macOS and check nothing slides. Check contrast of text on every gradient. Keyboard-only pass on every modal and menu (focus still lands right while animating). `npx tsc` and all web tests pass. | |

#### Stage 36 DESIGN.md targets

- New colour tokens for the chosen direction: accent, primary button, neutrals, surfaces, lines, success, danger,
  warn. Neutrals can be tinted (slightly cool or slightly purple) instead of pure grey.
- Gradient tokens (`--grad-accent`, `--grad-primary`, `--grad-surface`, `--grad-brand`, …) and where each one may
  be used. Rules: gradients for brand surfaces, primary buttons, picked states, avatars, headers and empty states;
  not behind body text or inside dense lists. Text on a gradient passes AA contrast.
- Shadows: softer, layered shadows to replace some hard borders (cards at rest, menus, modals).
- A **Motion** section: duration tokens (`--dur-fast` ~120ms, `--dur-base` ~180ms, `--dur-slow` ~260ms), easing
  tokens (`--ease-out`, `--ease-in`, `--ease-spring`), what moves and how (enter / exit / hover / press / page
  switch / list add and remove), and `prefers-reduced-motion`: fades only, no movement.

## Feedback — 2026-12-04

In the order to build: the shared tooltip first, because the new buttons use it, and the themes last, so every new piece can be checked in all of them.

### Shared tooltip

| Status | Task | Solution |
| --- | --- | --- |
| Done | **Branded tooltips on every icon button.** Every icon button has a tooltip, and no tooltip in the app uses the browser's default grey style. They share one style that matches our branding and themes. [Details](#tooltips) | |

#### Tooltips

Built on `feedback-2026-12-04-todo` (26d10a4, ed14d09) and passed QA on revision 1. Passed the final check too. The owner agreed to skip the last small checks: the approval and plan cards, the × on a waiting agent, and the reason on a disabled Merge button.

- Example from the owner: the "..." button on a channel in the sidebar shows "#Council: more actions" in the browser's own grey box.
- A tooltip appears as soon as the pointer is over the button, with no delay. A very short appear transition is fine.
- **The tooltip's background follows what it points at.** A button on a dark background (the left menu and the sidebar, for example) gets a dark tooltip, and one on a light background gets a light tooltip. This goes by the area around the button, not by the theme alone, since one theme can have both.
- Check every tooltip in the app, not only the ones on icon buttons, and replace the browser's own (the `title` attribute).
- Add the tooltip style to `DESIGN.md`.

### Left menu and sidebar

| Status | Task | Solution |
| --- | --- | --- |
| Done | **Better Agents, Task and Activity icons in the left menu.** Agents: one full person plus half of a second one behind, instead of three people. Task: try a different icon from the current list with small boxes. Activity: a rounder, softer bell without the sharp corners. The three should look like one set with the other left menu icons. | |
| Done | **Use a gear for the settings icons.** In the workspace dropdown (top left), "Workspace settings" shows a gear instead of the sliders icon. Same for "Account settings" in the profile menu (bottom left). | |
| Done | **More space below the profile avatar in the left menu.** The avatar at the bottom of the left menu sits too close to the bottom edge of the window. Increase the spacing below it. | |
| Done | **Smaller workspace name at the top of the sidebar.** Use a slightly smaller font size. A name that is too long is cut with "...", and the dropdown arrow and "+" button always stay visible. | |
| Done | **"+" create menu next to the workspace name.** At the top of the sidebar, beside the workspace dropdown, add a "+" icon button that opens a popover menu: Create agent, Create channel, Create workspace, in that order, each with a fitting icon. [Details](#create-menu-and-wording) | |
| Done | **Say "Create" instead of "Add" or "New".** Change "Add agent", "Add workspace" and similar labels across the app to "Create", to match the "+" menu. [Details](#create-menu-and-wording) | |

#### Create menu and wording

- The menu items open the same screens as today's buttons for a new agent, channel and workspace.
- [Stage 42](#new-names) later renames "workspace" to "project" across the app, these labels included.
- With no workspace yet, Create channel can't work: a channel belongs to a workspace.
- Labels to change: "Add agent", "Add channel" and "Add workspace" in the sidebar, "Add workspace" in the workspace dropdown, its popup, the Task page and Getting started, "New agent" on the Agents page, and "New channel" on Home if that button is kept on the new Home page.
- Keep "Add" where something that already exists is put somewhere, such as "Add agents" to a channel's members.

### Home

After the left menu icons: the new Home icon belongs to the same set.

| Status | Task | Solution |
| --- | --- | --- |
| Done | **One Home page for all workspaces.** Add a Home button with a house icon above Chat in the left menu. It opens one overview with stats across every workspace, with a choice of weekly, monthly or all time. It replaces the Home page each workspace has today. [Details](#overall-home-page) | |

#### Overall Home page

Built on `feedback-2026-12-04-todo` (981038f, e4bb960) and passed QA on revision 1. Small things QA noticed and left alone:

- In Chat, following a link to a channel in another workspace adds that workspace's first channel to the Back history (older than this task).
- A workspace deleted from outside the window leaves its channels in the Back history until a reload (older than this task).
- Pressing Back and clicking elsewhere while it loads can still move you to Chat (older than this task).
- A Back request that never answers would block later presses until a reload (new, read in the code only).

- **Left menu:** Home, with a house icon, is the first item, above Chat.
- **Remove the per-workspace Home:** the Home page itself and its row at the top of the channel sidebar.
- **Content:** the same kind of overview as today, but across all workspaces: Needs you, Tasks, Cost, Team and the admin card. Show which workspace each task, channel and job belongs to.
- **Time period:** a Weekly / Monthly / All time choice for the stats. Today Cost mostly shows totals, with one "Last 7 days" figure.
- The page doesn't change when another workspace is selected.

Decided by the owner on 2026-12-04:

- Chat with no conversation open reopens the last conversation.
- The Getting started checklist is not on the new Home page (changed on 2026-12-05). [Stage 42](#stage-42-new-onboarding-with-the-manager) replaces it.
- Weekly and monthly mean the last 7 and 30 days.
- Cost, replies and finished tasks follow the period. Needs you, open tasks and who is working always show the present.

### Messages

| Status | Task | Solution |
| --- | --- | --- |
| Done | **Quick actions when hovering a message.** Hovering a message shows a small bar with four actions: 👍, 💩, copy text and reply. It replaces the ⋯ button, and the other message actions are removed. [Details](#message-quick-actions) | |

#### Message quick actions

Built on `feedback-2026-12-04-todo-3rd` (e2c7bed, 79f2345) and passed QA on revision 1. Accepted limit: when a message starts with no name line and its first line fills the width, the bar covers the last two or three words while you hover, and dragging along that line doesn't select them.

Slack's hover bar is the example for the style only: a small rounded bar at the top right of the hovered message, with the row slightly highlighted.

- **👍** means the user likes the message. **💩** means the user doesn't like it.
- **Copy text** (icon) copies the message.
- **Reply** (icon) does what "Reply with quote" does today.
- All four show directly in the bar, with nothing behind a ⋯ button.
- **Remove** the ⋯ button on messages and the actions not listed here: Copy link, Mention, and Mark unread from here.
- **Likes and dislikes have no effect yet.** Later features will be built on them, so save each choice with its message. Don't build those features in this task.

Assumed, not stated by the owner:

- A message has a like or a dislike, not both. Clicking the same one again removes it, and the chosen one stays visible on the message.
- The right-click menu on a message loses the same actions. Copying selected text, and the menus for links, images and code, stay.

### Agents

| Status | Task | Solution |
| --- | --- | --- |
| Done | **Switch an agent to another engine without losing its work.** When an agent moves between engines (Claude to Codex, for example), the new engine picks up where the old one stopped, and switching while it is replying asks first. [Details](#switching-an-agents-engine) | |

#### Switching an agent's engine

Built on `feedback-2026-12-04-todo-2nd` (3f32493, ba3297d, d8199b3) and passed QA on revision 2. Covered by tests only, not seen live: a real usage limit, a server restart during a switch, two laptops syncing, and Minds, Gemini or Grok.

Where: the agent's settings, "Runs on". Changing only the model within the same engine is not affected.

- **Ask when it is still replying.** Saving the switch opens our own modal, for example: "Builder is still replying. Switching now stops this reply. Claude will write a short summary so Codex can continue." Buttons: **Switch when done**, **Switch now**, **Cancel**.
- **Summary either way.** With "Switch when done" and "Switch now", the old engine writes a summary from its own session before the switch, including what it never said in the chat. The new engine starts from it.
- **No popup when it is idle.** The switch happens right away and the new engine gets the chat history.
- **Backup.** If the old engine can't write the summary (its usage limit is reached, for example), the new engine gets the full chat history and the app tells the user.
- **Note in the chat.** "Builder switched from Claude to Codex", with a link to the summary so the user can check or edit it.
- **The new engine always gets the history.** Two gaps found by reading the code, not reproduced yet:
  - A reply that ends after the switch saves the old engine's session again, so the new engine gets only the new message, with no history or summary (`server/src/turns.ts`, `startTurn`).
  - In a channel, an agent starting fresh doesn't get its own earlier replies (`server/src/orchestrator.ts`, `buildCatchUp`).
- **Watch out in channels.** The app keeps one summary per conversation, shared by its agents, so a handover summary would replace the one that is there.
- **Replying in more than one chat:** the popup names them all and each one gets its own summary (suggested, not yet confirmed by the owner).

### Themes

| Status | Task | Solution |
| --- | --- | --- |
| Done | **Four more color themes.** Add them in Account settings > Appearance, next to Slack, Light and Dark. Each should look clearly different from the others. One feels premium and professional, one feels clean and sky blue, and the other two are the designer's creative choice. Starting ideas: Premium (deep charcoal and navy, soft gold accent), Sky blue (white and pale blue, light and airy), Forest (dark green menu, warm cream background, terracotta accent), Sunset (plum fading to coral and peach). | |

## Done

### Stage 41: finished

| Status | Task | Solution |
| --- | --- | --- |
| Done | **Test Chrome first.** One Claude turn (`--chrome`) and one Codex turn from the app's setup open a local page in the user's Chrome and take a screenshot. | |
| Done | **opstack memory.** Every agent gets a folder in `agent-memory/` with an index and topic files, under one shared README. | |
| Done | **What agents inherit.** App agents don't load the user's Claude Code notebook, or Agent Slack's own `CLAUDE.md` when working on another project. | |
| Done | **Linked agents.** `source` in `AGENT.md`; import links opstack files, skips `README.md`, reads subfolders, and keeps skills and tool limits; instructions are read-only in the app. | |
| Done | **Working rules.** Linked agents stay on the task's branch, commit without pushing, use the user's Chrome (headless browser as the backup, and say so), and leave handoffs to the admin. | |
| Done | **Fix rounds.** Work and task channels allow 10 automatic turns; the admin runs builder, then reviewer, for up to 3 fix rounds, then says what is still wrong. | |
| Done | **Docs.** The two explainer docs, `DESIGN.md`, and the upload/download steps in `CLAUDE.md`. | |
| Done | **Check live.** `bug-fixer` and `qa-reviewer` fixed a small site: QA failed once, the fix passed, two commits, nothing pushed. A lesson saved in the app landed in opstack. | |
| Done | Merge `stage-41` into main (PR #1). | |
| Done | Commit and push the opstack changes (the two Figma agents are in the `figma-to-code-loop` submodule). | |
| Done | Commit the Agent SDK update to 0.3.335 (`server/package.json`, `package-lock.json`). | |
| Done | Stop the preview, then remove the `agent-slack-stage41` worktree and the local `stage-41` branch. | |
| Done | Delete the three empty `HISTORY.md` files in `opstack/agent-memory/` (`bug-fixer`, `design-engineer`, `qa-reviewer`). | |
