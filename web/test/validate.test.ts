import { describe, expect, it } from 'vitest';
import { parseBudget } from '../src/validate.ts';

describe('parseBudget', () => {
  it('blank means no budget, numbers parse, garbage is rejected rather than silently dropped', () => {
    expect(parseBudget('')).toEqual({ value: null });
    expect(parseBudget('  ')).toEqual({ value: null });
    expect(parseBudget('2.5')).toEqual({ value: 2.5 });
    expect(parseBudget('$5')).toEqual({ error: expect.stringMatching(/number/i) });
    expect(parseBudget('5 usd')).toEqual({ error: expect.any(String) });
    expect(parseBudget('-1')).toEqual({ error: expect.any(String) });
  });
});
