import { create } from 'zustand';
import type { ActivityItem, ServerEvent } from 'shared';
import { api } from './api.ts';

interface ActivityState {
  items: ActivityItem[]; // newest first
  load: () => Promise<void>;
  /** Marks the given items (or every unread one) read: right away in the UI, then on the server. */
  markRead: (ids?: string[]) => Promise<void>;
  /** Marks items unread again (the Activity menu). */
  markUnread: (ids: string[]) => Promise<void>;
  handle: (e: ServerEvent) => void;
}

export const useActivity = create<ActivityState>((set, get) => ({
  items: [],
  load: async () => {
    try { set({ items: await api.activity() }); } catch { /* the badge keeps what it had */ }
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
      set((s) => (s.items.some((i) => i.id === e.item.id) ? s : { items: [e.item, ...s.items] }));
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

export const unreadItems = (items: ActivityItem[]): ActivityItem[] => items.filter((i) => !i.read);

/** Unread items per conversation id: the mentions, questions and approvals waiting in it. */
export function waitingByConversation(items: ActivityItem[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const i of items) if (!i.read && i.conversationId) out[i.conversationId] = (out[i.conversationId] ?? 0) + 1;
  return out;
}

/** The row's first line. `who` is the agent's name; `where` is "#channel", or null for a DM (the agent is the place). */
export function headline(item: ActivityItem, who: string, where: string | null): string {
  const at = where ? ` in ${where}` : '';
  switch (item.kind) {
    case 'mention': return `${who} mentioned you${at}`;
    case 'reply': return `${who} replied to you`;
    case 'ask': return `${who} asked you a question${at}`;
    case 'approval': return `${who} is waiting for an approval${at}`;
    case 'task_assigned': return 'A task was assigned to you';
    case 'task_review': return 'A task moved to Review';
    case 'task_ready': return 'A task is ready for review';
  }
}
