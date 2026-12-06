import { useEffect, useState, useSyncExternalStore } from 'react';
import { onVacation, type Agent, type ConversationWithMembers, type LiveTurn } from 'shared';
import { api } from './api.ts';
import { useStore } from './store.ts';
import { formatWhen } from './tasks.ts';

// What each agent is doing right now: working (and where), idle or on vacation. One place for it, so Home and the
// Agents page never disagree.

/** One place an agent works: a conversation and the turn running there. */
export type Job = { conv: ConversationWithMembers; turn: LiveTurn };
export type AgentState = 'working' | 'idle' | 'vacation';
export interface AgentStatus { agent: Agent; jobs: Job[]; channels: number; state: AgentState }

/** Every agent in any conversation, with its jobs and the number of open channels it's in. One agent can work in
 *  several channels at once, each on its own branch and worktree; a second turn in the same place is queued work there,
 *  so only the oldest one per agent and conversation counts. Working beats vacation. */
export function agentStatuses(conversations: readonly ConversationWithMembers[], liveTurns: Record<string, LiveTurn>): Map<string, AgentStatus> {
  const out = new Map<string, AgentStatus>();
  const add = (agent: Agent) => out.get(agent.id) ?? out.set(agent.id, { agent, jobs: [], channels: 0, state: 'idle' }).get(agent.id)!;
  for (const c of conversations) for (const a of c.members) { const s = add(a); if (c.kind === 'group' && !c.archivedAt) s.channels++; }
  const seen = new Set<string>();
  for (const t of Object.values(liveTurns).sort((x, y) => (x.startedAt ?? '').localeCompare(y.startedAt ?? ''))) {
    const key = `${t.conversationId}:${t.agentId}`;
    const conv = conversations.find((c) => c.id === t.conversationId);
    const agent = conv?.members.find((m) => m.id === t.agentId);
    if (seen.has(key) || !conv || !agent) continue;
    seen.add(key);
    add(agent).jobs.push({ conv, turn: t });
  }
  for (const s of out.values()) s.state = s.jobs.length ? 'working' : onVacation(s.agent) ? 'vacation' : 'idle';
  return out;
}

/** How long a turn has run: "just now", "4m", "1h 5m". */
export function since(iso: string | undefined, now: number): string {
  if (!iso) return 'just now';
  const m = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60_000));
  return m < 1 ? 'just now' : m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`;
}

/** How long ago something was: "just now", "5m ago", "2h ago", "3d ago", then the date ("Sep 28"). */
export function ago(iso: string, now: number): string {
  const m = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60_000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  if (m < 24 * 60) return `${Math.floor(m / 60)}h ago`;
  if (m < 7 * 24 * 60) return `${Math.floor(m / (24 * 60))}d ago`;
  return formatWhen(iso, new Date(now));
}

/** The one short line for an agent's status: "Working 4m", "Working on 2 tasks", "Idle · 2h ago", "On vacation". */
export function statusText(s: Pick<AgentStatus, 'state' | 'jobs'>, lastUsed: string | undefined, now: number): string {
  if (s.state === 'working') return s.jobs.length > 1 ? `Working on ${s.jobs.length} tasks` : `Working ${since(s.jobs[0]?.turn.startedAt, now)}`;
  if (s.state === 'vacation') return 'On vacation';
  return lastUsed ? `Idle · ${ago(lastUsed, now)}` : 'Idle · no replies yet';
}

/** Every agent's status, kept current with the store. */
export function useAgentStatuses(): Map<string, AgentStatus> {
  const conversations = useStore((s) => s.conversations);
  const liveTurns = useStore((s) => s.liveTurns);
  return agentStatuses(conversations, liveTurns);
}

/** The last answer, so a page that opens again (Back from a profile) starts with it instead of a skeleton. */
let lastUsedCache: Record<string, string> | null = null;

/** When each agent last replied; null until it has loaded once. Refetched whenever a turn starts or ends. */
export function useLastUsed(): Record<string, string> | null {
  const running = useStore((s) => Object.keys(s.liveTurns).length);
  const [lastUsed, setLastUsed] = useState<Record<string, string> | null>(lastUsedCache);
  useEffect(() => {
    api.lastUsed().then((v) => { lastUsedCache = v; setLastUsed(v); }).catch(() => setLastUsed((v) => v ?? {}));
  }, [running]);
  return lastUsed;
}

// One clock for every status line on screen, so Home and the Agents page never say different times.
let clockNow = Date.now();
const clockListeners = new Set<() => void>();
let clockTimer: ReturnType<typeof setInterval> | undefined;
function subscribeClock(listener: () => void): () => void {
  clockListeners.add(listener);
  if (!clockTimer) {
    clockNow = Date.now();
    clockTimer = setInterval(() => { clockNow = Date.now(); clockListeners.forEach((l) => l()); }, 30_000);
  }
  return () => {
    clockListeners.delete(listener);
    if (!clockListeners.size) { clearInterval(clockTimer); clockTimer = undefined; }
  };
}

/** The time now, ticking every 30s for everyone at once, so "Working 4m" and "2h ago" keep up. */
export function useNow(): number {
  return useSyncExternalStore(subscribeClock, () => clockNow);
}
