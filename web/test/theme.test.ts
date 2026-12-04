import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { THEME_KEY, THEMES, themeFrom } from '../src/theme.ts';

describe('themes', () => {
  it('falls back to Slack when nothing or an unknown theme is saved', () => {
    for (const saved of [null, undefined, '', 'solarized', 'Dark']) expect(themeFrom(saved)).toBe('slack');
    for (const t of THEMES) expect(themeFrom(t.id)).toBe(t.id);
  });

  it('index.html sets the same theme before the first paint', () => {
    const script = /<script>([\s\S]*?)<\/script>/.exec(readFileSync(join(import.meta.dirname, '..', 'index.html'), 'utf8'))![1];
    const run = (saved: string | null) => {
      const dataset: { theme?: string } = {};
      runInNewContext(script, { document: { documentElement: { dataset } }, localStorage: { getItem: (k: string) => (k === THEME_KEY ? saved : null) } });
      return themeFrom(dataset.theme);
    };
    for (const saved of [null, 'solarized', ...THEMES.map((t) => t.id)]) expect(run(saved)).toBe(themeFrom(saved));
  });
});
