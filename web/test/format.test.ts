import { describe, expect, it } from 'vitest';
import { formatTime, groupMessages } from '../src/format.ts';
import type { Message } from 'shared';

const m = (id: string, sender: Message['sender'], agentId: string | null, minute: number): Message => ({
  id, conversationId: 'c', sender, agentId, text: id, blocks: [{ type: 'text', text: id }], costUsd: null,
  createdAt: new Date(Date.UTC(2026, 0, 1, 12, minute)).toISOString(),
});

describe('groupMessages', () => {
  it('collapses same-sender messages within 5 minutes, splits on sender change, gap, or system', () => {
    const groups = groupMessages([
      m('u1', 'user', null, 0), m('u2', 'user', null, 3),
      m('a1', 'agent', 'A', 4), m('a2', 'agent', 'A', 12),
      m('s1', 'system', null, 13), m('a3', 'agent', 'A', 13), m('a4', 'agent', 'A', 14),
    ]);
    expect(groups.map((g) => g.items.map((i) => i.id))).toEqual([['u1', 'u2'], ['a1'], ['a2'], ['s1'], ['a3', 'a4']]);
  });
  it('appends the live turn to a trailing group from the same agent, else as its own group', () => {
    const live = { turnId: 't', conversationId: 'c', agentId: 'A', blocks: [], liveText: 'typing' };
    expect(groupMessages([m('a1', 'agent', 'A', 0)], live).at(-1)?.items.map((i) => i.id)).toEqual(['a1', 'live:t']);
    expect(groupMessages([m('u1', 'user', null, 0)], live).map((g) => g.items.length)).toEqual([1, 1]);
  });
});

describe('formatTime', () => {
  it('formats as h:mm AM/PM in local time', () => {
    expect(formatTime(new Date(2026, 0, 1, 13, 5).toISOString())).toBe('1:05 PM');
  });
});

describe('splitRoutingLines', () => {
  it('turns @Name: lines for known members into chips and keeps the rest as text, dropping DONE and SAY/ASK prefixes', async () => {
    const { splitRoutingLines } = await import('../src/format.ts');
    const lines = splitRoutingLines('Plan:\n- **@qa:** run the suite\n@Nobody: x\nSAY: then review\nDONE', ['QA', 'Designer']);
    expect(lines).toEqual([{ text: 'Plan:' }, { to: 'QA', task: 'run the suite' }, { text: '@Nobody: x' }, { text: 'then review' }]);
    expect(splitRoutingLines('@QA: a\nTHEN\n@Designer: b', ['QA', 'Designer'])).toEqual([{ to: 'QA', task: 'a' }, { then: true }, { to: 'Designer', task: 'b' }]);
  });
});

describe('groupMessages with several live turns', () => {
  it('appends one live item per running agent', () => {
    const lives = [
      { turnId: 't1', conversationId: 'c', agentId: 'A', blocks: [], liveText: 'a…' },
      { turnId: 't2', conversationId: 'c', agentId: 'B', blocks: [], liveText: 'b…' },
    ];
    const groups = groupMessages([], lives);
    expect(groups.map((g) => [g.agentId, g.items[0].liveText])).toEqual([['A', 'a…'], ['B', 'b…']]);
  });
});
