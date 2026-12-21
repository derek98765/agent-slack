import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { CODEX_EFFORTS, type CliModel, type CodexEffort } from 'shared';

/** Where Codex keeps its settings, login and model list. */
const codexHome = () => process.env.CODEX_HOME ?? join(homedir(), '.codex');

/** A cached model's `supported_reasoning_levels` (`[{ effort }]`) as the levels the app knows, or none when it lists none. */
const modelEfforts = (levels: unknown): { efforts?: CodexEffort[] } => {
  const listed = Array.isArray(levels) ? levels.map((l) => (l as { effort?: unknown } | null)?.effort) : [];
  const efforts = CODEX_EFFORTS.map((x) => x.id).filter((id) => listed.includes(id));
  return efforts.length ? { efforts } : {};
};

/** The models Codex offers in its picker (the ones it doesn't hide), with their reasoning effort levels, from its local cache. */
export function codexModels(home = codexHome()): CliModel[] {
  try {
    const raw = JSON.parse(readFileSync(join(home, 'models_cache.json'), 'utf8')) as { models?: unknown };
    const list = Array.isArray(raw.models) ? raw.models : Array.isArray(raw) ? raw : [];
    return (list as Record<string, unknown>[])
      .filter((m) => typeof m.slug === 'string' && m.visibility !== 'hide')
      .map((m) => ({ id: m.slug as string, label: typeof m.display_name === 'string' ? m.display_name : (m.slug as string), ...modelEfforts(m.supported_reasoning_levels) }));
  } catch { return []; }
}

