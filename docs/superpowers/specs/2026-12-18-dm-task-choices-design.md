# DM task requests: clarify on cards, then choose how to work

Date: 2026-12-18. Status: draft for approval.

## Why

When the user asks an agent in its DM to build something, today the agent decides on its own whether the request is
clear enough, writes clarifying questions as text or a question card as it sees fit, and then either does the work or
ends with a "Suggested task" card (Start as task / Add to TODO / Do it here). The user can't easily see or steer two
things that matter: whether the agent understood the task, and who does the work and where.

This change makes both explicit, on cards:

1. A vague request is clarified on question cards, one question per card, each with a recommended option.
2. Once the task is clear, the agent's reply ends with a card asking how to work on it. For the Manager, the choices
   are rosters (one agent, a small team) shown with avatars. For any other agent, the choices are "Do it here" or
   "Work in a channel", with the difference explained.

## Goals

- In any DM (Manager or agent, every engine but Minds), a build request that is vague gets one question card at a time,
  recommended option first, before any work or task card.
- When the task is clear and is project work (the same rule as today's "Suggest a task"), the reply ends with a
  "How should we work on this?" card.
- Manager's card: up to 3 roster options it picks from the existing agents, each a button with the agents' avatars and
  names and a one-line reason, recommended one first. Choosing one opens a work channel with exactly that roster.
- Agent's card: "Work in a channel" and "Do it here", each with a line saying what it means, recommended one first.
- Both cards keep "Add to TODO" and add "Keep chatting".

## Non-goals

- Planning channels and work channels keep today's flow (team card, Suggested task card, Queue it here).
- Small, clear work is still just done: questions, advice, setting up the app, and for agents small one-place edits.
  No card for those.
- No change to how a started channel runs, reports back, or merges.
- Minds: unchanged (they don't suggest tasks).

## Anti-goals

- A card for every message. If small clear jobs start asking questions or showing the card, this has failed.
- Several questions at once on one card in this flow, or a question and the work card in the same reply.
- The Manager doing the work itself, or a roster that includes the Manager or an agent on vacation.

## Approaches

- **A. Options on the existing TASK block and card (picked).** The TASK block gains optional `OPTION:` lines. The
  server resolves names to agents and stores them in the `task_offer` block; the card renders them. One format for all
  engines; reuses the project picker, `ChatTasks.start`, the result report and the collapsed state.
- B. A `suggest_work` app tool for the Manager (like `suggest_team`). Validates names at call time, but other agents
  have no app tools, so they'd still need the block: two ways to make one card.
- C. A plain question card ("How should we work on this?") whose answer comes back as text, after which the agent
  opens the channel. The Manager must never open channels itself, the question card can't show avatars, and it costs
  an extra turn.

The user left the how to me; A was chosen because it builds on the existing card and works on every engine.

## Decided

### Clarifying (prompt only)

- `taskLines` (DM instructions) and `taskReminder` gain: when the request is project work and something that changes
  what gets built is unclear, ask exactly one question with the question card (Claude: `AskUserQuestion` with one
  question; other engines: one `QUESTION:` block), 2–4 options, recommended first with "(Recommended)". Ask the next
  question only after the answer. Never a question and a TASK block in one reply. When the request is already clear,
  ask nothing and go to the card.
- `askingLines` stays as is for everything else (it still allows up to 4 at once outside this flow).

### The TASK block

```
TASK: Fix the checkout total rounding
OPTION: Quick fix | bug-fixer | One agent, a small fix in one place.
OPTION: With review | bug-fixer, qa-reviewer | The fix, then an independent check.
Goal: …
```

- `OPTION: <label> | <agent names, comma-separated> | <one-line reason>` lines come right under the TASK line, before
  the brief. Manager only. 1–3 of them; the first is the recommended one. Names are agent names or slugs as
  `list_agents` shows them, case-insensitive.
- Other agents write a `PICK: here` or `PICK: channel` line instead (optional; default `channel`), saying which they
  recommend.
- Parsing (`parseTaskBlock`): option and pick lines are read off the top of the brief and never appear in it.
  Malformed lines are dropped silently. *(My call.)* In channels they are stripped the same way but ignored, so
  channel cards don't change.
- A Claude agent asks with `AskUserQuestion`, which pauses inside the turn, so it may ask its questions one after
  another and end the same turn with the card. Other engines ask one `QUESTION:` block per reply.

### Stored block

`TaskOfferBlock` gains:

- `options?: { label: string; agentIds: string[]; reason?: string }[]` (Manager's card). On creating the message,
  names are resolved against current agents; the Manager, Minds agents, agents on vacation, and unknown names are
  dropped. *(My call.)* A one-agent option must be an agent that can edit files (`canWrite`); a lone read-only agent
  (a reviewer, say) is dropped, since a channel of one reviewer has no one to build. Read-only agents are fine in a
  roster of two or more. An option left with no agents is dropped. If none are left the card has no options and
  behaves like today's Manager card: the same kicker, one primary "Start as task", and the Manager picks the team.
- `pick?: 'here' | 'channel'` (agent's card).
- `chosen?: number`: the option index that was started.
- New status `chatting`: the user picked "Keep chatting".

### Manager's card

- Title: the task title. Kicker: "How should we work on this?". Brief under it, as today (clip + "Show the whole
  brief"). Project line/picker as today.
- One button per option, stacked full width: label, the agents' avatars (existing agent avatar component, overlapping
  when several) and names, the reason as a muted line. The first is primary and carries a "Recommended" pill; the rest
  are default.
- Under them, quiet link buttons: "Add to TODO" and "Keep chatting".
- Starting an option calls `start(messageId, workspaceId, optionIndex)`:
  - one agent: the channel opens with only that agent, and the kickoff is addressed to them ("this is yours to do"),
    the same path as a task started from that agent's own DM;
  - several: the channel opens with that roster and the Manager leads, the same path as a team accepted on the team
    card (`work_kickoff`).
  - The server re-checks the roster at start with the same rules (agent deleted, on vacation, or a lone agent that
    can no longer edit files): 409 "X is no longer available. Ask the Manager for another option." and the card
    stays open.

### Agent's card

- Kicker: "How should we work on this?". Brief and project line as today.
- Two buttons, the recommended one first and primary with a "Recommended" pill:
  - **Work in a channel**: "Runs on its own branch in a new channel. This chat stays free, and the result is posted
    back here." (today's Start as task, solo).
  - **Do it here**: "I do it in this chat, now. Quick to follow, but this chat is busy until I'm done." (today's
    Do it here).
- Quiet links: "Add to TODO", "Keep chatting".

### Keep chatting

- Sets status `chatting`; the card collapses to its one-line form with the pill "Kept chatting" and focuses the
  message box. No message is sent to the agent; on its next turn `taskNews` tells it the user wanted to keep talking,
  and to send the block again with the same title once the user seems ready.
- *(My call.)* It isn't final: the collapsed line has a "Show options" link that opens the full card again, and
  start, Add to TODO and Do it here accept `chatting` as well as `open`. `replaceOlderOffers` replaces open and
  `chatting` cards with the same title, so only the newest can be used.

### Prompts

- Manager (`taskLines(true)`, `taskReminder(true)`): call `list_agents` before writing options; pick the smallest
  roster that fits; one-agent option first when the job is small; never list itself. Explain the OPTION syntax.
- Agents (`taskLines(false)`): the PICK line; recommend `here` only for a job that is quick and in one area.
- The Manager no longer refuses "Do it here" anywhere because its card simply has no such button.

### Docs and tests

- `DESIGN.md`: update the "Suggested task" row for the DM card, the option button with avatars, and the Kept chatting
  state.
- Tests: parsing (options, pick, malformed lines, options not leaking into the brief), name resolution and dropping,
  start with a one-agent and a team option, the 409 re-check, Keep chatting status and `taskNews`, the card rendering
  both variants.

## Left to the builder

- Exact CSS for the option buttons, within DESIGN.md tokens and existing pieces.
- Whether `options` resolution happens in `taskOfferMessage` or the caller in `turns.ts`.
- How "Kept chatting" reads in `taskOfferText` (what agents and search see).
