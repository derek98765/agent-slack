import { describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ConversationWithMembers, ServerEvent } from 'shared';
import { createApp } from '../src/app.ts';
import { openTestDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { Orchestrator } from '../src/orchestrator.ts';
import { ApprovalBroker } from '../src/permissions.ts';
import { ProfileStore } from '../src/profile.ts';
import { ensureAdmin } from '../src/admin.ts';
import { TurnCoordinator } from '../src/turns.ts';

async function setup() {
  const db = await openTestDb();
  const bus = new EventBus();
  const events: ServerEvent[] = [];
  bus.subscribe((e) => events.push(e));
  const dataDir = mkdtempSync(join(tmpdir(), 'data-'));
  mkdirSync(join(dataDir, 'a'));
  mkdirSync(join(dataDir, 'b'));
  const wsA = await db.createWorkspace({ name: 'A', path: join(dataDir, 'a') });
  const wsB = await db.createWorkspace({ name: 'B', path: join(dataDir, 'b') });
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
  /** A starred channel: since stage 47 only starred channels are dragged (inside a project they follow activity), and
   *  since stage 48 only a channel with no project can be starred, so a starred one gets no project. */
  const channel = async (title: string, wsId: string, starred = true) => {
    const c = await db.createConversation({ kind: 'group', title, workspaceId: starred ? null : wsId });
    if (starred) await db.sql.run('UPDATE conversations SET starred = true WHERE id = $1', [c.id]);
    return c;
  };
  const dm = async (name: string) => {
    const agent = db.createAgent({ name });
    const c = await db.createConversation({ kind: 'direct', title: name });
    await db.addMember(c.id, agent.id);
    return c;
  };
  /** Titles of one kind in one workspace, in the order the sidebar lists them. */
  const order = async (kind: 'group' | 'direct', wsId: string | null = null) =>
    (await db.listConversations()).filter((c) => c.kind === kind && (kind === 'direct' || c.workspaceId === wsId)).map((c) => c.title);
  return { db, events, wsA, wsB, call, channel, dm, order };
}

describe('stage 37: sidebar order', () => {
  it('places new conversations at the end of their section', async () => {
    const { wsA, wsB, channel, dm, db } = await setup();
    const a1 = await channel('a1', wsA.id);
    await channel('b1', wsB.id);
    const a2 = await channel('a2', wsA.id);
    expect(a2.position).toBeGreaterThan(a1.position);
    const d1 = await dm('One');
    const d2 = await dm('Two');
    expect(d2.position).toBeGreaterThan(d1.position);
    // Moving a1 to the end, then adding a channel, still lands the new one after it.
    await db.moveConversation(a1.id, 99);
    const a3 = await channel('a3', wsA.id);
    const col = (await db.listConversations()).filter((c) => c.kind === 'group' && c.workspaceId === null && c.title.startsWith('a')).map((c) => c.title);
    expect(col).toEqual(['a2', 'a1', 'a3']);
    expect(a3.position).toBeGreaterThan((await db.getConversation(a1.id))!.position);
  });

  it('moves a channel and a DM, and the order sticks', async () => {
    const { wsA, call, channel, dm, order, events } = await setup();
    await channel('x', wsA.id);
    await channel('y', wsA.id);
    const z = await channel('z', wsA.id);
    const r = await call('POST', `/api/conversations/${z.id}/move`, { index: 0 });
    expect(r.status).toBe(200);
    expect((r.body as ConversationWithMembers).id).toBe(z.id);
    expect(await order('group')).toEqual(['z', 'x', 'y']);
    expect(events.some((e) => e.type === 'conversation.changed' && e.conversation.id === z.id)).toBe(true);
    await call('POST', `/api/conversations/${z.id}/move`, { index: 1 });
    expect(await order('group')).toEqual(['x', 'z', 'y']);

    await dm('One');
    await dm('Two');
    const three = await dm('Three');
    await call('POST', `/api/conversations/${three.id}/move`, { index: 1 });
    expect(await order('direct')).toEqual(['One', 'Three', 'Two']);
  });

  it('renumbers a section whose gap got too small, and tells the client about every row that moved', async () => {
    const { wsA, db, call, channel, order, events } = await setup();
    const a = await channel('a', wsA.id);
    const b = await channel('b', wsA.id);
    const c = await channel('c', wsA.id);
    await db.sql.run('UPDATE conversations SET position = $1 WHERE id = $2', [1, a.id]);
    await db.sql.run('UPDATE conversations SET position = $1 WHERE id = $2', [1 + 1e-9, b.id]);
    events.length = 0;
    const r = await call('POST', `/api/conversations/${c.id}/move`, { index: 1 });
    expect(r.status).toBe(200);
    expect(await order('group')).toEqual(['a', 'c', 'b']);
    const moved = (await db.listConversations()).filter((x) => x.kind === 'group' && x.workspaceId === null).map((x) => x.position);
    expect(moved).toEqual([1, 1.5, 2]);
    const changed = events.flatMap((e) => (e.type === 'conversation.changed' ? [e.conversation.id] : []));
    expect(new Set(changed)).toEqual(new Set([a.id, b.id, c.id]));
  });

  it("refuses to move the admin's DM, and nothing lands above it", async () => {
    const { db, call, dm } = await setup();
    await ensureAdmin(db);
    const assistant = (await db.listConversations()).find((c) => c.kind === 'direct' && c.members[0]?.admin)!;
    const r = await call('POST', `/api/conversations/${assistant.id}/move`, { index: 1 });
    expect(r.status).toBe(400);
    // Index 0 of the DM section is the first row after the admin's DM: that one isn't in the section at all.
    await dm('One');
    const two = await dm('Two');
    await call('POST', `/api/conversations/${two.id}/move`, { index: 0 });
    const dms = (await db.listConversations()).filter((c) => c.kind === 'direct' && !c.members[0]?.admin).map((c) => c.title);
    expect(dms).toEqual(['Two', 'One']);
  });

  it("stages 47 and 48: starred channels (no project) share one order; a project's channels don't drag", async () => {
    const { db, wsA, wsB, call, channel } = await setup();
    const a1 = await channel('a1', wsA.id);
    const b1 = await channel('b1', wsB.id);
    await channel('a2', wsA.id);
    const plain = await channel('plain', wsA.id, false);
    const starred = async () => (await db.listConversations()).filter((c) => c.starred).sort((x, y) => x.position - y.position).map((c) => c.title);
    await call('POST', `/api/conversations/${b1.id}/move`, { index: 0 });
    expect((await starred())[0]).toBe('b1');
    await call('POST', `/api/conversations/${a1.id}/move`, { index: 5 });
    expect(await starred()).toEqual(['b1', 'a2', 'a1']);
    const r = await call('POST', `/api/conversations/${plain.id}/move`, { index: 0 });
    expect(r.status).toBe(400);
    expect((r.body as { error: string }).error).toMatch(/ordered by activity/);
  });

  it('checks the body', async () => {
    const { wsA, call, channel } = await setup();
    const a = await channel('a', wsA.id);
    expect((await call('POST', `/api/conversations/${a.id}/move`, { index: -1 })).status).toBe(400);
    expect((await call('POST', `/api/conversations/${a.id}/move`, { index: 'x' })).status).toBe(400);
    expect((await call('POST', `/api/conversations/${a.id}/move`, {})).status).toBe(400);
    expect((await call('POST', '/api/conversations/nope/move', { index: 0 })).status).toBe(404);
  });
});
