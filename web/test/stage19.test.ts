import { describe, expect, it } from 'vitest';
import { cacheShareLabel, formatTokens } from '../src/format.ts';

describe('token labels', () => {
  it('formats counts', () => {
    expect(formatTokens(950)).toBe('950');
    expect(formatTokens(1234)).toBe('1.2k');
    expect(formatTokens(45_600)).toBe('46k');
    expect(formatTokens(1_250_000)).toBe('1.3M');
  });
  it('gives the cache-read share', () => {
    expect(cacheShareLabel({ inputTokens: 10, cacheReadTokens: 80, cacheWriteTokens: 10 })).toBe('80%');
    expect(cacheShareLabel({ inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 })).toBe('—');
  });
});
