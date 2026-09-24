# Stage 4: Group Chat Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Channels with 2+ agents. The user posts, `@mentioned` agents reply one at a time, each fed only the messages it hasn't seen (prefixed with sender names), all in one shared transcript. Agents keep private sessions and see each other's final text only.

**Architecture:** A new `orchestrator.ts` owns group routing: `parseMentions`, `buildCatchUp`, and a per-conversation promise queue that runs `turns.startTurn` sequentially and advances each agent's `last_seen_message_id`. `TurnCoordinator.startTurn` now returns `{ turnId, done }` so the queue can await completion. REST gains create/delete for group conversations. The web app gets a "New channel" modal, `@mention` autocomplete in the composer, and a channel Details view listing members. Agent-to-agent replies, loop caps, and cost caps are stage 5; this stage deliberately ignores mentions inside agent replies.

**Tech Stack:** unchanged.

**Spec:** `docs/superpowers/specs/2026-09-24-agent-chat-app-design.md` §3.2 (group chat), §4, §7, §9 stage 4.

## Global Constraints

- Group orchestration is plain code, not a model. One agent runs at a time per conversation.
- Catch-up bundle = messages after the agent's `last_seen_message_id`, excluding system messages and the agent's own, formatted `[Name]: text` using `message.text` (final text only, never tool blocks).
- The user's display name in bundles comes from `USER_NAME` env, defaulting to the OS username.
- A group needs a title and at least 2 member agents. Deleting a group deletes its messages and sessions; agents are untouched.
- Posting to a group never returns 409: messages queue, and agents catch up in order.

## Review Focus

1. **Mention of an agent that isn't a member, or a name that's a prefix of another** ("@Code" when members are "Code Reviewer" and "Coder"): non-members are ignored; the longest matching name wins (Task 1 tests).
2. **Two agents mentioned in one message**: the second agent's bundle must include the first agent's reply (Task 1 dispatch test).
3. **User posts twice quickly in a group**: both messages land, the mentioned agent runs once per post in order, and its second bundle contains only what it hasn't seen (Task 1 test).
4. **A turn in a group fails**: the queue must continue with the next agent and the failed agent's `last_seen` must still advance so it doesn't replay the same bundle forever (Task 1 test).
5. **Deleting a channel while an agent is replying**: 409 (Task 2 test).

---

### Task 1: Orchestrator (mentions, catch-up, sequential queue)

**Files:**
- Create: `server/src/orchestrator.ts`
- Modify: `server/src/turns.ts` (`startTurn` returns `{ turnId, done }`), `server/src/app.ts` (use `.turnId`; group posts go through the orchestrator)
- Test: `server/test/orchestrator.test.ts`

**Interfaces:**
```ts
export function parseMentions(text: string, members: Agent[]): Agent[]   // ordered, de-duplicated, longest-name-wins
export function buildCatchUp(messages: Message[], agent: Agent, members: Agent[], lastSeenId: string | null, userName: string, includeHeader: boolean, title: string): { bundle: string; upTo: string | null }
export class Orchestrator {
  constructor(deps: { db: Db; turns: TurnCoordinator; userName?: string })
  handleUserMessage(conv: ConversationWithMembers, message: Message): void   // direct → one turn; group → queue mentioned agents
  whenIdle(conversationId: string): Promise<void>                           // resolves when the queue drains (tests)
}
// turns.ts
startTurn(conversationId, agentId, prompt): { turnId: string; done: Promise<RunTurnResult | null> }
```

- [ ] **Step 1: Failing tests** `server/test/orchestrator.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { TurnCoordinator } from '../src/turns.ts';
import { Orchestrator, buildCatchUp, parseMentions } from '../src/orchestrator.ts';
import type { RunTurnInput, RunTurnResult } from '../src/runner.ts';
import type { Agent, Message } from 'shared';

const mk = (name: string, id = name): Agent => ({
  id, name, slug: name.toLowerCase().replace(/\s+/g, '-'), avatar: '', persona: '', model: null, workingDir: '/tmp', isolation: 'dir',
  repoPath: null, branch: null, disallowedTools: [], askPatterns: [], alwaysAllow: [], maxBudgetUsd: null, createdAt: '', updatedAt: '',
});

describe('parseMentions', () => {
  const members = [mk('Code Reviewer', 'cr'), mk('Coder', 'c'), mk('Planner', 'p')];
  it('matches names and slugs case-insensitively, in order, de-duplicated, longest name wins', () => {
    expect(parseMentions('@planner then @Code Reviewer and @coder again @Planner', members).map((a) => a.id)).toEqual(['p', 'cr', 'c']);
    expect(parseMentions('hey @code-reviewer', members).map((a) => a.id)).toEqual(['cr']);
    expect(parseMentions('@Code please', members).map((a) => a.id)).toEqual([]);
    expect(parseMentions('email me@example.com @Nobody', members)).toEqual([]);
  });
});

describe('buildCatchUp', () => {
  const me = mk('Reviewer', 'r'); const other = mk('Planner', 'p');
  const msg = (id: string, sender: Message['sender'], agentId: string | null, text: string): Message =>
    ({ id, conversationId: 'g', sender, agentId, text, blocks: [], costUsd: null, createdAt: '' });
  const all = [msg('m1', 'user', null, 'hi all'), msg('m2', 'agent', 'p', 'plan A'), msg('m3', 'system', null, 'restart'), msg('m4', 'agent', 'r', 'my own'), msg('m5', 'user', null, '@Reviewer thoughts?')];
  it('includes only unseen non-system messages from others, prefixed with names', () => {
    const { bundle, upTo } = buildCatchUp(all, me, [me, other], null, 'Derek', false, 'launch');
    expect(bundle).toBe('[Derek]: hi all\n[Planner]: plan A\n[Derek]: @Reviewer thoughts?');
    expect(upTo).toBe('m5');
  });
  it('starts after last seen and can add a header', () => {
    const { bundle } = buildCatchUp(all, me, [me, other], 'm2', 'Derek', true, 'launch');
    expect(bundle.split('\n')[0]).toMatch(/#launch.*Derek.*Planner.*Reviewer/);
    expect(bundle).toContain('[Derek]: @Reviewer thoughts?');
    expect(bundle).not.toContain('plan A');
  });
  it('returns an empty bundle when nothing is new', () => {
    expect(buildCatchUp(all, me, [me, other], 'm5', 'Derek', false, 'x').bundle).toBe('');
  });
});

function setup(run: (i: RunTurnInput) => Promise<RunTurnResult>) {
  const db = openDb(':memory:');
  const bus = new EventBus();
  const a = db.createAgent({ name: 'Planner', workingDir: '/tmp/p' });
  const b = db.createAgent({ name: 'Reviewer', workingDir: '/tmp/r' });
  const conv = db.createConversation({ kind: 'group', title: 'launch' });
  db.addMember(conv.id, a.id); db.addMember(conv.id, b.id);
  const turns = new TurnCoordinator({ db, bus, run, dataDir: mkdtempSync(join(tmpdir(), 'd-')) });
  const orch = new Orchestrator({ db, turns, userName: 'Derek' });
  const post = (text: string) => {
    const message = db.insertMessage({ conversationId: conv.id, sender: 'user', text });
    orch.handleUserMessage(db.getConversation(conv.id)!, message);
  };
  return { db, a, b, conv, orch, post };
}

describe('Orchestrator', () => {
  it('runs mentioned agents sequentially; the second sees the first reply; last_seen advances', async () => {
    const prompts: { agent: string; prompt: string }[] = [];
    const { db, a, b, conv, orch, post } = setup(async (i) => {
      prompts.push({ agent: i.agent.name, prompt: i.prompt });
      const text = `${i.agent.name} reply`;
      return { text, blocks: [{ type: 'text', text }], sessionId: 's-' + i.agent.id, costUsd: 0, error: null };
    });
    post('@Planner and @Reviewer, go');
    await orch.whenIdle(conv.id);
    expect(prompts.map((p) => p.agent)).toEqual(['Planner', 'Reviewer']);
    expect(prompts[0].prompt).toContain('[Derek]: @Planner and @Reviewer, go');
    expect(prompts[0].prompt.split('\n')[0]).toContain('#launch');
    expect(prompts[1].prompt).toContain('[Planner]: Planner reply');
    const msgs = db.listMessages(conv.id);
    expect(msgs.map((m) => m.sender)).toEqual(['user', 'agent', 'agent']);
    expect(db.getSession(conv.id, a.id)?.lastSeenMessageId).toBe(msgs[0].id);
    expect(db.getSession(conv.id, b.id)?.lastSeenMessageId).toBe(msgs[1].id);
  });

  it('two quick posts run the agent twice; the second bundle has only the new message and no header', async () => {
    const prompts: string[] = [];
    const { conv, orch, post } = setup(async (i) => { prompts.push(i.prompt); return { text: 'ok', blocks: [{ type: 'text', text: 'ok' }], sessionId: 's', costUsd: 0, error: null }; });
    post('@Planner first'); post('@Planner second');
    await orch.whenIdle(conv.id);
    expect(prompts).toHaveLength(2);
    expect(prompts[1]).toBe('[Derek]: @Planner second');
  });

  it('a failed turn still advances last_seen and the queue continues', async () => {
    const seen: string[] = [];
    const { db, a, b, conv, orch, post } = setup(async (i) => {
      seen.push(i.agent.name);
      if (i.agent.name === 'Planner') return { text: '', blocks: [], sessionId: 's', costUsd: 0, error: 'error_during_execution' };
      return { text: 'fine', blocks: [{ type: 'text', text: 'fine' }], sessionId: 's', costUsd: 0, error: null };
    });
    post('@Planner @Reviewer');
    await orch.whenIdle(conv.id);
    expect(seen).toEqual(['Planner', 'Reviewer']);
    expect(db.getSession(conv.id, a.id)?.lastSeenMessageId).toBeTruthy();
    expect(db.listMessages(conv.id).at(-1)?.text).toBe('fine');
    void b;
  });

  it('no mentions means no turns; direct chats still get one turn', async () => {
    const seen: string[] = [];
    const { db, a, conv, orch, post } = setup(async (i) => { seen.push(i.agent.name); return { text: 'x', blocks: [{ type: 'text', text: 'x' }], sessionId: 's', costUsd: 0, error: null }; });
    post('hello everyone');
    await orch.whenIdle(conv.id);
    expect(seen).toEqual([]);
    const direct = db.createConversation({ kind: 'direct', title: 'Planner' }); db.addMember(direct.id, a.id);
    const m = db.insertMessage({ conversationId: direct.id, sender: 'user', text: 'hi' });
    orch.handleUserMessage(db.getConversation(direct.id)!, m);
    await orch.whenIdle(direct.id);
    expect(seen).toEqual(['Planner']);
  });
});
```

- [ ] **Step 2: Run** → FAIL (module missing). **Step 3: Implement**

`server/src/turns.ts`: change `startTurn` to build the promise chain into a local `done` and return `{ turnId, done }` where `done` resolves to the final `RunTurnResult` (after persistence) or `null` on thrown error. Keep all existing behavior. `app.ts` uses `turns.startTurn(...).turnId`.

`server/src/orchestrator.ts`:
```ts
import { userInfo } from 'node:os';
import type { Agent, ConversationWithMembers, Message } from 'shared';
import type { Db } from './db.ts';
import type { TurnCoordinator } from './turns.ts';

/** Finds @Name / @slug mentions (case-insensitive). Longest member name wins at each '@'. Ordered, de-duplicated. */
export function parseMentions(text: string, members: Agent[]): Agent[] {
  const out: Agent[] = [];
  const sorted = [...members].sort((x, y) => y.name.length - x.name.length);
  const re = /(^|[^\w.])@/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const rest = text.slice(m.index + m[0].length);
    const hit = sorted.find((a) => {
      for (const key of [a.name, a.slug]) {
        if (rest.toLowerCase().startsWith(key.toLowerCase()) && !/[\w-]/.test(rest.charAt(key.length))) return true;
      }
      return false;
    });
    if (hit && !out.includes(hit)) out.push(hit);
  }
  return out;
}

export function buildCatchUp(
  messages: Message[], agent: Agent, members: Agent[], lastSeenId: string | null,
  userName: string, includeHeader: boolean, title: string,
): { bundle: string; upTo: string | null } {
  const start = lastSeenId ? messages.findIndex((m) => m.id === lastSeenId) + 1 : 0;
  const fresh = messages.slice(start);
  const names = new Map(members.map((a) => [a.id, a.name]));
  const lines = fresh
    .filter((m) => m.sender !== 'system' && !(m.sender === 'agent' && m.agentId === agent.id))
    .map((m) => `[${m.sender === 'user' ? userName : names.get(m.agentId ?? '') ?? 'Agent'}]: ${m.text}`);
  if (!lines.length) return { bundle: '', upTo: fresh.at(-1)?.id ?? lastSeenId };
  const header = includeHeader
    ? `(You are in the group chat #${title} with ${[userName, ...members.map((a) => a.name)].join(', ')}. New messages since you last looked:)\n`
    : '';
  return { bundle: header + lines.join('\n'), upTo: fresh.at(-1)!.id };
}

export class Orchestrator {
  private queues = new Map<string, Promise<void>>();
  private readonly userName: string;
  constructor(private readonly deps: { db: Db; turns: TurnCoordinator; userName?: string }) {
    this.userName = deps.userName ?? process.env.USER_NAME ?? userInfo().username;
  }

  handleUserMessage(conv: ConversationWithMembers, message: Message): void {
    if (conv.kind === 'direct') {
      const agent = conv.members[0];
      if (agent) this.deps.turns.startTurn(conv.id, agent.id, message.text);
      return;
    }
    for (const agent of parseMentions(message.text, conv.members)) this.enqueue(conv.id, agent.id);
  }

  whenIdle(conversationId: string): Promise<void> {
    return this.queues.get(conversationId) ?? Promise.resolve();
  }

  private enqueue(conversationId: string, agentId: string): void {
    const prev = this.queues.get(conversationId) ?? Promise.resolve();
    const next = prev.then(() => this.runCatchUp(conversationId, agentId)).catch(() => undefined);
    this.queues.set(conversationId, next);
  }

  private async runCatchUp(conversationId: string, agentId: string): Promise<void> {
    const { db, turns } = this.deps;
    const conv = db.getConversation(conversationId);
    const agent = conv?.members.find((a) => a.id === agentId);
    if (!conv || !agent) return;
    const session = db.getSession(conversationId, agentId);
    const { bundle, upTo } = buildCatchUp(db.listMessages(conversationId), agent, conv.members, session?.lastSeenMessageId ?? null, this.userName, !session?.claudeSessionId, conv.title);
    if (!bundle) return;
    await turns.startTurn(conversationId, agentId, bundle).done;
    db.upsertSession({ conversationId, agentId, lastSeenMessageId: upTo });
  }
}
```

`server/src/app.ts`: `createApp` takes `orchestrator: Orchestrator`; the POST messages route becomes: 404 → validate → for direct chats keep the 409 busy check → insert → emit → `orchestrator.handleUserMessage(conv, message)` → 201 `{ message }`. (Drop `turnId` from the response; the UI never used it.) `server/src/index.ts` constructs the orchestrator. Update `server/test/app.test.ts` `setup()` to build an `Orchestrator` and pass it.

- [ ] **Step 4: Run** `npm test` + typecheck → PASS. **Step 5: Commit** `feat(server): group chat orchestrator with @mention routing and catch-up bundles`.

---

### Task 2: Group conversation routes

**Files:**
- Modify: `server/src/app.ts`, `server/src/db.ts` (`updateMembers`? no — only create/delete this stage)
- Test: `server/test/app.test.ts`

**Interfaces:**
- `POST /api/conversations` body `{ title: string; memberIds: string[] }` → 201 `ConversationWithMembers`; 400 if title blank or fewer than 2 valid member ids.
- `DELETE /api/conversations/:id` → 204 (groups only; 400 for direct chats: delete the agent instead); 409 busy or queued.
- `Orchestrator.isActive(conversationId)`: true while its queue has pending work. Implement by tracking a counter per conversation.

- [ ] **Step 1: Failing tests** (append to `describe('REST')`)
```ts
  it('creates a channel with 2+ members and rejects bad input', async () => {
    const { call, db } = setup();
    const b = db.createAgent({ name: 'B', workingDir: '/tmp/b' });
    const a = db.listAgents()[0];
    expect((await call('POST', '/api/conversations', { title: '', memberIds: [a.id, b.id] })).status).toBe(400);
    expect((await call('POST', '/api/conversations', { title: 'x', memberIds: [a.id] })).status).toBe(400);
    expect((await call('POST', '/api/conversations', { title: 'x', memberIds: [a.id, 'nope'] })).status).toBe(400);
    const res = await call('POST', '/api/conversations', { title: 'launch', memberIds: [a.id, b.id] });
    expect(res.status).toBe(201);
    const conv = await res.json();
    expect(conv).toMatchObject({ kind: 'group', title: 'launch' });
    expect(conv.members.map((m: { id: string }) => m.id).sort()).toEqual([a.id, b.id].sort());
  });

  it('deletes a channel, refuses direct chats and busy channels', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const { call, db, conv: direct } = setup(async () => { await gate; return { text: 'x', blocks: [{ type: 'text', text: 'x' }], sessionId: 's', costUsd: 0, error: null }; });
    const b = db.createAgent({ name: 'B', workingDir: '/tmp/b' });
    const a = db.listAgents()[0];
    const g = await (await call('POST', '/api/conversations', { title: 'g', memberIds: [a.id, b.id] })).json();
    expect((await call('DELETE', `/api/conversations/${direct.id}`)).status).toBe(400);
    await call('POST', `/api/conversations/${g.id}/messages`, { text: '@Bot go' });
    expect((await call('DELETE', `/api/conversations/${g.id}`)).status).toBe(409);
    release();
    await flush();
    expect((await call('DELETE', `/api/conversations/${g.id}`)).status).toBe(204);
    expect(db.getConversation(g.id)).toBeNull();
  });
```
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** routes + `Orchestrator.isActive` (increment on enqueue, decrement in `finally` of `runCatchUp`). The 409 check for delete/clear on groups uses `turns.isBusy(id) || orchestrator.isActive(id)`. Also make the clear-history route use the same combined check.
- [ ] **Step 4: PASS + typecheck. Step 5: Commit** `feat(server): create and delete channels`.

---

### Task 3: Web: new channel, mention autocomplete, channel details

**Files:**
- Create: `web/src/mentions.ts`, `web/src/components/NewChannelModal.tsx`, `web/src/components/MentionPopover.tsx`
- Modify: `web/src/api.ts`, `web/src/store.ts`, `web/src/components/Sidebar.tsx`, `web/src/components/Composer.tsx`, `web/src/components/DetailsPanel.tsx`, `web/src/components/MessagePane.tsx`, `web/src/components/MessageRow.tsx`, `web/src/App.tsx`
- Test: `web/test/mentions.test.ts`

**Interfaces:**
- `mentions.ts`:
  - `activeMention(text: string, caret: number): { start: number; query: string } | null` — if the caret is inside a token that begins with `@` (preceded by start-of-text or whitespace) and contains no newline, return where it starts and the text typed so far.
  - `insertMention(text: string, start: number, caret: number, name: string): { text: string; caret: number }` — replaces `text[start..caret]` with `@Name ` and returns the new caret.
- Store: `panel` gains `{ kind: 'newChannel' }`; `createChannel(title, memberIds)`, `deleteChannel(id)`.
- API: `createConversation({ title, memberIds })`, `deleteConversation(id)`.

- [ ] **Step 1: Failing test** `web/test/mentions.test.ts`
```ts
import { describe, expect, it } from 'vitest';
import { activeMention, insertMention } from '../src/mentions.ts';

describe('activeMention', () => {
  it('detects an @token under the caret and ignores emails and finished tokens', () => {
    expect(activeMention('hey @Rev', 8)).toEqual({ start: 4, query: 'Rev' });
    expect(activeMention('hey @', 5)).toEqual({ start: 4, query: '' });
    expect(activeMention('hey @Rev done', 13)).toBeNull();
    expect(activeMention('me@example', 10)).toBeNull();
    expect(activeMention('@Code Rev', 9)).toEqual({ start: 0, query: 'Code Rev' });
    expect(activeMention('@a\nb', 4)).toBeNull();
  });
});

describe('insertMention', () => {
  it('replaces the partial token with the full name and a trailing space', () => {
    expect(insertMention('hey @Rev', 4, 8, 'Reviewer')).toEqual({ text: 'hey @Reviewer ', caret: 14 });
    expect(insertMention('@Co and more', 0, 3, 'Code Reviewer')).toEqual({ text: '@Code Reviewer  and more', caret: 15 });
  });
});
```
Note on `activeMention('@Code Rev', 9)`: a mention query may contain a single space so multi-word names can be completed; two spaces or a newline end the token. `insertMention` inserts exactly one trailing space after the name (so the second example keeps the original space that followed the token, yielding two spaces; that is expected).

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement**

`web/src/mentions.ts`:
```ts
export function activeMention(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret);
  const at = before.lastIndexOf('@');
  if (at < 0) return null;
  if (at > 0 && !/\s/.test(before.charAt(at - 1))) return null;
  const query = before.slice(at + 1);
  if (/\n/.test(query) || /\s\s/.test(query) || /\s$/.test(query) && query.trim().length === 0) return null;
  if (/\s$/.test(query)) return null;
  return { start: at, query };
}

export function insertMention(text: string, start: number, caret: number, name: string): { text: string; caret: number } {
  const inserted = `@${name} `;
  return { text: text.slice(0, start) + inserted + text.slice(caret), caret: start + inserted.length };
}
```
(Adjust the guard so `'hey @'` → query `''` is active and `'hey @Rev done'` → the trailing `' done'` after a completed token is not: the rule is "no whitespace at the end of the query and at most one internal space".)

UI behavior:
- **Sidebar**: Channels section gets a "+ Add channel" item → `openPanel({ kind: 'newChannel' })`.
- **NewChannelModal**: title input, checkbox list of all agents (from `conversations.flatMap(members)` de-duplicated, or better `api.agents()` — add `api.agents()`), Create button disabled until title and ≥2 checked; on success `refresh()` + select the new channel.
- **Composer**: track caret; when `activeMention(text, caret)` is non-null and the conversation is a group, render `MentionPopover` above the composer listing members whose name starts with the query (case-insensitive), ArrowUp/Down to move, Enter/Tab to insert via `insertMention`, Escape to close. Enter with the popover open inserts instead of sending. Group composer is never disabled by a live turn (only direct chats are).
- **MessageRow**: render `@Name` tokens for known members in bold blue (wrap the text block: replace `@Name` occurrences with `**@Name**` before markdown; simple and safe).
- **MessagePane** header for groups: `# title`, subtitle "members: A, B"; empty-state intro for a channel: "This is the very beginning of #title. Mention an agent with @ to get a reply."
- **DetailsPanel** for a group: About tab lists members (avatar + name + one-line persona), then rows "Clear history" and "Delete channel" (danger, confirm).

- [ ] **Step 4: Manual**: create channel "launch" with Assistant + Code Reviewer; post "@Assistant say hi to @Code Reviewer in one line" and watch both reply in order, the second referencing the first; verify the composer stays enabled during replies; delete a test channel.
- [ ] **Step 5: Tests + typecheck + commit** `feat(web): channels with @mention autocomplete`.

Stage 4 is complete when tests and typecheck pass and the Task 3 manual check holds.
