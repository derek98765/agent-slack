# Stage 2: Agent Profiles Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Create, edit, and delete agents from the UI (name, avatar, persona, model, working directory, ask patterns, disallowed tools, budget), each with its own direct chat, and view/edit each agent's `MEMORY.md` in the app.

**Architecture:** Extend the SQLite layer with update/delete (cascading an agent's conversations), add a tiny `memory.ts` file module the runner and API share, add agent + memory REST routes on the existing Hono app, and add an agent form and memory editor to the React UI. Creating an agent also creates its direct conversation so every agent is immediately chattable.

**Tech Stack:** unchanged from stage 1 (Node 23, TypeScript, Hono, better-sqlite3, vitest, React 19, Vite 7, Tailwind 4, zustand).

**Spec:** `docs/superpowers/specs/2026-09-24-agent-chat-app-design.md` (§4 data model, §7 UI "Agents screen", §9 stage 2)

## Global Constraints

- Same as stage 1: local single user, spawn-per-turn with resume, SQLite is the source of truth, persona via system-prompt append, `MEMORY.md` at `data/agents/<id>/MEMORY.md`.
- Worktree isolation stays out of scope (stage 5). The form only offers a plain working directory; `isolation` stays `'dir'`.
- Deleting an agent removes its DB rows (agent, its conversations, members, messages, sessions). Its memory folder on disk is left alone (never silently destroy notes).
- Every mutation route validates input and returns 400 with an `error` string on bad input; 404 for unknown ids; 409 if the agent has a turn running.

## Review Focus

1. **Working directory that does not exist**: creating or editing an agent must create it (`mkdir -p`) rather than fail later inside the SDK. Relative paths are rejected with 400. Pinned in Task 3.
2. **Deleting an agent whose chat is mid-turn**: must return 409 and change nothing. Pinned in Task 3.
3. **Editing persona/working dir on an agent with an existing session**: the next turn must use the new values (agent is re-read from DB per turn; no caching). Pinned in Task 3 (`startTurn` reads `db.getAgent` each time; test asserts updated persona reaches the runner).
4. **Saving memory that is empty**: writing an empty string must produce an empty file (not a crash, not a skipped write). Pinned in Task 2.
5. **Deleting an agent removes its conversation from the sidebar and clears the active chat**: pinned in Task 4 (manual) and Task 1 (`listConversations` after delete).

---

### Task 1: DB update/delete with cascade

**Files:**
- Modify: `server/src/db.ts`
- Test: `server/test/db.test.ts`

**Interfaces:**
- Produces:
  - `updateAgent(id: string, patch: Partial<Omit<Agent, 'id' | 'createdAt' | 'updatedAt' | 'slug'>>): Agent | null` (re-slugs when name changes)
  - `deleteAgent(id: string): void` (deletes agent, its conversation memberships, the conversations where it was the only member, their messages and sessions)
  - `conversationsForAgent(agentId: string): ConversationWithMembers[]`

- [ ] **Step 1: Failing tests** (append to `server/test/db.test.ts` inside `describe('agents')`)

```ts
  it('updates fields and re-slugs on rename', () => {
    const a = db.createAgent({ name: 'Old Name', workingDir: '/tmp/x' });
    const u = db.updateAgent(a.id, { name: 'New Name', persona: 'p2', maxBudgetUsd: 3, askPatterns: ['Bash(rm *)'] });
    expect(u).toMatchObject({ name: 'New Name', slug: 'new-name', persona: 'p2', maxBudgetUsd: 3, askPatterns: ['Bash(rm *)'] });
    expect(u!.updatedAt >= a.updatedAt).toBe(true);
    expect(db.updateAgent('nope', { name: 'x' })).toBeNull();
  });

  it('deletes an agent and cascades its direct conversations', () => {
    const a = db.createAgent({ name: 'A', workingDir: '/tmp/a' });
    const b = db.createAgent({ name: 'B', workingDir: '/tmp/b' });
    const direct = db.createConversation({ kind: 'direct', title: 'A' });
    db.addMember(direct.id, a.id);
    const group = db.createConversation({ kind: 'group', title: 'G' });
    db.addMember(group.id, a.id);
    db.addMember(group.id, b.id);
    db.insertMessage({ conversationId: direct.id, sender: 'user', text: 'hi' });
    db.upsertSession({ conversationId: direct.id, agentId: a.id, claudeSessionId: 's' });
    expect(db.conversationsForAgent(a.id).map((c) => c.id).sort()).toEqual([direct.id, group.id].sort());

    db.deleteAgent(a.id);
    expect(db.getAgent(a.id)).toBeNull();
    expect(db.getConversation(direct.id)).toBeNull();
    expect(db.listMessages(direct.id)).toEqual([]);
    expect(db.getSession(direct.id, a.id)).toBeNull();
    expect(db.getConversation(group.id)?.members.map((m) => m.id)).toEqual([b.id]);
  });
```

- [ ] **Step 2: Run** `npm test` → FAIL: `db.updateAgent is not a function`.

- [ ] **Step 3: Implement** in `server/src/db.ts` (inside `class Db`, after `listAgents`)

```ts
  updateAgent(id: string, patch: Partial<Omit<Agent, 'id' | 'createdAt' | 'updatedAt' | 'slug'>>): Agent | null {
    const cur = this.getAgent(id);
    if (!cur) return null;
    const next = { ...cur, ...patch, slug: patch.name ? slugify(patch.name) : cur.slug, updatedAt: now() };
    this.sql.prepare(`UPDATE agents SET name=@name, slug=@slug, avatar=@avatar, persona=@persona, model=@model,
      working_dir=@working_dir, isolation=@isolation, repo_path=@repo_path, branch=@branch,
      disallowed_tools=@disallowed_tools, ask_patterns=@ask_patterns, always_allow=@always_allow,
      max_budget_usd=@max_budget_usd, updated_at=@updated_at WHERE id=@id`).run({
      id, name: next.name, slug: next.slug, avatar: next.avatar, persona: next.persona, model: next.model,
      working_dir: next.workingDir, isolation: next.isolation, repo_path: next.repoPath, branch: next.branch,
      disallowed_tools: JSON.stringify(next.disallowedTools), ask_patterns: JSON.stringify(next.askPatterns),
      always_allow: JSON.stringify(next.alwaysAllow), max_budget_usd: next.maxBudgetUsd, updated_at: next.updatedAt,
    });
    return this.getAgent(id);
  }

  conversationsForAgent(agentId: string): ConversationWithMembers[] {
    const ids = (this.sql.prepare('SELECT conversation_id AS id FROM conversation_members WHERE agent_id = ?').all(agentId) as { id: string }[]).map((r) => r.id);
    return ids.map((id) => this.getConversation(id)).filter((c): c is ConversationWithMembers => c !== null);
  }

  /** Removes the agent, its memberships, and every conversation it was the sole member of (with messages and sessions). */
  deleteAgent(id: string): void {
    const tx = this.sql.transaction(() => {
      for (const conv of this.conversationsForAgent(id)) {
        if (conv.members.length === 1) this.deleteConversation(conv.id);
      }
      this.sql.prepare('DELETE FROM conversation_members WHERE agent_id = ?').run(id);
      this.sql.prepare('DELETE FROM agent_sessions WHERE agent_id = ?').run(id);
      this.sql.prepare('DELETE FROM agents WHERE id = ?').run(id);
    });
    tx();
  }

  deleteConversation(id: string): void {
    this.sql.prepare('DELETE FROM messages WHERE conversation_id = ?').run(id);
    this.sql.prepare('DELETE FROM agent_sessions WHERE conversation_id = ?').run(id);
    this.sql.prepare('DELETE FROM conversation_members WHERE conversation_id = ?').run(id);
    this.sql.prepare('DELETE FROM conversations WHERE id = ?').run(id);
  }
```

- [ ] **Step 4: Run** `npm test` → PASS. **Step 5: Commit** `feat(server): update/delete agents with cascade`.

---

### Task 2: Memory file module

**Files:**
- Create: `server/src/memory.ts`
- Modify: `server/src/runner.ts` (use the module instead of its private `readMemory`)
- Test: `server/test/memory.test.ts`

**Interfaces:**
- Produces: `memoryPath(dir): string`, `readMemory(dir): string` (empty string when missing), `writeMemory(dir, text): void` (creates dir).
- Runner keeps its exported `memoryPath` name by re-exporting from `memory.ts`.

- [ ] **Step 1: Failing test** `server/test/memory.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { memoryPath, readMemory, writeMemory } from '../src/memory.ts';

describe('memory files', () => {
  it('reads empty when missing, writes (creating the dir), and writes empty content as an empty file', () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'mem-')), 'nested');
    expect(readMemory(dir)).toBe('');
    writeMemory(dir, '- note');
    expect(readFileSync(memoryPath(dir), 'utf8')).toBe('- note');
    expect(readMemory(dir)).toBe('- note');
    writeMemory(dir, '');
    expect(existsSync(memoryPath(dir))).toBe(true);
    expect(readMemory(dir)).toBe('');
  });
});
```

- [ ] **Step 2: Run** → FAIL: cannot find module. **Step 3: Implement**

`server/src/memory.ts`:
```ts
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const memoryPath = (dir: string) => join(dir, 'MEMORY.md');

export function readMemory(dir: string): string {
  const p = memoryPath(dir);
  return existsSync(p) ? readFileSync(p, 'utf8') : '';
}

export function writeMemory(dir: string, text: string): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(memoryPath(dir), text);
}
```

In `server/src/runner.ts`: delete the local `memoryPath` and `readMemory` functions and the `existsSync/readFileSync/join` imports; add `import { memoryPath, readMemory } from './memory.ts'; export { memoryPath };` and change the first-turn line to `buildFirstTurnPrompt(readMemory(input.memoryDir) || null, input.prompt)`.

- [ ] **Step 4: Run** `npm test` → PASS (runner tests unchanged). **Step 5: Commit** `refactor(server): shared memory file module`.

---

### Task 3: Agent and memory REST routes

**Files:**
- Modify: `server/src/app.ts`, `server/src/turns.ts` (expose `isAgentBusy`)
- Test: `server/test/app.test.ts`

**Interfaces:**
- Produces routes:
  - `POST /api/agents` body `{ name, avatar?, persona?, model?, workingDir, askPatterns?, disallowedTools?, maxBudgetUsd? }` → 201 `{ agent, conversation }`
  - `PUT /api/agents/:id` same body shape, all optional → 200 `Agent`
  - `DELETE /api/agents/:id` → 204; 409 if busy
  - `GET /api/agents/:id/memory` → `{ text }`; `PUT /api/agents/:id/memory` body `{ text }` → `{ text }`
- `TurnCoordinator.isAgentBusy(agentId): boolean` and `memoryDirFor(agentId)` alias of `agentMemoryDir`.

- [ ] **Step 1: Failing tests** (append inside `describe('REST')` in `server/test/app.test.ts`; add `import { existsSync } from 'node:fs';` and `import { readMemory } from '../src/memory.ts';` at the top; also capture `dataDir` in `setup()` by hoisting `const dataDir = mkdtempSync(join(tmpdir(), 'data-'));` and returning it)

```ts
  const json = (method: string, url: string, body?: unknown) =>
    app.request(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
```
(put this helper inside `setup()` and return it as `call`)

```ts
  it('creates an agent with its direct conversation and mkdirs the working dir', async () => {
    const { call, db, dataDir } = setup();
    const dir = join(dataDir, 'new-workspace');
    const res = await call('POST', '/api/agents', { name: 'Planner', avatar: '🗺️', persona: 'plans', workingDir: dir, maxBudgetUsd: 1 });
    expect(res.status).toBe(201);
    const { agent, conversation } = await res.json();
    expect(agent).toMatchObject({ name: 'Planner', slug: 'planner', workingDir: dir, maxBudgetUsd: 1 });
    expect(conversation).toMatchObject({ kind: 'direct', title: 'Planner' });
    expect(db.getConversation(conversation.id)?.members[0].id).toBe(agent.id);
    expect(existsSync(dir)).toBe(true);
  });

  it('rejects a missing name or a relative working dir with 400', async () => {
    const { call } = setup();
    expect((await call('POST', '/api/agents', { workingDir: '/tmp/x' })).status).toBe(400);
    expect((await call('POST', '/api/agents', { name: 'X', workingDir: 'relative/dir' })).status).toBe(400);
  });

  it('updates an agent and the next turn uses the new persona', async () => {
    const personas: string[] = [];
    const { call, agent, conv } = setup(async (i) => {
      personas.push(i.agent.persona);
      return { text: 'ok', blocks: [{ type: 'text', text: 'ok' }], sessionId: 's', costUsd: 0, error: null };
    });
    const res = await call('PUT', `/api/agents/${agent.id}`, { persona: 'be grumpy', name: 'Grump' });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ persona: 'be grumpy', slug: 'grump' });
    expect((await call('PUT', '/api/agents/nope', { persona: 'x' })).status).toBe(404);
    await call('POST', `/api/conversations/${conv.id}/messages`, { text: 'hi' });
    await flush();
    expect(personas).toEqual(['be grumpy']);
  });

  it('deletes an agent and its conversation, but refuses while a turn is running', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const { call, agent, conv, db } = setup(async () => { await gate; return { text: 'x', blocks: [], sessionId: 's', costUsd: 0, error: null }; });
    await call('POST', `/api/conversations/${conv.id}/messages`, { text: 'hi' });
    expect((await call('DELETE', `/api/agents/${agent.id}`)).status).toBe(409);
    release();
    await flush();
    expect((await call('DELETE', `/api/agents/${agent.id}`)).status).toBe(204);
    expect(db.getAgent(agent.id)).toBeNull();
    expect(db.listConversations()).toEqual([]);
    expect((await call('DELETE', `/api/agents/${agent.id}`)).status).toBe(404);
  });

  it('reads and writes MEMORY.md, including empty content', async () => {
    const { call, agent, turns } = setup();
    expect(await (await call('GET', `/api/agents/${agent.id}/memory`)).json()).toEqual({ text: '' });
    const put = await call('PUT', `/api/agents/${agent.id}/memory`, { text: '- likes tabs' });
    expect(await put.json()).toEqual({ text: '- likes tabs' });
    expect(readMemory(turns.agentMemoryDir(agent.id))).toBe('- likes tabs');
    await call('PUT', `/api/agents/${agent.id}/memory`, { text: '' });
    expect(await (await call('GET', `/api/agents/${agent.id}/memory`)).json()).toEqual({ text: '' });
    expect((await call('PUT', `/api/agents/${agent.id}/memory`, { text: 5 })).status).toBe(400);
  });
```

- [ ] **Step 2: Run** → FAIL (404s / missing helper). **Step 3: Implement**

`server/src/turns.ts`: add
```ts
  isAgentBusy(agentId: string): boolean {
    return [...this.running.values()].some((r) => r.agentId === agentId);
  }
```
and store `agentId` in the running map entry: `this.running.set(conversationId, { turnId, agentId, abort });` (update the map's value type accordingly).

`server/src/app.ts`: add imports `import { isAbsolute } from 'node:path'; import { mkdirSync } from 'node:fs'; import { readMemory, writeMemory } from './memory.ts';` and a parser + routes:

```ts
type AgentBody = {
  name?: unknown; avatar?: unknown; persona?: unknown; model?: unknown; workingDir?: unknown;
  askPatterns?: unknown; disallowedTools?: unknown; maxBudgetUsd?: unknown;
};
const strList = (v: unknown): string[] | undefined =>
  Array.isArray(v) && v.every((x) => typeof x === 'string') ? v : undefined;

/** Validates an agent body. `partial` allows omitted fields (PUT). Returns { error } or { patch }. */
function parseAgentBody(b: AgentBody, partial: boolean): { error: string } | { patch: Record<string, unknown> } {
  const patch: Record<string, unknown> = {};
  if (b.name !== undefined || !partial) {
    if (typeof b.name !== 'string' || !b.name.trim()) return { error: 'name is required' };
    patch.name = b.name.trim();
  }
  if (b.workingDir !== undefined || !partial) {
    if (typeof b.workingDir !== 'string' || !isAbsolute(b.workingDir)) return { error: 'workingDir must be an absolute path' };
    patch.workingDir = b.workingDir;
  }
  if (b.avatar !== undefined) patch.avatar = String(b.avatar).trim() || '🤖';
  if (b.persona !== undefined) patch.persona = String(b.persona);
  if (b.model !== undefined) patch.model = b.model ? String(b.model) : null;
  if (b.askPatterns !== undefined) { const l = strList(b.askPatterns); if (!l) return { error: 'askPatterns must be a string array' }; patch.askPatterns = l; }
  if (b.disallowedTools !== undefined) { const l = strList(b.disallowedTools); if (!l) return { error: 'disallowedTools must be a string array' }; patch.disallowedTools = l; }
  if (b.maxBudgetUsd !== undefined) {
    if (b.maxBudgetUsd !== null && (typeof b.maxBudgetUsd !== 'number' || b.maxBudgetUsd < 0)) return { error: 'maxBudgetUsd must be a non-negative number or null' };
    patch.maxBudgetUsd = b.maxBudgetUsd;
  }
  return { patch };
}
```

Routes (inside `createApp`, after `/api/agents` GET):
```ts
  app.post('/api/agents', async (c) => {
    const parsed = parseAgentBody((await c.req.json().catch(() => ({}))) as AgentBody, false);
    if ('error' in parsed) return c.json({ error: parsed.error }, 400);
    mkdirSync(parsed.patch.workingDir as string, { recursive: true });
    const agent = db.createAgent(parsed.patch as { name: string; workingDir: string });
    const conversation = db.createConversation({ kind: 'direct', title: agent.name });
    db.addMember(conversation.id, agent.id);
    return c.json({ agent, conversation: db.getConversation(conversation.id) }, 201);
  });

  app.put('/api/agents/:id', async (c) => {
    if (!db.getAgent(c.req.param('id'))) return c.json({ error: 'not found' }, 404);
    const parsed = parseAgentBody((await c.req.json().catch(() => ({}))) as AgentBody, true);
    if ('error' in parsed) return c.json({ error: parsed.error }, 400);
    if (parsed.patch.workingDir) mkdirSync(parsed.patch.workingDir as string, { recursive: true });
    return c.json(db.updateAgent(c.req.param('id'), parsed.patch));
  });

  app.delete('/api/agents/:id', (c) => {
    const id = c.req.param('id');
    if (!db.getAgent(id)) return c.json({ error: 'not found' }, 404);
    if (turns.isAgentBusy(id)) return c.json({ error: 'agent has a turn running' }, 409);
    db.deleteAgent(id);
    return c.body(null, 204);
  });

  app.get('/api/agents/:id/memory', (c) => {
    if (!db.getAgent(c.req.param('id'))) return c.json({ error: 'not found' }, 404);
    return c.json({ text: readMemory(turns.agentMemoryDir(c.req.param('id'))) });
  });

  app.put('/api/agents/:id/memory', async (c) => {
    if (!db.getAgent(c.req.param('id'))) return c.json({ error: 'not found' }, 404);
    const body = (await c.req.json().catch(() => ({}))) as { text?: unknown };
    if (typeof body.text !== 'string') return c.json({ error: 'text must be a string' }, 400);
    writeMemory(turns.agentMemoryDir(c.req.param('id')), body.text);
    return c.json({ text: body.text });
  });
```

- [ ] **Step 4: Run** `npm test` and `npm run typecheck` → PASS. **Step 5: Commit** `feat(server): agent CRUD and memory routes`.

---

### Task 4: Web UI for agents and memory

**Files:**
- Modify: `web/src/api.ts`, `web/src/store.ts`, `web/src/components/Sidebar.tsx`, `web/src/components/Thread.tsx`
- Create: `web/src/components/AgentForm.tsx`, `web/src/components/MemoryEditor.tsx`, `web/src/components/AgentPanel.tsx`
- Test: `web/test/store.test.ts` (one test for the modal state reducer)

**Interfaces:**
- `api.createAgent(body)`, `api.updateAgent(id, body)`, `api.deleteAgent(id)`, `api.getMemory(id)`, `api.putMemory(id, text)`.
- Store: `panel: { kind: 'new' } | { kind: 'edit'; agentId: string } | null`, `openPanel(p)`, `closePanel()`, and `refresh()` (= reload conversations, keep selection if it still exists else select the first).

- [ ] **Step 1: Failing store test** (append to `web/test/store.test.ts`)

```ts
  it('panel state opens and closes', () => {
    useStore.getState().openPanel({ kind: 'edit', agentId: 'a1' });
    expect(useStore.getState().panel).toEqual({ kind: 'edit', agentId: 'a1' });
    useStore.getState().closePanel();
    expect(useStore.getState().panel).toBeNull();
  });
```

- [ ] **Step 2: Run** `npm test --workspace=web` → FAIL. **Step 3: Implement**

`web/src/api.ts` additions:
```ts
import type { Agent, ConversationWithMembers, Message } from 'shared';

export interface AgentBody {
  name?: string; avatar?: string; persona?: string; model?: string | null; workingDir?: string;
  askPatterns?: string[]; disallowedTools?: string[]; maxBudgetUsd?: number | null;
}
const post = (url: string, method: string, body?: unknown) =>
  fetch(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });

// add to the `api` object:
  createAgent: (b: AgentBody) => post('/api/agents', 'POST', b).then((r) => json<{ agent: Agent; conversation: ConversationWithMembers }>(r)),
  updateAgent: (id: string, b: AgentBody) => post(`/api/agents/${id}`, 'PUT', b).then((r) => json<Agent>(r)),
  deleteAgent: async (id: string) => { const r = await post(`/api/agents/${id}`, 'DELETE'); if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? r.statusText); },
  getMemory: (id: string) => fetch(`/api/agents/${id}/memory`).then((r) => json<{ text: string }>(r)),
  putMemory: (id: string, text: string) => post(`/api/agents/${id}/memory`, 'PUT', { text }).then((r) => json<{ text: string }>(r)),
```

`web/src/store.ts` additions to `State` and the store:
```ts
export type Panel = { kind: 'new' } | { kind: 'edit'; agentId: string } | null;
// State:
  panel: Panel;
  openPanel: (p: Panel) => void;
  closePanel: () => void;
  refresh: () => Promise<void>;
// impl:
  panel: null,
  openPanel: (panel) => set({ panel }),
  closePanel: () => set({ panel: null }),
  refresh: async () => {
    const conversations = await api.conversations();
    const activeId = get().activeId;
    set({ conversations });
    if (activeId && conversations.some((c) => c.id === activeId)) return;
    if (conversations[0]) await get().select(conversations[0].id);
    else set({ activeId: null });
  },
```

`web/src/components/AgentForm.tsx`:
```tsx
import { useState } from 'react';
import type { Agent } from 'shared';
import { api, type AgentBody } from '../api.ts';
import { useStore } from '../store.ts';

const lines = (s: string) => s.split('\n').map((l) => l.trim()).filter(Boolean);

export default function AgentForm({ agent }: { agent?: Agent }) {
  const { closePanel, refresh, select } = useStore();
  const [f, setF] = useState({
    name: agent?.name ?? '', avatar: agent?.avatar ?? '🤖', persona: agent?.persona ?? '', model: agent?.model ?? '',
    workingDir: agent?.workingDir ?? '', askPatterns: (agent?.askPatterns ?? ['Bash(rm *)', 'Bash(git push *)']).join('\n'),
    disallowedTools: (agent?.disallowedTools ?? []).join('\n'), maxBudgetUsd: agent?.maxBudgetUsd?.toString() ?? '',
  });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });

  const submit = async () => {
    setSaving(true); setError(null);
    const body: AgentBody = {
      name: f.name, avatar: f.avatar, persona: f.persona, model: f.model || null, workingDir: f.workingDir,
      askPatterns: lines(f.askPatterns), disallowedTools: lines(f.disallowedTools),
      maxBudgetUsd: f.maxBudgetUsd.trim() === '' ? null : Number(f.maxBudgetUsd),
    };
    try {
      if (agent) await api.updateAgent(agent.id, body);
      else { const { conversation } = await api.createAgent(body); await refresh(); await select(conversation.id); }
      await refresh();
      closePanel();
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setSaving(false); }
  };

  const field = 'w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500';
  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <input className={`${field} w-16`} value={f.avatar} onChange={set('avatar')} aria-label="Avatar" />
        <input className={field} placeholder="Name" value={f.name} onChange={set('name')} aria-label="Name" />
      </div>
      <textarea className={field} rows={5} placeholder="Persona / system prompt" value={f.persona} onChange={set('persona')} aria-label="Persona" />
      <input className={field} placeholder="Working directory (absolute path)" value={f.workingDir} onChange={set('workingDir')} aria-label="Working directory" />
      <input className={field} placeholder="Model (blank = default, e.g. sonnet, opus)" value={f.model} onChange={set('model')} aria-label="Model" />
      <label className="block text-xs text-neutral-500">Ask before running (one pattern per line)
        <textarea className={field} rows={2} value={f.askPatterns} onChange={set('askPatterns')} /></label>
      <label className="block text-xs text-neutral-500">Disallowed tools (one per line)
        <textarea className={field} rows={2} value={f.disallowedTools} onChange={set('disallowedTools')} /></label>
      <input className={field} placeholder="Max budget USD per turn (blank = none)" value={f.maxBudgetUsd} onChange={set('maxBudgetUsd')} aria-label="Max budget" />
      {error && <div className="text-xs text-red-600">{error}</div>}
      <div className="flex gap-2 justify-end">
        <button onClick={closePanel} className="px-3 py-1.5 rounded-lg border border-neutral-300 text-sm">Cancel</button>
        <button onClick={() => void submit()} disabled={saving} className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-sm disabled:opacity-40">{agent ? 'Save' : 'Create'}</button>
      </div>
    </div>
  );
}
```

`web/src/components/MemoryEditor.tsx`:
```tsx
import { useEffect, useState } from 'react';
import { api } from '../api.ts';

export default function MemoryEditor({ agentId }: { agentId: string }) {
  const [text, setText] = useState<string | null>(null);
  const [status, setStatus] = useState<string>('');
  useEffect(() => { api.getMemory(agentId).then((m) => setText(m.text)).catch((e) => setStatus(String(e))); }, [agentId]);
  if (text === null) return <div className="text-sm text-neutral-400">Loading memory…</div>;
  const save = async () => {
    try { await api.putMemory(agentId, text); setStatus('Saved'); setTimeout(() => setStatus(''), 1500); }
    catch (e) { setStatus(e instanceof Error ? e.message : String(e)); }
  };
  return (
    <div className="space-y-2">
      <div className="text-xs text-neutral-500">MEMORY.md — permanent notes the agent reads on every new session and updates itself.</div>
      <textarea className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm font-mono h-64" value={text} onChange={(e) => setText(e.target.value)} aria-label="Memory" />
      <div className="flex items-center gap-3 justify-end">
        <span className="text-xs text-neutral-500">{status}</span>
        <button onClick={() => void save()} className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-sm">Save memory</button>
      </div>
    </div>
  );
}
```

`web/src/components/AgentPanel.tsx` (modal shell):
```tsx
import { api } from '../api.ts';
import { useStore } from '../store.ts';
import AgentForm from './AgentForm.tsx';
import MemoryEditor from './MemoryEditor.tsx';

export default function AgentPanel() {
  const { panel, closePanel, conversations, refresh } = useStore();
  if (!panel) return null;
  const agent = panel.kind === 'edit' ? conversations.flatMap((c) => c.members).find((a) => a.id === panel.agentId) : undefined;
  const remove = async () => {
    if (!agent || !confirm(`Delete ${agent.name} and its chat history? MEMORY.md stays on disk.`)) return;
    try { await api.deleteAgent(agent.id); closePanel(); await refresh(); } catch (e) { alert(e instanceof Error ? e.message : String(e)); }
  };
  return (
    <div className="fixed inset-0 bg-black/30 grid place-items-center z-10" onClick={closePanel}>
      <div className="bg-white rounded-2xl shadow-xl w-[560px] max-h-[90vh] overflow-y-auto p-5 space-y-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">{agent ? `Edit ${agent.name}` : 'New agent'}</h2>
          {agent && <button onClick={() => void remove()} className="text-xs text-red-600">Delete agent</button>}
        </div>
        <AgentForm agent={agent} />
        {agent && <MemoryEditor agentId={agent.id} />}
      </div>
    </div>
  );
}
```

`web/src/components/Sidebar.tsx`: add a "+ New agent" button in the header calling `openPanel({ kind: 'new' })`.
`web/src/components/Thread.tsx`: in the header, add a "Settings" button (right-aligned) calling `openPanel({ kind: 'edit', agentId: conv.members[0].id })` when the conversation has exactly one member.
`web/src/App.tsx`: render `<AgentPanel />` after `<Thread />`.

- [ ] **Step 4: Manual check** with `npm run dev`: create an agent "Reviewer" with a working dir under `data/`, see it in the sidebar with its own chat; send a message; open Settings, change persona, save; edit memory to "- prefers short answers", save, reload, confirm persisted; delete a test agent, confirm it disappears and the view falls back to another chat.

- [ ] **Step 5: Typecheck + tests + commit** `feat(web): agent create/edit/delete and memory editor`.

Stage 2 is complete when: all tests and typecheck pass, and the Task 4 manual check behaves as described.
