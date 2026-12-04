import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { THEMES } from '../src/theme.ts';

// Keeps the UI on the design system (DESIGN.md): colours only as tokens, sizes only from the type scale.

const SRC = join(import.meta.dirname, '..', 'src');
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true })
  .flatMap((e) => e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)]);
const rel = (f: string) => f.slice(SRC.length + 1);
const code = files(SRC).filter((f) => /\.(tsx?|css)$/.test(f));
const HEX = /(?<![&\w])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g;

/** Lines that may hold a raw colour: data, not UI colours. */
const ALLOWED = [
  { file: 'components/Avatar.tsx', line: /PLACEHOLDER_COLORS/ }, // agents' placeholder colours
];

/** Where colours live: the first block of theme.css (`:root, [data-theme]`, the Slack theme) and one block per other theme. */
const TOKENS = /^(?::root, \[data-theme\]|\[data-theme="\w+"\]) \{$/;

/** Every line with a raw colour, as "file:line: text", leaving out the token blocks of theme.css and the allowlist. */
function rawColours(): string[] {
  const found: string[] = [];
  for (const f of code) {
    let inRoot = false;
    readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
      if (f.endsWith('.css')) {
        if (rel(f) === 'theme.css' && TOKENS.test(line)) inRoot = true;
        if (inRoot) { if (/^\}/.test(line)) inRoot = false; return; }
        if (/^\s*(\/\*|\*)/.test(line)) return;
      }
      if (!HEX.test(line)) return;
      HEX.lastIndex = 0;
      if (ALLOWED.some((a) => rel(f) === a.file && a.line.test(line))) return;
      found.push(`${rel(f)}:${i + 1}: ${line.trim().slice(0, 100)}`);
    });
  }
  return found;
}

describe('design system', () => {
  it('has no raw colours outside the theme blocks', () => {
    expect(rawColours()).toEqual([]);
  });

  it('paints no fixed white outside the theme blocks', () => {
    // White at an alpha only works on a dark frame: use rgb(var(--frame) / .1). These two sit on a dark or coloured fill in every theme.
    const css = readFileSync(join(SRC, 'theme.css'), 'utf8').replace(/^(:root|\[data-theme)[^{]*\{[\s\S]*?^\}/gm, '') + readFileSync(join(SRC, 'index.css'), 'utf8');
    const found = css.split('\n').filter((l) => /rgba\(255, ?255, ?255|#fff\b/i.test(l) && !/^\.(lightbox|spinner)/.test(l));
    expect(found).toEqual([]);
  });

  it('a theme only overrides tokens the Slack theme has', () => {
    const css = readFileSync(join(SRC, 'theme.css'), 'utf8');
    const block = (selector: string) => css.slice(css.indexOf(`\n${selector} {`)).split('\n}')[0];
    const names = (text: string) => [...text.matchAll(/(?<=[\s;])(--[\w-]+):/g)].map((m) => m[1]);
    const base = new Set([...names(block(':root, [data-theme]')), '--grain']);
    for (const t of THEMES.slice(1)) {
      const own = names(block(`[data-theme="${t.id}"]`));
      expect(own.length).toBeGreaterThan(20);
      expect(own.filter((n) => !base.has(n))).toEqual([]);
    }
  });

  it('uses only type-scale sizes in components (no text-[Npx])', () => {
    const found = code.filter((f) => f.endsWith('.tsx'))
      .flatMap((f) => readFileSync(f, 'utf8').split('\n').map((l, i) => /text-\[\d+(px|rem)\]/.test(l) ? `${rel(f)}:${i + 1}` : '').filter(Boolean));
    expect(found).toEqual([]);
  });

  it('uses only the loaded font weights (400, 700, 900)', () => {
    const found = code.flatMap((f) => readFileSync(f, 'utf8').split('\n')
      .map((l, i) => /font-weight:\s*(100|200|300|500|600|800)\b|fontWeight:\s*(100|200|300|500|600|800)\b|\bfont-(thin|extralight|light|medium|semibold|extrabold)\b/.test(l) ? `${rel(f)}:${i + 1}` : '').filter(Boolean));
    expect(found).toEqual([]);
  });

  it('draws icons only from Icon.tsx', () => {
    const found = code.filter((f) => readFileSync(f, 'utf8').includes("from 'react-icons")).map(rel);
    expect(found).toEqual([]);
  });

  it('finds a raw colour when one is added', () => {
    // Guards the scan itself: the same pattern must catch a colour in a component.
    expect([..."style={{ color: '#E01E5A' }}".matchAll(HEX)].length).toBe(1);
  });
});
