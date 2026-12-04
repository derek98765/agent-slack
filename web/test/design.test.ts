import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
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

/** Every HTML element in a .tsx file (not our components), with its attributes' names and where it is. */
function elements(name: string, text: string) {
  const sf = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: { tag: string; at: string; attrs: string[]; iconOnly: boolean }[] = [];
  // Only icons inside, as far as the source tells: any words, or any value that could be words, and it isn't.
  const content = (n: ts.Node): ('icon' | 'text')[] => {
    if (ts.isJsxText(n)) return /[\p{L}\p{N}]/u.test(n.text) ? ['text'] : n.text.trim() ? ['icon'] : []; // "×" is an icon too
    if (ts.isJsxSelfClosingElement(n)) { const tag = n.tagName.getText(); return tag === 'Icon' ? ['icon'] : /^(span|div)$/.test(tag) ? [] : ['text']; } // a picture or avatar speaks for itself
    if (ts.isJsxElement(n) || ts.isJsxFragment(n)) return n.children.flatMap(content);
    if (ts.isJsxExpression(n)) return n.expression ? content(n.expression) : [];
    if (ts.isParenthesizedExpression(n)) return content(n.expression);
    if (ts.isConditionalExpression(n)) return [...content(n.whenTrue), ...content(n.whenFalse)];
    if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) return content(n.right);
    return n.kind === ts.SyntaxKind.NullKeyword ? [] : ['text'];
  };
  const visit = (n: ts.Node) => {
    if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) {
      const tag = n.tagName.getText();
      if (/^(motion\.)?[a-z]/.test(tag)) {
        const inside = ts.isJsxOpeningElement(n) ? n.parent.children.flatMap(content) : [];
        found.push({
          tag, at: `${name}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1}`,
          attrs: n.attributes.properties.filter(ts.isJsxAttribute).map((p) => p.name.getText()),
          iconOnly: inside.includes('icon') && !inside.includes('text'),
        });
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return found;
}
const nativeTips = (els: ReturnType<typeof elements>) => els.filter((e) => e.attrs.includes('title')).map((e) => e.at);
const bareIconButtons = (els: ReturnType<typeof elements>) => els
  .filter((e) => /^(motion\.)?(button|a)$/.test(e.tag) && e.iconOnly && !(e.attrs.includes('data-tip') && e.attrs.includes('aria-label'))).map((e) => e.at);

describe('tooltips', () => {
  const all = code.filter((f) => f.endsWith('.tsx')).flatMap((f) => elements(rel(f), readFileSync(f, 'utf8')));

  it("never uses the browser's own tooltip: data-tip, not title", () => {
    expect(nativeTips(all)).toEqual([]);
    const set = code.filter((f) => rel(f) !== 'tooltip.tsx' && /setAttribute\(\s*['"`]title|\b(el|node|element|target|currentTarget)\.title\s*=[^=]/.test(readFileSync(f, 'utf8'))).map(rel);
    expect(set).toEqual([]);
  });

  it('every icon button has a tooltip (data-tip) and a name (aria-label)', () => {
    expect(bareIconButtons(all)).toEqual([]);
  });

  it('finds both when one is added', () => {
    const els = elements('x.tsx', `const X = () => <><button title="Close">Close</button>
      <button aria-label="Close"><Icon name="x" /></button>
      <button>{on ? <Icon name="a" /> : <Icon name="b" />}</button>
      <button aria-label="Remove">×</button>
      <button data-tip="Close" aria-label="Close"><Icon name="x" /></button>
      <button><Icon name="x" />{label}</button>
      <Card title="Fine" /></>;`);
    expect(nativeTips(els)).toEqual(['x.tsx:1']);
    expect(bareIconButtons(els)).toEqual(['x.tsx:2', 'x.tsx:3', 'x.tsx:4']);
  });
});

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
