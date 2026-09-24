import { describe, expect, it } from 'vitest';
import { PLACEHOLDER_COLORS, agentImageUrl, avatarText, placeholderColor } from '../src/components/Avatar.tsx';

describe('agent avatars', () => {
  it('picks a stable palette color per id and spreads ids across the palette', () => {
    expect(placeholderColor('abc')).toBe(placeholderColor('abc'));
    expect(PLACEHOLDER_COLORS).toContain(placeholderColor('abc'));
    const used = new Set(Array.from({ length: 50 }, (_, i) => placeholderColor(`agent-${i}`)));
    expect(used.size).toBeGreaterThan(5);
  });

  it('builds a cache-busting image URL only for uploaded images', () => {
    const a = { id: 'a1', name: 'A', avatar: 'file:avatar.png', updatedAt: '2026-09-25T01:02:03.000Z' };
    expect(agentImageUrl(a)).toBe('/api/agents/a1/avatar?v=2026-09-25T01%3A02%3A03.000Z');
    expect(agentImageUrl({ ...a, avatar: '🦊' })).toBeNull();
    expect(agentImageUrl({ ...a, avatar: '' })).toBeNull();
  });

  it('gives selects the emoji, or nothing for images and placeholders', () => {
    expect(avatarText({ avatar: '🦊' })).toBe('🦊');
    expect(avatarText({ avatar: 'file:avatar.png' })).toBe('');
    expect(avatarText({ avatar: '' })).toBe('');
  });
});
