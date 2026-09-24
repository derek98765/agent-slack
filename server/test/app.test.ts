import { describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { TurnCoordinator } from '../src/turns.ts';
import { Orchestrator } from '../src/orchestrator.ts';
import { ApprovalBroker } from '../src/permissions.ts';
import { createApp } from '../src/app.ts';
import { isLocalOrigin } from '../src/origin.ts';
import { readMemory } from '../src/memory.ts';
import type { RunTurnInput, RunTurnResult } from '../src/runner.ts';
import { ensurePm } from '../src/seed.ts';
import { tempRepo } from './helpers.ts';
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
  const dataDir = mkdtempSync(join(tmpdir(), 'data-'));
  const approvals = new ApprovalBroker({ db, bus });
  const turns = new TurnCoordinator({ db, bus, run, dataDir, approvals });
  const orchestrator = new Orchestrator({ db, bus, turns, userName: 'Derek' });
  const importDir = join(dataDir, 'claude-agents');
  mkdirSync(importDir);
  const app = createApp({ db, bus, turns, orchestrator, approvals, dataDir, importDir });
  const call = (method: string, url: string, body?: unknown) =>
    app.request(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { db, bus, events, agent, conv, app, turns, orchestrator, approvals, dataDir, importDir, call };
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

  it('rejects POSTs that are not application/json with 415', async () => {
    const { app, conv, db } = setup();
    const res = await app.request(`/api/conversations/${conv.id}/messages`, {
      method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify({ text: 'x' }),
    });
    expect(res.status).toBe(415);
    expect(db.listMessages(conv.id)).toEqual([]);
  });

  it('rejects requests from a non-local Origin with 403', async () => {
    const { app, conv } = setup();
    const res = await app.request(`/api/conversations/${conv.id}/messages`, {
      method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://evil.example' }, body: JSON.stringify({ text: 'x' }),
    });
    expect(res.status).toBe(403);
    const ok = await app.request('/api/agents', { headers: { origin: 'http://localhost:5173' } });
    expect(ok.status).toBe(200);
  });

  it('isLocalOrigin accepts localhost/127.0.0.1 on any port and no origin, rejects others', () => {
    expect(isLocalOrigin(undefined)).toBe(true);
    expect(isLocalOrigin('http://localhost:5173')).toBe(true);
    expect(isLocalOrigin('http://127.0.0.1:3001')).toBe(true);
    expect(isLocalOrigin('http://evil.example')).toBe(false);
    expect(isLocalOrigin('http://localhost.evil.example')).toBe(false);
    expect(isLocalOrigin('garbage')).toBe(false);
  });

  it('retries once as a fresh session when the stored session no longer exists', async () => {
    const seen: (string | null)[] = [];
    const { app, conv, db, agent } = setup(async (i) => {
      seen.push(i.sessionId);
      if (i.sessionId === 'stale') return { text: '', blocks: [], sessionId: 'stale', costUsd: 0, error: 'No conversation found with session ID: stale' };
      return { text: 'fresh', blocks: [{ type: 'text', text: 'fresh' }], sessionId: 'sess-new', costUsd: 0.1, error: null };
    });
    db.upsertSession({ conversationId: conv.id, agentId: agent.id, claudeSessionId: 'stale', costUsd: 9 });
    await app.request(`/api/conversations/${conv.id}/messages`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'x' }),
    });
    await flush();
    expect(seen).toEqual(['stale', null]);
    const msgs = db.listMessages(conv.id);
    expect(msgs.map((m) => m.sender)).toEqual(['user', 'agent']);
    expect(msgs[1].costUsd).toBeCloseTo(0.1);
    expect(db.getSession(conv.id, agent.id)?.claudeSessionId).toBe('sess-new');
  });

  it('does not wipe the stored session id when a turn fails without one', async () => {
    const { app, conv, db, agent } = setup(async () => ({ text: '', blocks: [], sessionId: null, costUsd: 0, error: 'boom' }));
    db.upsertSession({ conversationId: conv.id, agentId: agent.id, claudeSessionId: 'keep', costUsd: 1 });
    await app.request(`/api/conversations/${conv.id}/messages`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'x' }),
    });
    await flush();
    expect(db.getSession(conv.id, agent.id)).toMatchObject({ claudeSessionId: 'keep', costUsd: 1 });
  });

  it('recoverOrphanedTurns posts a system note where a user message never got a reply', async () => {
    const { db, turns, conv, events } = setup();
    db.insertMessage({ conversationId: conv.id, sender: 'user', text: 'hello?' });
    turns.recoverOrphanedTurns();
    const msgs = db.listMessages(conv.id);
    expect(msgs.at(-1)?.sender).toBe('system');
    expect(msgs.at(-1)?.text).toMatch(/restart/i);
    expect(events.at(-1)?.type).toBe('message.created');
    turns.recoverOrphanedTurns();
    expect(db.listMessages(conv.id)).toHaveLength(2);
  });

  it('creates an agent with its direct conversation and mkdirs the working dir', async () => {
    const { call, db, dataDir } = setup();
    const dir = join(dataDir, 'new-workspace');
    const res = await call('POST', '/api/agents', { name: 'Planner', avatar: '🗺️', persona: 'plans', workingDir: dir, maxBudgetUsd: 1 });
    expect(res.status).toBe(201);
    const { agent, conversation } = await res.json();
    expect(agent).toMatchObject({ name: 'Planner', slug: 'planner', workingDir: dir, maxBudgetUsd: 1 });
    expect(conversation).toMatchObject({ kind: 'direct', title: 'Planner' });
    expect(db.getConversation(conversation.id)?.members[0].id).toBe(agent.id);
    expect(existsSync(dir)).toBe(true);
  });

  it('rejects a missing name or a relative working dir with 400', async () => {
    const { call } = setup();
    expect((await call('POST', '/api/agents', { workingDir: '/tmp/x' })).status).toBe(400);
    expect((await call('POST', '/api/agents', { name: 'X', workingDir: 'relative/dir' })).status).toBe(400);
  });

  it('updates an agent and the next turn uses the new persona', async () => {
    const personas: string[] = [];
    const { call, agent, conv } = setup(async (i) => {
      personas.push(i.agent.persona);
      return { text: 'ok', blocks: [{ type: 'text', text: 'ok' }], sessionId: 's', costUsd: 0, error: null };
    });
    const res = await call('PUT', `/api/agents/${agent.id}`, { persona: 'be grumpy', name: 'Grump' });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ persona: 'be grumpy', slug: 'grump' });
    expect((await call('PUT', '/api/agents/nope', { persona: 'x' })).status).toBe(404);
    await call('POST', `/api/conversations/${conv.id}/messages`, { text: 'hi' });
    await flush();
    expect(personas).toEqual(['be grumpy']);
  });

  it('renaming an agent renames its direct conversation', async () => {
    const { call, agent, conv } = setup();
    await call('PUT', `/api/agents/${agent.id}`, { name: 'Renamed' });
    const convs = await (await call('GET', '/api/conversations')).json();
    expect(convs.find((c: { id: string }) => c.id === conv.id).title).toBe('Renamed');
  });

  it('returns 400 when the working directory cannot be created', async () => {
    const { call, dataDir } = setup();
    writeFileSync(join(dataDir, 'a-file'), 'x');
    const res = await call('POST', '/api/agents', { name: 'Bad', workingDir: join(dataDir, 'a-file', 'sub') });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/working directory/i);
  });

  it('deletes an agent and its conversation, but refuses while a turn is running', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const { call, agent, conv, db } = setup(async () => { await gate; return { text: 'x', blocks: [], sessionId: 's', costUsd: 0, error: null }; });
    await call('POST', `/api/conversations/${conv.id}/messages`, { text: 'hi' });
    expect((await call('DELETE', `/api/agents/${agent.id}`)).status).toBe(409);
    release();
    await flush();
    expect((await call('DELETE', `/api/agents/${agent.id}`)).status).toBe(204);
    expect(db.getAgent(agent.id)).toBeNull();
    expect(db.listConversations()).toEqual([]);
    expect((await call('DELETE', `/api/agents/${agent.id}`)).status).toBe(404);
  });

  it('reads and writes MEMORY.md, including empty content', async () => {
    const { call, agent, turns } = setup();
    expect(await (await call('GET', `/api/agents/${agent.id}/memory`)).json()).toEqual({ text: '' });
    const put = await call('PUT', `/api/agents/${agent.id}/memory`, { text: '- likes tabs' });
    expect(await put.json()).toEqual({ text: '- likes tabs' });
    expect(readMemory(turns.agentMemoryDir(agent.id))).toBe('- likes tabs');
    await call('PUT', `/api/agents/${agent.id}/memory`, { text: '' });
    expect(await (await call('GET', `/api/agents/${agent.id}/memory`)).json()).toEqual({ text: '' });
    expect((await call('PUT', `/api/agents/${agent.id}/memory`, { text: 5 })).status).toBe(400);
  });

  it('clears history: deletes messages, resets sessions, emits conversation.cleared, refuses while busy', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const { call, conv, db, agent, events } = setup(async () => { await gate; return { text: 'x', blocks: [{ type: 'text', text: 'x' }], sessionId: 's1', costUsd: 0.2, error: null }; });
    await call('POST', `/api/conversations/${conv.id}/messages`, { text: 'hi' });
    expect((await call('DELETE', `/api/conversations/${conv.id}/messages`)).status).toBe(409);
    release();
    await flush();
    expect(db.getSession(conv.id, agent.id)?.claudeSessionId).toBe('s1');
    expect((await call('DELETE', `/api/conversations/${conv.id}/messages`)).status).toBe(204);
    expect(db.listMessages(conv.id)).toEqual([]);
    expect(db.getSession(conv.id, agent.id)).toMatchObject({ claudeSessionId: null, costUsd: 0 });
    expect(events.at(-1)).toEqual({ type: 'conversation.cleared', conversationId: conv.id });
    expect((await call('DELETE', '/api/conversations/nope/messages')).status).toBe(404);
  });

  it('creates a channel with 2+ members and rejects bad input', async () => {
    const { call, db, agent: a } = setup();
    const b = db.createAgent({ name: 'B', workingDir: '/tmp/b' });
    expect((await call('POST', '/api/conversations', { title: '', memberIds: [a.id, b.id] })).status).toBe(400);
    expect((await call('POST', '/api/conversations', { title: 'x', memberIds: [a.id] })).status).toBe(400);
    expect((await call('POST', '/api/conversations', { title: 'x', memberIds: [a.id, 'nope'] })).status).toBe(400);
    const res = await call('POST', '/api/conversations', { title: 'launch', memberIds: [a.id, b.id] });
    expect(res.status).toBe(201);
    const conv = await res.json();
    expect(conv).toMatchObject({ kind: 'group', title: 'launch' });
    expect(conv.members.map((m: { id: string }) => m.id).sort()).toEqual([a.id, b.id].sort());
  });

  it('deletes a channel, refuses direct chats and busy channels', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const { call, db, conv: direct, agent: a } = setup(async () => { await gate; return { text: 'x', blocks: [{ type: 'text', text: 'x' }], sessionId: 's', costUsd: 0, error: null }; });
    const b = db.createAgent({ name: 'B', workingDir: '/tmp/b' });
    const g = await (await call('POST', '/api/conversations', { title: 'g', memberIds: [a.id, b.id] })).json();
    expect((await call('DELETE', `/api/conversations/${direct.id}`)).status).toBe(400);
    await call('POST', `/api/conversations/${g.id}/messages`, { text: '@Bot go' });
    expect((await call('DELETE', `/api/conversations/${g.id}`)).status).toBe(409);
    release();
    await flush();
    expect((await call('DELETE', `/api/conversations/${g.id}`)).status).toBe(204);
    expect(db.getConversation(g.id)).toBeNull();
  });

  it('recoverOrphanedTurns in channels: notes only when a mentioned agent never got to reply', async () => {
    const { db, turns, agent } = setup();
    const b = db.createAgent({ name: 'B', workingDir: '/tmp/b' });
    const quiet = db.createConversation({ kind: 'group', title: 'quiet' });
    db.addMember(quiet.id, agent.id); db.addMember(quiet.id, b.id);
    db.insertMessage({ conversationId: quiet.id, sender: 'user', text: 'thanks all' });
    const lost = db.createConversation({ kind: 'group', title: 'lost' });
    db.addMember(lost.id, agent.id); db.addMember(lost.id, b.id);
    const m = db.insertMessage({ conversationId: lost.id, sender: 'user', text: '@Bot and @B go' });
    db.upsertSession({ conversationId: lost.id, agentId: agent.id, lastSeenMessageId: m.id }); // Bot already caught up; B never ran
    turns.recoverOrphanedTurns();
    expect(db.listMessages(quiet.id)).toHaveLength(1);
    expect(db.listMessages(lost.id).at(-1)?.sender).toBe('system');
  });

  it('updates conversation limits and validates them', async () => {
    const { call, conv, agent } = setup();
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
    const { call, conv, db, agent, events } = setup(async (i) => {
      asked.push(await i.canUseTool!('Bash', { command: 'rm -rf x' }, { signal: i.signal!, suggestions: [], toolUseID: 't1', requestId: 'r1' }));
      return { text: 'done', blocks: [{ type: 'text', text: 'done' }], sessionId: 's', costUsd: 0, error: null };
    });
    await call('POST', `/api/conversations/${conv.id}/messages`, { text: 'clean up' });
    await flush();
    const pending = await (await call('GET', `/api/conversations/${conv.id}/approvals`)).json();
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({ agentId: agent.id, toolName: 'Bash', input: { command: 'rm -rf x' }, status: 'pending' });
    expect(db.listMessages(conv.id)).toHaveLength(1);
    expect(events.some((e) => e.type === 'approval.requested')).toBe(true);
    expect((await call('POST', `/api/approvals/${pending[0].id}`, { decision: 'nope' })).status).toBe(400);
    const res = await call('POST', `/api/approvals/${pending[0].id}`, { decision: 'allow' });
    expect(res.status).toBe(200);
    expect((await res.json()).status).toBe('allowed');
    await flush();
    expect(asked).toEqual([{ behavior: 'allow' }]);
    expect(db.listMessages(conv.id).at(-1)?.text).toBe('done');
    expect((await call('POST', `/api/approvals/${pending[0].id}`, { decision: 'deny' })).status).toBe(409);
    expect((await call('POST', '/api/approvals/nope', { decision: 'deny' })).status).toBe(404);
    expect(await (await call('GET', `/api/conversations/${conv.id}/approvals`)).json()).toEqual([]);
    expect((await call('GET', '/api/conversations/nope/approvals')).status).toBe(404);
  });

  it('stop denies a pending approval, aborts the turn, and notes it', async () => {
    const { call, conv, db, events } = setup(async (i) => {
      const r = await i.canUseTool!('Bash', { command: 'rm -rf x' }, { signal: i.signal!, suggestions: [], toolUseID: 't1', requestId: 'r1' });
      return { text: '', blocks: [], sessionId: 's', costUsd: 0, error: r?.behavior === 'deny' ? 'This operation was aborted' : null };
    });
    await call('POST', `/api/conversations/${conv.id}/messages`, { text: 'clean up' });
    await flush();
    const [pending] = await (await call('GET', `/api/conversations/${conv.id}/approvals`)).json();
    expect((await call('POST', `/api/conversations/${conv.id}/stop`)).status).toBe(204);
    await flush();
    expect(db.getApproval(pending.id)?.status).toBe('denied');
    expect(db.listMessages(conv.id).at(-1)?.text).toMatch(/stopped/i);
    expect(events.at(-1)).toMatchObject({ type: 'turn.error', error: 'stopped' });
    expect((await call('POST', '/api/conversations/nope/stop')).status).toBe(404);
    expect((await call('POST', `/api/conversations/${conv.id}/stop`)).status).toBe(204);
    expect((await call('POST', `/api/conversations/${conv.id}/messages`, { text: 'again' })).status).toBe(201);
  });

  it('creates a worktree agent, refuses a bad repo or branch clash, freezes its settings, removes the worktree on delete', async () => {
    const { call, db, dataDir } = setup();
    const repo = tempRepo();
    expect((await call('POST', '/api/agents', { name: 'x', isolation: 'bogus', workingDir: '/tmp/x' })).status).toBe(400);
    expect((await call('POST', '/api/agents', { name: 'x', isolation: 'worktree', repoPath: 'relative' })).status).toBe(400);
    const bad = await call('POST', '/api/agents', { name: 'WT Bot', isolation: 'worktree', repoPath: '/nonexistent/for/sure' });
    expect(bad.status).toBe(400);
    expect((await bad.json()).error).toMatch(/git repository/);
    expect(db.listAgents()).toHaveLength(1);

    const res = await call('POST', '/api/agents', { name: 'WT Bot', isolation: 'worktree', repoPath: repo });
    expect(res.status).toBe(201);
    const { agent } = await res.json();
    expect(agent).toMatchObject({ isolation: 'worktree', repoPath: repo, branch: 'agent/wt-bot', workingDir: join(dataDir, 'worktrees', agent.id) });
    expect(existsSync(join(agent.workingDir, '.git'))).toBe(true);

    const dup = await call('POST', '/api/agents', { name: 'WT Bot 2', isolation: 'worktree', repoPath: repo, branch: 'agent/wt-bot' });
    expect(dup.status).toBe(400);
    expect((await dup.json()).error).toMatch(/worktree/i);
    expect(db.listAgents()).toHaveLength(2);

    expect((await call('PUT', `/api/agents/${agent.id}`, { branch: 'other' })).status).toBe(400);
    expect((await call('PUT', `/api/agents/${agent.id}`, { isolation: 'dir', workingDir: '/tmp/x' })).status).toBe(400);
    const ok = await call('PUT', `/api/agents/${agent.id}`, { persona: 'fine', isolation: 'worktree', repoPath: repo, branch: 'agent/wt-bot', workingDir: '/elsewhere' });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ persona: 'fine', workingDir: agent.workingDir });

    expect((await call('DELETE', `/api/agents/${agent.id}`)).status).toBe(204);
    expect(existsSync(agent.workingDir)).toBe(false);
    expect(db.getAgent(agent.id)).toBeNull();
  });

  it('channels take an orchestrator at creation and via PUT; it must be a member', async () => {
    const { call, db, agent: a } = setup();
    const b = db.createAgent({ name: 'B', workingDir: '/tmp/b' });
    const c = db.createAgent({ name: 'C', workingDir: '/tmp/c' });
    expect((await call('POST', '/api/conversations', { title: 'x', memberIds: [a.id, b.id], orchestratorId: c.id })).status).toBe(400);
    const res = await call('POST', '/api/conversations', { title: 'x', memberIds: [a.id, b.id], orchestratorId: a.id });
    expect(res.status).toBe(201);
    const conv = await res.json();
    expect(conv.orchestratorId).toBe(a.id);
    expect((await call('PUT', `/api/conversations/${conv.id}`, { orchestratorId: c.id })).status).toBe(400);
    expect((await (await call('PUT', `/api/conversations/${conv.id}`, { orchestratorId: b.id })).json()).orchestratorId).toBe(b.id);
    expect((await (await call('PUT', `/api/conversations/${conv.id}`, { orchestratorId: null })).json()).orchestratorId).toBeNull();
    const none = await call('POST', '/api/conversations', { title: 'y', memberIds: [a.id, b.id] });
    expect((await none.json()).orchestratorId).toBeNull();
  });

  it('the PM always exists, carries a description, and cannot be deleted', async () => {
    const { call, db, dataDir } = setup();
    const pm = ensurePm(db, dataDir);
    expect(pm).toMatchObject({ id: 'pm', name: 'PM', model: 'haiku' });
    expect(pm.description).toMatch(/project manager/i);
    expect(pm.disallowedTools).toContain('Bash');
    expect(ensurePm(db, dataDir).id).toBe('pm');
    expect(db.listAgents().filter((x) => x.id === 'pm')).toHaveLength(1);
    expect(db.conversationsForAgent('pm').filter((c) => c.kind === 'direct')).toHaveLength(1);
    expect((await call('DELETE', '/api/agents/pm')).status).toBe(400);
    expect(db.getAgent('pm')).not.toBeNull();
    const edited = await call('PUT', '/api/agents/pm', { description: '  Routes   work  ', persona: 'terse' });
    expect(await edited.json()).toMatchObject({ description: 'Routes work', persona: 'terse' });
  });

  it('a direct chat whose AGENT.md disappeared can be deleted', async () => {
    const { call, db, conv, agent } = setup();
    expect((await call('DELETE', `/api/conversations/${conv.id}`)).status).toBe(400);
    db.agents.delete(agent.id); // e.g. removed by hand in the data folder
    expect(db.getConversation(conv.id)?.members).toEqual([]);
    expect((await call('DELETE', `/api/conversations/${conv.id}`)).status).toBe(204);
    expect(db.getConversation(conv.id)).toBeNull();
  });

  it('lists and imports Claude Code subagent files, skipping names that already exist', async () => {
    const { call, db, dataDir, importDir } = setup();
    writeFileSync(join(importDir, 'bot.md'), '---\nname: Bot\ndescription: dup of the seeded one\n---\nx');
    writeFileSync(join(importDir, 'planner.md'), '---\nname: Planner\ndescription: plans things\nmodel: sonnet\n---\nYou plan.');
    const list = await (await call('GET', '/api/import/agents')).json();
    expect(list).toEqual([
      { file: 'bot.md', name: 'Bot', description: 'dup of the seeded one', model: null, imported: true },
      { file: 'planner.md', name: 'Planner', description: 'plans things', model: 'sonnet', imported: false },
    ]);
    expect((await call('POST', '/api/import/agents', { files: [], workingDir: '/tmp' })).status).toBe(400);
    expect((await call('POST', '/api/import/agents', { files: ['planner.md'], workingDir: 'relative' })).status).toBe(400);
    expect((await call('POST', '/api/import/agents', { files: ['../x.md'], workingDir: '/tmp' })).status).toBe(400);
    const work = join(dataDir, 'imported-work');
    const res = await call('POST', '/api/import/agents', { files: ['planner.md', 'bot.md'], workingDir: work });
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.created.map((a: { name: string }) => a.name)).toEqual(['Planner']);
    expect(body.skipped).toEqual(['bot.md']);
    expect(body.created[0]).toMatchObject({ persona: 'You plan.', model: 'sonnet', workingDir: work });
    expect(existsSync(work)).toBe(true);
    expect(db.listConversations().map((c) => c.title)).toEqual(['Bot', 'Planner']);
  });

  it('search returns hits with conversation titles and survives punctuation', async () => {
    const { call, conv, db } = setup();
    db.insertMessage({ conversationId: conv.id, sender: 'user', text: 'deploy the "widget" service' });
    const hits = await (await call('GET', '/api/search?q=widget')).json();
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ conversationTitle: 'Bot', message: { text: 'deploy the "widget" service' } });
    expect((await call('GET', '/api/search?q=%22*%22')).status).toBe(200);
    expect(await (await call('GET', '/api/search?q=')).json()).toEqual([]);
  });
});
