import { describe, expect, it } from 'vitest';
import type { ActivityItem, ConversationWithMembers, Message } from 'shared';
import { costLevel, queueSummary, waitingAskIds } from '../src/format.ts';
import { notificationFor } from '../src/notify.ts';
import { useStore } from '../src/store.ts';

const m = (id: string, sender: Message['sender'], kind: Message['kind'] = 'chat') => ({ id, sender, kind });

describe('ASK cards wait until the user posts', () => {
  it('asks after the last user message are waiting; earlier ones are answered', () => {
    expect([...waitingAskIds([m('1', 'user'), m('2', 'agent', 'ask'), m('3', 'user'), m('4', 'agent', 'ask'), m('5', 'system')])]).toEqual(['4']);
    expect([...waitingAskIds([m('1', 'agent', 'ask'), m('2', 'agent', 'ask')])]).toEqual(['1', '2']);
    expect(waitingAskIds([m('1', 'agent', 'ask'), m('2', 'user')]).size).toBe(0);
  });
});

describe('queue strip text', () => {
  it('names who runs now and the waves after, in order', () => {
    expect(queueSummary(['Builder'], [['Reviewer'], ['Tester']])).toEqual({ running: 'Builder', next: 'Reviewer, then Tester' });
    expect(queueSummary([], [['Reviewer', 'Tester'], ['PM']])).toEqual({ running: '', next: 'Reviewer & Tester, then PM' });
    expect(queueSummary(['A', 'B'], [])).toEqual({ running: 'A, B', next: '' });
    expect(queueSummary([], [])).toBeNull();
  });
});

describe('cost chip', () => {
  it('warns from 80% of the cap and turns red at the cap', () => {
    expect(costLevel(5, null)).toBe('ok');
    expect(costLevel(0.79, 1)).toBe('ok');
    expect(costLevel(0.8, 1)).toBe('near');
    expect(costLevel(1, 1)).toBe('over');
  });
});

describe('notifications', () => {
  const conv = { id: 'g1', kind: 'group', title: 'launch', members: [{ id: 'pm', name: 'PM' }] } as unknown as ConversationWithMembers;
  const item = (kind: ActivityItem['kind'], read = false): ActivityItem => ({
    id: 'i1', kind, conversationId: 'g1', messageId: 'm1', approvalId: null, taskId: null, workspaceId: 'w1', agentId: 'pm', text: 'Which DB?', read, createdAt: '',
  });
  it('only approvals, questions, mentions and ready-for-review notify, with the feed headline as the title', () => {
    expect(notificationFor(item('ask'), [conv])).toEqual({ title: 'PM has a question in #launch', body: 'Which DB?' });
    expect(notificationFor(item('approval'), [conv])?.title).toBe('PM is waiting for an approval in #launch');
    expect(notificationFor(item('mention'), [conv])).not.toBeNull();
    expect(notificationFor(item('task_ready'), [conv])?.title).toBe('A task is ready for review');
    expect(notificationFor(item('problem'), [conv])).not.toBeNull();
    expect(notificationFor(item('files'), [conv])).toBeNull();
    expect(notificationFor(item('reply'), [conv])).toBeNull();
    expect(notificationFor(item('task_assigned'), [conv])).toBeNull();
    expect(notificationFor(item('ask', true), [conv])).toBeNull();
  });
});

describe('store: queues and multi-tab events', () => {
  it('queue.changed sets or clears a conversation\'s waiting waves', () => {
    const s = useStore.getState();
    s.handle({ type: 'queue.changed', conversationId: 'c1', waves: [['a'], ['b', 'c']] });
    expect(useStore.getState().queues.c1).toEqual([['a'], ['b', 'c']]);
    s.handle({ type: 'queue.changed', conversationId: 'c1', waves: [] });
    expect(useStore.getState().queues.c1).toBeUndefined();
  });

  it('conversation.deleted drops it and moves off it when it was open', () => {
    const c = (id: string) => ({ id, kind: 'direct', title: id, members: [], workspaceId: null, taskId: null }) as unknown as ConversationWithMembers;
    globalThis.fetch = (async () => new Response('[]', { headers: { 'content-type': 'application/json' } })) as unknown as typeof fetch;
    useStore.setState({ conversations: [c('d1'), c('d2')], activeId: 'd1' });
    useStore.getState().handle({ type: 'conversation.deleted', conversationId: 'd1' });
    expect(useStore.getState().conversations.map((x) => x.id)).toEqual(['d2']);
    expect(useStore.getState().activeId).toBe('d2');
  });
});
