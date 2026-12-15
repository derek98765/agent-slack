import { create } from 'zustand';
import { ENGINES, engineStatus, type Agent, type AgentTemplate, type EnginesInfo, type Task } from 'shared';
import type { AgentState } from './agentStatus.ts';

export type AgentSort = 'used' | 'created' | 'az' | 'za';
export const AGENT_SORTS: { id: AgentSort; label: string }[] = [
  { id: 'used', label: 'Last used' },
  { id: 'created', label: 'Last created' },
  { id: 'az', label: 'A–Z' },
  { id: 'za', label: 'Z–A' },
];

/** The status chips over the agent grid. */
export type StatusFilter = 'all' | AgentState;
export const STATUS_FILTERS: { id: StatusFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'working', label: 'Working' },
  { id: 'idle', label: 'Available' },
  { id: 'vacation', label: 'Not available' },
];

/** What the Agents page shows; kept here so leaving the page and coming back keeps the search, chip and sort. */
interface AgentsPageState {
  query: string;
  status: StatusFilter;
  sort: AgentSort;
  set: (patch: Partial<Omit<AgentsPageState, 'set'>>) => void;
}

export const useAgentsPage = create<AgentsPageState>((set) => ({
  query: '', status: 'all', sort: 'used',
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

/** The order to show, keeping the one already on screen: cards never move while you look (a reply coming in doesn't
 *  re-sort "Last used"). Agents that left are dropped; a new one goes in at its place in `sorted`. Without an order on
 *  screen yet, `sorted` as it is. */
export function keepOrder(shown: readonly string[] | null, sorted: readonly string[]): string[] {
  if (!shown) return [...sorted];
  const present = new Set(sorted);
  const out = shown.filter((id) => present.has(id));
  const had = new Set(out);
  sorted.forEach((id, i) => { if (!had.has(id)) out.splice(Math.min(i, out.length), 0, id); });
  return out;
}

/** Whether a template, team or agent matches the search box: every word appears in its name or description. */
export function matchesSearch(item: { name: string; description: string }, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const hay = `${item.name} ${item.description}`.toLowerCase();
  return words.every((w) => hay.includes(w));
}

const LABEL = /^([^:]{1,24}):\s*/;

/** "Frontend: builds UI…" routes well for the PM; cards show the part after the label. */
export const blurb = (d: string) => { const s = d.replace(LABEL, ''); return s.charAt(0).toUpperCase() + s.slice(1); };

/** One line on what an agent is, for a DM's header and intro: its description, else the first sentence of its persona as
 *  plain text. Never the whole persona, which can be pages of markdown (the opstack templates'). */
export function agentIntro(a: { description: string; persona: string }): string {
  if (a.description.trim()) return a.description.trim();
  const plain = a.persona
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/^\s{0,3}(#{1,6}\s+|[-*+]\s+|\d+\.\s+|>\s?)/gm, '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_`~]+/g, '')
    .replace(/\s+/g, ' ').trim();
  return /^.*?[.!?](?=\s|$)/.exec(plain)?.[0] ?? plain;
}

/** The role at the front of a description ("Project manager: routes work…" → "Project manager"), or null. */
export function roleOf(d: string): string | null {
  const m = LABEL.exec(d.trim());
  return m ? m[1].charAt(0).toUpperCase() + m[1].slice(1) : null;
}

/** What a card says an agent is doing: the task it is working on now, else the one it finished last, else nothing yet.
 *  `jobs` are its running turns (a task channel's turn points at its task); a finished task is a Done one whose channel
 *  has the agent as a member, the most recently updated first. */
export function taskLine(agentId: string, jobs: ReadonlyArray<{ conv: { taskId: string | null } }>, tasks: ReadonlyArray<Task>): { kind: 'working' | 'last'; title: string; more: number } | null {
  const running = jobs.map((j) => tasks.find((t) => t.id === j.conv.taskId)).filter((t): t is Task => !!t);
  if (running.length) return { kind: 'working', title: running[0].title, more: running.length - 1 };
  const last = tasks.filter((t) => t.status === 'done' && t.channel?.memberIds.includes(agentId)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  return last ? { kind: 'last', title: last.title, more: 0 } : null;
}

/** "sonnet", "Codex", or "Codex (not available)" when this Mac lacks that engine (known once `engines` has loaded). */
export function modelLabel(t: Pick<AgentTemplate, 'engine' | 'model'>, engines: EnginesInfo | null | undefined): string {
  if (t.engine === 'claude') return t.model ?? 'default';
  const name = ENGINES[t.engine].short;
  return engines && !engineStatus(engines, t.engine).available ? `${name} (not available)` : name;
}

/** An agent's model for its card, next to the provider's logo: the model it's set to, else the engine ("Claude"). */
export const agentModel = (a: Pick<Agent, 'engine' | 'model'>): string => a.model || ENGINES[a.engine].short;
