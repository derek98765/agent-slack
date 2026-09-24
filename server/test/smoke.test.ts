import { describe, expect, it } from 'vitest';
import type { MessageBlock } from 'shared';

describe('workspace', () => {
  it('resolves shared types', () => {
    const b: MessageBlock = { type: 'text', text: 'hi' };
    expect(b.type).toBe('text');
  });
});
