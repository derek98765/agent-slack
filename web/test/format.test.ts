import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { formatTime, groupMessages, messageParts } from '../src/format.ts';
import MessageRow from '../src/components/MessageRow.tsx';
import type { Message } from 'shared';

const m = (id: string, sender: Message['sender'], agentId: string | null, minute: number): Message => ({
  id, conversationId: 'c', sender, agentId, text: id, blocks: [{ type: 'text', text: id }], costUsd: null,
  createdAt: new Date(Date.UTC(2026, 0, 1, 12, minute)).toISOString(),
});

describe('groupMessages', () => {
  it('shows a reply estimate as the same plain dollar amount as other costs', () => {
    const [group] = groupMessages([{ ...m('a1', 'agent', 'A', 0), kind: 'chat', estimatedCostUsd: 0.006 }]);
    const html = renderToStaticMarkup(createElement(MessageRow, { group, item: group.items[0], first: true }));
    expect(html).toContain('<span class="msg-time">$0.006</span>');
  });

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
    // A plan update between the runs keeps them apart (text between calls would fold into one row, stage 38).
    const parts = messageParts([use('a', 'Bash'), use('b', 'Bash'), use('c', 'Read'), { type: 'update', kind: 'done', text: 'Found it.' }, use('d', 'Edit'), use('e', 'MultiEdit')]);
    expect(parts.map((p) => p.kind)).toEqual(['tools', 'update', 'tools']);
    const [first, , last] = parts as Extract<(typeof parts)[number], { kind: 'tools' }>[];
    expect(summarizeCalls(first.calls)).toBe('Ran 2 commands, read 1 file');
    expect(summarizeCalls(last.calls)).toBe('Edited 2 files');
    expect(summarizeCalls([{ use: use('f', 'TodoWrite') }, { use: use('f2', 'mcp__notion__search') }])).toBe('Used 2 tools');
    expect(summarizeCalls([{ use: use('g', 'mcp__claude-in-chrome__navigate') }, { use: use('h', 'mcp__claude-in-chrome__computer') }])).toBe('Used your Chrome 2 times');
  });

  it("hides the app's own tool calls from the chat", async () => {
    const { messageParts } = await import('../src/format.ts');
    const use = (id: string, name: string) => ({ type: 'tool_use' as const, id, name, input: {} });
    const parts = messageParts([use('a', 'mcp__app__list_agents'), { type: 'tool_result', toolUseId: 'a', content: 'x' } as never, { type: 'text', text: 'Nice brief.' }]);
    expect(parts.map((p) => p.kind)).toEqual(['text']);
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

describe('groupMessages keeps a live turn in place (stage 38)', () => {
  const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 12, minute)).toISOString();
  const live = { turnId: 't', conversationId: 'c', agentId: 'A', blocks: [{ type: 'text' as const, text: 'On it.', at: at(2) }], liveText: '', startedAt: at(1) };
  const liveItem = (groups: ReturnType<typeof groupMessages>) => groups.flatMap((g) => g.items).find((i) => i.id === 'live:t');

  it("times the live item by when the turn started, the same on every call", () => {
    const first = liveItem(groupMessages([m('u1', 'user', null, 0)], live));
    const later = liveItem(groupMessages([m('u1', 'user', null, 0)], live));
    expect(first?.createdAt).toBe(at(1));
    expect(later?.createdAt).toBe(first?.createdAt);
  });
  it('puts a user message sent after the turn started below the live item, in its own group', () => {
    const groups = groupMessages([m('u1', 'user', null, 0), m('u2', 'user', null, 4)], live);
    expect(groups.map((g) => g.items.map((i) => i.id))).toEqual([['u1'], ['live:t'], ['u2']]);
    expect(groups.at(-1)?.items[0].createdAt).toBe(at(4));
  });
  it('still groups two user messages with no agent turn between them', () => {
    const groups = groupMessages([m('u1', 'user', null, 0), m('u2', 'user', null, 2)], { ...live, startedAt: at(5) });
    expect(groups.map((g) => g.items.map((i) => i.id))).toEqual([['u1', 'u2'], ['live:t']]);
  });
});

describe('messageParts folds thinking aloud (stage 38)', () => {
  const use = (id: string, name = 'Read') => ({ type: 'tool_use' as const, id, name, input: {} });
  const text = (t: string) => ({ type: 'text' as const, text: t });
  const shape = (parts: ReturnType<typeof messageParts>) => parts.map((p) => (p.kind === 'tools'
    ? `tools[${p.steps.map((s) => (s.kind === 'call' ? s.call.use.id : `"${s.text}"`)).join(',')}]`
    : p.kind === 'update' ? `${p.update}:${p.text}` : p.text));

  it('keeps updates, the opening line and the final text, and folds text between tool calls into the tools row', () => {
    const parts = messageParts([
      { type: 'update', kind: 'plan', text: '1. Look\n2. Fix' }, text('Sure.'), use('a'), text('Now let me look at X.'), use('b', 'Bash'),
      { type: 'update', kind: 'done', text: 'Looked.' }, text('That file is odd.'), use('c', 'Edit'), text('Fixed it, @Derek.'),
    ]);
    expect(shape(parts)).toEqual(['plan:1. Look\n2. Fix', 'Sure.', 'tools[a,"Now let me look at X.",b]', 'done:Looked.', 'tools["That file is odd.",c]', 'Fixed it, @Derek.']);
    const tools = parts.filter((p) => p.kind === 'tools');
    expect(tools.map((p) => p.calls.length)).toEqual([2, 1]); // the summary still counts only calls
  });
  it('splits the first reply and the summary into short messages, each counted on its own (stage 57)', () => {
    const parts = messageParts([
      { type: 'update', kind: 'plan', text: 'Got it.\n\nI’ll do this:\n\n1. Look\n2. Fix' }, use('a'), text('All done.\n\nIt works on a phone too.'),
    ]);
    expect(parts.map((p) => (p.kind === 'tools' ? 'tools' : `${p.joined ? '+' : ''}${p.text}`)))
      .toEqual(['Got it.', 'I’ll do this:', '+1. Look\n2. Fix', 'tools', 'All done.', 'It works on a phone too.']);
  });
  it('counts short messages over the whole reply, so it never shows more than five (stage 57)', () => {
    const count = (blocks: Parameters<typeof messageParts>[0]) => messageParts(blocks).filter((p) => p.kind !== 'tools' && !p.joined).length;
    const four = (n: string) => ['a', 'b', 'c', 'd'].map((x) => `${n}${x}.`).join('\n\n');
    expect(count([{ type: 'update', kind: 'plan', text: four('1') }, use('a'), text(four('2'))])).toBe(5);
    expect(count([text('One.\n\nTwo.'), use('a'), text(four('2'))])).toBe(5); // two, then three
    expect(count([{ type: 'update', kind: 'plan', text: four('1') }, use('a'), { type: 'update', kind: 'plan', text: four('2') }, use('b'), text(four('3'))])).toBe(5);
    // What shows while the reply streams is split as it stays.
    const whole = 'Done.\n\nOne.\n\nTwo.\n\nThree.';
    const lead = [{ type: 'update' as const, kind: 'plan' as const, text: 'One.\n\nTwo.\n\nThree.' }, use('a')];
    const starts = (parts: ReturnType<typeof messageParts>) => parts.map((p) => p.kind !== 'tools' && !p.joined);
    const final = starts(messageParts([...lead, text(whole)]));
    for (let i = 0; i <= whole.length; i++) {
      const live = starts(messageParts(lead, whole.slice(0, i)));
      expect(live).toEqual(final.slice(0, live.length));
    }
  });
  it('shows all text for a plain answer with no tool calls', () => {
    expect(shape(messageParts([text('One.\n\nTwo.'), text('Three.')]))).toEqual(['One.', 'Two.', 'Three.']);
  });
  it('treats the first and last text as the updates for an engine with no update tool', () => {
    expect(shape(messageParts([text('On it.'), use('a'), text('hmm'), use('b'), text('Done.')]))).toEqual(['On it.', 'tools[a,"hmm",b]', 'Done.']);
  });
});

describe('a saved reply stays where it showed while live (stage 38)', () => {
  it('sorts by time, so a reply dated by its turn start stays above a message sent while it was written', () => {
    // Stored order (seq): u1, u2 (sent mid-turn), then the reply saved at the end but dated when its turn started.
    const reply = { ...m('a1', 'agent', 'A', 0), createdAt: new Date(Date.UTC(2026, 0, 1, 12, 1)).toISOString() };
    const groups = groupMessages([m('u1', 'user', null, 0), m('u2', 'user', null, 3), reply]);
    expect(groups.map((g) => g.items.map((i) => i.id))).toEqual([['u1'], ['a1'], ['u2']]);
  });
});

describe('a reply split around a message sent while it was written (stage 38)', () => {
  const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 12, minute)).toISOString();
  const ids = (groups: ReturnType<typeof groupMessages>) => groups.map((g) => g.items.map((i) => i.id));
  const reply: Message = {
    ...m('a1', 'agent', 'A', 1), kind: 'chat', costUsd: 0.5, text: 'Found it.',
    blocks: [
      { type: 'tool_use', id: 'u1', name: 'Bash', input: {}, at: at(1) },
      { type: 'tool_result', toolUseId: 'u1', content: 'ok', isError: false, at: at(4) },
      { type: 'text', text: 'Found it.', at: at(4) },
    ],
  };

  it('keeps the work done before the message above it and the rest below, as it happened', () => {
    const groups = groupMessages([m('u1', 'user', null, 0), m('u2', 'user', null, 3), reply]);
    expect(ids(groups)).toEqual([['u1'], ['a1'], ['u2'], ['a1#1']]);
    const [before, after] = [groups[1].items[0], groups[3].items[0]];
    expect(messageParts(before.blocks).map((p) => p.kind)).toEqual(['tools']);
    expect(messageParts(before.blocks)[0]).toMatchObject({ calls: [{ result: { content: 'ok' } }] }); // its result, though it came later
    expect(messageParts(after.blocks, undefined, !after.cont).map((p) => p.kind === 'text' && p.text)).toEqual(['Found it.']);
    expect([before.costUsd, after.costUsd]).toEqual([null, 0.5]);
    expect(after).toMatchObject({ messageId: 'a1', createdAt: at(4) });
  });
  it("doesn't split a reply when nothing was sent while it was written, or a block has no time", () => {
    expect(ids(groupMessages([m('u1', 'user', null, 0), reply]))).toEqual([['u1'], ['a1']]);
    const untimed = { ...reply, blocks: reply.blocks.map(({ at: _at, ...b }) => b) } as Message;
    // Saved before blocks had times: stays whole, at its own time.
    expect(ids(groupMessages([m('u1', 'user', null, 0), m('u2', 'user', null, 3), untimed]))).toEqual([['u1'], ['a1'], ['u2']]);
    // Only messages sent before its last block cut a reply, never later ones.
    expect(ids(groupMessages([m('u1', 'user', null, 0), reply, m('u9', 'user', null, 9)]))).toEqual([['u1'], ['a1'], ['u9']]);
  });
  it('splits a live turn the same way; the text still streaming goes below the message', () => {
    const live = { turnId: 't', conversationId: 'c', agentId: 'A', startedAt: at(1), liveText: 'Here is.\n\nMore\n', blocks: [
      { type: 'tool_use' as const, id: 'u1', name: 'Bash', input: {}, at: at(1) },
    ] };
    expect(ids(groupMessages([m('u1', 'user', null, 0), m('u2', 'user', null, 3)], live))).toEqual([['u1'], ['live:t'], ['u2'], ['live:t#1']]);
  });
});

describe('a reply that paused on a question card', () => {
  const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 12, minute)).toISOString();
  const ids = (groups: ReturnType<typeof groupMessages>) => groups.flatMap((g) => g.items.map((i) => i.id));
  const card = (id: string, minute: number, agentId = 'A'): Message => ({
    ...m(id, 'agent', agentId, minute), kind: 'ask',
    blocks: [{ type: 'question', questions: [{ question: 'Topic?', header: '', options: [], multiSelect: false }], status: 'answered', reply: { answers: [{ selected: [], other: 'x' }] } }],
  });
  const ask = (id: string, minute: number): Message['blocks'] => [
    { type: 'tool_use', id, name: 'AskUserQuestion', input: {}, at: at(minute) },
    { type: 'tool_result', toolUseId: id, content: 'ok', isError: false, at: at(minute + 2) },
  ];
  // Asked just after minute 1 (the card is stored at 2), answered at 3, carried on at 4.
  const reply: Message = {
    ...m('a1', 'agent', 'A', 0), kind: 'chat', costUsd: 0.3,
    blocks: [{ type: 'text', text: 'First, the topic.', at: at(1) }, ...ask('q', 1), { type: 'text', text: 'Got it.', at: at(4) }, { type: 'ran_in', workspaceId: null }],
  };
  const texts = (items: ReturnType<typeof groupMessages>[number]['items'], id: string) => {
    const item = items.find((i) => i.id === id)!;
    return messageParts(item.blocks, item.liveText, !item.cont).map((p) => (p.kind === 'tools' ? 'tools' : p.text));
  };

  it("puts what the agent wrote after the user's pick below the card", () => {
    const groups = groupMessages([m('u1', 'user', null, 0), card('c1', 2), reply]);
    expect(ids(groups)).toEqual(['u1', 'a1', 'c1', 'a1#1']);
    const items = groups.flatMap((g) => g.items);
    expect(texts(items, 'a1')).toEqual(['First, the topic.', 'tools']);
    expect(texts(items, 'a1#1')).toEqual(['Got it.']);
    expect(items.filter((i) => i.id.startsWith('a1')).map((i) => i.costUsd)).toEqual([null, 0.3]);
  });
  it('splits a live turn the same way, so nothing moves when it ends', () => {
    const live = { turnId: 't', conversationId: 'c', agentId: 'A', startedAt: at(0), blocks: reply.blocks.slice(0, 3), liveText: 'Got it.\n\nMore\n' };
    expect(ids(groupMessages([m('u1', 'user', null, 0), card('c1', 2)], live))).toEqual(['u1', 'live:t', 'c1', 'live:t#1']);
  });
  it("leaves another agent's reply whole", () => {
    expect(ids(groupMessages([m('u1', 'user', null, 0), card('c1', 2, 'B'), reply]))).toEqual(['u1', 'a1', 'c1']);
  });
  it('keeps the cost on the reply when it was stopped at the question', () => {
    const stopped = { ...reply, blocks: reply.blocks.filter((b) => !(b.type === 'text' && b.text === 'Got it.')) };
    const items = groupMessages([m('u1', 'user', null, 0), card('c1', 2), stopped]).flatMap((g) => g.items);
    expect(items.map((i) => [i.id, i.costUsd])).toEqual([['u1', null], ['a1', 0.3], ['c1', null]]);
  });
  it('shows a suggested task after the question it asked first', () => {
    const offer: Message = { ...reply, blocks: [...reply.blocks, { type: 'task_offer', title: 'Deck', brief: 'Do it.', status: 'open' }] };
    const items = groupMessages([m('u1', 'user', null, 0), card('c1', 2), offer]).flatMap((g) => g.items);
    expect(items.map((i) => i.id)).toEqual(['u1', 'a1', 'c1', 'a1#1']);
    expect(items.map((i) => i.blocks.some((b) => b.type === 'task_offer'))).toEqual([false, false, false, true]);
  });
  it("moves the Manager's assignments below the last card it paused on", () => {
    const routing: Message = { ...m('r1', 'agent', 'A', 0), kind: 'routing', text: '@QA: go', blocks: [...ask('q', 1), ...ask('q2', 4), { type: 'text', text: '@QA: go' }] };
    const groups = groupMessages([m('u1', 'user', null, 0), card('c1', 2), card('c2', 5), routing]);
    expect(ids(groups)).toEqual(['u1', 'c1', 'c2', 'r1']);
    expect(groups.at(-1)!.items.at(-1)!.createdAt).toBe(at(6));
  });
});
