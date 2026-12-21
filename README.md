# Agent Chat

A local messaging-style app where each contact is an AI agent: a Claude Code agent (via the Claude Agent SDK, using your existing `claude` login), or one that runs on the Codex, Grok or Gemini CLI installed on this Mac (`npm install -g @xai-official/grok`, `npm install -g @google/gemini-cli`; each runs under your own login, in a sandbox you pick per agent), or one of your HelloMinds Minds. If Gemini is set to use Vertex AI, it needs the gcloud CLI (`brew install --cask google-cloud-sdk`) and `gcloud auth application-default login`.

## Run

    npm install
    npm run dev        # server on :3001, UI on http://localhost:5173

## Your data, and using two laptops

Everything you make (agents, chats, projects, uploads) stays on your machine in `data/`, which git ignores: local Postgres (PGlite) in `data/pg` plus plain files. Nothing is sent anywhere.

If you use the app on two laptops, one at a time, the server can keep them in step through a `data` branch of a **private repo of your own** (not this app's repo, which the setup refuses). Make an empty private repo, stop the server, then:

    npm run sync -- init git@github.com:you/agent-slack-data.git   # first laptop: its data goes up
    npm run sync -- join git@github.com:you/agent-slack-data.git   # second laptop: takes that data (its own is backed up)

From then on each server sends its changes a few seconds after they happen and loads the other laptop's on the next round. Project folders are per laptop: the first time a project is opened on the other laptop, the app asks where its folder is there. Agents start a fresh session after a switch and catch up from the chat history. If both laptops changed data without syncing in between, a banner asks which laptop's data to keep, and the other side is saved as a backup branch. `npm run sync -- status` shows the last syncs; `DATA_SYNC=off` in `.env` turns it off.

## Test

    npm test           # unit + API tests (no network)
    npm run smoke      # one real SDK turn + resume check (uses your claude login)
    npm run typecheck

## Features

- Direct chats with each agent, tool calls as collapsible rows, persisted history that resumes across restarts. Search (top bar) matches messages containing every word you type, in any order; arrow keys and Enter pick a hit.
- Agents feel like people typing: a **thinking…** bubble (with the tool name while a tool runs) and a **…** typing bubble sit under the last message, with the avatars of the agents in each state stacked. Replies appear one bubble per paragraph as each paragraph finishes; code blocks, lists and tables stay whole and a heading stays with what follows (`web/src/segments.ts`, same split for live and history).
- **Your profile** (your avatar at the bottom of the rail → Profile): display name (defaults to your Mac username; agents see it in group chats) and an avatar picked from templates or uploaded (cropped to 256px, stored in `data/profile/`).
- Channels: `@mention` agents to have them reply. Agents mentioned in one message (or assigned in one Manager round) run **at the same time**; the mentions in their replies form the next round, which starts once they have all finished. Agents can `@mention` each other; the per-channel "max agent-to-agent turns" cap (default 4) and an optional per-conversation cost cap (both in Details → Limits) keep that bounded.
- Permissions per agent: *disallowed tools* are blocked, *ask patterns* (default `Bash(rm *)`, `Bash(git push *)`) pause the turn with an approval card (Allow / Always allow / Deny), everything else runs hands-off. "Always allow" saves a rule onto the agent. Rules use Claude Code's `Tool(pattern)` syntax with `*` wildcards.
- **Stop** in the header (**Stop all** in a channel) aborts the running turns, drops queued replies, and denies pending approvals for that conversation.
- **Stop one agent** in a channel: Stop beside its name in the expanded agent status bar, or Stop in its right-click menu. Only its turn is aborted and only its approvals are denied; it is taken out of the queue (a step left empty is skipped) and its partial reply is kept but starts no one. Everyone else carries on, later steps and the Manager's wrap-up included; the Manager is told the agent was stopped and not to assign it again. For the rest of the round nothing but your next message starts it again. Stopping the orchestrator stops everything, since nobody would wrap up the round.
- **Agent style**: each agent has a language (default: the user's), a reply length (concise / medium / long) and a tone (Friendly, Professional, Blunt, Playful, Mentor, or your own words). They become a `# Style` section in the agent's instructions and apply to conversation only; the Manager's `@Name: task` lines and the `SAY:` / `ASK:` / `THEN` / `DONE` keywords keep their format.
- **Agent avatars**: upload an image (cropped to 256px, stored as `data/agents/<id>/avatar.<ext>`), type an emoji, or keep the default: the agent's initial on a color picked from its id.
- Left rail: **Home** (the conversations), **Agents**, **Task** (the projects' board) and **Activity** (what needs you), with red unread counts. Home's sidebar has two lists, switched at its top: **Chat**, your direct messages, and **Work**, your projects and their channels.
- **Modes**, picked beside Send: **Build** (agents do the work), **Discuss** (each agent gives its view in turn; channels only) and **Plan** (nothing changes until you approve a plan).
- **While agents work:** a strip above the composer says who is running and what waits ("Running: Builder · Next: Reviewer, then Tester"), and **Stop** also shows while work is only queued. The header shows the conversation's spend so far, next to its cost cap when one is set (amber from 80%, red at the cap). A Manager question shows as a card with a reply box that says "Waiting for you" until you post in the conversation.
- **Browser notifications** (asked once; the switch is in Account settings, saved per browser) for approval requests, Manager questions, @mentions and tasks ready for review, only while the tab is in the background. Clicking one opens the item.
- **Tokens and cost:** every turn's input, cache-read, cache-write and output tokens are stored. Details → About → Usage shows a conversation's totals, how much came from the prompt cache, and each agent's current context size; the agent page shows its token totals. `npx tsx server/scripts/measure.ts` runs a fixed scenario with real turns to compare changes.
- **Memory is an index plus topic files:** `MEMORY.md` is a short index (at most 60 lines) that goes into every new session; the notes live in `memory/*.md` next to it and the agent reads one when it needs it. A big flat `MEMORY.md` is split once at its headings on upgrade (the original stays as `MEMORY.backup.md`). Past the caps, the Memory tab and the agent page offer **Tidy memory**: the agent merges duplicates, drops stale notes and shortens the index, and reports in its DM.
- **Team memory:** each project has `TEAM.md` plus topic files (`data/team/<workspace-id>/`), edited in Project settings. Every agent working there gets the index; project facts and decisions go there, personal lessons stay in the agent's own memory. When an agent changes it, the chat says so.
- **Rolling summary:** when an agent's context passes 100k tokens, it writes a summary of the conversation from its own (cached) session, a "Summarized up to here" divider appears, and its next turn starts a fresh session from the summary plus the last few messages. Channel catch-ups and a DM's first turn in another project use the summary too. Details shows it and lets you edit it.
- **Message actions:** hovering a message (or tabbing to it) shows a small bar like Slack's: 👍 like, 💩 dislike, copy text, and reply with quote (the selected text, or the whole message). A message has a like or a dislike, not both; the same one again takes it off, and the choice stays under the message. It is saved with the message and has no effect yet: agents never see it. An archived channel only has copy.
- **Right-click menus** (or the `⋯` that shows on hover, except on messages), like Slack: agents (open DM, profile, settings, mention, mark read/unread, copy name, delete), channels (details, mark read/unread, copy name or link, clear history, delete, open task), messages (copy text or selection, reply with quote), images (open, copy, save, remove from the composer), code blocks and tool calls (copy), links, task cards (move, assign, priority, open channel, view changes, delete), projects (settings, open in Finder, copy path, remove) and activity items (open, mark read/unread). Text boxes keep the browser's own menu. A channel's Copy link gives `…#/c/<conversation>`, which opens it.
- **Agents check and show their work** (Claude agents): an in-app headless browser (open a page or a local file, screenshot, click, type) and a `dev_server` tool that starts the project's dev server (from `.claude/launch.json` or the `dev` script) on a free port. They take screenshots only to review or verify UI (agents whose role is designing, building or reviewing UI, or when you ask), and those show under the reply as fixed-size thumbnails (a 240×160 rectangle for wide images, a 160×160 square for tall or square ones); clicking one opens a lightbox with arrows. Files they write or name in a reply show as cards (Open, Download); Open shows markdown (rendered or source), HTML in a sandboxed frame, code and JSON highlighted, CSV as a table, PDFs in the browser's viewer. Playwright's Chromium is needed once: `npx playwright install chromium`.
- **Every open tab stays current:** member, limit, agent and project changes (including which project is selected) show in all tabs at once.

## Projects

A **project is a local folder**, usually a git repo. **Create project**, at the top of the Work list, opens an in-app folder browser (or type a path). Every channel belongs to a project, and Work lists each project with its channels; direct messages are in Chat. **Create a channel** can also make its project from just a name, for example for a group discussion.

Older versions had channels with no project (HQ channels). Ones you still have stay in a notice at the top of Chat, with **Delete…**: it shows each channel with its message count, saves a readable backup in `data/backups/hq-channels-<date>/`, checks it, then deletes them. It only happens when you confirm it. They stay deleted when your other laptop syncs, unless something new was written in one there.

Agents inside the app **never work on a repo's `main`/`master`** (or its default branch). In a git project every agent turn runs in a worktree under `data/worktrees/<workspace-id>/<branch-slug>`, **one worktree per branch, shared by every agent on that branch**; your own checkout is never touched. A channel picks its branch at creation or in Details (blank = `chat/<channel-slug>`, created when the first agent replies). A DM runs on `chat/<agent-slug>` in the **selected project**, or you can point it at **any folder** in Details (then the agent works directly in that folder; the UI warns if it is a repo on main). A project that is not a git repo just runs agents in the folder. Worktrees are listed and removable in **Project settings** (so are old per-agent worktrees from before projects); merging their branches back is up to you. A branch that is already checked out somewhere else (your own checkout, say) is refused when you set it on a channel or task, since git allows one checkout per branch.

A Claude session cannot be resumed from another folder, so a DM keeps one transcript but one Claude session per workspace; the first turn in a new project gets the earlier transcript as a catch-up. Existing data lands in a "Default" project on first boot.

## Orchestrator (Manager)

A channel can name one member as its **orchestrator**. Messages with no `@mention` go to it; it reads the message and every member's one-line `description`, then assigns the work as `@Name: what to do` lines, which show as compact "→ Name: task" chips. Assignments in one block run at the same time; a `THEN` line between blocks makes the next block wait for the previous one, so the orchestrator decides what runs in parallel and what runs in order. Afterwards it gets one follow-up turn to wrap up (`SAY: …`), ask you something (`ASK: …`), route further, or stay quiet (`DONE`). `@mentions` bypass it; mention it directly ("@Manager put Reviewer on this first") to steer it. A **Manager** agent always exists for this (editable, not deletable) and is preselected when you create a channel. Each un-mentioned message costs the orchestrator a turn before and after the work.

**No orchestrator:** a message with no `@mention` goes to a hidden router instead (`server/src/router.ts`): one stateless Sonnet call (no tools, settings, skills or MCP; about $0.004) that reads the message, the last few messages and each member's description, and picks who it is for. A grey note says "Routed to …" (it carries the router's cost) or "No agent picked this up". The picked agents run together and may still reply `PASS` (hidden) if the message isn't for them. `ROUTER_MODEL` changes the model. Unlike a Manager, the router has no session or memory, assigns no steps and never follows up.

## Tasks and the Manager

Moving a task card is how you hand work over. The first time a card moves **To-do → In progress**, the app makes a channel for it, `#task-<slug>`, in the task's project on the task's branch (its Branch field, or `task/<slug>`), with the Manager as orchestrator. The channel is listed under its project in Work, and its header links back to the task. The Manager gets the task as a brief and **picks agents from all agents** by their descriptions; whoever it assigns joins the channel. Any other way into In progress does the same: a new card added there, or one coming back from Blocked or Done, which goes on in its own channel and branch. Every other move, Blocked included, only posts a note ("Derek moved this to Done"); the Manager never moves cards. Moving a card out of In progress while agents work on it asks first, then stops them; the work so far stays in its channel and branch. **Start** on the TODO bar moves your cards for you: each goes to In progress when the team gets to it, and to Done once it passed review and its work is merged into the run's branch. What isn't finished goes back to To-do. Until the run ends its cards can't be moved by hand: press Stop first.

Channel members can change after creation: in Details, add an agent or remove one (not while it has a turn running there). Removing the orchestrator asks who takes over, or turns orchestration off.

The card shows the channel, its cost, who is working (stacked avatars with "working…"), a PR link, and a start error with **Retry** (for example when the branch is checked out somewhere else). The task panel also shows the Manager's latest `SAY:` report. When an In progress round with real agent work ends, Activity gets "A task is ready for review".

**TODO.md**: when a project has one, its rows are the board's cards (Open, Partial, Blocked and Done are To-do, In progress, Blocked and Done), and editing a card rewrites its row. Each row gets a fixed id in a hidden comment. The Tasks page offers to move the file into `data/todos/<project>-<id>/`, so it syncs between laptops; a link stays in the project folder and a backup is kept. Nothing moves until you say so. In the app only the Manager changes the file: it records items you give it, and cleans the list up when you ask. Claude Code and Codex can edit the moved file once its folder is in their settings, which the move can do for you (`CLAUDE_SETTINGS_FILE` and `CODEX_CONFIG_FILE` in `.env` point a test server at copies).

**Changes** (a tab in a channel's Details, or **View changes** on the task) lists the branch's commits, changed files with their diffs, and any uncommitted work in the worktree. **Merge into main** merges the branch into the base branch in your own checkout with a merge commit, after a confirm; it refuses when your checkout is on another branch or has uncommitted changes, or the branch still has uncommitted work, and a conflict is aborted with the files listed. It can move the task to Done and remove the worktree. **Open PR** appears when the repo's `origin` is on GitHub and `gh` is signed in: it pushes the branch and runs `gh pr create`. Only you merge; agents are told never to merge or push to the base branch.

## Activity and unread

The **Activity** rail item lists what needs you, newest first: an agent mentioning you as `@Name` in a channel, a Manager question (`ASK: …`, shown with a "Question for you" tag), a tool approval request, a task assigned to you or moved to Review, and a task that is ready for review. Unread items are highlighted and counted on the rail; clicking one opens the message (highlighted), the approval card, or the task, and **Mark all as read** clears the rest. In the sidebar a conversation with unread replies is **bold**; the red badge counts every unread reply in a DM, and in a channel only what is for you (mentions, questions, approvals), like Slack. The open conversation counts as read while Home is on screen; coming back to the tab or to Home reads it too. Agents are told your display name and to address you as `@Name` when they need you (a DM reply is never a "mention": the DM's badge covers it).

## Agents are files

Each agent is `data/agents/<id>/AGENT.md`: YAML frontmatter for the settings, the persona as the body, next to the agent's memory (`MEMORY.md`, an index, and topic files in `memory/`).

    ---
    name: Reviewer
    description: Reviews plans critically, finds problems   # used by the orchestrator
    avatar: 🔍             # an emoji, file:avatar.png for an uploaded image, or "" for the colored initial
    language: null         # null = the user's language; any text, e.g. Cantonese
    replyLength: medium    # concise | medium | long
    tone: blunt            # friendly | professional | blunt | playful | mentor, or your own words; null = none
    model: null            # null = SDK default
    reasoningEffort: null  # Codex agents only: low | medium | high | xhigh | max | ultra; null = your Codex config
    askPatterns: [Bash(rm *), Bash(git push *)]
    disallowedTools: []
    alwaysAllow: []
    maxBudgetUsd: null
    ---
    You review plans critically but briefly.

Edit the file with any editor; the next reply uses it, and the server watches the folder so every open tab shows the change. Names must be unique (ignoring case, and as slugs: "Code Reviewer" and "code-reviewer" clash), since @mentions go by name. Where an agent works is not in the file: it follows the conversation's project and branch (pre-stage-9 `workingDir` / `isolation` keys are ignored and dropped on the next save). An agent can also edit its own file when you ask it to (an approval card appears first). **Import from ~/.claude** in the sidebar turns your Claude Code subagents (`~/.claude/agents/*.md`) into contacts: name, model, and the system prompt come across; tool allowlists and skills do not. Agents in a repo with `agent-memory/README.md` (opstack) are linked instead: `source:` in AGENT.md names the file, and the instructions, skills and tool limits are read live from it (see `docs/how-memory-works-explained.md`).

## Layout

- `shared/` types shared by server and web
- `server/` Node + Hono + Postgres (PGlite locally, or `DATABASE_URL`). `agents.ts` reads and writes AGENT.md files; `runner.ts` runs one SDK turn; `turns.ts` coordinates turns per conversation; `orchestrator.ts` routes group chats, chained replies, Manager rounds, and caps; `routing.ts` parses the Manager's assignment lines; `permissions.ts` holds the tool policy and approval broker; `importer.ts` maps subagent files; `worktrees.ts` wraps git; `workspaces.ts` decides where a turn runs (worktree per branch, plain folder, DM override) and which Claude session it resumes; `fs.ts` lists folders for the in-app browser; `tasks.ts` is the task board; `todo.ts` reads and edits TODO.md text, `todoFiles.ts` finds, moves and links the file, and `todoBoard.ts` keeps it and the board the same; `activity.ts` keeps read positions and the activity feed; `usage.ts` stores tokens per turn; `memoryIndex.ts` handles memory indexes, topic files and team memory; `summaries.ts` holds rolling summaries; `browserTool.ts` is the agents' browser (Playwright) and `devServers.ts` the dev servers it starts; `files.ts` checks and serves files agents made; `hqChannels.ts` backs up and deletes the old channels with no project; `db.ts` is the database for conversations, messages, sessions, approvals, projects, worktrees and settings (`pg.ts` is the driver, `migrations/*.sql` the schema, `importSqlite.ts` brings over a pre-stage-26 `app.db`); `app.ts` is the REST API; `ws.ts` broadcasts events.
- `web/` React + Vite UI
- `data/` (gitignored) `pg/` (the local Postgres; an old `app.db` is imported on first start and kept as `app.db.imported`), `agents/<id>/AGENT.md` + `MEMORY.md` + `memory/`, `team/<workspace-id>/TEAM.md` + `topics/`, `workspace/` (the fallback folder), `screenshots/` (images from tool results), `worktrees/<workspace-id>/<branch-slug>/`, `backups/` and `deleted-channels.json` (the deleted HQ channels; on this laptop only)

How memory works (agent, team, channel): `docs/how-memory-works-explained.md`. How sessions work (channels, engines, routing, clear vs. delete): `docs/how-sessions-work-explained.md`.
