import { describe, expect, it } from 'vitest';
import { THEMES } from '../src/theme.ts';
import { difference, lowest, tokensOf } from './themeColors.ts';

// Every theme's text passes WCAG AA on what it sits on (DESIGN.md, Themes). Worked out from the tokens in theme.css,
// each text on each surface it is used on; a gradient counts at its worst point.

const PAGE = ['--surface', '--surface-muted', '--surface-hover', '--surface-raised'];
const TINTS = ['--accent-soft', '--info-soft', '--success-soft', '--success-faint', '--danger-soft', '--warn-soft', '--warn-faint',
  '--grad-picked', '--grad-surface', '--highlight', '--highlight-flash', '--purple-50', '--purple-200'];
const each = (text: string, on: string[]) => on.map((bg): [string, string[]] => [text, [bg]]);

/** [text, what it sits on: the bottom layer first]. A name is a token; anything else is written as in the CSS. */
const TEXT: [string, string[]][] = [
  ...each('--ink', [...PAGE, '--surface-pressed', ...TINTS]),
  ...each('--ink-muted', [...PAGE, '--surface-pressed', ...TINTS.filter((t) => t !== '--highlight-flash')]),
  ...each('--ink-faint', PAGE),
  ...each('--accent', [...PAGE, '--accent-soft', '--grad-picked', '--info-soft']), ...each('--accent-hover', PAGE),
  ...each('--accent-ink', ['--accent-soft', ...PAGE]), ...each('--accent-bright', ['--surface', '--surface-muted', '--surface-raised']),
  ...each('--danger', PAGE), ...each('--danger-ink', ['--danger-soft', ...PAGE]),
  ...each('--success', ['--surface', '--surface-muted', '--surface-raised']), ...each('--success-ink', ['--success-soft', '--success-faint', ...PAGE]),
  ...each('--warn-ink', ['--warn-soft', '--warn-faint', ...PAGE]), ...each('--green', ['--surface']),
  ...each('--surface', ['--accent', '--accent-ink', '--success', '--ink']),
  // The second line of a marked row, at part strength: the @ mention list, then menus
  ['color-mix(in oklab, var(--surface) var(--quiet), transparent)', ['--accent']], ['color-mix(in srgb, var(--accent-ink) var(--quiet), transparent)', ['--accent-soft']],
  // On a fill
  ...each('--primary-ink', ['--grad-primary', '--grad-primary-hover']),
  ...each('--white', ['--grad-item', '--grad-item-hover', '--grad-tag', '--grad-green', '--grad-green-hover', '--grad-brand', '--danger-fill', '--male', '--female']),
  // The frame: the sidebar, then the rail and the top bar
  ...['--sb-text', '--sb-text-strong'].flatMap((t): [string, string[]][] => [[t, ['--sb-grad']], [t, ['--sb-grad', '--sb-bg-hover']]]),
  ['--item-ink', ['--sb-grad', '--item-bg']], ['--item-ink', ['--sb-grad', '--item-bg', '--item-badge']], // the picked row and its ADMIN badge
  ['--sb-text-strong', ['--sb-grad', 'rgb(var(--frame) / .18)']], ['--sb-text-strong', ['--sb-grad', '--sb-bg-hover', 'rgb(var(--frame) / .18)']], // the badge on the other rows
  ['--item-ink', ['--surface-muted', '--item-bg']],
  ['rgb(var(--frame) / .7)', ['--app-grad']], ['--sb-text-strong', ['--app-grad', '--rail-active']],
  ['rgb(var(--frame) / .75)', ['--app-grad', '--top-search']],
  // Code and diffs
  ...each('--code-ink', ['--code-bg']), ...['keyword', 'title', 'constant', 'string', 'builtin', 'comment', 'tag', 'bullet'].map((c): [string, string[]] => [`--code-${c}`, ['--code-bg']]),
  ['--code-tag', ['--code-add-bg']], ['--code-del', ['--code-del-bg']],
];
/** Icons, dots and focus rings: 3:1. */
const MARKS: [string, string[]][] = [
  ...each('--accent', [...PAGE, '--purple-200']), ...each('--warn', ['--surface', '--warn-faint', '--surface-raised']),
  ...each('--danger', ['--purple-200']), ...each('--green', ['--surface', '--success-faint']), ...each('--male', ['--surface']), ...each('--female', ['--surface']),
  ...each('--gray-600', ['--surface', '--surface-muted']), ['--sb-text-strong', ['--app-grad']], ['--sb-text-strong', ['--sb-grad']],
  // On the frame: the working dot on a row, a hovered one and the picked one, and the focus ring
  ['--sb-live', ['--sb-grad']], ['--sb-live', ['--sb-grad', '--sb-bg-hover']], ['--item-live', ['--sb-grad', '--item-bg']],
  ['color-mix(in srgb, var(--item-ink) 70%, transparent)', ['--sb-grad', '--item-bg']], // the picked channel's #
  ['--item-ink', ['--sb-grad', '--item-bg', 'rgb(var(--frame) / .2)']], ['--item-ring', ['--sb-grad', '--item-bg']], // the picked row's ⋯, hovered, and its focus ring
  ['--sb-ring', ['--app-grad']], ['--sb-ring', ['--sb-grad']], ['--sb-ring', ['--sb-grad', '--sb-bg-hover']],
];
const css = (t: string) => (t.startsWith('--') ? `var(${t})` : t);
const fails = (id: string, pairs: [string, string[]][], min: number) => {
  const tokens = tokensOf(id);
  return pairs.map(([t, on]) => ({ pair: `${t} on ${on.join(' + ')}`, got: lowest(tokens, css(t), ...on.map(css)) })).filter((r) => r.got < min).map((r) => `${r.pair}: ${r.got.toFixed(2)}`);
};


/** Below AA in the older themes, which keep their look. Nothing may join this list. */
const KNOWN: Record<string, string[]> = {
  slack: [
    ...PAGE.map((bg) => `--ink-faint on ${bg}`), '--danger on --surface-hover', '--green on --surface', '--white on --grad-tag', '--white on --female',
    '--code-builtin on --code-bg', '--code-tag on --code-add-bg', '--warn on --surface', '--warn on --warn-faint', '--warn on --surface-raised', '--green on --success-faint',
    '--item-ink on --sb-grad + --item-bg + --item-badge', '--item-ring on --sb-grad + --item-bg',
    '--item-live on --sb-grad + --item-bg', '--sb-ring on --app-grad', '--sb-ring on --sb-grad', '--sb-ring on --sb-grad + --sb-bg-hover',
  ],
  dark: ['--item-live on --sb-grad + --item-bg'],
};
const known = (id: string, found: string[]) => found.filter((f) => !KNOWN[id]?.includes(f.slice(0, f.lastIndexOf(':'))));

/** Pairs that must be told apart: what each colour says, then the dots of the task statuses. */
const APART = [['--accent', '--danger'], ['--accent', '--warn'], ['--danger', '--warn'], ['--danger', '--success'], ['--warn', '--success'],
  ['--yellow', '--accent'], ['--yellow', '--green'], ['--accent', '--green']];

describe.each(THEMES)('$name theme', ({ id }) => {
  it('text passes AA (4.5:1) on every surface it sits on', () => expect(known(id, fails(id, TEXT, 4.5))).toEqual([]));
  it('icons, dots and focus rings pass 3:1', () => expect(known(id, fails(id, MARKS, 3))).toEqual([]));
  it('accent, danger, warn and done are told apart', () => {
    const tokens = tokensOf(id);
    expect(APART.filter(([a, b]) => difference(tokens, css(a), css(b)) < 10).map((p) => p.join(' / '))).toEqual([]);
  });
  if (process.env.THEME_REPORT) it('report', () => {
    const tokens = tokensOf(id);
    const rows = TEXT.map(([t, on]) => ({ got: lowest(tokens, css(t), ...on.map(css)), pair: `${t} on ${on.join(' + ')}` })).sort((a, b) => a.got - b.got);
    console.log(`${id}\n${rows.slice(0, 8).map((r) => `  ${r.got.toFixed(2)} ${r.pair}`).join('\n')}`);
  });
});

describe('the contrast check', () => {
  it('finds a colour that is too faint, a bad stop in a gradient and one under a see-through layer', () => {
    const tokens = { '--a': '#777777', '--g': 'linear-gradient(90deg, #000000 0%, #FFFFFF 100%)', '--veil': 'rgba(255,255,255,.5)' };
    expect(lowest(tokens, 'var(--a)', '#FFFFFF')).toBeCloseTo(4.48, 1);
    expect(lowest(tokens, '#FFFFFF', 'var(--g)')).toBeCloseTo(1, 1);
    expect(lowest(tokens, '#FFFFFF', '#000000', 'var(--veil)')).toBeCloseTo(3.95, 1);
  });
});
