import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { openTestDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { Orchestrator } from '../src/orchestrator.ts';
import { ApprovalBroker } from '../src/permissions.ts';
import { ProfileStore } from '../src/profile.ts';
import { TurnCoordinator } from '../src/turns.ts';
import { agentOverview, homeStats, lastLines } from '../src/agentStats.ts';
import { TaskStore } from '../src/tasks.ts';

describe('agentOverview', () => {
  it('sums cost overall, over 7 days and per conversation, lists recent replies and splits tasks', async () => {
    const db = (await openTestDb());
    const tasks = new TaskStore(db.sql);
    const bot = db.createAgent({ name: 'Bot' });
    const other = db.createAgent({ name: 'Other' });
    const ws = (await db.createWorkspace({ name: 'W', path: '/tmp/w' }));
    const dm = (await db.createConversation({ kind: 'direct', title: 'Bot' }));
    const ch = (await db.createConversation({ kind: 'group', title: 'launch', workspaceId: ws.id }));
    (await db.insertMessage({ conversationId: dm.id, sender: 'user', text: 'hi' }));
    (await db.insertMessage({ conversationId: dm.id, sender: 'agent', agentId: bot.id, text: 'one', costUsd: 0.1 }));
    (await db.insertMessage({ conversationId: ch.id, sender: 'agent', agentId: bot.id, text: 'two', costUsd: 0.25 }));
    (await db.insertMessage({ conversationId: ch.id, sender: 'agent', agentId: other.id, text: 'not mine', costUsd: 5 }));
    // Pretend the first reply is old.
    await db.sql.run("UPDATE messages SET created_at = '2020-01-01T00:00:00.000Z' WHERE text = 'one'");
    const base = { description: '', priority: 'medium' as const, branch: null, conversationId: null };
    (await tasks.create(ws.id, { ...base, title: 'Ship it', status: 'done', assignee: bot.id }));
    (await tasks.create(ws.id, { ...base, title: 'Test it', status: 'in_progress', assignee: bot.id }));
    (await tasks.create(ws.id, { ...base, title: 'Someone else', status: 'done', assignee: other.id }));

    const o = (await agentOverview(db.sql, tasks, db.usage, bot.id));
    expect(o.cost.totalUsd).toBeCloseTo(0.35);
    expect(o.cost.last7dUsd).toBeCloseTo(0.25);
    expect(o.cost.replies).toBe(2);
    expect(o.cost.byConversation.map((c) => [c.title, c.kind, c.replies])).toEqual([['launch', 'group', 1], ['Bot', 'direct', 1]]);
    expect(o.recent.map((r) => r.text)).toEqual(['two', 'one']);
    expect(o.tasks.done.map((t) => t.title)).toEqual(['Ship it']);
    expect(o.tasks.open.map((t) => t.title)).toEqual(['Test it']);
  });
});

describe('homeStats', () => {
  const now = new Date('2026-12-05T12:00:00.000Z');
  const ago = (days: number, ms = 0) => new Date(now.getTime() - days * 86_400_000 + ms).toISOString();

  it("covers the period to the millisecond, across workspaces, with DMs as one sum and archived channels marked", async () => {
    const db = await openTestDb();
    const bot = db.createAgent({ name: 'Bot' });
    const one = await db.createWorkspace({ name: 'One', path: '/tmp/one' });
    const two = await db.createWorkspace({ name: 'Two', path: '/tmp/two' });
    const chan = (title: string, workspaceId: string) => db.createConversation({ kind: 'group', title, workspaceId });
    const a = await chan('a', one.id), b = await chan('b', two.id), old = await chan('old', two.id);
    const dm1 = await db.createConversation({ kind: 'direct', title: 'Bot' }), dm2 = await db.createConversation({ kind: 'direct', title: 'Bot 2' });
    await db.updateConversation(old.id, { archivedAt: ago(1) });
    const reply = async (conversationId: string, at: string, costUsd: number | null, sender: 'agent' | 'user' = 'agent') => {
      const m = await db.insertMessage({ conversationId, sender, agentId: sender === 'agent' ? bot.id : null, text: 'x', costUsd });
      await db.sql.run('UPDATE messages SET created_at = $1 WHERE id = $2', [at, m.id]);
    };
    await reply(a.id, ago(7), 1); // exactly 7 days ago: in
    await reply(a.id, ago(7, -1), 2); // a millisecond earlier: only in the month
    await reply(a.id, ago(1), 50, 'user'); // not an agent's
    await reply(b.id, ago(2), null); // on a plan: a reply without a price
    await reply(old.id, ago(30), 4);
    await reply(old.id, ago(30, -1), 8);
    await reply(dm1.id, ago(1), 0.25);
    await reply(dm2.id, ago(3), 0.5);

    const week = await homeStats(db.sql, 'week', now);
    expect(week).toMatchObject({ period: 'week', usd: 1.75, replies: 4, direct: { usd: 0.75, replies: 2 } });
    expect(week.channels).toEqual([
      { conversationId: a.id, title: 'a', workspaceId: one.id, usd: 1, replies: 1, archived: false },
      { conversationId: b.id, title: 'b', workspaceId: two.id, usd: 0, replies: 1, archived: false },
    ]);
    const month = await homeStats(db.sql, 'month', now);
    expect(month).toMatchObject({ usd: 7.75, replies: 6 });
    expect(month.channels.map((c) => [c.title, c.usd, c.archived])).toEqual([['old', 4, true], ['a', 3, false], ['b', 0, false]]);
    expect(await homeStats(db.sql, 'all', now)).toMatchObject({ usd: 15.75, replies: 7 });

    // A deleted workspace takes its messages with it, in every period.
    await db.deleteWorkspace(two.id);
    expect(await homeStats(db.sql, 'all', now)).toMatchObject({ usd: 3.75, replies: 4 });
    expect((await homeStats(await openTestDb().then((d) => d.sql), 'week', now))).toEqual({ period: 'week', usd: 0, replies: 0, finishedTasks: 0, channels: [], direct: { usd: 0, replies: 0 } });
  });

  it("one workspace's usage: its channels, the DM replies that ran in it, and its finished tasks", async () => {
    const db = await openTestDb();
    const tasks = new TaskStore(db.sql);
    const bot = db.createAgent({ name: 'Bot' });
    const one = await db.createWorkspace({ name: 'One', path: '/tmp/one' });
    const two = await db.createWorkspace({ name: 'Two', path: '/tmp/two' });
    const a = await db.createConversation({ kind: 'group', title: 'a', workspaceId: one.id });
    const b = await db.createConversation({ kind: 'group', title: 'b', workspaceId: two.id });
    // A DM that sits in One now: only the replies that ran in One count there, whatever its project is today.
    const dm = await db.createConversation({ kind: 'direct', title: 'Bot', workspaceId: one.id });
    const reply = (conversationId: string, costUsd: number, ranIn?: string | null) => db.insertMessage({
      conversationId, sender: 'agent', agentId: bot.id, text: 'x', costUsd,
      blocks: ranIn === undefined ? undefined : [{ type: 'text', text: 'x' }, { type: 'ran_in', workspaceId: ranIn, at: ago(1) }],
    });
    await reply(a.id, 1); await reply(a.id, 2); await reply(b.id, 4);
    await reply(dm.id, 0.5, one.id); await reply(dm.id, 8, two.id); await reply(dm.id, 16, null); await reply(dm.id, 32);
    const base = { description: '', assignee: null, priority: 'medium' as const, branch: null, conversationId: null };
    await tasks.create(one.id, { ...base, title: 'done in one', status: 'done' });
    await tasks.create(two.id, { ...base, title: 'done in two', status: 'done' });
    await tasks.create(two.id, { ...base, title: 'also two', status: 'done' });

    const forOne = await homeStats(db.sql, 'all', now, one.id);
    expect(forOne).toMatchObject({ usd: 3.5, replies: 3, finishedTasks: 1, direct: { usd: 0.5, replies: 1 } });
    expect(forOne.channels.map((c) => c.title)).toEqual(['a']);
    expect(await homeStats(db.sql, 'all', now, two.id)).toMatchObject({ usd: 12, replies: 2, finishedTasks: 2, direct: { usd: 8, replies: 1 } });
    await db.sql.run("UPDATE messages SET created_at = '2020-01-01T00:00:00.000Z' WHERE conversation_id = $1", [b.id]);
    expect(await homeStats(db.sql, 'week', now, two.id)).toMatchObject({ usd: 8, replies: 1, finishedTasks: 2 });
    expect(await homeStats(db.sql, 'all', now)).toMatchObject({ usd: 63.5, replies: 7, finishedTasks: 3 });
  });

  it('counts a task by when it last got to Done; archiving and editing it change nothing, reopening takes it out', async () => {
    const db = await openTestDb();
    const tasks = new TaskStore(db.sql);
    const ws = await db.createWorkspace({ name: 'W', path: '/tmp/w' });
    const make = (title: string, status: 'done' | 'review') => tasks.create(ws.id, { title, status, description: '', assignee: null, priority: 'medium', branch: null, conversationId: null });
    const finishedAt = async (id: string) => (await db.sql.one<{ finished_at: string | null }>('SELECT finished_at FROM tasks WHERE id = $1', [id]))!.finished_at;
    const set = (id: string, at: string | null) => db.sql.run('UPDATE tasks SET finished_at = $1 WHERE id = $2', [at, id]);
    const counts = async () => Promise.all((['week', 'month', 'all'] as const).map(async (p) => (await homeStats(db.sql, p, now)).finishedTasks));

    const made = await make('made in Done', 'done');
    expect(await finishedAt(made.id)).toBe(made.createdAt);
    const t = await make('t', 'review');
    expect(await finishedAt(t.id)).toBeNull();
    const done = (await tasks.update(t.id, { status: 'done' }))!;
    expect(await finishedAt(t.id)).toBe(done.updatedAt);

    await set(made.id, null); // from before the date was kept
    await set(t.id, ago(10));
    expect(await counts()).toEqual([0, 1, 2]);
    await tasks.update(t.id, { title: 'renamed' });
    await tasks.update(t.id, {}, 0);
    await tasks.setArchived(t.id, ago(0));
    expect(await finishedAt(t.id)).toBe(ago(10));
    expect(await counts()).toEqual([0, 1, 2]);

    await tasks.setArchived(t.id, null);
    await tasks.update(t.id, { status: 'in_progress' });
    expect(await finishedAt(t.id)).toBeNull();
    expect(await counts()).toEqual([0, 0, 1]);
    const again = (await tasks.update(t.id, { status: 'done' }))!;
    expect(await finishedAt(t.id)).toBe(again.updatedAt);
  });

  it('tasks already in Done take their date from the note in their channel, if there is one', async () => {
    const db = await openTestDb();
    const tasks = new TaskStore(db.sql);
    const ws = await db.createWorkspace({ name: 'W', path: '/tmp/w' });
    const make = async (title: string, status: 'done' | 'review', notes: [string, string, ('system' | 'user')?][]) => {
      const c = await db.createConversation({ kind: 'group', title, workspaceId: ws.id });
      for (const [text, at, sender = 'system'] of notes) {
        const m = await db.insertMessage({ conversationId: c.id, sender, text });
        await db.sql.run('UPDATE messages SET created_at = $1 WHERE id = $2', [at, m.id]);
      }
      await tasks.create(ws.id, { title, status, description: '', assignee: null, priority: 'medium', branch: null, conversationId: c.id });
    };
    await make('twice', 'done', [['Sam moved this to Done.', ago(20)], ['Sam moved this to In progress.', ago(15)], ['Sam moved this to Done.', ago(3)], ['Sam archived this channel.', ago(1)]]);
    await make('no note', 'done', [['Sam moved this to Done.', ago(2), 'user']]);
    await make('reopened', 'review', [['Sam moved this to Done.', ago(2)]]);
    // Back to how the table was before the migration, then run it.
    await db.sql.run('ALTER TABLE tasks DROP COLUMN finished_at');
    await db.sql.exec(readFileSync(new URL('../migrations/009_task_finished_at.sql', import.meta.url), 'utf8'));
    expect(await db.sql.many('SELECT title, finished_at FROM tasks ORDER BY title')).toEqual([
      { title: 'no note', finished_at: null }, { title: 'reopened', finished_at: null }, { title: 'twice', finished_at: ago(3) },
    ]);
  });
});

describe('lastLines', () => {
  it("each conversation's newest line from you or an agent, skipping notes, routing and empty text, cut to 300 characters", async () => {
    const db = await openTestDb();
    const bot = db.createAgent({ name: 'Bot' });
    const ws = await db.createWorkspace({ name: 'W', path: '/tmp/w' });
    const a = await db.createConversation({ kind: 'group', title: 'a', workspaceId: ws.id });
    const b = await db.createConversation({ kind: 'direct', title: 'Bot' });
    const quiet = await db.createConversation({ kind: 'group', title: 'quiet', workspaceId: ws.id });
    const say = async (conversationId: string, sender: 'user' | 'agent' | 'system', text: string, at: string, kind?: 'routing') => {
      const m = await db.insertMessage({ conversationId, sender, agentId: sender === 'agent' ? bot.id : null, text, kind });
      await db.sql.run('UPDATE messages SET created_at = $1 WHERE id = $2', [at, m.id]);
    };
    await say(a.id, 'user', 'first', '2026-01-01T00:00:00.000Z');
    await say(a.id, 'agent', 'the answer', '2026-01-02T00:00:00.000Z');
    await say(a.id, 'system', 'Moved to Done.', '2026-01-03T00:00:00.000Z');
    await say(a.id, 'agent', 'Routing to Bot', '2026-01-04T00:00:00.000Z', 'routing');
    await say(a.id, 'agent', '  ', '2026-01-05T00:00:00.000Z');
    await say(b.id, 'user', 'x'.repeat(400), '2026-01-01T00:00:00.000Z');
    await say(quiet.id, 'system', 'Created.', '2026-01-01T00:00:00.000Z');
    const lines = await lastLines(db.sql, [a.id, b.id, quiet.id, a.id]);
    expect(Object.keys(lines).sort()).toEqual([a.id, b.id].sort());
    expect(lines[a.id]).toEqual({ sender: 'agent', agentId: bot.id, text: 'the answer', createdAt: '2026-01-02T00:00:00.000Z' });
    expect(lines[b.id].text).toBe(`${'x'.repeat(300)}…`);
    expect(await lastLines(db.sql, [])).toEqual({});
  });
});

describe('the Home routes', () => {
  it('/api/overview takes a known period; /api/tasks lists the open tasks of every workspace', async () => {
    const db = await openTestDb(), bus = new EventBus(), dataDir = mkdtempSync(join(tmpdir(), 'home-'));
    const approvals = new ApprovalBroker({ db, bus });
    const turns = new TurnCoordinator({ db, bus, dataDir, approvals, run: async () => ({ text: '', blocks: [], sessionId: 's', costUsd: 0, error: null }) });
    const orchestrator = new Orchestrator({ db, bus, turns, userName: 'Sam' });
    const app = createApp({ db, bus, turns, orchestrator, approvals, dataDir, importDir: join(dataDir, 'none'), profile: new ProfileStore(db, dataDir, () => 'Sam') });
    for (const bad of ['', '?period=day']) expect((await app.request(`/api/overview${bad}`)).status).toBe(400);
    expect(await (await app.request('/api/overview?period=month')).json()).toMatchObject({ period: 'month', replies: 0 });
    expect((await app.request('/api/overview?period=month&workspace=nope')).status).toBe(404);
    const solo = await db.createWorkspace({ name: 'Solo', path: '/tmp/solo' });
    const ch = await db.createConversation({ kind: 'group', title: 'solo', workspaceId: solo.id });
    await db.insertMessage({ conversationId: ch.id, sender: 'agent', text: 'hi', costUsd: 2 });
    expect(await (await app.request(`/api/overview?period=all&workspace=${solo.id}`)).json()).toMatchObject({ period: 'all', usd: 2, replies: 1 });
    expect(await (await app.request(`/api/last-lines?ids=${ch.id},nope`)).json()).toEqual({ [ch.id]: expect.objectContaining({ sender: 'agent', text: 'hi' }) });
    expect(await (await app.request('/api/last-lines')).json()).toEqual({});
    await db.deleteWorkspace(solo.id);
    const tasks = new TaskStore(db.sql);
    const made: string[] = [];
    for (const name of ['One', 'Two']) {
      const ws = await db.createWorkspace({ name, path: `/tmp/${name}` });
      for (const status of ['backlog', 'done'] as const) made.push((await tasks.create(ws.id, { title: `${name} ${status}`, status, description: '', assignee: null, priority: 'low', branch: null, conversationId: null })).id);
      const gone = await tasks.create(ws.id, { title: 'archived', status: 'review', description: '', assignee: null, priority: 'low', branch: null, conversationId: null });
      await tasks.setArchived(gone.id, new Date().toISOString());
    }
    const open = (await (await app.request('/api/tasks')).json()) as { id: string }[];
    expect(open.map((t) => t.id).sort()).toEqual([made[0], made[2]].sort());
  });
});
