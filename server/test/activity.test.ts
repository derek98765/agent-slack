import { describe, expect, it } from 'vitest';
import type { ServerEvent } from 'shared';
import { ActivityStore, mentionsUser, snippet } from '../src/activity.ts';
import { openDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { TaskStore } from '../src/tasks.ts';

const tick = () => new Promise((r) => setTimeout(r, 0));

function setup(name = 'Derek') {
  const db = openDb(':memory:');
  const bus = new EventBus();
  const events: ServerEvent[] = [];
  bus.subscribe((e) => events.push(e));
  const tasks = new TaskStore(db.sql);
  const agent = db.createAgent({ name: 'Bot' });
  const dm = db.createConversation({ kind: 'direct', title: 'Bot' });
  db.addMember(dm.id, agent.id);
  const ws = db.createWorkspace({ name: 'W', path: '/tmp/w' });
  const group = db.createConversation({ kind: 'group', title: 'launch', workspaceId: ws.id });
  db.addMember(group.id, agent.id);
  const activity = new ActivityStore(db, bus, () => name);
  const reply = (conversationId: string, text: string, kind: 'chat' | 'ask' = 'chat') => {
    const message = db.insertMessage({ conversationId, sender: 'agent', agentId: agent.id, text, kind });
    bus.emit({ type: 'turn.done', turnId: 't', message });
    return message;
  };
  return { db, bus, events, tasks, agent, dm, group, ws, activity, reply };
}

describe('mentionsUser', () => {
  it('matches @Name as a whole word, any case, with spaces in the name', () => {
    expect(mentionsUser('hey @Derek, thoughts?', 'Derek')).toBe(true);
    expect(mentionsUser('@derek fung please', 'Derek Fung')).toBe(true);
    expect(mentionsUser('@Derekk no', 'Derek')).toBe(false);
    expect(mentionsUser('mail me@Derek.com', 'Derek')).toBe(false);
    expect(mentionsUser('@Derek', '')).toBe(false);
  });
  it('snippet collapses whitespace and caps the length', () => {
    expect(snippet('  a\n\n b  ')).toBe('a b');
    expect(snippet('x'.repeat(300)).length).toBe(200);
  });
});

describe('read positions', () => {
  it('marks existing history read on the first boot, counts new replies, clears on markConversationRead', () => {
    const db = openDb(':memory:');
    const bus = new EventBus();
    new TaskStore(db.sql);
    const agent = db.createAgent({ name: 'Bot' });
    const conv = db.createConversation({ kind: 'direct', title: 'Bot' });
    db.insertMessage({ conversationId: conv.id, sender: 'user', text: 'old' });
    db.insertMessage({ conversationId: conv.id, sender: 'agent', agentId: agent.id, text: 'old reply' });
    const activity = new ActivityStore(db, bus, () => 'Derek');
    expect(activity.unreadCounts()).toEqual({});
    db.insertMessage({ conversationId: conv.id, sender: 'user', text: 'mine' });
    db.insertMessage({ conversationId: conv.id, sender: 'agent', agentId: agent.id, text: 'new reply' });
    db.insertMessage({ conversationId: conv.id, sender: 'system', text: 'note' });
    expect(activity.unreadCounts()).toEqual({ [conv.id]: 2 });
    const events: ServerEvent[] = [];
    bus.subscribe((e) => events.push(e));
    activity.markConversationRead(conv.id);
    expect(activity.unreadCounts()).toEqual({});
    expect(events).toEqual([{ type: 'conversation.read', conversationId: conv.id, lastReadSeq: 5 }]);
    new ActivityStore(db, bus, () => 'Derek'); // a second boot keeps the positions
    expect(activity.unreadCounts()).toEqual({});
  });
});

describe('producers', () => {
  it('a reply mentioning the user in a channel is an item; the same in a DM is not', async () => {
    const { activity, events, reply, group, dm, agent, ws } = setup();
    const m = reply(group.id, 'Done. @Derek can you check the PR?');
    reply(dm.id, '@Derek here you go');
    reply(group.id, 'talking to @Bot only');
    await tick();
    const items = activity.list();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: 'mention', conversationId: group.id, messageId: m.id, agentId: agent.id, workspaceId: ws.id, text: 'Done. @Derek can you check the PR?', read: false });
    expect(events.filter((e) => e.type === 'activity.created')).toHaveLength(1);
  });

  it('an ask message is an ask item even without a mention', async () => {
    const { activity, reply, group } = setup();
    reply(group.id, 'Ship to staging first?', 'ask');
    await tick();
    expect(activity.list().map((i) => i.kind)).toEqual(['ask']);
  });

  it('the display name is read when the message arrives', async () => {
    const { activity, reply, group } = setup('Ada');
    reply(group.id, '@Derek?');
    reply(group.id, '@Ada?');
    await tick();
    expect(activity.list().map((i) => i.text)).toEqual(['@Ada?']);
  });

  it('an approval request is an item that is read once the approval is resolved', async () => {
    const { db, bus, activity, events, group, agent } = setup();
    const approval = db.insertApproval({ conversationId: group.id, agentId: agent.id, toolName: 'Bash', input: { command: 'rm -rf build' } });
    bus.emit({ type: 'approval.requested', approval });
    await tick();
    expect(activity.list()[0]).toMatchObject({ kind: 'approval', approvalId: approval.id, text: 'Bash: rm -rf build', read: false });
    bus.emit({ type: 'approval.resolved', approval: db.resolveApproval(approval.id, 'allowed')! });
    await tick();
    expect(activity.list()[0].read).toBe(true);
    expect(events.at(-1)).toEqual({ type: 'activity.read', ids: [activity.list()[0].id] });
  });

  it('task items on assignment to the user and on moving to Review, nothing otherwise', () => {
    const { activity, tasks, ws } = setup();
    const base = { description: '', status: 'backlog' as const, assignee: null, priority: 'medium' as const, branch: null, conversationId: null };
    const t = tasks.create(ws.id, { ...base, title: 'Fix login' });
    expect(activity.taskChanged(null, t)).toEqual([]);
    const mine = tasks.update(t.id, { assignee: 'user' })!;
    expect(activity.taskChanged(t, mine).map((i) => i.kind)).toEqual(['task_assigned']);
    const retitled = tasks.update(t.id, { title: 'Fix login page' })!;
    expect(activity.taskChanged(mine, retitled)).toEqual([]);
    const review = tasks.update(t.id, { status: 'review' })!;
    expect(activity.taskChanged(retitled, review).map((i) => i.kind)).toEqual(['task_review']);
    const fresh = tasks.create(ws.id, { ...base, title: 'New', assignee: 'user', status: 'review' });
    expect(activity.taskChanged(null, fresh).map((i) => i.kind)).toEqual(['task_assigned', 'task_review']);
    expect(activity.list()[0]).toMatchObject({ taskId: fresh.id, workspaceId: ws.id, text: 'New', agentId: null });
  });
});

describe('marking and pruning', () => {
  it('markRead takes ids or everything, reports only what changed; reading a conversation reads its items', async () => {
    const { activity, events, reply, group, tasks, ws } = setup();
    reply(group.id, '@Derek one');
    reply(group.id, '@Derek two');
    await tick();
    const base = { description: '', status: 'backlog' as const, assignee: 'user', priority: 'medium' as const, branch: null, conversationId: null };
    activity.taskChanged(null, tasks.create(ws.id, { ...base, title: 'T' }));
    const [task, two, one] = activity.list();
    expect(activity.markRead([one.id, 'nope'])).toEqual([one.id]);
    expect(activity.markRead([one.id])).toEqual([]);
    activity.markConversationRead(group.id);
    expect(activity.list().map((i) => i.read)).toEqual([false, true, true]);
    expect(events.at(-1)).toEqual({ type: 'activity.read', ids: [two.id] });
    expect(activity.markRead()).toEqual([task.id]);
    expect(activity.markRead()).toEqual([]);
  });

  it('prune drops items whose conversation, message, approval or task is gone', async () => {
    const { db, activity, events, reply, group, dm, tasks, ws, agent } = setup();
    const kept = reply(group.id, '@Derek keep');
    const cleared = reply(group.id, '@Derek clear');
    await tick();
    const base = { description: '', status: 'backlog' as const, assignee: 'user', priority: 'medium' as const, branch: null, conversationId: null };
    const t = tasks.create(ws.id, { ...base, title: 'T' });
    activity.taskChanged(null, t);
    const approval = db.insertApproval({ conversationId: dm.id, agentId: agent.id, toolName: 'Bash', input: {} });
    db.sql.prepare('DELETE FROM approvals WHERE id = ?').run(approval.id);
    activity.markConversationRead(dm.id);
    expect(activity.prune()).toEqual([]);
    db.deleteMessage(cleared.id);
    tasks.delete(t.id);
    const gone = activity.prune();
    expect(gone).toHaveLength(2);
    expect(activity.list().map((i) => i.messageId)).toEqual([kept.id]);
    expect(events.at(-1)).toEqual({ type: 'activity.deleted', ids: gone });
    activity.markConversationRead(group.id);
    db.deleteConversation(group.id);
    activity.prune();
    expect(activity.list()).toEqual([]);
    expect(db.sql.prepare('SELECT conversation_id FROM conversation_reads').all()).toEqual([{ conversation_id: dm.id }]);
  });
});
