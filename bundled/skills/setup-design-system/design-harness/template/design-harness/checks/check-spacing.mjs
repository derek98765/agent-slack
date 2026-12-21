#!/usr/bin/env node
/**
 * check-spacing.mjs — catch spacing numbers that are not on the project's scale.
 *
 * Reads the scale from the tokens file: every `--space-N` or `--spacing-N`
 * variable is one valid step. If the tokens file defines no such variables,
 * the project uses Tailwind's default scale and this check has nothing to do.
 *
 * Why it matters: when a project redefines Tailwind's spacing (for example
 * literal pixels, so `gap-12` is 12px), a number outside the scale does not
 * error. Tailwind quietly falls back to its own 4px scale and renders the
 * wrong size.
 *
 * Usage:
 *   node checks/check-spacing.mjs <file-or-dir>... --tokens <tokens file>
 *
 * Opt out per line with a `design-ok` comment saying why.
 * Exit code 0 = clean, 1 = violations, 2 = bad usage.
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, extname, relative } from 'node:path';

const args = process.argv.slice(2);
const ti = args.indexOf('--tokens');
if (ti === -1 || !args[ti + 1]) {
  console.error('usage: node checks/check-spacing.mjs <file-or-dir>... --tokens <tokens file>');
  process.exit(2);
}
const tokensFile = args[ti + 1];
const targets = args.filter((_, i) => i !== ti && i !== ti + 1);

const css = readFileSync(tokensFile, 'utf8');
const VALID = [...new Set([...css.matchAll(/--spac(?:e|ing)-(\d+)\s*:/g)].map(m => Number(m[1])))].sort((a, b) => a - b);
if (!VALID.length) {
  console.log(`✓ spacing — no --space-N scale in ${tokensFile}; the project uses Tailwind's default scale. Skipped.`);
  process.exit(0);
}
const VALID_SET = new Set(VALID);

const PREFIXES = [
  'p', 'px', 'py', 'pt', 'pr', 'pb', 'pl', 'ps', 'pe',
  'm', 'mx', 'my', 'mt', 'mr', 'mb', 'ml', 'ms', 'me',
  'gap', 'gap-x', 'gap-y', 'space-x', 'space-y',
  'w', 'h', 'min-w', 'min-h', 'max-w', 'max-h',
  'top', 'right', 'bottom', 'left', 'inset', 'inset-x', 'inset-y',
  'size', 'basis', 'scroll-m', 'scroll-p', 'translate-x', 'translate-y',
];
const EXTS = new Set(['.html', '.jsx', '.tsx', '.js', '.ts', '.vue', '.svelte', '.astro', '.mdx']);
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.next', 'coverage', 'assets']);
const pattern = new RegExp(
  String.raw`(?<![\w-])-?(?:(?:[a-z0-9@[\]().%-]+:)*)(` +
  PREFIXES.map(p => p.replace(/-/g, '\\-')).join('|') +
  String.raw`)-(\d+)(?![\w.%/-])`, 'g');

const roundDown = n => VALID.filter(v => v <= n).pop() ?? VALID[0];
const walk = t => {
  let st; try { st = statSync(t); } catch { return []; }
  if (st.isDirectory()) return readdirSync(t).filter(e => !SKIP_DIRS.has(e) && !e.startsWith('.')).flatMap(e => walk(join(t, e)));
  return EXTS.has(extname(t)) ? [t] : [];
};

const files = targets.flatMap(walk);
const found = [];
for (const file of files) {
  readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
    if (/--spac(e|ing)-|design-ok/.test(line)) return;
    for (const m of line.matchAll(pattern)) {
      const n = Number(m[2]);
      if (n === 0 || VALID_SET.has(n)) continue;
      found.push(`  ${relative(process.cwd(), file)}:${i + 1}  ${m[0].trim()}  → not on the scale; use ${m[1]}-${roundDown(n)}`);
    }
  });
}

if (!found.length) {
  console.log(`✓ spacing — ${files.length} file(s) checked, no violations`);
  process.exit(0);
}
console.error(`✗ spacing — ${found.length} value(s) not on the scale\n`);
console.error(found.join('\n'));
console.error(`\n  Valid steps: ${VALID.join(', ')}. Round down.`);
process.exit(1);
