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
    // The agents finishing in the channel is a "work done" item as well.
    expect(events.filter((e) => e.type === 'activity.created' && e.item.kind === 'mention')).toHaveLength(2);
    expect(items.filter((i) => i.kind === 'work_done').map((i) => i.conversationId)).toEqual([group.id]);
    await call('POST', `/api/conversations/${group.id}/read`);
    await call('POST', `/api/conversations/${dm.id}/read`);
    expect(((await call('GET', '/api/activity')).body as { read: boolean }[]).map((i) => i.read)).toEqual([true, true, true]);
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
    const kinds = async () => ((await call('GET', '/api/activity')).body as { kind: string }[]).map((i) => i.kind).sort();
    expect(await kinds()).toEqual(['mention', 'work_done']);
    await call('DELETE', `/api/conversations/${group.id}/messages`);
    expect(await kinds()).toEqual(['work_done']); // not tied to a message
  });
});

describe('items for what agents do without messaging you', () => {
  it('a failed reply is one problem item with the error; the user pressing Stop is none', async () => {
    const { db, bus, activity, group, agent } = await setup();
    const message = await db.insertMessage({ conversationId: group.id, sender: 'agent', agentId: agent.id, text: 'half' });
    bus.emit({ type: 'turn.started', turnId: 't1', conversationId: group.id, agentId: agent.id });
    bus.emit({ type: 'turn.done', turnId: 't1', message, outcome: 'failed' });
    bus.emit({ type: 'turn.error', turnId: 't1', conversationId: group.id, error: 'Usage limit reached' });
    bus.emit({ type: 'turn.error', turnId: 't1', conversationId: group.id, error: 'Usage limit reached' });
    bus.emit({ type: 'turn.started', turnId: 't2', conversationId: group.id, agentId: agent.id });
    bus.emit({ type: 'turn.error', turnId: 't2', conversationId: group.id, error: 'stopped' });
    await tick(); await tick();
    const items = await activity.list();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: 'problem', conversationId: group.id, messageId: message.id, agentId: agent.id, text: 'Usage limit reached', read: false });
  });

  it('a failed DM reply is a problem, not also a DM reply', async () => {
    const { db, bus, activity, dm, agent } = await setup();
    const message = await db.insertMessage({ conversationId: dm.id, sender: 'agent', agentId: agent.id, text: 'half' });
    bus.emit({ type: 'turn.done', turnId: 't1', message, outcome: 'failed' });
    bus.emit({ type: 'turn.error', turnId: 't1', conversationId: dm.id, error: 'boom' });
    await tick(); await tick();
    expect((await activity.list()).map((i) => i.kind)).toEqual(['problem']);
  });

  it('hitting the cost cap is one unread problem per conversation', async () => {
    const { bus, activity, group } = await setup();
    bus.emit({ type: 'cost.capped', conversationId: group.id, capUsd: 1, spentUsd: 1.2 });
    await tick(); await tick();
    bus.emit({ type: 'cost.capped', conversationId: group.id, capUsd: 1, spentUsd: 1.3 });
    await tick(); await tick();
    const items = await activity.list();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: 'problem', conversationId: group.id, text: 'Cost cap of $1.00 reached ($1.20 spent)' });
  });

  it('a task that could not start opens its channel, or #general when it has none; once per reason', async () => {
    const { db, activity, tasks, ws, group } = await setup();
    const base = { description: '', status: 'in_progress' as const, assignee: null, priority: 'medium' as const, branch: null };
    const main = await db.ensureMainChannel(ws.id, undefined, []);
    const noChannel = await tasks.create(ws.id, { ...base, title: 'A', conversationId: null });
    const withChannel = await tasks.create(ws.id, { ...base, title: 'B', conversationId: group.id });
    expect(await activity.startFailed(noChannel, 'branch is busy')).toMatchObject({ kind: 'problem', conversationId: main.id, taskId: noChannel.id });
    expect(await activity.startFailed(noChannel, 'branch is busy')).toBeNull();
    expect(await activity.startFailed(withChannel, 'branch is busy')).toMatchObject({ conversationId: group.id });
  });

  it('one files item per reply lists every non-code file; code, notes and edits are left out', async () => {
    const { db, bus, activity, group, agent, reply } = await setup();
    const write = (file_path: string) => ({ type: 'tool_use' as const, id: file_path, name: 'Write', input: { file_path } });
    const message = await db.insertMessage({
      conversationId: group.id, sender: 'agent', agentId: agent.id, text: 'made them', blocks: [
        write('/w/out/mock.png'), write('/w/out/spec.pdf'), write('/w/out/mock.png'), write('/w/src/app.ts'),
        write('/w/.claude/agent-memory/MEMORY.md'), write('/w/notes/plan.md'),
        { type: 'tool_use', id: 'e', name: 'Edit', input: { file_path: '/w/README.md' } },
      ],
    });
    bus.emit({ type: 'turn.done', turnId: 't', message });
    bus.emit({ type: 'message.created', message });
    await tick(); await tick();
    const items = await activity.list();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: 'files', conversationId: group.id, messageId: message.id, text: 'Created mock.png, spec.pdf, plan.md' });
    await activity.backfill();
    expect(await activity.list()).toHaveLength(1);
  });

  it('a files item does not hide the reply or mention item of the same message', async () => {
    const { db, bus, activity, group, agent } = await setup();
    const message = await db.insertMessage({
      conversationId: group.id, sender: 'agent', agentId: agent.id, text: '@Derek it is ready',
      blocks: [{ type: 'tool_use', id: 'w', name: 'Write', input: { file_path: '/w/a.html' } }],
    });
    bus.emit({ type: 'turn.done', turnId: 't', message });
    await tick(); await tick();
    expect((await activity.list()).map((i) => i.kind).sort()).toEqual(['files', 'mention']);
  });

  it('a PR, a merge and the Chief of Staff opening a channel are items once; finished work is one unread per channel', async () => {
    const { db, activity, tasks, ws, group, agent } = await setup();
    const task = await tasks.create(ws.id, { title: 'Launch', description: '', status: 'review', assignee: null, priority: 'medium', branch: null, conversationId: group.id });
    const pr = await activity.prOpened(group.id, task, 'https://github.com/o/r/pull/1');
    expect(pr).toMatchObject({ kind: 'pr_opened', conversationId: group.id, taskId: task.id });
    expect(await activity.prOpened(group.id, task, 'https://github.com/o/r/pull/1')).toBeNull();
    expect(await activity.branchMerged(group.id, task, 'task/launch', 'main', 'abc1234')).toMatchObject({ kind: 'branch_merged', text: 'task/launch merged into main; ready to archive' });
    const first = await activity.workDone(group.id);
    expect(first).toMatchObject({ kind: 'work_done', conversationId: group.id });
    expect(await activity.workDone(group.id)).toBeNull();
    const dm = await db.createConversation({ kind: 'direct', title: 'D' });
    expect(await activity.workDone(dm.id)).toBeNull();
    const opened = await activity.workOpened({ id: group.id, title: 'launch', workspaceId: ws.id }, agent.id, ['Bot', 'Ada']);
    expect(opened).toMatchObject({ kind: 'staff_action', conversationId: group.id, agentId: agent.id, text: 'Opened #launch for your request, with Bot, Ada' });
  });

  it('a denied or failed Write makes no files item; a Write that worked does', async () => {
    const { db, bus, activity, group, agent } = await setup();
    const write = (id: string, file_path: string) => ({ type: 'tool_use' as const, id, name: 'Write', input: { file_path } });
    const message = await db.insertMessage({
      conversationId: group.id, sender: 'agent', agentId: agent.id, text: 'tried', blocks: [
        write('w1', '/w/denied.pdf'), { type: 'tool_result', toolUseId: 'w1', content: 'denied', isError: true },
        write('w2', '/w/ok.pdf'), { type: 'tool_result', toolUseId: 'w2', content: 'ok', isError: false },
      ],
    });
    bus.emit({ type: 'turn.done', turnId: 't', message });
    await tick(); await tick();
    expect((await activity.list()).map((i) => i.text)).toEqual(['Created ok.pdf']);
    const only = await db.insertMessage({
      conversationId: group.id, sender: 'agent', agentId: agent.id, text: 'tried again',
      blocks: [write('w3', '/w/nope.png'), { type: 'tool_result', toolUseId: 'w3', content: 'denied', isError: true }],
    });
    bus.emit({ type: 'turn.done', turnId: 't3', message: only });
    await tick(); await tick();
    expect(await activity.list()).toHaveLength(1);
  });

  it('a task that cannot start with no channel and no #general makes no item', async () => {
    const { db, activity, tasks } = await setup();
    const lonely = await db.createWorkspace({ name: 'Lonely', path: '/tmp/lonely' });
    const task = await tasks.create(lonely.id, { title: 'C', description: '', status: 'in_progress', assignee: null, priority: 'medium', branch: null, conversationId: null });
    expect(await activity.startFailed(task, 'busy')).toBeNull();
    expect(await activity.list()).toEqual([]);
  });

  it('finished work is quiet when the user stopped the round, when it failed, or when the channel is read to the end', async () => {
    const { db, bus, activity, group, agent } = await setup();
    const userSays = async () => { bus.emit({ type: 'message.created', message: await db.insertMessage({ conversationId: group.id, sender: 'user', text: 'go' }) }); };
    const agentSays = async () => { await db.insertMessage({ conversationId: group.id, sender: 'agent', agentId: agent.id, text: 'done' }); };
    await userSays(); await agentSays();
    bus.emit({ type: 'turn.error', turnId: 'a', conversationId: group.id, error: 'stopped' });
    expect(await activity.workDone(group.id)).toBeNull();
    await userSays(); await agentSays();
    bus.emit({ type: 'turn.error', turnId: 'b', conversationId: group.id, error: 'boom' });
    expect(await activity.workDone(group.id)).toBeNull();
    await userSays(); await agentSays();
    await activity.markConversationRead(group.id);
    expect(await activity.workDone(group.id)).toBeNull();
    await userSays(); await agentSays();
    expect(await activity.workDone(group.id)).toMatchObject({ kind: 'work_done' });
    expect(await activity.workDone(group.id)).toBeNull();
  });

  it('a round the Chief of Staff starts after a stopped or failed one reports its finished work', async () => {
    const { db, bus, activity, group, agent } = await setup();
    const chief = db.createAgent({ name: 'Chief' });
    const relay = async () => {
      bus.emit({ type: 'message.created', message: await db.insertMessage({ conversationId: group.id, sender: 'agent', agentId: chief.id, kind: 'relay', text: 'Please build it' }) });
    };
    const agentSays = async () => { await db.insertMessage({ conversationId: group.id, sender: 'agent', agentId: agent.id, text: 'done' }); };
    // A failed round, then a relay starts the next one: its finished work is news.
    await relay(); await agentSays();
    bus.emit({ type: 'turn.error', turnId: 'a', conversationId: group.id, error: 'boom' });
    await relay(); await agentSays();
    expect(await activity.workDone(group.id)).toMatchObject({ kind: 'work_done' });
    await activity.markRead();
    // A stopped round is read once: the next round reports even when no message started it.
    await agentSays();
    bus.emit({ type: 'turn.error', turnId: 'b', conversationId: group.id, error: 'stopped' });
    expect(await activity.workDone(group.id)).toBeNull();
    await agentSays();
    expect(await activity.workDone(group.id)).toMatchObject({ kind: 'work_done' });
  });

  it('only the Needs you kinds count', async () => {
    const { needsYou } = await import('shared');
    for (const k of ['mention', 'reply', 'ask', 'plan', 'approval', 'problem', 'task_assigned', 'task_review', 'task_ready', 'cleanup'] as const) expect(needsYou(k)).toBe(true);
    for (const k of ['files', 'pr_opened', 'branch_merged', 'work_done', 'staff_action'] as const) expect(needsYou(k)).toBe(false);
  });
});
