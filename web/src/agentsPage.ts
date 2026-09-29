import { create } from 'zustand';
import { ENGINES, engineStatus, type Agent, type AgentTemplate, type EnginesInfo, type TemplateCategory } from 'shared';

export type AgentSort = 'used' | 'created' | 'az' | 'za';
export const AGENT_SORTS: { id: AgentSort; label: string }[] = [
  { id: 'used', label: 'Last used' },
  { id: 'created', label: 'Last created' },
  { id: 'az', label: 'A–Z' },
  { id: 'za', label: 'Z–A' },
];

/** The chips over the template grid: All, each category, then Teams. */
export type TemplateChip = 'All' | TemplateCategory | 'Teams';

/** What the Agents page shows; kept here so leaving the page and coming back keeps the chip, search and view. */
interface AgentsPageState {
  chip: TemplateChip;
  query: string;
  showAll: boolean;
  sort: AgentSort;
  set: (patch: Partial<Omit<AgentsPageState, 'set'>>) => void;
}

export const useAgentsPage = create<AgentsPageState>((set) => ({
  chip: 'All', query: '', showAll: false, sort: 'used',
  set: (patch) => set(patch),
}));

/** Agents in the chosen order. "Last used" puts the latest reply first; agents that never replied go last, newest
 *  first. Ties fall back to the name. */
export function sortAgents<A extends Pick<Agent, 'id' | 'name' | 'createdAt' | 'admin'>>(agents: readonly A[], sort: AgentSort, lastUsed: Record<string, string>): A[] {
  const byName = (a: A, b: A) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  const newer = (x: string, y: string) => (x < y ? 1 : x > y ? -1 : 0);
  const cmp: Record<AgentSort, (a: A, b: A) => number> = {
    az: byName,
    za: (a, b) => byName(b, a),
    created: (a, b) => newer(a.createdAt, b.createdAt) || byName(a, b),
    used: (a, b) => {
      const ua = lastUsed[a.id] ?? '';
      const ub = lastUsed[b.id] ?? '';
      if (ua || ub) return newer(ua, ub) || byName(a, b);
      return newer(a.createdAt, b.createdAt) || byName(a, b);
    },
  };
  // The admin always comes first, whatever the sort.
  return [...agents].sort((a, b) => Number(!!b.admin) - Number(!!a.admin) || cmp[sort](a, b));
}

/** Whether a template or team matches the search box: every word appears in its name or description. */
export function matchesSearch(item: { name: string; description: string }, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const hay = `${item.name} ${item.description}`.toLowerCase();
  return words.every((w) => hay.includes(w));
}

/** "Frontend: builds UI…" routes well for the PM; cards show the part after the label. */
export const blurb = (d: string) => { const s = d.replace(/^[^:]{1,24}:\s*/, ''); return s.charAt(0).toUpperCase() + s.slice(1); };

/** "sonnet", "Codex", or "Codex (not available)" when this Mac lacks that engine (known once `engines` has loaded). */
export function modelLabel(t: Pick<AgentTemplate, 'engine' | 'model'>, engines: EnginesInfo | null | undefined): string {
  if (t.engine === 'claude') return t.model ?? 'default';
  const name = ENGINES[t.engine].short;
  return engines && !engineStatus(engines, t.engine).available ? `${name} (not available)` : name;
}
