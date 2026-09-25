# Stage 19: context and cost

Goal: keep long conversations and growing memory cheap, and measure it. Every agent keeps its own model; lean agents stay on hold.

## 1. Measure (first)

- Both runners return `usage` per turn: input (not cached), cache read, cache write, output, and `contextTokens` (the last model call's input plus its reply, i.e. how big the session is now). Claude: the result's main-loop `usage` for this `query()` call, the context from the stream's `message_start` / `message_delta`. Codex: `turn.completed` (cached tokens split out; the turn total stands in for the context).
- `turn_usage` table (`server/src/usage.ts`), one row per turn, also for turns with no message (a PM that says DONE, a summary). `kind` is `turn`, `summary` or `tidy`.
- `GET /api/conversations/:id/usage`: totals, per agent, each agent's latest context and the summary threshold. Details → About → **Usage**. The agent page gets token tiles (input, from cache, cache writes, output).
- `server/scripts/measure.ts`: a fixed DM scenario with real turns in a scratch data folder (an agent with a 12 KB MEMORY.md, three messages, the last needs a fact from the notes).

## 2. Memory as an index plus topic files

- `server/src/memoryIndex.ts`. `MEMORY.md` is the index (cap 60 lines / 4000 characters); topics live in `data/agents/<id>/memory/*.md`. Only the index goes into a session's first message; the instructions say to read a topic when needed and keep one index line per topic.
- On boot, a flat `MEMORY.md` too big to be an index is split once at its headings (text before the first heading becomes `general.md`, no headings becomes `notes.md`) with the original kept as `MEMORY.backup.md`. A file that already fits the cap is left as is.
- Routes: `GET/PUT /api/agents/:id/memory` (index + status), `GET/PUT/DELETE /api/agents/:id/memory/topics/:name`.

## 3. Tidy memory

- Status reports what is over the caps (index lines, index size, 40k characters in all). The Memory tab and the agent page show a warning with **Tidy memory**, which queues a turn in the agent's DM with a fixed request (merge duplicates, drop stale notes, shorten the index, delete emptied topics) and a short report as the reply.
- The Memory tab lists the index and topic files; the index saves with Details, a topic with its own button.

## 4. Team memory per workspace

- `data/team/<workspace-id>/TEAM.md` + `topics/`. Every turn that runs in a workspace gets the folder as an extra directory, the rules in its instructions (project facts and decisions here, personal lessons in your own memory), and the index at the top of its first message.
- Editable in Workspace settings. When a turn changes the folder and its own tool calls name it, the chat gets "<Agent> updated team memory: …".

## 5. Rolling summary

- After a turn whose context passed `SUMMARY_THRESHOLD` (100k tokens; `SUMMARY_THRESHOLD_TOKENS` overrides), the same agent is asked, in the same session with tools off, to write a summary (goal, decisions, done, open, preferences). That is cheap: the session is in the cache. The reply is not shown; the app stores it (`conversation_summaries`), posts a "Summarized up to here" divider that carries the summary's cost, and resets that agent's session.
- A fresh session then starts from the summary, the last 6 messages before the point it resumes from, and what came after. A turn that itself started a fresh session is never summarized (its context is only the base prompt plus the summary).
- Details → About → **Summary** shows it and lets you edit it (applies to the next fresh session).

## 6. Catch-ups and the cache

- The same summary context is used for every fresh session: a DM's first turn in another workspace, a channel member catching up (a new member, a branch change), and the PM.
- The instructions (system prompt) hold only stable text: persona, style, memory and team rules with their paths. What changes (team index, memory index, summary, messages) goes into the first user message, in that order.

## Measurements (Haiku, `scripts/measure.ts`)

| | first turn context | first turn cache writes | first turn | recall turn | 3 turns | from cache |
|---|---|---|---|---|---|---|
| Before (flat 12 KB MEMORY.md in the first message) | 40.5k | 17.3k | $0.038 | $0.011 | $0.054 | 83% |
| After (index + topics) | 38.4k | 15.3k | $0.033 | $0.035 | $0.072 | 83% |

- Every new session is about 2k tokens (one MEMORY.md's worth) smaller, and cheaper to start.
- A turn that needs a note now reads one topic file: an extra model call, which on this run cost $0.02 more (Claude Code rewrote ~12k tokens of cache around the tool call). With notes that are rarely needed, or much bigger than 12 KB, the index wins; with small notes needed every time, inline was cheaper.
- With the threshold lowered to 40k, the summary turn cost $0.009 (51k tokens read from the cache, 1k written), and the next turn started a fresh session at 41k context instead of 53k.
