import type { ActivityItem, ActivityKind, ConversationWithMembers, ServerEvent } from 'shared';
import { headline, useActivity } from './activity.ts';
import { serverEventListeners, useStore } from './store.ts';
import { useTasks } from './tasks.ts';

const ON_KEY = 'notifications'; // 'on' | 'off' in this browser
const ASKED_KEY = 'notificationsAsked';

/** The items worth interrupting for: approvals, PM questions, @mentions and tasks ready for review. */
export const NOTIFY_KINDS: ReadonlySet<ActivityKind> = new Set(['approval', 'ask', 'plan', 'mention', 'task_ready']);

const supported = () => typeof window !== 'undefined' && 'Notification' in window;
const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* not remembered */ } };

/** 'unsupported', 'blocked' (the browser said no), 'on' or 'off'. */
export function notificationState(): 'unsupported' | 'blocked' | 'on' | 'off' {
  if (!supported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  return Notification.permission === 'granted' && read(ON_KEY) === 'on' ? 'on' : 'off';
}

/** Whether to show the one-time "turn on notifications?" banner. */
export function shouldAskForNotifications(): boolean {
  return supported() && Notification.permission === 'default' && !read(ASKED_KEY);
}

export function dismissNotificationAsk(): void { write(ASKED_KEY, '1'); }

/** Turns notifications on (asking the browser if needed) or off. Resolves to the resulting state. */
export async function setNotifications(on: boolean): Promise<ReturnType<typeof notificationState>> {
  write(ASKED_KEY, '1');
  if (!on) { write(ON_KEY, 'off'); return notificationState(); }
  if (!supported()) return 'unsupported';
  const perm = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
  write(ON_KEY, perm === 'granted' ? 'on' : 'off');
  return notificationState();
}

/** The notification's title and body, or null when this item doesn't notify. */
export function notificationFor(item: ActivityItem, conversations: ConversationWithMembers[]): { title: string; body: string } | null {
  if (item.read || !NOTIFY_KINDS.has(item.kind)) return null;
  const conv = conversations.find((c) => c.id === item.conversationId);
  const agent = item.agentId ? conv?.members.find((m) => m.id === item.agentId) : undefined;
  return { title: headline(item, agent?.name ?? 'An agent', conv?.kind === 'group' ? `#${conv.title}` : null), body: item.text };
}

/** Opens what an activity item points at: the task on its board, or the message / approval in its conversation. */
export async function openActivityItem(item: ActivityItem): Promise<void> {
  const s = useStore.getState();
  if (!item.read) void useActivity.getState().markRead([item.id]);
  if (item.taskId && item.workspaceId) {
    if (item.workspaceId !== s.selectedWorkspaceId) await s.selectWorkspace(item.workspaceId);
    s.setView('task');
    await useTasks.getState().load(item.workspaceId);
    useTasks.getState().setOpen({ mode: 'edit', id: item.taskId });
    return;
  }
  if (!item.conversationId) return;
  s.setView('chat');
  await s.jumpToMessage(item.conversationId, item.messageId);
}

/** Shows an item on the right of the Activity page: its conversation, scrolled to the message. Viewing it reads it. */
export async function showActivityItem(item: ActivityItem): Promise<void> {
  const a = useActivity.getState();
  a.select(item.id);
  if (!item.read) void a.markRead([item.id]);
  if (item.conversationId && useStore.getState().conversations.some((c) => c.id === item.conversationId)) {
    await useStore.getState().jumpToMessage(item.conversationId, item.messageId);
  }
}

/** Shows a system notification for new activity while the tab is hidden. Every open tab gets the event, so the item id
 *  is the notification's tag: the browser keeps one per item. Returns a function that stops listening. */
export function startNotifications(): () => void {
  const listener = (e: ServerEvent) => {
    if (e.type !== 'activity.created' || notificationState() !== 'on' || document.visibilityState !== 'hidden') return;
    const content = notificationFor(e.item, useStore.getState().conversations);
    if (!content) return;
    try {
      const n = new Notification(content.title, { body: content.body, tag: e.item.id });
      n.onclick = () => { window.focus(); n.close(); void openActivityItem(e.item); };
    } catch { /* some browsers only allow notifications from a service worker */ }
  };
  serverEventListeners.add(listener);
  return () => { serverEventListeners.delete(listener); };
}
