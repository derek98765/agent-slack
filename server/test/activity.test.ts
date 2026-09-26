import { describe, expect, it } from 'vitest';
import type { ServerEvent } from 'shared';
import { ActivityStore, mentionsUser, snippet } from '../src/activity.ts';
import { openTestDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { TaskStore } from '../src/tasks.ts';

const tick = () => new Promise((r) => setTimeout(r, 0));

async function setup(name = 'Derek') {
  const db = (await openTestDb());
  const bus = new EventBus();
  const events: ServerEvent[] = [];
  bus.subscribe((e) => events.push(e));
  const tasks = new TaskStore(db.sql);
  const agent = db.createAgent({ name: 'Bot' });
  const dm = (await db.createConversation({ kind: 'direct', title: 'Bot' }));
  (await db.addMember(dm.id, agent.id));
  const ws = (await db.createWorkspace({ name: 'W', path: '/tmp/w' }));
  const group = (await db.createConversation({ kind: 'group', title: 'launch', workspaceId: ws.id }));
  (await db.addMember(group.id, agent.id));
  const activity = new ActivityStore(db, bus, () => name);
  const reply = async (conversationId: string, text: string, kind: 'chat' | 'ask' = 'chat') => {
    const message = (await db.insertMessage({ conversationId, sender: 'agent', agentId: agent.id, text, kind }));
    bus.emit({ type: 'turn.done', turnId: 't', message });
    return message;
  };
  return { db, bus, events, tasks, agent, dm, group, ws, activity, reply };
}

describe('mentionsUser', () => {
  it('matches @Name as a whole word, any case, with spaces in the name', async () => {
    expect(mentionsUser('hey @Derek, thoughts?', 'Derek')).toBe(true);
    expect(mentionsUser('@derek fung please', 'Derek Fung')).toBe(true);
    expect(mentionsUser('@Derekk no', 'Derek')).toBe(false);
    expect(mentionsUser('mail me@Derek.com', 'Derek')).toBe(false);
    expect(mentionsUser('@Derek', '')).toBe(false);
  });
  it('snippet collapses whitespace and caps the length', async () => {
    expect(snippet('  a\n\n b  ')).toBe('a b');
    expect(snippet('x'.repeat(300)).length).toBe(200);
  });
});

describe('read positions', () => {
  it('counts new replies after the read position, clears on markConversationRead', async () => {
    const db = (await openTestDb());
    const bus = new EventBus();
    const agent = db.createAgent({ name: 'Bot' });
    const conv = (await db.createConversation({ kind: 'direct', title: 'Bot' }));
    (await db.insertMessage({ conversationId: conv.id, sender: 'user', text: 'old' }));
    (await db.insertMessage({ conversationId: conv.id, sender: 'agent', agentId: agent.id, text: 'old reply' }));
    const activity = new ActivityStore(db, bus, () => 'Derek');
    expect((await activity.unreadCounts())).toEqual({ [conv.id]: 1 });
    await activity.markConversationRead(conv.id);
    expect((await activity.unreadCounts())).toEqual({});
    (await db.insertMessage({ conversationId: conv.id, sender: 'user', text: 'mine' }));
    (await db.insertMessage({ conversationId: conv.id, sender: 'agent', agentId: agent.id, text: 'new reply' }));
    (await db.insertMessage({ conversationId: conv.id, sender: 'system', text: 'note' }));
    expect((await activity.unreadCounts())).toEqual({ [conv.id]: 2 });
    const events: ServerEvent[] = [];
    bus.subscribe((e) => events.push(e));
    (await activity.markConversationRead(conv.id));
    expect((await activity.unreadCounts())).toEqual({});
    expect(events).toEqual([{ type: 'conversation.read', conversationId: conv.id, lastReadSeq: 5 }]);
    new ActivityStore(db, bus, () => 'Derek'); // a second boot keeps the positions
    expect((await activity.unreadCounts())).toEqual({});
  });
});

describe('producers', () => {
  it('a reply mentioning the user in a channel is a mention; a channel reply without one is not an item; a DM reply is a reply item', async () => {
    const { activity, events, reply, group, dm, agent, ws } = (await setup());
    const m = await reply(group.id, 'Done. @Derek can you check the PR?');
    await reply(dm.id, 'here you go');
    await reply(group.id, 'talking to @Bot only');
    await tick();
    const items = (await activity.list());
    expect(items.map((i) => i.kind)).toEqual(['reply', 'mention']);
    expect(items[1]).toMatchObject({ kind: 'mention', conversationId: group.id, messageId: m.id, agentId: agent.id, workspaceId: ws.id, text: 'Done. @Derek can you check the PR?', read: false });
    expect(items[0]).toMatchObject({ kind: 'reply', conversationId: dm.id, text: 'here you go', read: false });
    expect(events.filter((e) => e.type === 'activity.created')).toHaveLength(2);
  });

  it('an ask message is an ask item even without a mention', async () => {
    const { activity, reply, group } = (await setup());
    await reply(group.id, 'Ship to staging first?', 'ask');
    await tick();
    expect((await activity.list()).map((i) => i.kind)).toEqual(['ask']);
  });

  it('the display name is read when the message arrives', async () => {
    const { activity, reply, group } = (await setup('Ada'));
    await reply(group.id, '@Derek?');
    await reply(group.id, '@Ada?');
    await tick();
    expect((await activity.list()).map((i) => i.text)).toEqual(['@Ada?']);
  });

  it('an approval request is an item that is read once the approval is resolved', async () => {
    const { db, bus, activity, events, group, agent } = (await setup());
    const approval = (await db.insertApproval({ conversationId: group.id, agentId: agent.id, toolName: 'Bash', input: { command: 'rm -rf build' } }));
    bus.emit({ type: 'approval.requested', approval });
    await tick();
    expect((await activity.list())[0]).toMatchObject({ kind: 'approval', approvalId: approval.id, text: 'Bash: rm -rf build', read: false });
    bus.emit({ type: 'approval.resolved', approval: (await db.resolveApproval(approval.id, 'allowed'))! });
    await tick();
    expect((await activity.list())[0].read).toBe(true);
    expect(events.at(-1)).toEqual({ type: 'activity.read', ids: [(await activity.list())[0].id] });
  });

  it('task items on assignment to the user and on moving to Review, nothing otherwise', async () => {
    const { activity, tasks, ws } = (await setup());
    const base = { description: '', status: 'backlog' as const, assignee: null, priority: 'medium' as const, branch: null, conversationId: null };
    const t = (await tasks.create(ws.id, { ...base, title: 'Fix login' }));
    expect((await activity.taskChanged(null, t))).toEqual([]);
    const mine = (await tasks.update(t.id, { assignee: 'user' }))!;
    expect((await activity.taskChanged(t, mine)).map((i) => i.kind)).toEqual(['task_assigned']);
    const retitled = (await tasks.update(t.id, { title: 'Fix login page' }))!;
    expect((await activity.taskChanged(mine, retitled))).toEqual([]);
    const review = (await tasks.update(t.id, { status: 'review' }))!;
    expect((await activity.taskChanged(retitled, review)).map((i) => i.kind)).toEqual(['task_review']);
    const fresh = (await tasks.create(ws.id, { ...base, title: 'New', assignee: 'user', status: 'review' }));
    expect((await activity.taskChanged(null, fresh)).map((i) => i.kind)).toEqual(['task_assigned', 'task_review']);
    expect((await activity.list())[0]).toMatchObject({ taskId: fresh.id, workspaceId: ws.id, text: 'New', agentId: null });
  });
});

describe('mentions from every path', () => {
  it('a Mind\'s late reply (message.created only) that mentions the user is a mention, once', async () => {
    const { db, bus, agent, group, activity } = await setup();
    const message = await db.insertMessage({ conversationId: group.id, sender: 'agent', agentId: agent.id, text: '@Derek done late' });
    bus.emit({ type: 'message.created', message });
    bus.emit({ type: 'message.created', message });
    await tick(); await tick();
    const items = await activity.list();
    expect(items.map((i) => [i.kind, i.messageId])).toEqual([['mention', message.id]]);
  });
  it('a DM message that mentions the user is a mention, not a plain reply', async () => {
    const { dm, activity, reply } = await setup();
    await reply(dm.id, '@Derek have a look');
    await tick();
    expect((await activity.list()).map((i) => i.kind)).toEqual(['mention']);
  });
  it('backfill adds old mentions and questions, read when the conversation was read past them, and never twice', async () => {
    const { db, agent, dm, group, activity } = await setup();
    const old = await db.insertMessage({ conversationId: group.id, sender: 'agent', agentId: agent.id, text: 'hi @Derek' });
    await activity.markConversationRead(group.id);
    const fresh = await db.insertMessage({ conversationId: dm.id, sender: 'agent', agentId: agent.id, text: '@derek look' });
    await db.insertMessage({ conversationId: dm.id, sender: 'agent', agentId: agent.id, text: 'plain old reply' });
    const ask = await db.insertMessage({ conversationId: group.id, sender: 'agent', agentId: agent.id, text: 'which one?', kind: 'ask' });
    const added = await activity.backfill();
    expect(added.map((i) => [i.messageId, i.kind, i.read, i.createdAt])).toEqual([
      [old.id, 'mention', true, old.createdAt], [fresh.id, 'mention', false, fresh.createdAt], [ask.id, 'ask', false, ask.createdAt],
    ]);
    expect(await activity.backfill()).toEqual([]);
    expect(await activity.list()).toHaveLength(3);
  });
  it('backfill turns an old DM reply item that mentions the user into a mention', async () => {
    const { db, dm, activity, reply } = await setup('Someone');
    await reply(dm.id, '@Derek look');
    await tick();
    expect((await activity.list()).map((i) => i.kind)).toEqual(['reply']);
    const renamed = new ActivityStore(db, new EventBus(), () => 'Derek');
    await renamed.backfill();
    expect((await renamed.list()).map((i) => i.kind)).toEqual(['mention']);
  });
});

describe('marking and pruning', () => {
  it('markRead takes ids or everything, reports only what changed; reading a conversation reads its items', async () => {
    const { activity, events, reply, group, tasks, ws } = (await setup());
    await reply(group.id, '@Derek one');
    await reply(group.id, '@Derek two');
    await tick();
    const base = { description: '', status: 'backlog' as const, assignee: 'user', priority: 'medium' as const, branch: null, conversationId: null };
    (await activity.taskChanged(null, (await tasks.create(ws.id, { ...base, title: 'T' }))));
    const [task, two, one] = (await activity.list());
    expect((await activity.markRead([one.id, 'nope']))).toEqual([one.id]);
    expect((await activity.markRead([one.id]))).toEqual([]);
    (await activity.markConversationRead(group.id));
    expect((await activity.list()).map((i) => i.read)).toEqual([false, true, true]);
    expect(events.at(-1)).toEqual({ type: 'activity.read', ids: [two.id] });
    expect((await activity.markRead())).toEqual([task.id]);
    expect((await activity.markRead())).toEqual([]);
  });

  it('prune drops items whose conversation, message, approval or task is gone', async () => {
    const { db, activity, events, reply, group, dm, tasks, ws, agent } = (await setup());
    const kept = await reply(group.id, '@Derek keep');
    const cleared = await reply(group.id, '@Derek clear');
    await tick();
    const base = { description: '', status: 'backlog' as const, assignee: 'user', priority: 'medium' as const, branch: null, conversationId: null };
    const t = (await tasks.create(ws.id, { ...base, title: 'T' }));
    (await activity.taskChanged(null, t));
    const approval = (await db.insertApproval({ conversationId: dm.id, agentId: agent.id, toolName: 'Bash', input: {} }));
    await db.sql.run('DELETE FROM approvals WHERE id = $1', [approval.id]);
    (await activity.markConversationRead(dm.id));
    expect((await activity.prune())).toEqual([]);
    (await db.deleteMessage(cleared.id));
    (await tasks.delete(t.id));
    const gone = (await activity.prune());
    expect(gone).toHaveLength(2);
    expect((await activity.list()).map((i) => i.messageId)).toEqual([kept.id]);
    expect(events.at(-1)).toEqual({ type: 'activity.deleted', ids: gone });
    (await activity.markConversationRead(group.id));
    (await db.deleteConversation(group.id));
    (await activity.prune());
    expect((await activity.list())).toEqual([]);
    expect(await db.sql.many('SELECT conversation_id FROM conversation_reads')).toEqual([{ conversation_id: dm.id }]);
  });
});

describe('REST', () => {
  async function app(replyText: string) {
    const { createApp } = await import('../src/app.ts');
    const { ApprovalBroker } = await import('../src/permissions.ts');
    const { TurnCoordinator } = await import('../src/turns.ts');
    const { Orchestrator } = await import('../src/orchestrator.ts');
    const { ProfileStore } = await import('../src/profile.ts');
    const { mkdirSync, mkdtempSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const db = (await openTestDb());
    const bus = new EventBus();
    const events: ServerEvent[] = [];
    bus.subscribe((e) => events.push(e));
    const dataDir = mkdtempSync(join(tmpdir(), 'data-'));
    mkdirSync(join(dataDir, 'workspace'));
    const ws = (await db.createWorkspace({ name: 'Default', path: join(dataDir, 'workspace') }));
    (await db.setSetting('selected_workspace_id', ws.id));
    const agent = db.createAgent({ name: 'Bot' });
    const other = db.createAgent({ name: 'Other' });
    const dm = (await db.createConversation({ kind: 'direct', title: 'Bot' }));
    (await db.addMember(dm.id, agent.id));
    const group = (await db.createConversation({ kind: 'group', title: 'launch', workspaceId: ws.id }));
    (await db.addMember(group.id, agent.id)); (await db.addMember(group.id, other.id));
    const approvals = new ApprovalBroker({ db, bus });
    const run = async () => ({ text: replyText, blocks: [{ type: 'text' as const, text: replyText }], sessionId: 's', costUsd: 0, error: null });
    const profile = new ProfileStore(db, dataDir, () => 'derek');
    const turns = new TurnCoordinator({ db, bus, run, dataDir, approvals, userName: () => profile.get().displayName });
    const orchestrator = new Orchestrator({ db, bus, turns });
    const importDir = join(dataDir, 'claude-agents');
    mkdirSync(importDir);
    const a = createApp({ db, bus, turns, orchestrator, approvals, dataDir, importDir, profile });
    const call = async (method: string, url: string, body?: unknown) => {
      const res = await a.request(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
      return { status: res.status, body: res.status === 204 ? null : await res.json() };
    };
    const settle = async () => { await orchestrator.whenIdle(dm.id); await orchestrator.whenIdle(group.id); await tick(); };
    return { db, events, ws, dm, group, agent, call, settle };
  }

  it('unread counts a DM reply until the conversation is read', async () => {
    const { dm, call, settle, events } = await app('hello');
    await call('POST', `/api/conversations/${dm.id}/messages`, { text: 'hi' });
    await settle();
    expect((await call('GET', '/api/unread')).body).toEqual({ [dm.id]: 1 });
    expect((await call('POST', `/api/conversations/${dm.id}/read`)).body).toEqual({ lastReadSeq: 2 });
    expect((await call('GET', '/api/unread')).body).toEqual({});
    expect(events.some((e) => e.type === 'conversation.read' && e.conversationId === dm.id)).toBe(true);
    expect((await call('POST', '/api/conversations/nope/read')).status).toBe(404);
  });

  it('a channel reply that mentions the user by display name lands in the feed; reading the channel clears it', async () => {
    const { group, dm, call, settle, events } = await app('@Derek please look');
    await call('POST', `/api/conversations/${group.id}/messages`, { text: '@Bot go' });
    await call('POST', `/api/conversations/${dm.id}/messages`, { text: 'go' });
    await settle();
    const items = (await call('GET', '/api/activity')).body as { kind: string; conversationId: string; read: boolean }[];
    // The same reply in the DM mentions the user too, so it's a mention there as well.
    expect(items.map((i) => [i.kind, i.conversationId, i.read])).toEqual(expect.arrayContaining([['mention', group.id, false], ['mention', dm.id, false]]));
    expect(events.filter((e) => e.type === 'activity.created')).toHaveLength(2);
    await call('POST', `/api/conversations/${group.id}/read`);
    await call('POST', `/api/conversations/${dm.id}/read`);
    expect(((await call('GET', '/api/activity')).body as { read: boolean }[]).map((i) => i.read)).toEqual([true, true]);
  });

  it('task items come and go with the task; mark-read takes ids or everything', async () => {
    const { ws, call, events } = await app('x');
    const t = (await call('POST', `/api/workspaces/${ws.id}/tasks`, { title: 'A', assignee: 'user' })).body as { id: string };
    const u = (await call('POST', `/api/workspaces/${ws.id}/tasks`, { title: 'B' })).body as { id: string };
    await call('PUT', `/api/tasks/${u.id}`, { status: 'review' });
    await call('PUT', `/api/tasks/${u.id}`, { title: 'B2' });
    let items = (await call('GET', '/api/activity')).body as { id: string; kind: string; taskId: string; read: boolean }[];
    expect(items.map((i) => [i.kind, i.taskId])).toEqual([['task_review', u.id], ['task_assigned', t.id]]);
    expect((await call('POST', '/api/activity/read', { ids: 5 })).status).toBe(400);
    expect((await call('POST', '/api/activity/read', { ids: [items[0].id] })).body).toEqual({ ids: [items[0].id] });
    expect((await call('POST', '/api/activity/read', {})).body).toEqual({ ids: [items[1].id] });
    await call('DELETE', `/api/tasks/${u.id}`);
    items = (await call('GET', '/api/activity')).body as typeof items;
    expect(items.map((i) => i.taskId)).toEqual([t.id]);
    expect(events.at(-1)).toMatchObject({ type: 'activity.deleted' });
  });

  it('clearing a channel drops the items that pointed at its messages', async () => {
    const { group, call, settle } = await app('@derek?');
    await call('POST', `/api/conversations/${group.id}/messages`, { text: '@Bot go' });
    await settle();
    expect((await call('GET', '/api/activity')).body).toHaveLength(1);
    await call('DELETE', `/api/conversations/${group.id}/messages`);
    expect((await call('GET', '/api/activity')).body).toEqual([]);
  });
});
