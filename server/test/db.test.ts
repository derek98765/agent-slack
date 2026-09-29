import { beforeEach, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AgentStore } from '../src/agents.ts';
import { Db, openTestDb, TEST_MACHINE } from '../src/db.ts';
import { importSqlite } from '../src/importSqlite.ts';
import { TaskStore } from '../src/tasks.ts';

/** An old SQLite app.db on disk, made with `ddl`, for the import tests. */
function oldSqlite(ddl: string): string {
  const path = join(mkdtempSync(join(tmpdir(), 'old-')), 'app.db');
  const lite = new Database(path);
  lite.exec(ddl);
  lite.close();
  return path;
}

let db: Db;
beforeEach(async () => {
  db = (await openTestDb());
});

describe('agents', () => {
  it('creates an agent with defaults and a slug', async () => {
    const a = db.createAgent({ name: 'Code Reviewer' });
    expect(a.id).toBeTruthy();
    expect(a.slug).toBe('code-reviewer');
    expect(a.askPatterns).toEqual(['Bash(rm *)', 'Bash(git push *)']);
    expect(db.getAgent(a.id)).toEqual(a);
    expect(db.listAgents()).toHaveLength(1);
  });

  it('updates fields and re-slugs on rename', async () => {
    const a = db.createAgent({ name: 'Old Name' });
    const u = db.updateAgent(a.id, { name: 'New Name', persona: 'p2', maxBudgetUsd: 3, askPatterns: ['Bash(rm *)'] });
    expect(u).toMatchObject({ name: 'New Name', slug: 'new-name', persona: 'p2', maxBudgetUsd: 3, askPatterns: ['Bash(rm *)'] });
    expect(u!.updatedAt >= a.updatedAt).toBe(true);
    expect(db.updateAgent('nope', { name: 'x' })).toBeNull();
  });

  it('deletes an agent and cascades its direct conversations', async () => {
    const a = db.createAgent({ name: 'A' });
    const b = db.createAgent({ name: 'B' });
    const direct = (await db.createConversation({ kind: 'direct', title: 'A' }));
    (await db.addMember(direct.id, a.id));
    const group = (await db.createConversation({ kind: 'group', title: 'G' }));
    (await db.addMember(group.id, a.id));
    (await db.addMember(group.id, b.id));
    (await db.insertMessage({ conversationId: direct.id, sender: 'user', text: 'hi' }));
    (await db.upsertSession({ conversationId: direct.id, agentId: a.id, claudeSessionId: 's' }));
    expect((await db.conversationsForAgent(a.id)).map((c) => c.id).sort()).toEqual([direct.id, group.id].sort());

    (await db.deleteAgent(a.id));
    expect(db.getAgent(a.id)).toBeNull();
    expect((await db.getConversation(direct.id))).toBeNull();
    expect((await db.listMessages(direct.id))).toEqual([]);
    expect((await db.getSession(direct.id, a.id))).toBeNull();
    expect((await db.getConversation(group.id))?.members.map((m) => m.id)).toEqual([b.id]);
  });
});

describe('stage 7 columns', () => {
  it('stores message kind, deletes a message; the admin member is the orchestrator', async () => {
    const a = db.createAgent({ name: 'PM' });
    const b = db.createAgent({ name: 'B' });
    const c = (await db.createConversation({ kind: 'group', title: 'G' }));
    (await db.addMember(c.id, a.id)); (await db.addMember(c.id, b.id));
    expect(c.orchestratorId).toBeNull();
    const m = (await db.insertMessage({ conversationId: c.id, sender: 'agent', agentId: a.id, kind: 'routing', text: '@QA: test it' }));
    expect((await db.listMessages(c.id))[0]).toMatchObject({ kind: 'routing', text: '@QA: test it' });
    expect((await db.insertMessage({ conversationId: c.id, sender: 'user', text: 'hi' })).kind).toBe('chat');
    (await db.deleteMessage(m.id));
    expect((await db.listMessages(c.id)).map((x) => x.text)).toEqual(['hi']);
    // The orchestrator is whoever holds the admin badge, when it is a member (stage 39).
    await db.setSetting('admin_id', a.id); await db.loadAdmin();
    expect((await db.getConversation(c.id))?.orchestratorId).toBe(a.id);
    expect((await db.getConversation(c.id))?.members.find((x) => x.id === a.id)?.admin).toBe(true);
    (await db.removeMember(c.id, a.id));
    expect((await db.getConversation(c.id))?.orchestratorId).toBeNull();
  });

  it('imports a SQLite database made before the newer columns existed, filling in their defaults', async () => {
    const path = oldSqlite(`CREATE TABLE conversations (id TEXT PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL,
      max_agent_turns INTEGER NOT NULL DEFAULT 4, max_cost_usd REAL, created_at TEXT NOT NULL);
      CREATE TABLE messages (id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL, seq INTEGER NOT NULL, sender TEXT NOT NULL,
      agent_id TEXT, text TEXT NOT NULL, blocks TEXT NOT NULL, cost_usd REAL, created_at TEXT NOT NULL);
      INSERT INTO conversations (id, kind, title, created_at) VALUES ('c1', 'group', 'old', 'x');
      INSERT INTO messages VALUES ('m1', 'c1', 7, 'user', NULL, 'legacy', '[]', NULL, 'x');`);
    const { tables } = await importSqlite(db.sql, path, db.agents, TEST_MACHINE);
    expect(tables).toEqual({ conversations: 1, messages: 1 });
    expect((await db.getConversation('c1'))).toMatchObject({ orchestratorId: null, mode: 'work', discussRounds: 2 });
    expect((await db.listMessages('c1'))[0]).toMatchObject({ kind: 'chat', text: 'legacy' });
    // Numbering continues after the imported messages, and what was there counts as read.
    const next = await db.insertMessage({ conversationId: 'c1', sender: 'user', kind: 'routing', text: 'r' });
    expect(next.kind).toBe('routing');
    expect((await db.sql.one<{ seq: number }>('SELECT seq FROM messages WHERE id = $1', [next.id]))!.seq).toBe(8);
    expect(await db.sql.many('SELECT * FROM conversation_reads')).toEqual([{ conversation_id: 'c1', last_read_seq: 7 }]);
  });

  it('a merge import adds only what is missing and numbers the new messages after the existing ones', async () => {
    const c = await db.createConversation({ kind: 'direct', title: 'Here' });
    await db.insertMessage({ conversationId: c.id, sender: 'user', text: 'mine' });
    const path = oldSqlite(`CREATE TABLE conversations (id TEXT PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL,
      max_agent_turns INTEGER NOT NULL DEFAULT 4, max_cost_usd REAL, created_at TEXT NOT NULL);
      CREATE TABLE messages (id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL, seq INTEGER NOT NULL, sender TEXT NOT NULL,
      agent_id TEXT, text TEXT NOT NULL, blocks TEXT NOT NULL, cost_usd REAL, created_at TEXT NOT NULL);
      INSERT INTO conversations VALUES ('${c.id}', 'direct', 'Dup', 4, NULL, 'x'), ('c2', 'direct', 'Theirs', 4, NULL, 'x');
      INSERT INTO messages VALUES ('m1', 'c2', 1, 'user', NULL, 'theirs', '[]', NULL, 'x');`);
    const { tables } = await importSqlite(db.sql, path, db.agents, TEST_MACHINE, { merge: true });
    expect(tables).toEqual({ conversations: 1, messages: 1 });
    expect((await db.getConversation(c.id))?.title).toBe('Here');
    expect((await db.sql.one<{ seq: number }>("SELECT seq FROM messages WHERE id = 'm1'"))!.seq).toBe(2);
  });
});

describe('stage 9 migration', () => {
  it('imports a pre-stage-9 sessions table and moves channels, sessions and agents into one Default workspace', async () => {
    const path = oldSqlite(`
      CREATE TABLE conversations (id TEXT PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL,
        max_agent_turns INTEGER NOT NULL DEFAULT 4, max_cost_usd REAL, created_at TEXT NOT NULL);
      CREATE TABLE agent_sessions (conversation_id TEXT NOT NULL, agent_id TEXT NOT NULL, claude_session_id TEXT,
        last_seen_message_id TEXT, cost_usd REAL NOT NULL DEFAULT 0, updated_at TEXT NOT NULL, PRIMARY KEY (conversation_id, agent_id));
      INSERT INTO conversations VALUES ('g1', 'group', 'launch', 4, NULL, 't'), ('d1', 'direct', 'Bot', 4, NULL, 't');
      INSERT INTO agent_sessions VALUES ('g1', 'a1', 'sess-g', 'm3', 0.5, 't'), ('d1', 'a1', 'sess-d', NULL, 0.1, 't');`);
    const store = new AgentStore(mkdtempSync(join(tmpdir(), 'agents-')));
    const file = (id: string, dir: string) => { mkdirSync(join(store.dir, id)); writeFileSync(store.path(id), `---\nname: ${id}\nworkingDir: ${dir}\n---\n`); };
    file('a1', '/tmp/proj'); file('a2', '/tmp/proj'); file('a3', '/tmp/other');
    const db = new Db((await openTestDb()).sql, store, TEST_MACHINE);
    await importSqlite(db.sql, path, store, TEST_MACHINE);
    // Old rows are readable in the '' scope before the migration runs.
    expect((await db.getSession('g1', 'a1'))).toMatchObject({ workspaceId: '', claudeSessionId: 'sess-g', lastSeenMessageId: 'm3', costUsd: 0.5 });
    const ws = (await db.ensureDefaultWorkspace('/tmp/fallback'))!;
    expect(ws).toMatchObject({ name: 'Default', path: '/tmp/proj' });
    expect((await db.getSetting('selected_workspace_id'))).toBe(ws.id);
    expect((await db.getConversation('g1'))).toMatchObject({ workspaceId: ws.id, branch: null });
    expect((await db.getConversation('d1'))?.workspaceId).toBeNull();
    expect((await db.getSession('g1', 'a1', ws.id))).toMatchObject({ claudeSessionId: 'sess-g', lastSeenMessageId: 'm3', costUsd: 0.5 });
    expect((await db.getSession('d1', 'a1', ws.id))?.claudeSessionId).toBe('sess-d');
    expect((await db.getSession('g1', 'a1'))).toBeNull();
    expect((await db.ensureDefaultWorkspace('/tmp/fallback'))).toBeNull(); // idempotent
    expect((await db.listWorkspaces())).toHaveLength(1);
  });

  it('a fresh database with nothing to migrate gets no Default workspace', async () => {
    expect((await db.ensureDefaultWorkspace('/tmp/x'))).toBeNull();
    expect((await db.listWorkspaces())).toEqual([]);
  });

  it('workspaces, worktrees and settings round-trip; deleting a workspace removes its channels and sessions', async () => {
    const ws = (await db.createWorkspace({ name: 'W', path: '/tmp/w' }));
    expect(ws.color).toMatch(/^#[0-9A-F]{6}$/i);
    expect((await db.updateWorkspace(ws.id, { name: 'W2' }))).toMatchObject({ name: 'W2', color: ws.color });
    (await db.registerWorktree({ workspaceId: ws.id, branch: 'chat/x', path: '/tmp/wt' }));
    expect((await db.listWorktrees(ws.id))).toEqual([expect.objectContaining({ branch: 'chat/x', path: '/tmp/wt' })]);
    const a = db.createAgent({ name: 'A' });
    const chan = (await db.createConversation({ kind: 'group', title: 'c', workspaceId: ws.id, branch: 'feature/x' }));
    const dm = (await db.createConversation({ kind: 'direct', title: 'A' }));
    (await db.upsertSession({ conversationId: dm.id, agentId: a.id, workspaceId: ws.id, claudeSessionId: 's' }));
    (await db.upsertSession({ conversationId: dm.id, agentId: a.id, workspaceId: 'other', claudeSessionId: 's2' }));
    (await db.setSetting('selected_workspace_id', ws.id));
    expect((await db.conversationsInWorkspace(ws.id)).map((c) => c.id)).toEqual([chan.id]);
    (await db.deleteWorkspace(ws.id));
    expect((await db.getConversation(chan.id))).toBeNull();
    expect((await db.getConversation(dm.id))).not.toBeNull();
    expect((await db.getSession(dm.id, a.id, ws.id))).toBeNull();
    expect((await db.getSession(dm.id, a.id, 'other'))?.claudeSessionId).toBe('s2');
    expect((await db.listWorktrees(ws.id))).toEqual([]);
    expect((await db.getSetting('selected_workspace_id'))).toBeNull();
  });
});

describe('stage 16 task columns', () => {
  it('imports an old board without the stage 16 columns and links a channel to its task', async () => {
    const path = oldSqlite(`CREATE TABLE tasks (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL, assignee TEXT, priority TEXT NOT NULL, branch TEXT, conversation_id TEXT,
      position REAL NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      INSERT INTO tasks VALUES ('t1', 'ws', 'Old', '', 'backlog', NULL, 'medium', NULL, NULL, 1, 'x', 'x');`);
    const reopened = db;
    await importSqlite(reopened.sql, path, reopened.agents, TEST_MACHINE);
    const tasks = new TaskStore(reopened.sql);
    expect((await tasks.get('t1'))).toMatchObject({ title: 'Old', prUrl: null, lastReport: null, startError: null, channel: null });
    const conv = (await reopened.createConversation({ kind: 'group', title: 'task-old' }));
    expect((await reopened.getConversation(conv.id))!.taskId).toBeNull();
    (await tasks.update('t1', { conversationId: conv.id }));
    expect((await reopened.getConversation(conv.id))!.taskId).toBe('t1');
    (await reopened.insertMessage({ conversationId: conv.id, sender: 'agent', text: 'x', costUsd: 0.5 }));
    expect((await tasks.get('t1'))!.channel).toEqual({ memberIds: [], costUsd: 0.5 });
    expect((await tasks.setMeta('t1', { prUrl: 'https://github.com/x/y/pull/1' }))!.prUrl).toBe('https://github.com/x/y/pull/1');
  });
});
