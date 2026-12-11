import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { isDiscussionChannel, type ConversationWithMembers, type ServerEvent, type Task } from 'shared';
import { createApp } from '../src/app.ts';
import { ensureAdmin } from '../src/admin.ts';
import { usageOverview } from '../src/agentStats.ts';
import { ensureMainChannels } from '../src/channels.ts';
import { openTestDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { Orchestrator } from '../src/orchestrator.ts';
import { ApprovalBroker } from '../src/permissions.ts';
import { ProfileStore } from '../src/profile.ts';
import { TurnCoordinator } from '../src/turns.ts';
import { tempRepo } from './helpers.ts';

const MIGRATION = readFileSync(join(import.meta.dirname, '..', 'migrations', '014_channels_without_project.sql'), 'utf8');

const cleanups: Array<() => void | Promise<void>> = [];
afterEach(async () => { while (cleanups.length) await cleanups.pop()!(); });
function folder(path = mkdtempSync(join(tmpdir(), 'stage48-'))) {
  cleanups.push(() => rmSync(path, { recursive: true, force: true }));
  return path;
}

async function setup() {
  const dataDir = folder();
  const db = await openTestDb(join(dataDir, 'agents'));
  cleanups.push(() => db.close());
  const chief = await ensureAdmin(db);
  const bus = new EventBus();
  const events: ServerEvent[] = [];
  bus.subscribe((event) => events.push(event));
  const approvals = new ApprovalBroker({ db, bus });
  const turns = new TurnCoordinator({ db, bus, dataDir, approvals, run: async () => ({ sessionId: null, costUsd: null, error: null, text: 'ok', blocks: [] }) });
  const orchestrator = new Orchestrator({ db, bus, turns });
  const app = createApp({ db, bus, turns, orchestrator, approvals, dataDir, importDir: join(dataDir, 'none'), profile: new ProfileStore(db, dataDir) });
  const call = (method: string, path: string, body?: unknown) => app.request(path, {
    method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { db, chief, call, turns, events, dataDir };
}

describe('stage 48: migration 014', () => {
  it("moves Personal Workspace's discussions (its #general too) to no project; work channels and other projects keep theirs", async () => {
    const { db, chief } = await setup();
    const personal = await db.createWorkspace({ name: 'Personal Workspace', path: folder() });
    const other = await db.createWorkspace({ name: 'Hello Minds', path: folder() });
    await ensureMainChannels(db);
    const general = (await db.conversationsInWorkspace(personal.id)).find((c) => c.isMain)!;
    const council = await db.createConversation({ kind: 'group', title: 'Council', workspaceId: personal.id, mode: 'discuss' });
    const helper = db.createAgent({ name: 'Helper' });
    await db.addMember(council.id, helper.id);
    await db.updateConversation(council.id, { starred: true });
    const said = await db.insertMessage({ conversationId: council.id, sender: 'user', text: 'kept' });
    const launch = await db.createConversation({ kind: 'group', title: 'launch', workspaceId: personal.id, branch: 'chat/launch' });
    // A task channel whose branch is still automatic: it has a card, so it stays.
    const qa = await db.createConversation({ kind: 'group', title: 'qa-channel', workspaceId: personal.id });
    await db.sql.run(`INSERT INTO tasks (id, workspace_id, title, status, priority, conversation_id, position, created_at, updated_at)
      VALUES ('t-qa', $1, 'QA', 'in_progress', 'medium', $2, 1, 't', 't')`, [personal.id, qa.id]);
    const elsewhere = await db.createConversation({ kind: 'group', title: 'hk-artists', workspaceId: other.id, mode: 'discuss' });

    await db.sql.exec(MIGRATION);

    const movedGeneral = (await db.getConversation(general.id))!;
    expect(movedGeneral).toMatchObject({ workspaceId: null, branch: null, title: 'general', taskId: null });
    expect(movedGeneral.isMain).toBeUndefined();
    expect(movedGeneral.members.map((m) => m.id)).toEqual([chief.id]);
    const movedCouncil = (await db.getConversation(council.id))!;
    expect(movedCouncil).toMatchObject({ workspaceId: null, starred: true, mode: 'discuss' });
    expect(movedCouncil.members.map((m) => m.id)).toContain(helper.id);
    expect((await db.listMessages(council.id)).map((m) => m.id)).toEqual([said.id]);
    expect(isDiscussionChannel(movedCouncil)).toBe(true);
    expect((await db.getConversation(launch.id))!.workspaceId).toBe(personal.id);
    expect((await db.getConversation(qa.id))!.workspaceId).toBe(personal.id);
    expect((await db.getConversation(elsewhere.id))!.workspaceId).toBe(other.id);
    expect((await db.conversationsInWorkspace(other.id)).find((c) => c.isMain)).toBeTruthy();

    // The project gets a new, empty #general on start; the old one stays a no-project channel.
    await ensureMainChannels(db);
    const main = (await db.conversationsInWorkspace(personal.id)).find((c) => c.isMain)!;
    expect(main).toMatchObject({ id: `main-${personal.id}`, title: 'general', workspaceId: personal.id });
    expect(await db.listMessages(main.id)).toEqual([]);
    expect((await db.getConversation(general.id))!.workspaceId).toBeNull();

    // Running it again changes nothing.
    await db.sql.exec(MIGRATION);
    await ensureMainChannels(db);
    expect((await db.channelsWithoutProject()).map((c) => c.id).sort()).toEqual([general.id, council.id].sort());
    expect((await db.conversationsInWorkspace(personal.id)).map((c) => c.id).sort()).toEqual([main.id, launch.id, qa.id].sort());
  });

  it('does nothing without a Personal Workspace project', async () => {
    const { db } = await setup();
    const project = await db.createWorkspace({ name: 'Mine', path: folder() });
    const talk = await db.createConversation({ kind: 'group', title: 'talk', workspaceId: project.id, mode: 'discuss' });
    await db.sql.exec(MIGRATION);
    expect((await db.getConversation(talk.id))!.workspaceId).toBe(project.id);
    expect(await db.channelsWithoutProject()).toEqual([]);
  });
});

describe('stage 48: a channel with no project', () => {
  async function withChannel() {
    const s = await setup();
    const helper = s.db.createAgent({ name: 'Helper' });
    const project = await s.db.createWorkspace({ name: 'Repo', path: folder(tempRepo()) });
    const r = await s.call('POST', '/api/conversations', { title: 'Ideas', workspaceId: null, memberIds: [helper.id] });
    expect(r.status).toBe(201);
    return { ...s, helper, project, channel: await r.json() as ConversationWithMembers };
  }

  it('is created with no branch, worktree or card, in Discuss mode, and listed with the others', async () => {
    const { call, db, channel, chief, helper, turns, events, dataDir } = await withChannel();
    expect(channel).toMatchObject({ kind: 'group', title: 'ideas', workspaceId: null, branch: null, taskId: null, mode: 'discuss' });
    expect(channel.members.map((m) => m.id).sort()).toEqual([chief.id, helper.id].sort());
    expect(events.some((e) => e.type === 'conversation.created' && e.conversation.id === channel.id)).toBe(true);
    expect(events.some((e) => e.type === 'task.changed')).toBe(false);
    const all = await (await call('GET', '/api/conversations')).json() as ConversationWithMembers[];
    expect(all.find((c) => c.id === channel.id)).toMatchObject({ workspaceId: null });
    expect(await (await call('GET', '/api/tasks?all=1')).json()).toEqual([]);
    // It runs in its own empty folder, with nothing to warn about.
    const target = await turns.workspaces.targetFor(channel);
    expect(target).toMatchObject({ mode: 'scratch', workspaceId: null, branch: null, warning: null, cwd: join(dataDir, 'scratch', channel.id) });
    expect(await db.listWorktrees('')).toEqual([]);
    // Names are unique among the no-project channels; a project's channel may share one.
    const again = await (await call('POST', '/api/conversations', { title: 'ideas', workspaceId: null, memberIds: [helper.id] })).json() as ConversationWithMembers;
    expect(again.title).toBe('ideas-2');
  });

  it('can start with only the Manager and still validates the project and name', async () => {
    const { call, helper, chief } = await withChannel();
    const solo = await call('POST', '/api/conversations', { title: 'alone', workspaceId: null, memberIds: [] });
    expect(solo.status).toBe(201);
    const channel = await solo.json() as ConversationWithMembers;
    expect(channel).toMatchObject({ workspaceId: null, mode: 'discuss', branch: null, taskId: null, orchestratorId: chief.id });
    expect(channel.members.map((m) => m.id)).toEqual([chief.id]);
    expect((await call('POST', '/api/conversations', { title: 'x', memberIds: [helper.id] })).status).toBe(400);
    expect((await call('POST', '/api/conversations', { title: 'x', workspaceId: 'gone', memberIds: [helper.id] })).status).toBe(400);
    expect((await call('POST', '/api/conversations', { title: 'general', workspaceId: null, memberIds: [helper.id] })).status).toBe(400);
  });

  it('renames without getting a branch, stars, archives and unarchives, and never becomes a task', async () => {
    const { call, channel } = await withChannel();
    const base = `/api/conversations/${channel.id}`;
    const renamed = await (await call('PUT', base, { title: 'brainstorm' })).json() as ConversationWithMembers;
    expect(renamed).toMatchObject({ title: 'brainstorm', branch: null, workspaceId: null });
    const starred = await (await call('PUT', base, { starred: true })).json() as ConversationWithMembers;
    expect(starred.starred).toBe(true);
    expect((await call('PUT', base, { branch: 'feature/x' })).status).toBe(400);
    expect((await call('PUT', base, { mode: 'work' })).status).toBe(400);
    const made = await call('POST', `${base}/task`, {});
    expect(made.status).toBe(400);
    expect((await made.json() as { error: string }).error).toMatch(/no project/);
    expect(await (await call('GET', '/api/tasks?all=1')).json()).toEqual([]);

    const archived = await call('POST', `${base}/archive`);
    expect(archived.status).toBe(200);
    const after = await archived.json() as { conversation: ConversationWithMembers; task: Task | null; warning: string | null };
    expect(after.conversation.archivedAt).toBeTruthy();
    expect(after.task).toBeNull();
    expect(after.warning).toBeNull();
    const back = await call('POST', `${base}/unarchive`);
    expect(back.status).toBe(200);
    expect(((await back.json()) as { conversation: ConversationWithMembers }).conversation.archivedAt).toBeNull();
    expect((await call('DELETE', base)).status).toBe(204);
  });

  it("never counts in a project's usage", async () => {
    const { db, channel, project } = await withChannel();
    await db.insertMessage({ conversationId: channel.id, sender: 'agent', agentId: channel.members[0].id, text: 'idea', costUsd: 2 });
    const scoped = await usageOverview(db.sql, 'all', new Date(), project.id);
    expect(scoped.channels.some((c) => c.conversationId === channel.id)).toBe(false);
    const everything = await usageOverview(db.sql, 'all', new Date());
    expect(everything.channels.find((c) => c.conversationId === channel.id)).toMatchObject({ workspaceId: null });
  });
});

describe('stage 48: Starred is channels with no project', () => {
  it("refuses a star on a project's thread, and migration 015 clears the old ones but keeps the threads", async () => {
    const { db, call } = await setup();
    const project = await db.createWorkspace({ name: 'Repo', path: folder() });
    const helper = db.createAgent({ name: 'Helper' });
    const work = await db.createConversation({ kind: 'group', title: 'work', workspaceId: project.id, mode: 'discuss' });
    await db.addMember(work.id, helper.id);
    const said = await db.insertMessage({ conversationId: work.id, sender: 'user', text: 'kept' });
    const loose = await db.createConversation({ kind: 'group', title: 'ideas', workspaceId: null, mode: 'discuss' });
    await db.updateConversation(work.id, { starred: true });
    await db.updateConversation(loose.id, { starred: true });

    const refused = await call('PUT', `/api/conversations/${work.id}`, { starred: true });
    expect(refused.status).toBe(400);
    expect((await refused.json() as { error: string }).error).toMatch(/Projects page/);
    expect((await call('PUT', `/api/conversations/${work.id}`, { starred: false })).status).toBe(200); // unstarring is fine
    await db.updateConversation(work.id, { starred: true });

    const migration = readFileSync(join(import.meta.dirname, '..', 'migrations', '015_stars_without_project.sql'), 'utf8');
    await db.sql.exec(migration);
    await db.sql.exec(migration);
    const after = (await db.getConversation(work.id))!;
    expect(after).toMatchObject({ starred: false, workspaceId: project.id, title: 'work' });
    expect(after.members.map((m) => m.id)).toContain(helper.id);
    expect((await db.listMessages(work.id)).map((m) => m.id)).toEqual([said.id]);
    expect((await db.getConversation(loose.id))!.starred).toBe(true);
  });
});
