import { beforeEach, describe, expect, it } from 'vitest';
import { Db, openDb } from '../src/db.ts';

let db: Db;
beforeEach(() => {
  db = openDb(':memory:');
});

describe('agents', () => {
  it('creates an agent with defaults and a slug', () => {
    const a = db.createAgent({ name: 'Code Reviewer' });
    expect(a.id).toBeTruthy();
    expect(a.slug).toBe('code-reviewer');
    expect(a.askPatterns).toEqual(['Bash(rm *)', 'Bash(git push *)']);
    expect(db.getAgent(a.id)).toEqual(a);
    expect(db.listAgents()).toHaveLength(1);
  });

  it('updates fields and re-slugs on rename', () => {
    const a = db.createAgent({ name: 'Old Name' });
    const u = db.updateAgent(a.id, { name: 'New Name', persona: 'p2', maxBudgetUsd: 3, askPatterns: ['Bash(rm *)'] });
    expect(u).toMatchObject({ name: 'New Name', slug: 'new-name', persona: 'p2', maxBudgetUsd: 3, askPatterns: ['Bash(rm *)'] });
    expect(u!.updatedAt >= a.updatedAt).toBe(true);
    expect(db.updateAgent('nope', { name: 'x' })).toBeNull();
  });

  it('deletes an agent and cascades its direct conversations', () => {
    const a = db.createAgent({ name: 'A' });
    const b = db.createAgent({ name: 'B' });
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
    const a = db.createAgent({ name: 'PM' });
    const b = db.createAgent({ name: 'B' });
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
    const a = db.createAgent({ name: 'A' });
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
    const a = db.createAgent({ name: 'A' });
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
    const a = db.createAgent({ name: 'A' });
    const c = db.createConversation({ kind: 'direct', title: 'A' });
    db.upsertSession({ conversationId: c.id, agentId: a.id, claudeSessionId: 's1', costUsd: 2, lastSeenMessageId: 'm1' });
    db.resetSessions(c.id);
    expect(db.getSession(c.id, a.id)).toMatchObject({ claudeSessionId: null, costUsd: 0, lastSeenMessageId: null });
  });
});

describe('stage 9 migration', () => {
  it('rebuilds a pre-stage-9 sessions table and moves channels, sessions and agents into one Default workspace', async () => {
    const Database = (await import('better-sqlite3')).default;
    const { AgentStore } = await import('../src/agents.ts');
    const { mkdtempSync, mkdirSync, writeFileSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const sql = new Database(':memory:');
    sql.exec(`
      CREATE TABLE conversations (id TEXT PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL,
        max_agent_turns INTEGER NOT NULL DEFAULT 4, max_cost_usd REAL, created_at TEXT NOT NULL);
      CREATE TABLE agent_sessions (conversation_id TEXT NOT NULL, agent_id TEXT NOT NULL, claude_session_id TEXT,
        last_seen_message_id TEXT, cost_usd REAL NOT NULL DEFAULT 0, updated_at TEXT NOT NULL, PRIMARY KEY (conversation_id, agent_id));
      INSERT INTO conversations VALUES ('g1', 'group', 'launch', 4, NULL, 't'), ('d1', 'direct', 'Bot', 4, NULL, 't');
      INSERT INTO agent_sessions VALUES ('g1', 'a1', 'sess-g', 'm3', 0.5, 't'), ('d1', 'a1', 'sess-d', NULL, 0.1, 't');`);
    const store = new AgentStore(mkdtempSync(join(tmpdir(), 'agents-')));
    const file = (id: string, dir: string) => { mkdirSync(join(store.dir, id)); writeFileSync(store.path(id), `---\nname: ${id}\nworkingDir: ${dir}\n---\n`); };
    file('a1', '/tmp/proj'); file('a2', '/tmp/proj'); file('a3', '/tmp/other');
    const db = new Db(sql, store);
    // Old rows are readable in the '' scope before the migration runs.
    expect(db.getSession('g1', 'a1')).toMatchObject({ workspaceId: '', claudeSessionId: 'sess-g', lastSeenMessageId: 'm3', costUsd: 0.5 });
    const ws = db.ensureDefaultWorkspace('/tmp/fallback')!;
    expect(ws).toMatchObject({ name: 'Default', path: '/tmp/proj' });
    expect(db.getSetting('selected_workspace_id')).toBe(ws.id);
    expect(db.getConversation('g1')).toMatchObject({ workspaceId: ws.id, branch: null });
    expect(db.getConversation('d1')?.workspaceId).toBeNull();
    expect(db.getSession('g1', 'a1', ws.id)).toMatchObject({ claudeSessionId: 'sess-g', lastSeenMessageId: 'm3', costUsd: 0.5 });
    expect(db.getSession('d1', 'a1', ws.id)?.claudeSessionId).toBe('sess-d');
    expect(db.getSession('g1', 'a1')).toBeNull();
    expect(db.ensureDefaultWorkspace('/tmp/fallback')).toBeNull(); // idempotent
    expect(db.listWorkspaces()).toHaveLength(1);
  });

  it('a fresh database with nothing to migrate gets no Default workspace', () => {
    expect(db.ensureDefaultWorkspace('/tmp/x')).toBeNull();
    expect(db.listWorkspaces()).toEqual([]);
  });

  it('workspaces, worktrees and settings round-trip; deleting a workspace removes its channels and sessions', () => {
    const ws = db.createWorkspace({ name: 'W', path: '/tmp/w' });
    expect(ws.color).toMatch(/^#[0-9A-F]{6}$/i);
    expect(db.updateWorkspace(ws.id, { name: 'W2' })).toMatchObject({ name: 'W2', color: ws.color });
    db.registerWorktree({ workspaceId: ws.id, branch: 'chat/x', path: '/tmp/wt' });
    expect(db.listWorktrees(ws.id)).toEqual([expect.objectContaining({ branch: 'chat/x', path: '/tmp/wt' })]);
    const a = db.createAgent({ name: 'A' });
    const chan = db.createConversation({ kind: 'group', title: 'c', workspaceId: ws.id, branch: 'feature/x' });
    const dm = db.createConversation({ kind: 'direct', title: 'A' });
    db.upsertSession({ conversationId: dm.id, agentId: a.id, workspaceId: ws.id, claudeSessionId: 's' });
    db.upsertSession({ conversationId: dm.id, agentId: a.id, workspaceId: 'other', claudeSessionId: 's2' });
    db.setSetting('selected_workspace_id', ws.id);
    expect(db.conversationsInWorkspace(ws.id).map((c) => c.id)).toEqual([chan.id]);
    db.deleteWorkspace(ws.id);
    expect(db.getConversation(chan.id)).toBeNull();
    expect(db.getConversation(dm.id)).not.toBeNull();
    expect(db.getSession(dm.id, a.id, ws.id)).toBeNull();
    expect(db.getSession(dm.id, a.id, 'other')?.claudeSessionId).toBe('s2');
    expect(db.listWorktrees(ws.id)).toEqual([]);
    expect(db.getSetting('selected_workspace_id')).toBeNull();
  });
});

describe('stage 16 task columns', () => {
  it('adds the new task columns to an old board and links a channel to its task', async () => {
    const { default: Database } = await import('better-sqlite3');
    const { mkdtempSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { TaskStore } = await import('../src/tasks.ts');
    const path = join(mkdtempSync(join(tmpdir(), 'old-')), 'app.db');
    const old = new Database(path);
    old.exec(`CREATE TABLE tasks (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL, assignee TEXT, priority TEXT NOT NULL, branch TEXT, conversation_id TEXT,
      position REAL NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      INSERT INTO tasks VALUES ('t1', 'ws', 'Old', '', 'backlog', NULL, 'medium', NULL, NULL, 1, 'x', 'x');`);
    old.close();
    const reopened = openDb(path);
    const tasks = new TaskStore(reopened.sql);
    expect(tasks.get('t1')).toMatchObject({ title: 'Old', prUrl: null, lastReport: null, startError: null, channel: null });
    const conv = reopened.createConversation({ kind: 'group', title: 'task-old' });
    expect(reopened.getConversation(conv.id)!.taskId).toBeNull();
    tasks.update('t1', { conversationId: conv.id });
    expect(reopened.getConversation(conv.id)!.taskId).toBe('t1');
    reopened.insertMessage({ conversationId: conv.id, sender: 'agent', text: 'x', costUsd: 0.5 });
    expect(tasks.get('t1')!.channel).toEqual({ memberIds: [], costUsd: 0.5 });
    expect(tasks.setMeta('t1', { prUrl: 'https://github.com/x/y/pull/1' })!.prUrl).toBe('https://github.com/x/y/pull/1');
  });
});
