import { describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openTestDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { TurnCoordinator } from '../src/turns.ts';
import { Orchestrator } from '../src/orchestrator.ts';
import { ApprovalBroker } from '../src/permissions.ts';
import { createApp } from '../src/app.ts';
import { ProfileStore } from '../src/profile.ts';
import type { RunTurnInput, RunTurnResult } from '../src/runner.ts';
import type { ServerEvent } from 'shared';

/** A channel #launch with Planner, Reviewer and a PM orchestrator. Turns wait until `await release()` so the queue can be seen. */
async function setup() {
  const db = (await openTestDb());
  const bus = new EventBus();
  const events: ServerEvent[] = [];
  bus.subscribe((e) => events.push(e));
  const gates: (() => void)[] = [];
  const run = (i: RunTurnInput) => new Promise<RunTurnResult>((resolve) => {
    const finish = () => resolve({ text: 'ok', blocks: [{ type: 'text', text: 'ok' }], sessionId: `s-${i.agent.id}`, costUsd: 0.01, error: null });
    i.signal?.addEventListener('abort', finish);
    gates.push(finish);
  });
  const release = async () => { while (gates.length) gates.shift()!(); await new Promise((r) => setTimeout(r, 10)); };
  const dataDir = mkdtempSync(join(tmpdir(), 'data-'));
  mkdirSync(join(dataDir, 'workspace'));
  const ws = (await db.createWorkspace({ name: 'Default', path: join(dataDir, 'workspace') }));
  (await db.setSetting('selected_workspace_id', ws.id));
  const planner = db.createAgent({ name: 'Planner' });
  const reviewer = db.createAgent({ name: 'Reviewer' });
  const pm = db.createAgent({ name: 'PM' });
  const codex = db.createAgent({ name: 'Coder', engine: 'codex' } as { name: string });
  const conv = (await db.createConversation({ kind: 'group', title: 'launch', workspaceId: ws.id }));
  for (const a of [planner, reviewer, pm, codex]) (await db.addMember(conv.id, a.id));
  (await db.updateConversation(conv.id, { orchestratorId: pm.id }));
  const approvals = new ApprovalBroker({ db, bus });
  const turns = new TurnCoordinator({ db, bus, run, dataDir, approvals });
  const orchestrator = new Orchestrator({ db, bus, turns, userName: 'Derek' });
  const profile = new ProfileStore(db, dataDir, () => 'Derek');
  const importDir = join(dataDir, 'claude-agents');
  mkdirSync(importDir);
  const noCodex = { codex: { available: false, version: null, authMode: null, models: [], reason: 'not installed' } };
  const app = createApp({ db, bus, turns, orchestrator, approvals, dataDir, importDir, profile, engines: () => noCodex });
  const call = (method: string, url: string, body?: unknown) =>
    app.request(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { db, events, ws, conv, planner, reviewer, pm, codex, orchestrator, call, release };
}

const flush = () => new Promise((r) => setTimeout(r, 10));

describe('queued work', () => {
  it('lists the waves waiting behind the running one, and Stop clears them', async () => {
    const { conv, planner, reviewer, orchestrator, call, events, release } = (await setup());
    await call('POST', `/api/conversations/${conv.id}/messages`, { text: '@Planner draft it' });
    await flush();
    await call('POST', `/api/conversations/${conv.id}/messages`, { text: '@Reviewer then check it' });
    await call('POST', `/api/conversations/${conv.id}/messages`, { text: '@Planner @Reviewer both again' });
    await flush();
    // Planner is running; the two later posts wait in order.
    expect(orchestrator.queued(conv.id)).toEqual([[reviewer.id], [planner.id, reviewer.id]]);
    expect(await (await call('GET', '/api/queues')).json()).toEqual({ [conv.id]: [[reviewer.id], [planner.id, reviewer.id]] });
    const last = events.filter((e) => e.type === 'queue.changed').at(-1);
    expect(last).toEqual({ type: 'queue.changed', conversationId: conv.id, waves: [[reviewer.id], [planner.id, reviewer.id]] });

    await call('POST', `/api/conversations/${conv.id}/stop`);
    expect(orchestrator.queued(conv.id)).toEqual([]);
    await release();
    expect(await (await call('GET', '/api/queues')).json()).toEqual({});
  });

  it('a wave leaves the queue when it starts', async () => {
    const { conv, reviewer, orchestrator, call, release } = (await setup());
    await call('POST', `/api/conversations/${conv.id}/messages`, { text: '@Planner go' });
    await call('POST', `/api/conversations/${conv.id}/messages`, { text: '@Reviewer next' });
    await flush();
    expect(orchestrator.queued(conv.id)).toEqual([[reviewer.id]]);
    await release(); // Planner done: Reviewer's wave starts
    expect(orchestrator.queued(conv.id)).toEqual([]);
    await release();
  });
});

describe('channel members after creation', () => {
  it('adds an agent with a note and a conversation.changed event; refuses duplicates and DMs', async () => {
    const { db, conv, events, call } = (await setup());
    const tester = db.createAgent({ name: 'Tester' });
    const res = await call('POST', `/api/conversations/${conv.id}/members`, { agentId: tester.id });
    expect(res.status).toBe(201);
    expect((await res.json()).members.map((m: { name: string }) => m.name)).toContain('Tester');
    expect((await db.listMessages(conv.id)).at(-1)?.text).toBe('Derek added Tester to the channel.');
    expect(events.some((e) => e.type === 'conversation.changed' && e.conversation.members.some((m) => m.id === tester.id))).toBe(true);
    expect((await call('POST', `/api/conversations/${conv.id}/members`, { agentId: tester.id })).status).toBe(400);
    expect((await call('POST', `/api/conversations/${conv.id}/members`, { agentId: 'nope' })).status).toBe(400);
    const dm = (await db.createConversation({ kind: 'direct', title: 'Tester' }));
    (await db.addMember(dm.id, tester.id));
    expect((await call('POST', `/api/conversations/${dm.id}/members`, { agentId: tester.id })).status).toBe(400);
  });

  it('removes an agent, but not while it has a turn running here', async () => {
    const { db, conv, planner, call, release } = (await setup());
    await call('POST', `/api/conversations/${conv.id}/messages`, { text: '@Planner go' });
    await flush();
    const busy = await call('DELETE', `/api/conversations/${conv.id}/members/${planner.id}`);
    expect(busy.status).toBe(409);
    expect((await busy.json()).error).toMatch(/still working/);
    await release();
    expect((await call('DELETE', `/api/conversations/${conv.id}/members/${planner.id}`)).status).toBe(200);
    expect((await db.getConversation(conv.id))!.members.map((m) => m.name)).not.toContain('Planner');
    expect((await db.listMessages(conv.id)).at(-1)?.text).toBe('Derek removed Planner from the channel.');
    expect((await call('DELETE', `/api/conversations/${conv.id}/members/${planner.id}`)).status).toBe(404);
  });

  it('removing the orchestrator needs a new one (a Claude member) or null to turn orchestration off', async () => {
    const { db, conv, pm, reviewer, codex, call } = (await setup());
    const url = `/api/conversations/${conv.id}/members/${pm.id}`;
    expect((await call('DELETE', url)).status).toBe(400);
    expect((await call('DELETE', url, { orchestratorId: pm.id })).status).toBe(400);
    expect((await call('DELETE', url, { orchestratorId: codex.id })).status).toBe(400);
    const res = await call('DELETE', url, { orchestratorId: reviewer.id });
    expect(res.status).toBe(200);
    expect((await db.getConversation(conv.id))!.orchestratorId).toBe(reviewer.id);
    expect((await db.listMessages(conv.id)).at(-1)?.text).toBe('Derek removed PM from the channel. Reviewer is the orchestrator now.');
    const off = await call('DELETE', `/api/conversations/${conv.id}/members/${reviewer.id}`, { orchestratorId: null });
    expect(off.status).toBe(200);
    expect((await db.getConversation(conv.id))!.orchestratorId).toBeNull();
  });

  it('keeps at least one agent', async () => {
    const { db, conv, planner, reviewer, codex, pm, call } = (await setup());
    (await db.updateConversation(conv.id, { orchestratorId: null }));
    for (const a of [planner, reviewer, codex]) expect((await call('DELETE', `/api/conversations/${conv.id}/members/${a.id}`)).status).toBe(200);
    expect((await call('DELETE', `/api/conversations/${conv.id}/members/${pm.id}`)).status).toBe(400);
  });
});

describe('multi-tab events', () => {
  it('agents, conversations and workspaces tell other tabs when they change', async () => {
    const { ws, events, conv, call } = (await setup());
    const types = () => events.map((e) => e.type);
    await call('POST', '/api/agents', { name: 'Tester' });
    expect(types()).toContain('agents.changed');

    await call('PUT', `/api/conversations/${conv.id}`, { maxAgentTurns: 7 });
    expect(events.filter((e) => e.type === 'conversation.changed').at(-1)).toMatchObject({ conversation: { id: conv.id, maxAgentTurns: 7 } });

    events.length = 0;
    await call('PUT', '/api/settings', { selectedWorkspaceId: ws.id }); // already selected: nothing to say
    expect(types()).not.toContain('workspaces.changed');
    await call('PUT', `/api/workspaces/${ws.id}`, { name: 'Renamed' });
    expect(types()).toContain('workspaces.changed');

    await call('DELETE', `/api/conversations/${conv.id}`);
    expect(events.at(-1)).toEqual({ type: 'conversation.deleted', conversationId: conv.id });
  });
});
