import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join, resolve, sep } from 'node:path';
import YAML from 'yaml';
import type { Agent } from 'shared';
import { DEFAULT_ASK_PATTERNS, slugify, splitFrontmatter, type NewAgent } from './agents.ts';
import type { Db } from './db.ts';

/** A Claude Code subagent file (~/.claude/agents/*.md) as the import dialog shows it. */
export interface ImportCandidate { file: string; name: string; description: string; model: string | null; imported: boolean }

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
    front = (YAML.parse(s.front) ?? {}) as Record<string, unknown>;
    body = s.body;
  } catch { /* plain markdown */ }
  const name = typeof front.name === 'string' && front.name.trim() ? front.name.trim() : fallbackName;
  const description = typeof front.description === 'string' ? front.description.trim() : '';
  const model = typeof front.model === 'string' && front.model.trim() && front.model.trim() !== 'inherit' ? front.model.trim() : null;
  return { name, description, persona: body.trim() || description, model, disallowedTools: strList(front.disallowedTools), askPatterns: DEFAULT_ASK_PATTERNS };
}

/** Same agent for @mentions: equal names ignoring case, or equal slugs ("Code Reviewer" and "code-reviewer"). */
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase() || slugify(a) === slugify(b);

export function listCandidates(dir: string, existing: Agent[]): ImportCandidate[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith('.md')).sort().map((file) => {
    const m = mapSubagent(readFileSync(join(dir, file), 'utf8'), basename(file, '.md'));
    return { file, name: m.name, description: m.description, model: m.model, imported: existing.some((a) => sameName(a.name, m.name)) };
  });
}

/** Creates an agent (plus its direct chat) per file. Names that already exist are skipped. Paths outside `dir` are refused. */
export async function importAgents(db: Db, dir: string, files: string[]): Promise<{ created: Agent[]; skipped: string[] }> {
  const root = resolve(dir);
  const created: Agent[] = [];
  const skipped: string[] = [];
  for (const file of files) {
    const p = resolve(root, file);
    if (!p.startsWith(root + sep) || !p.endsWith('.md')) throw new ImportError(`not an agent file in the import folder: ${file}`);
    if (!existsSync(p)) { skipped.push(file); continue; }
    const fields = mapSubagent(readFileSync(p, 'utf8'), basename(file, '.md'));
    if (db.listAgents().some((a) => sameName(a.name, fields.name))) { skipped.push(file); continue; }
    const agent = db.createAgent(fields);
    const conv = await db.createConversation({ kind: 'direct', title: agent.name });
    await db.addMember(conv.id, agent.id);
    created.push(agent);
  }
  return { created, skipped };
}
