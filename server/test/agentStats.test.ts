import { describe, expect, it } from 'vitest';
import { openTestDb } from '../src/db.ts';
import { agentOverview, workspaceCost } from '../src/agentStats.ts';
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

describe('workspaceCost', () => {
  it("sums the agents' replies in the workspace's channels only (not DMs, not other workspaces)", async () => {
    const db = (await openTestDb());
    const bot = db.createAgent({ name: 'Bot' });
    const ws = (await db.createWorkspace({ name: 'W', path: '/tmp/w' }));
    const other = (await db.createWorkspace({ name: 'X', path: '/tmp/x' }));
    const dm = (await db.createConversation({ kind: 'direct', title: 'Bot' }));
    const a = (await db.createConversation({ kind: 'group', title: 'a', workspaceId: ws.id }));
    const b = (await db.createConversation({ kind: 'group', title: 'b', workspaceId: ws.id }));
    const x = (await db.createConversation({ kind: 'group', title: 'x', workspaceId: other.id }));
    (await db.insertMessage({ conversationId: dm.id, sender: 'agent', agentId: bot.id, text: 'dm', costUsd: 9 }));
    (await db.insertMessage({ conversationId: a.id, sender: 'agent', agentId: bot.id, text: 'old', costUsd: 1 }));
    (await db.insertMessage({ conversationId: a.id, sender: 'user', text: 'hi' }));
    (await db.insertMessage({ conversationId: b.id, sender: 'agent', agentId: bot.id, text: 'b1', costUsd: 2 }));
    (await db.insertMessage({ conversationId: b.id, sender: 'agent', agentId: bot.id, text: 'plan', costUsd: null }));
    (await db.insertMessage({ conversationId: x.id, sender: 'agent', agentId: bot.id, text: 'x', costUsd: 7 }));
    await db.sql.run("UPDATE messages SET created_at = '2020-01-01T00:00:00.000Z' WHERE text = 'old'");

    const c = await workspaceCost(db.sql, ws.id);
    expect(c.totalUsd).toBeCloseTo(3);
    expect(c.last7dUsd).toBeCloseTo(2);
    expect(c.replies).toBe(3);
    expect(c.byChannel.map((r) => [r.title, r.usd, r.replies, r.archived])).toEqual([['b', 2, 2, false], ['a', 1, 1, false]]);
  });
});
