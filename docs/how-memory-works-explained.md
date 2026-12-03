# How memory works

Memory comes in three layers: each agent's own notes, shared notes per workspace, and each channel's conversation. For how sessions, routing and clear/delete work, see [how-sessions-work-explained.md](how-sessions-work-explained.md).

## Two kinds of agents

| | Linked from opstack | Created in Agent Slack |
|---|---|---|
| Instructions, skills, tool limits | `~/Projects/opstack/agents/<name>.md`, read live | `data/agents/<id>/AGENT.md` |
| App settings (avatar, model, permissions) | `data/agents/<id>/AGENT.md` | `data/agents/<id>/AGENT.md` |
| Memory | `~/Projects/opstack/agent-memory/<name>/` | `data/agents/<id>/` |
| Works in | Agent Slack, Claude Code and Codex | Agent Slack only, in every workspace |
| Moves between laptops by | opstack's git repo (app settings by the data sync) | The data sync |

Import links an agent when its file is in a repo with `agent-memory/README.md`, and copies it otherwise. The app never
saves an agent it creates to a project folder, `~/.claude/agents` or `~/.codex/agents`.

## 1. Agent memory (long-term, follows the agent everywhere)

- **Files:** `MEMORY.md` is a short index; the notes are topic files in `memory/` beside it. The table above says which
  folder they are in.
- **Use:** the index goes into the first message of every new session. The agent opens a topic file only when it needs it.
- **Written by:** the agent itself, when it learns a lesson or one of your preferences. Personal lessons go here; project facts go to team memory.
- **Limits:** the index can be at most 60 lines and 4,000 characters. Past that, a **Tidy memory** button has the agent merge duplicates, drop stale notes and shorten the index, then report in its DM.
- **Where to see it:** the Memory tab in Details, or the agent page. You can edit it there.
- **Scope:** shared across every channel, DM and workspace the agent works in.

## 2. Team memory (one per workspace, shared by all agents in it)

- **Files:** `data/team/<workspace-id>/TEAM.md` (index) plus topic files in `topics/`.
- **Use:** every agent working in that workspace gets the index at the start of a session.
- **Written by:** agents, for project facts and decisions (the chat shows a short note when one does). You can edit it in Workspace settings.
- **Only in Agent Slack:** the same agents run in the terminal don't read or write it. They use Claude Code's or Codex's
  own project memory there.
- **What's missing:** it has the size warning but no Tidy button. An agent that edits it through a script, instead of its normal file tools, changes it without the chat note.

## 3. Channel memory (short-term, the conversation itself)

A channel has no notes file. It remembers things in three ways:

- **Transcript:** every message is stored in the database (`data/pg/`).
- **One session per agent per channel:** each agent keeps its own Claude or Codex session for that channel and workspace. Before it speaks again, it gets the messages it missed since its last turn.
- **Rolling summary:** once an agent's session passes 100k tokens (`SUMMARY_THRESHOLD_TOKENS`), it writes a summary and a "Summarized up to here" divider appears. Its next turn starts a fresh session from the summary plus the last 6 messages. The summary is also used for catch-ups. You can view and edit it in Details.

A DM works like a channel. It keeps one transcript but one session per workspace, since a Claude session can't be resumed from another folder. The first turn in a new workspace gets a catch-up instead.

## What else an agent reads

- **The project's own rules:** Claude reads `CLAUDE.md`, Codex reads `AGENTS.md`. If the project keeps that file out of
  git, the agent's folder has no copy, so the app points the agent to the one in your main folder.
- **Your global rules and skills:** `~/.claude` for Claude, `~/.codex` for Codex.
- **Not your Claude Code notebook:** the notes Claude Code saves from your own sessions on a project
  (`~/.claude/projects/<project>/memory/`) are turned off for agents in the app. Copy a useful one into team memory.
- **Not this app's `CLAUDE.md`,** unless the agent works on this app. Worktrees sit inside the app's folder, so Claude
  would otherwise load it for every project.

## Exceptions

- **Minds agents** get neither their own memory nor team memory (they can't read files on this Mac). They rely on the memory HelloMinds keeps for them, plus the chat catch-ups.
- **Codex agents set to read-only** can read their notes but can't update them.
- **Channel summaries can be overwritten.** A channel stores only one summary, so an agent summarized earlier may start its next fresh session from a newer summary written by a different agent.

## What doesn't exist

- No notes file for a channel. Anything worth keeping beyond the summary has to go into an agent's memory or team memory.
- No memory shared across all workspaces, other than each agent's own memory, which already travels with it.

## Code

- `server/src/memory.ts`, `server/src/memoryIndex.ts`: agent and team memory, indexes, caps
- `server/src/linked.ts`: linked agents, and which folder an agent's memory is in
- `server/src/prompt.ts`: what agents are told about memory, and the first-turn prompt
- `server/src/summaries.ts`: rolling summaries
- `server/src/workspaces.ts`: which session a turn resumes
