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
    const live = { turnId: 't', conversationId: 'c', agentId: 'A', blocks: [], liveText: 'Done.\n\nNext\n' };
    const recent = { ...m('a1', 'agent', 'A', 0), createdAt: new Date(Date.now() - 60_000).toISOString() };
    expect(groupMessages([recent], live).at(-1)?.items.map((i) => i.id)).toEqual(['a1', 'live:t']);
    expect(groupMessages([m('u1', 'user', null, 0)], live).map((g) => g.items.length)).toEqual([1, 1]);
    // More than 5 minutes after the agent's last message: a new group, as for stored messages.
    expect(groupMessages([m('a1', 'agent', 'A', 0)], live).map((g) => g.items.length)).toEqual([1, 1]);
  });
});

describe('formatTime', () => {
  it('formats as h:mm AM/PM in local time', () => {
    expect(formatTime(new Date(2026, 0, 1, 13, 5).toISOString())).toBe('1:05 PM');
  });
  it('is blank for an invalid date', () => {
    expect(formatTime('not a date')).toBe('');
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
      { turnId: 't1', conversationId: 'c', agentId: 'A', blocks: [], liveText: 'a.\n\nb\n' },
      { turnId: 't2', conversationId: 'c', agentId: 'B', blocks: [{ type: 'text' as const, text: 'x' }], liveText: '' },
    ];
    const groups = groupMessages([], lives);
    expect(groups.map((g) => [g.agentId, g.items[0].id])).toEqual([['A', 'live:t1'], ['B', 'live:t2']]);
  });
});

describe('live turns with nothing to show yet', () => {
  it('are left out of the groups (the indicator row stands in for them)', () => {
    const live = { turnId: 't', conversationId: 'c', agentId: 'A', blocks: [], liveText: 'half a sente' };
    expect(groupMessages([m('a1', 'agent', 'A', 0)], live).at(-1)?.items.map((i) => i.id)).toEqual(['a1']);
  });
});

describe('messageParts', () => {
  it('splits text blocks into bubbles with tool rows between, and adds only finished live bubbles', async () => {
    const { messageParts } = await import('../src/format.ts');
    const blocks = [
      { type: 'text' as const, text: 'One.\n\nTwo.' },
      { type: 'tool_use' as const, id: 'u1', name: 'Read', input: {} },
      { type: 'tool_result' as const, toolUseId: 'u1', content: 'ok', isError: false },
    ];
    const parts = messageParts(blocks, 'Three.\n\nFour is still com');
    expect(parts.map((p) => (p.kind === 'text' ? p.text : p.calls.map((c) => `tool:${c.use.name}:${c.result?.content}`).join()))).toEqual(['One.', 'Two.', 'tool:Read:ok']);
    expect(messageParts(blocks, 'Three.\n\nFour\n').at(-1)).toMatchObject({ kind: 'text', text: 'Three.' });
    expect(new Set(messageParts(blocks, 'Three.\n\nFour\n').map((p) => p.key)).size).toBe(4);
  });
});

describe('livePhase', () => {
  const turn = (blocks: never[] | Record<string, unknown>[], liveText = '') => ({ turnId: 't', conversationId: 'c', agentId: 'A', blocks: blocks as never, liveText });
  it('thinking before text, typing while text streams, thinking with the tool name while a tool runs', async () => {
    const { livePhase } = await import('../src/format.ts');
    expect(livePhase(turn([]))).toEqual({ phase: 'thinking', tool: null });
    expect(livePhase(turn([], 'Hel'))).toEqual({ phase: 'typing', tool: null });
    const use = { type: 'tool_use', id: 'u1', name: 'Bash', input: {} };
    expect(livePhase(turn([use]))).toEqual({ phase: 'thinking', tool: 'Bash' });
    expect(livePhase(turn([use, { type: 'tool_result', toolUseId: 'u1', content: '', isError: false }]))).toEqual({ phase: 'thinking', tool: null });
    // Right after a finished text block: no "thinking…" flash under the reply.
    expect(livePhase(turn([{ type: 'text', text: 'Done.' }]))).toEqual({ phase: 'settling', tool: null });
  });
});

describe('tool call grouping', () => {
  it('merges back-to-back tool calls into one collapsed part and summarizes them', async () => {
    const { messageParts, summarizeCalls } = await import('../src/format.ts');
    const use = (id: string, name: string) => ({ type: 'tool_use' as const, id, name, input: {} });
    const parts = messageParts([use('a', 'Bash'), use('b', 'Bash'), use('c', 'Read'), { type: 'text', text: 'Found it.' }, use('d', 'Edit'), use('e', 'MultiEdit')]);
    expect(parts.map((p) => p.kind)).toEqual(['tools', 'text', 'tools']);
    const [first, , last] = parts as Extract<(typeof parts)[number], { kind: 'tools' }>[];
    expect(summarizeCalls(first.calls)).toBe('Ran 2 commands, read 1 file');
    expect(summarizeCalls(last.calls)).toBe('Edited 2 files');
    expect(summarizeCalls([{ use: use('f', 'TodoWrite') }])).toBe('Used TodoWrite 1 time');
  });
});

describe('splitAttachments', () => {
  it('pulls attached-image lines out of the text', async () => {
    const { splitAttachments, attachmentLine } = await import('shared');
    expect(splitAttachments(`Look at this\n\n${attachmentLine('/d/uploads/a.png')}\n\n${attachmentLine('/d/uploads/b.jpg')}`))
      .toEqual({ text: 'Look at this', images: ['/d/uploads/a.png', '/d/uploads/b.jpg'] });
    expect(splitAttachments('no images')).toEqual({ text: 'no images', images: [] });
  });
});

describe('imagePaths', () => {
  it('finds absolute and relative image paths in text, tool inputs and results, once each', async () => {
    const { imagePaths } = await import('../src/format.ts');
    const paths = imagePaths([
      { type: 'text', text: 'Saved to assets/generated/hero.png and /tmp/a.jpg.' },
      { type: 'tool_use', id: '1', name: 'Bash', input: { command: 'cp /Users/me/.codex/generated_images/x/ig_1.png assets/generated/' } },
      { type: 'tool_result', toolUseId: '1', content: 'ok /tmp/a.jpg', isError: false },
    ], '/work');
    expect(paths).toEqual(['/work/assets/generated/hero.png', '/tmp/a.jpg']);
  });
});

describe('imagePaths with a Codex copy', () => {
  it('drops the generated_images original when the agent copied it into the project', async () => {
    const { imagePaths } = await import('../src/format.ts');
    const paths = imagePaths([
      { type: 'tool_use', id: '1', name: 'Bash', input: { command: 'cp /Users/me/.codex/generated_images/x/exec-1.png assets/generated/hero.png' } },
    ], '/work');
    expect(paths).toEqual(['/work/assets/generated/hero.png']);
  });
});
