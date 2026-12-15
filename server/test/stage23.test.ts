import { describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openTestDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { TurnCoordinator } from '../src/turns.ts';
import { Orchestrator } from '../src/orchestrator.ts';
import { ApprovalBroker } from '../src/permissions.ts';
import { TaskStore } from '../src/tasks.ts';
import { createApp } from '../src/app.ts';
import { ProfileStore } from '../src/profile.ts';
import type { RunTurnInput, RunTurnResult } from '../src/runner.ts';
import { makeAdmin } from './helpers.ts';
import { ensureAdmin } from '../src/admin.ts';

/** A Discuss-mode channel with Builder, Designer and a PM (members in that order). `replies` gives each turn's text;
 *  names in `hold` wait for release() (or a stop) before replying. */
async function setup(opts: { replies?: Record<string, (n: number) => string>; hold?: string[]; rounds?: number } = {}) {
  const db = (await openTestDb());
  const bus = new EventBus();
  const builder = db.createAgent({ name: 'Builder' });
  const designer = db.createAgent({ name: 'Designer' });
  const pm = db.createAgent({ name: 'PM' });
  const conv = (await db.createConversation({ kind: 'group', title: 'ideas', mode: 'discuss' }));
  for (const a of [builder, designer, pm]) (await db.addMember(conv.id, a.id));
  await makeAdmin(db, pm.id);
  (await db.updateConversation(conv.id, { discussRounds: opts.rounds ?? 2 }));
  const started: string[] = [];
  const prompts: Record<string, string[]> = {};
  const counts: Record<string, number> = {};
  const waiting: Record<string, (() => void)[]> = {};
  const run = async (i: RunTurnInput): Promise<RunTurnResult> => {
    const name = i.agent.name;
    started.push(name);
    (prompts[name] ??= []).push(i.prompt);
    const n = (counts[name] = (counts[name] ?? 0) + 1);
    if (opts.hold?.includes(name)) {
      await new Promise<void>((r) => {
        const list = (waiting[name] ??= []);
        list.push(r);
        i.signal?.addEventListener('abort', () => { list.splice(list.indexOf(r), 1); r(); }, { once: true });
      });
    }
    const text = opts.replies?.[name]?.(n) ?? `${name} take ${n}`;
    return { text, blocks: [{ type: 'text', text }], sessionId: `s-${i.agent.id}`, costUsd: 0, error: null };
  };
  const approvals = new ApprovalBroker({ db, bus });
  const turns = new TurnCoordinator({ db, bus, run, dataDir: mkdtempSync(join(tmpdir(), 'd-')), approvals });
  const orch = new Orchestrator({ db, bus, turns, userName: 'Derek' });
  const idle: string[][] = [];
  orch.onIdle((_id, ran) => idle.push(ran));
  const post = async (text: string) => orch.handleUserMessage((await db.getConversation(conv.id))!, (await db.insertMessage({ conversationId: conv.id, sender: 'user', text })));
  const release = (name: string) => { waiting[name]?.shift()?.(); };
  const tick = () => new Promise((r) => setTimeout(r, 10));
  const texts = async () => (await db.listMessages(conv.id)).map((m) => m.text);
  return { db, conv, builder, designer, pm, orch, turns, post, release, tick, started, prompts, idle, texts };
}

describe('stage 23: Discuss mode', () => {
  it('lets the Manager answer directly when it is the only member of an HQ channel', async () => {
    const s = await setup();
    try {
      await s.db.removeMember(s.conv.id, s.builder.id);
      await s.db.removeMember(s.conv.id, s.designer.id);
      await s.db.setSetting('guided_setup_step', 'name');
      await s.post('What can we discuss here?');
      await s.orch.whenIdle(s.conv.id);
      expect(s.started).toEqual(['PM']);
      expect(s.prompts.PM[0]).toBe('What can we discuss here?');
      expect(await s.texts()).toEqual(['What can we discuss here?', 'PM take 1']);
    } finally {
      await s.db.close();
    }
  });

  it('members but the PM speak one at a time for each round, each reading the reply before it; then the PM sums up', async () => {
    const s = (await setup({ replies: { PM: () => 'SAY: they agree on tabs' } }));
    await s.post('tabs or a sidebar?');
    await s.orch.whenIdle(s.conv.id);
    expect(s.started).toEqual(['Builder', 'Designer', 'Builder', 'Designer', 'PM']);
    expect(s.prompts.Designer[0]).toContain('[Builder]: Builder take 1');
    expect(s.prompts.Designer[0]).toContain('round 1 of 2');
    expect(s.prompts.Builder[0]).toContain('after you: Designer');
    expect(s.prompts.Builder[1]).toContain('[Designer]: Designer take 1');
    expect(s.prompts.PM[0]).toContain('finished discussing');
    expect((await s.texts()).at(-1)).toBe('they agree on tabs');
    expect(s.idle.at(-1)).toEqual([]); // a discussion never counts as work done (no "Ready for review")
  });

  it('@mentions pick the speakers, in the order mentioned', async () => {
    const s = (await setup({ rounds: 1 }));
    await s.post('@Designer and @Builder, thoughts?');
    await s.orch.whenIdle(s.conv.id);
    expect(s.started).toEqual(['Designer', 'Builder', 'PM']);
  });

  it('a PASS is not shown; a round where everyone passes ends the discussion early', async () => {
    const s = (await setup({ rounds: 5, replies: { Builder: (n) => (n === 1 ? 'I like tabs' : 'PASS'), Designer: (n) => (n === 1 ? 'me too' : 'PASS'), PM: () => 'SAY: tabs' } }));
    await s.post('tabs?');
    await s.orch.whenIdle(s.conv.id);
    // Round 2: Builder passes; Designer has nothing new to read since its turn (a PASS isn't a message), so it gets none.
    expect(s.started).toEqual(['Builder', 'Designer', 'Builder', 'PM']);
    expect((await s.texts())).not.toContain('PASS');
  });

  it('no wrap-up when nobody said anything', async () => {
    const s = (await setup({ replies: { Builder: () => 'PASS', Designer: () => 'PASS' } }));
    await s.post('anything?');
    await s.orch.whenIdle(s.conv.id);
    expect(s.started).toEqual(['Builder', 'Designer']);
  });

  it('mentions in replies start no extra turn, and the agent-to-agent cap does not apply', async () => {
    const s = (await setup({ rounds: 3, replies: { Builder: () => '@Designer what do you think?' } }));
    (await s.db.updateConversation(s.conv.id, { maxAgentTurns: 1 }));
    await s.post('go');
    await s.orch.whenIdle(s.conv.id);
    expect(s.started).toEqual(['Builder', 'Designer', 'Builder', 'Designer', 'Builder', 'Designer', 'PM']);
  });

  it('a message mid-discussion joins it: later speakers read it, and no second discussion starts', async () => {
    const s = (await setup({ rounds: 1, hold: ['Builder'] }));
    await s.post('tabs?');
    await s.tick();
    await s.post('also think about mobile');
    s.release('Builder');
    await s.orch.whenIdle(s.conv.id);
    expect(s.started).toEqual(['Builder', 'Designer', 'PM']);
    expect(s.prompts.Designer[0]).toContain('also think about mobile');
  });

  it('a stopped speaker is skipped for the rest of the discussion, and the round still closes', async () => {
    const s = (await setup({ hold: ['Builder'] }));
    await s.post('tabs?');
    await s.tick();
    (await s.orch.stopAgent(s.conv.id, s.designer.id)); // queued, and the last speaker of the round
    s.release('Builder');
    await s.tick();
    s.release('Builder');
    await s.orch.whenIdle(s.conv.id);
    expect(s.started).toEqual(['Builder', 'Builder', 'PM']);
  });

  it('Stop all ends the discussion', async () => {
    const s = (await setup({ hold: ['Builder'] }));
    await s.post('tabs?');
    await s.tick();
    s.orch.stop(s.conv.id);
    await s.orch.whenIdle(s.conv.id);
    expect(s.started).toEqual(['Builder']);
    await s.post('again');
    await s.tick();
    expect(s.started).toEqual(['Builder', 'Builder']); // a new discussion can start
  });

  it('the mode applies from the next message: a Build round already running finishes in Build mode', async () => {
    const s = (await setup({ rounds: 1, hold: ['PM'], replies: { PM: (n) => (n === 1 ? '@Designer: build it' : n === 2 ? 'DONE' : 'SAY: ok') } }));
    (await s.db.updateConversation(s.conv.id, { mode: 'work' }));
    await s.post('build the page');
    await s.tick();
    (await s.db.updateConversation(s.conv.id, { mode: 'discuss' }));
    s.release('PM');
    await s.tick();
    s.release('PM');
    await s.orch.whenIdle(s.conv.id);
    expect(s.started).toEqual(['PM', 'Designer', 'PM']);
    await s.post('was that the right call?');
    await s.tick();
    s.release('PM');
    await s.orch.whenIdle(s.conv.id);
    expect(s.started.slice(3)).toEqual(['Builder', 'Designer', 'PM']);
  });

  it('in a task channel with only the PM, the PM picks who joins, then they discuss', async () => {
    const s = (await setup({ rounds: 1, replies: { PM: (n) => (n === 1 ? '@Designer: knows the code\n@Builder: knows the UI' : 'SAY: done') } }));
    await s.db.removeMember(s.conv.id, s.builder.id);
    await s.db.removeMember(s.conv.id, s.designer.id);
    await new TaskStore(s.db.sql).create('ws', { title: 'Nav', description: '', status: 'in_progress', assignee: null, priority: 'medium', branch: null, conversationId: s.conv.id });
    await s.post('how should the nav work?');
    await s.orch.whenIdle(s.conv.id);
    expect(s.prompts.PM[0]).toContain('Pick the agents who should take part');
    expect(s.started).toEqual(['PM', 'Designer', 'Builder', 'PM']);
    expect((await s.db.getConversation(s.conv.id))!.members.map((m) => m.name).sort()).toEqual(['Builder', 'Designer', 'PM']);
    expect((await s.texts())).toContain('@Designer and @Builder joined the channel, invited by PM.');
    expect(s.idle.at(-1)).toEqual([]);
  });
});

describe('stage 23: mode API', () => {
  async function app() {
    const db = (await openTestDb());
    const bus = new EventBus();
    const dataDir = mkdtempSync(join(tmpdir(), 'data-'));
    mkdirSync(join(dataDir, 'workspace'));
    const ws = (await db.createWorkspace({ name: 'Default', path: join(dataDir, 'workspace') }));
    await ensureAdmin(db);
    const a = db.createAgent({ name: 'A' });
    const b = db.createAgent({ name: 'B' });
    const dm = (await db.createConversation({ kind: 'direct', title: 'A' }));
    (await db.addMember(dm.id, a.id));
    const approvals = new ApprovalBroker({ db, bus });
    const run = async (): Promise<RunTurnResult> => ({ text: 'x', blocks: [], sessionId: null, costUsd: 0, error: null });
    const turns = new TurnCoordinator({ db, bus, run, dataDir, approvals });
    const orchestrator = new Orchestrator({ db, bus, turns, userName: 'Derek' });
    const importDir = join(dataDir, 'imports');
    mkdirSync(importDir);
    const profile = new ProfileStore(db, dataDir, () => 'derek');
    const hono = createApp({ db, bus, turns, orchestrator, approvals, dataDir, importDir, profile, engines: () => ({ codex: { available: false, version: null, authMode: null, models: [], reason: 'n/a' } }) });
    const call = (method: string, url: string, body?: unknown) =>
      hono.request(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { db, ws, a, b, dm, call };
  }

  it('switches a work channel to Discuss with a note and keeps an old discussion in Discuss', async () => {
    const s = await app();
    const legacy = await s.db.createConversation({ kind: 'group', title: 'x', workspaceId: s.ws.id, mode: 'discuss' });
    const talk = await s.db.getConversation(legacy.id);
    expect(talk).toMatchObject({ mode: 'discuss', discussRounds: 2, taskId: null, branch: null });
    expect((await s.call('PUT', `/api/conversations/${legacy.id}`, { mode: 'work' })).status).toBe(400);
    const work = await (await s.call('POST', '/api/conversations', { title: 'y', memberIds: [s.a.id], workspaceId: s.ws.id })).json();
    expect(work.mode).toBe('work');
    expect(work.taskId).toBeTruthy();
    const put = await s.call('PUT', `/api/conversations/${work.id}`, { mode: 'discuss', discussRounds: 3 });
    expect(put.status).toBe(200);
    expect(await put.json()).toMatchObject({ mode: 'discuss', discussRounds: 3 });
    expect((await s.db.listMessages(work.id)).map((m) => m.text)).toEqual(['Switched to Discuss mode.']);
    expect((await s.call('PUT', `/api/conversations/${work.id}`, { discussRounds: 6 })).status).toBe(400);
    expect((await s.call('PUT', `/api/conversations/${work.id}`, { mode: 'chat' })).status).toBe(400);
    expect((await s.call('PUT', `/api/conversations/${s.dm.id}`, { mode: 'discuss' })).status).toBe(400);
  });

});
