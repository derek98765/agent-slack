import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cleanupOf, PM_ID, type ConversationWithMembers, type Message, type Task } from 'shared';
import { createApp } from '../src/app.ts';
import { ensureAdmin, ensureWorkCards } from '../src/admin.ts';
import { openTestDb, type Db } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { Orchestrator } from '../src/orchestrator.ts';
import { ApprovalBroker } from '../src/permissions.ts';
import { ProfileStore } from '../src/profile.ts';
import type { RunTurnInput, RunTurnResult } from '../src/runner.ts';
import { TaskStore } from '../src/tasks.ts';
import { TurnCoordinator } from '../src/turns.ts';
import { createAppTools } from '../src/appTool.ts';
import { tempRepo } from './helpers.ts';

const DAY = 24 * 60 * 60 * 1000;
const git = (dir: string, ...args: string[]) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim();

/** An app on a git workspace with the PM as admin, a Builder and a Reviewer. `clock` moves the cleanup check's time. */
async function setup(opts: { run?: (i: RunTurnInput) => Promise<RunTurnResult>; db?: Db } = {}) {
  const db = opts.db ?? await openTestDb();
  const bus = new EventBus();
  const dataDir = mkdtempSync(join(tmpdir(), 'data-'));
  const repo = tempRepo();
  git(repo, 'config', 'user.email', 't@t'); git(repo, 'config', 'user.name', 't');
  const ws = await db.createWorkspace({ name: 'Repo', path: repo });
  await db.setSetting('selected_workspace_id', ws.id);
  const admin = await ensureAdmin(db);
  const builder = db.createAgent({ name: 'Builder' });
  const reviewer = db.createAgent({ name: 'Reviewer' });
  const coder = db.createAgent({ name: 'Coder', engine: 'codex' });
  const run = opts.run ?? (async () => ({ text: 'DONE', blocks: [{ type: 'text' as const, text: 'DONE' }], sessionId: 's', costUsd: 0, error: null }));
  const approvals = new ApprovalBroker({ db, bus });
  const turns = new TurnCoordinator({ db, bus, run, dataDir, approvals });
  const orchestrator = new Orchestrator({ db, bus, turns, userName: 'Derek' });
  const clock = { now: Date.now() };
  const engines = () => ({ codex: { available: true, version: '1', authMode: 'chatgpt', models: [], reason: null } });
  const app = createApp({ db, bus, turns, orchestrator, approvals, dataDir, importDir: join(dataDir, 'none'), profile: new ProfileStore(db, dataDir, () => 'Derek'), engines, now: () => clock.now });
  const call = async (method: string, url: string, body?: unknown) => {
    const res = await app.request(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: res.status === 204 ? null : await res.json() };
  };
  const tasks = new TaskStore(db.sql);
  const channel = async (title: string, memberIds = [builder.id], kind = 'work') => {
    if (kind === 'discuss') {
      const legacy = await db.createConversation({ kind: 'group', title, workspaceId: ws.id, mode: 'discuss' });
      for (const id of [admin.id, ...memberIds]) await db.addMember(legacy.id, id);
      return (await db.getConversation(legacy.id))!;
    }
    return (await call('POST', '/api/conversations', { title, memberIds, workspaceId: ws.id })).body as ConversationWithMembers;
  };
  const conv = async (id: string) => (await db.getConversation(id))!;
  const idle = async (id: string) => { await new Promise((r) => setTimeout(r, 5)); await orchestrator.whenIdle(id); };
  return { db, bus, app, call, ws, repo, admin, builder, reviewer, coder, tasks, channel, conv, clock, turns, orchestrator, idle, dataDir };
}

describe('stage 39: the admin badge', () => {
  it('there is always exactly one admin; on upgrade the PM gets it on the Auto model and joins every channel', async () => {
    const db = await openTestDb();
    const pm = db.createAgent({ name: 'oscary', model: 'haiku' });
    db.agents.put({ ...pm, id: PM_ID });
    db.agents.delete(pm.id);
    const other = db.createAgent({ name: 'Other' });
    const ch = await db.createConversation({ kind: 'group', title: 'old' });
    await db.addMember(ch.id, other.id);
    const admin = await ensureAdmin(db);
    expect(admin).toMatchObject({ id: PM_ID, model: null, admin: true });
    expect(db.listAgents().filter((a) => a.admin)).toHaveLength(1);
    expect((await db.getConversation(ch.id))!.orchestratorId).toBe(PM_ID);
    // A second start changes nothing.
    await ensureAdmin(db);
    expect(db.listAgents().filter((a) => a.admin).map((a) => a.id)).toEqual([PM_ID]);
  });

  it('Set as admin moves it: the old admin leaves every channel (its messages stay), the new one joins and orchestrates', async () => {
    const s = await setup();
    const a = await s.channel('a');
    const b = await s.channel('b', [s.reviewer.id]);
    await s.db.insertMessage({ conversationId: a.id, sender: 'agent', agentId: s.admin.id, text: 'assigned' });
    const r = await s.call('POST', `/api/agents/${s.reviewer.id}/admin`);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ id: s.reviewer.id, admin: true });
    for (const id of [a.id, b.id]) {
      const c = await s.conv(id);
      expect(c.orchestratorId).toBe(s.reviewer.id);
      expect(c.members.map((m) => m.id)).not.toContain(s.admin.id);
    }
    expect((await s.db.listMessages(a.id)).map((m) => m.text)).toContain('assigned');
    expect((await s.db.listMessages(a.id)).at(-1)!.text).toMatch(/Reviewer is the Manager now/);
    expect(s.db.listAgents().filter((x) => x.admin).map((x) => x.id)).toEqual([s.reviewer.id]);
    // New channels get the new admin.
    expect((await s.channel('c')).orchestratorId).toBe(s.reviewer.id);
  });

  it("can be given to a Codex agent, and the holder can neither be deleted nor go on vacation", async () => {
    const s = await setup();
    await s.call('PUT', `/api/agents/${s.builder.id}`, { status: 'vacation' });
    expect((await s.call('POST', `/api/agents/${s.builder.id}/admin`)).status).toBe(400);
    expect((await s.call('DELETE', `/api/agents/${s.admin.id}`)).status).toBe(400);
    expect((await s.call('PUT', `/api/agents/${s.admin.id}`, { status: 'vacation' })).status).toBe(400);
    // Once the badge moves, the old admin is an ordinary agent again.
    await s.call('POST', `/api/agents/${s.reviewer.id}/admin`);
    expect((await s.call('DELETE', `/api/agents/${s.admin.id}`)).status).toBe(204);
    const promoted = await s.call('POST', `/api/agents/${s.coder.id}/admin`);
    expect(promoted.status).toBe(200);
    expect(promoted.body).toMatchObject({ id: s.coder.id, engine: 'codex', admin: true });
  });

  it('the admin cannot be removed from a channel', async () => {
    const s = await setup();
    const a = await s.channel('a');
    expect((await s.call('DELETE', `/api/conversations/${a.id}/members/${s.admin.id}`)).status).toBe(400);
  });
});

describe('stage 39: one way to make a channel', () => {
  it('every path adds the Manager, including channels created without additional agents', async () => {
    const s = await setup();
    const solo = await s.call('POST', '/api/conversations', { title: 'solo', memberIds: [], workspaceId: s.ws.id });
    expect(solo.status).toBe(201);
    expect((solo.body as ConversationWithMembers).members.map((m) => m.id)).toEqual([s.admin.id]);
    const modal = await s.channel('modal');
    expect(modal.members.map((m) => m.id).sort()).toEqual([s.admin.id, s.builder.id].sort());
    const pack = (await s.call('POST', '/api/packs/launch', { title: 'launch', workspaceId: s.ws.id })).body.conversation as ConversationWithMembers;
    expect(pack.members.some((m) => m.id === s.admin.id)).toBe(true);
    expect(pack.orchestratorId).toBe(s.admin.id);
    const tools = createAppTools({ fetch: (url, init) => s.app.request(url, init) });
    const tool = (name: string, args: object) => tools.definitions.find((t) => t.name === name)!.handler(args as never, {});
    await tool('create_channel', { name: 'tooled', members: ['Builder'] });
    const tooled = (await s.db.listConversations()).find((c) => c.title === 'tooled')!;
    expect(tooled.orchestratorId).toBe(s.admin.id);
    expect(await tool('create_channel', { name: 'empty', members: [] })).not.toMatchObject({ isError: true });
    const empty = (await s.db.listConversations()).find((c) => c.title === 'empty')!;
    expect(empty.members.map((m) => m.id)).toEqual([s.admin.id]);
    // A task's channel: just the admin.
    const t = (await s.call('POST', `/api/workspaces/${s.ws.id}/tasks`, { title: 'Fix it' })).body as Task;
    const moved = (await s.call('PUT', `/api/tasks/${t.id}`, { status: 'in_progress' })).body as Task;
    const tc = await s.conv(moved.conversationId!);
    expect(tc.members.map((m) => m.id)).toEqual([s.admin.id]);
    await s.idle(tc.id);
  });

  it('a work channel gets its card on a pinned branch, while a planning channel gets neither', async () => {
    const s = await setup();
    const work = await s.channel('launch');
    expect(work.mode).toBe('work');
    expect(work.branch).toBeTruthy();
    expect(await s.tasks.get(work.taskId!)).toMatchObject({ title: 'launch', status: 'in_progress', branch: work.branch, conversationId: work.id });
    const talk = await s.call('POST', '/api/conversations', { title: 'ideas', workspaceId: s.ws.id, memberIds: [s.builder.id], kind: 'discuss' });
    expect(talk.status).toBe(201);
    expect(talk.body).toMatchObject({ title: 'ideas', mode: 'discuss', branch: null, taskId: null, orchestratorId: s.admin.id });
  });

  it('existing work channels without a card each get one in In progress on their branch, once', async () => {
    const db = await openTestDb();
    const ws = await db.createWorkspace({ name: 'W', path: tempRepo() });
    const a = db.createAgent({ name: 'A' });
    const work = await db.createConversation({ kind: 'group', title: 'old work', workspaceId: ws.id });
    const talk = await db.createConversation({ kind: 'group', title: 'chat', workspaceId: ws.id, mode: 'discuss' });
    for (const c of [work, talk]) await db.addMember(c.id, a.id);
    expect(await ensureWorkCards(db)).toBe(1);
    expect(await ensureWorkCards(db)).toBe(0);
    const w = (await db.getConversation(work.id))!;
    expect(w.branch).toBe('chat/old-work');
    expect(await new TaskStore(db.sql).get(w.taskId!)).toMatchObject({ status: 'in_progress', branch: 'chat/old-work', title: 'old work' });
    expect((await db.getConversation(talk.id))!.taskId).toBeNull();
  });

  it('"Make this a task" gives a discussion its card and a branch, in the same channel', async () => {
    const s = await setup();
    const talk = await s.channel('ideas', [s.builder.id], 'discuss');
    const r = await s.call('POST', `/api/conversations/${talk.id}/task`, { title: 'Build the idea' });
    expect(r.status).toBe(201);
    expect(r.body.conversation).toMatchObject({ id: talk.id, mode: 'work', branch: 'chat/ideas', taskId: r.body.task.id });
    expect(r.body.task).toMatchObject({ title: 'Build the idea', status: 'in_progress', conversationId: talk.id });
    expect((await s.call('POST', `/api/conversations/${talk.id}/task`, {})).status).toBe(409);
  });

  it('staffing a task channel goes through the add-member checks and names each agent added', async () => {
    const s = await setup({
      run: async (i) => {
        const text = i.agent.id === PM_ID ? (i.prompt.includes('Moved to In progress') && !i.prompt.includes('Builder]') ? '@Builder: do it' : 'DONE') : 'built';
        return { text, blocks: [{ type: 'text', text }], sessionId: `s-${i.agent.id}`, costUsd: 0, error: null };
      },
    });
    const t = (await s.call('POST', `/api/workspaces/${s.ws.id}/tasks`, { title: 'Fix it' })).body as Task;
    const moved = (await s.call('PUT', `/api/tasks/${t.id}`, { status: 'in_progress' })).body as Task;
    await s.idle(moved.conversationId!);
    expect((await s.db.listMessages(moved.conversationId!)).map((m) => m.text)).toContain('@Builder joined the channel, invited by PM.');
  });
});

describe('stage 39: a card and its channel are one object', () => {
  it('archive from the channel: read-only, out of the sidebar, the card leaves the board; unarchive brings both back', async () => {
    const s = await setup();
    const ch = await s.channel('launch');
    await s.tasks.update(ch.taskId!, { status: 'review' });
    const r = await s.call('POST', `/api/conversations/${ch.id}/archive`);
    expect(r.status).toBe(200);
    expect(r.body.conversation.archivedAt).toBeTruthy();
    expect(r.body.task.archivedAt).toBeTruthy();
    expect((await s.tasks.list(s.ws.id)).map((t) => t.id)).not.toContain(ch.taskId);
    expect((await s.call('GET', `/api/workspaces/${s.ws.id}/archived-tasks`)).body.map((t: Task) => t.id)).toEqual([ch.taskId]);
    const post = await s.call('POST', `/api/conversations/${ch.id}/messages`, { text: 'hello?' });
    expect(post.status).toBe(409);
    expect(post.body.archived).toBe(true);
    expect((await s.call('POST', `/api/conversations/${ch.id}/move`, { index: 0 })).status).toBe(400);
    const back = await s.call('POST', `/api/tasks/${ch.taskId}/unarchive`);
    expect(back.status).toBe(200);
    expect(back.body.conversation.archivedAt).toBeNull();
    expect(back.body.task).toMatchObject({ archivedAt: null, status: 'review' }); // back in its old column
    expect((await s.call('POST', `/api/conversations/${ch.id}/messages`, { text: 'hello' })).status).toBe(201);
  });

  it('archive asks before stopping working agents, then stops them', async () => {
    let release!: () => void;
    const s = await setup({ run: (i) => new Promise((ok) => { release = () => ok({ text: 'x', blocks: [], sessionId: 's', costUsd: 0, error: null }); i.signal?.addEventListener('abort', () => release()); }) });
    const ch = await s.channel('busy');
    await s.call('POST', `/api/conversations/${ch.id}/messages`, { text: '@Builder go' });
    await new Promise((r) => setTimeout(r, 10));
    const ask = await s.call('POST', `/api/conversations/${ch.id}/archive`);
    expect(ask.status).toBe(409);
    expect(ask.body.busy).toBe(true);
    const done = await s.call('POST', `/api/conversations/${ch.id}/archive`, { stop: true });
    expect(done.status).toBe(200);
    expect(s.turns.isBusy(ch.id)).toBe(false);
  });

  it('the worktree goes only when the branch is merged; unmerged work keeps it, with a warning; the branch stays', async () => {
    const s = await setup();
    const merged = await s.channel('merged');
    const kept = await s.channel('kept');
    const mergedDir = await s.turns.workspaces.ensureCwd(await s.conv(merged.id));
    const keptDir = await s.turns.workspaces.ensureCwd(await s.conv(kept.id));
    writeFileSync(join(keptDir, 'a.txt'), 'work');
    git(keptDir, 'add', '.'); git(keptDir, 'commit', '-qm', 'work');
    const a = await s.call('POST', `/api/conversations/${merged.id}/archive`);
    expect(a.body).toMatchObject({ keptWorktree: null, warning: null });
    expect(existsSync(mergedDir)).toBe(false);
    const b = await s.call('POST', `/api/conversations/${kept.id}/archive`);
    expect(b.body.keptWorktree).toBe(keptDir);
    expect(b.body.warning).toMatch(/isn't merged/);
    expect(existsSync(keptDir)).toBe(true);
    expect(git(s.repo, 'branch', '--list', merged.branch!)).toContain(merged.branch!);
  });

  it('delete from either side removes both; renaming one side leaves the other side and the branch alone', async () => {
    const s = await setup();
    const a = await s.channel('alpha');
    const cardTitle = (await s.tasks.get(a.taskId!))!.title;
    // Renaming the channel leaves the card's title alone, and the branch keeps its name.
    expect((await s.call('PUT', `/api/conversations/${a.id}`, { title: 'beta' })).status).toBe(200);
    expect(await s.conv(a.id)).toMatchObject({ title: 'beta', branch: a.branch });
    expect((await s.tasks.get(a.taskId!))!.title).toBe(cardTitle);
    // Renaming the card leaves the channel alone, and the branch keeps its name.
    await s.call('PUT', `/api/tasks/${a.taskId}`, { title: 'Gamma ray page' });
    expect(await s.conv(a.id)).toMatchObject({ title: 'beta', branch: a.branch });
    expect((await s.tasks.get(a.taskId!))!.title).toBe('Gamma ray page');
    expect((await s.tasks.get(a.taskId!))!.branch).toBe(a.branch);
    // A second channel rename still leaves the renamed card alone.
    await s.call('PUT', `/api/conversations/${a.id}`, { title: 'beta2' });
    expect((await s.tasks.get(a.taskId!))!.title).toBe('Gamma ray page');
    expect((await s.call('DELETE', `/api/tasks/${a.taskId}`)).status).toBe(204);
    expect(await s.db.getConversation(a.id)).toBeNull();
    const b = await s.channel('delta');
    expect((await s.call('DELETE', `/api/conversations/${b.id}`)).status).toBe(204);
    expect(await s.tasks.get(b.taskId!)).toBeNull();
  });

  it('Done keeps the channel open; reopening uses the same channel and branch', async () => {
    const s = await setup();
    const t = (await s.call('POST', `/api/workspaces/${s.ws.id}/tasks`, { title: 'Ship' })).body as Task;
    const started = (await s.call('PUT', `/api/tasks/${t.id}`, { status: 'in_progress' })).body as Task;
    await s.idle(started.conversationId!);
    await s.call('PUT', `/api/tasks/${t.id}`, { status: 'done' });
    expect((await s.call('POST', `/api/conversations/${started.conversationId}/messages`, { text: 'one more thing' })).status).toBe(201);
    await s.idle(started.conversationId!);
    const again = (await s.call('PUT', `/api/tasks/${t.id}`, { status: 'in_progress' })).body as Task;
    expect(again.conversationId).toBe(started.conversationId);
    expect(again.branch).toBe(started.branch);
    await s.idle(started.conversationId!);
    expect((await s.db.listMessages(started.conversationId!)).filter((m) => m.kind === 'task')).toHaveLength(2);
  });
});

describe('stage 39: the cleanup reminder', () => {
  const doneChannel = async (s: Awaited<ReturnType<typeof setup>>, title: string) => {
    const ch = await s.channel(title);
    await s.tasks.update(ch.taskId!, { status: 'done' });
    return ch;
  };
  const reminder = async (s: Awaited<ReturnType<typeof setup>>) => (await s.call('POST', '/api/cleanup/check')).body.message as Message | null;

  it('Done channels quiet for 30 days go in one message in the admin DM, with an Activity item; others never do', async () => {
    const s = await setup();
    const a = await doneChannel(s, 'a');
    await s.channel('open'); // In progress
    await s.channel('talk', [s.builder.id], 'discuss');
    expect(await reminder(s)).toBeNull(); // not 30 days yet
    s.clock.now += 31 * DAY;
    const m = (await reminder(s))!;
    expect(m.text).toBe('You have 1 inactive channel. Want to clean them up?');
    expect(cleanupOf(m)!.channelIds).toEqual([a.id]);
    const dm = (await s.db.conversationsForAgent(s.admin.id)).find((c) => c.kind === 'direct')!;
    expect(m).toMatchObject({ conversationId: dm.id, sender: 'agent', agentId: s.admin.id, kind: 'cleanup' });
    await new Promise((r) => setTimeout(r, 10));
    expect((await s.call('GET', '/api/activity')).body.filter((i: { kind: string }) => i.kind === 'cleanup')).toHaveLength(1);
  });

  it('one message kept up to date: a new inactive channel changes its count; a post or a reopen takes one out', async () => {
    const s = await setup();
    const a = await doneChannel(s, 'a');
    s.clock.now += 31 * DAY;
    const first = (await reminder(s))!;
    const b = await doneChannel(s, 'b');
    s.clock.now += 31 * DAY;
    const second = (await reminder(s))!;
    expect(second.id).toBe(first.id);
    expect(cleanupOf(second)!.channelIds.sort()).toEqual([a.id, b.id].sort());
    expect(second.text).toMatch(/2 inactive channels/);
    // Someone posts in a (now), and b's task is reopened.
    await s.db.insertMessage({ conversationId: a.id, sender: 'user', text: 'still here', createdAt: new Date(s.clock.now).toISOString() });
    await s.tasks.update(b.taskId!, { status: 'in_progress' });
    const third = (await reminder(s))!;
    expect(third.id).toBe(first.id);
    expect(cleanupOf(third)!.channelIds).toEqual([]);
    expect((await s.db.listMessages(third.conversationId)).filter((m) => m.kind === 'cleanup')).toHaveLength(1);
  });

  it('Clean up all archives each, names the ones with unmerged work, and Undo brings them back; Take a look lists them', async () => {
    const s = await setup();
    const a = await doneChannel(s, 'a');
    const b = await doneChannel(s, 'b');
    const dir = await s.turns.workspaces.ensureCwd(await s.conv(b.id));
    writeFileSync(join(dir, 'x.txt'), 'x'); git(dir, 'add', '.'); git(dir, 'commit', '-qm', 'x');
    s.clock.now += 31 * DAY;
    const m = (await reminder(s))!;
    const rows = (await s.call('GET', `/api/cleanup/${m.id}`)).body as { id: string; merged: boolean }[];
    expect(rows.map((r) => [r.id, r.merged])).toEqual([[a.id, true], [b.id, false]]);
    const cleaned = (await s.call('POST', `/api/cleanup/${m.id}/all`)).body as Message;
    expect(cleaned.text).toMatch(/^Cleaned up 2 channels\. #b has work that isn't merged/);
    expect(cleanupOf(cleaned)).toMatchObject({ cleaned: [a.id, b.id], kept: ['b'] });
    expect((await s.conv(a.id)).archivedAt).toBeTruthy();
    expect(existsSync(dir)).toBe(true);
    const undone = (await s.call('POST', `/api/cleanup/${m.id}/undo`)).body as Message;
    expect((await s.conv(a.id)).archivedAt).toBeNull();
    expect(cleanupOf(undone)!.cleaned).toBeUndefined();
    expect(cleanupOf(undone)!.channelIds.sort()).toEqual([a.id, b.id].sort());
  });

  it('does not archive a channel added to the reminder after the user confirmed its list', async () => {
    const s = await setup();
    const confirmed = await doneChannel(s, 'confirmed');
    s.clock.now += 31 * DAY;
    const current = (await reminder(s))!;
    const added = await doneChannel(s, 'added');
    const updated = (await reminder(s))!;
    expect(updated.id).toBe(current.id);
    expect(cleanupOf(updated)?.channelIds).toContain(added.id);
    const response = await s.call('POST', `/api/cleanup/${current.id}/all`, { channelIds: [confirmed.id] });
    expect(response.status).toBe(200);
    expect(cleanupOf(response.body)?.cleaned).toEqual([confirmed.id]);
    expect((await s.conv(confirmed.id)).archivedAt).toBeTruthy();
    expect((await s.conv(added.id)).archivedAt).toBeNull();
  });
});
