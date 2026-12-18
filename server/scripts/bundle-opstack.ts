// Stage 51: refreshes Agent Slack's three opstack templates (design-engineer, qa-reviewer, visual-designer) from opstack.
// - Their instructions, skill lists, Chrome use and tool limits go to shared/src/opstackTemplates.ts.
// - The skills they name, and those the app's own templates name in shared/src/templates.ts (Video Animator), are
//   copied to bundled/skills, with what those skills point to: conventions.md, files in
//   ~/.claude/references and files of sibling skills. In the copies only, `~/.claude/skills/…` and
//   `~/.claude/references/…` become `<bundle>/skills/…` and `<bundle>/references/…`; the app tells each agent where
//   <bundle> is on that laptop.
// It only reads opstack and ~/.claude, and never commits: review the changes in Agent Slack and commit them to release.
// opstack's sync.sh runs it when this folder exists.
// Usage: npm run bundle-opstack [-- --dry-run] [-- --opstack <folder>]
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, posix, relative, resolve, sep } from 'node:path';
import { parseAgentFront, splitFrontmatter } from '../src/frontmatter.ts';
import { CHROME_SKILL, skillNames, strList, wantsChrome } from '../src/linked.ts';
import { expandHome } from '../src/paths.ts';
import { BUILT_IN_TEMPLATES } from '../../shared/src/templates.ts';

const args = process.argv.slice(2);
const dry = args.includes('--dry-run');
const opIdx = args.indexOf('--opstack');
const OPSTACK = resolve(expandHome(opIdx >= 0 && args[opIdx + 1] ? args[opIdx + 1] : '~/Projects/opstack'));
const HOME_CLAUDE = join(homedir(), '.claude');
const APP = resolve(import.meta.dirname, '..', '..');
const BUNDLE = join(APP, 'bundled');
const GENERATED = join(APP, 'shared', 'src', 'opstackTemplates.ts');
/** The opstack agents that are templates, in the order they're written out. */
const TEMPLATES = ['design-engineer', 'qa-reviewer', 'visual-designer', 'bug-fixer'] as const;
/** The folders of the bundle this script owns: everything in them is replaced on each run. */
const OWNED = ['skills', 'references'];

/** Files that document where things are installed rather than point to files to read: copied as they are. */
const KEEP_PATHS = new Set(['skills/taste-skill/references/gate.md', 'skills/hyperframes/references/plugin-installation.md']);
const SKIP_DIRS = new Set(['.git', 'node_modules', '.github', '.agents', '.claude-plugin', '.codex-plugin', '.taste-skill', '__pycache__']);
// Machine state, OS litter and anything that may hold a secret.
const SKIP_FILES = /^(\.DS_Store|Thumbs\.db|\.gitignore|\.gitattributes|\.gitmodules|installed-clis\.json|\.env.*|.*\.(pem|key|p12)|id_rsa.*|(credentials|secrets?|tokens?)(\..*)?)$/i;
// Design-token docs and stylesheets share a name with secret token files; keep them.
const DESIGN_TOKEN_FILE = /^tokens\.(md|css)$/;
const secretLike = (name: string) => SKIP_FILES.test(name) && !DESIGN_TOKEN_FILE.test(name);
// A skill's own repo files (install notes, history), which its SKILL.md never needs.
const SKIP_TOP = new Set(['README.md', 'CHANGELOG.md', 'install.sh']);
// taste-skill is ~40 MB: its tests, examples and README art are left out; its kit (assets, scripts, references,
// library), which its SKILL.md copies into projects and runs, is kept.
// mobbin-ui-ref's doc/ is an offline copy of Mobbin's own docs, which its SKILL.md never reads.
const SKIP_IN: Record<string, RegExp> = {
  'taste-skill': /^(tests|examples)\/|^assets\/(sponsors\/|readme-|taste-skill-wordmark|vercel-oss-program-badge)/,
  'mobbin-ui-ref': /^doc\//,
  // hyperframes' own tests for its launcher scripts.
  hyperframes: /\.test\.mjs$/,
};

const warnings: string[] = [];
const warn = (s: string) => warnings.push(s);

/** Where a bundle path (`skills/x/…`, `references/x`) comes from: opstack first, then ~/.claude. */
function source(rel: string): string | null {
  for (const base of [OPSTACK, HOME_CLAUDE]) {
    const p = join(base, rel);
    if (existsSync(p)) return p;
  }
  return null;
}

const isDir = (p: string) => { try { return statSync(p).isDirectory(); } catch { return false; } };
const isFile = (p: string) => { try { return statSync(p).isFile(); } catch { return false; } };

/** Bundle path → the file it is copied from. */
const files = new Map<string, string>();
/** Skills bundled whole. */
const wholeSkills = new Set<string>();
/** Text files whose references were followed already. */
const scanned = new Set<string>();

function skipped(skill: string, inSkill: string): boolean {
  const parts = inSkill.split('/');
  if (parts.some((p) => SKIP_DIRS.has(p))) return true;
  if (secretLike(parts[parts.length - 1])) return true;
  if (parts.length === 1 && SKIP_TOP.has(parts[0])) return true;
  return SKIP_IN[skill]?.test(inSkill) ?? false;
}

function addSkill(name: string): boolean {
  if (wholeSkills.has(name)) return true;
  const dir = source(`skills/${name}`);
  if (!dir || !isFile(join(dir, 'SKILL.md'))) return false;
  wholeSkills.add(name);
  const walk = (d: string, rel: string) => {
    for (const entry of readdirSync(d).sort()) {
      const full = join(d, entry);
      const inSkill = rel ? `${rel}/${entry}` : entry;
      if (skipped(name, inSkill)) continue;
      if (isDir(full)) walk(full, inSkill);
      else if (isFile(full)) files.set(`skills/${name}/${inSkill}`, full);
    }
  };
  walk(dir, '');
  return true;
}

/** Bundles what a reference points to: a whole skill for a skill or its SKILL.md, else the one file. */
function need(rel: string, from: string): void {
  rel = posix.normalize(rel).replace(/\/+$/, '');
  if (!/^(skills|references)\//.test(rel) || rel.includes('..')) return;
  // A file a skill writes for itself (image-gen's installed-clis.json) is never bundled.
  if (secretLike(posix.basename(rel))) return;
  const [, skill, ...rest] = rel.split('/');
  if (rel.startsWith('skills/') && (rest.length === 0 || (rest.length === 1 && rest[0] === 'SKILL.md'))) {
    if (addSkill(skill)) return;
  }
  if (rel.startsWith('skills/') && wholeSkills.has(skill)) {
    if (!files.has(rel) && !isDir(join(source(`skills/${skill}`)!, ...rest))) warn(`${from}: points to ${rel}, which isn't there`);
    return;
  }
  if (files.has(rel)) return;
  const src = source(rel);
  if (!src || !isFile(src)) { warn(`${from}: points to ${rel}, which isn't there`); return; }
  files.set(rel, src);
}

const HOME_REF = /~\/\.claude\/(skills|references)\/([A-Za-z0-9_.\-/]*[A-Za-z0-9_-])/g;
const RELATIVE_REF = /(?<![\w./-])((?:\.\.\/)+[A-Za-z0-9_-][A-Za-z0-9_.\-/]*[A-Za-z0-9_-])/g;

/** Follows the paths a text names. `at` is its bundle path (null for an agent's instructions). */
function follow(text: string, at: string | null, from: string): void {
  for (const m of text.matchAll(HOME_REF)) need(`${m[1]}/${m[2]}`, from);
  if (!at) return;
  for (const m of text.matchAll(RELATIVE_REF)) need(posix.join(posix.dirname(at), m[1]), from);
}

/** `~/.claude/skills/…` and `~/.claude/references/…` → `<bundle>/…`. */
const rewrite = (text: string) => text.replace(/~\/\.claude\/(skills|references)\//g, '<bundle>/$1/');

// ---- the three agents
interface Template { persona: string; skills: string[]; useChrome: boolean; disallowedTools: string[] }
const templates: Record<string, Template> = {};
for (const id of TEMPLATES) {
  const file = join(OPSTACK, 'agents', `${id}.md`);
  const { front, body } = splitFrontmatter(readFileSync(file, 'utf8'));
  const f = parseAgentFront(front);
  const names = skillNames(f);
  const skills: string[] = [];
  for (const n of names) {
    if (n === CHROME_SKILL) continue;
    if (!/^[\w.-]+$/.test(n) || !addSkill(n)) { warn(`agents/${id}.md: skill ${n} isn't a skill folder in opstack or ~/.claude/skills; left out`); continue; }
    skills.push(`~/.claude/skills/${n}`);
  }
  // The app keeps each agent's notes itself, so opstack's shared-memory section is left out.
  const persona = rewrite(dropSection(body.trim(), 'Shared memory')).replace(/\n{3,}/g, '\n\n').trim();
  follow(body, null, `agents/${id}.md`);
  templates[id] = { persona, skills, useChrome: wantsChrome(names, body), disallowedTools: strList(f.disallowedTools) };
}

// The app's own templates (shared/src/templates.ts, e.g. Video Animator) name skills too: bundle those the same way.
for (const t of BUILT_IN_TEMPLATES) {
  if ((TEMPLATES as readonly string[]).includes(t.id)) continue;
  for (const s of t.skills) {
    const n = s.replace(/^~\/\.claude\/skills\//, '');
    if (!/^[\w.-]+$/.test(n) || !addSkill(n)) warn(`shared/src/templates.ts: ${t.id}'s skill ${n} isn't a skill folder in opstack or ~/.claude/skills`);
  }
}

function dropSection(md: string, heading: string): string {
  const lines = md.split('\n');
  const out: string[] = [];
  let skipping = false;
  for (const line of lines) {
    if (/^#{1,2} /.test(line)) skipping = line.replace(/^#+ /, '').trim() === heading;
    if (!skipping) out.push(line);
  }
  return out.join('\n');
}

// ---- follow references until nothing new turns up
for (let more = true; more;) {
  more = false;
  for (const [rel, src] of [...files]) {
    if (scanned.has(rel) || !rel.endsWith('.md')) continue;
    scanned.add(rel);
    more = true;
    follow(readFileSync(src, 'utf8'), rel, rel);
  }
}

// ---- what the bundle should hold
const want = new Map<string, Buffer>();
for (const [rel, src] of files) {
  const raw = readFileSync(src);
  want.set(rel, rel.endsWith('.md') && !KEEP_PATHS.has(rel) ? Buffer.from(rewrite(raw.toString('utf8'))) : raw);
}

// Personal details: home folders, emails and private Notion pages. Reported, never changed. Sample addresses in demos
// (example, acme, company, northwind) don't count.
const PERSONAL = /\/Users\/[A-Za-z][\w.-]*|~\/Projects\/|[\w.+-]+@(?!(?:example|acme|company|northwind|anthropic)\.)[\w-]+\.(?:com|io|dev|net|org|co|ai)\b|notion\.site\/|\b[0-9a-f]{32}\b/g;
const isText = (rel: string) => /\.(md|mjs|js|cjs|ts|py|sh|html|css|json|ya?ml|txt|toml)$/i.test(rel);
const personal = (label: string, text: string) => text.split('\n').forEach((line, i) => {
  for (const m of line.matchAll(PERSONAL)) warn(`check ${label}:${i + 1}: ${m[0]}`);
});
for (const [rel, buf] of want) if (isText(rel)) personal(`bundled/${rel}`, buf.toString('utf8'));
for (const [id, t] of Object.entries(templates)) personal(`${id} instructions`, t.persona);
for (const [rel, buf] of want) {
  if (!rel.endsWith('.md') || KEEP_PATHS.has(rel)) continue;
  if (buf.toString('utf8').includes('~/.claude/')) warn(`bundled/${rel} still names ~/.claude/`);
}

// ---- the generated templates file
const lit = (s: string) => '`' + s.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${') + '`';
const ts = [
  '// Generated by `npm run bundle-opstack` (server/scripts/bundle-opstack.ts) from opstack\'s agent files. Do not edit:',
  '// change the agent in opstack, then run the script (opstack\'s sync.sh runs it too).',
  '',
  '/** What an opstack template takes from its agent file. `<bundle>` in the persona is Agent Slack\'s bundled/ folder. */',
  'export interface OpstackTemplate { persona: string; skills: string[]; useChrome: boolean; disallowedTools: string[] }',
  '',
  `export type OpstackTemplateId = ${TEMPLATES.map((id) => `'${id}'`).join(' | ')};`,
  '',
  'export const OPSTACK_TEMPLATES: Record<OpstackTemplateId, OpstackTemplate> = {',
  ...TEMPLATES.flatMap((id) => {
    const t = templates[id];
    return [
      `  '${id}': {`,
      `    skills: [${t.skills.map((s) => `'${s}'`).join(', ')}],`,
      `    useChrome: ${t.useChrome},`,
      `    disallowedTools: [${t.disallowedTools.map((s) => `'${s}'`).join(', ')}],`,
      `    persona: ${lit(t.persona)},`,
      '  },',
    ];
  }),
  '};',
  '',
].join('\n');

// ---- compare and write
const have = new Map<string, string>();
const walkHave = (d: string, rel: string) => {
  if (!isDir(d)) return;
  for (const e of readdirSync(d)) {
    const full = join(d, e);
    const r = rel ? `${rel}/${e}` : e;
    if (isDir(full)) walkHave(full, r); else have.set(r, full);
  }
};
for (const top of OWNED) walkHave(join(BUNDLE, top), top);
const added: string[] = [], changed: string[] = [], removed: string[] = [];
for (const [rel, buf] of want) {
  const cur = have.get(rel);
  if (!cur) added.push(rel);
  else if (!readFileSync(cur).equals(buf)) changed.push(rel);
}
for (const rel of have.keys()) if (!want.has(rel) && !/(^|\/)(\.DS_Store|installed-clis\.json)$/.test(rel)) removed.push(rel);
const tsChanged = !existsSync(GENERATED) || readFileSync(GENERATED, 'utf8') !== ts;

if (!dry) {
  for (const rel of removed) rmSync(join(BUNDLE, rel));
  for (const rel of [...added, ...changed]) {
    const out = join(BUNDLE, ...rel.split('/'));
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, want.get(rel)!);
  }
  if (tsChanged) writeFileSync(GENERATED, ts);
  // Folders left empty by removed files.
  const prune = (d: string): boolean => {
    if (!isDir(d)) return false;
    const left = readdirSync(d).filter((e) => !prune(join(d, e)));
    if (left.length === 0 && d !== BUNDLE && !OWNED.some((o) => join(BUNDLE, o) === d)) { rmSync(d, { recursive: true }); return true; }
    return false;
  };
  for (const top of OWNED) prune(join(BUNDLE, top));
}

const size = [...want.values()].reduce((n, b) => n + b.length, 0);
const where = relative(process.cwd(), APP).split(sep).join('/') || '.';
console.log(`agent-slack (${where}): ${wholeSkills.size} skills bundled, ${want.size} files, ${(size / 1e6).toFixed(1)} MB`);
const list = (label: string, l: string[]) => { if (l.length) console.log(`  ${label} ${l.length}: ${l.slice(0, 8).join(', ')}${l.length > 8 ? ', …' : ''}`); };
list('new', added); list('changed', changed); list('removed', removed);
if (tsChanged) console.log('  changed: shared/src/opstackTemplates.ts (the templates\' instructions and skills)');
if (!added.length && !changed.length && !removed.length && !tsChanged) console.log('  up to date');
for (const w of warnings) console.log(`  warning: ${w}`);
console.log(dry ? '  (dry run: nothing written)' : added.length + changed.length + removed.length || tsChanged ? '  written; commit them in Agent Slack to release' : '');
