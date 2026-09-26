import { describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { positionAt, type ServerEvent, type Task } from 'shared';
import { createApp } from '../src/app.ts';
import { openTestDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { Orchestrator } from '../src/orchestrator.ts';
import { ApprovalBroker } from '../src/permissions.ts';
import { ProfileStore } from '../src/profile.ts';
import { TaskStore } from '../src/tasks.ts';
import { TurnCoordinator } from '../src/turns.ts';
import { tempRepo } from './helpers.ts';

async function setup() {
  const db = (await openTestDb());
  const bus = new EventBus();
  const events: ServerEvent[] = [];
  bus.subscribe((e) => events.push(e));
  const dataDir = mkdtempSync(join(tmpdir(), 'data-'));
  mkdirSync(join(dataDir, 'workspace'));
  const ws = (await db.createWorkspace({ name: 'Default', path: join(dataDir, 'workspace') }));
  const repoWs = (await db.createWorkspace({ name: 'Repo', path: tempRepo() }));
  const agent = db.createAgent({ name: 'Dev' });
  const approvals = new ApprovalBroker({ db, bus });
  const run = async () => ({ text: '', blocks: [], sessionId: null, costUsd: 0, error: null });
  const turns = new TurnCoordinator({ db, bus, run, dataDir, approvals });
  const orchestrator = new Orchestrator({ db, bus, turns, userName: 'Derek' });
  const importDir = join(dataDir, 'claude-agents');
  mkdirSync(importDir);
  const profile = new ProfileStore(db, dataDir, () => 'derek');
  const app = createApp({ db, bus, turns, orchestrator, approvals, dataDir, importDir, profile });
  const call = async (method: string, url: string, body?: unknown) => {
    const res = await app.request(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: res.status === 204 ? null : await res.json() };
  };
  const add = async (title: string, extra: Record<string, unknown> = {}, wsId = ws.id) => (await call('POST', `/api/workspaces/${wsId}/tasks`, { title, ...extra })).body as Task;
  const titles = async (status: string, wsId = ws.id) =>
    ((await call('GET', `/api/workspaces/${wsId}/tasks`)).body as Task[]).filter((t) => t.status === status).map((t) => t.title);
  return { db, events, ws, repoWs, agent, call, add, titles };
}

describe('positionAt', () => {
  it('places between, before and after neighbours', async () => {
    const col = [{ position: 1 }, { position: 2 }];
    expect(positionAt([], 0)).toBe(1);
    expect(positionAt(col, 0)).toBe(0);
    expect(positionAt(col, 1)).toBe(1.5);
    expect(positionAt(col, 2)).toBe(3);
    expect(positionAt(col, 99)).toBe(3);
  });
});

describe('TaskStore', () => {
  it('creates the table on an existing database and keeps column order', async () => {
    const db = (await openTestDb());
    const store = new TaskStore(db.sql);
    const base = { description: '', status: 'backlog' as const, assignee: null, priority: 'medium' as const, branch: null, conversationId: null };
    const a = await store.create('w', { ...base, title: 'a' });
    const b = await store.create('w', { ...base, title: 'b' });
    await store.create('w', { ...base, title: 'c' }, 0);
    expect((await store.list('w')).map((t) => t.title)).toEqual(['c', 'a', 'b']);
    await store.update(b.id, {}, 0);
    expect((await store.list('w')).map((t) => t.title)).toEqual(['b', 'c', 'a']);
    await store.update(a.id, { status: 'done' });
    expect((await store.list('w')).filter((t) => t.status === 'done').map((t) => t.title)).toEqual(['a']);
  });
});

describe('task REST', () => {
  it('creates with defaults, lists per workspace, and broadcasts', async () => {
    const { ws, repoWs, add, call, events } = (await setup());
    const t = await add('Fix login');
    expect(t).toMatchObject({ title: 'Fix login', status: 'backlog', priority: 'medium', assignee: null, branch: null, description: '' });
    await add('Other ws', {}, repoWs.id);
    expect(((await call('GET', `/api/workspaces/${ws.id}/tasks`)).body as Task[]).map((x) => x.title)).toEqual(['Fix login']);
    expect(events.some((e) => e.type === 'task.changed' && e.task.id === t.id)).toBe(true);
    expect((await call('GET', '/api/workspaces/nope/tasks')).status).toBe(404);
  });

  it('validates fields', async () => {
    const { ws, repoWs, agent, call } = (await setup());
    const post = (b: unknown, id = ws.id) => call('POST', `/api/workspaces/${id}/tasks`, b);
    expect((await post({ title: '  ' })).status).toBe(400);
    expect((await post({ title: 'x', status: 'doing' })).status).toBe(400);
    expect((await post({ title: 'x', priority: 'p0' })).status).toBe(400);
    expect((await post({ title: 'x', assignee: 'ghost' })).status).toBe(400);
    expect((await post({ title: 'x', conversationId: 'ghost' })).status).toBe(400);
    expect((await post({ title: 'x', branch: 'bad..name' })).status).toBe(400);
    expect((await post({ title: 'x', branch: 'main' }, repoWs.id)).status).toBe(400);
    const ok = await post({ title: 'x', assignee: agent.id, priority: 'urgent', status: 'review', branch: 'fix/login', description: '# hi' }, repoWs.id);
    expect(ok.status).toBe(201);
    expect(ok.body).toMatchObject({ assignee: agent.id, priority: 'urgent', status: 'review', branch: 'fix/login', description: '# hi' });
    expect((await post({ title: 'me', assignee: 'user' })).body.assignee).toBe('user');
  });

  it('moves cards between and within columns by index', async () => {
    const { add, call, titles } = (await setup());
    const a = await add('a');
    await add('b');
    await add('c');
    await call('PUT', `/api/tasks/${a.id}`, { status: 'in_progress' });
    expect(await titles('in_progress')).toEqual(['a']);
    const d = await add('d', { status: 'in_progress' });
    await call('PUT', `/api/tasks/${d.id}`, { index: 0 });
    expect(await titles('in_progress')).toEqual(['d', 'a']);
    await call('PUT', `/api/tasks/${d.id}`, { status: 'backlog', index: 1 });
    expect(await titles('backlog')).toEqual(['b', 'd', 'c']);
    expect((await call('PUT', `/api/tasks/${d.id}`, { index: -1 })).status).toBe(400);
  });

  it('edits and deletes', async () => {
    const { add, call, events } = (await setup());
    const t = await add('a');
    const r = await call('PUT', `/api/tasks/${t.id}`, { title: 'b', assignee: 'user', priority: 'low', branch: '' });
    expect(r.body).toMatchObject({ title: 'b', assignee: 'user', priority: 'low', branch: null });
    expect((await call('PUT', `/api/tasks/${t.id}`, { assignee: null })).body.assignee).toBeNull();
    expect((await call('DELETE', `/api/tasks/${t.id}`)).status).toBe(204);
    expect(events.filter((e) => e.type === 'task.deleted').at(-1)).toEqual({ type: 'task.deleted', taskId: t.id, workspaceId: t.workspaceId });
    expect((await call('PUT', `/api/tasks/${t.id}`, { title: 'c' })).status).toBe(404);
    expect((await call('DELETE', `/api/tasks/${t.id}`)).status).toBe(404);
  });

  it('unassigns tasks of a deleted agent and drops tasks of a deleted workspace', async () => {
    const { ws, agent, add, call } = (await setup());
    const t = await add('a', { assignee: agent.id });
    expect((await call('DELETE', `/api/agents/${agent.id}`)).status).toBe(204);
    const [after] = (await call('GET', `/api/workspaces/${ws.id}/tasks`)).body as Task[];
    expect(after.id).toBe(t.id);
    expect(after.assignee).toBeNull();
    expect((await call('DELETE', `/api/workspaces/${ws.id}`)).status).toBe(204);
    expect((await call('PUT', `/api/tasks/${t.id}`, { title: 'x' })).status).toBe(404);
  });
});
