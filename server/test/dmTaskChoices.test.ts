import { describe, expect, it } from 'vitest';
import type { MessageBlock } from 'shared';
import { parseTaskBlock, taskOfferMessage } from '../src/taskOffers.ts';

describe('OPTION and PICK lines', () => {
  it('reads OPTION lines out of the brief', () => {
    expect(parseTaskBlock('TASK: Fix rounding\nOPTION: Quick fix | bug-fixer | One agent.\nOPTION: With review | Bug-Fixer, qa-reviewer\nGoal: totals round right.')).toEqual({
      prose: '', title: 'Fix rounding', brief: 'Goal: totals round right.',
      options: [{ label: 'Quick fix', names: ['bug-fixer'], reason: 'One agent.' }, { label: 'With review', names: ['Bug-Fixer', 'qa-reviewer'] }],
      pick: null,
    });
  });
  it('reads bold keywords and OPTION lines after the goal', () => {
    const p = parseTaskBlock('TASK: T\n**OPTION:** A | x\nGoal: g\nOPTION: B | y');
    expect(p?.options).toEqual([{ label: 'A', names: ['x'] }, { label: 'B', names: ['y'] }]);
    expect(p?.brief).toBe('Goal: g');
  });
  it('keeps three OPTION lines and drops malformed ones', () => {
    const four = parseTaskBlock('TASK: T\nOPTION: A | a\nOPTION: B | b\nOPTION: C | c\nOPTION: D | d\nbrief');
    expect(four?.options.map((o) => o.label)).toEqual(['A', 'B', 'C']);
    expect(four?.brief).toBe('brief');
    const bad = parseTaskBlock('TASK: T\nOPTION: no pipe\nOPTION: | x\nOPTION: Label |\nbrief');
    expect(bad).toMatchObject({ options: [], brief: 'brief' });
  });
  it('reads PICK, and ignores a value that is not here or channel', () => {
    expect(parseTaskBlock('TASK: T\nPICK: here\nbrief')).toMatchObject({ pick: 'here', brief: 'brief' });
    expect(parseTaskBlock('TASK: T\nbrief\nPICK: Channel')).toMatchObject({ pick: 'channel', brief: 'brief' });
    expect(parseTaskBlock('TASK: T\nPICK: soon\nbrief')).toMatchObject({ pick: null, brief: 'brief' });
  });
  it('leaves OPTION lines in a code block in the brief', () => {
    const p = parseTaskBlock('TASK: T\nExample:\n```\nOPTION: A | x\n```');
    expect(p?.options).toEqual([]);
    expect(p?.brief).toBe('Example:\n```\nOPTION: A | x\n```');
  });
  it('puts what extras gives on the card, and nothing without extras', () => {
    const text = 'TASK: T\nOPTION: A | x\nbrief';
    const blocks: MessageBlock[] = [{ type: 'text', text }];
    const withExtras = taskOfferMessage(blocks, text, undefined, () => ({ options: [{ label: 'A', agentIds: ['x'] }], pick: 'here' }));
    expect(withExtras?.blocks.at(-1)).toMatchObject({ type: 'task_offer', options: [{ label: 'A', agentIds: ['x'] }], pick: 'here' });
    const plain = taskOfferMessage(blocks, text)?.blocks.at(-1) as object;
    expect(plain).not.toHaveProperty('options');
    expect(plain).not.toHaveProperty('pick');
  });
});
