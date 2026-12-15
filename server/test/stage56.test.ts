import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { HqChannels, ServerEvent } from 'shared';
import { ensureAdmin } from '../src/admin.ts';
import { createApp } from '../src/app.ts';
import { Db, openTestDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { keepDeleted, removeHqChannels } from '../src/hqChannels.ts';
import { Orchestrator } from '../src/orchestrator.ts';
import { ApprovalBroker } from '../src/permissions.ts';
import { openTestSql } from '../src/pg.ts';
import { ProfileStore } from '../src/profile.ts';
import { DataSync, initSync, joinSync } from '../src/sync.ts';
import { TurnCoordinator } from '../src/turns.ts';

const cleanups: Array<() => void | Promise<void>> = [];
afterEach(async () => { while (cleanups.length) await cleanups.pop()!(); });
function folder(name = 'stage56-') {
  const path = mkdtempSync(join(tmpdir(), name));
  cleanups.push(() => rmSync(path, { recursive: true, force: true }));
  return path;
}

/** Two HQ channels with history (one archived), a project with its own channel, and a DM. */
async function setup() {
  const dataDir = folder();
  const db = await openTestDb(join(dataDir, 'agents'));
  cleanups.push(() => db.close());
  const chief = await ensureAdmin(db);
  const helper = db.createAgent({ name: 'Helper' });
  const bus = new EventBus();
  const events: ServerEvent[] = [];
  bus.subscribe((event) => events.push(event));
  const approvals = new ApprovalBroker({ db, bus });
  const turns = new TurnCoordinator({ db, bus, dataDir, approvals, run: async () => ({ sessionId: null, costUsd: null, error: null, text: 'ok', blocks: [] }) });
  const orchestrator = new Orchestrator({ db, bus, turns });
  const app = createApp({ db, bus, turns, orchestrator, approvals, dataDir, importDir: join(dataDir, 'none'), profile: new ProfileStore(db, dataDir), now: () => new Date(2026, 11, 15, 3).getTime() });
  const call = (method: string, path: string, body?: unknown) => app.request(path, {
    method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  const project = await db.createWorkspace({ name: 'Repo', path: folder() });
  const kept = await db.createConversation({ kind: 'group', title: 'ideas', workspaceId: project.id, mode: 'discuss' });
  const keptSaid = await db.insertMessage({ conversationId: kept.id, sender: 'user', text: 'project words' });
  const ideas = await db.createConversation({ kind: 'group', title: 'ideas', workspaceId: null, mode: 'discuss' });
  for (const id of [chief.id, helper.id]) await db.addMember(ideas.id, id);
  mkdirSync(join(dataDir, 'uploads'), { recursive: true });
  writeFileSync(join(dataDir, 'uploads', 'sketch-1.png'), 'png');
  await db.insertMessage({ conversationId: ideas.id, sender: 'user', text: `spring sale\n\n(Attached images: ${join(dataDir, 'uploads', 'sketch-1.png')})` });
  const reply = await db.insertMessage({ conversationId: ideas.id, sender: 'agent', agentId: helper.id, text: '@You flower arch', costUsd: 1 });
  await db.summaries.set(ideas.id, 'We like flowers.', reply.id, helper.id);
  await db.sql.run("INSERT INTO activity (id, kind, conversation_id, message_id, text, created_at) VALUES ('act', 'mention', $1, $2, 'flower arch', 't')", [ideas.id, reply.id]);
  await db.sql.run('INSERT INTO conversation_reads (conversation_id, last_read_seq) VALUES ($1, 1)', [ideas.id]);
  const old = await db.createConversation({ kind: 'group', title: 'old names', workspaceId: null, mode: 'discuss' });
  await db.updateConversation(old.id, { archivedAt: '2026-12-01', starred: true });
  return { dataDir, db, bus, events, call, chief, helper, project, kept, keptSaid, ideas, old };
}
const confirm = (list: HqChannels) => ({ channels: list.channels.map(({ id, messages }) => ({ id, messages })) });

describe('stage 56: deleting the channels with no project', () => {
  it('lists each with its messages and says where the backup goes; asking changes nothing', async () => {
    const { call, db, dataDir, ideas, old } = await setup();
    const list = await (await call('GET', '/api/hq-channels')).json() as HqChannels;
    expect(list).toEqual({
      channels: [
        { id: ideas.id, title: 'ideas', messages: 2, starred: false, archived: false },
        { id: old.id, title: 'old names', messages: 0, starred: true, archived: true },
      ],
      backupDir: join(dataDir, 'backups', 'hq-channels-2026-12-15'),
    });
    expect(existsSync(join(dataDir, 'backups'))).toBe(false);
    expect(await db.channelsWithoutProject()).toHaveLength(2);
  });

  it('backs up the members, messages and the rest, then deletes only those channels', async () => {
    const { call, db, dataDir, events, helper, project, kept, keptSaid, ideas, old } = await setup();
    // A project's card that still points at one stays, without the link.
    await db.sql.run(`INSERT INTO tasks (id, workspace_id, title, status, priority, conversation_id, position, created_at, updated_at)
      VALUES ('card', $1, 'Card', 'backlog', 'medium', $2, 1, 't', 't')`, [project.id, ideas.id]);
    const list = await (await call('GET', '/api/hq-channels')).json() as HqChannels;
    const r = await call('POST', '/api/hq-channels/delete', confirm(list));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ deleted: [ideas.id, old.id], backup: list.backupDir });

    expect(readdirSync(list.backupDir).sort()).toEqual(['1-ideas.md', '2-old-names.md', 'README.md', 'data.json', 'uploads']);
    const page = readFileSync(join(list.backupDir, '1-ideas.md'), 'utf8');
    for (const part of ['# #ideas', 'Helper', 'We like flowers.', 'spring sale', 'flower arch']) expect(page).toContain(part);
    const { channels } = JSON.parse(readFileSync(join(list.backupDir, 'data.json'), 'utf8'));
    expect(channels[0].tables.messages.map((m: { text: string }) => m.text)).toEqual([expect.stringContaining('spring sale'), '@You flower arch']);
    expect(channels[0].tables.conversation_members.map((m: { agent_id: string }) => m.agent_id)).toContain(helper.id);
    expect(channels[0].tables.activity).toHaveLength(1);
    expect(channels[0].tables.tasks).toHaveLength(1);
    expect(readFileSync(join(list.backupDir, 'uploads', 'sketch-1.png'), 'utf8')).toBe('png');

    expect(await db.channelsWithoutProject()).toEqual([]);
    for (const table of ['messages', 'conversation_members', 'conversation_summaries', 'conversation_reads', 'activity']) {
      expect(await db.sql.many(`SELECT 1 FROM ${table} WHERE conversation_id = ANY(ARRAY['${ideas.id}', '${old.id}'])`), table).toEqual([]);
    }
    expect(await db.sql.one("SELECT conversation_id FROM tasks WHERE id = 'card'")).toEqual({ conversation_id: null });
    expect((await db.listMessages(kept.id)).map((m) => m.id)).toEqual([keptSaid.id]); // same name, in a project
    expect(db.getAgent(helper.id)).toBeTruthy();
    expect(events.filter((e) => e.type === 'conversation.deleted').map((e) => e.type === 'conversation.deleted' && e.conversationId)).toEqual([ideas.id, old.id]);
    expect(events).toContainEqual({ type: 'activity.deleted', ids: ['act'] });
    expect(await (await call('GET', '/api/search?q=flower')).json()).toEqual([]);
    // A second one that day gets a folder of its own.
    expect((await (await call('GET', '/api/hq-channels')).json() as HqChannels).backupDir).toBe(`${list.backupDir}-2`);
  });

  it('deletes nothing that was not confirmed as it is now', async () => {
    const { call, db, kept, ideas } = await setup();
    const list = await (await call('GET', '/api/hq-channels')).json() as HqChannels;
    await db.insertMessage({ conversationId: ideas.id, sender: 'user', text: 'one more' });
    const changed = await call('POST', '/api/hq-channels/delete', confirm(list));
    expect(changed.status).toBe(409);
    expect((await changed.json() as { error: string }).error).toMatch(/#ideas has changed.*Nothing was deleted/);
    expect((await call('POST', '/api/hq-channels/delete', { channels: [{ id: kept.id, messages: 1 }] })).status).toBe(409); // a project's channel
    expect((await call('POST', '/api/hq-channels/delete', {})).status).toBe(400);
    expect((await call('POST', '/api/hq-channels/delete', { channels: [] })).status).toBe(400);
    expect(await db.channelsWithoutProject()).toHaveLength(2);
    expect(existsSync(list.backupDir)).toBe(false);
  });

  it('deletes nothing while agents work there, or when the backup cannot be written', async () => {
    const { db, bus, dataDir, ideas } = await setup();
    const asked = [{ id: ideas.id, messages: 2 }];
    await expect(removeHqChannels({ db, bus, dataDir, busy: () => true }, asked)).rejects.toThrow(/still working in #ideas/);
    mkdirSync(join(dataDir, 'backups'));
    chmodSync(join(dataDir, 'backups'), 0o500);
    cleanups.push(() => chmodSync(join(dataDir, 'backups'), 0o700));
    await expect(removeHqChannels({ db, bus, dataDir, busy: () => false }, asked)).rejects.toThrow(/backup could not be saved, so nothing was deleted/);
    expect(await db.listMessages(ideas.id)).toHaveLength(2);
  });

  it('says in plain words that nothing was deleted when data/backups is a file', async () => {
    const { db, bus, dataDir, ideas } = await setup();
    writeFileSync(join(dataDir, 'backups'), 'not a folder');
    const err = await removeHqChannels({ db, bus, dataDir, busy: () => false }, [{ id: ideas.id, messages: 2 }]).catch((e) => e);
    expect(err).toMatchObject({ status: 409 });
    expect(err.message).toMatch(/backup could not be saved, so nothing was deleted/);
    expect(await db.listMessages(ideas.id)).toHaveLength(2);
  });

  it('writes the note of deleted channels first: a failure there deletes nothing, and a failed delete undoes it', async () => {
    const { db, bus, dataDir, ideas } = await setup();
    const asked = [{ id: ideas.id, messages: 2 }];
    mkdirSync(join(dataDir, 'deleted-channels.json')); // cannot be written as a file
    const err = await removeHqChannels({ db, bus, dataDir, busy: () => false }, asked).catch((e) => e);
    expect(err.message).toMatch(/could not be saved, so nothing was deleted/);
    expect(await db.listMessages(ideas.id)).toHaveLength(2);
    rmSync(join(dataDir, 'deleted-channels.json'), { recursive: true });

    // Busy again only once the backup is done: the delete refuses and the note is taken back.
    let calls = 0;
    await expect(removeHqChannels({ db, bus, dataDir, busy: () => ++calls > 1 }, asked)).rejects.toThrow(/Nothing was deleted/);
    expect(existsSync(join(dataDir, 'deleted-channels.json'))).toBe(false);
    expect(await db.listMessages(ideas.id)).toHaveLength(2);
  });
});

describe('stage 56: the deletion holds after a laptop sync', () => {
  const GIT_ID = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
  const saved: Record<string, string | undefined> = {};
  beforeAll(() => { for (const [k, v] of Object.entries(GIT_ID)) { saved[k] = process.env[k]; process.env[k] = v; } });
  afterAll(() => { for (const k of Object.keys(GIT_ID)) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } });

  async function laptop(name: string) {
    const dataDir = folder(`${name}-`);
    const db = new Db(await openTestSql(), (await openTestDb(join(dataDir, 'agents'))).agents, name);
    // As index.ts does after a load.
    const sync = new DataSync({ dataDir, machine: { id: name, name }, onLoaded: async () => { await keepDeleted({ db, dataDir }); }, intervalMs: 1e9, settleMs: 1e9 });
    return { dataDir, db, sync };
  }
  async function pair() {
    const remote = folder('remote-');
    execFileSync('git', ['init', '-q', '--bare', remote]);
    const a = await laptop('work');
    const b = await laptop('home');
    const project = await a.db.createWorkspace({ name: 'Site', path: '/site' });
    const launch = await a.db.createConversation({ kind: 'group', title: 'launch', workspaceId: project.id });
    const ideas = await a.db.createConversation({ kind: 'group', title: 'ideas', workspaceId: null, mode: 'discuss' });
    await a.db.insertMessage({ conversationId: ideas.id, sender: 'user', text: 'old words' });
    await initSync(a.db.sql, a.dataDir, { id: 'work', name: 'work' }, remote);
    await joinSync(b.db.sql, b.dataDir, remote);
    for (const l of [a, b]) { l.sync.attach(l.db.sql); await l.sync.start(); }
    await a.sync.tick();
    const remove = () => removeHqChannels({ db: a.db, bus: new EventBus(), dataDir: a.dataDir, busy: () => false }, [{ id: ideas.id, messages: 1 }]);
    return { a, b, launch, ideas, remove };
  }
  const titles = async (l: { db: Db }) => (await l.db.listConversations()).map((c) => c.title).sort();

  it('goes to the other laptop, which loads it and has nothing to bring back', async () => {
    const { a, b, remove } = await pair();
    expect(await titles(b)).toEqual(['ideas', 'launch']); // a sync alone deletes nothing
    await remove();
    await a.sync.tick();
    await b.sync.tick();
    expect(await titles(b)).toEqual(['launch']);
    await b.sync.tick();
    await a.sync.tick();
    expect(await titles(a)).toEqual(['launch']);
    expect(a.sync.get().state).toBe('ok');
  });

  it("keeping the other laptop's data in a conflict doesn't bring it back; a message written there since does", async () => {
    const { a, b, launch, ideas, remove } = await pair();
    await b.db.insertMessage({ conversationId: launch.id, sender: 'user', text: 'from home' });
    await b.sync.tick();
    await remove();
    await a.sync.tick();
    expect(a.sync.get().state).toBe('conflict');
    await a.sync.resolve('other');
    expect(await titles(a)).toEqual(['launch']);
    expect((await a.db.listMessages(launch.id)).map((m) => m.text)).toEqual(['from home']);
    await a.sync.tick();
    await b.sync.tick();
    expect(await titles(b)).toEqual(['launch']);

    const again = await pair();
    await again.b.db.insertMessage({ conversationId: again.ideas.id, sender: 'user', text: 'new words' });
    await again.b.sync.tick();
    await again.remove();
    await again.a.sync.tick();
    await again.a.sync.resolve('other');
    expect(await titles(again.a)).toEqual(['ideas', 'launch']);
    expect((await again.a.db.listMessages(again.ideas.id)).map((m) => m.text)).toEqual(['old words', 'new words']);
    expect(ideas.id).not.toBe(again.ideas.id);
  });

  it('a message given a reaction on the other laptop since the backup keeps the channel', async () => {
    const { a, b, ideas, remove } = await pair();
    const [said] = await b.db.listMessages(ideas.id);
    await b.db.setReaction(said.id, 'like');
    await b.sync.tick();
    await remove();
    await b.db.setReaction(said.id, 'dislike');
    await b.sync.tick();
    await a.sync.tick();
    await a.sync.resolve('other');
    expect(await titles(a)).toEqual(['ideas', 'launch']);
  });
});
