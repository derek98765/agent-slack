# Stage 7: Group Chat Orchestrator (PM) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A group chat can name one member as its orchestrator. Messages with no `@mention` go to it; it reads the message and each member's description and assigns the work with one line per agent. It stays quiet otherwise: routing shows as a compact line, and it posts a full message only to ask the user something, report a disagreement, or wrap up.

**Architecture:** A `PM` agent with the fixed id `pm` always exists (`ensurePm` on boot; the delete route refuses it). Agents gain a `description`; messages gain a `kind` (`chat` | `routing`); conversations gain `orchestratorId`. The `Orchestrator` gets a third path: no mentions + orchestrator set → a PM turn whose prompt lists the members and the reply format. `routing.ts` parses the PM's reply into assignments / ask / say / done. `TurnCoordinator.startTurn` accepts a `finalize` hook so the PM's reply is stored with the right kind (or dropped when it is just `DONE`) before `turn.done` fires. Dispatched agents run through the existing queue; the PM gets a follow-up turn after they finish.

**Tech Stack:** unchanged.

**Decisions (from Derek):** PM is a normal visible agent; the orchestrator is a per-conversation setting; `@mention` bypasses the PM; no orchestrator + no mention → nobody replies and the UI hints; `description` in frontmatter, editable, kept by the importer; PM coordinates only; routing lines are compact; the user can address the PM directly. Concurrency, agent-to-agent tools, and PM-run discussions are out of scope but must not be ruled out.

## Global Constraints

- **PM agent:** id `pm`, name "PM", persona "coordinates the team, assigns work, never does the task itself", `disallowedTools: [Edit, Write, MultiEdit, NotebookEdit, Bash]`, `model: haiku`, `description: "Project manager: routes work to the right agent and wraps up multi-step tasks."`. Created when missing at boot. `DELETE /api/agents/pm` → 400. Everything else about it is editable.
- **Routing format** (the PM is told this on every orchestrating turn): one line per assignment `@Name: what to do`, in order; `ASK: question` to ask the user; `SAY: message` for a message everyone should read; `DONE` when nothing needs doing. Parsing is lenient: assignment lines are taken wherever they appear; any other non-directive text becomes a normal message; a reply that is only `DONE` is not stored at all.
- **Message kinds:** a PM reply with at least one assignment is stored once with `kind: 'routing'` and the raw lines as text (so catch-up bundles carry `[PM]: @QA: test the signup flow` to the agents). The UI renders each `@Name:` line as "PM → Name: …" and other lines as text with `SAY:`/`ASK:` stripped.
- **Rounds and the cap:** the first PM turn for a user message and the agents it assigns are free (user-triggered). After those agents finish, the PM gets a follow-up turn; that turn and anything it assigns count as agent-to-agent turns under the existing `maxAgentTurns` cap. No assignments in a round → no follow-up.
- **Mentions win:** any `@mention` in a user message routes as today and the PM is not run, unless the PM itself is mentioned (then it runs as an orchestrating turn). Replies from assigned agents chain by mention as today.
- **Orchestrator setting:** `conversations.orchestrator_id` (nullable). Must be a member. Cleared when that agent leaves or is deleted. Direct chats ignore it.
- **Schema changes** are additive `ALTER TABLE ... ADD COLUMN` guarded by `PRAGMA table_info`, so existing databases upgrade in place.

## Review Focus

1. **Preamble text in the PM's reply** ("Sure, here's the plan: @QA: …"): the assignment still dispatches and the preamble is shown as text, nothing lost (Task 2 test).
2. **PM assigns an agent that isn't a member or misspells it**: the line is shown as text, not dispatched, and no crash (Task 2 test).
3. **PM says DONE on the follow-up**: no message stored, queue drains, `whenIdle` resolves (Task 2 test).
4. **Cap accounting**: cap 1, PM routes A (free), A replies, PM follow-up (1 chained) routes B → B is refused with the cap note (Task 2 test).
5. **Orchestrator removed mid-flight** or set to a non-member via the API → 400 for the latter; the former just stops future routing (Task 1 and 2 tests).
6. **No orchestrator, no mention**: nothing runs and the UI hint appears once under the composer (Task 3 manual).

---

### Task 1: Data: description, message kind, orchestrator setting, guaranteed PM

**Files:**
- Modify: `shared/src/index.ts`, `server/src/agents.ts`, `server/src/db.ts`, `server/src/importer.ts`, `server/src/app.ts`, `server/src/seed.ts` (add `ensurePm`), `server/src/index.ts`
- Test: `server/test/agents.test.ts`, `server/test/db.test.ts`, `server/test/importer.test.ts`, `server/test/app.test.ts`

**Interfaces:**
```ts
// shared
Agent.description: string                       // one line, for routing; '' allowed
Message.kind: 'chat' | 'routing'
Conversation.orchestratorId: string | null
// agents.ts: frontmatter key `description`; create/parse default ''
// db.ts
NewMessage.kind?: MessageKind (default 'chat'); deleteMessage(id): void
updateConversation(id, { ..., orchestratorId?: string | null })
removeMember? — not this stage; deleteAgent clears orchestrator_id where it pointed at the agent
// seed.ts
export const PM_ID = 'pm'; export function ensurePm(db: Db, dataDir: string): Agent
// REST
POST /api/conversations   body gains orchestratorId?: string | null (must be in memberIds) → 400 otherwise
PUT  /api/conversations/:id body gains orchestratorId?: string | null (must be a member)
DELETE /api/agents/pm → 400 { error: 'the PM agent cannot be deleted' }
PUT/POST /api/agents accept description (string)
GET /api/import/agents keeps description → created agents carry it
```

- [ ] **Step 1: Failing tests.** agents: `description` round-trips and defaults to ''. db: `insertMessage({ kind: 'routing' })` reads back; `deleteMessage`; `updateConversation({ orchestratorId })`; deleting the orchestrator agent nulls the field; a fresh `openDb` on a database created by the old schema gains the new columns (create the old tables by hand, reopen, insert with kind). importer: created agent has the file's `description`. app: create channel with `orchestratorId` (member ok, non-member 400), PUT it to null, PUT to a non-member 400; `DELETE /api/agents/pm` 400; `ensurePm` creates once and is idempotent; agent body `description` saved.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** In `Db`'s constructor, after `exec(SCHEMA)`, run `ensureColumn(table, column, ddl)` for `messages.kind` and `conversations.orchestrator_id`.
- [ ] **Step 4: PASS + typecheck. Step 5: Commit** `feat(server): agent descriptions, message kinds, per-channel orchestrator, guaranteed PM`.

---

### Task 2: Routing

**Files:**
- Create: `server/src/routing.ts`
- Modify: `server/src/orchestrator.ts`, `server/src/turns.ts` (`finalize` hook), `server/src/prompt.ts` (PM persona line is in the PM's AGENT.md, not here)
- Test: `server/test/routing.test.ts`, `server/test/orchestrator.test.ts`

**Interfaces:**
```ts
// routing.ts
export interface Assignment { agent: Agent; task: string }
export interface ParsedReply { assignments: Assignment[]; ask: string | null; say: string | null; done: boolean; other: string }
export function parseRoutingReply(text: string, members: Agent[], self: Agent): ParsedReply
export function buildOrchestratorPrompt(a: { title: string; members: Agent[]; self: Agent; userName: string; bundle: string }): string
// turns.ts
startTurn(conversationId, agentId, prompt, opts?: { finalize?: (result: RunTurnResult) => { kind: MessageKind; text: string } | 'drop' })
// orchestrator.ts
handleUserMessage: group, no mentions, orchestratorId is a member → enqueue runPm(conv.id, pmId, { chained: false })
runPm: bundle (as runCatchUp) → wrap with buildOrchestratorPrompt → startTurn with finalize → after done: dispatch assignments in order (chained = round > 0), then enqueue a follow-up runPm({ chained: true }) if there were assignments
```
`finalize` for a PM turn: parse; assignments → `{ kind: 'routing', text: reply }`; no assignments and only `DONE` → `'drop'`; otherwise `{ kind: 'chat', text: reply with SAY:/ASK: prefixes stripped }`. A dropped result still updates the session id and cost.

- [ ] **Step 1: Failing tests.** routing: the four line types, preamble + assignments, unknown name kept as text, longest-name match, case-insensitive names, `@QA:` vs `@QA` (without colon = plain mention, not an assignment). orchestrator: mention-less message runs the PM with a prompt listing "Reviewer: reviews plans" style member lines; PM reply `@Reviewer: check it` → Reviewer runs with a bundle containing `[PM]: @Reviewer: check it`, then the PM runs again and `DONE` leaves no message; PM misspelled name → no dispatch, message stored as chat; `@Reviewer` in the user message → PM never runs; `@PM do X` → PM runs (orchestrating) and its assignments dispatch; cap test from Review Focus 4; no orchestrator → nothing runs (existing behavior).
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.**
- [ ] **Step 4: PASS + typecheck. Step 5: Commit** `feat(server): PM orchestrates mention-less messages in channels`.

---

### Task 3: Web

**Files:**
- Modify: `web/src/api.ts`, `web/src/store.ts` (`hint`), `web/src/components/NewChannelModal.tsx` (Orchestrator dropdown, default `pm`), `web/src/components/DetailsPanel.tsx` (Orchestrator select for groups), `web/src/components/AgentForm.tsx` (description field; no Delete for `pm`), `web/src/components/MessageRow.tsx` + `web/src/format.ts` (routing rendering), `web/src/components/Composer.tsx` (hint), `web/src/components/MessagePane.tsx` (empty-state text mentions the orchestrator), `web/src/theme.css`
- Test: `web/test/format.test.ts` (routing line split), `web/test/store.test.ts` (hint set/cleared)

- [ ] **Step 1: Failing tests.** `splitRoutingLines(text, memberNames)` → `[{ to: 'QA', task }, { text }]`; store: sending a mention-less message in a group without orchestrator sets `hint`, the next send clears it.
- [ ] **Step 2 → 3: Implement.** Routing row: PM avatar, then one compact chip per assignment "→ **QA**: test the signup flow"; other lines as text. Hint under the composer: "Nobody was mentioned and this channel has no orchestrator, so no one will reply. Mention an agent with @, or pick an orchestrator in Details." Details: "Orchestrator" select (None + members) → `updateConversation`. Agent form: "Description (one line, used for routing)".
- [ ] **Step 4: Manual.** Create a channel with Assistant + Reviewer + PM (default orchestrator PM). Post "review the README for typos and then suggest one improvement" with no mention → PM line "PM → Reviewer: …", Reviewer replies, PM follow-up (DONE or SAY). Post "@Reviewer hi" → PM silent. Set orchestrator to None, post a mention-less message → hint. Try deleting PM → refused.
- [ ] **Step 5: Tests + typecheck + commit** `feat(web): orchestrator picker, routing lines, description field`.

---

### Task 4: Docs

- [ ] `README.md` (orchestrator section), `TODO.md` (stage 7 done; deferred: concurrency, agent-to-agent tools, PM-run discussions, PM cost note), spec §3.2 amendment. Commit `docs: stage 7 done`.

Stage 7 is complete when tests and typecheck pass and the Task 3 manual checks hold.
