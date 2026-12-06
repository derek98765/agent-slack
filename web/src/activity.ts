import { create } from 'zustand';
import { needsYou, type ActivityItem, type ActivityKind, type ServerEvent } from 'shared';
import { api } from './api.ts';

/** The tabs above the list, by what you do with an item: All · Messages · Needs you · Work. Task events are in both
 *  Needs you (they wait on you) and Work (they are what happened to the work). */
export type ActivityFilter = 'all' | 'messages' | 'needs' | 'work';

const MESSAGE_KINDS: ReadonlySet<ActivityKind> = new Set(['mention', 'reply']);
/** What waits on you to act: approvals, questions, plans, problems, and tasks assigned to you or in review. Narrower
 *  than the badge's `NEEDS_YOU_KINDS`, which also counts DMs and mentions (they have their own tab). */
const ACTION_KINDS: ReadonlySet<ActivityKind> = new Set(['ask', 'plan', 'approval', 'problem', 'task_assigned', 'task_review', 'task_ready']);
/** What happened to the work: delivered (finished, a PR, a merge, files), the task events, and the Chief of Staff's own
 *  actions (a channel opened for you, a cleanup reminder). */
const WORK_KINDS: ReadonlySet<ActivityKind> = new Set([
  'work_done', 'pr_opened', 'branch_merged', 'files', 'staff_action', 'cleanup', 'task_assigned', 'task_review', 'task_ready',
]);

export function inFilter(item: ActivityItem, filter: ActivityFilter): boolean {
  switch (filter) {
    case 'all': return true;
    case 'messages': return MESSAGE_KINDS.has(item.kind);
    case 'needs': return ACTION_KINDS.has(item.kind);
    case 'work': return WORK_KINDS.has(item.kind);
  }
}

/** The red count on a tab: shown on Needs you only, as the number of its own unread items. It is not the rail's badge,
 *  which counts DMs and mentions too. */
export const tabCount = (items: ActivityItem[], filter: ActivityFilter): number =>
  (filter === 'needs' ? items.filter((i) => !i.read && ACTION_KINDS.has(i.kind)).length : 0);

/** Each kind's icon (`Icon.tsx`), shown before its label in the list. */
export const KIND_ICON: Record<ActivityKind, string> = {
  mention: 'at', reply: 'chat', ask: 'help', plan: 'clipboard', approval: 'shield', cleanup: 'archive',
  task_assigned: 'task', task_review: 'task', task_ready: 'task',
  problem: 'warning', pr_opened: 'pull-request', branch_merged: 'merge', work_done: 'check-circle', files: 'file', staff_action: 'crown',
};

/** How loud a row's label is: a problem is red, an approval amber while it waits (amber means "needs you now"), the rest
 *  neutral, so the two that matter stand out. */
export function kindTone(item: ActivityItem): 'danger' | 'warn' | null {
  if (item.kind === 'problem') return 'danger';
  if (item.kind === 'approval' && !item.read) return 'warn';
  return null;
}

interface ActivityState {
  items: ActivityItem[]; // newest first
  /** False until the feed has loaded: the list shows skeletons, not "Nothing needs you yet". */
  loaded: boolean;
  /** The item open on the right of the Activity page (kept while the user is elsewhere). */
  selectedId: string | null;
  filter: ActivityFilter;
  unreadOnly: boolean;
  select: (id: string | null) => void;
  setFilter: (filter: ActivityFilter) => void;
  setUnreadOnly: (on: boolean) => void;
  load: () => Promise<void>;
  /** Marks the given items (or every unread one) read: right away in the UI, then on the server. */
  markRead: (ids?: string[]) => Promise<void>;
  /** Marks items unread again (the Activity menu). */
  markUnread: (ids: string[]) => Promise<void>;
  handle: (e: ServerEvent) => void;
}

const newestFirst = (a: ActivityItem, b: ActivityItem) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0);

export const useActivity = create<ActivityState>((set, get) => ({
  items: [],
  loaded: false,
  selectedId: null,
  filter: 'all',
  unreadOnly: false,
  select: (selectedId) => set({ selectedId }),
  setFilter: (filter) => set({ filter }),
  setUnreadOnly: (unreadOnly) => set({ unreadOnly }),
  load: async () => {
    try { set({ items: await api.activity(), loaded: true }); } catch { set({ loaded: true }); /* the badge keeps what it had */ }
  },
  markRead: async (ids) => {
    const target = ids ? new Set(ids) : null;
    set((s) => ({ items: s.items.map((i) => (!i.read && (!target || target.has(i.id)) ? { ...i, read: true } : i)) }));
    try { await api.markActivityRead(ids); } catch { await get().load(); }
  },
  markUnread: async (ids) => {
    const target = new Set(ids);
    set((s) => ({ items: s.items.map((i) => (i.read && target.has(i.id) ? { ...i, read: false } : i)) }));
    try { await api.markActivityUnread(ids); } catch { await get().load(); }
  },
  handle: (e) => {
    if (e.type === 'activity.created') {
      // A backfilled item can be older than what is listed: keep newest first.
      set((s) => (s.items.some((i) => i.id === e.item.id) ? s : { items: [e.item, ...s.items].sort(newestFirst) }));
    } else if (e.type === 'activity.read') {
      const ids = new Set(e.ids);
      set((s) => ({ items: s.items.map((i) => (ids.has(i.id) && !i.read ? { ...i, read: true } : i)) }));
    } else if (e.type === 'activity.unread') {
      const ids = new Set(e.ids);
      set((s) => ({ items: s.items.map((i) => (ids.has(i.id) && i.read ? { ...i, read: false } : i)) }));
    } else if (e.type === 'activity.deleted') {
      const ids = new Set(e.ids);
      set((s) => ({ items: s.items.filter((i) => !ids.has(i.id)) }));
    }
  },
}));

/** Every unread item, news included (the Activity page's own count). */
export const unreadItems = (items: ActivityItem[]): ActivityItem[] => items.filter((i) => !i.read);

/** Unread items that need the user: what the rail's badge counts. Files, PRs, merges, finished work and Chief of Staff
 *  actions are news and stay out. Home's Needs you line counts the Needs you tab (`inFilter(item, 'needs')`) instead. */
export const needsYouItems = (items: ActivityItem[]): ActivityItem[] => items.filter((i) => !i.read && needsYou(i.kind));

/** Unread items per conversation id that need the user: the mentions, questions, approvals and problems waiting in it. */
export function waitingByConversation(items: ActivityItem[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const i of items) if (!i.read && needsYou(i.kind) && i.conversationId) out[i.conversationId] = (out[i.conversationId] ?? 0) + 1;
  return out;
}

/** The row's second line in the Activity list: what kind of item and where. */
export function placeLine(item: ActivityItem, where: string | null): string {
  const at = where ? ` in ${where}` : '';
  switch (item.kind) {
    case 'mention': return where ? `Mention${at}` : 'Mention in a direct message';
    case 'reply': return 'Direct message';
    case 'ask': return `Question${at}`;
    case 'plan': return `Plan${at}`;
    case 'approval': return `Approval${at}`;
    case 'task_assigned': return 'Task assigned to you';
    case 'task_review': return 'Task moved to Review';
    case 'task_ready': return 'Task ready for review';
    case 'cleanup': return 'Cleanup reminder';
    case 'problem': return `Problem${at}`;
    case 'pr_opened': return `Pull request opened${at}`;
    case 'branch_merged': return `Branch merged${at}`;
    case 'work_done': return `Work finished${at}`;
    case 'files': return `Files created${at}`;
    case 'staff_action': return `Channel opened${at}`;
  }
}

/** "Today", "Yesterday", or the date: the separators in the Activity list. */
export function dayLabel(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const days = Math.round((new Date(now.toDateString()).getTime() - new Date(d.toDateString()).getTime()) / 86_400_000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return d.toLocaleDateString([], d.getFullYear() === now.getFullYear() ? { weekday: 'long', month: 'long', day: 'numeric' } : { month: 'long', day: 'numeric', year: 'numeric' });
}

/** The row's first line. `who` is the agent's name; `where` is "#channel", or null for a DM (the agent is the place). */
export function headline(item: ActivityItem, who: string, where: string | null): string {
  const at = where ? ` in ${where}` : '';
  switch (item.kind) {
    case 'mention': return `${who} mentioned you${at}`;
    case 'reply': return `${who} replied to you`;
    case 'ask': return `${who} has a question${at}`;
    case 'plan': return `${who} has a plan for you${at}`;
    case 'approval': return `${who} is waiting for an approval${at}`;
    case 'task_assigned': return 'A task was assigned to you';
    case 'task_review': return 'A task moved to Review';
    case 'task_ready': return 'A task is ready for review';
    case 'cleanup': return `${who}: ${item.text}`;
    case 'problem': return item.agentId ? `${who}'s reply ran into a problem${at}` : `Something went wrong${at}`;
    case 'pr_opened': return `A pull request was opened${at}`;
    case 'branch_merged': return `A branch was merged${at}`;
    case 'work_done': return `Agents finished their work${at}`;
    case 'files': return `${who} created files${at}`;
    case 'staff_action': return `${who} opened a channel for your request`;
  }
}
