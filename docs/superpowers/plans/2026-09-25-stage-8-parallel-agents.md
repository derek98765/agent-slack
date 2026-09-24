# Stage 8: Parallel Agents Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Agents that are dispatched together run at the same time. "@Assistant and @Reviewer, do X" starts both turns at once; a PM round that assigns two agents runs both at once. The next round (chained mentions, the PM's follow-up) starts when every turn in the current round has finished.

**Architecture:** `TurnCoordinator` tracks running turns per *(conversation, agent)* instead of per conversation, so a conversation can host several turns. The `Orchestrator`'s per-conversation queue becomes a queue of **waves**: a wave is a set of agent turns run with `Promise.all`; mentions found in a wave's replies are collected, de-duplicated and enqueued as the next wave. The web store keys live turns by turn id and the thread renders one live bubble per running agent.

**Tech Stack:** unchanged.

## Global Constraints

- One turn per agent per conversation at a time. The same agent mentioned twice in one message runs once. Two waves never overlap: a wave waits for the previous one to finish entirely.
- Each agent in a wave builds its catch-up bundle when the wave starts, so agents in the same wave don't see each other's replies until their next turn (they catch up then). This keeps the bundle rule unchanged.
- Direct chats are unaffected: one agent, so one turn; the 409 while busy stays.
- Loop cap, cost cap, stop, approvals, and the PM rounds keep their semantics; the cap counts each chained turn, wherever it ran.
- Message `seq` stays globally increasing (SQLite writes are synchronous), so transcripts stay ordered by completion.

## Review Focus

1. **Two agents in one message start together** (both `run` calls observed before either resolves) and the transcript has both replies (Task 1 test).
2. **Chained mentions from a parallel wave** run as one following wave, de-duplicated, after both finish (Task 1 test).
3. **PM assigns two agents**: both run at once, then one PM follow-up (Task 1 test).
4. **Stop during a parallel wave** aborts every running turn and posts one "stopped" note per turn; the next wave is dropped (Task 1 test).
5. **UI**: two live bubbles, two Stop-able turns, sidebar dot until the last one finishes (Task 2 manual).

---

### Task 1: Server: per-agent running turns, wave queue

**Files:** `server/src/turns.ts`, `server/src/orchestrator.ts`, tests in `server/test/orchestrator.test.ts`, `server/test/app.test.ts`

**Interfaces:**
```ts
// turns.ts
running: Map<string /*conv*/, Map<string /*agent*/, Entry>>
isBusy(conv); isAgentBusy(agent); isAgentBusyIn(conv, agent); stop(conv) aborts all; stopAll()
startTurn(conv, agent, prompt, opts) throws TurnBusyError only when that agent already runs in that conv
// orchestrator.ts
private enqueueWave(conv, jobs: Array<() => Promise<Agent[]>>)   // each job returns the agents its reply mentioned
handleUserMessage: one wave with every mentioned agent (or the PM, or nothing)
runCatchUp(...): Promise<Agent[]>      // returns chained mentions instead of enqueueing them
runPm(...): after its turn, enqueues the assignments as one wave, then the follow-up as the wave after
```

- [ ] **Step 1: Failing tests** for the four review-focus points, using a gated fake `run` that records start order and resolves on demand.
- [ ] **Step 2 → 3: Implement.**
- [ ] **Step 4: PASS + typecheck. Step 5: Commit** `feat(server): agents dispatched together run in parallel`.

### Task 2: Web: several live turns per conversation

**Files:** `web/src/store.ts`, `web/src/format.ts`, `web/src/components/MessagePane.tsx`, `web/src/components/Composer.tsx`, `web/src/components/Sidebar.tsx`, `web/test/store.test.ts`, `web/test/format.test.ts`

- [ ] `liveTurns` keyed by turn id; `liveTurnsFor(conversationId)` selector; `groupMessages(list, lives[])` appends one live item per running agent; Composer/Sidebar/Stop use "any live in this conversation".
- [ ] Tests: two `turn.started` for one conversation coexist and each `turn.done` removes only its own; `groupMessages` with two lives.
- [ ] **Manual:** "@Assistant and @Reviewer, each say hi in one line" → both bubbles stream at once; PM round with two assignments → both at once.
- [ ] Commit `feat(web): show every running agent in a channel`.

### Task 3: Docs — README, TODO. Commit `docs: stage 8 done`.
