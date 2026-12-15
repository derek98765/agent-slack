import { existsSync, readFileSync } from 'node:fs';
import { basename, join, resolve, sep } from 'node:path';
import YAML from 'yaml';
import { parse as parseToml } from 'smol-toml';
import { CODEX_SANDBOXES, ENGINES, isCodexEffort, PORTRAIT_AVATAR, type Agent, type CodexSandbox } from 'shared';
import { DEFAULT_ASK_PATTERNS, slugify, splitFrontmatter, type NewAgent } from './agents.ts';
import type { Db } from './db.ts';
import { parseAgentFront } from './frontmatter.ts';
import { agentFiles, linkTarget, readSource } from './linked.ts';
import { expandHome } from './paths.ts';

/** Where imported agent files come from: Claude Code subagents (~/.claude/agents/*.md), Codex custom agents
 *  (~/.codex/agents/*.toml), or Gemini CLI and Grok CLI agents (~/.gemini/agents/*.md, ~/.grok/agents/*.md). */
export type ImportSource = 'claude' | 'codex' | 'gemini' | 'grok';
export const IMPORT_SOURCES: readonly ImportSource[] = ['claude', 'codex', 'gemini', 'grok'];
const EXT: Record<ImportSource, string> = { claude: '.md', codex: '.toml', gemini: '.md', grok: '.md' };

/** An agent file as the import tab shows it. `source`: the repo file it will be linked to (stage 41); without one it is copied. */
export interface ImportCandidate { file: string; name: string; description: string; model: string | null; imported: boolean; source?: string }

export type SubagentMapping = NewAgent & {
  name: string; description: string; persona: string; model: string | null; disallowedTools: string[]; askPatterns: string[];
};

export class ImportError extends Error {}

const strList = (v: unknown): string[] => {
  if (Array.isArray(v)) return v.filter((x): x is string => typeof x === 'string');
  if (typeof v === 'string') return v.split(',').map((s) => s.trim()).filter(Boolean);
  return [];
};

/** Maps subagent frontmatter onto ours. `tools` (an allowlist) and `skills` have no counterpart and are dropped;
 *  a file with no frontmatter is taken as a plain persona. */
export function mapSubagent(text: string, fallbackName: string): SubagentMapping {
  let front: Record<string, unknown> = {};
  let body = text;
  try {
    const s = splitFrontmatter(text);
    front = parseAgentFront(s.front);
    body = s.body;
  } catch { /* plain markdown */ }
  const name = typeof front.name === 'string' && front.name.trim() ? front.name.trim() : fallbackName;
  const description = typeof front.description === 'string' ? front.description.trim() : '';
  const model = typeof front.model === 'string' && front.model.trim() && front.model.trim() !== 'inherit' ? front.model.trim() : null;
  return { name, description, persona: body.trim() || description, model, disallowedTools: strList(front.disallowedTools), askPatterns: DEFAULT_ASK_PATTERNS };
}

/** Maps a Codex custom agent file: `name`, `description`, `developer_instructions` (the persona), and optionally
 *  `model`, `model_reasoning_effort` (a level the app doesn't offer is dropped) and `sandbox_mode`. Other config.toml
 *  keys (MCP servers, skills) are dropped. A file that isn't valid TOML is refused. */
export function mapCodexAgent(text: string, fallbackName: string): SubagentMapping {
  let t: Record<string, unknown>;
  try { t = parseToml(text) as Record<string, unknown>; } catch (e) { throw new ImportError(`not a valid Codex agent file: ${e instanceof Error ? e.message : String(e)}`); }
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const name = str(t.name) || fallbackName;
  const description = str(t.description);
  const sandbox = CODEX_SANDBOXES.find((x) => x.id === t.sandbox_mode)?.id as CodexSandbox | undefined;
  return {
    name, description, persona: str(t.developer_instructions) || description, model: str(t.model) || null,
    ...(isCodexEffort(t.model_reasoning_effort) ? { reasoningEffort: t.model_reasoning_effort } : {}),
    engine: 'codex', sandbox: sandbox ?? 'workspace-write', disallowedTools: [], askPatterns: [],
  };
}

/** Maps a Gemini CLI or Grok CLI agent file. Both are Markdown with Claude-style frontmatter (Gemini's `name` is a
 *  slug; its `display_name` is the name people see). The agent runs on that CLI in its workspace-write sandbox. */
export function mapCliAgent(engine: 'gemini' | 'grok', text: string, fallbackName: string): SubagentMapping {
  const m = mapSubagent(text, fallbackName);
  let display: unknown;
  try { display = (YAML.parse(splitFrontmatter(text).front) as Record<string, unknown> | null)?.display_name; } catch { /* no frontmatter */ }
  return { ...m, name: typeof display === 'string' && display.trim() ? display.trim() : m.name, engine, sandbox: 'workspace-write', disallowedTools: [], askPatterns: [] };
}

const mapFile = (source: ImportSource, text: string, fallbackName: string) =>
  (source === 'codex' ? mapCodexAgent(text, fallbackName)
    : source === 'gemini' || source === 'grok' ? mapCliAgent(source, text, fallbackName) : mapSubagent(text, fallbackName));

/** An import entry as a new agent. A file in an agent repo (opstack) becomes a linked agent: its instructions, skills and
 *  tool limits stay in the repo, and only the model and engine are set here. Any other file is copied. */
function mapEntry(dir: string, file: string, source: ImportSource): SubagentMapping {
  const mapped = mapFile(source, readFileSync(join(dir, file), 'utf8'), basename(file, EXT[source]));
  const target = source === 'claude' || source === 'codex' ? linkTarget(dir, file) : null;
  if (!target) return mapped;
  const s = readSource(expandHome(target));
  return {
    ...mapped, name: s.name, description: s.description, persona: '', source: target, disallowedTools: [],
    ...(s.wantsChrome && ENGINES[mapped.engine ?? 'claude'].chrome ? { useChrome: true } : {}),
  };
}

/** Same agent for @mentions: equal names ignoring case, or equal slugs ("Code Reviewer" and "code-reviewer"). */
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase() || slugify(a) === slugify(b);

/** The agent files in `dir` and its subfolders (README.md aside). A file that can't be read is left out. */
export function listCandidates(dir: string, existing: Agent[], source: ImportSource = 'claude'): ImportCandidate[] {
  if (!existsSync(dir)) return [];
  return agentFiles(dir, EXT[source]).flatMap((file) => {
    try {
      const m = mapEntry(dir, file, source);
      const imported = existing.some((a) => sameName(a.name, m.name) || (!!m.source && a.source === m.source));
      return [{ file, name: m.name, description: m.description, model: m.model, imported, ...(m.source ? { source: m.source } : {}) }];
    } catch { return []; }
  });
}

/** Creates an agent (plus its direct chat) per file. Names that already exist are skipped. Paths outside `dir` are refused. */
export async function importAgents(db: Db, dir: string, files: string[], source: ImportSource = 'claude'): Promise<{ created: Agent[]; skipped: string[] }> {
  const ext = EXT[source];
  const root = resolve(dir);
  const created: Agent[] = [];
  const skipped: string[] = [];
  for (const file of files) {
    const p = resolve(root, file);
    if (!p.startsWith(root + sep) || !p.endsWith(ext)) throw new ImportError(`not an agent file in the import folder: ${file}`);
    if (!existsSync(p)) { skipped.push(file); continue; }
    const fields = mapEntry(root, file, source);
    if (db.listAgents().some((a) => sameName(a.name, fields.name) || (!!fields.source && a.source === fields.source))) { skipped.push(file); continue; }
    // No portrait picked: the avatar is a crop of the faceless "none" figure until the user picks one.
    const agent = db.createAgent({ ...fields, avatar: PORTRAIT_AVATAR, portrait: null });
    const conv = await db.createConversation({ kind: 'direct', title: agent.name });
    await db.addMember(conv.id, agent.id);
    created.push(agent);
  }
  return { created, skipped };
}
