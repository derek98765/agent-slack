#!/usr/bin/env node
/**
 * check-hardcoded.mjs — find values in UI code that should come from design tokens.
 *
 * Usage:
 *   node check-hardcoded.mjs <file-or-dir>... [--tokens <file>]... [--allow <exact-match>]...
 *
 *   --tokens  a file where raw values are allowed (the tokens/theme file). Files
 *             named like tokens*.css, theme.*, variables.* or tailwind.config.* are
 *             skipped automatically.
 *   --allow   an exact match to accept everywhere, e.g. --allow "text-[16px]".
 *
 * A line containing "design-ok" is skipped (add a comment saying why).
 * Exit code 0 = clean, 1 = findings, 2 = bad usage.
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, extname, basename, resolve } from 'node:path';

const EXTS = new Set(['.html', '.css', '.scss', '.sass', '.less', '.js', '.jsx', '.ts', '.tsx', '.vue', '.svelte', '.astro', '.mdx']);
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.next', '.nuxt', '.svelte-kit', 'out', 'coverage', '.turbo', 'vendor']);
const TOKEN_NAME = /^(tokens?|theme|variables)([-_.].*)?\.(css|scss|less|js|ts|json)$|^tailwind\.config\./i;
const NUM = String.raw`-?\d*\.?\d+`;

const CSS_LIKE = new Set(['.css', '.scss', '.sass', '.less', '.html', '.vue', '.svelte', '.astro']);
const JS_LIKE = new Set(['.js', '.jsx', '.ts', '.tsx', '.vue', '.svelte', '.astro', '.mdx']);
const NOT_ZERO = String.raw`(?!0(?:px|rem|em)?(?![\d.]))`;

// Order matters: when two rules match the same text, only the first is reported.
const RULES = [
  {
    id: 'inline-style',
    re: /style=(?:"[^"]*(?:#[0-9a-fA-F]{3,8}|\d(?:px|rem))[^"]*"|\{\{[^}]*?(?:#[0-9a-fA-F]{3,8}|\d(?:px|rem)|:\s*-?\d)[^}]*\}\})/g,
    fix: 'move the value to a class that uses tokens',
  },
  {
    id: 'tw-arbitrary',
    // Colour, spacing, type, radius and shadow utilities only. Layout sizes
    // (w-, h-, max-w-, size-, inset…) are often legitimately one-off.
    re: new RegExp(String.raw`(?<![\w-])-?(?:[a-z0-9]+:)*(?:bg|text|border(?:-[trblxy])?|ring|outline|fill|stroke|from|via|to|shadow|rounded(?:-[a-z]+)?|decoration|divide|accent|caret|p[trblxyse]?|m[trblxyse]?|gap(?:-[xy])?|space-[xy]|leading|tracking)-\[(?:#[0-9a-fA-F]{3,8}|${NUM}(?:px|rem|em)|(?:rgba?|hsla?)\([^\]]*\))\]`, 'g'),
    fix: 'use a Tailwind class mapped to a token',
  },
  {
    id: 'css-literal',
    exts: CSS_LIKE,
    // a token-system property with a non-zero px/rem/em literal in its value
    re: new RegExp(String.raw`\b(?:font-size|line-height|letter-spacing|padding|margin|gap|row-gap|column-gap|border-radius|box-shadow)(?:-[a-z]+)*\s*:\s*[^;{}]*?(?<![\w.-])${NOT_ZERO}${NUM}(?:px|rem|em)\b`, 'g'),
    fix: 'use a type, spacing, radius or shadow token',
  },
  {
    id: 'js-style-literal',
    exts: JS_LIKE,
    re: new RegExp(String.raw`\b(?:fontSize|lineHeight|letterSpacing|padding\w*|margin\w*|gap|borderRadius|boxShadow)\s*:\s*['"\`]?${NOT_ZERO}${NUM}(?:px|rem|em)?\b`, 'g'),
    fix: 'use tokens through classes or CSS variables, not inline values',
  },
  {
    id: 'colour-fn',
    re: /\b(?:rgba?|hsla?|oklch|oklab|lab|lch)\(\s*[\d.]/g,
    fix: 'use a colour token',
  },
  {
    id: 'hex',
    // not an HTML entity (&#123;), an anchor (#add-item) or a CSS id selector (#add {)
    re: /(?<![&\w])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-]|\s*\{)/g,
    fix: 'use a colour token',
  },
];

const args = process.argv.slice(2);
const targets = [];
const tokenFiles = new Set();
const allow = new Set();
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--tokens' || args[i] === '--allow') {
    const value = args[++i];
    if (!value) { console.error(`${args[i - 1]} needs a value`); process.exit(2); }
    if (args[i - 1] === '--tokens') tokenFiles.add(resolve(value)); else allow.add(value);
  } else targets.push(args[i]);
}
if (!targets.length) {
  console.error('Usage: node check-hardcoded.mjs <file-or-dir>... [--tokens <file>]... [--allow <match>]...');
  process.exit(2);
}

function* walk(path) {
  let st;
  try { st = statSync(path); } catch { console.error(`not found: ${path}`); return; }
  if (st.isDirectory()) {
    if (SKIP_DIRS.has(basename(path))) return;
    for (const name of readdirSync(path)) yield* walk(join(path, name));
  } else if (EXTS.has(extname(path))) {
    yield path;
  }
}

let count = 0;
for (const target of targets) {
  for (const file of walk(target)) {
    if (tokenFiles.has(resolve(file)) || TOKEN_NAME.test(basename(file))) continue;
    const ext = extname(file);
    readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
      const trimmed = line.trim();
      if (line.includes('design-ok') || /^(\/\/|\/\*|\*|<!--)/.test(trimmed)) return;
      const taken = [];
      for (const rule of RULES) {
        if (rule.exts && !rule.exts.has(ext)) continue;
        for (const m of line.matchAll(rule.re)) {
          const start = m.index, end = m.index + m[0].length;
          if (allow.has(m[0]) || taken.some(([s, e]) => start < e && end > s)) continue;
          taken.push([start, end]);
          count++;
          console.log(`${file}:${i + 1}  ${rule.id}  ${m[0].trim().slice(0, 80)}  → ${rule.fix}`);
        }
      }
    });
  }
}

console.log(count ? `\n${count} hardcoded value(s) found.` : 'No hardcoded values found.');
process.exit(count ? 1 : 0);
