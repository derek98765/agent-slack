import { describe, expect, it } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openTestDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { TurnCoordinator } from '../src/turns.ts';
import { Orchestrator } from '../src/orchestrator.ts';
import { ApprovalBroker } from '../src/permissions.ts';
import type { RunTurnInput, RunTurnResult } from '../src/runner.ts';
import { makeAdmin } from './helpers.ts';

/** A channel with Builder, Tester and a PM. Each turn waits until released (or stopped); `replies` gives its text. */
async function setup(replies: Record<string, (n: number) => string> = {}) {
  const db = (await openTestDb());
  const bus = new EventBus();
  const builder = db.createAgent({ name: 'Builder' });
  const tester = db.createAgent({ name: 'Tester' });
  const pm = db.createAgent({ name: 'PM' });
  const conv = (await db.createConversation({ kind: 'group', title: 'build' }));
  for (const a of [builder, tester, pm]) (await db.addMember(conv.id, a.id));
  await makeAdmin(db, pm.id);
  const started: string[] = [];
  const prompts: Record<string, string[]> = {};
  const waiting: Record<string, (() => void)[]> = {};
  const counts: Record<string, number> = {};
  const run = async (i: RunTurnInput): Promise<RunTurnResult> => {
    const name = i.agent.name;
    started.push(name);
    (prompts[name] ??= []).push(i.prompt);
    counts[name] = (counts[name] ?? 0) + 1;
    const n = counts[name];
    await new Promise<void>((r) => {
      const list = (waiting[name] ??= []);
      list.push(r);
      // A stopped turn ends at once and leaves the queue, so release() reaches the next one.
      i.signal?.addEventListener('abort', () => { list.splice(list.indexOf(r), 1); r(); }, { once: true });
    });
    const text = replies[name]?.(n) ?? `${name} done`;
    return { text, blocks: [{ type: 'text', text }], sessionId: `s-${i.agent.id}`, costUsd: 0, error: null };
  };
  const approvals = new ApprovalBroker({ db, bus });
  const turns = new TurnCoordinator({ db, bus, run, dataDir: mkdtempSync(join(tmpdir(), 'd-')), approvals });
  const orch = new Orchestrator({ db, bus, turns, userName: 'Derek' });
  const post = async (text: string) => orch.handleUserMessage((await db.getConversation(conv.id))!, (await db.insertMessage({ conversationId: conv.id, sender: 'user', text })));
  const release = (name: string) => { waiting[name]?.shift()?.(); };
  const tick = () => new Promise((r) => setTimeout(r, 10));
  return { db, conv, builder, tester, pm, orch, turns, approvals, post, release, tick, started, prompts };
}

describe('stage 22: stop one agent', () => {
  it('stops one running agent while the other keeps working, and its reply starts no one', async () => {
    const s = (await setup({ Builder: () => 'half done, @Tester please check' }));
    await s.post('@Builder and @Tester go');
    await s.tick();
    expect(s.started).toEqual(['Builder', 'Tester']);
    (await s.orch.stopAgent(s.conv.id, s.builder.id));
    await s.tick();
    expect(s.turns.isAgentBusyIn(s.conv.id, s.builder.id)).toBe(false);
    expect(s.turns.isAgentBusyIn(s.conv.id, s.tester.id)).toBe(true);
    s.release('Tester');
    await s.orch.whenIdle(s.conv.id);
    const texts = (await s.db.listMessages(s.conv.id)).map((m) => m.text);
    expect(texts).toContain('Builder was stopped.');
    expect(texts).toContain('half done, @Tester please check'); // the partial reply is kept
    expect(texts).toContain('Tester done');
    expect(s.started).toEqual(['Builder', 'Tester']); // Builder's @Tester didn't chain
  });

  it('takes a queued agent out of the waiting waves; later steps and the PM follow-up still run', async () => {
    const s = (await setup({ PM: (n) => (n === 1 ? '@Builder: build it\nTHEN\n@Tester: test it' : 'SAY: wrapped up') }));
    await s.post('ship the feature');
    await s.tick();
    s.release('PM');
    await s.tick();
    expect(s.orch.queued(s.conv.id)).toEqual([[s.tester.id], [s.pm.id]]);
    (await s.orch.stopAgent(s.conv.id, s.tester.id));
    expect(s.orch.queued(s.conv.id)).toEqual([[s.pm.id]]); // the emptied wave is dropped
    s.release('Builder');
    await s.tick();
    s.release('PM');
    await s.orch.whenIdle(s.conv.id);
    expect(s.started).toEqual(['PM', 'Builder', 'PM']);
    // The PM hears it, and is told not to re-assign a stopped agent.
    expect(s.prompts.PM.at(-1)).toContain('[System]: Tester was stopped.');
    expect(s.prompts.PM.at(-1)).toContain('stopped that agent on purpose');
  });

  it('a stopped agent in an earlier step doesn\'t cancel the next step, and the PM hears it was stopped', async () => {
    const s = (await setup({ PM: (n) => (n === 1 ? '@Builder: build it\nTHEN\n@Tester: test it' : 'SAY: The build was stopped.') }));
    await s.post('ship the feature');
    await s.tick();
    s.release('PM');
    await s.tick();
    (await s.orch.stopAgent(s.conv.id, s.builder.id));
    await s.tick();
    expect(s.started).toEqual(['PM', 'Builder', 'Tester']);
    s.release('Tester');
    await s.tick();
    s.release('PM');
    await s.orch.whenIdle(s.conv.id);
    expect(s.prompts.PM.at(-1)).toContain('[System]: Builder was stopped.');
  });

  it('keeps a stopped agent stopped for the round: another agent\'s @mention doesn\'t start it, the user\'s next message can', async () => {
    const s = (await setup({ Builder: () => 'built it. @Tester: test it' }));
    await s.post('@Builder and @Tester go');
    await s.tick();
    (await s.orch.stopAgent(s.conv.id, s.tester.id));
    await s.tick();
    s.release('Builder');
    await s.orch.whenIdle(s.conv.id);
    expect(s.started).toEqual(['Builder', 'Tester']);
    await s.post('@Tester now please');
    await s.tick();
    expect(s.started).toEqual(['Builder', 'Tester', 'Tester']);
    s.release('Tester');
    await s.orch.whenIdle(s.conv.id);
  });

  it('stopping the orchestrator stops the whole round', async () => {
    const s = (await setup({ PM: () => '@Builder: build it\nTHEN\n@Tester: test it' }));
    await s.post('ship the feature');
    await s.tick();
    s.release('PM');
    await s.tick();
    (await s.orch.stopAgent(s.conv.id, s.pm.id));
    await s.orch.whenIdle(s.conv.id);
    expect(s.started).toEqual(['PM', 'Builder']);
    expect(s.orch.queued(s.conv.id)).toEqual([]);
    expect((await s.db.listMessages(s.conv.id)).map((m) => m.text)).toContain('Builder was stopped.');
  });

  it('denies only the stopped agent\'s approvals', async () => {
    const s = (await setup());
    const a = s.approvals.request({ conversationId: s.conv.id, agentId: s.builder.id, toolName: 'Bash', input: { command: 'rm x' } });
    void s.approvals.request({ conversationId: s.conv.id, agentId: s.tester.id, toolName: 'Bash', input: { command: 'rm y' } });
    (await s.approvals.denyAll(s.conv.id, s.builder.id));
    expect((await s.approvals.pending(s.conv.id)).map((p) => p.agentId)).toEqual([s.tester.id]);
    return expect(a).resolves.toBe('denied');
  });
});
