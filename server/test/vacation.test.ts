import { describe, expect, it } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openTestDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { TurnCoordinator } from '../src/turns.ts';
import { Orchestrator } from '../src/orchestrator.ts';
import { parseAgentFile, serializeAgent } from '../src/agents.ts';
import type { RunTurnInput } from '../src/runner.ts';

/** A channel with Planner and Reviewer, and a DM with Planner; every turn replies "ok" and is recorded. */
async function setup() {
  const db = await openTestDb();
  const bus = new EventBus();
  const ran: string[] = [];
  const run = async (i: RunTurnInput) => {
    ran.push(i.agent.name);
    return { text: 'ok', blocks: [{ type: 'text' as const, text: 'ok' }], sessionId: 's-' + i.agent.id, costUsd: 0, error: null };
  };
  const a = db.createAgent({ name: 'Planner' });
  const b = db.createAgent({ name: 'Reviewer' });
  const conv = await db.createConversation({ kind: 'group', title: 'launch' });
  await db.addMember(conv.id, a.id); await db.addMember(conv.id, b.id);
  const dm = await db.createConversation({ kind: 'direct', title: 'Planner' });
  await db.addMember(dm.id, a.id);
  const turns = new TurnCoordinator({ db, bus, run, dataDir: mkdtempSync(join(tmpdir(), 'd-')) });
  const orch = new Orchestrator({ db, bus, turns, userName: 'Derek' });
  const post = async (conversationId: string, text: string) => {
    const message = await db.insertMessage({ conversationId, sender: 'user', text });
    orch.handleUserMessage((await db.getConversation(conversationId))!, message);
    await orch.whenIdle(conversationId);
  };
  return { db, a, b, conv, dm, orch, post, ran };
}

describe('agent on vacation', () => {
  it('keeps the status in AGENT.md only while on vacation', () => {
    const text = '---\nname: Planner\nstatus: vacation\n---\n';
    const agent = parseAgentFile('x', text);
    expect(agent.status).toBe('vacation');
    expect(serializeAgent(agent)).toContain('status: vacation');
    expect(serializeAgent({ ...agent, status: 'working' })).not.toContain('status:');
  });

  it('takes no turns in a DM or a channel, and says so once', async () => {
    const { db, a, conv, dm, post, ran } = await setup();
    db.updateAgent(a.id, { status: 'vacation' });
    await post(dm.id, 'hi');
    await post(conv.id, '@Planner and @Reviewer, thoughts?');
    expect(ran).toEqual(['Reviewer']);
    const notes = (await db.listMessages(dm.id)).filter((m) => m.sender === 'system').map((m) => m.text);
    expect(notes).toEqual([expect.stringContaining('Planner is on vacation')]);
    expect((await db.listMessages(conv.id)).filter((m) => m.text.includes('on vacation'))).toHaveLength(1);
  });

  it('replies again once back at work', async () => {
    const { db, a, dm, post, ran } = await setup();
    db.updateAgent(a.id, { status: 'vacation' });
    await post(dm.id, 'hi');
    db.updateAgent(a.id, { status: 'working' });
    await post(dm.id, 'hi again');
    expect(ran).toEqual(['Planner']);
  });
});
