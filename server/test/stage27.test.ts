import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ServerEvent } from 'shared';
import { createApp } from '../src/app.ts';
import { Db, openTestDb, TEST_MACHINE } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { loadMachine } from '../src/machine.ts';
import { Orchestrator } from '../src/orchestrator.ts';
import { ApprovalBroker } from '../src/permissions.ts';
import { openTestSql } from '../src/pg.ts';
import { ProfileStore } from '../src/profile.ts';
import type { RunTurnInput } from '../src/runner.ts';
import { DataSync, dumpDb, initSync, joinSync, loadDb, writeDump } from '../src/sync.ts';
import { TurnCoordinator } from '../src/turns.ts';
import { tempRepo } from './helpers.ts';

const tmp = (p: string) => mkdtempSync(join(tmpdir(), p));

/** The same database seen from two laptops. */
async function twoLaptops() {
  const a = await openTestDb();
  const b = new Db(a.sql, a.agents, 'laptop-b');
  return { a, b };
}

describe('stage 27: laptop identity', () => {
  it('creates data/machine.json once and reuses it', () => {
    const dir = tmp('machine-');
    const m = loadMachine(dir);
    expect(m.id).toMatch(/^[\w-]+$/);
    expect(m.name).toBeTruthy();
    expect(loadMachine(dir)).toEqual(m);
    expect(JSON.parse(readFileSync(join(dir, 'machine.json'), 'utf8'))).toEqual(m);
  });
});

describe('stage 27: per-laptop rows', () => {
  it('keeps a workspace folder per laptop; the other laptop sees none until it sets its own', async () => {
    const { a, b } = await twoLaptops();
    const ws = await a.createWorkspace({ name: 'Site', path: '/Users/a/site' });
    expect((await a.getWorkspace(ws.id))!.path).toBe('/Users/a/site');
    expect((await b.getWorkspace(ws.id))!.path).toBeNull();
    expect((await b.listWorkspaces()).map((w) => w.path)).toEqual([null]);
    await b.setWorkspacePath(ws.id, '/home/b/code/site');
    expect((await b.getWorkspace(ws.id))!.path).toBe('/home/b/code/site');
    expect((await a.getWorkspace(ws.id))!.path).toBe('/Users/a/site');
    await a.deleteWorkspace(ws.id);
    expect(await a.sql.many('SELECT * FROM workspace_paths')).toEqual([]);
  });

  it("shares a DM's project; keeps its sessions, worktrees and approvals per laptop", async () => {
    const { a, b } = await twoLaptops();
    const dm = await a.createConversation({ kind: 'direct', title: 'Bot' });
    const site = await a.createWorkspace({ name: 'Site', path: '/Users/a/site' });
    await a.updateConversation(dm.id, { workspaceId: site.id });
    expect((await b.getConversation(dm.id))!.workspaceId).toBe(site.id);

    await a.upsertSession({ conversationId: dm.id, agentId: 'bot', workspaceId: 'w', claudeSessionId: 'sess-a', costUsd: 1 });
    expect(await b.getSession(dm.id, 'bot', 'w')).toBeNull();
    await b.upsertSession({ conversationId: dm.id, agentId: 'bot', workspaceId: 'w', claudeSessionId: 'sess-b', costUsd: 2 });
    expect((await a.getSession(dm.id, 'bot', 'w'))!.claudeSessionId).toBe('sess-a');
    expect((await b.getSession(dm.id, 'bot', 'w'))!.claudeSessionId).toBe('sess-b');

    await a.registerWorktree({ workspaceId: 'w', branch: 'feat', path: '/a/wt' });
    expect(await b.getWorktree('w', 'feat')).toBeNull();
    expect(await b.listWorktrees('w')).toEqual([]);

    const bus = new EventBus();
    const pendingA = await a.insertApproval({ conversationId: dm.id, agentId: 'bot', toolName: 'Bash', input: {} });
    const pendingB = await b.insertApproval({ conversationId: dm.id, agentId: 'bot', toolName: 'Bash', input: {} });
    await new ApprovalBroker({ db: b, bus }).denyStale();
    expect((await a.getApproval(pendingA.id))!.status).toBe('pending');
    expect(await a.getApproval(pendingB.id)).toBeNull(); // not a's to see or answer
    expect((await b.getApproval(pendingB.id))!.status).toBe('denied');
  });

  it('claims rows from before stage 27 for the laptop that migrates', async () => {
    const db = await openTestDb();
    await db.sql.run("INSERT INTO workspaces (id, name, color, created_at) VALUES ('w1', 'Old', '#000000', 't')");
    await db.sql.run("INSERT INTO workspace_paths (workspace_id, machine_id, path) VALUES ('w1', '', '/old')");
    await db.sql.run("INSERT INTO messages (id, conversation_id, sender, text, blocks, created_at) VALUES ('m1', 'c', 'user', 'hi', '[]', 't')");
    await db.claimLocalRows();
    expect((await db.getWorkspace('w1'))!.path).toBe('/old');
    expect(await db.isLocalMessage('m1')).toBe(true);
  });

  it('recovers a cut-off turn only on the laptop the message was posted from', async () => {
    const { a, b } = await twoLaptops();
    const agent = a.createAgent({ name: 'Bot' });
    const dm = await a.createConversation({ kind: 'direct', title: 'Bot' });
    await a.addMember(dm.id, agent.id);
    await a.insertMessage({ conversationId: dm.id, sender: 'user', text: 'hello' });
    const dataDir = tmp('data-');
    await new TurnCoordinator({ db: b, bus: new EventBus(), dataDir }).recoverOrphanedTurns();
    expect((await a.listMessages(dm.id)).map((m) => m.sender)).toEqual(['user']);
    await new TurnCoordinator({ db: a, bus: new EventBus(), dataDir }).recoverOrphanedTurns();
    expect((await a.listMessages(dm.id)).map((m) => m.sender)).toEqual(['user', 'system']);
  });
});

describe('stage 27: a workspace without a folder on this laptop', () => {
  async function setup() {
    const { a, b } = await twoLaptops();
    const repo = tempRepo();
    const ws = await a.createWorkspace({ name: 'Site', path: repo });
    await b.setSetting('selected_workspace_id', ws.id);
    const agent = b.createAgent({ name: 'Bot' });
    const channel = await b.createConversation({ kind: 'group', title: 'launch', workspaceId: ws.id });
    await b.addMember(channel.id, agent.id);
    const dataDir = tmp('data-');
    const bus = new EventBus();
    const events: ServerEvent[] = [];
    bus.subscribe((e) => events.push(e));
    const runs: RunTurnInput[] = [];
    const run = async (i: RunTurnInput) => { runs.push(i); return { text: 'ok', blocks: [{ type: 'text' as const, text: 'ok' }], sessionId: 's', costUsd: 0, error: null }; };
    const approvals = new ApprovalBroker({ db: b, bus });
    const turns = new TurnCoordinator({ db: b, bus, run, dataDir, approvals });
    const orchestrator = new Orchestrator({ db: b, bus, turns });
    const app = createApp({ db: b, bus, turns, orchestrator, approvals, dataDir, importDir: join(dataDir, 'none'), profile: new ProfileStore(b, dataDir, () => 'derek') });
    return { a, b, app, ws, repo, agent, channel, turns, runs, events };
  }

  it('shows the workspace with no folder, and a turn there asks for one instead of running', async () => {
    const { app, ws, agent, channel, turns, runs, b } = await setup();
    const list = await (await app.request('/api/workspaces')).json();
    expect(list.workspaces[0]).toMatchObject({ id: ws.id, path: null, isGit: false });
    const target = await (await app.request(`/api/conversations/${channel.id}/target`)).json();
    expect(target).toMatchObject({ needsPath: true, workspaceId: ws.id });
    expect(target.warning).toContain('Where is Site on this laptop?');
    await turns.startTurn(channel.id, agent.id, 'hi').done;
    expect(runs).toEqual([]);
    expect((await b.listMessages(channel.id)).at(-1)!.text).toContain('Where is Site on this laptop?');
    const changes = await app.request(`/api/conversations/${channel.id}/changes`);
    expect(changes.status).toBe(409);
    expect(await changes.json()).toMatchObject({ needsPath: true });
  });

  it('sets the folder for this laptop only; then agents run there', async () => {
    const { app, a, ws, repo, agent, channel, turns, runs, events } = await setup();
    const put = (path: unknown) => app.request(`/api/workspaces/${ws.id}/path`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path }) });
    expect((await put('relative/dir')).status).toBe(400);
    expect((await put('/definitely/not/here')).status).toBe(400);
    const other = tempRepo();
    const res = await put(other);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ path: other, isGit: true });
    expect(events.some((e) => e.type === 'workspaces.changed')).toBe(true);
    expect((await a.getWorkspace(ws.id))!.path).toBe(repo); // the other laptop keeps its own
    await turns.startTurn(channel.id, agent.id, 'hi').done;
    expect(runs).toHaveLength(1);
    expect(runs[0].cwd).toContain(join('worktrees', ws.id));
  });
});

// ---- the data sync between laptops

const GIT_ID = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
const saved: Record<string, string | undefined> = {};
beforeAll(() => { for (const [k, v] of Object.entries(GIT_ID)) { saved[k] = process.env[k]; process.env[k] = v; } });
afterAll(() => { for (const k of Object.keys(GIT_ID)) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } });

describe('stage 27: the database as text', () => {
  it('dumps every table deterministically and loads it back', async () => {
    const db = await openTestDb();
    const ws = await db.createWorkspace({ name: 'Site', path: '/x' });
    const conv = await db.createConversation({ kind: 'group', title: 'launch', workspaceId: ws.id });
    for (let i = 0; i < 3; i++) await db.insertMessage({ conversationId: conv.id, sender: 'user', text: `hello ${i}` });
    await db.setReaction((await db.listMessages(conv.id))[1].id, 'like');
    const dump = await dumpDb(db.sql);
    expect(await dumpDb(db.sql)).toEqual(dump);
    expect([...dump.keys()]).toContain(`db/messages/${conv.id}.jsonl`);
    expect(JSON.parse(dump.get('meta.json')!).migrations).toEqual(['001_initial.sql', '002_per_machine.sql', '003_starred_channels.sql', '004_conversation_position.sql', '005_archive.sql', '006_message_cost_estimate.sql', '007_engine_switch.sql', '008_message_reaction.sql', '009_task_finished_at.sql', '010_main_channels.sql', '011_session_reviews.sql', '012_projects_in_sidebar.sql', '013_dm_projects.sql', '014_channels_without_project.sql', '015_stars_without_project.sql', '016_lanes.sql', '017_lane_runs.sql', '018_task_origin.sql', '019_todo_rows.sql', '040_turn_usage_estimate.sql']);
    const dir = tmp('dump-');
    writeDump(dir, dump);

    const other = new Db(await openTestSql(), db.agents, TEST_MACHINE);
    await other.createWorkspace({ name: 'Leftover', path: '/y' });
    await loadDb(other.sql, dir);
    expect((await other.listWorkspaces()).map((w) => w.name)).toEqual(['Site']);
    expect((await other.listMessages(conv.id)).map((m) => m.text)).toEqual(['hello 0', 'hello 1', 'hello 2']);
    expect((await other.listMessages(conv.id)).map((m) => m.reaction)).toEqual([null, 'like', null]);
    expect(await other.searchMessages('hello')).toHaveLength(3); // the generated search column is rebuilt
    // New messages keep counting after the loaded ones.
    await other.insertMessage({ conversationId: conv.id, sender: 'user', text: 'after' });
    expect((await other.listMessages(conv.id)).map((m) => m.text).at(-1)).toBe('after');
    expect(await dumpDb(other.sql)).not.toEqual(dump);

    // A conversation that is gone loses its file.
    await db.deleteConversation(conv.id);
    writeDump(dir, await dumpDb(db.sql));
    expect(existsSync(join(dir, `db/messages/${conv.id}.jsonl`))).toBe(false);
  });
});

describe('stage 27: syncing two laptops through a git branch', () => {
  async function laptop(name: string) {
    const dataDir = tmp(`${name}-`);
    const db = new Db(await openTestSql(), (await openTestDb(join(dataDir, 'agents'))).agents, name);
    mkdirSync(join(dataDir, 'uploads'), { recursive: true });
    const bus = new EventBus();
    const events: ServerEvent[] = [];
    bus.subscribe((e) => events.push(e));
    let idle = true;
    const loaded: string[] = [];
    // Rounds run only when a test calls tick(): no timers.
    const sync = new DataSync({ dataDir, machine: { id: name, name }, bus, isIdle: () => idle, onLoaded: async () => { loaded.push(name); }, intervalMs: 1e9, settleMs: 1e9 });
    return { name, dataDir, db, sync, events, loaded, setIdle: (v: boolean) => { idle = v; } };
  }

  async function pair() {
    const remote = mkdtempSync(join(tmpdir(), 'remote-'));
    execFileSync('git', ['init', '-q', '--bare', remote]);
    const a = await laptop('work');
    const b = await laptop('home');
    const ws = await a.db.createWorkspace({ name: 'Site', path: '/Users/work/site' });
    await a.db.createConversation({ kind: 'group', title: 'launch', workspaceId: ws.id });
    writeFileSync(join(a.dataDir, 'uploads', 'pic.png'), 'png');
    await initSync(a.db.sql, a.dataDir, { id: 'work', name: 'work' }, remote);
    // The second laptop has some data of its own before it joins.
    await b.db.createWorkspace({ name: 'Mine', path: '/home/b/mine' });
    writeFileSync(join(b.dataDir, 'uploads', 'own.png'), 'own');
    const backup = await joinSync(b.db.sql, b.dataDir, remote);
    for (const l of [a, b]) { l.sync.attach(l.db.sql); await l.sync.start(); }
    // b sent the files it kept on join; one round brings a up to date.
    await a.sync.tick();
    a.loaded.length = 0;
    return { remote, a, b, ws, backup };
  }

  it('joins: the second laptop takes the first one\'s data and keeps a backup of its own', async () => {
    const { a, b, ws, backup } = await pair();
    expect((await b.db.listWorkspaces()).map((w) => w.name)).toEqual(['Site']);
    expect((await b.db.getWorkspace(ws.id))!.path).toBeNull(); // its folder is the other laptop's
    expect(readFileSync(join(b.dataDir, 'uploads', 'pic.png'), 'utf8')).toBe('png');
    expect(readFileSync(join(b.dataDir, 'uploads', 'own.png'), 'utf8')).toBe('own'); // kept on join…
    expect(readFileSync(join(backup, 'db', 'workspaces.jsonl'), 'utf8')).toContain('Mine');
    // …and sent up when it started, so the first laptop has it.
    expect(existsSync(join(a.dataDir, 'uploads', 'own.png'))).toBe(true);
    expect(a.sync.get().state).toBe('ok');
  });

  it('sends changes one way, then the other, and loads them', async () => {
    const { a, b, ws } = await pair();
    await b.db.setWorkspacePath(ws.id, '/home/b/site');
    const conv = (await b.db.listConversations())[0];
    await b.db.insertMessage({ conversationId: conv.id, sender: 'user', text: 'from home' });
    writeFileSync(join(b.dataDir, 'uploads', 'new.png'), 'new');
    await b.sync.tick();
    await a.sync.tick();
    expect(a.loaded).toEqual(['work']);
    expect((await a.db.listMessages(conv.id)).map((m) => m.text)).toEqual(['from home']);
    expect(existsSync(join(a.dataDir, 'uploads', 'new.png'))).toBe(true);
    // Each laptop still has its own folder for the workspace.
    expect((await a.db.getWorkspace(ws.id))!.path).toBe('/Users/work/site');
    expect((await b.db.getWorkspace(ws.id))!.path).toBe('/home/b/site');
    expect(a.sync.get().otherMachine).toBe('home');

    await a.db.insertMessage({ conversationId: conv.id, sender: 'user', text: 'back at work' });
    await a.sync.tick();
    await b.sync.tick();
    expect((await b.db.listMessages(conv.id)).map((m) => m.text)).toEqual(['from home', 'back at work']);
  });

  it('waits while agents work, and stops to ask when both laptops changed data', async () => {
    const { a, b } = await pair();
    const conv = (await a.db.listConversations())[0];
    await a.db.insertMessage({ conversationId: conv.id, sender: 'user', text: 'work change' });
    a.setIdle(false);
    await a.sync.tick();
    await b.sync.tick();
    expect(await b.db.listMessages(conv.id)).toEqual([]); // nothing was sent while a turn ran
    a.setIdle(true);
    await b.db.insertMessage({ conversationId: conv.id, sender: 'user', text: 'home change' });
    await a.sync.tick();
    await b.sync.tick();
    expect(b.sync.get().state).toBe('conflict');
    expect(b.sync.get().message).toContain('Both laptops changed data');
    expect(b.events.some((e) => e.type === 'sync.changed' && e.sync.state === 'conflict')).toBe(true);
    // Keeping the other laptop's data loads it; this laptop's change is kept on a backup branch.
    await b.sync.resolve('other');
    expect(b.sync.get().state).toBe('ok');
    expect((await b.db.listMessages(conv.id)).map((m) => m.text)).toEqual(['work change']);
    const branches = execFileSync('git', ['-C', b.sync.dir, 'ls-remote', '--heads', 'origin'], { encoding: 'utf8' });
    expect(branches).toMatch(/refs\/heads\/data-backup-/);
  });

  it("keeping this laptop's data overwrites the remote", async () => {
    const { a, b } = await pair();
    const conv = (await a.db.listConversations())[0];
    await a.db.insertMessage({ conversationId: conv.id, sender: 'user', text: 'work' });
    await a.sync.tick();
    await b.db.insertMessage({ conversationId: conv.id, sender: 'user', text: 'home' });
    await b.sync.tick();
    expect(b.sync.get().state).toBe('conflict');
    await b.sync.resolve('this');
    await a.sync.tick();
    expect(a.sync.get().state).toBe('conflict'); // a has "work" that the remote no longer has
    await a.sync.resolve('other');
    expect((await a.db.listMessages(conv.id)).map((m) => m.text)).toEqual(['home']);
  });

  it('refuses to load data from a newer app version', async () => {
    const { a, b } = await pair();
    await a.db.sql.run("INSERT INTO schema_migrations (name, applied_at) VALUES ('999_future.sql', 't')");
    await a.db.insertMessage({ conversationId: (await a.db.listConversations())[0].id, sender: 'user', text: 'x' });
    await a.sync.tick();
    await b.sync.tick();
    expect(b.sync.get().state).toBe('update');
    expect(b.sync.get().message).toContain('newer version');
  });

  it('says offline when the remote is gone, and keeps working', async () => {
    const { remote, b } = await pair();
    execFileSync('rm', ['-rf', remote]);
    await b.db.insertMessage({ conversationId: (await b.db.listConversations())[0].id, sender: 'user', text: 'x' });
    await b.sync.tick();
    expect(b.sync.get().state).toBe('offline');
  });
});

describe('stage 27: a hosted database that cannot be reached', () => {
  it('says the Supabase project may be paused, with no fallback to local data', async () => {
    const { openSql, DatabaseUnreachable } = await import('../src/pg.ts');
    const before = process.env.DATABASE_URL;
    process.env.DATABASE_URL = 'postgresql://u:p@127.0.0.1:1/postgres';
    try {
      const err = await openSql(tmp('pg-')).then(() => null, (e: unknown) => e);
      expect(err).toBeInstanceOf(DatabaseUnreachable);
      expect((err as Error).message).toContain('the project may be paused');
    } finally {
      if (before === undefined) delete process.env.DATABASE_URL; else process.env.DATABASE_URL = before;
    }
  });
});

describe('stage 27: the data remote', () => {
  it("compares repo addresses in any form, and refuses the app's own repo", async () => {
    const { sameRepo, checkSyncRemote } = await import('../src/sync.ts');
    expect(sameRepo('git@github.com:Me/App.git', 'https://github.com/me/app')).toBe(true);
    expect(sameRepo('ssh://git@github.com/me/app.git/', 'https://user@github.com/me/app.git')).toBe(true);
    expect(sameRepo('git@github.com:me/app-data.git', 'https://github.com/me/app')).toBe(false);
    const own = (() => { try { return execFileSync('git', ['remote', 'get-url', 'origin'], { encoding: 'utf8' }).trim(); } catch { return null; } })();
    if (own) await expect(checkSyncRemote(own)).rejects.toThrow(/this app's own repo/);
    await expect(checkSyncRemote('git@github.com:someone/agent-slack-data.git')).resolves.toBeUndefined();
  });
});
