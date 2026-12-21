import { describe, expect, it } from 'vitest';
import { NEEDS_YOU_KINDS, type ActivityItem, type ActivityKind } from 'shared';
import {
  headline, inFilter, KIND_ICON, kindTone, needsYouItems, placeLine, tabCount, unreadItems, useActivity, waitingByConversation, type ActivityFilter,
} from '../src/activity.ts';
import { opensTask } from '../src/notify.ts';

const item = (id: string, over: Partial<ActivityItem> = {}): ActivityItem => ({
  id, kind: 'mention', conversationId: 'c1', messageId: 'm1', approvalId: null, taskId: null, workspaceId: 'w', agentId: 'a',
  text: 'hi', read: false, createdAt: '2026-09-25T10:00:00Z', ...over,
});

describe('activity helpers', () => {
  it('counts unread items per conversation and overall', () => {
    const items = [item('1'), item('2', { read: true }), item('3', { conversationId: 'c2' }), item('4', { conversationId: null, kind: 'task_assigned' })];
    expect(waitingByConversation(items)).toEqual({ c1: 1, c2: 1 });
    expect(unreadItems(items).map((i) => i.id)).toEqual(['1', '3', '4']);
  });

  it('only the Needs you kinds count for the badge and the waiting counts; news stays unread but uncounted', () => {
    const items = [
      item('1'), item('2', { kind: 'problem' }), item('3', { kind: 'files' }), item('4', { kind: 'pr_opened' }),
      item('5', { kind: 'work_done' }), item('6', { kind: 'staff_action' }), item('7', { kind: 'branch_merged' }),
    ];
    expect(needsYouItems(items).map((i) => i.id)).toEqual(['1', '2']);
    expect(waitingByConversation(items)).toEqual({ c1: 2 });
    expect(unreadItems(items)).toHaveLength(7);
  });

  it('writes a headline per kind, naming the channel when there is one', () => {
    expect(headline(item('1'), 'Bot', '#launch')).toBe('Bot mentioned you in #launch');
    expect(headline(item('1', { kind: 'ask' }), 'PM', '#launch')).toBe('PM has a question in #launch');
    expect(headline(item('1', { kind: 'approval' }), 'Bot', null)).toBe('Bot is waiting for an approval');
    expect(headline(item('1', { kind: 'task_assigned' }), '', null)).toBe('A task was assigned to you');
    expect(headline(item('1', { kind: 'task_review' }), '', null)).toBe('A task moved to Blocked');
  });
});

describe('the four tabs', () => {
  const every: ActivityKind[] = ['mention', 'reply', 'ask', 'plan', 'approval', 'task_assigned', 'task_review', 'task_ready', 'cleanup',
    'problem', 'pr_opened', 'branch_merged', 'work_done', 'files', 'staff_action'];
  const ids = (filter: ActivityFilter) => every.filter((kind) => inFilter(item(kind, { kind }), filter));

  it('All has everything; Messages the DMs and mentions; Needs you what waits on you; Work what happened to the work', () => {
    expect(ids('all')).toEqual(every);
    expect(ids('messages')).toEqual(['mention', 'reply']);
    expect(ids('needs')).toEqual(['ask', 'plan', 'approval', 'task_assigned', 'task_review', 'task_ready', 'problem']);
    expect(ids('work')).toEqual(['task_assigned', 'task_review', 'task_ready', 'cleanup', 'pr_opened', 'branch_merged', 'work_done', 'files', 'staff_action']);
    // No DMs or mentions in Needs you, no problems in Work, and every kind is in a tab besides All.
    expect(ids('needs')).not.toContain('mention');
    expect(ids('needs')).not.toContain('reply');
    expect(ids('work')).not.toContain('problem');
    for (const k of every) expect(ids('messages').includes(k) || ids('needs').includes(k) || ids('work').includes(k)).toBe(true);
    // The tab is narrower than the badge's rule: every kind in it still counts for the badge.
    for (const k of ids('needs')) expect(NEEDS_YOU_KINDS.has(k)).toBe(true);
  });

  it('only Needs you shows a count: its own unread items, not the badge (which counts DMs and mentions too)', () => {
    const items = [
      item('1'), item('2', { kind: 'problem' }), item('3', { kind: 'files' }), item('4', { kind: 'work_done' }),
      item('5', { kind: 'reply' }), item('6', { kind: 'approval' }), item('7', { kind: 'ask', read: true }),
    ];
    expect(tabCount(items, 'needs')).toBe(2);
    expect(needsYouItems(items)).toHaveLength(4); // the rail badge: mention, problem, reply, approval
    for (const f of ['all', 'messages', 'work'] as const) expect(tabCount(items, f)).toBe(0);
  });

  it('the Activity menu says where Open goes: the task, except for a problem, which opens its chat', () => {
    expect(opensTask(item('1', { kind: 'task_ready', taskId: 't' }))).toBe(true);
    expect(opensTask(item('1', { kind: 'problem', taskId: 't' }))).toBe(false);
    expect(opensTask(item('1', { kind: 'mention' }))).toBe(false);
  });

  it('every kind has an icon and a label; a problem is red, an approval amber only while it waits', () => {
    for (const kind of every) {
      expect(KIND_ICON[kind]).toBeTruthy();
      expect(placeLine(item('x', { kind }), '#launch')).toBeTruthy();
    }
    expect(new Set(every.map((k) => KIND_ICON[k])).size).toBe(every.length - 2); // the three task events share one
    expect(kindTone(item('1', { kind: 'problem' }))).toBe('danger');
    expect(kindTone(item('1', { kind: 'problem', read: true }))).toBe('danger');
    expect(kindTone(item('1', { kind: 'approval' }))).toBe('warn');
    expect(kindTone(item('1', { kind: 'approval', read: true }))).toBeNull();
    expect(kindTone(item('1', { kind: 'files' }))).toBeNull();
    expect(placeLine(item('1', { kind: 'staff_action' }), '#launch')).toBe('Channel opened in #launch');
    expect(placeLine(item('1', { kind: 'work_done' }), null)).toBe('Work finished');
  });
});

describe('activity store', () => {
  it('handles created (no duplicates), read and deleted events', () => {
    useActivity.setState({ items: [] });
    const s = useActivity.getState();
    s.handle({ type: 'activity.created', item: item('1') });
    s.handle({ type: 'activity.created', item: item('2') });
    s.handle({ type: 'activity.created', item: item('1') });
    expect(useActivity.getState().items.map((i) => i.id)).toEqual(['2', '1']);
    s.handle({ type: 'activity.read', ids: ['1', 'nope'] });
    expect(useActivity.getState().items.map((i) => i.read)).toEqual([false, true]);
    s.handle({ type: 'activity.deleted', ids: ['2'] });
    expect(useActivity.getState().items.map((i) => i.id)).toEqual(['1']);
  });

  it('markRead is optimistic and posts the ids (or nothing for all)', async () => {
    useActivity.setState({ items: [item('1'), item('2'), item('3', { read: true })] });
    const bodies: string[] = [];
    globalThis.fetch = (async (_url: string, init?: RequestInit) => {
      bodies.push(String(init?.body));
      return new Response('{"ids":[]}', { headers: { 'content-type': 'application/json' } });
    }) as unknown as typeof fetch;
    await useActivity.getState().markRead(['1']);
    expect(useActivity.getState().items.map((i) => i.read)).toEqual([true, false, true]);
    await useActivity.getState().markRead();
    expect(useActivity.getState().items.every((i) => i.read)).toBe(true);
    expect(bodies).toEqual(['{"ids":["1"]}', '{}']);
  });
});
