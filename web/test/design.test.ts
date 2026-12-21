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
  const found: { tag: string; at: string; attrs: string[]; inputType?: string; iconOnly: boolean }[] = [];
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
          inputType: n.attributes.properties.find((prop): prop is ts.JsxAttribute =>
            ts.isJsxAttribute(prop) && prop.name.getText() === 'type' && !!prop.initializer && ts.isStringLiteral(prop.initializer),
          )?.initializer?.getText().slice(1, -1),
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

const isNativeInput = (type?: string) => type === 'checkbox' || type === 'radio' || type === 'file';

function unsharedControls(els: ReturnType<typeof elements>) {
  return els.filter(({ tag, inputType }) =>
    /^(?:motion\.)?(?:button|textarea|select)$/.test(tag) || (tag === 'input' && !isNativeInput(inputType)),
  ).map(({ at }) => at);
}

function inlineDesignValues(name: string, source: string): string[] {
  const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];
  const visualProperty = /^(?:margin|padding|gap$|columnGap$|rowGap$|width$|height$|fontSize$|fontWeight$|borderRadius$|boxShadow$|textShadow$)/;
  const arbitrarySpacing = /(?:^|[\s:])(?:[mp][trblxyse]?|gap(?:-[xy])?|space-[xy])-\[[-+.\d]+(?:px|rem|em)\]/;
  const visit = (node: ts.Node) => {
    if (ts.isJsxAttribute(node)) {
      const attribute = node.name.getText(file);
      const value = node.initializer;
      const line = file.getLineAndCharacterOfPosition(node.getStart()).line + 1;
      if (attribute === 'className' && value && arbitrarySpacing.test(value.getText(file).slice(1))) {
        found.push(`${name}:${line}: arbitrary spacing utility`);
      }
      if (attribute === 'style' && value && ts.isJsxExpression(value)) {
        const object = value.expression && ts.skipOuterExpressions(value.expression);
        if (object && ts.isObjectLiteralExpression(object)) for (const property of object.properties) {
          if (!ts.isPropertyAssignment(property)) continue;
          const key = property.name.getText(file);
          const literal = property.initializer;
          const fixed = ts.isNumericLiteral(literal) || ts.isStringLiteral(literal) ||
            (ts.isPrefixUnaryExpression(literal) && ts.isNumericLiteral(literal.operand));
          if (visualProperty.test(key) && fixed && !/^(?:0$|['"](?:var\(|auto['"]|inherit['"]|unset['"]))/.test(literal.getText(file))) {
            found.push(`${name}:${line}: inline ${key}`);
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

function rawDesignValues(css: string): string[] {
  const rules = css.replace(/^(?::root[^\n{]*|\[data-theme="\w+"\])\s*\{[\s\S]*?^\}/gm, (block) => block.replace(/[^\n]/g, ' '));
  const values: string[] = [];
  const spacing = /^(?:padding|margin|(?:column-|row-)?gap)(?:-(?:top|right|bottom|left|block|inline)(?:-(?:start|end))?)?$/;
  rules.split('\n').forEach((line, index) => {
    const uncommented = line.replace(/\/\*.*?\*\//g, '');
    for (const [, property, value] of uncommented.matchAll(/(?:^|[;{])\s*([a-z][\w-]*)\s*:\s*([^;{}]+)/g)) {
      const length = /(?:^|[\s(,])[-+]?(?:\d*\.)?\d+(?:px|rem|em)\b/.test(value);
      const fixedColor = /\brgba?\(\s*\d/.test(value);
      const visualEffect = /\b(?:repeating-)?(?:linear|radial|conic)-gradient\(/.test(value);
      const shadow = /^(?:box|text)-shadow$/.test(property) && !/^(?:var\(|none\b)/.test(value.trim());
      const timed = /^(?:animation|transition)(?:-|$)/.test(property) && /(?:^|\s)\d*\.?\d+m?s\b/.test(value);
      if (((spacing.test(property) || /^(?:font-size|border-radius)$/.test(property)) && length) || fixedColor || visualEffect || shadow || timed) {
        values.push(`${index + 1}: ${property}: ${value.trim()}`);
      }
    }
  });
  return values;
}

/** Raw easings in a transition or animation outside the token blocks: `step-end` and `step-start` (a deliberate jump) pass. */
function rawEasings(css: string): string[] {
  const rules = css.replace(/^(?::root[^\n{]*|\[data-theme="\w+"\])\s*\{[\s\S]*?^\}/gm, (block) => block.replace(/[^\n]/g, ' '));
  const found: string[] = [];
  rules.split('\n').forEach((line, index) => {
    const uncommented = line.replace(/\/\*.*?\*\//g, '');
    for (const [, property, value] of uncommented.matchAll(/(?:^|[;{])\s*([a-z][\w-]*)\s*:\s*([^;{}]+)/g)) {
      if (!/^(?:animation|transition)(?:-|$)/.test(property)) continue;
      const bare = value.replace(/var\([^)]*\)/g, ''); // `var(--ease-out)` is the token, not a keyword
      if (/cubic-bezier\(|steps\(|\bease(?:-in-out|-in|-out)?\b(?!-)|\blinear\b(?!-)/.test(bare)) found.push(`${index + 1}: ${property}: ${value.trim()}`);
    }
  });
  return found;
}

/** Raw motion numbers in code: a duration, delay, ease or spring figure that isn't from motion.ts. 0 (instant) passes, and so does any expression (`DUR.fast / 2`). */
function rawMotionNumbers(name: string, source: string): string[] {
  const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];
  const isNumber = (n: ts.Expression) => ts.isNumericLiteral(n) || (ts.isPrefixUnaryExpression(n) && ts.isNumericLiteral(n.operand));
  const visit = (node: ts.Node) => {
    if (ts.isPropertyAssignment(node) || ts.isJsxAttribute(node)) {
      const key = node.name.getText(file);
      const value = ts.isPropertyAssignment(node) ? node.initializer
        : node.initializer && ts.isJsxExpression(node.initializer) ? node.initializer.expression : node.initializer;
      const v = value && ts.isParenthesizedExpression(value) ? ts.skipParentheses(value) : value;
      const at = `${name}:${file.getLineAndCharacterOfPosition(node.getStart()).line + 1}: ${key}`;
      if (v && /^(?:duration|delay)$/.test(key) && ts.isExpression(v) && isNumber(v) && Number(v.getText(file)) !== 0) found.push(at);
      if (v && key === 'ease' && (ts.isArrayLiteralExpression(v) || ts.isStringLiteralLike(v))) found.push(at);
      if (v && /^(?:stiffness|damping|mass)$/.test(key) && ts.isExpression(v) && isNumber(v)) found.push(at);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

describe('motion', () => {
  it('uses the easing tokens, never a raw easing, in authored CSS', () => {
    expect(code.filter((f) => f.endsWith('.css')).flatMap((f) =>
      rawEasings(readFileSync(f, 'utf8')).map((value) => `${rel(f)}:${value}`),
    )).toEqual([]);
  });

  it('uses DUR, the easings and spring from motion.ts, never raw motion numbers, in TS and TSX', () => {
    expect(code.filter((f) => /\.tsx?$/.test(f) && rel(f) !== 'motion.ts').flatMap((f) => rawMotionNumbers(rel(f), readFileSync(f, 'utf8')))).toEqual([]);
  });

  it('finds a raw easing or motion number when one is added', () => {
    expect(rawEasings([
      '.a { transition: opacity 1s cubic-bezier(.2,.8,.2,1); }',
      '.b { animation: x var(--dur-base) ease-in-out; }',
      '.c { transition-timing-function: ease; }',
      '.d { animation: x var(--dur-base) linear infinite; }',
      '.e { animation-timing-function: steps(4); }',
      '.f { transition: opacity var(--dur-fast) var(--ease-out), stroke-dashoffset var(--dur-fast) step-end; }',
      '.g { background: linear-gradient(red, blue); transition: opacity var(--dur-fast) var(--ease-linear); }',
      ':root {', '  --ease-out: cubic-bezier(.2,.8,.2,1);', '}',
    ].join('\n'))).toEqual([
      '1: transition: opacity 1s cubic-bezier(.2,.8,.2,1)', '2: animation: x var(--dur-base) ease-in-out', '3: transition-timing-function: ease',
      '4: animation: x var(--dur-base) linear infinite', '5: animation-timing-function: steps(4)',
    ]);
    expect(rawMotionNumbers('x.tsx', `const a = <motion.div animate={{ opacity: 1, transition: { duration: 0.3, ease: [0.2, 0.8, 0.2, 1] } }} exit={{ transition: { duration: 0, delay: DUR.fast / 2, ease: EASE_IN } }} />;
      const b = { type: 'spring', stiffness: 400, damping: 30 }; const c = { delay: 0.1, ease: 'easeOut', duration: DUR.base };`))
      .toEqual(['x.tsx:1: duration', 'x.tsx:1: ease', 'x.tsx:2: stiffness', 'x.tsx:2: damping', 'x.tsx:2: delay', 'x.tsx:2: ease']);
  });
});

describe('design system', () => {
  it('uses token spacing, typography, corner radii, color, effects, and motion in authored CSS', () => {
    expect(code.filter((f) => f.endsWith('.css')).flatMap((f) =>
      rawDesignValues(readFileSync(f, 'utf8')).map((value) => `${rel(f)}:${value}`),
    )).toEqual([]);
  });

  it('uses shared controls for buttons and text entry', () => {
    const found = code.filter((f) => f.endsWith('.tsx') && rel(f) !== 'components/ui/Controls.tsx')
      .flatMap((f) => unsharedControls(elements(rel(f), readFileSync(f, 'utf8'))));
    expect(found).toEqual([]);
  });

  it('draws every checkbox with the shared Checkbox', () => {
    const found = code.filter((f) => f.endsWith('.tsx') && rel(f) !== 'components/ui/Checkbox.tsx')
      .flatMap((f) => elements(rel(f), readFileSync(f, 'utf8')).filter((e) => e.tag === 'input' && e.inputType === 'checkbox').map((e) => e.at));
    expect(found).toEqual([]);
  });

  it('uses CSS tokens or scale utilities for static JSX styles', () => {
    expect(code.filter((f) => f.endsWith('.tsx')).flatMap((f) => inlineDesignValues(rel(f), readFileSync(f, 'utf8')))).toEqual([]);
    expect(inlineDesignValues('example.tsx', '<div className="px-[13px]" style={{ gap: 0.5, marginTop: -3, height: 0, width: draggedWidth }} />'))
      .toEqual(['example.tsx:1: arbitrary spacing utility', 'example.tsx:1: inline gap', 'example.tsx:1: inline marginTop']);
  });

  it('finds hard-coded styles and controls while allowing native input affordances', () => {
    expect(rawDesignValues('.form { gap: 13px; }\n.form { font-size: var(--text-ui); gap: 1em; }')).toEqual(['1: gap: 13px', '2: gap: 1em']);
    expect(unsharedControls(elements('example.tsx', '<><button /><input /><input type="checkbox" /><TextField /></>')))
      .toEqual(['example.tsx:1', 'example.tsx:1']);
  });

  it('has no raw colours outside the theme blocks', () => {
    expect(rawColours()).toEqual([]);
  });

  it('paints no fixed white outside the theme blocks', () => {
    // White at an alpha only works on a dark frame: use rgb(var(--frame) / .1). The lightbox is dark in every theme.
    const css = readFileSync(join(SRC, 'theme.css'), 'utf8').replace(/^(:root|\[data-theme)[^{]*\{[\s\S]*?^\}/gm, '') + readFileSync(join(SRC, 'index.css'), 'utf8');
    const found = css.split('\n').filter((l) => /rgba\(255, ?255, ?255|#fff\b/i.test(l) && !/^\.lightbox/.test(l));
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

  it('uses only the loaded font weights (400, 700, 900; also 500 and 600 on the Status | Files tabs)', () => {
    // 'Lato Tabs' loads 500 and 600 for those tabs only (agent-activity.css), so its @font-face and their rules may use them.
    const withoutTabs = (text: string) => text.replace(/(?:@font-face|\.seg\.team-map-tabs button[^{}]*)\s*\{[^{}]*\}/g, (rule) => rule.replace(/font-weight:\s*(500|600)\b/g, ''));
    const found = code.flatMap((f) => withoutTabs(readFileSync(f, 'utf8')).split('\n')
      .map((l, i) => /font-weight:\s*(100|200|300|500|600|800)\b|fontWeight:\s*(100|200|300|500|600|800)\b|\bfont-(thin|extralight|light|medium|semibold|extrabold)\b/.test(l) ? `${rel(f)}:${i + 1}` : '').filter(Boolean));
    expect(found).toEqual([]);
  });

  it('draws icons only from Icon.tsx', () => {
    const found = code.filter((f) => readFileSync(f, 'utf8').includes("from 'react-icons")).map(rel);
    expect(found).toEqual([]);
  });

  it("never blanks a portrait avatar: classes an avatar is drawn with don't use the background shorthand", () => {
    // `.portrait-face` sets the crop with background-size/-position/-repeat; a `background:` on a class that sits on
    // the same element (an avatar's className) resets them, and the portrait disappears.
    const faces = new Set(['msg-avatar', 'task-face', 'photo-face']);
    for (const f of code.filter((n) => n.endsWith('.tsx'))) {
      for (const [, cls] of readFileSync(f, 'utf8').matchAll(/<(?:AgentAvatar|AvatarFace)\b[^>]*?className="([^"]+)"/g)) cls.split(/\s+/).forEach((c) => faces.add(c));
    }
    const found: string[] = [];
    for (const file of ['theme.css', 'index.css']) {
      const text = readFileSync(join(SRC, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      for (const [, selector, body] of text.matchAll(/([^{};]+)\{([^{}]*)\}/g)) {
        const last = selector.split(',').map((s) => s.trim().split(/[\s>+~]+/).pop() ?? '');
        if (/(?:^|;)\s*background\s*:/.test(body) && last.some((s) => [...faces].some((c) => new RegExp(`^\\.${c}(?![\\w-])(?!.*portrait-face)`).test(s)))) found.push(`${file}: ${selector.trim()}`);
      }
    }
    expect(found).toEqual([]);
  });

  it('finds a raw colour when one is added', () => {
    // Guards the scan itself: the same pattern must catch a colour in a component.
    expect([..."style={{ color: '#E01E5A' }}".matchAll(HEX)].length).toBe(1);
  });
});
