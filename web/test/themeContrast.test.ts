import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { THEMES } from '../src/theme.ts';
import { difference, lowest, tokensOf } from './themeColors.ts';

// Every theme's text passes WCAG AA on what it sits on (DESIGN.md, Themes). Worked out from the tokens in theme.css,
// each text on each surface it is used on; a gradient counts at its worst point.

const PAGE = ['--surface', '--surface-muted', '--surface-hover', '--surface-raised'];
const TINTS = ['--accent-soft', '--info-soft', '--success-soft', '--success-faint', '--danger-soft', '--warn-soft', '--warn-faint',
  '--grad-picked', '--grad-surface', '--highlight', '--highlight-flash', '--purple-50', '--purple-200'];
const each = (text: string, on: string[]) => on.map((bg): [string, string[]] => [text, [bg]]);
/** The sidebar's Chat | Work switch (.seg.frame): its track, a hovered half on it, and the picked half. */
const SWITCH = [['--sb-grad', '--switch-track'], ['--sb-grad', '--switch-track', 'color-mix(in srgb, var(--switch-ink) 12%, transparent)']];
const SWITCH_PICKED = ['--sb-grad', '--switch-track', '--switch-pick'];

/** [text, what it sits on: the bottom layer first]. A name is a token; anything else is written as in the CSS. */
const TEXT: [string, string[]][] = [
  ...each('--ink', [...PAGE, '--surface-pressed', ...TINTS]),
  ...each('--ink-muted', [...PAGE, '--surface-pressed', ...TINTS.filter((t) => t !== '--highlight-flash')]),
  ...each('--ink-faint', PAGE),
  // The Tasks page's lanes, list bands and the detail panel's latest report
  ...each('--ink', ['--surface-lane']), ...each('--ink-muted', ['--surface-lane']),
  ...each('--accent', [...PAGE, '--accent-soft', '--grad-picked', '--info-soft']), ...each('--accent-hover', PAGE),
  ...each('--accent-ink', ['--accent-soft', ...PAGE]), ...each('--accent-bright', ['--surface', '--surface-muted', '--surface-raised']),
  ...each('--danger', PAGE), ...each('--danger-ink', ['--danger-soft', ...PAGE]),
  ...each('--success', ['--surface', '--surface-muted', '--surface-raised']), ...each('--success-ink', ['--success-soft', '--success-faint', ...PAGE]),
  ...each('--warn-ink', ['--warn-soft', '--warn-faint', ...PAGE]), ...each('--green', ['--surface']),
  ...each('--item-deep', ['--white']),
  ...each('--surface', ['--accent', '--accent-ink', '--success', '--ink']),
  // On a fill
  ...each('--primary-ink', ['--grad-primary', '--grad-primary-hover']),
  ...each('--white', ['--grad-item', '--grad-item-hover', '--grad-tag', '--danger-fill', '--male', '--female']),
  // The frame: the sidebar, then the rail and the top bar
  ['--sb-text', ['--sb-bg']], // Activity's date labels
  ...['--sb-text', '--sb-text-strong'].flatMap((t): [string, string[]][] => [[t, ['--sb-grad']], [t, ['--sb-grad', '--sb-bg-hover']]]),
  ['--item-ink', ['--sb-grad', '--item-bg']], ['--item-ink', ['--sb-grad', '--item-bg', '--item-badge']], // the picked row and its ADMIN badge
  ['--sb-text-strong', ['--sb-grad', 'rgb(var(--frame) / .18)']], ['--sb-text-strong', ['--sb-grad', '--sb-bg-hover', 'rgb(var(--frame) / .18)']], // the badge on the other rows
  ['--item-ink', ['--surface-muted', '--item-bg']],
  ['--sb-text-strong', ['--app-grad', '--rail-active']],
  // The Chat | Work switch: the other half, hovered, and the picked one
  ...SWITCH.map((on): [string, string[]] => ['--switch-ink', on]), ['--switch-pick-ink', SWITCH_PICKED],
  // Code and diffs
  ...each('--code-ink', ['--code-bg']), ...['keyword', 'title', 'constant', 'string', 'builtin', 'comment', 'tag', 'bullet'].map((c): [string, string[]] => [`--code-${c}`, ['--code-bg']]),
  ['--code-tag', ['--code-add-bg']], ['--code-del', ['--code-del-bg']],
];
/** Icons, dots and focus rings: 3:1. */
const MARKS: [string, string[]][] = [
  ...each('--accent', [...PAGE, '--purple-200']), ...each('--warn', ['--surface', '--warn-faint', '--surface-raised']),
  ...each('--danger', ['--purple-200']), ...each('--green', ['--surface', '--success-faint']), ...each('--male', ['--surface']), ...each('--female', ['--surface']),
  ...each('--gray-600', ['--surface', '--surface-muted']),
  // A task's status shown by its dot alone, also on a hovered row (backlog is the line above, review is --accent); a cost bar on its track
  ...each('--yellow', ['--surface', '--surface-muted']), ...each('--grad-accent', ['--surface-hover']), ['--sb-text-strong', ['--app-grad']], ['--sb-text-strong', ['--sb-grad']],
  // The Tasks page's lanes and list bands (--surface-lane): each status dot's ring and the + button; the same dots in
  // the agent profile's framed status pill (--surface-muted)
  ...['--warn-ink', '--accent', '--success', '--ink-muted'].flatMap((t): [string, string[]][] => [[t, ['--surface-lane']], [t, ['--surface-muted']]]),
  // On the frame: the working dot on a row, a hovered one and the picked one, and the focus ring
  ['--sb-live', ['--sb-grad']], ['--sb-live', ['--sb-grad', '--sb-bg-hover']], ['--item-live', ['--sb-grad', '--item-bg']],
  ['--item-ink', ['--sb-grad', '--item-bg', 'rgb(var(--frame) / .2)']], ['--item-ring', ['--sb-grad', '--item-bg']], // the picked row's ⋯, hovered, and its focus ring
  ['--sb-ring', ['--app-grad']], ['--sb-ring', ['--sb-grad']], ['--sb-ring', ['--sb-grad', '--sb-bg-hover']],
  // The Chat | Work switch: Work's working dot and the focus ring on the track, hovered or not, and on the picked half
  ...SWITCH.flatMap((on): [string, string[]][] => [['--switch-live', on], ['--sb-text-strong', on]]), ['--switch-pick-ink', SWITCH_PICKED],
  // Activity's status icons and unread filter use these paired colors on the frame.
  ['--danger-ink', ['--danger-soft']], ['--warn-ink', ['--warn-soft']],
  ['--sb-text', ['--sb-grad']], ['--sb-bg', ['--sb-text-strong']],
  // The checkbox (ui/Checkbox.tsx): an unticked box's border on the page, the tick on the ticked box (its --accent fill
  // on the page is the first line of this list)
  ...each('--line-check', PAGE), ['--surface', ['--accent']],
  // A stressed word in setup's speech bubble: the text on its marker swipe
  ['--ink', ['--surface-raised', '--marker']],
];
const css = (t: string) => (t.startsWith('--') ? `var(${t})` : t);
const fails = (id: string, pairs: [string, string[]][], min: number) => {
  const tokens = tokensOf(id);
  return pairs.map(([t, on]) => ({ pair: `${t} on ${on.join(' + ')}`, got: lowest(tokens, css(t), ...on.map(css)) })).filter((r) => r.got < min).map((r) => `${r.pair}: ${r.got.toFixed(2)}`);
};


const BAR = ['--app-grad'], ROW = ['--sb-grad'], HOVERED = ['--sb-grad', '--sb-bg-hover'], PICKED = ['--sb-grad', '--item-bg'];
/** Everything drawn at part strength: an `opacity`, or a see-through text colour. The test finds them in the CSS and the
 *  components, so a new one fails until it is here, with what it sits on or why it doesn't count. The strength is read
 *  from the source. Each is [its full colour, the layers under it, 3 for an icon]; `:disabled` rules are left out. */
const PARTS: Record<string, string | [string, string[], 3?][]> = {
  '.ctx-item.active .ctx-hint': [['--accent-ink', ['--accent-soft']], ['--white', ['--danger-fill']]], // a marked menu row, and the red one (Delete)
  '.mention-pop .quiet': [['', ['--accent']]],
  '.pill.num > .cap': [['--ink-muted', ['--surface-muted']], ['--warn-ink', ['--warn-soft']], ['--danger-ink', ['--danger-soft']]],
  '.sb-count': [['--sb-text', ROW], ['--sb-text-strong', HOVERED]],
  '.sb-dm-role': [['--sb-text', ROW], ['--sb-text-strong', HOVERED]], // the role under a DM's name; at full strength on the picked row
  '.imp-cog[data-level="out"] .imp-cog-label': [['--danger-ink', ['--surface']], ['--danger-ink', ['--grad-picked']]],
  '.rail-item': [['', BAR]],
  '.search-wrap': [['', [...BAR, '--top-search'], 3]],
  '.search-input::placeholder': [['', [...BAR, '--top-search']]],
  '::placeholder': [['', ['--surface']]],
  '.top-nav button': [['', BAR, 3]], '.top-status': [['', BAR, 3]],
  // a channel's # or branch: in the sidebar (a row, a hovered one and the open one), and on a surface (a row, a hovered one)
  'components/GroupBits.tsx opacity-70': [['--sb-text', ROW, 3], ['--sb-text-strong', HOVERED, 3], ['--item-ink', PICKED, 3],
    ['--ink', ['--surface'], 3], ['--ink', ['--surface-muted'], 3]],
  'button.btn[aria-disabled="true"]::after': 'the veil over a busy button that ignores presses: the same as :disabled, which is left out too',
  '.mode-pop button[aria-disabled="true"]': "a mode this channel can't use: the same as :disabled, and its tip says why at full strength",
  'components/ManagerPortrait.tsx style={{ transform, opacity, zIndex }}': 'decorative portraits',
  'components/Viewer.tsx opacity-70': 'white on the near-black lightbox, the same in every theme',
  '.imp-card[data-added="true"] > :not(.pill)': 'already added: nothing to do there',
  '.file-card.gone': "the file is gone: it can't be opened",
  '.agent-first-faces > :is(:nth-child(2), :nth-child(4))': 'decorative portraits', '.agent-first-faces > :is(:first-child, :last-child)': 'decorative portraits',
  '.task-work': 'avatars: its text only shows with .live, at full strength', '.cost-row:hover .cost-bar': 'a bar',
  '.task-card.dragging': 'while it is dragged', '.sb-row.dragging': 'while it is dragged',
  '.sb-proj.dragging': 'while it is dragged',
};

/** Where part strength is used, with its colour given the full one: from the CSS rules, then Tailwind classes in components. */
function partsInSource(): Map<string, (full: string) => string> {
  const src = join(import.meta.dirname, '..', 'src'), found = new Map<string, (full: string) => string>();
  const faded = (strength: string) => (full: string) => `color-mix(in srgb, ${full} ${/^\d*\.\d+$/.test(strength) ? `${Math.round(+strength * 100)}%` : strength}, transparent)`;
  for (const file of ['theme.css', 'index.css', 'code.css']) {
    const text = readFileSync(join(src, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/@keyframes[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');
    for (const [, selector, body] of text.matchAll(/([^{};]+)\{([^{}]*)\}/g)) {
      const at = selector.trim().replace(/\s+/g, ' ');
      if (at.includes(':disabled')) continue;
      const opacity = /(?:^|[;\s])opacity:\s*([^;]+?)\s*(?:;|$)/.exec(body)?.[1], colour = /(?:^|[;\s])color:\s*([^;]+?)\s*(?:;|$)/.exec(body)?.[1];
      if (opacity && !/^[01]$/.test(opacity)) found.set(at, faded(opacity));
      else if (colour && /\/|rgba|transparent|--placeholder/.test(colour)) found.set(at, () => colour);
    }
  }
  for (const f of readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((n) => n.endsWith('.tsx'))) {
    const text = readFileSync(join(src, f), 'utf8');
    for (const [use, n] of text.matchAll(/(?<![\w-])opacity-(\d+)\b/g)) if (n !== '0' && n !== '100') found.set(`${f} ${use}`, faded(`${n}%`));
    for (const [use] of text.matchAll(/style=\{\{[^}]*\bopacity\b[^}]*\}\}/g)) found.set(`${f} ${use}`, () => use);
    for (const [use] of text.matchAll(/(?<![\w-])text-(?:[a-z-]+\/\d+|[[(][^\])]*(?:\/|rgba|transparent)[^\])]*[\])])/g)) found.set(`${f} ${use}`, () => use);
  }
  return found;
}
const failingParts = (id: string) => {
  const tokens = tokensOf(id), source = partsInSource();
  return Object.entries(PARTS).flatMap(([at, uses]) => (typeof uses === 'string' ? [] : uses.map(([full, on, min = 4.5]) => {
    const text = source.get(at)!(css(full)).replace('var(--placeholder)', tokens['--placeholder']).replace('currentcolor', 'var(--ink)');
    return { pair: `${at} on ${on.join(' + ')}`, got: lowest(tokens, text, ...on.map(css)), min };
  }))).filter((r) => r.got < r.min).map((r) => `${r.pair}: ${r.got.toFixed(2)}`);
};

/** Below AA in the older themes, which keep their look. Nothing may join this list, unless the test starts to measure something they already had. */
const FADED = ['.ctx-item.active .ctx-hint on --danger-fill', '::placeholder on --surface', ...['--surface-muted', '--warn-soft', '--danger-soft'].map((bg) => `.pill.num > .cap on ${bg}`)];
const KNOWN: Record<string, string[]> = {
  slack: [
    ...PAGE.map((bg) => `--ink-faint on ${bg}`), '--danger on --surface-hover', '--green on --surface', '--white on --grad-tag', '--white on --female',
    '--code-builtin on --code-bg', '--code-tag on --code-add-bg', '--warn on --surface', '--warn on --warn-faint', '--warn on --surface-raised', '--green on --success-faint',
    '--item-ink on --sb-grad + --item-bg + --item-badge', '--item-ring on --sb-grad + --item-bg',
    ...FADED,
    '--yellow on --surface', '--yellow on --surface-muted',
    '--item-live on --sb-grad + --item-bg', '--sb-ring on --app-grad', '--sb-ring on --sb-grad', '--sb-ring on --sb-grad + --sb-bg-hover',
  ],
  light: [...FADED, '--yellow on --surface', '--yellow on --surface-muted'],
  // The picked switch half is the picked row's look in dark, so its dot is the row's known pair, measured on the track
  dark: ['--grad-accent on --surface-hover', '--item-live on --sb-grad + --item-bg', '--item-live on --sb-grad + --switch-track + --switch-pick', '.ctx-item.active .ctx-hint on --danger-fill'],
};
const known = (id: string, found: string[]) => found.filter((f) => !KNOWN[id]?.includes(f.slice(0, f.lastIndexOf(':'))));

/** Pairs that must be told apart: what each colour says, then the dots of the task statuses. */
const APART = [['--accent', '--danger'], ['--accent', '--warn'], ['--danger', '--warn'], ['--danger', '--success'], ['--warn', '--success'],
  ['--yellow', '--accent'], ['--yellow', '--green'], ['--accent', '--green']];

describe.each(THEMES)('$name theme', ({ id }) => {
  it('text passes AA (4.5:1) on every surface it sits on', () => expect(known(id, fails(id, TEXT, 4.5))).toEqual([]));
  it('text and icons drawn at part strength pass too', () => expect(known(id, failingParts(id))).toEqual([]));
  it('icons, dots and focus rings pass 3:1', () => {
    const switchDot = id === 'slack' ? '--success-ink' : '--item-live';
    expect(known(id, fails(id, [...MARKS, [switchDot, SWITCH_PICKED]], 3))).toEqual([]);
  });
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
  it('knows everything drawn at part strength', () => expect([...partsInSource().keys()].sort()).toEqual(Object.keys(PARTS).sort()));
  it('finds a colour that is too faint, a bad stop in a gradient and one under a see-through layer', () => {
    const tokens = { '--a': '#777777', '--g': 'linear-gradient(90deg, #000000 0%, #FFFFFF 100%)', '--veil': 'rgba(255,255,255,.5)' };
    expect(lowest(tokens, 'var(--a)', '#FFFFFF')).toBeCloseTo(4.48, 1);
    expect(lowest(tokens, '#FFFFFF', 'var(--g)')).toBeCloseTo(1, 1);
    expect(lowest(tokens, '#FFFFFF', '#000000', 'var(--veil)')).toBeCloseTo(3.95, 1);
  });
});
