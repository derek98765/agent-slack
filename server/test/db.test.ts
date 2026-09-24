import { beforeEach, describe, expect, it } from 'vitest';
import { Db, openDb } from '../src/db.ts';

let db: Db;
beforeEach(() => {
  db = openDb(':memory:');
});

describe('agents', () => {
  it('creates an agent with defaults and a slug', () => {
    const a = db.createAgent({ name: 'Code Reviewer', workingDir: '/tmp/x' });
    expect(a.id).toBeTruthy();
    expect(a.slug).toBe('code-reviewer');
    expect(a.isolation).toBe('dir');
    expect(a.askPatterns).toEqual(['Bash(rm *)', 'Bash(git push *)']);
    expect(db.getAgent(a.id)).toEqual(a);
    expect(db.listAgents()).toHaveLength(1);
  });

  it('updates fields and re-slugs on rename', () => {
    const a = db.createAgent({ name: 'Old Name', workingDir: '/tmp/x' });
    const u = db.updateAgent(a.id, { name: 'New Name', persona: 'p2', maxBudgetUsd: 3, askPatterns: ['Bash(rm *)'] });
    expect(u).toMatchObject({ name: 'New Name', slug: 'new-name', persona: 'p2', maxBudgetUsd: 3, askPatterns: ['Bash(rm *)'] });
    expect(u!.updatedAt >= a.updatedAt).toBe(true);
    expect(db.updateAgent('nope', { name: 'x' })).toBeNull();
  });

  it('deletes an agent and cascades its direct conversations', () => {
    const a = db.createAgent({ name: 'A', workingDir: '/tmp/a' });
    const b = db.createAgent({ name: 'B', workingDir: '/tmp/b' });
    const direct = db.createConversation({ kind: 'direct', title: 'A' });
    db.addMember(direct.id, a.id);
    const group = db.createConversation({ kind: 'group', title: 'G' });
    db.addMember(group.id, a.id);
    db.addMember(group.id, b.id);
    db.insertMessage({ conversationId: direct.id, sender: 'user', text: 'hi' });
    db.upsertSession({ conversationId: direct.id, agentId: a.id, claudeSessionId: 's' });
    expect(db.conversationsForAgent(a.id).map((c) => c.id).sort()).toEqual([direct.id, group.id].sort());

    db.deleteAgent(a.id);
    expect(db.getAgent(a.id)).toBeNull();
    expect(db.getConversation(direct.id)).toBeNull();
    expect(db.listMessages(direct.id)).toEqual([]);
    expect(db.getSession(direct.id, a.id)).toBeNull();
    expect(db.getConversation(group.id)?.members.map((m) => m.id)).toEqual([b.id]);
  });
});

describe('stage 7 columns', () => {
  it('stores message kind, deletes a message, and keeps an orchestrator per conversation', () => {
    const a = db.createAgent({ name: 'PM', workingDir: '/tmp/a' });
    const b = db.createAgent({ name: 'B', workingDir: '/tmp/b' });
    const c = db.createConversation({ kind: 'group', title: 'G' });
    db.addMember(c.id, a.id); db.addMember(c.id, b.id);
    expect(c.orchestratorId).toBeNull();
    const m = db.insertMessage({ conversationId: c.id, sender: 'agent', agentId: a.id, kind: 'routing', text: '@QA: test it' });
    expect(db.listMessages(c.id)[0]).toMatchObject({ kind: 'routing', text: '@QA: test it' });
    expect(db.insertMessage({ conversationId: c.id, sender: 'user', text: 'hi' }).kind).toBe('chat');
    db.deleteMessage(m.id);
    expect(db.listMessages(c.id).map((x) => x.text)).toEqual(['hi']);
    expect(db.updateConversation(c.id, { orchestratorId: a.id })?.orchestratorId).toBe(a.id);
    expect(db.updateConversation(c.id, { maxAgentTurns: 2 })?.orchestratorId).toBe(a.id);
    db.deleteAgent(a.id);
    expect(db.getConversation(c.id)?.orchestratorId).toBeNull();
  });

  it('adds the new columns to a database created before they existed', () => {
    const old = openDb(':memory:');
    old.sql.exec('DROP TABLE messages; DROP TABLE conversations;');
    old.sql.exec(`CREATE TABLE conversations (id TEXT PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL,
      max_agent_turns INTEGER NOT NULL DEFAULT 4, max_cost_usd REAL, created_at TEXT NOT NULL);
      CREATE TABLE messages (id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL, seq INTEGER NOT NULL, sender TEXT NOT NULL,
      agent_id TEXT, text TEXT NOT NULL, blocks TEXT NOT NULL, cost_usd REAL, created_at TEXT NOT NULL);
      INSERT INTO conversations (id, kind, title, created_at) VALUES ('c1', 'group', 'old', 'x');
      INSERT INTO messages VALUES ('m1', 'c1', 1, 'user', NULL, 'legacy', '[]', NULL, 'x');`);
    const upgraded = new Db(old.sql, old.agents);
    expect(upgraded.getConversation('c1')).toMatchObject({ orchestratorId: null });
    expect(upgraded.listMessages('c1')[0]).toMatchObject({ kind: 'chat', text: 'legacy' });
    expect(upgraded.insertMessage({ conversationId: 'c1', sender: 'user', kind: 'routing', text: 'r' }).kind).toBe('routing');
  });
});

describe('conversations and members', () => {
  it('creates a direct conversation and lists members', () => {
    const a = db.createAgent({ name: 'A', workingDir: '/tmp/a' });
    const c = db.createConversation({ kind: 'direct', title: 'A' });
    db.addMember(c.id, a.id);
    const got = db.getConversation(c.id);
    expect(got?.members.map((m) => m.id)).toEqual([a.id]);
    expect(db.listConversations()).toHaveLength(1);
    expect(c.maxAgentTurns).toBe(4);
  });
});

describe('messages', () => {
  it('inserts and lists messages in order with blocks round-tripped', () => {
    const c = db.createConversation({ kind: 'direct', title: 'x' });
    const m1 = db.insertMessage({ conversationId: c.id, sender: 'user', text: 'hello' });
    const m2 = db.insertMessage({
      conversationId: c.id,
      sender: 'agent',
      agentId: null,
      text: 'hi',
      blocks: [{ type: 'tool_use', id: 't1', name: 'Read', input: { file_path: '/x' } }],
      costUsd: 0.01,
    });
    const list = db.listMessages(c.id);
    expect(list.map((m) => m.id)).toEqual([m1.id, m2.id]);
    expect(list[1].blocks[0]).toEqual({ type: 'tool_use', id: 't1', name: 'Read', input: { file_path: '/x' } });
    expect(list[0].blocks).toEqual([{ type: 'text', text: 'hello' }]);
    db.deleteMessages(c.id);
    expect(db.listMessages(c.id)).toEqual([]);
  });

  it('searches message text with FTS', () => {
    const c = db.createConversation({ kind: 'direct', title: 'x' });
    db.insertMessage({ conversationId: c.id, sender: 'user', text: 'the quick brown fox' });
    db.insertMessage({ conversationId: c.id, sender: 'user', text: 'nothing here' });
    expect(db.searchMessages('brown').map((m) => m.text)).toEqual(['the quick brown fox']);
  });
});

describe('sessions', () => {
  it('upserts and stores the latest cumulative cost', () => {
    const a = db.createAgent({ name: 'A', workingDir: '/tmp/a' });
    const c = db.createConversation({ kind: 'direct', title: 'A' });
    expect(db.getSession(c.id, a.id)).toBeNull();
    db.upsertSession({ conversationId: c.id, agentId: a.id, claudeSessionId: 's1', costUsd: 0.5 });
    const s = db.upsertSession({ conversationId: c.id, agentId: a.id, costUsd: 0.75 });
    expect(s.claudeSessionId).toBe('s1');
    expect(s.costUsd).toBeCloseTo(0.75);
    expect(db.upsertSession({ conversationId: c.id, agentId: a.id }).costUsd).toBeCloseTo(0.75);
    db.upsertSession({ conversationId: c.id, agentId: a.id, claudeSessionId: null });
    expect(db.getSession(c.id, a.id)?.claudeSessionId).toBeNull();
  });

  it('resetSessions clears session id, cost and last-seen for a conversation', () => {
    const a = db.createAgent({ name: 'A', workingDir: '/tmp/a' });
    const c = db.createConversation({ kind: 'direct', title: 'A' });
    db.upsertSession({ conversationId: c.id, agentId: a.id, claudeSessionId: 's1', costUsd: 2, lastSeenMessageId: 'm1' });
    db.resetSessions(c.id);
    expect(db.getSession(c.id, a.id)).toMatchObject({ claudeSessionId: null, costUsd: 0, lastSeenMessageId: null });
  });
});
