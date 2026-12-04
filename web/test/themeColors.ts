import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Works out a theme's real colours from its blocks in theme.css, for themeContrast.test.ts.

export type Rgba = [number, number, number, number];
const css = readFileSync(join(import.meta.dirname, '..', 'src', 'theme.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** Top-level pieces of a list: commas and semicolons inside brackets and quotes don't split it. */
function split(text: string, at: string): string[] {
  const out: string[] = []; let depth = 0, quote = '', last = 0;
  [...text].forEach((c, i) => {
    if (quote) { if (c === quote) quote = ''; return; }
    if (c === '"') quote = c; else if (c === '(') depth++; else if (c === ')') depth--;
    else if (c === at && !depth) { out.push(text.slice(last, i)); last = i + 1; }
  });
  return [...out, text.slice(last)].map((s) => s.trim()).filter(Boolean);
}

function block(selector: string): Record<string, string> {
  const start = css.indexOf(`\n${selector} {`);
  if (start < 0) throw new Error(`No ${selector} block in theme.css`);
  return Object.fromEntries(split(css.slice(start + selector.length + 3, css.indexOf('\n}', start)), ';')
    .map((d) => [d.slice(0, d.indexOf(':')).trim(), d.slice(d.indexOf(':') + 1).trim()]));
}

/** A theme's tokens: the first block with the theme's own on top. */
export const tokensOf = (id: string): Record<string, string> => ({ ...block(':root, [data-theme]'), ...(id === 'slack' ? {} : block(`[data-theme="${id}"]`)) });

function value(tokens: Record<string, string>, text: string): string {
  return text.replace(/var\((--[\w-]+)\)/g, (_, name: string) => {
    if (!(name in tokens)) throw new Error(`No token ${name}`);
    return value(tokens, tokens[name]);
  });
}

function parse(text: string): Rgba {
  if (text === 'transparent') return [0, 0, 0, 0];
  if (text.startsWith('#')) { const n = parseInt(text.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255, 1]; }
  const part = /^color-mix\(in \w+, (.+) (\d+)%, transparent\)$/.exec(text.replace(/max\((\d+)%, (\d+)%\)/, (_, a, b) => `${Math.max(+a, +b)}%`)); // a colour at part strength
  if (part) { const [r, g, b, a] = parse(part[1]); return [r, g, b, a * Number(part[2]) / 100]; }
  const m = /^rgba?\(([^)]*)\)$/.exec(text);
  if (!m) throw new Error(`Not a colour: ${text}`);
  const [r, g, b, a = 1] = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
  return [r, g, b, a];
}

export const over = (top: Rgba, under: Rgba): Rgba => {
  const a = top[3] + under[3] * (1 - top[3]);
  return a ? [...[0, 1, 2].map((i) => (top[i] * top[3] + under[i] * under[3] * (1 - top[3])) / a), a] as Rgba : [0, 0, 0, 0];
};

/** Every colour a paint can show: itself, or for a gradient its stops and the steps between them. */
export function paint(tokens: Record<string, string>, text: string): Rgba[] {
  let seen: Rgba[] = [[0, 0, 0, 0]];
  for (const layer of split(value(tokens, text), ',').reverse()) {
    if (layer.startsWith('url(')) continue; // the grain: too faint to count
    const g = /^(?:linear|radial)-gradient\((.*)\)$/s.exec(layer);
    const stops = g ? split(g[1], ',').filter((s) => /^(#|rgb|transparent)/.test(s)).map((s) => parse(s.replace(/\s+[\d.]+%$/, ''))) : [parse(layer)];
    const colours = stops.length < 2 ? stops : stops.slice(1).flatMap((b, i) => Array.from({ length: 9 }, (_, k) => {
      const a = stops[i], t = k / 8, al = a[3] + (b[3] - a[3]) * t; // alpha first, as browsers do
      return (al ? [0, 1, 2].map((c) => (a[c] * a[3] * (1 - t) + b[c] * b[3] * t) / al).concat(al) : [0, 0, 0, 0]) as Rgba;
    }));
    seen = seen.flatMap((u) => colours.map((c) => over(c, u)));
  }
  return seen;
}

const lum = (c: Rgba) => { const [r, g, b] = c.map((v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a: Rgba, b: Rgba): number => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

/** The lowest contrast of a text paint on a stack of paints, the bottom one first. */
export function lowest(tokens: Record<string, string>, text: string, ...stack: string[]): number {
  let bgs: Rgba[] = [[255, 255, 255, 1]];
  for (const layer of stack) bgs = bgs.flatMap((u) => paint(tokens, layer).map((c) => over(c, u)));
  return Math.min(...bgs.flatMap((bg) => paint(tokens, text).map((fg) => contrast(over(fg, bg), bg))));
}

/** How different two colours look: the distance in OKLab, times 100 (under about 10, two status dots read as one). */
export function difference(tokens: Record<string, string>, a: string, b: string): number {
  const lab = (c: Rgba) => {
    const [r, g, bl] = c.map((v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * bl), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * bl), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * bl);
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040 * l + 0.7827717662 * m - 0.808675766 * s];
  };
  const [p, q] = [lab(paint(tokens, a)[0]), lab(paint(tokens, b)[0])];
  return 100 * Math.hypot(...p.map((v, i) => v - q[i]));
}
