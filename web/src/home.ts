import { create } from 'zustand';
import { HOME_PERIODS, type HomePeriod, type HomeStats, type ServerEvent, type Task } from 'shared';
import { api } from './api.ts';

const PERIOD_KEY = 'agent-chat.homePeriod';
function savedPeriod(): HomePeriod {
  try { return HOME_PERIODS.find((p) => p.id === localStorage.getItem(PERIOD_KEY))?.id ?? 'week'; } catch { return 'week'; }
}

interface HomeState {
  period: HomePeriod;
  /** The stats on show; their own `period` says what they cover, since they stay up while another period loads. */
  stats: HomeStats | null;
  /** Every workspace's open tasks; null until loaded. */
  tasks: Task[] | null;
  /** The last load failed and there is nothing to show instead. */
  statsFailed: boolean;
  tasksFailed: boolean;
  setPeriod: (p: HomePeriod) => void;
  loadStats: () => Promise<void>;
  loadTasks: () => Promise<void>;
  load: () => Promise<void>;
}

let statsAsked = 0;
let tasksAsked = 0;

/** What only Home shows: the stats over a period, and the open tasks of every workspace. */
export const useHome = create<HomeState>((set, get) => ({
  period: savedPeriod(),
  stats: null,
  tasks: null,
  statsFailed: false,
  tasksFailed: false,
  setPeriod: (period) => {
    if (period === get().period) return;
    try { localStorage.setItem(PERIOD_KEY, period); } catch { /* the choice just isn't remembered */ }
    set({ period });
    void get().loadStats();
  },
  // Only the latest question counts: an answer for a period the user has left is dropped.
  loadStats: async () => {
    const asked = ++statsAsked;
    const { period } = get();
    try {
      const stats = await api.overview(period);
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
  load: async () => { await Promise.all([get().loadStats(), get().loadTasks()]); },
}));

/** Events that can change a figure or a task on Home. */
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
