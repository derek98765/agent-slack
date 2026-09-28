import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, isAbsolute, join } from 'node:path';
import YAML from 'yaml';
import type { SkillFolder, SkillInfo } from 'shared';
import { splitFrontmatter } from './agents.ts';

const SKILL_FILE = 'SKILL.md';
const MAX_DESCRIPTION = 400;

/** `~/…` to an absolute path. Skill folders are stored with `~` so they work on both laptops. */
export const expandHome = (p: string, home = homedir()) => (p === '~' ? home : p.startsWith('~/') ? join(home, p.slice(2)) : p);
/** An absolute path under the home folder as `~/…`; anything else as given. */
export const tildify = (p: string, home = homedir()) => (p === home ? '~' : p.startsWith(`${home}/`) ? `~/${p.slice(home.length + 1)}` : p);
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
export function inspectSkillFolder(stored: string, home = homedir()): SkillFolder {
  const dir = expandHome(stored, home);
  if (!isDir(dir)) return { path: stored, skills: [], error: 'Not found on this Mac.' };
  if (existsSync(join(dir, SKILL_FILE))) return { path: stored, skills: [readSkill(dir)], error: null };
  const skills = readdirSync(dir).map((e) => join(dir, e)).filter((p) => isDir(p) && existsSync(join(p, SKILL_FILE))).map(readSkill)
    .sort((a, b) => a.name.localeCompare(b.name));
  return { path: stored, skills, error: skills.length ? null : `No ${SKILL_FILE} in this folder or its subfolders.` };
}

/** Every skill in an agent's picked folders, once each (the first folder wins a name clash). */
export function agentSkills(folders: string[] | null | undefined, home = homedir()): SkillInfo[] {
  const seen = new Set<string>();
  const out: SkillInfo[] = [];
  for (const f of folders ?? []) for (const s of inspectSkillFolder(f, home).skills) if (!seen.has(s.name)) { seen.add(s.name); out.push(s); }
  return out;
}

/** The prompt section that equips the skills. Every engine reads files, so a skill is its SKILL.md, read when it fits. */
export function skillsSection(skills: SkillInfo[]): string[] {
  if (!skills.length) return [];
  return [
    `# Skills`,
    `You are equipped with these skills. Each is a folder with a ${SKILL_FILE} that says when and how to use it.`,
    `When a task matches a skill's description, read its ${SKILL_FILE} before you start and follow it; it may point to other`,
    `files in its folder. Don't read them up front.`,
    ...skills.map((s) => `- ${s.name}: ${s.description.slice(0, MAX_DESCRIPTION) || '(no description)'} (${join(s.path, SKILL_FILE)})`),
    ``,
  ];
}
