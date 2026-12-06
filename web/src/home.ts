import { create } from 'zustand';
import { HOME_PERIODS, type ConversationWithMembers, type HomePeriod, type HomeStats, type LastLine, type ServerEvent, type Task } from 'shared';
import { api } from './api.ts';

const PERIOD_KEY = 'agent-chat.homePeriod';
function savedPeriod(): HomePeriod {
  try { return HOME_PERIODS.find((p) => p.id === localStorage.getItem(PERIOD_KEY))?.id ?? 'week'; } catch { return 'week'; }
}

interface HomeState {
  /** The Usage sections' period (Account and Project settings), remembered in this browser. */
  period: HomePeriod;
  /** Whose usage: null for every project (Account settings), or one project's id (its Project settings). */
  scope: string | null;
  /** The usage on show; their own `period` says what they cover, since they stay up while another period loads. */
  stats: HomeStats | null;
  /** Every workspace's open tasks; null until loaded. */
  tasks: Task[] | null;
  /** Home's Continue list: the newest line in each conversation it shows. */
  lines: Record<string, LastLine>;
  /** The last load failed and there is nothing to show instead. */
  statsFailed: boolean;
  tasksFailed: boolean;
  setPeriod: (p: HomePeriod) => void;
  /** Shows another scope's usage: what's on show goes, so one project's figures never stand in for another's. */
  setScope: (scope: string | null) => void;
  loadStats: () => Promise<void>;
  loadTasks: () => Promise<void>;
  loadLines: (ids: string[]) => Promise<void>;
  /** What Home shows that comes from the server: the open tasks. */
  load: () => Promise<void>;
}

let statsAsked = 0;
let tasksAsked = 0;
let linesAsked = 0;

/** What Home and the Usage sections load: the usage over a period, every workspace's open tasks, the Continue lines. */
export const useHome = create<HomeState>((set, get) => ({
  period: savedPeriod(),
  scope: null,
  stats: null,
  tasks: null,
  lines: {},
  statsFailed: false,
  tasksFailed: false,
  setPeriod: (period) => {
    if (period === get().period) return;
    try { localStorage.setItem(PERIOD_KEY, period); } catch { /* the choice just isn't remembered */ }
    set({ period });
    void get().loadStats();
  },
  setScope: (scope) => {
    if (scope !== get().scope) set({ scope, stats: null, statsFailed: false });
    void get().loadStats();
  },
  // Only the latest question counts: an answer for a period or scope the user has left is dropped.
  loadStats: async () => {
    const asked = ++statsAsked;
    const { period, scope } = get();
    try {
      const stats = await api.overview(period, scope);
      if (asked === statsAsked) set({ stats, statsFailed: false });
    } catch {
      if (asked === statsAsked && get().stats?.period !== period) set({ stats: null, statsFailed: true });
    }
  },
  loadTasks: async () => {
    const asked = ++tasksAsked;
    try {
      const tasks = await api.openTasks();
      if (asked === tasksAsked) set({ tasks, tasksFailed: false });
    } catch {
      if (asked === tasksAsked && !get().tasks) set({ tasksFailed: true });
    }
  },
  // A line that can't load just isn't shown: the row still says where and when.
  loadLines: async (ids) => {
    const asked = ++linesAsked;
    if (!ids.length) { set({ lines: {} }); return; }
    try {
      const lines = await api.lastLines(ids);
      if (asked === linesAsked) set({ lines });
    } catch { /* keeps what's on show */ }
  },
  load: async () => { await get().loadTasks(); },
}));

/** Events that can change an open task on Home. */
const CHANGES: ReadonlySet<ServerEvent['type']> = new Set<ServerEvent['type']>([
  'turn.done', 'task.changed', 'task.deleted', 'conversation.changed', 'conversation.deleted', 'conversation.cleared', 'workspaces.changed',
]);

/** Keeps Home fresh while it is on screen: loads it now, and again shortly after something that changes it (several
 *  events at once make one load). Returns the function that stops it. */
export function watchHome(listeners: Set<(e: ServerEvent) => void>): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const onEvent = (e: ServerEvent) => {
    if (timer || !CHANGES.has(e.type)) return;
    timer = setTimeout(() => { timer = undefined; void useHome.getState().load(); }, 300);
  };
  void useHome.getState().load();
  listeners.add(onEvent);
  return () => { clearTimeout(timer); listeners.delete(onEvent); };
}

export const CONTINUE_ROWS = 5;

/** Home's Continue list: the conversations you were last in, channels and DMs mixed, newest message first. Archived ones
 *  and ones with no message yet are left out. */
export function recentConversations(conversations: readonly ConversationWithMembers[], n = CONTINUE_ROWS): ConversationWithMembers[] {
  return conversations.filter((c) => c.lastMessageAt && !c.archivedAt)
    .sort((a, b) => b.lastMessageAt!.localeCompare(a.lastMessageAt!))
    .slice(0, n);
}

/** A project's line on Home: what's happening there now and where "continue" goes. Its conversations are its channels
 *  and the DMs that sit in it now (a DM's agent works in the project's folder); archived ones are left out. */
export interface ProjectGlance {
  /** Agents with a turn running in one of its conversations. */
  working: number;
  openTasks: number;
  /** Unread items waiting on you in its conversations. */
  waiting: number;
  /** Its newest message, or null when it has none. */
  lastActive: string | null;
  /** Its latest channel, else #general: what "continue" opens. Null when it has no channel. */
  latest: ConversationWithMembers | null;
}

export function projectGlance(
  workspaceId: string,
  conversations: readonly ConversationWithMembers[],
  working: ReadonlyMap<string, readonly string[]>,
  tasks: readonly Task[] | null,
  waiting: Readonly<Record<string, number>>,
): ProjectGlance {
  const mine = conversations.filter((c) => c.workspaceId === workspaceId && !c.archivedAt);
  const channels = mine.filter((c) => c.kind === 'group');
  const agents = new Set(mine.flatMap((c) => working.get(c.id) ?? []));
  const newest = (list: ConversationWithMembers[]) => list.reduce<ConversationWithMembers | null>((best, c) => (c.lastMessageAt && (!best?.lastMessageAt || c.lastMessageAt > best.lastMessageAt) ? c : best), null);
  return {
    working: agents.size,
    openTasks: tasks?.filter((t) => t.workspaceId === workspaceId).length ?? 0,
    waiting: mine.reduce((n, c) => n + (waiting[c.id] ?? 0), 0),
    lastActive: newest(mine)?.lastMessageAt ?? null,
    latest: newest(channels) ?? channels.find((c) => c.isMain) ?? channels[0] ?? null,
  };
}
