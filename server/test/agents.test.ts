import { afterEach, describe, expect, it, vi } from 'vitest';
import Database from 'better-sqlite3';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AgentStore, parseAgentFile, serializeAgent } from '../src/agents.ts';
import { importSqlite } from '../src/importSqlite.ts';
import { openTestDb, TEST_MACHINE } from '../src/db.ts';
import type { Agent } from 'shared';

const dir = () => mkdtempSync(join(tmpdir(), 'agents-'));

describe('AGENT.md format', () => {
  it('round-trips every field, including a persona with --- lines and null model/budget', async () => {
    const a: Agent = {
      id: 'abc', name: 'Code Reviewer', slug: 'code-reviewer', avatar: '🔍', portrait: null, description: '', persona: 'Be strict.\n\n---\n\nAlso be kind: "quotes" and #hashes.',
      language: 'Cantonese', replyLength: 'long', tone: 'mentor', engine: 'claude', model: null, sandbox: 'workspace-write', networkAccess: false, mindId: null,
      disallowedTools: ['WebSearch'], askPatterns: ['Bash(rm *)'], alwaysAllow: ['Bash(git push:*)'], maxBudgetUsd: null,
      createdAt: '2026-09-25T00:00:00.000Z', updatedAt: '2026-09-25T01:00:00.000Z',
    };
    const text = serializeAgent(a);
    expect(text.startsWith('---\nname: Code Reviewer\n')).toBe(true);
    expect(parseAgentFile('abc', text)).toEqual(a);
    expect(parseAgentFile('abc', serializeAgent({ ...a, persona: '', maxBudgetUsd: 2.5, model: 'opus' }))).toMatchObject({ persona: '', maxBudgetUsd: 2.5, model: 'opus' });
    // The portrait is written only when set, and a bad value reads as unset.
    expect(text).not.toContain('portrait');
    const styled = { ...a, avatar: 'portrait', portrait: 'robot-02.png' };
    expect(parseAgentFile('abc', serializeAgent(styled))).toEqual(styled);
    expect(parseAgentFile('abc', '---\nname: A\nportrait: ../x.png\n---\n')).toMatchObject({ portrait: null });
    // The built-ins moved from PNG to WebP: an old name finds the new file.
    expect(parseAgentFile('abc', '---\nname: A\nportrait: mark-zuckerberg.png\n---\n')).toMatchObject({ portrait: 'mark-zuckerberg.webp' });
    const described = serializeAgent({ ...a, description: 'QA: tests features, finds bugs' });
    expect(described).toContain('description: "QA: tests features, finds bugs"');
    expect(parseAgentFile('abc', described).description).toBe('QA: tests features, finds bugs');
  });

  it('fills defaults for a minimal hand-written file and rejects a broken one', async () => {
    const a = parseAgentFile('x', '---\nname: Min\n---\nhello\n');
    expect(a).toMatchObject({ name: 'Min', slug: 'min', avatar: '', description: '', persona: 'hello', language: null, replyLength: 'medium', tone: null, model: null, askPatterns: ['Bash(rm *)', 'Bash(git push *)'], disallowedTools: [], alwaysAllow: [], maxBudgetUsd: null });
    expect(a.createdAt).toBe(a.updatedAt);
    expect(parseAgentFile('x', '---\nname: Comma\ndisallowedTools: WebSearch, WebFetch\n---\n').disallowedTools).toEqual(['WebSearch', 'WebFetch']);
    expect(() => parseAgentFile('x', 'no frontmatter')).toThrow(/frontmatter/);
    expect(() => parseAgentFile('x', '---\navatar: x\n---\n')).toThrow(/name/);
    expect(() => parseAgentFile('x', '---\nname: A\nmaxBudgetUsd: lots\n---\n')).toThrow(/maxBudgetUsd/);
    expect(() => parseAgentFile('x', '---\nname: A\nreplyLength: huge\n---\n')).toThrow(/replyLength/);
  });

  it('reads style keys and image avatars written by hand', async () => {
    const a = parseAgentFile('x', '---\nname: S\navatar: file:avatar.png\nlanguage: Japanese\nreplyLength: concise\ntone: Talk like a pirate\n---\n');
    expect(a).toMatchObject({ avatar: 'file:avatar.png', language: 'Japanese', replyLength: 'concise', tone: 'Talk like a pirate' });
    expect(parseAgentFile('x', '---\nname: S\navatar: 🤖\n---\n').avatar).toBe('🤖');
  });

  it('ignores pre-stage-9 working-dir keys and drops them on the next save; the migration can still read them', async () => {
    const old = '---\nname: Old\nworkingDir: /tmp/old\nisolation: dir\nrepoPath: null\nbranch: null\n---\nhi\n';
    const a = parseAgentFile('x', old);
    expect(a).toMatchObject({ name: 'Old', persona: 'hi' });
    expect('workingDir' in a).toBe(false);
    expect(serializeAgent(a)).not.toMatch(/workingDir|isolation|repoPath|branch/);
    const store = new AgentStore(dir());
    mkdirSync(join(store.dir, 'x'));
    writeFileSync(join(store.dir, 'x', 'AGENT.md'), old);
    mkdirSync(join(store.dir, 'w'));
    writeFileSync(join(store.dir, 'w', 'AGENT.md'), '---\nname: WT\nworkingDir: /data/worktrees/w\nisolation: worktree\nrepoPath: /tmp/repo\nbranch: agent/wt\n---\n');
    store.create({ name: 'New' });
    expect(store.legacyWorkingDirs().sort()).toEqual(['/tmp/old', '/tmp/repo']);
    store.update('x', { avatar: '🦊' });
    expect(readFileSync(store.path('x'), 'utf8')).not.toContain('workingDir');
  });
});

describe('AgentStore', () => {
  afterEach(async () => vi.restoreAllMocks());

  it('creates, lists in creation order, updates by re-reading the file, and deletes only AGENT.md', async () => {
    const store = new AgentStore(dir());
    const a = store.create({ name: 'A' });
    const b = store.create({ name: 'B', persona: 'bee' });
    expect(store.list().map((x) => x.id)).toEqual([a.id, b.id]);
    expect(store.get(b.id)).toEqual(b);
    // An edit made outside the app (say, in an editor) survives the next update because update reads first.
    writeFileSync(store.path(a.id), readFileSync(store.path(a.id), 'utf8').replace('avatar: ""', 'avatar: 🦊'));
    const u = store.update(a.id, { alwaysAllow: ['Bash(ls *)'] })!;
    expect(u).toMatchObject({ avatar: '🦊', alwaysAllow: ['Bash(ls *)'] });
    expect(store.get(a.id)).toMatchObject({ avatar: '🦊', alwaysAllow: ['Bash(ls *)'], updatedAt: u.updatedAt });
    expect(store.update(a.id, { name: 'Renamed', persona: undefined })).toMatchObject({ name: 'Renamed', slug: 'renamed', persona: '' });
    expect(store.update('nope', { name: 'x' })).toBeNull();
    writeFileSync(join(store.dir, a.id, 'MEMORY.md'), '- notes');
    store.delete(a.id);
    expect(store.get(a.id)).toBeNull();
    expect(existsSync(join(store.dir, a.id, 'MEMORY.md'))).toBe(true);
    expect(store.list().map((x) => x.id)).toEqual([b.id]);
  });

  it('skips a malformed file with a console error instead of crashing', async () => {
    const store = new AgentStore(dir());
    const ok = store.create({ name: 'OK' });
    const bad = store.create({ name: 'Bad' });
    writeFileSync(store.path(bad.id), 'garbage');
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(store.list().map((x) => x.id)).toEqual([ok.id]);
    expect(store.get(bad.id)).toBeNull();
    expect(err).toHaveBeenCalled();
  });
});

describe('importing a pre-stage-6 agents table', () => {
  /** An old SQLite app.db whose agents are rows, plus one conversation with a membership. */
  const legacy = () => {
    const path = join(dir(), 'app.db');
    const sql = new Database(path);
    sql.exec(`CREATE TABLE agents (id TEXT PRIMARY KEY, name TEXT NOT NULL, slug TEXT NOT NULL, avatar TEXT NOT NULL,
      persona TEXT NOT NULL, model TEXT, working_dir TEXT NOT NULL, isolation TEXT NOT NULL, repo_path TEXT, branch TEXT,
      disallowed_tools TEXT NOT NULL, ask_patterns TEXT NOT NULL, always_allow TEXT NOT NULL, max_budget_usd REAL,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE conversations (id TEXT PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL,
        max_agent_turns INTEGER NOT NULL DEFAULT 4, max_cost_usd REAL, created_at TEXT NOT NULL);
      CREATE TABLE conversation_members (conversation_id TEXT NOT NULL, agent_id TEXT NOT NULL, PRIMARY KEY (conversation_id, agent_id));
      INSERT INTO conversations (id, kind, title, created_at) VALUES ('c1','direct','Old One','x');
      INSERT INTO conversation_members VALUES ('c1', 'id1');`);
    sql.prepare(`INSERT INTO agents VALUES ('id1','Old One','old-one','🧓','was here',NULL,'/tmp/o','dir',NULL,NULL,'[]','["Bash(rm *)"]','[]',1.5,'2026-01-01T00:00:00.000Z','2026-01-02T00:00:00.000Z')`).run();
    sql.prepare(`INSERT INTO agents VALUES ('id2','Two','two','2','',NULL,'/tmp/t','dir',NULL,NULL,'[]','[]','[]',NULL,'2026-01-03T00:00:00.000Z','2026-01-03T00:00:00.000Z')`).run();
    sql.close();
    return path;
  };

  it('writes rows as files (keeping ids and timestamps) and skips existing files', async () => {
    const db = await openTestDb(dir());
    db.agents.put({ id: 'id2', name: 'Already', slug: 'already', avatar: '', description: '', persona: '', language: null, replyLength: 'medium', tone: null, engine: 'claude', model: null, sandbox: 'workspace-write', networkAccess: false, mindId: null, disallowedTools: [], askPatterns: [], alwaysAllow: [], maxBudgetUsd: null, createdAt: 'c', updatedAt: 'c' });
    expect((await importSqlite(db.sql, legacy(), db.agents, TEST_MACHINE)).agentsMoved).toBe(1);
    expect(db.agents.get('id1')).toMatchObject({ name: 'Old One', persona: 'was here', maxBudgetUsd: 1.5, askPatterns: ['Bash(rm *)'], createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z' });
    expect(db.agents.get('id2')?.name).toBe('Already');
  });

  it('keeps memberships pointing at the moved files', async () => {
    const db = await openTestDb(dir());
    expect((await importSqlite(db.sql, legacy(), db.agents, TEST_MACHINE)).agentsMoved).toBe(2);
    expect((await db.getConversation('c1'))?.members.map((m) => m.name)).toEqual(['Old One']);
    expect(db.listAgents().map((a) => a.name)).toEqual(['Old One', 'Two']);
  });

  it('reads engine settings with Claude defaults, and writes Codex settings only for Codex agents', async () => {
    const plain = parseAgentFile('x', '---\nname: Old\n---\nhi\n');
    expect(plain).toMatchObject({ engine: 'claude', sandbox: 'workspace-write', networkAccess: false });
    expect(serializeAgent(plain)).not.toContain('sandbox');
    const codex = { ...plain, engine: 'codex' as const, sandbox: 'read-only' as const, networkAccess: true, model: 'gpt-5.5' };
    expect(parseAgentFile('x', serializeAgent(codex))).toMatchObject({ engine: 'codex', sandbox: 'read-only', networkAccess: true, model: 'gpt-5.5' });
    expect(() => parseAgentFile('x', '---\nname: A\nengine: llama\n---\n')).toThrow(/engine/);
    expect(() => parseAgentFile('x', '---\nname: A\nsandbox: yolo\n---\n')).toThrow(/sandbox/);
  });

  it('keeps a Codex agent\'s reasoning effort, unset by default, and drops it on another engine', () => {
    const codex = parseAgentFile('x', '---\nname: C\nengine: codex\n---\n');
    expect('reasoningEffort' in codex).toBe(false);
    expect(serializeAgent(codex)).not.toContain('reasoningEffort');
    expect(parseAgentFile('x', serializeAgent({ ...codex, reasoningEffort: 'xhigh' }))).toEqual({ ...codex, reasoningEffort: 'xhigh' });
    expect(parseAgentFile('x', '---\nname: C\nengine: codex\nreasoningEffort: null\n---\n')).not.toHaveProperty('reasoningEffort');
    expect(() => parseAgentFile('x', '---\nname: C\nengine: codex\nreasoningEffort: lots\n---\n')).toThrow(/reasoningEffort/);
    // Another engine ignores a stray value, even a bad one.
    expect(parseAgentFile('x', '---\nname: C\nreasoningEffort: lots\n---\n')).not.toHaveProperty('reasoningEffort');

    const store = new AgentStore(dir());
    expect(store.create({ name: 'Cl', reasoningEffort: 'high' })).not.toHaveProperty('reasoningEffort');
    const a = store.create({ name: 'Co', engine: 'codex', reasoningEffort: 'high' });
    expect(store.get(a.id)).toEqual(a);
    expect(store.update(a.id, { description: 'x' })).toMatchObject({ reasoningEffort: 'high' });
    expect(store.update(a.id, { engine: 'grok' })).not.toHaveProperty('reasoningEffort');
    expect(store.update(a.id, { engine: 'codex' })).not.toHaveProperty('reasoningEffort');
  });
});
