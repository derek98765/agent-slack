import { describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { nextFreeName, type Agent, type ConversationWithMembers } from 'shared';
import { openTestDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { TurnCoordinator } from '../src/turns.ts';
import { Orchestrator } from '../src/orchestrator.ts';
import { ApprovalBroker } from '../src/permissions.ts';
import { createApp } from '../src/app.ts';
import { ProfileStore } from '../src/profile.ts';
import { ensureAdmin } from '../src/admin.ts';

async function setup(codex = true) {
  const db = (await openTestDb());
  const bus = new EventBus();
  (await ensureAdmin(db));
  const dataDir = mkdtempSync(join(tmpdir(), 'data-'));
  mkdirSync(join(dataDir, 'workspace'));
  const ws = (await db.createWorkspace({ name: 'Default', path: join(dataDir, 'workspace') }));
  const approvals = new ApprovalBroker({ db, bus });
  const run = async () => ({ text: 'hi', blocks: [], sessionId: 's', costUsd: 0, error: null });
  const turns = new TurnCoordinator({ db, bus, run, dataDir, approvals });
  const orchestrator = new Orchestrator({ db, bus, turns, userName: 'Derek' });
  const engines = () => ({ codex: { available: codex, version: null, authMode: null, models: [], reason: codex ? null : 'not installed' } });
  const app = createApp({ db, bus, turns, orchestrator, approvals, dataDir, importDir: join(dataDir, 'none'), profile: new ProfileStore(db, dataDir, () => 'derek'), engines });
  const call = (method: string, url: string, body?: unknown) =>
    app.request(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { db, ws, dataDir, call };
}

type Pack = { conversation: ConversationWithMembers; created: Agent[]; reused: Agent[] };

describe('stage 24: templates', () => {
  it('numbers a clashing name, ignoring case and punctuation', async () => {
    expect(nextFreeName('Generalist', ['PM'])).toBe('Generalist');
    expect(nextFreeName('Generalist', ['generalist'])).toBe('Generalist 2');
    expect(nextFreeName('QA Reviewer', ['qa-reviewer', 'QA Reviewer 2'])).toBe('QA Reviewer 3');
  });
});

describe('stage 24: team packs', () => {
  it('creates the agents with DMs and a channel with the PM as orchestrator, members', async () => {
    const { db, ws, call } = (await setup());
    const res = await call('POST', '/api/packs/web-app', { title: 'shop', workspaceId: ws.id, mode: 'discuss' });
    expect(res.status).toBe(201);
    const out = (await res.json()) as Pack;
    expect(out.created.map((a) => a.name)).toEqual(['UX UI Designer', 'Developer', 'QA Reviewer', 'Generalist']);
    expect(out.reused).toEqual([]);
    expect(out.conversation).toMatchObject({ title: 'shop', kind: 'group', orchestratorId: 'pm', mode: 'discuss', workspaceId: ws.id });
    expect(out.conversation.members.map((m) => m.name).sort()).toEqual(['Developer', 'Generalist', 'PM', 'QA Reviewer', 'UX UI Designer']);
    const reviewer = out.created.find((a) => a.name === 'QA Reviewer')!;
    expect(reviewer).toMatchObject({ model: 'opus', avatar: '🔍' });
    for (const a of out.created) expect((await db.conversationsForAgent(a.id)).some((c) => c.kind === 'direct')).toBe(true);
  });

  it('reuses an agent with the same name (any case) instead of copying it', async () => {
    const { db, ws, call } = (await setup());
    const mine = db.createAgent({ name: 'qa reviewer', persona: 'mine' });
    const out = (await (await call('POST', '/api/packs/web-app', { title: 'build', workspaceId: ws.id })).json()) as Pack;
    expect(out.created.map((a) => a.name)).toEqual(['UX UI Designer', 'Developer', 'Generalist']);
    expect(out.reused.map((a) => a.id)).toEqual([mine.id]);
    expect(out.conversation.members.map((m) => m.id)).toContain(mine.id);
    expect(db.listAgents().filter((a) => a.name.toLowerCase() === 'qa reviewer')).toHaveLength(1);
  });

  it('runs the Codex template on Claude when Codex is not available', async () => {
    const off = (await setup(false));
    const out = (await (await off.call('POST', '/api/packs/landing', { title: 'lp', workspaceId: off.ws.id })).json()) as Pack;
    expect(out.created.find((a) => a.name === '2D Artist')).toMatchObject({ engine: 'claude', model: null });
    const on = (await setup(true));
    const out2 = (await (await on.call('POST', '/api/packs/landing', { title: 'lp', workspaceId: on.ws.id })).json()) as Pack;
    expect(out2.created.find((a) => a.name === '2D Artist')).toMatchObject({ engine: 'codex' });
  });

  it('checks the request before creating anything', async () => {
    const { db, ws, call } = (await setup());
    const before = db.listAgents().length;
    expect((await call('POST', '/api/packs/nope', { title: 'x', workspaceId: ws.id })).status).toBe(404);
    expect((await call('POST', '/api/packs/launch', { title: ' ', workspaceId: ws.id })).status).toBe(400);
    expect((await call('POST', '/api/packs/launch', { title: 'x', workspaceId: 'nope' })).status).toBe(400);
    expect((await call('POST', '/api/packs/launch', { title: 'x', workspaceId: ws.id, mode: 'chat' })).status).toBe(400);
    expect(db.listAgents()).toHaveLength(before);
  });
});
