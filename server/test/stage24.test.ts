import { describe, expect, it } from 'vitest';
import { nextFreeName } from 'shared';

// Stage 24's team packs were removed in stage 51; only the name rule is left.
describe('stage 24: templates', () => {
  it('numbers a clashing name, ignoring case and punctuation', async () => {
    expect(nextFreeName('Generalist', ['PM'])).toBe('Generalist');
    expect(nextFreeName('Generalist', ['generalist'])).toBe('Generalist 2');
    expect(nextFreeName('QA Reviewer', ['qa-reviewer', 'QA Reviewer 2'])).toBe('QA Reviewer 3');
  });
});
