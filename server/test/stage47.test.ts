import { describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ServerEvent, WorkspaceInfo } from 'shared';
import { createApp } from '../src/app.ts';
import { openTestDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { Orchestrator } from '../src/orchestrator.ts';
import { ApprovalBroker } from '../src/permissions.ts';
import { ProfileStore } from '../src/profile.ts';
import { TurnCoordinator } from '../src/turns.ts';

async function setup() {
  const db = await openTestDb();
  const bus = new EventBus();
  const events: ServerEvent[] = [];
  bus.subscribe((e) => events.push(e));
  const dataDir = mkdtempSync(join(tmpdir(), 'data-'));
  for (const d of ['a', 'b', 'c']) mkdirSync(join(dataDir, d));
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
    return { status: res.status, body: await res.json() };
  };
  return { db, events, dataDir, call };
}

describe('stage 47: projects in one sidebar', () => {
  it("keeps projects in the owner's order: a new one goes last, a dragged one stays where it was dropped", async () => {
    const { db, events, dataDir, call } = await setup();
    const a = await db.createWorkspace({ name: 'A', path: join(dataDir, 'a') });
    await db.createWorkspace({ name: 'B', path: join(dataDir, 'b') });
    const c = await db.createWorkspace({ name: 'C', path: join(dataDir, 'c') });
    const names = async () => (await db.listWorkspaces()).map((w) => w.name);
    expect(await names()).toEqual(['A', 'B', 'C']);
    const r = await call('POST', `/api/workspaces/${c.id}/move`, { index: 0 });
    expect(r.status).toBe(200);
    expect((r.body as { workspaces: WorkspaceInfo[] }).workspaces.map((w) => w.name)).toEqual(['C', 'A', 'B']);
    expect(events.some((e) => e.type === 'workspaces.changed')).toBe(true);
    await call('POST', `/api/workspaces/${a.id}/move`, { index: 9 });
    expect(await names()).toEqual(['C', 'B', 'A']);
    // Two projects at the same spot (as before the migration numbered them) are renumbered, not mixed up.
    await db.sql.run('UPDATE workspaces SET position = 1');
    await call('POST', `/api/workspaces/${a.id}/move`, { index: 1 });
    expect((await names())[1]).toBe('A');
    expect((await call('POST', `/api/workspaces/${a.id}/move`, { index: -1 })).status).toBe(400);
    expect((await call('POST', '/api/workspaces/nope/move', { index: 0 })).status).toBe(404);
  });

  it("gives each conversation its newest message's time, which orders a project's channels", async () => {
    const { db, dataDir } = await setup();
    const ws = await db.createWorkspace({ name: 'A', path: join(dataDir, 'a') });
    const quiet = await db.createConversation({ kind: 'group', title: 'quiet', workspaceId: ws.id });
    const talky = await db.createConversation({ kind: 'group', title: 'talky', workspaceId: ws.id });
    const m = await db.insertMessage({ conversationId: talky.id, sender: 'user', text: 'hi' });
    const all = await db.listConversations();
    expect(all.find((x) => x.id === quiet.id)?.lastMessageAt).toBeNull();
    expect(all.find((x) => x.id === talky.id)?.lastMessageAt).toBe(m.createdAt);
    expect((await db.getConversation(talky.id))?.lastMessageAt).toBe(m.createdAt);
  });
});
