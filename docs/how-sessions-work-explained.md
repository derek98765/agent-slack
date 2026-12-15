# How sessions work

A session is an agent's short-term memory of one conversation. For its long-term notes, see [how-memory-works-explained.md](how-memory-works-explained.md).

## A channel is not a session

A channel is a shared chat room: a list of messages in the app's database. Each agent in it has its own private session.

```
Channel "design-review"  (the app's database: the shared messages)
 ├── PM          →  its own Claude session
 ├── Builder     →  its own Claude session
 └── Reviewer    →  its own Codex thread
```

- **One session per agent, per channel, per workspace.** The same agent in two channels has two sessions, and it doesn't remember one channel in the other (only what it wrote to memory).
- **The engine decides the kind of session.** A Claude agent has a Claude session (Claude Agent SDK). A Codex agent has a Codex thread (`@openai/codex-sdk`, which runs your `codex` program). A Grok or Gemini agent has that CLI's own session (the app runs `grok -p` / `gemini -p` headless and resumes with `--resume <id>`). A Minds agent has a conversation on HelloMinds.
- **A DM works the same way,** with one session per workspace, since a Claude session can't be resumed from another folder.
- **Creating a channel starts nothing.** A session starts the first time an agent takes a turn there. That first turn gets the persona, the memory indexes and the chat so far. It costs more than later turns (about $0.15–0.30 for Claude), because later turns resume the session and read mostly from the prompt cache.

## Agents never talk directly

The app passes messages between them:

1. An agent takes a turn in its own session. Its reply is saved as a channel message.
2. When another agent's turn comes, the app sends it the messages it hasn't seen yet, labeled with who said what.
3. That agent replies, and so on.

A Claude agent and a Codex agent can share a channel. Neither knows what engine the other runs on; each just sees chat messages from named teammates.

## No hidden Claude layer on top

Routing is plain app code (`server/src/orchestrator.ts`), with no AI. The only model calls are:

- **Agents' own turns**, in their own sessions.
- **The PM**, a regular member with its own session. Its turns show in the chat.
- **The hidden router**, only in channels without a PM (see below).
- **Rolling summaries and Tidy memory**, written by the agent itself in its own session.

## Who gets your message

| Your message | Who gets it |
|---|---|
| @mentions someone | Only those agents (the PM too, if you mentioned it) |
| No mention, channel has a PM | The PM, which assigns work with `@Name: task` lines. The app reads those lines and starts each agent |
| No mention, no PM | The hidden router picks who it's for, and only those agents run |
| Discuss mode | Everyone except the PM, one at a time, for the set number of rounds. The PM sums up at the end |

You pick Build, Discuss or Plan from the menu at the bottom right of the message box, beside Send.

**PM or hidden router?** Both decide who handles a message.

| | PM agent | Hidden router |
|---|---|---|
| Setup | You configure it: persona, model, memory | Automatic, nothing to configure |
| Visible in chat | Yes | No, only a grey "Routed to …" note |
| Memory | Its own session and notes | None: your message, the last 6 messages and each agent's description |
| What it can do | Assign tasks, order steps (`THEN`), follow up, ask you questions, sum up | Only picks who replies to this one message |
| Cost per message | A full agent turn | One Sonnet call, about $0.004 |

The router runs with no tools, settings, CLAUDE.md, skills or MCP servers, which keeps each call cheap. The agents it picks can still reply `PASS` (hidden) if the message isn't for them. `ROUTER_MODEL` changes the model. Code: `server/src/router.ts`.

## Agent-to-agent turns

In Build mode, a reply that @mentions another agent starts that agent. After 4 such turns (10 in a channel with a task), replies **pause** with a note. Your next message resets the count. Change the limit per channel in Details (0–100). Discuss mode uses rounds instead. A cost cap, if set, also stops replies.

## Build, review, fix

In a channel with a task, the admin assigns the builder, then the reviewer. If the review fails, the same builder gets only
the listed issues and the reviewer checks again, for up to 3 fix rounds. That is what the 10 turns are for: the admin's turn
after the first review, then fix, review and admin for each round. After that the admin says what is still wrong. Agents
commit on the task's branch and never push: you push or open the PR once it passes.

Agents linked from opstack get extra rules here, because their skills were written for Claude Code and Codex: stay on the
task's branch, commit without pushing, and let the admin hand over the work.

**Browsers:** an agent with "Use my Chrome" on (Claude only) opens pages in your real Chrome. If it can't be reached, it uses
the app's headless browser and says so. Codex agents have no browser here and report that the check was skipped.

## Quitting and reopening the app

Nothing runs between messages, so quitting closes nothing. On your next message:

1. The app looks up the agent's stored session id for that channel.
2. It resumes that session in the same folder, so the agent keeps its earlier context.
3. It sends the messages the agent missed, then your message.

If the session can't be found (for example, `~/.claude/projects` was cleared, or the folder moved), the app starts a fresh session. That session gets the memory indexes plus the chat history, or the summary and recent messages if there is one. The agent loses details like which files it read, but still knows what was said.

The prompt cache expires after a while, so the first turn after a long break costs more than usual.

## Long conversations

Once an agent's session passes 100k tokens, it writes a summary, a "Summarized up to here" divider appears, and its next turn starts a fresh session from the summary plus the last 6 messages. A channel stores one summary. You can view and edit it in Details.

## Clear history vs. delete

| | Clear history | Delete channel |
|---|---|---|
| Messages, approvals, summary | Deleted | Deleted |
| Agent sessions | Reset: each agent starts fresh on its next turn | Removed |
| The channel itself | Kept, empty and ready to use | Removed |
| Members, PM, mode, branch | Kept | Removed |
| Cost and token totals | Kept | Removed |
| Linked task | Stays linked | Stays on the board, without a channel |
| Can undo? | No | No |
| Allowed while agents reply? | No | No |

Neither one touches:
- Claude's and Codex's own session files on disk (the app just stops using them)
- The git branch and worktree
- The agents' memory and team memory

There is no archive.

## Where things are stored

| What | Where |
|---|---|
| Messages, summaries, costs | the database (`data/pg/`) |
| Which session each agent uses (per channel and workspace) | the database, table `agent_sessions` |
| Claude session transcripts | `~/.claude/projects/<folder>/<session-id>.jsonl` |
| Codex threads | `~/.codex/sessions/` (stored in the app as `codex:<id>`) |
| Grok sessions | `~/.grok/sessions/` (stored as `grok:<id>`) |
| Gemini sessions | `~/.gemini/tmp/<project>/chats/` (stored as `gemini:<id>`) |
| Agents linked from opstack: instructions and memory | `~/Projects/opstack/agents/`, `~/Projects/opstack/agent-memory/` |
| Each channel's working folder | `data/worktrees/<workspace-id>/<branch>/` in a git workspace |

## Code

- `server/src/orchestrator.ts`: who gets a message, waves, caps, catch-ups
- `server/src/router.ts`: the hidden router
- `server/src/turns.ts`: runs one turn, resumes or restarts the session
- `server/src/runner.ts`, `server/src/codexRunner.ts`, `server/src/grokRunner.ts`, `server/src/geminiRunner.ts`, `server/src/mindsRunner.ts`: one turn per engine (which engine does what: `shared/src/engines.ts`)
- `server/src/summaries.ts`: rolling summaries
