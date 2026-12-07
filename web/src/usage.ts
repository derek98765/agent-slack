import { create } from 'zustand';
import { USAGE_PERIODS, type UsageOverview, type UsagePeriod } from 'shared';
import { api } from './api.ts';

// The key keeps its old name, so a period picked before Home left is still remembered.
const PERIOD_KEY = 'agent-chat.homePeriod';
function savedPeriod(): UsagePeriod {
  try { return USAGE_PERIODS.find((p) => p.id === localStorage.getItem(PERIOD_KEY))?.id ?? 'week'; } catch { return 'week'; }
}

interface UsageState {
  /** The Usage sections' period (Account and Project settings), remembered in this browser. */
  period: UsagePeriod;
  /** Whose usage: null for every project (Account settings), or one project's id (its Project settings). */
  scope: string | null;
  /** The usage on show; their own `period` says what they cover, since they stay up while another period loads. */
  stats: UsageOverview | null;
  /** The last load failed and there is nothing to show instead. */
  statsFailed: boolean;
  setPeriod: (p: UsagePeriod) => void;
  /** Shows another scope's usage: what's on show goes, so one project's figures never stand in for another's. */
  setScope: (scope: string | null) => void;
  loadStats: () => Promise<void>;
}

let statsAsked = 0;

/** What the Usage sections (Account and Project settings) load: the usage over a period. */
export const useUsage = create<UsageState>((set, get) => ({
  period: savedPeriod(),
  scope: null,
  stats: null,
  statsFailed: false,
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
}));
