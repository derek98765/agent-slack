import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import type { SkillFolder, SkillInfo } from 'shared';
import { splitFrontmatter } from './frontmatter.ts';
import { expandHome, tildify } from './paths.ts';

const SKILL_FILE = 'SKILL.md';
const MAX_DESCRIPTION = 400;

export { expandHome, tildify };

/** The skills that come with Agent Slack (stage 51): bundled/skills, copied from opstack by `npm run bundle-opstack`.
 *  In their files and in the template agents' instructions, `<bundle>` stands for this folder. */
export const BUNDLE_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'bundled');
/** A global skill: the form templates store, so it works on both laptops. */
const GLOBAL_SKILL = /^~\/\.claude\/skills\/([\w.-]+)\/?$/;

/** Where a stored skill folder is on this Mac. `~/.claude/skills/<name>` is the user's own skill when they have it, and
 *  else the copy bundled with Agent Slack (`bundled: true`); any other folder is itself. */
export function resolveSkillDir(stored: string, home = homedir(), bundleDir = BUNDLE_DIR): { dir: string; bundled: boolean } {
  const dir = expandHome(stored, home);
  const name = GLOBAL_SKILL.exec(stored)?.[1];
  if (!name || existsSync(join(dir, SKILL_FILE))) return { dir, bundled: false };
  const copy = join(bundleDir, 'skills', name);
  return existsSync(join(copy, SKILL_FILE)) ? { dir: copy, bundled: true } : { dir, bundled: false };
}

/** Whether a folder is inside Agent Slack's bundle. */
export const inBundle = (dir: string, bundleDir = BUNDLE_DIR): boolean => dir === bundleDir || dir.startsWith(bundleDir + sep);

/** The folders an agent's turn may read without asking: each skill folder, and the whole bundle when a bundled skill is
 *  used (its files point to their siblings there, such as conventions.md). */
export function skillReadDirs(stored: readonly string[], home = homedir(), bundleDir = BUNDLE_DIR): string[] {
  const dirs = stored.map((s) => resolveSkillDir(s, home, bundleDir).dir);
  const bundled = dirs.some((d) => inBundle(d, bundleDir));
  return [...new Set([...dirs.filter((d) => !inBundle(d, bundleDir)), ...(bundled ? [bundleDir] : [])])];
}
/** A stored skill folder: `~/…` or absolute, one line. */
export const isSkillPath = (p: unknown): p is string =>
  typeof p === 'string' && p.length > 0 && p.length <= 1000 && !/[\n\r]/.test(p) && (isAbsolute(p) || p === '~' || p.startsWith('~/'));

const isDir = (p: string) => { try { return statSync(p).isDirectory(); } catch { return false; } };

/** One skill folder's name (the folder's, as Claude Code names it) and the description from its SKILL.md frontmatter. */
function readSkill(dir: string): SkillInfo {
  let description = '';
  try {
    const f = (YAML.parse(splitFrontmatter(readFileSync(join(dir, SKILL_FILE), 'utf8')).front) ?? {}) as Record<string, unknown>;
    if (typeof f.description === 'string') description = f.description.replace(/\s+/g, ' ').trim();
  } catch { /* a SKILL.md without frontmatter is still a skill */ }
  return { name: basename(dir), description, path: dir };
}

/** What a picked folder holds: itself when it has a SKILL.md, else each subfolder that has one (a folder of skills,
 *  like ~/.claude/skills). `error` when it holds neither. */
export function inspectSkillFolder(stored: string, home = homedir(), bundleDir = BUNDLE_DIR): SkillFolder {
  const { dir, bundled } = resolveSkillDir(stored, home, bundleDir);
  if (!isDir(dir)) return { path: stored, skills: [], error: 'Not found on this Mac.', bundled };
  if (existsSync(join(dir, SKILL_FILE))) return { path: stored, skills: [readSkill(dir)], error: null, bundled };
  const skills = readdirSync(dir).map((e) => join(dir, e)).filter((p) => isDir(p) && existsSync(join(p, SKILL_FILE))).map(readSkill)
    .sort((a, b) => a.name.localeCompare(b.name));
  return { path: stored, skills, error: skills.length ? null : `No ${SKILL_FILE} in this folder or its subfolders.`, bundled };
}

/** Every skill in an agent's picked folders, once each (the first folder wins a name clash). */
export function agentSkills(folders: string[] | null | undefined, home = homedir(), bundleDir = BUNDLE_DIR): SkillInfo[] {
  const seen = new Set<string>();
  const out: SkillInfo[] = [];
  for (const f of folders ?? []) for (const s of inspectSkillFolder(f, home, bundleDir).skills) if (!seen.has(s.name)) { seen.add(s.name); out.push(s); }
  return out;
}

/** The prompt section that equips the skills. Every engine reads files, so a skill is its SKILL.md, read when it fits.
 *  `persona`: the agent's instructions, which may name bundled files too (the template agents'). */
export function skillsSection(skills: SkillInfo[], persona = '', bundleDir = BUNDLE_DIR): string[] {
  // The user's own copy comes first (stage 51): a `<bundle>/…` path is read from ~/.claude when that file is there.
  const bundle = skills.some((s) => inBundle(s.path, bundleDir)) || persona.includes('<bundle>')
    ? [`\`<bundle>\` in your persona and in skill files means ${bundleDir}, the skills that come with this app.`,
      `Your own copy comes first: for \`<bundle>/skills/…\` and \`<bundle>/references/…\`, read \`~/.claude/skills/…\` or`,
      `\`~/.claude/references/…\` (the same path after it) when that file exists, and the \`<bundle>\` file only when it doesn't.`, ``] : [];
  if (!skills.length) return bundle.length ? [`# Skills`, ...bundle] : [];
  return [
    `# Skills`,
    `You are equipped with these skills. Each is a folder with a ${SKILL_FILE} that says when and how to use it.`,
    `When a task matches a skill's description, read its ${SKILL_FILE} before you start and follow it; it may point to other`,
    `files in its folder. Don't read them up front.`,
    ...skills.map((s) => `- ${s.name}: ${s.description.slice(0, MAX_DESCRIPTION) || '(no description)'} (${join(s.path, SKILL_FILE)})`),
    ...(bundle.length ? [``, ...bundle] : [``]),
  ];
}
