import { describe, expect, it } from 'vitest';
import { openDb } from '../src/db.ts';
import { agentOverview } from '../src/agentStats.ts';
import { TaskStore } from '../src/tasks.ts';

describe('agentOverview', () => {
  it('sums cost overall, over 7 days and per conversation, lists recent replies and splits tasks', () => {
    const db = openDb(':memory:');
    const tasks = new TaskStore(db.sql);
    const bot = db.createAgent({ name: 'Bot' });
    const other = db.createAgent({ name: 'Other' });
    const ws = db.createWorkspace({ name: 'W', path: '/tmp/w' });
    const dm = db.createConversation({ kind: 'direct', title: 'Bot' });
    const ch = db.createConversation({ kind: 'group', title: 'launch', workspaceId: ws.id });
    db.insertMessage({ conversationId: dm.id, sender: 'user', text: 'hi' });
    db.insertMessage({ conversationId: dm.id, sender: 'agent', agentId: bot.id, text: 'one', costUsd: 0.1 });
    db.insertMessage({ conversationId: ch.id, sender: 'agent', agentId: bot.id, text: 'two', costUsd: 0.25 });
    db.insertMessage({ conversationId: ch.id, sender: 'agent', agentId: other.id, text: 'not mine', costUsd: 5 });
    // Pretend the first reply is old.
    db.sql.prepare("UPDATE messages SET created_at = '2020-01-01T00:00:00.000Z' WHERE text = 'one'").run();
    const base = { description: '', priority: 'medium' as const, branch: null, conversationId: null };
    tasks.create(ws.id, { ...base, title: 'Ship it', status: 'done', assignee: bot.id });
    tasks.create(ws.id, { ...base, title: 'Test it', status: 'in_progress', assignee: bot.id });
    tasks.create(ws.id, { ...base, title: 'Someone else', status: 'done', assignee: other.id });

    const o = agentOverview(db.sql, tasks, db.usage, bot.id);
    expect(o.cost.totalUsd).toBeCloseTo(0.35);
    expect(o.cost.last7dUsd).toBeCloseTo(0.25);
    expect(o.cost.replies).toBe(2);
    expect(o.cost.byConversation.map((c) => [c.title, c.kind, c.replies])).toEqual([['launch', 'group', 1], ['Bot', 'direct', 1]]);
    expect(o.recent.map((r) => r.text)).toEqual(['two', 'one']);
    expect(o.tasks.done.map((t) => t.title)).toEqual(['Ship it']);
    expect(o.tasks.open.map((t) => t.title)).toEqual(['Test it']);
  });
});
