# Stage 5: Agent-to-Agent Replies and Safety Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Agents in a channel can talk to each other by `@mentioning`, bounded by a per-conversation loop cap and an optional cost cap. Tool calls that match an agent's ask patterns pause the turn until the user answers an approval card (Allow / Always allow / Deny). A **Stop** button aborts everything in a conversation. Agents can be created with git worktree isolation.

**Architecture:** The `Orchestrator` gains a per-conversation chain counter (agent-triggered turns since the last user message) and a generation number (bumped by stop so queued jobs skip). After each group turn it parses the reply for mentions and queues those agents as *chained* turns. A new `permissions.ts` holds the rule matcher, the policy (`deny` / `ask` / `allow`), and an `ApprovalBroker` that persists `approvals` rows, emits WebSocket events, and blocks the SDK's `canUseTool` callback until the UI answers. `TurnCoordinator` wires the broker into each turn and gains `stop(conversationId)`. A new `worktrees.ts` wraps `git worktree add/remove`. The web app gets approval cards in the thread, a Stop button in the header, a limits form in Details, and worktree fields in the agent form.

**Tech Stack:** unchanged. Worktrees shell out to the system `git`.

**Spec:** `docs/superpowers/specs/2026-09-24-agent-chat-app-design.md` §3.2, §5, §6, §7, §9 stage 5, §10.

## Global Constraints

- One agent runs at a time per conversation (unchanged). Chained turns go through the same queue as user-triggered ones.
- **Loop cap** counts agent-triggered turns only. The user's own mentions never count. Counter resets on every user message. Default 4, stored on the conversation. When a chained turn would exceed the cap, post one system note and skip; later chained jobs from the same burst also skip silently.
- **Cost cap** is the sum of `messages.cost_usd` in the conversation vs `max_cost_usd` (null = unlimited). Checked before every dispatch, user-triggered or chained, in direct chats and groups. One system note per user message.
- **Permission policy** order: `disallowed_tools` (SDK `disallowedTools`, plus the callback denies as a backstop) → `always_allow` (SDK `allowedTools`, plus the callback allows) → `ask_patterns` → approval card → everything else allows.
- Rule syntax is Claude Code's: `Tool` or `Tool(pattern)`. `*` is a wildcard; a trailing `:*` (the CLI's prefix form) means the same as ` *`. The pattern matches the tool's primary string: `command` for Bash, `file_path` for Read/Edit/Write/NotebookEdit, `pattern` for Glob/Grep, `url` for WebFetch, `query` for WebSearch; other tools match their JSON input.
- "Always allow" persists the SDK's suggested rules (or `Tool(<primary>)` when there are none) into `agents.always_allow`, and returns them as `updatedPermissions` so the running session stops asking too.
- Pending approvals on boot are stale (the turn died with the process) → marked `denied`.
- **Stop** is per conversation: bump the queue generation, deny pending approvals, abort the running turn. The aborted turn keeps its partial blocks, posts "X was stopped." and never chains.
- **Worktrees** live at `data/worktrees/<agent-id>`; the agent's `workingDir` is that path. Branch defaults to `agent/<slug>`; an existing branch is reused. Deleting the agent runs `git worktree remove --force` (failure is logged, the agent is still deleted). Repo/branch/isolation are fixed after creation.

## Review Focus

1. **Ping-pong**: A mentions B, B mentions A, forever. With cap 4 exactly four chained turns run, then one system note, then silence until the user posts (Task 1 test).
2. **Chained mention of an agent already queued**: B queued by the user, then A's reply mentions B. B's second catch-up has an empty bundle → no turn, no count (Task 1 test).
3. **Cost cap reached mid-burst**: the next dispatch posts a note and skips; the user raising the cap in Details lets the next message through (Task 1 test).
4. **Approval answered after Stop** or twice: the second answer gets 409; the turn never resumes (Task 2 and 3 tests).
5. **Stop while an approval is pending**: the callback resolves deny, the SDK is aborted, the transcript ends with "stopped", chained mentions in the partial reply are ignored (Task 3 test).
6. **Worktree add fails** (not a repo, branch checked out elsewhere): 400 with git's message, no agent row left behind (Task 4 test).

---

### Task 1: Agent-to-agent replies, loop cap, cost cap, conversation limits

**Files:**
- Modify: `server/src/orchestrator.ts`, `server/src/db.ts` (`updateConversation`, `conversationCost`), `server/src/app.ts` (`PUT /api/conversations/:id`)
- Test: `server/test/orchestrator.test.ts`, `server/test/app.test.ts`

**Interfaces:**
```ts
// db.ts
updateConversation(id: string, patch: { maxAgentTurns?: number; maxCostUsd?: number | null }): Conversation | null
conversationCost(id: string): number            // SUM(cost_usd) over its messages
// orchestrator.ts (additions)
class Orchestrator {
  // after a group turn: parseMentions(reply, members) minus self → enqueue as chained
  // chained turns: skip + note when chain count >= conv.maxAgentTurns
  // every dispatch: skip + note when conv.maxCostUsd != null && conversationCost >= maxCostUsd
}
// REST
PUT /api/conversations/:id  { maxAgentTurns?: number (integer 0–100); maxCostUsd?: number | null (>= 0) } → 200 ConversationWithMembers; 400 bad field; 404
```

- [ ] **Step 1: Failing tests** (append to `describe('Orchestrator')`)
  - *ping-pong stops at the cap*: run fn returns `@Reviewer` from Planner and `@Planner` from Reviewer. `post('@Planner go')`, `whenIdle`. Expect 5 agent messages (1 user-triggered + 4 chained), the last message a system note matching `/agent-to-agent/i`, and `db.updateConversation(conv.id, { maxAgentTurns: 1 })` + a new post → exactly 2 more agent messages and another note.
  - *chained mention of an already-queued agent runs once*: user posts `@Planner @Reviewer`; Planner's reply says `@Reviewer look`. Expect turn order `['Planner','Reviewer']` only, and Reviewer's bundle contains Planner's reply.
  - *self mentions are ignored*: Planner replies `@Planner note to self`. One turn total.
  - *cost cap*: run fn returns `costUsd: 0.6`. `updateConversation(conv.id, { maxCostUsd: 1 })`. Post `@Planner` twice with `whenIdle` between. First runs; second is skipped with a system note matching `/cost cap/i`. Raise the cap to 5, post again → runs. Direct chats: same check using the direct conversation.
  - *app.test*: `PUT /api/conversations/:id` accepts `{ maxAgentTurns: 2, maxCostUsd: 1.5 }`, rejects `{ maxAgentTurns: -1 }`, `{ maxAgentTurns: 1.5 }`, `{ maxCostUsd: 'x' }`, 404 unknown id.

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement**

`orchestrator.ts`: keep a `Map<conversationId, { chained: number; capNoted: boolean; costNoted: boolean; gen: number }>`. `handleUserMessage` resets `chained` and both flags. `enqueue(conversationId, job)` captures the current `gen` and only runs the job if it still matches. Split dispatch into `runDirect` and `runCatchUp(conversationId, agentId, chained)`; both call `costCapped(conv)` first. `runCatchUp`: cap check (chained only) → bundle → if empty return → if chained `state.chained++` → `await startTurn(...).done` → advance `lastSeen` → if `gen` unchanged and `result?.text`, enqueue `parseMentions(result.text, members).filter(a => a.id !== agentId)` as chained. System notes go through `db.insertMessage({ sender: 'system' })` + `bus.emit('message.created')`; the orchestrator therefore takes `bus` in its deps (tests pass one).

`app.ts`: the PUT route validates and calls `db.updateConversation`; returns `db.getConversation(id)`.

- [ ] **Step 4: Run** `npm test` + typecheck → PASS. **Step 5: Commit** `feat(server): agent-to-agent replies with loop and cost caps`.

---

### Task 2: Permission policy and approval broker

**Files:**
- Create: `server/src/permissions.ts`
- Modify: `shared/src/index.ts` (`Approval`, events), `server/src/db.ts` (approvals), `server/src/runner.ts` (`RunTurnInput.canUseTool`), `server/src/turns.ts` (wire the broker), `server/src/app.ts` (routes), `server/src/index.ts`
- Test: `server/test/permissions.test.ts`, `server/test/app.test.ts`

**Interfaces:**
```ts
// shared
export type ApprovalStatus = 'pending' | 'allowed' | 'always' | 'denied';
export interface Approval { id: string; conversationId: string; agentId: string; toolName: string; input: unknown; status: ApprovalStatus; createdAt: string; resolvedAt: string | null }
ServerEvent |= { type: 'approval.requested'; approval: Approval } | { type: 'approval.resolved'; approval: Approval }
// permissions.ts
export function parseRule(rule: string): { toolName: string; pattern: string | null }
export function ruleMatches(rule: string, toolName: string, input: Record<string, unknown>): boolean
export function decide(agent: Agent, toolName: string, input: Record<string, unknown>): 'deny' | 'ask' | 'allow'
export function ruleFor(toolName: string, input: Record<string, unknown>): string   // Tool(<primary>) fallback for "always allow"
export class ApprovalBroker {
  constructor(deps: { db: Db; bus: EventBus })
  request(a: { conversationId; agentId; toolName; input; signal?: AbortSignal }): Promise<'allowed' | 'always' | 'denied'>
  resolve(id: string, decision: 'allow' | 'always' | 'deny'): Approval | null   // null: unknown; throws ApprovalResolvedError if not pending
  denyAll(conversationId: string): void
  pending(conversationId: string): Approval[]
  denyStale(): void   // boot: every pending row → denied
}
export function createCanUseTool(a: { agent: Agent; conversationId: string; broker: ApprovalBroker; db: Db }): CanUseTool
// db.ts
insertApproval / getApproval / resolveApproval(id, status) / listApprovals(status, conversationId?)
// runner.ts
RunTurnInput.canUseTool?: CanUseTool   // buildOptions uses it, else allow-all; alwaysAllow → options.allowedTools
// turns.ts
TurnCoordinatorDeps.approvals?: ApprovalBroker
// REST
GET  /api/conversations/:id/approvals → Approval[] (pending)
POST /api/approvals/:id  { decision: 'allow' | 'always' | 'deny' } → 200 Approval; 400 bad decision; 404; 409 already resolved
```

- [ ] **Step 1: Failing tests** `server/test/permissions.test.ts`
  - `ruleMatches('Bash(git push *)', 'Bash', { command: 'git push origin main' })` true; `'git pushx'` false; `'Bash(git push:*)'` behaves the same; `'Bash'` matches any command; `'Read(/etc/*)'` vs `file_path`; `'Bash(rm *)'` does not match `Read`.
  - `decide`: disallowed wins over always_allow; always_allow wins over ask; ask; default allow.
  - Broker: `request()` inserts a pending row and emits `approval.requested`; `resolve(id, 'always')` resolves the promise with `'always'`, emits `approval.resolved`; second `resolve` throws; `denyAll` resolves every pending request in that conversation with `'denied'`; an aborted `signal` resolves `'denied'` and marks the row.
  - `createCanUseTool`: for an ask-pattern tool, returns `{ behavior: 'allow', updatedPermissions }` on `'always'` and appends `Bash(git push:*)`-style rules (from the SDK `suggestions`, or `ruleFor()` when absent) to `agent.alwaysAllow` in the DB; returns `{ behavior: 'deny', message }` on deny; never calls the broker for a non-matching tool.
  - `app.test`: a run fn that calls `i.canUseTool!('Bash', { command: 'rm -rf x' }, { signal, suggestions: [] })` → the turn blocks, `GET .../approvals` lists one, `POST /api/approvals/:id { decision: 'allow' }` unblocks it, the reply lands; a second POST → 409; unknown id → 404.

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** as specified. In `turns.startTurn`, build `canUseTool` when a broker is present and pass it in `RunTurnInput`. `index.ts` constructs the broker, calls `denyStale()` on boot, passes it to the coordinator and the app.

- [ ] **Step 4: PASS + typecheck. Step 5: Commit** `feat(server): permission policy with approval requests`.

---

### Task 3: Stop

**Files:**
- Modify: `server/src/turns.ts` (`stop(conversationId)`, "stopped" outcome), `server/src/orchestrator.ts` (`stop`), `server/src/app.ts` (`POST /api/conversations/:id/stop`)
- Test: `server/test/orchestrator.test.ts`, `server/test/app.test.ts`

**Interfaces:**
```ts
TurnCoordinator.stop(conversationId: string): void      // abort the running turn; its outcome becomes "stopped"
Orchestrator.stop(conversationId: string): void         // gen++, approvals.denyAll, turns.stop
POST /api/conversations/:id/stop → 204 (always; idempotent)
```

- [ ] **Step 1: Failing tests**
  - Orchestrator: run fn waits on `signal` abort then returns partial text `'half @Reviewer'` with `error: 'aborted'`. Post `@Planner @Reviewer`; once Planner's turn has started, `orch.stop(conv.id)`; `whenIdle`. Expect: Planner's partial message persisted, a system note matching `/stopped/i`, **no** Reviewer turn (queued job skipped, chained mention ignored), and a new post afterwards runs normally.
  - app.test: `POST .../stop` while an approval is pending → 204, approval row `denied`, `turn.error` emitted, composer-visible system note present.

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement**. `running` entries gain `stopped: boolean`; `stop()` sets it and aborts. In the result handler, when `stopped`: persist partial blocks as the agent message (if any), insert "X was stopped.", emit `turn.error` with `'stopped'`, and skip the error/no-output branches. `Orchestrator.stop` orders: `gen++` → `approvals?.denyAll` → `turns.stop`.

- [ ] **Step 4: PASS + typecheck. Step 5: Commit** `feat(server): stop a conversation's agents`.

---

### Task 4: Worktree isolation

**Files:**
- Create: `server/src/worktrees.ts`
- Modify: `server/src/app.ts` (create/update/delete agent), `server/src/index.ts`
- Test: `server/test/worktrees.test.ts`, `server/test/app.test.ts`

**Interfaces:**
```ts
export function isGitRepo(repoPath: string): boolean
export function addWorktree(a: { repoPath: string; dir: string; branch: string }): void   // throws Error(git stderr)
export function removeWorktree(a: { repoPath: string; dir: string }): void               // --force; throws on failure
// REST (agent body additions): isolation?: 'dir' | 'worktree'; repoPath?: string; branch?: string
// POST /api/agents with isolation 'worktree': repoPath required (absolute git repo) → workingDir = <dataDir>/worktrees/<id>; 400 with git's message on failure (no agent left behind)
// PUT: changing isolation/repoPath/branch on an existing agent → 400
// DELETE: removes the worktree first (best effort)
```

- [ ] **Step 1: Failing tests** `worktrees.test.ts` uses a temp repo (`git init`, one commit). `addWorktree` creates the dir on branch `agent/x`; calling again with the same branch on a new dir fails (checked out elsewhere); `removeWorktree` deletes it; `isGitRepo` false on a plain dir. `app.test`: create a worktree agent against the temp repo → 201, `workingDir` under `dataDir/worktrees`, `branch` `agent/wt-bot`, the dir exists; create with `repoPath: '/nonexistent'` → 400 and `db.listAgents()` unchanged; delete → 204 and the dir is gone.

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement**. `createApp` deps gain `dataDir`. The create route: validate → `db.createAgent({ ..., workingDir: repoPath })` → `addWorktree` → `db.updateAgent(id, { workingDir })`; on throw `db.deleteAgent(id)` and 400.

- [ ] **Step 4: PASS + typecheck. Step 5: Commit** `feat(server): git worktree isolation for agents`.

---

### Task 5: Web: approval cards, Stop, limits, worktree agents

**Files:**
- Create: `web/src/components/ApprovalCard.tsx`, `web/src/components/LimitsForm.tsx`
- Modify: `web/src/api.ts`, `web/src/store.ts`, `web/src/components/MessagePane.tsx`, `web/src/components/DetailsPanel.tsx`, `web/src/components/AgentForm.tsx`, `web/src/components/ToolCallRow.tsx` (export `summarize`)
- Test: `web/test/store.test.ts`

**Interfaces:**
- API: `approvals(conversationId)`, `decide(approvalId, decision)`, `stop(conversationId)`, `updateConversation(id, { maxAgentTurns?, maxCostUsd? })`.
- Store: `approvals: Record<conversationId, Approval[]>` (pending only); `select` loads them; `approval.requested` appends, `approval.resolved` removes; `conversation.cleared` and `stop` clear; `decide(id, decision)`; `stopAll()`.

- [ ] **Step 1: Failing tests** (`store.test.ts`): `approval.requested` adds to the conversation's list; `approval.resolved` removes it; `conversation.cleared` empties it.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement**
  - **ApprovalCard**: rendered inside the thread after the live turn for each pending approval: avatar + "**{Agent}** wants to run `{summary}`", a `<pre>` with the primary input (full command / path), buttons **Allow** (primary), **Always allow**, **Deny** (danger). Disabled while the decision is in flight.
  - **MessagePane header**: a red **Stop** button when the conversation has a live turn or pending approvals → `stopAll()`.
  - **DetailsPanel → LimitsForm** under the About tab for every conversation: "Max agent-to-agent turns per message" (groups only) and "Max cost USD (blank = none)", Save → `updateConversation` → `refresh()`.
  - **AgentForm**: an Isolation select (Directory / Git worktree). Worktree shows Repo path + Branch (blank = `agent/<slug>`) and hides Working directory; in edit mode these three are read-only with the worktree path shown. Body sends `isolation`, `repoPath`, `branch`.
- [ ] **Step 4: Manual**: (1) set an agent's ask pattern to `Bash(echo *)`, ask it to run `echo hi`, see the card, Deny → agent reports the denial; ask again, Always allow → it runs, and a further `echo` needs no card; check the pattern landed in the agent's Always-allow list. (2) In a channel set max turns to 2, ask A to "ask @B a question and keep the conversation going"; watch it stop with the note. (3) Press Stop mid-reply; see "stopped". (4) Create a worktree agent on a real repo and ask it for `git branch --show-current`.
- [ ] **Step 5: Tests + typecheck + commit** `feat(web): approval cards, stop, limits, and worktree agents`.

---

### Task 6: Docs

- [ ] Update `TODO.md` (stage 5 done, list any new deferred minors), `README.md` (permissions and worktrees in one paragraph). Commit `docs: stage 5 done`.

Stage 5 is complete when tests and typecheck pass and the Task 5 manual checks hold.
