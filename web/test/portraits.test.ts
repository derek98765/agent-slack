import { describe, expect, it } from 'vitest';
import { PORTRAITS, portraitUrl, randomPortrait } from '../src/portraits.ts';

describe('portraits', () => {
  it('resolve built-in and generated ids, and nothing else', () => {
    expect(portraitUrl(PORTRAITS[0].id)).toBe(PORTRAITS[0].url);
    expect(portraitUrl('gen-20260928-191900-a1b2c3.png')).toBe('/api/portraits/gen-20260928-191900-a1b2c3.png');
    expect(portraitUrl('../gen-x.png')).toBeNull();
    expect(portraitUrl('missing.png')).toBeNull();
    expect(portraitUrl(null)).toBeNull();
  });

  it('keeps the duplicate portrait id working without offering it in the picker', () => {
    const portrait = PORTRAITS.find((p) => p.id === 'derek-fung.webp');
    expect(portrait).toBeDefined();
    expect(portraitUrl('hip-hop-kid.webp')).toBe(portrait?.url);
    expect(PORTRAITS.some((p) => p.id === 'hip-hop-kid.webp')).toBe(false);
  });

  it('randomize to a different portrait', () => {
    for (let i = 0; i < 20; i++) expect(randomPortrait(PORTRAITS, PORTRAITS[0].id)).not.toBe(PORTRAITS[0].id);
    expect(randomPortrait(PORTRAITS.slice(0, 1), PORTRAITS[0].id)).toBe(PORTRAITS[0].id);
    expect(randomPortrait([], null)).toBeNull();
  });
});

describe('starting portraits', () => {
  it('every built-in template starts on its own, existing portrait', async () => {
    const { BUILT_IN_TEMPLATES } = await import('shared');
    const { startingPortrait } = await import('../src/portraits.ts');
    for (const t of BUILT_IN_TEMPLATES) {
      expect(PORTRAITS.some((p) => p.id === t.portrait), t.name).toBe(true);
      expect(startingPortrait(t.id)).toBe(t.portrait);
    }
  });
});
