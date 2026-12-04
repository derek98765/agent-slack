import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Message, ServerEvent } from 'shared';
import { createApp } from '../src/app.ts';
import { openTestDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { Orchestrator } from '../src/orchestrator.ts';
import { ApprovalBroker } from '../src/permissions.ts';
import { ProfileStore } from '../src/profile.ts';
import { QuestionBroker } from '../src/questions.ts';
import type { RunTurnInput } from '../src/runner.ts';
import { TurnCoordinator } from '../src/turns.ts';

async function setup() {
  const db = await openTestDb();
  const bus = new EventBus();
  const events: ServerEvent[] = [];
  bus.subscribe((e) => events.push(e));
  const dataDir = mkdtempSync(join(tmpdir(), 'data-'));
  mkdirSync(join(dataDir, 'workspace'));
  const ws = await db.createWorkspace({ name: 'Default', path: join(dataDir, 'workspace') });
  await db.setSetting('selected_workspace_id', ws.id);
  const agent = db.createAgent({ name: 'Bot' });
  const dm = await db.createConversation({ kind: 'direct', title: 'Bot' });
  await db.addMember(dm.id, agent.id);
  const inputs: RunTurnInput[] = [];
  const run = async (i: RunTurnInput) => { inputs.push(i); return { text: 'ok', blocks: [{ type: 'text' as const, text: 'ok' }], sessionId: null, costUsd: 0, error: null }; };
  const approvals = new ApprovalBroker({ db, bus });
  const questions = new QuestionBroker({ db, bus });
  const profile = await new ProfileStore(db, dataDir, () => 'derek').load();
  const turns = new TurnCoordinator({ db, bus, run, dataDir, approvals, questions, userName: () => 'Derek', lateMinds: async () => null, mindsRecheckMs: [] });
  const orchestrator = new Orchestrator({ db, bus, turns });
  const app = createApp({ db, bus, turns, orchestrator, approvals, questions, dataDir, importDir: join(dataDir, 'none'), profile });
  const call = (method: string, url: string, body?: unknown) =>
    app.request(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const react = (id: string, reaction?: unknown) => call('PUT', `/api/messages/${id}/reaction`, { reaction });
  const say = (text: string) => db.insertMessage({ conversationId: dm.id, sender: 'agent', agentId: agent.id, text });
  const listed = async () => (await (await call('GET', `/api/conversations/${dm.id}/messages`)).json()) as Message[];
  return { db, events, call, react, say, listed, dm, inputs };
}

describe('liking a message', () => {
  it('saves one of the two with the message, tells open tabs, and takes it off again', async () => {
    const s = await setup();
    const m = await s.say('hello');
    expect((await s.react(m.id, 'like')).status).toBe(200);
    expect(s.events.at(-1)).toMatchObject({ type: 'message.updated', message: { id: m.id, text: 'hello', reaction: 'like' } });
    await s.react(m.id, 'dislike');
    expect((await s.listed()).map((x) => x.reaction)).toEqual(['dislike']);
    await s.react(m.id, null);
    expect((await s.listed()).map((x) => x.reaction)).toEqual([null]);
  });

  it('refuses anything else, an unknown message and an archived channel', async () => {
    const s = await setup();
    const m = await s.say('hello');
    for (const bad of ['love', '', undefined, 1]) expect((await s.react(m.id, bad)).status).toBe(400);
    expect((await s.react('nope', 'like')).status).toBe(404);
    const channel = await s.db.createConversation({ kind: 'group', title: 'old' });
    const old = await s.db.insertMessage({ conversationId: channel.id, sender: 'user', text: 'hi' });
    await s.db.sql.run("UPDATE conversations SET archived_at = 't' WHERE id = $1", [channel.id]);
    expect((await s.react(old.id, 'like')).status).toBe(409);
    expect((await s.db.getMessage(old.id))?.reaction).toBeNull();
  });

  it('changes nothing in what the agent is sent', async () => {
    const sent = async (reaction: 'like' | 'dislike' | null) => {
      const s = await setup();
      const m = await s.say('An earlier reply');
      if (reaction) await s.react(m.id, reaction);
      await s.call('POST', `/api/conversations/${s.dm.id}/messages`, { text: 'next' });
      for (let n = 0; n < 200 && !s.inputs.length; n++) await new Promise((r) => setTimeout(r, 10));
      return JSON.stringify(s.inputs[0].prompt);
    };
    const plain = await sent(null);
    expect(plain).toContain('An earlier reply');
    expect(await sent('like')).toBe(plain);
    expect(await sent('dislike')).toBe(plain);
  });
});
