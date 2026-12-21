import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve, sep } from 'node:path';
import type { Agent, LinkedAgent } from 'shared';
import { parseAgentFront, splitFrontmatter } from './frontmatter.ts';
import { expandHome, tildify } from './paths.ts';

/** Linked agents (stage 41): an agent whose instructions live in an agent repo such as opstack, read live from there.
 *  AGENT.md keeps the app's settings and `source: ~/Projects/opstack/agents/<name>.md`. Its memory is the repo's
 *  `agent-memory/<name>/`, which Claude Code and Codex use too. Agents made in the app never touch any of this. */

/** The file that marks a repo whose agents are linked instead of copied. */
const MARKER = join('agent-memory', 'README.md');

/** A stored source: a `.md` file, `~/…` or absolute, one line. */
export const isSourcePath = (v: unknown): v is string =>
  typeof v === 'string' && v.length <= 1000 && /^(~\/|\/)[^\n\r]+\.md$/.test(v) && !v.split('/').includes('..');

/** The agent repo a file belongs to: the nearest folder above it with agent-memory/README.md, or null. */
export function agentRepoOf(path: string): string | null {
  for (let dir = dirname(resolve(path)); ; dir = dirname(dir)) {
    if (existsSync(join(dir, MARKER))) return dir;
    if (dir === dirname(dir)) return null;
  }
}

/** A frontmatter list: a YAML list or a comma-separated line. */
export const strList = (v: unknown): string[] => {
  if (Array.isArray(v)) return v.filter((x): x is string => typeof x === 'string').map((s) => s.trim()).filter(Boolean);
  return typeof v === 'string' ? v.split(',').map((s) => s.trim()).filter(Boolean) : [];
};
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/** Every skill an agent file names: `skills` (preloaded in Claude Code) and then `on_demand_skills` (loaded there only
 *  when a task needs them), once each. The app reads each skill's SKILL.md when it fits, so it treats both alike. */
export const skillNames = (f: Record<string, unknown>): string[] => [...new Set([...strList(f.skills), ...strList(f.on_demand_skills)])];

/** Whether an agent file counts on the user's Chrome: it names the Chrome skill, or its instructions mention Chrome.
 *  The Chrome skill isn't a folder: it turns on Chrome instead. */
export const CHROME_SKILL = 'anthropic-skills:chrome-browser';
export const wantsChrome = (skillNames: readonly string[], body: string): boolean => skillNames.includes(CHROME_SKILL) || /\bChrome\b/.test(body);

export interface SourceFile {
  name: string; description: string; persona: string; model: string | null; codexModel: string | null;
  /** Skill folders on this Mac (`~/.claude/skills/<name>`); ones that aren't there are left out. */
  skills: string[]; disallowedTools: string[];
  /** The file's `tools` allowlist, or null when it has none. */
  tools: string[] | null;
  /** The instructions or skills count on the user's Chrome. */
  wantsChrome: boolean;
}

/** Reads an agent file of the repo. Throws when it can't be read or has no frontmatter. */
export function readSource(path: string, home = homedir()): SourceFile {
  const { front, body } = splitFrontmatter(readFileSync(path, 'utf8'));
  const f = parseAgentFront(front);
  const names = skillNames(f);
  const tools = f.tools === undefined || f.tools === null ? null : strList(f.tools);
  const model = text(f.model);
  return {
    name: text(f.name) || basename(path, '.md'), description: text(f.description).replace(/\s+/g, ' '), persona: body.trim(),
    model: model && model !== 'inherit' ? model : null, codexModel: text(f.codex_model) || null,
    skills: names.filter((n) => /^[\w.-]+$/.test(n) && existsSync(join(home, '.claude', 'skills', n, 'SKILL.md'))).map((n) => `~/.claude/skills/${n}`),
    disallowedTools: strList(f.disallowedTools), tools,
    wantsChrome: wantsChrome(names, body),
  };
}

/** Changes whenever the source file does, so a cached agent is reread. */
export function sourceStamp(source: string): string {
  try { const st = statSync(expandHome(source)); return `${st.mtimeMs}:${st.size}`; } catch { return 'missing'; }
}

/** The agent with what its source file says now. A file that is missing or broken leaves the agent in the list, with the
 *  reason in `linked.error`; its turns are refused until it is back. */
export function withSource(agent: Agent): Agent {
  if (!agent.source) return agent;
  const path = expandHome(agent.source);
  const none: LinkedAgent = { skills: [], disallowedTools: [], tools: null, error: null };
  try {
    const s = readSource(path);
    return { ...agent, description: s.description, persona: s.persona, linked: { skills: s.skills, disallowedTools: s.disallowedTools, tools: s.tools, error: null } };
  } catch (e) {
    const reason = existsSync(path) ? `${agent.source} can't be read: ${e instanceof Error ? e.message : String(e)}`
      : `${agent.source} is not on this Mac. Pull the repo it is in (or restore the file), then try again.`;
    return { ...agent, description: '', persona: '', linked: { ...none, error: reason } };
  }
}

/** The agent's memory folder: the repo's agent-memory/<file name>/ when linked, else its own folder in the app's data. */
export function memoryDirOf(agentsDir: string, agent: Pick<Agent, 'id' | 'source'>): string {
  const source = agent.source ? expandHome(agent.source) : null;
  const repo = source ? agentRepoOf(source) : null;
  return repo ? join(repo, 'agent-memory', basename(source!, '.md')) : join(agentsDir, agent.id);
}

/** Makes the notes folder with an empty MEMORY.md when it has none. Claude's Write tool creates a missing file without
 *  reading it first, so two turns of one agent in different channels (stage 49 lanes) could both create it and the second
 *  would drop the first one's line. With the file there, both read before they write, and the notes lock makes the
 *  second one see the first one's change (notesLock.ts). */
export function ensureMemoryDir(agentsDir: string, agent: Pick<Agent, 'id' | 'source'>): string {
  const dir = memoryDirOf(agentsDir, agent);
  mkdirSync(dir, { recursive: true });
  createEmptyFile(join(dir, 'MEMORY.md'));
  return dir;
}

/** Creates an empty file, leaving one that is already there alone. */
export function createEmptyFile(path: string): void {
  try { writeFileSync(path, '', { flag: 'wx' }); } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e; }
}

/** The path with links resolved, for a file that may not exist yet (its folder is resolved instead). */
export const real = (p: string): string => {
  try { return realpathSync(p); } catch { /* not there (yet): resolve its folder */ }
  const dir = dirname(p);
  return dir === p ? p : join(real(dir), basename(p));
};

/** True when a path is one of the agent repo's agent or skill markdown files, however it is reached (~/.claude/agents
 *  and ~/.claude/skills are links into the repo). Those change only with the user's approval. */
export function isRepoGuidance(source: string, path: string, cwd?: string): boolean {
  const repo = agentRepoOf(expandHome(source));
  if (!repo || !path.endsWith('.md')) return false;
  const file = real(resolve(cwd ?? '/', expandHome(path)));
  return ['agents', 'skills'].some((d) => file.startsWith(real(join(repo, d)) + sep));
}

/** Every `.md` agent file under a folder, as paths relative to it, subfolders (and links to folders) included.
 *  README.md is documentation, not an agent. */
export function agentFiles(dir: string, ext: string, depth = 3): string[] {
  const out: string[] = [];
  const walk = (d: string, rel: string, left: number) => {
    for (const name of readdirSync(d)) {
      if (name.startsWith('.')) continue;
      const full = join(d, name);
      let st;
      try { st = statSync(full); } catch { continue; }
      if (st.isDirectory()) { if (left > 0) walk(full, join(rel, name), left - 1); }
      else if (name.endsWith(ext) && name.toLowerCase() !== 'readme.md') out.push(join(rel, name));
    }
  };
  walk(dir, '', depth);
  return out.sort();
}

/** The repo file an import entry links to, as `~/…`, or null when its folder isn't an agent repo (it is copied then).
 *  A Codex `.toml` adapter links to the `.md` with the same name: that is where its instructions are. */
export function linkTarget(dir: string, file: string): string | null {
  let base: string;
  try { base = realpathSync(dir); } catch { return null; }
  const path = join(base, file);
  const repo = agentRepoOf(path);
  if (!repo) return null;
  if (path.endsWith('.md')) return tildify(path);
  const agents = join(repo, 'agents');
  const want = `${basename(file).replace(/\.[^.]+$/, '')}.md`;
  const hit = existsSync(agents) ? agentFiles(agents, '.md').find((f) => basename(f) === want) : undefined;
  return hit ? tildify(join(agents, hit)) : null;
}
