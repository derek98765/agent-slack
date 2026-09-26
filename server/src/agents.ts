import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, watch, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type Database from 'better-sqlite3';
import YAML from 'yaml';
import { AGENT_ENGINES, CODEX_SANDBOXES, REPLY_LENGTHS, type Agent, type AgentEngine, type CodexSandbox, type ReplyLength } from 'shared';

/** An agent is a file: data/agents/<id>/AGENT.md with YAML frontmatter for the settings and the persona as the body. */
export const AGENT_FILE = 'AGENT.md';

export type NewAgent = Partial<Omit<Agent, 'id' | 'createdAt' | 'updatedAt' | 'slug'>> & { name: string };
export type AgentPatch = Partial<Omit<Agent, 'id' | 'createdAt' | 'updatedAt' | 'slug'>>;

export const DEFAULT_ASK_PATTERNS = ['Bash(rm *)', 'Bash(git push *)'];
export const DEFAULT_SANDBOX: CodexSandbox = 'workspace-write';
const now = () => new Date().toISOString();

export const slugify = (s: string) =>
  s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'agent';

export function splitFrontmatter(text: string): { front: string; body: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)([\s\S]*)$/.exec(text);
  if (!m) throw new Error('missing YAML frontmatter (--- ... ---)');
  return { front: m[1], body: m[2] };
}

const strList = (v: unknown, fallback: string[]): string[] => {
  if (v === undefined || v === null) return fallback;
  if (Array.isArray(v) && v.every((x) => typeof x === 'string')) return v;
  if (typeof v === 'string') return v.split(',').map((s) => s.trim()).filter(Boolean);
  throw new Error('expected a list of strings');
};
/** A scalar as text; a list or map in a hand-edited file counts as blank rather than "[object Object]". */
const optStr = (v: unknown): string | null =>
  typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' ? (String(v) === '' ? null : String(v)) : null;

export const MAX_LANGUAGE = 60;
export const MAX_TONE = 300;
/** Trims each line and drops runs of blank lines (a custom tone may be several lines). */
export const tidyLines = (s: string) => s.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
/** A hand-edited value past its limit is cut, as the API would have refused it. */
const clip = (v: string | null, max: number) => (v === null ? null : v.slice(0, max));

/** Parses one AGENT.md. Throws with a readable message when the file can't be an agent.
 *  Pre-stage-9 keys (workingDir, isolation, repoPath, branch) are ignored: where an agent runs is now decided per
 *  conversation by its workspace. They are dropped from the file on the next save. */
export function parseAgentFile(id: string, text: string): Agent {
  const { front, body } = splitFrontmatter(text);
  const f = (YAML.parse(front) ?? {}) as Record<string, unknown>;
  if (typeof f.name !== 'string' || !f.name.trim()) throw new Error('frontmatter needs a name');
  const budget = f.maxBudgetUsd;
  if (budget !== undefined && budget !== null && typeof budget !== 'number') throw new Error('maxBudgetUsd must be a number');
  const replyLength = f.replyLength ?? 'medium';
  if (!REPLY_LENGTHS.includes(replyLength as ReplyLength)) throw new Error(`replyLength must be one of ${REPLY_LENGTHS.join(', ')}`);
  const engine = f.engine ?? 'claude';
  if (!AGENT_ENGINES.includes(engine as AgentEngine)) throw new Error(`engine must be one of ${AGENT_ENGINES.join(', ')}`);
  const sandbox = f.sandbox ?? DEFAULT_SANDBOX;
  if (!CODEX_SANDBOXES.some((x) => x.id === sandbox)) throw new Error(`sandbox must be one of ${CODEX_SANDBOXES.map((x) => x.id).join(', ')}`);
  const created = optStr(f.createdAt) ?? now();
  return {
    id,
    name: f.name.trim(),
    slug: slugify(f.name),
    avatar: optStr(f.avatar) ?? '',
    description: optStr(f.description) ?? '',
    persona: body.replace(/^\r?\n/, '').replace(/\s+$/, ''),
    language: clip(optStr(f.language), MAX_LANGUAGE),
    replyLength: replyLength as ReplyLength,
    tone: clip(optStr(f.tone), MAX_TONE),
    engine: engine as AgentEngine,
    model: optStr(f.model),
    sandbox: sandbox as CodexSandbox,
    networkAccess: f.networkAccess === true,
    mindId: optStr(f.mindId),
    disallowedTools: strList(f.disallowedTools, []),
    askPatterns: strList(f.askPatterns, DEFAULT_ASK_PATTERNS),
    alwaysAllow: strList(f.alwaysAllow, []),
    maxBudgetUsd: budget === undefined ? null : (budget as number | null),
    createdAt: created,
    updatedAt: optStr(f.updatedAt) ?? created,
  };
}

export function serializeAgent(a: Agent): string {
  const front = {
    name: a.name, description: a.description, avatar: a.avatar,
    language: a.language, replyLength: a.replyLength, tone: a.tone, engine: a.engine, model: a.model,
    // Codex-only settings are written only for Codex agents, so Claude agents' files stay as they were.
    ...(a.engine === 'codex' ? { sandbox: a.sandbox, networkAccess: a.networkAccess } : {}),
    ...(a.engine === 'minds' ? { mindId: a.mindId } : {}),
    askPatterns: a.askPatterns, disallowedTools: a.disallowedTools,
    alwaysAllow: a.alwaysAllow, maxBudgetUsd: a.maxBudgetUsd, createdAt: a.createdAt, updatedAt: a.updatedAt,
  };
  return `---\n${YAML.stringify(front)}---\n${a.persona}${a.persona ? '\n' : ''}`;
}

/** What this process last wrote to each AGENT.md, so a guard can tell the app's own edits from an agent's. */
const appWrites = new Map<string, string>();
export const writtenByApp = (path: string, text: string) => appWrites.get(path) === text;

export class AgentStore {
  /** Parsed files keyed by id, reused while the file's mtime and size are unchanged (a stat instead of a YAML parse). */
  private cache = new Map<string, { mtimeMs: number; size: number; agent: Agent }>();

  constructor(readonly dir: string) {
    mkdirSync(dir, { recursive: true });
  }

  /** Calls `onChange` (debounced) when an AGENT.md changes on disk other than by this app: a hand edit, or an agent
   *  editing its own file. Returns a function that stops watching. */
  watch(onChange: () => void, debounceMs = 300): () => void {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let watcher: ReturnType<typeof watch>;
    try {
      watcher = watch(this.dir, { recursive: true }, (_event, file) => {
        if (!file || !String(file).endsWith(AGENT_FILE)) return;
        const p = join(this.dir, String(file));
        const text = existsSync(p) ? readFileSync(p, 'utf8') : null;
        if (text !== null && writtenByApp(p, text)) return; // the app's own save already announced itself
        clearTimeout(timer);
        timer = setTimeout(onChange, debounceMs);
      });
    } catch (e) {
      console.error(`not watching ${this.dir}: ${e instanceof Error ? e.message : String(e)}`);
      return () => {};
    }
    watcher.on('error', () => { /* the folder went away; nothing more to watch */ });
    return () => { clearTimeout(timer); watcher.close(); };
  }

  path(id: string): string { return join(this.dir, id, AGENT_FILE); }

  create(input: NewAgent): Agent {
    const ts = now();
    const agent: Agent = {
      id: randomUUID(), name: input.name, slug: slugify(input.name), avatar: input.avatar ?? '',
      description: input.description ?? '', persona: input.persona ?? '', language: input.language ?? null,
      replyLength: input.replyLength ?? 'medium', tone: input.tone ?? null, engine: input.engine ?? 'claude', model: input.model ?? null,
      sandbox: input.sandbox ?? DEFAULT_SANDBOX, networkAccess: input.networkAccess ?? false, mindId: input.mindId ?? null,
      disallowedTools: input.disallowedTools ?? [], askPatterns: input.askPatterns ?? DEFAULT_ASK_PATTERNS,
      alwaysAllow: input.alwaysAllow ?? [], maxBudgetUsd: input.maxBudgetUsd ?? null, createdAt: ts, updatedAt: ts,
    };
    this.put(agent);
    return agent;
  }

  /** Writes the file as given (id and timestamps included). Used by create/update and by the migration. */
  put(agent: Agent): void {
    mkdirSync(join(this.dir, agent.id), { recursive: true });
    const text = serializeAgent(agent);
    writeFileSync(this.path(agent.id), text);
    appWrites.set(this.path(agent.id), text);
    this.cache.delete(agent.id);
  }

  /** Always reads the disk, so edits made outside the app count on the next call. A broken file reads as no agent. */
  get(id: string): Agent | null {
    const p = this.path(id);
    let st;
    try { st = statSync(p); } catch { this.cache.delete(id); return null; }
    const hit = this.cache.get(id);
    if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return structuredClone(hit.agent);
    try {
      const agent = parseAgentFile(id, readFileSync(p, 'utf8'));
      this.cache.set(id, { mtimeMs: st.mtimeMs, size: st.size, agent });
      return structuredClone(agent);
    } catch (e) { this.cache.delete(id); console.error(`skipping ${p}: ${e instanceof Error ? e.message : String(e)}`); return null; }
  }

  list(): Agent[] {
    const out: Agent[] = [];
    for (const entry of readdirSync(this.dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const a = this.get(entry.name);
      if (a) out.push(a);
    }
    return out.sort((x, y) => x.createdAt.localeCompare(y.createdAt) || x.name.localeCompare(y.name));
  }

  /** Read-modify-write of only the given keys, so two writers touching different fields don't clobber each other. */
  update(id: string, patch: AgentPatch): Agent | null {
    const cur = this.get(id);
    if (!cur) return null;
    const next: Agent = { ...cur, updatedAt: now() };
    for (const [k, v] of Object.entries(patch)) if (v !== undefined) (next as unknown as Record<string, unknown>)[k] = v;
    next.slug = slugify(next.name);
    this.put(next);
    return next;
  }

  /** The `workingDir` values agents had before stage 9, read raw from the files. Only the workspace migration needs them. */
  legacyWorkingDirs(): string[] {
    const out: string[] = [];
    for (const entry of readdirSync(this.dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const p = this.path(entry.name);
      if (!existsSync(p)) continue;
      try {
        const f = (YAML.parse(splitFrontmatter(readFileSync(p, 'utf8')).front) ?? {}) as Record<string, unknown>;
        // A worktree agent's workingDir was its worktree; the repo it came from is the folder that matters.
        const dir = f.isolation === 'worktree' && typeof f.repoPath === 'string' ? f.repoPath : f.workingDir;
        if (typeof dir === 'string' && dir) out.push(dir);
      } catch { /* not an agent file */ }
    }
    return out;
  }

  /** Removes AGENT.md only; MEMORY.md and anything else in the folder stay on disk. */
  delete(id: string): void {
    const p = this.path(id);
    if (existsSync(p)) unlinkSync(p);
    this.cache.delete(id);
  }
}

/** One-time move of the pre-stage-6 `agents` table into files. Rows whose file already exists are left alone. Returns rows written. */
export function migrateAgentsTable(sql: Database.Database, store: AgentStore): number {
  const has = sql.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'agents'").get();
  if (!has) return 0;
  type Row = {
    id: string; name: string; avatar: string; persona: string; model: string | null; working_dir: string;
    isolation: 'dir' | 'worktree'; repo_path: string | null; branch: string | null; disallowed_tools: string;
    ask_patterns: string; always_allow: string; max_budget_usd: number | null; created_at: string; updated_at: string;
  };
  let written = 0;
  for (const r of sql.prepare('SELECT * FROM agents').all() as Row[]) {
    if (existsSync(store.path(r.id))) continue;
    store.put({
      id: r.id, name: r.name, slug: slugify(r.name), avatar: r.avatar, description: '', persona: r.persona,
      language: null, replyLength: 'medium', tone: null, engine: 'claude', model: r.model, sandbox: DEFAULT_SANDBOX, networkAccess: false, mindId: null,
      disallowedTools: JSON.parse(r.disallowed_tools), askPatterns: JSON.parse(r.ask_patterns),
      alwaysAllow: JSON.parse(r.always_allow), maxBudgetUsd: r.max_budget_usd, createdAt: r.created_at, updatedAt: r.updated_at,
    });
    written += 1;
  }
  sql.exec('DROP TABLE agents');
  return written;
}
