import { describe, expect, it, vi } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { openTestDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { TurnCoordinator } from '../src/turns.ts';
import { Orchestrator } from '../src/orchestrator.ts';
import { taskReminder } from '../src/prompt.ts';
import { ApprovalBroker } from '../src/permissions.ts';
import { createApp } from '../src/app.ts';
import { isLocalOrigin } from '../src/origin.ts';
import { readMemory } from '../src/memory.ts';
import type { RunTurnInput, RunTurnResult } from '../src/runner.ts';
import { ensureAdmin } from '../src/admin.ts';
import { ProfileStore } from '../src/profile.ts';
import { tempRepo } from './helpers.ts';
import { MUSE_MODELS, firstChatClosing, firstChatTeamOffer, firstChatWorkPrompt, type EnginesInfo, type ServerEvent } from 'shared';

/** A real 1×1 PNG: uploads are decoded and re-encoded as WebP, so fake bytes are refused. */
const TINY_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

async function setup(runImpl?: (i: RunTurnInput) => Promise<RunTurnResult>, muse?: EnginesInfo['muse']) {
  const db = (await openTestDb());
  const bus = new EventBus();
  const events: ServerEvent[] = [];
  bus.subscribe((e) => events.push(e));
  const agent = db.createAgent({ name: 'Bot' });
  const conv = (await db.createConversation({ kind: 'direct', title: 'Bot' }));
  (await db.addMember(conv.id, agent.id));
  const run = runImpl ?? (async (i: RunTurnInput) => {
    i.onEvent({ type: 'delta', text: 'hi' });
    i.onEvent({ type: 'block', block: { type: 'text', text: 'hi' } });
    return { text: 'hi', blocks: [{ type: 'text', text: 'hi' }], sessionId: 'sess-1', costUsd: 0.01, error: null };
  });
  const dataDir = mkdtempSync(join(tmpdir(), 'data-'));
  // A plain (non-git) workspace, like the migrated Default one: channels need a workspace, and the DM is in it, like a
  // DM from before stage 47.
  mkdirSync(join(dataDir, 'workspace'));
  const ws = (await db.createWorkspace({ name: 'Default', path: join(dataDir, 'workspace') }));
  (await db.setSetting('selected_workspace_id', ws.id));
  (await db.updateConversation(conv.id, { workspaceId: ws.id }));
  const approvals = new ApprovalBroker({ db, bus });
  // Wired like index.ts: the user's name comes from the profile.
  const profile = await new ProfileStore(db, dataDir, () => 'derek').load();
  const turns = new TurnCoordinator({ db, bus, run, dataDir, approvals, userName: () => profile.get().displayName });
  const orchestrator = new Orchestrator({ db, bus, turns });
  const importDir = join(dataDir, 'claude-agents');
  mkdirSync(importDir);
  const codexOk = { codex: { available: true, version: '0.144.1', authMode: 'chatgpt', models: [{ id: 'gpt-5.5', label: 'GPT-5.5' }], reason: null } };
  const app = createApp({ db, bus, turns, orchestrator, approvals, dataDir, importDir, profile, engines: () => ({ ...codexOk, muse }) });
  const call = (method: string, url: string, body?: unknown) =>
    app.request(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { db, bus, events, agent, conv, ws, app, turns, orchestrator, approvals, dataDir, importDir, call };
}

const flush = () => new Promise((r) => setTimeout(r, 10));

describe('first chat', () => {
  it('saves the name sent in chat and lets the user keep chatting without accepting the suggested team', async () => {
    const prompts: string[] = [];
    const { call, db, agent, conv, events } = await setup(async (input) => {
      prompts.push(input.prompt);
      return { text: 'I can help.', blocks: [], sessionId: 's', costUsd: 0, error: null };
    });
    await db.setSetting('admin_id', agent.id);
    await db.loadAdmin();
    await db.setSetting('seeded', '1');
    await db.setSetting('guided_setup_step', 'name');
    const url = `/api/conversations/${conv.id}/messages`;

    expect((await call('POST', url, { text: 'My name is @Avery' })).status).toBe(400);
    expect(await db.listMessages(conv.id)).toEqual([]);
    expect((await call('POST', url, { text: 'My name is Avery J. Lee' })).status).toBe(201);
    expect(events.filter((event) => event.type === 'message.created')).toMatchObject([
      { message: { sender: 'user' } },
      { message: { sender: 'agent' }, typingMs: 2_000 },
    ]);
    expect(await (await call('GET', '/api/profile')).json()).toEqual({ displayName: 'Avery J. Lee', avatar: 'tpl:initials' });
    expect((await db.listMessages(conv.id)).map(({ sender, text }) => [sender, text])).toEqual([
      ['user', 'My name is Avery J. Lee'],
      ['agent', firstChatWorkPrompt('Avery J. Lee')],
    ]);
    expect(await (await call('GET', '/api/setup')).json()).toMatchObject({ guidedStep: 'work' });
    expect(prompts).toEqual([]);

    expect((await call('POST', url, { text: 'Help me outline a talk' })).status).toBe(201);
    expect(await (await call('GET', '/api/setup')).json()).toMatchObject({ guidedStep: 'work' });
    expect(db.listAgents()).toHaveLength(1);
    await vi.waitFor(() => expect(prompts[0]).toContain('Help me outline a talk'));
  });

  it('takes typed work and team answers like the cards, then leaves the Manager chat to ordinary chat', async () => {
    const prompts: string[] = [];
    const { call, db, agent, conv } = await setup(async (input) => {
      prompts.push(input.prompt);
      return { text: 'I can help.', blocks: [], sessionId: 's', costUsd: 0, error: null };
    });
    await db.setSetting('admin_id', agent.id);
    await db.loadAdmin();
    await db.setSetting('seeded', '1');
    await db.setSetting('guided_setup_step', 'work');
    const url = `/api/conversations/${conv.id}/messages`;
    const texts = async () => (await db.listMessages(conv.id)).map(({ text }) => text);

    expect((await call('POST', url, { text: 'what is this app?' })).status).toBe(201);
    await vi.waitFor(() => expect(prompts[0]).toContain('asking what the user mostly works on'));
    await vi.waitFor(async () => expect(await texts()).toContain('I can help.'));
    expect(await (await call('GET', '/api/setup')).json()).toMatchObject({ guidedStep: 'work' });

    expect((await call('POST', url, { text: 'websites' })).status).toBe(201);
    expect((await texts()).slice(-2)).toEqual(['websites', firstChatTeamOffer(['Design Engineer', 'Visual Designer', 'Bug Fixer', 'QA Reviewer'])]);
    expect(await (await call('GET', '/api/setup')).json()).toMatchObject({ guidedStep: 'team' });
    expect(prompts).toHaveLength(1);

    expect((await call('POST', url, { text: 'what does a QA reviewer do?' })).status).toBe(201);
    await vi.waitFor(() => expect(prompts[1]).toContain('these agents to the user’s team: Design Engineer, Visual Designer, Bug Fixer, QA Reviewer.'));
    await vi.waitFor(async () => expect((await texts()).filter((text) => text === 'I can help.')).toHaveLength(2));

    expect((await call('POST', url, { text: 'add the design engineer' })).status).toBe(201);
    expect(db.listAgents().map(({ name }) => name)).toContain('Design Engineer');
    expect((await texts()).slice(-3)).toEqual(['add the design engineer', ...firstChatClosing(true, [])]);
    expect(await (await call('GET', '/api/setup')).json()).toMatchObject({ guidedStep: null });

    expect((await call('POST', url, { text: 'what is a project?' })).status).toBe(201);
    await vi.waitFor(() => expect(prompts[2]).toContain('what is a project?'));
    expect(prompts[2]).not.toContain('The app is showing');
  });

  it('keeps the suggested team optional when the Manager chat moves into a project', async () => {
    const { call, db, agent, conv, ws } = await setup();
    await db.setSetting('admin_id', agent.id);
    await db.loadAdmin();
    await db.setSetting('seeded', '1');
    await db.setSetting('guided_setup_step', 'team');
    await db.updateConversation(conv.id, { workspaceId: null });
    expect(await (await call('GET', '/api/setup')).json()).toMatchObject({ guidedStep: 'team' });

    expect((await call('PUT', `/api/conversations/${conv.id}`, { workspaceId: ws.id })).status).toBe(200);
    expect((await db.getConversation(conv.id))?.workspaceId).toBe(ws.id);
    expect(await (await call('GET', '/api/setup')).json()).toMatchObject({ guidedStep: 'team' });
    expect(db.listAgents()).toHaveLength(1);

    await db.setSetting('guided_setup_step', 'task');
    await db.updateConversation(conv.id, { workspaceId: null });
    expect((await call('PUT', `/api/conversations/${conv.id}`, { workspaceId: ws.id })).status).toBe(200);
    expect(await (await call('GET', '/api/setup')).json()).toMatchObject({ guidedStep: null });
  });
});

describe('REST', () => {
  it('lists conversations with members and agents', async () => {
    const { app, agent } = (await setup());
    const res = await app.request('/api/conversations');
    const body = await res.json();
    expect(body[0].members[0].id).toBe(agent.id);
    const agents = await (await app.request('/api/agents')).json();
    expect(agents).toHaveLength(1);
  });

  it('posts a message, runs a turn, persists the reply and session', async () => {
    const { ws, app, conv, db, events, agent } = (await setup());
    const res = await app.request(`/api/conversations/${conv.id}/messages`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'hello' }),
    });
    expect(res.status).toBe(201);
    await flush();
    const msgs = (await db.listMessages(conv.id));
    expect(msgs.map((m) => [m.sender, m.text])).toEqual([['user', 'hello'], ['agent', 'hi']]);
    expect((await db.getSession(conv.id, agent.id, ws.id))?.claudeSessionId).toBe('sess-1');
    // The wave waits in the queue (queue.changed), then leaves it as it starts.
    expect(events.map((e) => e.type)).toEqual(['message.created', 'queue.changed', 'queue.changed', 'turn.started', 'turn.delta', 'turn.block', 'turn.done', 'activity.created']);
    const list = await (await app.request(`/api/conversations/${conv.id}/messages`)).json();
    expect(list).toHaveLength(2);
  });

  it('saves pasted images, references them in the text the agent gets, and serves them back', async () => {
    const prompts: RunTurnInput[] = [];
    const { app, conv, db, dataDir } = (await setup(async (i) => { prompts.push(i); return { text: 'ok', blocks: [], sessionId: 's', costUsd: 0, error: null }; }));
    // A 3000×1000 PNG: saved as WebP, scaled to fit 2048px.
    const big = await sharp({ create: { width: 3000, height: 1000, channels: 3, background: '#c33' } }).png().toBuffer();
    const png = `data:image/png;base64,${big.toString('base64')}`;
    const res = await app.request(`/api/conversations/${conv.id}/messages`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: '', images: [png] }),
    });
    expect(res.status).toBe(201);
    await flush();
    const text = (await db.listMessages(conv.id))[0].text;
    const m = /^\[Attached image: (.+\/uploads\/([0-9a-f-]+\.webp))\]$/.exec(text);
    expect(m?.[1].startsWith(dataDir)).toBe(true);
    expect(prompts[0].prompt).toContain(m![1]);
    expect(prompts[0].uploadsDir).toBe(join(dataDir, 'uploads'));
    const img = await app.request(`/api/uploads/${m![2]}`);
    expect(img.headers.get('content-type')).toBe('image/webp');
    expect(await sharp(Buffer.from(await img.arrayBuffer())).metadata()).toMatchObject({ format: 'webp', width: 2048, height: 683 });
    expect((await app.request('/api/uploads/..%2Fapp.db')).status).toBe(404);
  });

  it('rejects blank messages with 400', async () => {
    const { app, conv, db } = (await setup());
    const res = await app.request(`/api/conversations/${conv.id}/messages`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: '   ' }),
    });
    expect(res.status).toBe(400);
    expect((await db.listMessages(conv.id))).toEqual([]);
  });

  it('stamps each block with when it arrived, in the live event and the saved reply', async () => {
    const { app, conv, db, events } = (await setup(async (i) => {
      const block = { type: 'text' as const, text: 'hi' };
      i.onEvent({ type: 'block', block }); // runners store the same object they send
      return { text: 'hi', blocks: [block], sessionId: 's', costUsd: 0, error: null };
    }));
    await app.request(`/api/conversations/${conv.id}/messages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'x' }) });
    for (let k = 0; k < 3; k++) await flush();
    const sent = events.find((e) => e.type === 'turn.block') as { block: { at?: string } };
    expect(sent.block.at).toMatch(/^\d{4}-/);
    expect((await db.listMessages(conv.id)).find((m) => m.sender === 'agent')?.blocks[0].at).toBe(sent.block.at);
  });

  it('queues a second DM message while a turn is running, and dates each reply by when its turn started', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const prompts: string[] = [];
    const { app, conv, db, events } = (await setup(async (i) => {
      prompts.push(i.prompt);
      if (prompts.length === 1) await gate;
      return { text: `re ${i.prompt}`, blocks: [{ type: 'text', text: `re ${i.prompt}` }], sessionId: 's', costUsd: 0, error: null };
    }));
    const post = (text: string) => app.request(`/api/conversations/${conv.id}/messages`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }),
    });
    expect((await post('one')).status).toBe(201);
    await flush();
    expect((await post('two')).status).toBe(201); // sent while "one" is still being answered
    release();
    for (let k = 0; k < 5; k++) await flush();
    expect(prompts).toEqual(['one', 'two'].map((text) => `${taskReminder(false)}\n\n${text}`));
    const started = events.filter((e) => e.type === 'turn.started').map((e) => (e as { startedAt?: string }).startedAt);
    const replies = (await db.listMessages(conv.id)).filter((m) => m.sender === 'agent');
    expect(replies.map((m) => m.createdAt)).toEqual(started);
    const two = (await db.listMessages(conv.id)).find((m) => m.text === 'two')!;
    expect(Date.parse(replies[0].createdAt)).toBeLessThanOrEqual(Date.parse(two.createdAt)); // shows above "two"
  });

  it('persists an error turn as a system message and emits turn.error', async () => {
    const { app, conv, db, events } = (await setup(async () => ({ text: '', blocks: [], sessionId: 's2', costUsd: 0, error: 'error_max_turns' })));
    await app.request(`/api/conversations/${conv.id}/messages`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'x' }),
    });
    await flush();
    const msgs = (await db.listMessages(conv.id));
    expect(msgs.at(-1)?.sender).toBe('system');
    expect(msgs.at(-1)?.text).toContain('error_max_turns');
    expect(events.some((e) => e.type === 'turn.error')).toBe(true);
  });

  it('stores per-turn cost as the delta of the SDK cumulative total', async () => {
    let call = 0;
    const { ws, app, conv, db, agent } = (await setup(async (i) => {
      call += 1;
      // The SDK reports a running total for a resumed session: 0.3 after turn 1, 0.5 after turn 2.
      return { text: `t${call}`, blocks: [{ type: 'text', text: `t${call}` }], sessionId: 'sess', costUsd: i.sessionId ? 0.5 : 0.3, error: null };
    }));
    const post = () => app.request(`/api/conversations/${conv.id}/messages`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'x' }),
    });
    await post(); await flush();
    await post(); await flush();
    const agentMsgs = (await db.listMessages(conv.id)).filter((m) => m.sender === 'agent');
    expect(agentMsgs.map((m) => m.costUsd)).toEqual([0.3, expect.closeTo(0.2, 5)]);
    expect((await db.getSession(conv.id, agent.id, ws.id))?.costUsd).toBeCloseTo(0.5);
  });

  it('returns a saved reply estimate without adding it to conversation spending', async () => {
    const { call, conv, db, events } = await setup(async () => ({
      text: 'Done', blocks: [{ type: 'text', text: 'Done' }], sessionId: 'codex:t-1', costUsd: null, estimatedCostUsd: 0.006, error: null,
    }));
    await call('POST', `/api/conversations/${conv.id}/messages`, { text: 'Go' });
    await flush();
    const reply = (await db.listMessages(conv.id)).find((message) => message.sender === 'agent');
    expect(reply).toMatchObject({ costUsd: null, estimatedCostUsd: 0.006 });
    expect(events.find((event) => event.type === 'turn.done')).toMatchObject({ message: { estimatedCostUsd: 0.006 } });
    expect(await db.spend([conv.id])).toEqual({ costUsd: 0, estimatedUsd: 0.006 });
  });

  it('rejects POSTs that are not application/json with 415', async () => {
    const { app, conv, db } = (await setup());
    const res = await app.request(`/api/conversations/${conv.id}/messages`, {
      method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify({ text: 'x' }),
    });
    expect(res.status).toBe(415);
    expect((await db.listMessages(conv.id))).toEqual([]);
  });

  it('rejects requests from a non-local Origin with 403', async () => {
    const { app, conv } = (await setup());
    const res = await app.request(`/api/conversations/${conv.id}/messages`, {
      method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://evil.example' }, body: JSON.stringify({ text: 'x' }),
    });
    expect(res.status).toBe(403);
    const ok = await app.request('/api/agents', { headers: { origin: 'http://localhost:5173' } });
    expect(ok.status).toBe(200);
  });

  it('isLocalOrigin accepts localhost/127.0.0.1 on any port and no origin, rejects others', async () => {
    expect(isLocalOrigin(undefined)).toBe(true);
    expect(isLocalOrigin('http://localhost:5173')).toBe(true);
    expect(isLocalOrigin('http://127.0.0.1:3001')).toBe(true);
    expect(isLocalOrigin('http://evil.example')).toBe(false);
    expect(isLocalOrigin('http://localhost.evil.example')).toBe(false);
    expect(isLocalOrigin('garbage')).toBe(false);
  });

  it('retries once as a fresh session when the stored session no longer exists', async () => {
    const seen: (string | null)[] = [];
    const { ws, app, conv, db, agent } = (await setup(async (i) => {
      seen.push(i.sessionId);
      if (i.sessionId === 'stale') return { text: '', blocks: [], sessionId: 'stale', costUsd: 0, error: 'No conversation found with session ID: stale', sessionNotFound: true };
      return { text: 'fresh', blocks: [{ type: 'text', text: 'fresh' }], sessionId: 'sess-new', costUsd: 0.1, error: null };
    }));
    (await db.upsertSession({ conversationId: conv.id, agentId: agent.id, workspaceId: ws.id, claudeSessionId: 'stale', costUsd: 9 }));
    await app.request(`/api/conversations/${conv.id}/messages`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'x' }),
    });
    await flush();
    expect(seen).toEqual(['stale', null]);
    const msgs = (await db.listMessages(conv.id));
    expect(msgs.map((m) => m.sender)).toEqual(['user', 'agent']);
    expect(msgs[1].costUsd).toBeCloseTo(0.1);
    expect((await db.getSession(conv.id, agent.id, ws.id))?.claudeSessionId).toBe('sess-new');
  });

  it('does not wipe the stored session id when a turn fails without one', async () => {
    const { ws, app, conv, db, agent } = (await setup(async () => ({ text: '', blocks: [], sessionId: null, costUsd: 0, error: 'boom' })));
    (await db.upsertSession({ conversationId: conv.id, agentId: agent.id, workspaceId: ws.id, claudeSessionId: 'keep', costUsd: 1 }));
    await app.request(`/api/conversations/${conv.id}/messages`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'x' }),
    });
    await flush();
    expect((await db.getSession(conv.id, agent.id, ws.id))).toMatchObject({ claudeSessionId: 'keep', costUsd: 1 });
  });

  it('recoverOrphanedTurns posts a system note where a user message never got a reply', async () => {
    const { db, turns, conv, events } = (await setup());
    (await db.insertMessage({ conversationId: conv.id, sender: 'user', text: 'hello?' }));
    (await turns.recoverOrphanedTurns());
    const msgs = (await db.listMessages(conv.id));
    expect(msgs.at(-1)?.sender).toBe('system');
    expect(msgs.at(-1)?.text).toMatch(/restart/i);
    expect(events.at(-1)?.type).toBe('message.created');
    (await turns.recoverOrphanedTurns());
    expect((await db.listMessages(conv.id))).toHaveLength(2);
  });

  it('creates an agent with its direct conversation', async () => {
    const { call, db } = (await setup());
    const res = await call('POST', '/api/agents', { name: 'Planner', avatar: '🗺️', persona: 'plans', maxBudgetUsd: 1 });
    expect(res.status).toBe(201);
    const { agent, conversation } = await res.json();
    expect(agent).toMatchObject({ name: 'Planner', slug: 'planner', maxBudgetUsd: 1 });
    expect(conversation).toMatchObject({ kind: 'direct', title: 'Planner' });
    expect((await db.getConversation(conversation.id))?.members[0].id).toBe(agent.id);
  });

  it('rejects a missing or blank name with 400', async () => {
    const { call } = (await setup());
    expect((await call('POST', '/api/agents', { avatar: 'x' })).status).toBe(400);
    expect((await call('POST', '/api/agents', { name: 'P', portrait: '../secret.png' })).status).toBe(400);
    const styled = await (await call('POST', '/api/agents', { name: 'Styled', avatar: 'portrait', portrait: 'hero.webp' })).json();
    expect(styled.agent).toMatchObject({ avatar: 'portrait', portrait: 'hero.webp' });
    // A dropped-in portrait file's name can have spaces (e.g. a screenshot's default name); that must still work.
    const spaced = await (await call('POST', '/api/agents', { name: 'Spaced', avatar: 'portrait', portrait: 'mark-zuckerberg.webp' })).json();
    expect(spaced.agent).toMatchObject({ avatar: 'portrait', portrait: 'mark-zuckerberg.webp' });
    expect((await call('POST', '/api/agents', { name: '   ' })).status).toBe(400);
  });

  it('updates an agent and the next turn uses the new persona', async () => {
    const personas: string[] = [];
    const { call, agent, conv } = (await setup(async (i) => {
      personas.push(i.agent.persona);
      return { text: 'ok', blocks: [{ type: 'text', text: 'ok' }], sessionId: 's', costUsd: 0, error: null };
    }));
    const res = await call('PUT', `/api/agents/${agent.id}`, { persona: 'be grumpy', name: 'Grump' });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ persona: 'be grumpy', slug: 'grump' });
    expect((await call('PUT', '/api/agents/nope', { persona: 'x' })).status).toBe(404);
    await call('POST', `/api/conversations/${conv.id}/messages`, { text: 'hi' });
    await flush();
    expect(personas).toEqual(['be grumpy']);
  });

  it('renaming an agent renames its direct conversation', async () => {
    const { call, agent, conv } = (await setup());
    await call('PUT', `/api/agents/${agent.id}`, { name: 'Renamed' });
    const convs = await (await call('GET', '/api/conversations')).json();
    expect(convs.find((c: { id: string }) => c.id === conv.id).title).toBe('Renamed');
  });

  it('deletes an agent and its conversation, but refuses while a turn is running', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const { call, agent, conv, db } = (await setup(async () => { await gate; return { text: 'x', blocks: [], sessionId: 's', costUsd: 0, error: null }; }));
    await call('POST', `/api/conversations/${conv.id}/messages`, { text: 'hi' });
    expect((await call('DELETE', `/api/agents/${agent.id}`)).status).toBe(409);
    release();
    await flush();
    expect((await call('DELETE', `/api/agents/${agent.id}`)).status).toBe(204);
    expect(db.getAgent(agent.id)).toBeNull();
    expect((await db.listConversations())).toEqual([]);
    expect((await call('DELETE', `/api/agents/${agent.id}`)).status).toBe(404);
  });

  it('reads and writes MEMORY.md, including empty content', async () => {
    const { call, agent, turns } = (await setup());
    expect(await (await call('GET', `/api/agents/${agent.id}/memory`)).json()).toMatchObject({ text: '' });
    const put = await call('PUT', `/api/agents/${agent.id}/memory`, { text: '- likes tabs' });
    expect(await put.json()).toMatchObject({ text: '- likes tabs' });
    expect(readMemory(turns.agentMemoryDir(agent.id))).toBe('- likes tabs');
    await call('PUT', `/api/agents/${agent.id}/memory`, { text: '' });
    expect(await (await call('GET', `/api/agents/${agent.id}/memory`)).json()).toMatchObject({ text: '' });
    expect((await call('PUT', `/api/agents/${agent.id}/memory`, { text: 5 })).status).toBe(400);
  });

  it('refuses a memory save whose loaded text is out of date (the agent wrote meanwhile)', async () => {
    const { call, agent } = (await setup());
    await call('PUT', `/api/agents/${agent.id}/memory`, { text: 'agent note' });
    const stale = await call('PUT', `/api/agents/${agent.id}/memory`, { text: 'mine', base: '' });
    expect(stale.status).toBe(409);
    expect(await stale.json()).toEqual({ error: 'changed', text: 'agent note' });
    expect((await call('PUT', `/api/agents/${agent.id}/memory`, { text: 'mine', base: 'agent note' })).status).toBe(200);
    await call('PUT', `/api/agents/${agent.id}/memory/topics/a.md`, { text: 'x' });
    expect((await call('PUT', `/api/agents/${agent.id}/memory/topics/a.md`, { text: 'y', base: 'old' })).status).toBe(409);
    expect((await call('PUT', `/api/agents/${agent.id}/memory/topics/a.md`, { text: 'y', base: 'x' })).status).toBe(200);
  });

  it('refuses a second agent with the same name or slug', async () => {
    const { call, agent } = (await setup());
    expect((await call('POST', '/api/agents', { name: 'bot' })).status).toBe(409);
    await call('POST', '/api/agents', { name: 'Code Reviewer' });
    expect((await call('POST', '/api/agents', { name: 'code-reviewer' })).status).toBe(409);
    expect((await call('PUT', `/api/agents/${agent.id}`, { name: 'Code  Reviewer' })).status).toBe(409);
    expect((await call('PUT', `/api/agents/${agent.id}`, { name: 'BOT' })).status).toBe(200); // renaming itself is fine
  });

  it('validates agent fields: a positive budget, strings only, a multi-line tone kept', async () => {
    const { call } = (await setup());
    expect((await call('POST', '/api/agents', { name: 'Z', maxBudgetUsd: 0 })).status).toBe(400);
    expect((await call('POST', '/api/agents', { name: 'Z', description: { a: 1 } })).status).toBe(400);
    const r = await call('POST', '/api/agents', { name: 'Z', tone: '  Dry.\n\n\n\nNo   exclamation marks. ' });
    expect((await r.json()).agent.tone).toBe('Dry.\n\nNo exclamation marks.');
  });

  it('clears history: deletes messages, resets sessions, emits conversation.cleared, refuses while busy', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const { ws, call, conv, db, agent, events } = (await setup(async () => { await gate; return { text: 'x', blocks: [{ type: 'text', text: 'x' }], sessionId: 's1', costUsd: 0.2, error: null }; }));
    await call('POST', `/api/conversations/${conv.id}/messages`, { text: 'hi' });
    expect((await call('DELETE', `/api/conversations/${conv.id}/messages`)).status).toBe(409);
    release();
    await flush();
    expect((await db.getSession(conv.id, agent.id, ws.id))?.claudeSessionId).toBe('s1');
    expect((await call('DELETE', `/api/conversations/${conv.id}/messages`)).status).toBe(204);
    expect((await db.listMessages(conv.id))).toEqual([]);
    expect((await db.getSession(conv.id, agent.id, ws.id))).toMatchObject({ claudeSessionId: null, costUsd: 0 });
    expect(events.find((e) => e.type === 'conversation.cleared')).toEqual({ type: 'conversation.cleared', conversationId: conv.id });
    expect((await call('DELETE', '/api/conversations/nope/messages')).status).toBe(404);
  });

  it('creates a channel with the Manager and optional agents in a workspace, with its card, and rejects bad input', async () => {
    const { call, db, ws, agent: a } = (await setup());
    const admin = await ensureAdmin(db);
    const b = db.createAgent({ name: 'B' });
    expect((await call('POST', '/api/conversations', { title: '', memberIds: [a.id, b.id], workspaceId: ws.id })).status).toBe(400);
    for (const memberIds of [[], [admin.id]]) {
      const solo = await call('POST', '/api/conversations', { title: 'solo', memberIds, workspaceId: ws.id });
      expect(solo.status).toBe(201);
      const channel = await solo.json();
      expect(channel).toMatchObject({ orchestratorId: admin.id, taskId: expect.any(String) });
      expect(channel.members.map((member: { id: string }) => member.id)).toEqual([admin.id]);
    }
    expect((await call('POST', '/api/conversations', { title: 'x', memberIds: [a.id, 'nope'], workspaceId: ws.id })).status).toBe(400);
    expect((await call('POST', '/api/conversations', { title: 'x', memberIds: [a.id, b.id] })).status).toBe(400);
    const res = await call('POST', '/api/conversations', { title: 'launch', memberIds: [a.id, b.id], workspaceId: ws.id });
    expect(res.status).toBe(201);
    const conv = await res.json();
    expect(conv).toMatchObject({ kind: 'group', title: 'launch', workspaceId: ws.id, branch: null, orchestratorId: admin.id });
    expect(conv.members.map((m: { id: string }) => m.id).sort()).toEqual([a.id, b.id, admin.id].sort());
    const card = (await (await call('GET', `/api/workspaces/${ws.id}/tasks`)).json()).find((t: { conversationId: string }) => t.conversationId === conv.id);
    expect(card).toMatchObject({ title: 'launch', status: 'in_progress' });
    expect(conv.taskId).toBe(card.id);
  });

  it('deletes a channel, refuses direct chats and busy channels', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const { call, db, ws, conv: direct, agent: a } = (await setup(async () => { await gate; return { text: 'x', blocks: [{ type: 'text', text: 'x' }], sessionId: 's', costUsd: 0, error: null }; }));
    await ensureAdmin(db);
    const b = db.createAgent({ name: 'B' });
    const g = await (await call('POST', '/api/conversations', { title: 'g', memberIds: [a.id, b.id], workspaceId: ws.id })).json();
    expect((await call('DELETE', `/api/conversations/${direct.id}`)).status).toBe(400);
    await call('POST', `/api/conversations/${g.id}/messages`, { text: '@Bot go' });
    expect((await call('DELETE', `/api/conversations/${g.id}`)).status).toBe(409);
    release();
    await flush();
    expect((await call('DELETE', `/api/conversations/${g.id}`)).status).toBe(204);
    expect((await db.getConversation(g.id))).toBeNull();
    expect(await (await call('GET', `/api/workspaces/${ws.id}/tasks`)).json()).toEqual([]); // its card went with it
  });

  it('recoverOrphanedTurns in channels: notes only when a mentioned agent never got to reply', async () => {
    const { db, turns, agent } = (await setup());
    const b = db.createAgent({ name: 'B' });
    const quiet = (await db.createConversation({ kind: 'group', title: 'quiet' }));
    (await db.addMember(quiet.id, agent.id)); (await db.addMember(quiet.id, b.id));
    (await db.insertMessage({ conversationId: quiet.id, sender: 'user', text: 'thanks all' }));
    const lost = (await db.createConversation({ kind: 'group', title: 'lost' }));
    (await db.addMember(lost.id, agent.id)); (await db.addMember(lost.id, b.id));
    const m = (await db.insertMessage({ conversationId: lost.id, sender: 'user', text: '@Bot and @B go' }));
    (await db.upsertSession({ conversationId: lost.id, agentId: agent.id, lastSeenMessageId: m.id })); // Bot already caught up; B never ran
    (await turns.recoverOrphanedTurns());
    expect((await db.listMessages(quiet.id))).toHaveLength(1);
    expect((await db.listMessages(lost.id)).at(-1)?.sender).toBe('system');
  });

  it('updates conversation limits and validates them', async () => {
    const { call, conv, agent } = (await setup());
    const res = await call('PUT', `/api/conversations/${conv.id}`, { maxAgentTurns: 2, maxCostUsd: 1.5 });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ maxAgentTurns: 2, maxCostUsd: 1.5, members: [{ id: agent.id }] });
    const cleared = await call('PUT', `/api/conversations/${conv.id}`, { maxCostUsd: null });
    expect(await cleared.json()).toMatchObject({ maxAgentTurns: 2, maxCostUsd: null });
    for (const bad of [{ maxAgentTurns: -1 }, { maxAgentTurns: 1.5 }, { maxAgentTurns: '3' }, { maxCostUsd: 'x' }, { maxCostUsd: -1 }]) {
      expect((await call('PUT', `/api/conversations/${conv.id}`, bad)).status).toBe(400);
    }
    expect((await call('PUT', '/api/conversations/nope', {})).status).toBe(404);
  });

  it('an ask-pattern tool call blocks the turn until the approval is answered', async () => {
    const asked: unknown[] = [];
    const { call, conv, db, agent, events } = (await setup(async (i) => {
      asked.push(await i.canUseTool!('Bash', { command: 'rm -rf x' }, { signal: i.signal!, suggestions: [], toolUseID: 't1', requestId: 'r1' }));
      return { text: 'done', blocks: [{ type: 'text', text: 'done' }], sessionId: 's', costUsd: 0, error: null };
    }));
    await call('POST', `/api/conversations/${conv.id}/messages`, { text: 'clean up' });
    await flush();
    const pending = await (await call('GET', `/api/conversations/${conv.id}/approvals`)).json();
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({ agentId: agent.id, toolName: 'Bash', input: { command: 'rm -rf x' }, status: 'pending' });
    expect((await db.listMessages(conv.id))).toHaveLength(1);
    expect(events.some((e) => e.type === 'approval.requested')).toBe(true);
    expect((await call('POST', `/api/approvals/${pending[0].id}`, { decision: 'nope' })).status).toBe(400);
    const res = await call('POST', `/api/approvals/${pending[0].id}`, { decision: 'allow' });
    expect(res.status).toBe(200);
    expect((await res.json()).status).toBe('allowed');
    await flush();
    expect(asked).toEqual([{ behavior: 'allow' }]);
    expect((await db.listMessages(conv.id)).at(-1)?.text).toBe('done');
    expect((await call('POST', `/api/approvals/${pending[0].id}`, { decision: 'deny' })).status).toBe(409);
    expect((await call('POST', '/api/approvals/nope', { decision: 'deny' })).status).toBe(404);
    expect(await (await call('GET', `/api/conversations/${conv.id}/approvals`)).json()).toEqual([]);
    expect((await call('GET', '/api/conversations/nope/approvals')).status).toBe(404);
  });

  it('stop denies a pending approval, aborts the turn, and notes it', async () => {
    const { call, conv, db, events } = (await setup(async (i) => {
      const r = await i.canUseTool!('Bash', { command: 'rm -rf x' }, { signal: i.signal!, suggestions: [], toolUseID: 't1', requestId: 'r1' });
      return { text: '', blocks: [], sessionId: 's', costUsd: 0, error: r?.behavior === 'deny' ? 'This operation was aborted' : null };
    }));
    await call('POST', `/api/conversations/${conv.id}/messages`, { text: 'clean up' });
    await flush();
    const [pending] = await (await call('GET', `/api/conversations/${conv.id}/approvals`)).json();
    expect((await call('POST', `/api/conversations/${conv.id}/stop`)).status).toBe(204);
    await flush();
    expect((await db.getApproval(pending.id))?.status).toBe('denied');
    expect((await db.listMessages(conv.id)).at(-1)?.text).toMatch(/stopped/i);
    expect(events.at(-1)).toMatchObject({ type: 'turn.error', error: 'stopped' });
    expect((await call('POST', '/api/conversations/nope/stop')).status).toBe(404);
    expect((await call('POST', `/api/conversations/${conv.id}/stop`)).status).toBe(204);
    expect((await call('POST', `/api/conversations/${conv.id}/messages`, { text: 'again' })).status).toBe(201);
  });

  it('uses distinct folder behavior for new and existing projects', async () => {
    const { call, dataDir } = await setup();
    const existing = join(dataDir, 'existing-project');
    mkdirSync(existing);
    const file = join(existing, 'keep.txt');
    writeFileSync(file, 'Existing content');
    expect((await call('POST', '/api/workspaces', { path: existing, newFolder: true })).status).toBe(409);
    expect((await call('POST', '/api/workspaces', { path: existing, newFolder: false })).status).toBe(201);
    expect(existsSync(file)).toBe(true);

    const fresh = join(dataDir, 'fresh-project');
    expect((await call('POST', '/api/workspaces', { path: fresh, newFolder: false })).status).toBe(400);
    expect(existsSync(fresh)).toBe(false);
    const response = await call('POST', '/api/workspaces', { name: 'Fresh project', path: fresh, newFolder: true });
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ name: 'Fresh project', path: fresh });
    expect(existsSync(fresh)).toBe(true);
  });

  it('workspaces: add (folder created, name from basename), list with git info, rename, select, delete with channels', async () => {
    const { call, db, dataDir, agent: a } = (await setup());
    const repo = tempRepo();
    expect((await call('POST', '/api/workspaces', { path: 'relative' })).status).toBe(400);
    writeFileSync(join(dataDir, 'a-file'), 'x');
    expect((await call('POST', '/api/workspaces', { path: join(dataDir, 'a-file') })).status).toBe(400);
    const plain = await call('POST', '/api/workspaces', { path: join(dataDir, 'plain-project') });
    expect(plain.status).toBe(201);
    expect(await plain.json()).toMatchObject({ name: 'plain-project', isGit: false, branch: null });
    expect(existsSync(join(dataDir, 'plain-project'))).toBe(true);
    const git = await (await call('POST', '/api/workspaces', { path: repo, name: 'App', color: '#1264A3' })).json();
    expect(git).toMatchObject({ name: 'App', path: repo, isGit: true, color: '#1264A3' });
    expect(['main', 'master']).toContain(git.branch);
    expect((await call('POST', '/api/workspaces', { path: repo })).status).toBe(400); // already a workspace

    const list = await (await call('GET', '/api/workspaces')).json();
    expect(list.workspaces.map((w: { name: string }) => w.name)).toEqual(['Default', 'plain-project', 'App']);
    expect(list).not.toHaveProperty('selectedId'); // stage 47: no selected project
    expect(await (await call('GET', '/api/settings')).json()).toEqual({ tipsSeen: [] });

    expect((await call('PUT', `/api/workspaces/${git.id}`, { color: 'red' })).status).toBe(400);
    expect(await (await call('PUT', `/api/workspaces/${git.id}`, { name: 'Renamed' })).json()).toMatchObject({ name: 'Renamed', color: '#1264A3' });

    await ensureAdmin(db);
    const b = db.createAgent({ name: 'B' });
    const chan = await (await call('POST', '/api/conversations', { title: 'dev', memberIds: [a.id, b.id], workspaceId: git.id })).json();
    expect(chan).toMatchObject({ workspaceId: git.id, branch: 'dev' }); // pinned, so a rename keeps it
    expect((await call('DELETE', `/api/workspaces/${git.id}`)).status).toBe(204);
    expect((await db.getConversation(chan.id))).toBeNull();
    expect((await call('DELETE', `/api/workspaces/${git.id}`)).status).toBe(404);
  });

  it('channels need a workspace; the branch is validated and never main; changing it resets sessions', async () => {
    const { call, db, agent: a } = (await setup());
    await ensureAdmin(db);
    const repo = tempRepo();
    const b = db.createAgent({ name: 'B' });
    expect((await call('POST', '/api/conversations', { title: 'x', memberIds: [a.id, b.id] })).status).toBe(400);
    const ws = await (await call('POST', '/api/workspaces', { path: repo })).json();
    const main = await call('POST', '/api/conversations', { title: 'x', memberIds: [a.id, b.id], workspaceId: ws.id, branch: 'main' });
    expect(main.status).toBe(400);
    expect((await main.json()).error).toMatch(/never work on main/);
    expect((await call('POST', '/api/conversations', { title: 'x', memberIds: [a.id, b.id], workspaceId: ws.id, branch: 'bad name' })).status).toBe(400);
    const chan = await (await call('POST', '/api/conversations', { title: 'x', memberIds: [a.id, b.id], workspaceId: ws.id, branch: 'feature/one' })).json();
    expect(chan.branch).toBe('x');
    (await db.upsertSession({ conversationId: chan.id, agentId: a.id, workspaceId: ws.id, claudeSessionId: 'keep', lastSeenMessageId: 'm1' }));
    expect((await call('PUT', `/api/conversations/${chan.id}`, { branch: 'master' })).status).toBe(400);
    expect((await (await call('PUT', `/api/conversations/${chan.id}`, { maxAgentTurns: 3 })).json()).branch).toBe('x');
    expect((await db.getSession(chan.id, a.id, ws.id))?.claudeSessionId).toBe('keep'); // untouched: the branch didn't change
    expect((await (await call('PUT', `/api/conversations/${chan.id}`, { branch: '' })).json()).branch).toBeNull();
    expect((await db.getSession(chan.id, a.id, ws.id))).toMatchObject({ claudeSessionId: null, lastSeenMessageId: null });
    expect((await call('PUT', `/api/conversations/${chan.id}`, { workspaceId: null })).status).toBe(400); // a channel stays in its project
  });

  it('a DM starts in No project and moves between projects with a note; the target endpoint reports where the agent runs', async () => {
    const { call, conv, dataDir, db, events } = (await setup());
    (await db.updateConversation(conv.id, { workspaceId: null })); // a new DM
    const repo = tempRepo();
    expect((await call('PUT', `/api/conversations/${conv.id}`, { branch: 'x' })).status).toBe(400); // DMs have no branch
    expect((await call('PUT', `/api/conversations/${conv.id}`, { workspaceId: 'nope' })).status).toBe(400);
    let target = await (await call('GET', `/api/conversations/${conv.id}/target`)).json();
    expect(target).toEqual({ mode: 'scratch', cwd: join(dataDir, 'scratch', conv.id), workspaceId: null, branch: null, warning: null }); // the selected project doesn't matter
    const ws = await (await call('POST', '/api/workspaces', { path: repo })).json();
    const moved = await (await call('PUT', `/api/conversations/${conv.id}`, { workspaceId: ws.id })).json();
    expect(moved.workspaceId).toBe(ws.id);
    target = await (await call('GET', `/api/conversations/${conv.id}/target`)).json();
    expect(target).toMatchObject({ mode: 'worktree', workspaceId: ws.id, branch: 'chat/bot', cwd: join(dataDir, 'worktrees', ws.id, 'chat-bot'), warning: null });
    const note = (await db.listMessages(conv.id)).at(-1)!;
    expect(note).toMatchObject({ sender: 'system', text: `Moved to ${ws.name}`, blocks: [{ type: 'text' }, { type: 'moved', workspaceId: ws.id }] });
    expect(events.some((e) => e.type === 'conversation.changed' && e.conversation.id === conv.id && e.conversation.workspaceId === ws.id)).toBe(true);
    // The same project again: no second note.
    await call('PUT', `/api/conversations/${conv.id}`, { workspaceId: ws.id });
    expect((await db.listMessages(conv.id)).length).toBe(1);
    expect((await (await call('PUT', `/api/conversations/${conv.id}`, { workspaceId: null })).json()).workspaceId).toBeNull();
    expect((await db.listMessages(conv.id)).at(-1)?.text).toBe('Moved to No project');
    expect((await call('GET', '/api/conversations/nope/target')).status).toBe(404);
  });

  it('a #project mention in a DM moves it before the turn, which runs there', async () => {
    const cwds: string[] = [];
    const { call, conv, db, dataDir, orchestrator } = (await setup(async (i) => {
      cwds.push(i.cwd);
      return { text: 'ok', blocks: [{ type: 'text', text: 'ok' }], sessionId: `s-${cwds.length}`, costUsd: 0, error: null };
    }));
    (await db.updateConversation(conv.id, { workspaceId: null })); // a new DM
    const ws = await (await call('POST', '/api/workspaces', { path: tempRepo(), name: 'Hello Minds' })).json();
    await call('POST', `/api/conversations/${conv.id}/messages`, { text: 'look at `#hello-minds` first' }); // inside code: no move
    await orchestrator.whenIdle(conv.id);
    expect((await db.getConversation(conv.id))!.workspaceId).toBeNull();
    await call('POST', `/api/conversations/${conv.id}/messages`, { text: 'now in #Hello Minds, please' });
    await orchestrator.whenIdle(conv.id);
    expect((await db.getConversation(conv.id))!.workspaceId).toBe(ws.id);
    const texts = (await db.listMessages(conv.id)).map((m) => `${m.sender}: ${m.text}`);
    expect(texts.slice(2)).toEqual(['system: Moved to Hello Minds', 'user: now in #Hello Minds, please', 'agent: ok']);
    expect(cwds).toEqual([join(dataDir, 'scratch', conv.id), join(dataDir, 'worktrees', ws.id, 'chat-bot')]);
  });

  it('a DM in No project moves on a plain project name or a path inside one, before the turn; one already in a project stays', async () => {
    const cwds: string[] = [];
    const { call, conv, db, dataDir, orchestrator } = (await setup(async (i) => {
      cwds.push(i.cwd);
      return { text: 'ok', blocks: [{ type: 'text', text: 'ok' }], sessionId: `s-${cwds.length}`, costUsd: 0, error: null };
    }));
    (await db.updateConversation(conv.id, { workspaceId: null })); // a new DM
    const hm = await (await call('POST', '/api/workspaces', { path: tempRepo(), name: 'Hello Minds' })).json();
    const other = await (await call('POST', '/api/workspaces', { path: tempRepo(), name: 'opstack' })).json();
    await call('POST', `/api/conversations/${conv.id}/messages`, { text: "I don't want to work on hello minds today, just write a poem." });
    await orchestrator.whenIdle(conv.id);
    expect((await db.getConversation(conv.id))!.workspaceId).toBeNull(); // negated: stays in No project
    cwds.length = 0;
    await db.sql.exec(`DELETE FROM messages WHERE conversation_id = '${conv.id}'`);
    await call('POST', `/api/conversations/${conv.id}/messages`, { text: 'please work on hello minds' });
    await orchestrator.whenIdle(conv.id);
    expect((await db.getConversation(conv.id))!.workspaceId).toBe(hm.id);
    expect((await db.listMessages(conv.id)).map((m) => `${m.sender}: ${m.text}`)).toEqual(['system: Moved to Hello Minds', 'user: please work on hello minds', 'agent: ok']);
    expect(cwds).toEqual([join(dataDir, 'worktrees', hm.id, 'chat-bot')]);
    // Already in a project: a passing mention of another one doesn't move it (only the chip or #project does).
    await call('POST', `/api/conversations/${conv.id}/messages`, { text: `how is this done in opstack? see ${other.path}/README.md` });
    await orchestrator.whenIdle(conv.id);
    expect((await db.getConversation(conv.id))!.workspaceId).toBe(hm.id);
    // Back in No project, a path inside a project moves there.
    await db.updateConversation(conv.id, { workspaceId: null });
    await call('POST', `/api/conversations/${conv.id}/messages`, { text: `fix ${other.path}/src/a.ts` });
    await orchestrator.whenIdle(conv.id);
    expect((await db.getConversation(conv.id))!.workspaceId).toBe(other.id);
    expect(cwds.at(-1)).toBe(join(dataDir, 'worktrees', other.id, 'chat-bot'));
  });

  it('a path in no project asks with a card and the turn waits: yes adds it as a project and moves, no runs in No project', async () => {
    const cwds: string[] = [];
    const { call, conv, db, dataDir, orchestrator } = (await setup(async (i) => {
      cwds.push(i.cwd);
      return { text: 'ok', blocks: [{ type: 'text', text: 'ok' }], sessionId: `s-${cwds.length}`, costUsd: 0, error: null };
    }));
    (await db.updateConversation(conv.id, { workspaceId: null }));
    const folder = tempRepo();
    mkdirSync(join(folder, 'src'));
    const before = (await db.listWorkspaces()).length;
    await call('POST', `/api/conversations/${conv.id}/messages`, { text: `work in ${folder}/src please` });
    await orchestrator.whenIdle(conv.id);
    expect(cwds).toEqual([]); // waiting for the answer
    let card = (await db.listMessages(conv.id)).at(-1)!;
    expect(card).toMatchObject({ sender: 'system', text: `Add ${folder} as a project and move this chat there?` });
    expect(card.blocks[1]).toMatchObject({ type: 'project_offer', path: folder, workspaceId: null, status: 'open' });
    expect((await call('POST', `/api/messages/${card.id}/project-offer`, {})).status).toBe(400);
    expect((await call('POST', `/api/messages/${card.id}/project-offer`, { accept: true })).status).toBe(200);
    await orchestrator.whenIdle(conv.id);
    const made = (await db.listWorkspaces()).find((w) => w.path === folder)!;
    expect((await db.listWorkspaces()).length).toBe(before + 1);
    expect((await db.getConversation(conv.id))!.workspaceId).toBe(made.id);
    expect(cwds).toEqual([join(dataDir, 'worktrees', made.id, 'chat-bot')]);
    expect((await db.getMessage(card.id))!.blocks[1]).toMatchObject({ status: 'accepted' });
    expect((await call('POST', `/api/messages/${card.id}/project-offer`, { accept: false })).status).toBe(409);
    expect((await db.listMessages(conv.id)).map((m) => m.sender).slice(-3)).toEqual(['system', 'system', 'agent']); // the card, Moved to, the reply

    // No: the turn runs where the chat is, and nothing is added.
    await db.updateConversation(conv.id, { workspaceId: null });
    const loose = tempRepo();
    await call('POST', `/api/conversations/${conv.id}/messages`, { text: `look at ${loose}` });
    card = (await db.listMessages(conv.id)).at(-1)!;
    await call('POST', `/api/messages/${card.id}/project-offer`, { accept: false });
    await orchestrator.whenIdle(conv.id);
    expect((await db.getConversation(conv.id))!.workspaceId).toBeNull();
    expect(cwds.at(-1)).toBe(join(dataDir, 'scratch', conv.id));
    expect((await db.listWorkspaces()).some((w) => w.path === loose)).toBe(false);

    // Another message instead of an answer: the card is skipped and both messages run, in order.
    await call('POST', `/api/conversations/${conv.id}/messages`, { text: `and ${loose}?` });
    card = (await db.listMessages(conv.id)).at(-1)!;
    const n = cwds.length;
    await call('POST', `/api/conversations/${conv.id}/messages`, { text: 'never mind, just chat' });
    await orchestrator.whenIdle(conv.id);
    expect((await db.getMessage(card.id))!.blocks[1]).toMatchObject({ status: 'skipped' });
    expect(cwds.length).toBe(n + 2);
  });

  it('a common-word project name asks before moving; a project with no folder here is asked about too', async () => {
    const { call, conv, db, orchestrator } = (await setup());
    (await db.updateConversation(conv.id, { workspaceId: null }));
    const web = await (await call('POST', '/api/workspaces', { path: tempRepo(), name: 'web' })).json();
    await call('POST', `/api/conversations/${conv.id}/messages`, { text: 'the web is slow, any ideas?' });
    await orchestrator.whenIdle(conv.id);
    expect((await db.listMessages(conv.id)).some((m) => m.blocks.some((b) => b.type === 'project_offer'))).toBe(false);
    await call('POST', `/api/conversations/${conv.id}/messages`, { text: 'fix the login bug in web' });
    const card = (await db.listMessages(conv.id)).at(-1)!;
    expect(card.text).toBe('Move this chat to web?');
    expect(card.blocks[1]).toMatchObject({ workspaceId: web.id, path: null });
    expect(card.blocks[1]).not.toHaveProperty('noFolder'); // asked for the common name, not the folder
    await call('POST', `/api/messages/${card.id}/project-offer`, { accept: true });
    await orchestrator.whenIdle(conv.id);
    expect((await db.getConversation(conv.id))!.workspaceId).toBe(web.id);
    // A project whose folder isn't set on this laptop: asked, and yes is refused until the folder is fixed.
    await db.updateConversation(conv.id, { workspaceId: null });
    const gone = await db.createWorkspace({ name: 'faraway', path: join(tempRepo(), 'missing') });
    await call('POST', `/api/conversations/${conv.id}/messages`, { text: 'work on faraway' });
    const ask = (await db.listMessages(conv.id)).at(-1)!;
    expect(ask.blocks[1]).toMatchObject({ workspaceId: gone.id, noFolder: true }); // the card says why it asks
    expect((await call('POST', `/api/messages/${ask.id}/project-offer`, { accept: true })).status).toBe(409);
    expect((await db.getMessage(ask.id))!.blocks[1]).toMatchObject({ status: 'open' });
  });

  it('a channel turn runs in a worktree of the workspace; worktrees are listed and removable', async () => {
    const cwds: string[] = [];
    const { call, db, dataDir, agent: a } = (await setup(async (i) => {
      cwds.push(i.cwd);
      return { text: 'ok', blocks: [{ type: 'text', text: 'ok' }], sessionId: 's', costUsd: 0, error: null };
    }));
    await ensureAdmin(db);
    const repo = tempRepo();
    const b = db.createAgent({ name: 'B' });
    const ws = await (await call('POST', '/api/workspaces', { path: repo })).json();
    const chan = await (await call('POST', '/api/conversations', { title: 'Launch Day', memberIds: [a.id, b.id], workspaceId: ws.id })).json();
    await call('POST', `/api/conversations/${chan.id}/messages`, { text: '@Bot @B go' });
    await flush();
    const dir = join(dataDir, 'worktrees', ws.id, 'launch-day');
    expect(cwds).toEqual([dir, dir]); // both agents share the branch's worktree
    expect(existsSync(join(dir, '.git'))).toBe(true);
    const list = await (await call('GET', `/api/workspaces/${ws.id}/worktrees`)).json();
    expect(list).toEqual([expect.objectContaining({ branch: 'launch-day', path: dir, exists: true })]);
    expect((await call('DELETE', `/api/workspaces/${ws.id}/worktrees?branch=nope`)).status).toBe(404);
    expect((await call('DELETE', `/api/workspaces/${ws.id}/worktrees?branch=launch-day`)).status).toBe(204);
    expect(existsSync(dir)).toBe(false);
    expect(await (await call('GET', `/api/workspaces/${ws.id}/worktrees`)).json()).toEqual([]);
  });

  it('the folder browser lists subfolders with git info and reports a missing path', async () => {
    const { call, dataDir } = (await setup());
    const repo = tempRepo();
    mkdirSync(join(dataDir, 'browse', 'zeta'), { recursive: true });
    mkdirSync(join(dataDir, 'browse', 'alpha'));
    mkdirSync(join(dataDir, 'browse', '.hidden'));
    writeFileSync(join(dataDir, 'browse', 'file.txt'), 'x');
    const listing = await (await call('GET', `/api/fs/dirs?path=${encodeURIComponent(join(dataDir, 'browse'))}`)).json();
    expect(listing).toMatchObject({ path: join(dataDir, 'browse'), parent: dataDir, exists: true, isGit: false });
    expect(listing.dirs.map((d: { name: string }) => d.name)).toEqual(['alpha', 'zeta']);
    const inRepo = await (await call('GET', `/api/fs/dirs?path=${encodeURIComponent(repo)}`)).json();
    expect(inRepo.isGit).toBe(true);
    expect(['main', 'master']).toContain(inRepo.branch);
    expect((await (await call('GET', '/api/fs/dirs?path=/nonexistent/for/sure')).json()).exists).toBe(false);
    expect((await (await call('GET', '/api/fs/dirs')).json()).exists).toBe(true); // home
  });

  it('the admin orchestrates every channel; there is no picking another', async () => {
    const { call, db, ws, agent: a } = (await setup());
    const admin = await ensureAdmin(db);
    const b = db.createAgent({ name: 'B' });
    const conv = await (await call('POST', '/api/conversations', { title: 'x', memberIds: [a.id, b.id], orchestratorId: a.id, workspaceId: ws.id })).json();
    expect(conv.orchestratorId).toBe(admin.id);
    expect((await (await call('PUT', `/api/conversations/${conv.id}`, { orchestratorId: b.id })).json()).orchestratorId).toBe(admin.id);
  });

  it('the PM is the first admin, on the Auto model; the admin cannot be deleted, put on vacation or moved to an unsupported provider', async () => {
    const { call, db } = (await setup());
    const pm = (await ensureAdmin(db));
    expect(pm).toMatchObject({ id: 'pm', name: 'PM', model: null, admin: true });
    expect(pm.description).toMatch(/project manager/i);
    expect(pm.disallowedTools).toContain('Bash');
    expect((await ensureAdmin(db)).id).toBe('pm');
    expect(db.listAgents().filter((x) => x.id === 'pm')).toHaveLength(1);
    expect((await db.conversationsForAgent('pm')).filter((c) => c.kind === 'direct')).toHaveLength(1);
    expect((await call('DELETE', '/api/agents/pm')).status).toBe(400);
    expect((await call('PUT', '/api/agents/pm', { status: 'vacation' })).status).toBe(400);
    expect((await call('PUT', '/api/agents/pm', { engine: 'grok' })).status).toBe(400);
    expect((await call('PUT', '/api/agents/pm', { engine: 'codex' })).status).toBe(200);
    expect(await ensureAdmin(db)).toMatchObject({ id: 'pm', engine: 'codex', admin: true });
    expect(db.getAgent('pm')).not.toBeNull();
    const edited = await call('PUT', '/api/agents/pm', { description: '  Routes   work  ', persona: 'terse' });
    expect(await edited.json()).toMatchObject({ description: 'Routes work', persona: 'terse' });
  });

  it('a direct chat whose AGENT.md disappeared can be deleted', async () => {
    const { call, db, conv, agent } = (await setup());
    expect((await call('DELETE', `/api/conversations/${conv.id}`)).status).toBe(400);
    db.agents.delete(agent.id); // e.g. removed by hand in the data folder
    expect((await db.getConversation(conv.id))?.members).toEqual([]);
    expect((await call('DELETE', `/api/conversations/${conv.id}`)).status).toBe(204);
    expect((await db.getConversation(conv.id))).toBeNull();
  });

  it('lists and imports Claude Code subagent files, skipping names that already exist', async () => {
    const { call, db, importDir } = (await setup());
    writeFileSync(join(importDir, 'bot.md'), '---\nname: Bot\ndescription: dup of the seeded one\n---\nx');
    writeFileSync(join(importDir, 'planner.md'), '---\nname: Planner\ndescription: plans things\nmodel: sonnet\n---\nYou plan.');
    const list = await (await call('GET', '/api/import/agents')).json();
    expect(list).toEqual([
      { file: 'bot.md', name: 'Bot', description: 'dup of the seeded one', model: null, imported: true },
      { file: 'planner.md', name: 'Planner', description: 'plans things', model: 'sonnet', imported: false },
    ]);
    expect((await call('POST', '/api/import/agents', { files: [] })).status).toBe(400);
    expect((await call('POST', '/api/import/agents', { files: ['../x.md'] })).status).toBe(400);
    const res = await call('POST', '/api/import/agents', { files: ['planner.md', 'bot.md'] });
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.created.map((a: { name: string }) => a.name)).toEqual(['Planner']);
    expect(body.skipped).toEqual(['bot.md']);
    expect(body.created[0]).toMatchObject({ persona: 'You plan.', model: 'sonnet' });
    expect((await db.listConversations()).map((c) => c.title)).toEqual(['Bot', 'Planner']);
  });

  it('search returns hits with conversation titles and survives punctuation', async () => {
    const { call, conv, db } = (await setup());
    (await db.insertMessage({ conversationId: conv.id, sender: 'user', text: 'deploy the "widget" service' }));
    const hits = await (await call('GET', '/api/search?q=widget')).json();
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ conversationTitle: 'Bot', message: { text: 'deploy the "widget" service' } });
    expect((await call('GET', '/api/search?q=%22*%22')).status).toBe(200);
    expect(await (await call('GET', '/api/search?q=')).json()).toEqual([]);
  });
});

describe('profile', () => {
  const PNG = 'data:image/png;base64,' + TINY_PNG;

  it('defaults to the OS name and initials, and renames with a profile.changed event', async () => {
    const { call, events } = (await setup());
    expect(await (await call('GET', '/api/profile')).json()).toEqual({ displayName: 'derek', avatar: 'tpl:initials' });
    const res = await call('PUT', '/api/profile', { displayName: '  Derek   Fung ', avatar: 'tpl:fox' });
    expect(await res.json()).toEqual({ displayName: 'Derek Fung', avatar: 'tpl:fox' });
    expect(events.at(-1)).toEqual({ type: 'profile.changed', profile: { displayName: 'Derek Fung', avatar: 'tpl:fox' } });
    // Blank resets to the default name.
    expect((await (await call('PUT', '/api/profile', { displayName: ' ' })).json()).displayName).toBe('derek');
  });

  it('rejects bad names and unknown templates', async () => {
    const { call } = (await setup());
    expect((await call('PUT', '/api/profile', { displayName: 'x'.repeat(41) })).status).toBe(400);
    expect((await call('PUT', '/api/profile', { displayName: '@me' })).status).toBe(400);
    expect((await call('PUT', '/api/profile', { avatar: 'tpl:nope' })).status).toBe(400);
    expect((await call('PUT', '/api/profile', { avatar: 'img:1' })).status).toBe(400);
  });

  it('stores an uploaded image, serves it, and drops it when a template is picked', async () => {
    const { call, app } = (await setup());
    expect((await app.request('/api/profile/avatar')).status).toBe(404);
    const up = await (await call('PUT', '/api/profile/avatar', { dataUrl: PNG })).json();
    expect(up.avatar).toMatch(/^img:\d+$/);
    const img = await app.request('/api/profile/avatar');
    expect(img.status).toBe(200);
    expect(img.headers.get('content-type')).toBe('image/webp');
    expect(await sharp(Buffer.from(await img.arrayBuffer())).metadata()).toMatchObject({ format: 'webp', width: 256, height: 256 });
    await call('PUT', '/api/profile', { avatar: 'tpl:owl' });
    expect((await app.request('/api/profile/avatar')).status).toBe(404);
  });

  it('refuses non-image or oversized uploads', async () => {
    const { call } = (await setup());
    expect((await call('PUT', '/api/profile/avatar', { dataUrl: 'data:text/plain;base64,aGk=' })).status).toBe(400);
    expect((await call('PUT', '/api/profile/avatar', { dataUrl: 'data:image/svg+xml;base64,PHN2Zy8+' })).status).toBe(400);
    expect((await call('PUT', '/api/profile/avatar', { dataUrl: 'not a url' })).status).toBe(400);
    expect((await call('PUT', '/api/profile/avatar', { dataUrl: 'data:image/png;base64,' + Buffer.from('\x89PNG fake').toString('base64') })).status).toBe(400);
    const big = 'data:image/png;base64,' + Buffer.alloc(2 * 1024 * 1024 + 1).toString('base64');
    expect((await call('PUT', '/api/profile/avatar', { dataUrl: big })).status).toBe(400);
  });

  it('group bundles use the display name once it is set', async () => {
    const seen: string[] = [];
    const { call, db, ws } = (await setup(async (i) => {
      seen.push(i.prompt);
      return { text: 'ok', blocks: [{ type: 'text', text: 'ok' }], sessionId: 's', costUsd: 0, error: null };
    }));
    await ensureAdmin(db);
    const other = db.createAgent({ name: 'QA' });
    const ch = await (await call('POST', '/api/conversations', { title: 'team', memberIds: [db.listAgents()[0].id, other.id], workspaceId: ws.id })).json();
    await call('PUT', '/api/profile', { displayName: 'Captain' });
    await call('POST', `/api/conversations/${ch.id}/messages`, { text: 'hi @QA' });
    await flush(); await flush();
    expect(seen.join('\n')).toContain('[Captain]: hi @QA');
  });
});

describe('agent style and avatar', () => {
  const PNG = 'data:image/png;base64,' + TINY_PNG;

  it('creates with a placeholder avatar and default style, and saves style settings', async () => {
    const { call } = (await setup());
    const { agent } = await (await call('POST', '/api/agents', { name: 'Stylist' })).json();
    expect(agent).toMatchObject({ avatar: '', language: null, replyLength: 'medium', tone: null });
    const res = await call('PUT', `/api/agents/${agent.id}`, { language: ' Cantonese ', replyLength: 'concise', tone: 'blunt', avatar: '🦊' });
    expect(await res.json()).toMatchObject({ language: 'Cantonese', replyLength: 'concise', tone: 'blunt', avatar: '🦊' });
    expect(await (await call('PUT', `/api/agents/${agent.id}`, { language: '', tone: null })).json()).toMatchObject({ language: null, tone: null });
  });

  it('rejects bad style values and avatars that are not an upload', async () => {
    const { call, agent } = (await setup());
    expect((await call('PUT', `/api/agents/${agent.id}`, { replyLength: 'epic' })).status).toBe(400);
    expect((await call('PUT', `/api/agents/${agent.id}`, { language: 5 })).status).toBe(400);
    expect((await call('PUT', `/api/agents/${agent.id}`, { tone: 'x'.repeat(301) })).status).toBe(400);
    expect((await call('PUT', `/api/agents/${agent.id}`, { avatar: 'x'.repeat(17) })).status).toBe(400);
    expect((await call('PUT', `/api/agents/${agent.id}`, { avatar: 'file:avatar.png' })).status).toBe(400);
    expect((await call('POST', '/api/agents', { name: 'N', avatar: 'file:../../x' })).status).toBe(400);
  });

  it('uploads an image, serves it, keeps it on a save that repeats it, and deletes it when replaced', async () => {
    const { call, app, agent, db } = (await setup());
    expect((await app.request(`/api/agents/${agent.id}/avatar`)).status).toBe(404);
    expect((await call('PUT', `/api/agents/${agent.id}/avatar`, { dataUrl: 'data:text/plain;base64,aGk=' })).status).toBe(400);
    const up = await (await call('PUT', `/api/agents/${agent.id}/avatar`, { dataUrl: PNG })).json();
    expect(up.avatar).toBe('file:avatar.webp');
    const img = await app.request(`/api/agents/${agent.id}/avatar`);
    expect(img.headers.get('content-type')).toBe('image/webp');
    expect((await sharp(Buffer.from(await img.arrayBuffer())).metadata()).format).toBe('webp');
    expect((await call('PUT', `/api/agents/${agent.id}`, { avatar: 'file:avatar.webp', name: 'Bot 2' })).status).toBe(200);
    expect(existsSync(join(db.agents.dir, agent.id, 'avatar.webp'))).toBe(true);
    await call('PUT', `/api/agents/${agent.id}`, { avatar: '' });
    expect(existsSync(join(db.agents.dir, agent.id, 'avatar.webp'))).toBe(false);
    expect((await app.request(`/api/agents/${agent.id}/avatar`)).status).toBe(404);
  });

  it('serves nothing for a hand-edited avatar that points outside the agent folder', async () => {
    const { app, agent, db } = (await setup());
    writeFileSync(join(db.agents.dir, 'secret.png'), 'nope');
    db.agents.put({ ...db.getAgent(agent.id)!, avatar: 'file:../secret.png' });
    expect((await app.request(`/api/agents/${agent.id}/avatar`)).status).toBe(404);
  });

  it('switches an agent to Codex, forgetting its sessions; a Codex admin keeps the role on startup', async () => {
    const { call, db, agent, conv, ws } = (await setup());
    (await db.upsertSession({ conversationId: conv.id, agentId: agent.id, workspaceId: ws.id, claudeSessionId: 'claude-1', costUsd: 0.2 }));
    const res = await call('PUT', `/api/agents/${agent.id}`, { engine: 'codex', sandbox: 'read-only', networkAccess: true, model: 'gpt-5.5' });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ engine: 'codex', sandbox: 'read-only', networkAccess: true, model: 'gpt-5.5' });
    expect((await db.getSession(conv.id, agent.id, ws.id))?.claudeSessionId).toBeNull();
    expect(db.agents.get(agent.id)).toMatchObject({ engine: 'codex', sandbox: 'read-only' }); // it's in AGENT.md
    expect((await call('PUT', `/api/agents/${agent.id}`, { sandbox: 'root' })).status).toBe(400);

    await ensureAdmin(db);
    expect((await call('POST', `/api/agents/${agent.id}/admin`)).status).toBe(200);
    expect(await ensureAdmin(db)).toMatchObject({ id: agent.id, engine: 'codex' });
    const blocked = await call('PUT', `/api/agents/${agent.id}`, { engine: 'gemini' });
    expect(blocked.status).toBe(400);
    expect((await blocked.json()).error).toContain('Manager');
  });

  it('saves a Codex agent\'s reasoning effort, refuses an unknown level, and clears it with null or another engine', async () => {
    const { call, db, agent } = (await setup());
    const put = (body: object) => call('PUT', `/api/agents/${agent.id}`, body);
    expect(await (await put({ engine: 'codex', reasoningEffort: 'high' })).json()).toMatchObject({ engine: 'codex', reasoningEffort: 'high' });
    expect(await (await put({ description: 'Codes' })).json()).toMatchObject({ reasoningEffort: 'high' });
    const bad = await put({ reasoningEffort: 'persistent' });
    expect(bad.status).toBe(400);
    expect((await bad.json()).error).toContain('reasoningEffort');
    expect(await (await put({ reasoningEffort: null })).json()).not.toHaveProperty('reasoningEffort');
    await put({ reasoningEffort: 'low' });
    expect(await (await put({ engine: 'claude' })).json()).not.toHaveProperty('reasoningEffort');
    expect(readFileSync(db.agents.path(agent.id), 'utf8')).not.toContain('reasoningEffort');
  });

  it('creates a Muse agent and saves its updated model', async () => {
    const muse = { available: true, version: '1.4.25', authMode: 'browser', models: MUSE_MODELS, reason: null };
    const { call, db } = await setup(undefined, muse);
    try {
      const engines = await call('GET', '/api/engines');
      expect((await engines.json()).muse).toEqual(muse);
      const create = await call('POST', '/api/agents', { name: 'Muse reviewer', engine: 'muse', model: 'muse-spark-1.3' });
      expect(create.status).toBe(201);
      const { agent } = await create.json();
      expect(agent).toMatchObject({ engine: 'muse', model: 'muse-spark-1.3' });
      const update = await call('PUT', `/api/agents/${agent.id}`, { model: 'muse-wonder-1.0' });
      expect(update.status).toBe(200);
      expect(await update.json()).toMatchObject({ engine: 'muse', model: 'muse-wonder-1.0' });
    } finally { await db.close(); }
  });

  it('refuses Codex when this machine has none, and reports the engines', async () => {
    const { db, agent, bus, turns, orchestrator, approvals, dataDir, importDir } = (await setup());
    const none = { codex: { available: false, version: null, authMode: null, models: [], reason: 'not installed' } };
    const app = createApp({ db, bus, turns, orchestrator, approvals, dataDir, importDir, profile: new ProfileStore(db, dataDir, () => 'derek'), engines: () => none });
    const put = await app.request(`/api/agents/${agent.id}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ engine: 'codex' }) });
    expect(put.status).toBe(400);
    expect(await (await app.request('/api/engines')).json()).toEqual(none);
  });

  it('stores no dollar cost for a Codex turn and never resumes a session from the other engine', async () => {
    const seen: (string | null)[] = [];
    const { call, db, agent, conv, ws } = (await setup(async (i) => {
      seen.push(i.sessionId);
      return { text: 'done', blocks: [{ type: 'text', text: 'done' }], sessionId: 'codex:t1', costUsd: null, error: null };
    }));
    await call('PUT', `/api/agents/${agent.id}`, { engine: 'codex' });
    (await db.upsertSession({ conversationId: conv.id, agentId: agent.id, workspaceId: ws.id, claudeSessionId: 'claude-old', costUsd: 1 }));
    await call('POST', `/api/conversations/${conv.id}/messages`, { text: 'go' });
    await flush();
    expect(seen).toEqual([null]); // the Claude id was not handed to Codex
    const reply = (await db.listMessages(conv.id)).find((m) => m.sender === 'agent');
    expect(reply?.costUsd).toBeNull();
    expect((await db.getSession(conv.id, agent.id, ws.id))?.claudeSessionId).toBe('codex:t1');
  });
});

