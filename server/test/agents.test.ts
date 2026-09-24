import { afterEach, describe, expect, it, vi } from 'vitest';
import Database from 'better-sqlite3';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AgentStore, migrateAgentsTable, parseAgentFile, serializeAgent } from '../src/agents.ts';
import { openDb } from '../src/db.ts';
import type { Agent } from 'shared';

const dir = () => mkdtempSync(join(tmpdir(), 'agents-'));

describe('AGENT.md format', () => {
  it('round-trips every field, including a persona with --- lines and null model/budget', () => {
    const a: Agent = {
      id: 'abc', name: 'Code Reviewer', slug: 'code-reviewer', avatar: '🔍', description: '', persona: 'Be strict.\n\n---\n\nAlso be kind: "quotes" and #hashes.',
      model: null, workingDir: '/tmp/w', isolation: 'worktree', repoPath: '/tmp/repo', branch: 'agent/code-reviewer',
      disallowedTools: ['WebSearch'], askPatterns: ['Bash(rm *)'], alwaysAllow: ['Bash(git push:*)'], maxBudgetUsd: null,
      createdAt: '2026-09-25T00:00:00.000Z', updatedAt: '2026-09-25T01:00:00.000Z',
    };
    const text = serializeAgent(a);
    expect(text.startsWith('---\nname: Code Reviewer\n')).toBe(true);
    expect(parseAgentFile('abc', text)).toEqual(a);
    expect(parseAgentFile('abc', serializeAgent({ ...a, persona: '', maxBudgetUsd: 2.5, model: 'opus' }))).toMatchObject({ persona: '', maxBudgetUsd: 2.5, model: 'opus' });
    const described = serializeAgent({ ...a, description: 'QA: tests features, finds bugs' });
    expect(described).toContain('description: "QA: tests features, finds bugs"');
    expect(parseAgentFile('abc', described).description).toBe('QA: tests features, finds bugs');
  });

  it('fills defaults for a minimal hand-written file and rejects a broken one', () => {
    const a = parseAgentFile('x', '---\nname: Min\nworkingDir: /tmp/m\n---\nhello\n');
    expect(a).toMatchObject({ name: 'Min', slug: 'min', avatar: '🤖', description: '', persona: 'hello', model: null, isolation: 'dir', askPatterns: ['Bash(rm *)', 'Bash(git push *)'], disallowedTools: [], alwaysAllow: [], maxBudgetUsd: null });
    expect(a.createdAt).toBe(a.updatedAt);
    expect(parseAgentFile('x', '---\nname: Comma\nworkingDir: /tmp\ndisallowedTools: WebSearch, WebFetch\n---\n').disallowedTools).toEqual(['WebSearch', 'WebFetch']);
    expect(() => parseAgentFile('x', 'no frontmatter')).toThrow(/frontmatter/);
    expect(() => parseAgentFile('x', '---\nworkingDir: /tmp\n---\n')).toThrow(/name/);
    expect(() => parseAgentFile('x', '---\nname: A\n---\n')).toThrow(/workingDir/);
    expect(() => parseAgentFile('x', '---\nname: A\nworkingDir: /tmp\nmaxBudgetUsd: lots\n---\n')).toThrow(/maxBudgetUsd/);
  });
});

describe('AgentStore', () => {
  afterEach(() => vi.restoreAllMocks());

  it('creates, lists in creation order, updates by re-reading the file, and deletes only AGENT.md', () => {
    const store = new AgentStore(dir());
    const a = store.create({ name: 'A', workingDir: '/tmp/a' });
    const b = store.create({ name: 'B', workingDir: '/tmp/b', persona: 'bee' });
    expect(store.list().map((x) => x.id)).toEqual([a.id, b.id]);
    expect(store.get(b.id)).toEqual(b);
    // An edit made outside the app (say, in an editor) survives the next update because update reads first.
    writeFileSync(store.path(a.id), readFileSync(store.path(a.id), 'utf8').replace('avatar: 🤖', 'avatar: 🦊'));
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

  it('skips a malformed file with a console error instead of crashing', () => {
    const store = new AgentStore(dir());
    const ok = store.create({ name: 'OK', workingDir: '/tmp' });
    const bad = store.create({ name: 'Bad', workingDir: '/tmp' });
    writeFileSync(store.path(bad.id), 'garbage');
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(store.list().map((x) => x.id)).toEqual([ok.id]);
    expect(store.get(bad.id)).toBeNull();
    expect(err).toHaveBeenCalled();
  });
});

describe('migrateAgentsTable', () => {
  const legacy = (sql: Database.Database) => {
    sql.exec(`CREATE TABLE agents (id TEXT PRIMARY KEY, name TEXT NOT NULL, slug TEXT NOT NULL, avatar TEXT NOT NULL,
      persona TEXT NOT NULL, model TEXT, working_dir TEXT NOT NULL, isolation TEXT NOT NULL, repo_path TEXT, branch TEXT,
      disallowed_tools TEXT NOT NULL, ask_patterns TEXT NOT NULL, always_allow TEXT NOT NULL, max_budget_usd REAL,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`);
    sql.prepare(`INSERT INTO agents VALUES ('id1','Old One','old-one','🧓','was here',NULL,'/tmp/o','dir',NULL,NULL,'[]','["Bash(rm *)"]','[]',1.5,'2026-01-01T00:00:00.000Z','2026-01-02T00:00:00.000Z')`).run();
    sql.prepare(`INSERT INTO agents VALUES ('id2','Two','two','2','',NULL,'/tmp/t','dir',NULL,NULL,'[]','[]','[]',NULL,'2026-01-03T00:00:00.000Z','2026-01-03T00:00:00.000Z')`).run();
  };

  it('writes rows as files (keeping ids and timestamps), skips existing files, drops the table, and is a no-op after', () => {
    const sql = new Database(':memory:');
    legacy(sql);
    const store = new AgentStore(dir());
    store.put({ id: 'id2', name: 'Already', slug: 'already', avatar: '', description: '', persona: '', model: null, workingDir: '/x', isolation: 'dir', repoPath: null, branch: null, disallowedTools: [], askPatterns: [], alwaysAllow: [], maxBudgetUsd: null, createdAt: 'c', updatedAt: 'c' });
    expect(migrateAgentsTable(sql, store)).toBe(1);
    expect(store.get('id1')).toMatchObject({ name: 'Old One', persona: 'was here', maxBudgetUsd: 1.5, askPatterns: ['Bash(rm *)'], createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z' });
    expect(store.get('id2')?.name).toBe('Already');
    expect(sql.prepare("SELECT 1 FROM sqlite_master WHERE name = 'agents'").get()).toBeUndefined();
    expect(migrateAgentsTable(sql, store)).toBe(0);
  });

  it('is exposed on Db and keeps memberships pointing at the migrated files', () => {
    const db = openDb(':memory:', dir());
    legacy(db.sql);
    db.sql.prepare("INSERT INTO conversations (id, kind, title, created_at) VALUES ('c1','direct','Old One','x')").run();
    db.addMember('c1', 'id1');
    expect(db.migrateLegacyAgents()).toBe(2);
    expect(db.getConversation('c1')?.members.map((m) => m.name)).toEqual(['Old One']);
    expect(db.listAgents().map((a) => a.name)).toEqual(['Old One', 'Two']);
  });
});
