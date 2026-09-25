# Stage 15: the PM runs the task board, review and merge in the app

## Context
Today the task board (stage 12) and chat are separate. You write tasks, but nobody works on them unless you copy them into a channel yourself, and when agents finish a branch, merging it is up to you in a terminal.

Derek wants moving a card to be how work is handed over:
- **Backlog → In progress:** the PM picks the right agents and they start work.
- **In progress → Review:** the PM has a reviewer check the branch.
- The card shows who is working, and the channel reports back.
- You review the changes and merge them from the app.

Decisions made while planning (2026-09-25):
- **One channel per task**, created the first time the card moves to In progress.
- **Only two moves start agents:** Backlog → In progress and In progress → Review. Every other move only posts a note. The PM never moves cards; you do.
- **The PM picks from all agents**, by their descriptions, and adds the ones it picks to the task channel.
- **Merge:** a local merge into the base branch from the app, after a confirm. **Open PR** is also offered when the repo has a GitHub remote. Only you merge; agents never merge or push to the base branch (see the "agents never work on main" rule).
- Defaults Derek hasn't overruled:
  - A branch that's checked out elsewhere shows git's error on the card and starts nothing.
  - Moving a card back to Backlog doesn't stop running agents.
  - Existing tasks get a channel the next time they move to In progress.

What exists already and gets reused:
- `Task.conversationId` and the `tasks.conversation_id` column exist but are unused. They become the link to the task channel.
- The orchestrator's rounds (`@Name: task`, `THEN`, `SAY:`, `ASK:`, `DONE`, the follow-up wrap-up turn), caps, Stop, and the worktree per branch in `WorkspaceService.ensureCwd`.
- `buildCatchUp` skips `system` messages. So the task brief must be a **user** message (with a new message kind), or the PM would never see it.

## Design

### Data (`shared`, `server/src/tasks.ts`, `server/src/db.ts`)
- `Task` gains:
  - `prUrl: string | null`
  - `lastReport: string | null`: the PM's latest `SAY:` in the task channel, one line
  - `startError: string | null`: why the last start failed, cleared on the next successful start
  - `channel: TaskChannelInfo | null`, worked out when the task is read, not stored: `{ memberIds, costUsd }` for the linked channel
- New columns on `tasks`: `pr_url`, `last_report`, `start_error`, added with `ALTER TABLE … ADD COLUMN` when missing, like earlier stages.
- `MessageKind` gains `'task'`: a user message the app writes for you when a card moves. It is shown as a task card in the channel, and it goes to the PM like any message from you.
- `ActivityKind` gains `'task_ready'`: "<task> is ready for review".
- `ConversationWithMembers` gains `taskId: string | null`, worked out from the `tasks` table, so the sidebar and header know a channel belongs to a task.
- New WebSocket event `{ type: 'conversation.created'; conversation }`. Task channels are made on the server, and the sidebar has to learn about them without a reload.

### Starting work: new `server/src/taskFlow.ts`
`TaskFlow.onMove(prev: Task, next: Task)` is called from `PUT /api/tasks/:id` after the update, only when the status changed. It is the only place that turns a move into agent work.

1. **Find or make the channel** (`ensureChannel(task)`):
   - Reuse `task.conversationId` when it points to a channel in the same workspace.
   - Otherwise create a channel titled `task-<slug of title>` (add `-2`, `-3` … if the name is taken). It uses the task's workspace, and the branch is `task.branch` or `task/<slug>`. The only member is the PM, which is also the orchestrator. Save its id on the task and emit `conversation.created` and `task.changed`.
   - A protected branch (main/master/default) is refused, as channels do today.
2. **Check the worktree up front** with `WorkspaceService.ensureCwd(conv)`. On failure (for example, the branch is checked out in your own checkout), save git's message in `startError`, emit `task.changed`, and stop. The card shows the error with a **Retry** button (`POST /api/tasks/:id/start`, which runs the same step again).
3. **Post the brief and hand it to the PM** (`kind: 'task'`, sender `user`), depending on the move:
   - **Backlog → In progress:** the brief gives the title, priority and description, and says: "Pick the agents for this and assign the work. Agents: commit your work on this branch with clear messages when you finish; never merge or push to <base>."
   - **In progress → Review:** "This task is ready for review. Have a reviewer check the changes on this branch against <base> (`git diff <base>...HEAD`) and report findings." The server adds `git diff --stat` so the PM can size the review.
   - **Any other move:** a `system` note in the channel ("Derek moved this to Done"). No agent runs.
4. The brief goes to `orchestrator.handleTaskBrief(conv, message)`, which **always** runs the PM, even if the description happens to contain an `@Name`.

### The PM picks from all agents (`server/src/orchestrator.ts`, `server/src/routing.ts`)
- `runPm` takes an optional `pool: Agent[]`. For a task brief, the pool is every agent except the PM itself (Claude and Codex agents alike); otherwise it stays `conv.members`.
- `buildOrchestratorPrompt` lists the pool as "Agents you can assign". `parseRoutingReply` matches names against the pool.
- Before the wave runs, any assigned agent that isn't a member yet is added (`db.addMember`), and a system note says so ("PM added Builder and Tester"). Then `conversation.changed` is emitted, which is a reduced form of the stage 16 event, enough to refresh members.
- The follow-up wrap-up turn, caps, cost cap and Stop work as today.

### Reporting back
- **Latest report:** when the PM's reply in a task channel has a `SAY:` line, the first line of it is saved as `task.lastReport` and `task.changed` is emitted.
- **Ready for review:** the orchestrator gets an `onIdle(conversationId)` callback that fires when a conversation's queue drains. TaskFlow listens. If the conversation is a task channel, the task is still In progress, and the round that just ended ran at least one agent other than the PM, it adds a `task_ready` activity item. There's at most one unread item per task.
- **Who is working:** the web client already knows the live turns for each conversation (`turn.started` / `turn.done`). The card shows those agents' avatars with a "working…" label. When nothing is running, it shows the channel members faded. Queued agents come in stage 16.
- **Cost:** `channel.costUsd` from `db.conversationCost`. A `turn.done` in a task channel sends `task.changed` again so the card's cost stays current.

### Changes, merge, PR: new `server/src/branchChanges.ts`
All of it runs git in the workspace repo, like `worktrees.ts` does. `base` = `defaultBranch(ws.path)`.
- `branchChanges(repo, worktreeDir, base, branch)` returns:
  - `commits`: `git log base..branch`, giving hash, subject, author and date
  - `files`: `git diff --numstat base...branch`, giving path, added and removed lines
  - `patch`: `git diff base...branch`, capped at 400 KB with a note when cut
  - `uncommitted`: `git -C worktreeDir status --porcelain`, the agents' edits not yet committed
  - `ahead`, `behind`: from `git rev-list --left-right --count`
- `mergeBranch(repo, base, branch, message)`. It refuses, with a plain message, when:
  - your checkout isn't on `base`
  - your checkout has changes to tracked files
  - the branch has uncommitted work in its worktree ("ask the agents to commit first")

  Otherwise it runs `git merge --no-ff <branch> -m "Merge <branch>: <task title>"`. On a conflict it runs `git merge --abort` and returns the conflicting files.
- `openPr(repo, worktreeDir, base, branch, title, body)`:
  - available only when `origin` is a GitHub URL and `gh auth status` succeeds
  - runs `git push -u origin <branch>`, then `gh pr create --base <base> --head <branch> --title … --body …`
  - returns the PR URL, which is saved on the task as `prUrl`
- Routes:
  - `GET /api/conversations/:id/changes` returns the changes, plus `canPr` and `base`
  - `POST /api/conversations/:id/merge` takes `{ moveToDone, removeWorktree }`
  - `POST /api/conversations/:id/pr`

  All three return 409 while agents are running in the conversation.

### Web
- **Task card** (`TaskBoard.tsx` `Card`, `TaskList.tsx` row):
  - the working avatars stacked, with "working…" while turns run
  - cost chip
  - `#` link to the task channel
  - PR link
  - start error with Retry
- **Task detail** (`TaskDetail.tsx`):
  - a "Channel" row with a link
  - the latest report
  - **View changes**, which opens the channel Details on the Changes tab
  - PR link
  - start error
- **Task message** in the channel (`MessagePane.tsx`): `kind: 'task'` shows as a compact card ("Moved to In progress · <title>") with a link back to the task, not as a plain bubble.
- **Channel header:** a "Task: <title>" chip for task channels, which opens the task.
- **Sidebar:** task channels are listed in their own collapsible **Task channels** section under Channels, so they don't crowd your own channels.
- **Changes tab** in Details, for channels in a git workspace (new `ChangesPanel.tsx`):
  - a header like "task/fix-login → main · 3 commits · 5 files +120 −14"
  - an amber note when there's uncommitted work
  - the commit list
  - files you can open for their diff (plain CSS colours for added and removed lines, no new library)
  - buttons: **Merge into main**, **Open PR** (when `canPr`), **Remove worktree** (after a merge)
- **Confirm modals** for Merge and Open PR follow the app's modal rule: a close button, and clicking outside doesn't dismiss them.
  - The Merge modal says exactly what will happen ("Merges task/fix-login into main in /path/to/repo") and has two checkboxes, both on by default: "Move the task to Done" and "Remove the worktree".
- **Store:** handle `conversation.created` and `conversation.changed`. Task updates already come through `task.changed`.

## Steps
1. **Types and data.** Make the `shared` changes. Add the task columns and how they're read, `taskId` on conversations, the new message and activity kinds, and the new events. Tests: the columns get added to an old database; `channel` and `taskId` are worked out correctly.
2. **Git helpers** in `branchChanges.ts`, tested on a temp repo with a worktree (same pattern as `worktrees.test.ts`):
   - changes list the commits, files and uncommitted edits
   - merge succeeds
   - merge refuses when on the wrong branch, with a dirty checkout, or with uncommitted worktree edits
   - a conflict aborts cleanly
   - `canPr` is false without a GitHub remote
3. **The PM's pool.** Add `pool` to `runPm`, `buildOrchestratorPrompt` and `parseRoutingReply`; add members before the wave, with a note. Tests with a fake `run`: an agent that isn't a member gets added and runs; an unknown name is ignored; the prompt for a normal channel is unchanged.
4. **TaskFlow.** Add `onMove`, `ensureChannel`, the worktree check, `startError` with Retry, the briefs, the system notes for other moves, `lastReport`, and `onIdle` → `task_ready`. Wire it into `PUT /api/tasks/:id` and add `POST /api/tasks/:id/start`. Tests:
   - only the two moves start the PM; other moves only post a note
   - the channel is reused on the second move
   - title collisions get `-2`
   - a protected or busy branch sets `startError`
   - `task_ready` appears once after a round with real agent turns, and not after a round where the PM only said `DONE`
5. **Routes** for changes, merge and PR, with API tests: 404, 409 while busy, merge refused with a clear message, merge success moves the task and removes the worktree when asked.
6. **Web: board, task detail, channel.** Card and detail additions, the task message card, the header chip, the Task channels sidebar section, and the store events. Unit tests for the helpers (working avatars from `liveTurns`, sorting the sidebar sections).
7. **Web: Changes tab** and the Merge / PR modals.
8. **Live check** with copied data on a separate port and Haiku agents,, as in the stage 13 live check:
   - make a small task in a throwaway git repo
   - move it to In progress and watch the PM staff it, the card show who's working, and the report and "ready for review" item arrive
   - move it to Review and see the reviewer's findings
   - open Changes and merge
   - check the throwaway repo's main got the merge commit and the worktree was removed
   - afterwards, remove any `chat/*` / `task/*` branches made in the real repo
9. **Docs.** Add a README section ("Tasks and the PM"), tick the stage 15 items in TODO.md, and add deferred minors from review.

## Not in this stage
- Agents moving cards themselves, and the PM creating tasks.
- Queued-agent indicators, notifications, and full multi-tab freshness (stage 16).
- Resolving merge conflicts in the app (it aborts and lists the files; you resolve them in your editor).
- Protecting the local API from agents: the app's API has no auth, so an agent with Bash could call the merge route. The same holds for every route today; this is noted as a deferred item, not solved here.
