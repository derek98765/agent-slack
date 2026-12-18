# DM task choices Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In a DM, agents clarify vague build requests one question card at a time, then end with a "How should we work on this?" card: rosters with avatars from the Manager, "Work in a channel" / "Do it here" from other agents.

**Architecture:** The existing `TASK:` block gains `OPTION:` (Manager) and `PICK:` (agents) lines. `parseTaskBlock` reads them; the turn resolves option names to agents and stores them on the `task_offer` block; `ChatTasks.start` opens the channel with the chosen roster. A new `chatting` status backs "Keep chatting". `TaskOfferCard` renders the new choices; prompts teach the syntax and the one-question rule.

**Tech Stack:** TypeScript, Hono server, React web, vitest (`npm test -w server`, `npm test -w web`).

**Spec:** `docs/superpowers/specs/2026-12-18-dm-task-choices-design.md`

## Global Constraints

- DMs only. Planning channels and work channels keep today's cards; OPTION/PICK lines there are stripped from the brief and ignored.
- Minds: unchanged (no task rule, no card).
- Max 3 Manager options; first is recommended. Agent `PICK` is `here` or `channel`, default `channel`.
- A roster never holds the Manager, a Minds agent, an agent on vacation, or an unknown name. A one-agent option must be `canWrite`.
- Card copy (verbatim): kicker "How should we work on this?"; "Work in a channel" / "Runs on its own branch in a new channel. This chat stays free, and the result is posted back here."; "Do it here" / "I do it in this chat, now. Quick to follow, but this chat is busy until I'm done."; pill "Recommended"; links "Add to TODO", "Keep chatting"; collapsed pill "Kept chatting", link "Show options".
- 409 text on a stale roster: `${name} is no longer available. Ask the Manager for another option.`
- Never use `confirm()`/`alert()`/`prompt()`. Follow DESIGN.md and update its "Suggested task" row in the same change. Never kill the dev servers (3001, 4999).
- Work in a worktree off `develop` (it has the user's uncommitted changes; don't touch them).

## Review Focus

1. **Old cards** (a `task_offer` with no `options`/`pick`, including ones synced from the other laptop) render and start exactly as before. → Task 3 and Task 5 tests.
2. **Names the Manager gets slightly wrong**: different case, the slug instead of the name, itself, a Mind, a duplicate in one option. → Task 2 test.
3. **The roster changed after the card was shown**: agent deleted, set on vacation, or a lone agent made read-only → 409, card stays open. → Task 3 test.
4. **OPTION/PICK lines in the wrong place** (under "Goal:", in bold, after a blank line) never reach the channel's brief; inside a code block they stay. → Task 1 test.
5. **Two clicks on two different options** at once open one channel. → Task 3 test.

---

### Task 1: Types and parsing

**Files:**
- Modify: `shared/src/taskOffers.ts` (types, `offerOutcome`)
- Modify: `server/src/taskOffers.ts` (`parseTaskBlock`, `ParsedTask`, `taskOfferMessage`)
- Test: `server/test/dmTaskChoices.test.ts` (new)

**Interfaces:**
- Produces (shared):
  - `TaskOfferStatus` adds `'chatting'`.
  - `interface TaskOption { label: string; agentIds: string[]; reason?: string }`
  - `TaskOfferBlock` adds `options?: TaskOption[]`, `pick?: 'here' | 'channel'`, `chosen?: number`.
- Produces (server):
  - `interface RawOption { label: string; names: string[]; reason?: string }`
  - `ParsedTask` adds `options: RawOption[]`, `pick: 'here' | 'channel' | null`.
  - `taskOfferMessage(blocks, text, sourceMessageId?, extras?: (p: ParsedTask) => Pick<TaskOfferBlock, 'options' | 'pick'>)`: spreads `extras(parsed)` into the block; without `extras`, the block has neither field.

- [ ] **Step 1: Write the failing tests** in `describe('OPTION and PICK lines')`:
  - `parseTaskBlock('TASK: Fix rounding\nOPTION: Quick fix | bug-fixer | One agent.\nOPTION: With review | Bug-Fixer, qa-reviewer\nGoal: totals round right.')` equals `{ prose: '', title: 'Fix rounding', brief: 'Goal: totals round right.', options: [{ label: 'Quick fix', names: ['bug-fixer'], reason: 'One agent.' }, { label: 'With review', names: ['Bug-Fixer', 'qa-reviewer'] }], pick: null }`.
  - `**OPTION:** A | x` and an OPTION line placed after `Goal:` are both read and removed from the brief.
  - A fourth OPTION line is dropped (3 kept). `OPTION: no pipe`, `OPTION: | x`, `OPTION: Label |` are dropped.
  - `PICK: here` → `pick: 'here'`; `PICK: Channel` → `'channel'`; `PICK: soon` → `null`; line removed from the brief either way.
  - Inside a fenced code block in the brief, `OPTION: A | x` stays in the brief and isn't read.
  - The existing `SUGGESTION` parses with `options: []`, `pick: null` (update the four existing `toEqual` assertions in `server/test/stage52.test.ts` to include these two fields).
  - `taskOfferMessage(blocks, text, undefined, () => ({ options: [{ label: 'A', agentIds: ['x'] }], pick: 'here' }))` gives a `task_offer` with those fields; without `extras` it has no `options`/`pick` keys.

- [ ] **Step 2: Run** `npm test -w server -- dmTaskChoices stage52` → FAIL (`options` missing).

- [ ] **Step 3: Implement.** In `parseTaskBlock`, after taking the brief, walk its lines (tracking code fences), match `^\s*\**(OPTION|PICK)\**\s*:\s*\**\s*(.*?)\s*\**\s*$` (capitals only, like TASK), collect, and drop those lines; trim the brief. Split OPTION on `|`: label, names (comma-split, trimmed, empty removed), optional reason; drop if label or names empty; keep the first 3. In shared, `offerOutcome` for `chatting` returns `'The user wanted to keep talking about it before choosing.'`

- [ ] **Step 4: Run** `npm test -w server -- dmTaskChoices stage52` → PASS. Also `npx tsc -p shared --noEmit` and `npx tsc -p server --noEmit` clean.

- [ ] **Step 5: Commit** `git commit -m "Read OPTION and PICK lines in a suggested task"`

---

### Task 2: Rosters on the card

**Files:**
- Modify: `server/src/taskOffers.ts` (`resolveOptions`, `replaceOlderOffers`)
- Modify: `server/src/turns.ts:412-414` (pass `extras`)
- Test: `server/test/dmTaskChoices.test.ts`

**Interfaces:**
- Consumes: `RawOption`, `TaskOption`, `taskOfferMessage(..., extras)` from Task 1.
- Produces: `resolveOptions(agents: Agent[], raw: RawOption[]): TaskOption[]` (pure).
- Produces: `rosterProblem(agents: Agent[], agentIds: string[]): string | null` (pure): null when the roster is valid under the same rules, else the 409 text naming the first missing/invalid agent (an unknown id names "An agent").

- [ ] **Step 1: Write the failing tests:**
  - `resolveOptions`: matches name or slug case-insensitively; drops the admin, `engine: 'minds'`, `status: 'vacation'`, unknown names; dedupes ids in one option; drops an option left empty; drops a one-agent option whose agent can't write (`disallowedTools` with `Edit`/`Write`/…), but keeps that agent inside a two-agent option.
  - `rosterProblem`: `null` for a valid roster; `'Dana is no longer available. Ask the Manager for another option.'` when Dana is on vacation; same when a lone Dana became read-only; `'An agent is no longer available. …'` for an unknown id.
  - Through the app (reuse the `setup` helper pattern from `stage52.test.ts`; copy it into this file): the PM's DM reply `'TASK: Add dark mode\nOPTION: Quick fix | dana\nOPTION: Team | Dana, PM, Nobody\nGoal: a dark theme.'` stores `options: [{ label: 'Quick fix', agentIds: [dana.id] }, { label: 'Team', agentIds: [dana.id] }]`; Dana's DM reply with `PICK: here` stores `pick: 'here'` and no `options`; Dana's reply with OPTION lines stores no `options`. A channel reply with OPTION lines stores neither field and its brief has no OPTION line.
  - `replaceOlderOffers` also replaces a `chatting` card with the same title.

- [ ] **Step 2: Run** `npm test -w server -- dmTaskChoices` → FAIL.

- [ ] **Step 3: Implement.** In `turns.ts`, for `conv.kind === 'direct'` pass `extras = (p) => agent.admin ? { options: resolveOptions(db.listAgents(), p.options) } : { pick: p.pick ?? 'channel' }`; channels pass none. The agent list is `db.listAgents()`. `canWrite` and `onVacation` come from `shared`. In `replaceOlderOffers`, match `"status":"open"` or `"status":"chatting"` and call `settleTaskOffer(..., { status: 'replaced' }, ['open', 'chatting'])`.

- [ ] **Step 4: Run** `npm test -w server -- dmTaskChoices stage52` → PASS.

- [ ] **Step 5: Commit** `git commit -m "Resolve the Manager's roster options when a task is suggested"`

---

### Task 3: Start an option, Keep chatting

**Files:**
- Modify: `server/src/chatTasks.ts` (`answer`, `start`, `addToTodo`, `doHere`, new `keepChatting`)
- Modify: `server/src/app.ts:1251-1278` (body `option`, new route)
- Modify: `server/src/taskOffers.ts` (`taskNews`)
- Modify: `web/src/api.ts:162-166`
- Test: `server/test/dmTaskChoices.test.ts`

**Interfaces:**
- Consumes: `rosterProblem` (Task 2), `TaskOfferBlock.options/chosen`, status `chatting` (Task 1).
- Produces:
  - `ChatTasks.start(messageId: string, workspaceId?: string, option?: number)`
  - `ChatTasks.keepChatting(messageId: string): Promise<Message>`
  - `POST /api/messages/:id/task/start` body `{ workspaceId?: string; option?: number }`; a non-integer `option` → 400 `'option must be a number'`; out of range → 400 `'That option no longer exists.'`; `option` on a card without options is ignored.
  - `POST /api/messages/:id/task/chat` → 201 `{ message }`.
  - web: `api.startSuggestedTask(messageId, workspaceId, option?: number)`, `api.keepChattingAboutTask(messageId): Promise<{ message: Message }>`.

- [ ] **Step 1: Write the failing tests:**
  - PM card with options `[Quick fix: Dana, Team: Dana + Ann]` (add an agent Ann that can write). `start(pmDm, { workspaceId, option: 0 })` → channel members `['Dana', 'PM']`, kickoff contains `'@Dana, this is yours to do:'`, only Dana takes the first turn; offer `{ status: 'started', chosen: 0 }`.
  - `option: 1` → members `Ann, Dana, PM`, kickoff has a `work_kickoff` block and `'The agents for this are in the channel. Assign the work:'`; PM takes the first turn.
  - Dana on vacation, then `option: 0` → 409 `'Dana is no longer available. Ask the Manager for another option.'`, card still `open`. Same for Dana made read-only with `option: 0`.
  - `Promise.all` of `option: 0` and `option: 1` → statuses `[201, 409]`, one channel.
  - An old-style PM card (no `options`) with no `option` → today's behaviour (members `['PM']`).
  - `POST /task/chat` → card `chatting`; then `/task/start` with `option: 0` works; `/task/chat` on a started card → 409. `/task/todo` and Dana's `/task/here` accept a `chatting` card.
  - `taskNews` after Keep chatting contains `'"Add dark mode": the user wants to keep talking about it before choosing. Once they seem ready, suggest it again with the same title.'`
  - Update `stage52.test.ts` "is refused in the Manager's DM" only if its message changes (it shouldn't).

- [ ] **Step 2: Run** `npm test -w server -- dmTaskChoices` → FAIL.

- [ ] **Step 3: Implement.**
  - `answer`: accept `open` and `chatting`.
  - `start`: if `offer.options?.length` and `option` is given, take `roster = offer.options[option].agentIds`, check `rosterProblem` (409 via `ChannelError`), then: one agent → `memberIds: [id]` and the existing `alone` path with that agent (not the DM's owner); several → `memberIds: roster` and the existing `team` path. Otherwise unchanged. Settle with `chosen: option` from `['open', 'replaced', 'chatting']`.
  - `addToTodo`/`doHere`: settle from lists that include `chatting`.
  - `keepChatting`: settle `{ status: 'chatting' }` from `['open']`; null → 409 `'This suggestion was already answered.'`.
  - `taskNews`: add the line above for offers decided as `chatting` since `lastSeenId`.

- [ ] **Step 4: Run** `npm test -w server` → all PASS.

- [ ] **Step 5: Commit** `git commit -m "Start a suggested task with the chosen roster, and keep chatting about it"`

---

### Task 4: Prompts

**Files:**
- Modify: `server/src/prompt.ts` (`taskLines`, `taskReminder`)
- Test: `server/test/prompt.test.ts`

**Interfaces:** none new; `taskLines(manager)` and `taskReminder(manager)` keep their signatures.

- [ ] **Step 1: Write the failing tests** (`describe('DM task choices')`):
  - `taskLines(true).join('\n')` contains `'OPTION: Quick fix | '`, `'list_agents'`, `'one question at a time'`, and `'Never yourself'`; no `'PICK:'`.
  - `taskLines(false).join('\n')` contains `'PICK: here'`, `'PICK: channel'`, `'one question at a time'`; no `'OPTION:'`.
  - Both say a question and a TASK block never go in the same reply: contain `'Never ask a question and write a TASK block in the same reply.'`
  - `taskReminder(true)` and `taskReminder(false)` contain `'one question at a time'`.

- [ ] **Step 2: Run** `npm test -w server -- prompt` → FAIL.

- [ ] **Step 3: Write the copy.** Add to `taskLines`, before "To suggest one":
  - Both: `Before you suggest it: if something that changes what gets built is unclear, ask about it first, one question at a time, on a question card with 2 to 4 options, your pick first with "(Recommended)". Ask the next one only after the answer. When the request is clear, ask nothing. Never ask a question and write a TASK block in the same reply.`
  - Manager: `Under the TASK line, give 1 to 3 ways to staff it, best first, one per line: "OPTION: <short label> | <agent names, comma-separated> | <one short reason>". Call list_agents first and use their names. Put the smallest roster that fits first: one agent that can edit files for a small job, a builder plus a reviewer when it needs checking. Never yourself, a Mind, or an agent on vacation.` Example in the block: `OPTION: Quick fix | bug-fixer | A small fix in one place.`
  - Agent: `Under the TASK line, say which way you recommend: "PICK: channel" (its own branch, this chat stays free) or "PICK: here" (you do it in this chat now; only for a quick job in one area).`
  - `taskReminder`: add `Unclear? Ask one question at a time on a question card first.`

- [ ] **Step 4: Run** `npm test -w server` → PASS (fix any stage52 assertions on exact prompt text).

- [ ] **Step 5: Commit** `git commit -m "Teach DM agents to clarify one question at a time and offer ways to work"`

---

### Task 5: The card

**Files:**
- Create: `web/src/taskChoices.ts` (pure)
- Modify: `web/src/components/TaskOfferCard.tsx`
- Modify: `web/src/theme.css` (option buttons, near `.task-offer` rules)
- Modify: `DESIGN.md` (the "Suggested task and its result (stage 52)" row)
- Test: `web/test/taskChoices.test.ts` (new)

**Interfaces:**
- Consumes: `TaskOfferBlock.options/pick/chosen`, status `chatting`; `api.startSuggestedTask(id, ws, option)`, `api.keepChattingAboutTask(id)` (Task 3).
- Produces:
  ```ts
  type Choice =
    | { kind: 'option'; index: number; label: string; reason?: string; agentIds: string[]; recommended: boolean }
    | { kind: 'channel' | 'here'; label: string; note: string; recommended: boolean };
  /** null: not a DM card, keep today's buttons. */
  export function workChoices(block: TaskOfferBlock, conv: Pick<ConversationWithMembers, 'kind' | 'members'>): Choice[] | null;
  ```

- [ ] **Step 1: Write the failing tests:**
  - Manager DM, 2 options → two `option` choices, first `recommended: true`, second false.
  - Manager DM, no `options` (old card or all dropped) → `[{ kind: 'channel', label: 'Start as task', … recommended: true }]` (the today's-start button).
  - Agent DM, `pick: 'here'` → `[here (recommended), channel]` with the spec's labels and notes verbatim; `pick: 'channel'` or undefined → `[channel (recommended), here]`.
  - Channel conversation → `null`.

- [ ] **Step 2: Run** `npm test -w web -- taskChoices` → FAIL.

- [ ] **Step 3: Implement** `workChoices`, then the card:
  - When `workChoices` is non-null: kicker "How should we work on this?", title, brief, project line/picker as today, then the choices stacked full width (`.task-choice` buttons): label + `Pill` "Recommended" on the first; for options an `.avatar-stack` of `AgentAvatar` (size 20, from `useStore` agents by id, skipping missing) followed by the names; the reason/note as a muted line. The recommended one is `appearance="primary"`. Under them, `link` buttons "Add to TODO" and "Keep chatting". Busy/error states as today ("Starting…", Try again).
  - Option → `api.startSuggestedTask(id, ws.id, index)`; channel → `api.startSuggestedTask(id, ws.id)`; here → `api.doSuggestedTaskHere`; Keep chatting → `api.keepChattingAboutTask(id)` then focus the composer the way other cards do.
  - `null` → today's card unchanged.
  - `Answered`: `STATE.chatting = 'Kept chatting'`; for `chatting`, a "Show options" link that renders the open card again (local state).
  - CSS with tokens only (`design.test.ts` checks raw colours and type sizes).
  - DESIGN.md: describe the DM variant (kicker, stacked choices, avatars, Recommended pill, Add to TODO/Keep chatting links, Kept chatting + Show options) in the existing row.

- [ ] **Step 4: Run** `npm test -w web` and `npx tsc -p web --noEmit` → PASS.

- [ ] **Step 5: Check it live.** Start the web app from the worktree on another port (never stop 3001/4999), and in Chrome (an iframe at 1920 and 393 per the user's rule, a labelled tab) check both cards, the avatars, Keep chatting → Show options, and an old card.

- [ ] **Step 6: Commit** `git commit -m "Show how to work on a suggested task, with avatars for the Manager's options"`
