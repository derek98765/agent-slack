import { describe, expect, it } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { TurnCoordinator } from '../src/turns.ts';
import { createApp } from '../src/app.ts';
import type { RunTurnInput, RunTurnResult } from '../src/runner.ts';
import type { ServerEvent } from 'shared';

function setup(runImpl?: (i: RunTurnInput) => Promise<RunTurnResult>) {
  const db = openDb(':memory:');
  const bus = new EventBus();
  const events: ServerEvent[] = [];
  bus.subscribe((e) => events.push(e));
  const agent = db.createAgent({ name: 'Bot', workingDir: '/tmp/w' });
  const conv = db.createConversation({ kind: 'direct', title: 'Bot' });
  db.addMember(conv.id, agent.id);
  const run = runImpl ?? (async (i: RunTurnInput) => {
    i.onEvent({ type: 'delta', text: 'hi' });
    i.onEvent({ type: 'block', block: { type: 'text', text: 'hi' } });
    return { text: 'hi', blocks: [{ type: 'text', text: 'hi' }], sessionId: 'sess-1', costUsd: 0.01, error: null };
  });
  const turns = new TurnCoordinator({ db, bus, run, dataDir: mkdtempSync(join(tmpdir(), 'data-')) });
  const app = createApp({ db, bus, turns });
  return { db, bus, events, agent, conv, app, turns };
}

const flush = () => new Promise((r) => setTimeout(r, 10));

describe('REST', () => {
  it('lists conversations with members and agents', async () => {
    const { app, agent } = setup();
    const res = await app.request('/api/conversations');
    const body = await res.json();
    expect(body[0].members[0].id).toBe(agent.id);
    const agents = await (await app.request('/api/agents')).json();
    expect(agents).toHaveLength(1);
  });

  it('posts a message, runs a turn, persists the reply and session', async () => {
    const { app, conv, db, events, agent } = setup();
    const res = await app.request(`/api/conversations/${conv.id}/messages`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'hello' }),
    });
    expect(res.status).toBe(201);
    await flush();
    const msgs = db.listMessages(conv.id);
    expect(msgs.map((m) => [m.sender, m.text])).toEqual([['user', 'hello'], ['agent', 'hi']]);
    expect(db.getSession(conv.id, agent.id)?.claudeSessionId).toBe('sess-1');
    expect(events.map((e) => e.type)).toEqual(['message.created', 'turn.started', 'turn.delta', 'turn.block', 'turn.done']);
    const list = await (await app.request(`/api/conversations/${conv.id}/messages`)).json();
    expect(list).toHaveLength(2);
  });

  it('rejects blank messages with 400', async () => {
    const { app, conv, db } = setup();
    const res = await app.request(`/api/conversations/${conv.id}/messages`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: '   ' }),
    });
    expect(res.status).toBe(400);
    expect(db.listMessages(conv.id)).toEqual([]);
  });

  it('rejects a second message while a turn is running with 409', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const { app, conv } = setup(async () => {
      await gate;
      return { text: 'late', blocks: [], sessionId: 's', costUsd: 0, error: null };
    });
    const post = () => app.request(`/api/conversations/${conv.id}/messages`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'x' }),
    });
    expect((await post()).status).toBe(201);
    expect((await post()).status).toBe(409);
    release();
    await flush();
    expect((await post()).status).toBe(201);
  });

  it('persists an error turn as a system message and emits turn.error', async () => {
    const { app, conv, db, events } = setup(async () => ({ text: '', blocks: [], sessionId: 's2', costUsd: 0, error: 'error_max_turns' }));
    await app.request(`/api/conversations/${conv.id}/messages`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'x' }),
    });
    await flush();
    const msgs = db.listMessages(conv.id);
    expect(msgs.at(-1)?.sender).toBe('system');
    expect(msgs.at(-1)?.text).toContain('error_max_turns');
    expect(events.some((e) => e.type === 'turn.error')).toBe(true);
  });

  it('stores per-turn cost as the delta of the SDK cumulative total', async () => {
    let call = 0;
    const { app, conv, db, agent } = setup(async (i) => {
      call += 1;
      // The SDK reports a running total for a resumed session: 0.3 after turn 1, 0.5 after turn 2.
      return { text: `t${call}`, blocks: [{ type: 'text', text: `t${call}` }], sessionId: 'sess', costUsd: i.sessionId ? 0.5 : 0.3, error: null };
    });
    const post = () => app.request(`/api/conversations/${conv.id}/messages`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'x' }),
    });
    await post(); await flush();
    await post(); await flush();
    const agentMsgs = db.listMessages(conv.id).filter((m) => m.sender === 'agent');
    expect(agentMsgs.map((m) => m.costUsd)).toEqual([0.3, expect.closeTo(0.2, 5)]);
    expect(db.getSession(conv.id, agent.id)?.costUsd).toBeCloseTo(0.5);
  });

  it('searches messages', async () => {
    const { app, conv, db } = setup();
    db.insertMessage({ conversationId: conv.id, sender: 'user', text: 'purple elephants' });
    const body = await (await app.request('/api/search?q=purple')).json();
    expect(body).toHaveLength(1);
  });
});
