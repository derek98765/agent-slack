import { unreadItems, useActivity, waitingByConversation } from '../activity.ts';
import { badgeFor, useStore, type View } from '../store.ts';

const ITEMS: { view: View; icon: string; label: string }[] = [
  { view: 'chat', icon: '💬', label: 'Chat' },
  { view: 'task', icon: '☑', label: 'Task' },
  { view: 'activity', icon: '🔔', label: 'Activity' },
];

/** The far-left rail, like Slack's. Chat shows the sum of the sidebar badges, Activity the unread items. */
export default function Rail() {
  const view = useStore((s) => s.view);
  const setView = useStore((s) => s.setView);
  const conversations = useStore((s) => s.conversations);
  const unread = useStore((s) => s.unread);
  const items = useActivity((s) => s.items);
  const waiting = waitingByConversation(items);
  const counts: Record<View, number> = {
    chat: conversations.reduce((n, c) => n + badgeFor(c, unread, waiting), 0),
    task: 0,
    activity: unreadItems(items).length,
  };
  return (
    <nav className="flex flex-col items-center gap-1 pt-3" style={{ background: 'var(--rail-bg)' }} aria-label="Sections">
      {ITEMS.map((it) => {
        const n = counts[it.view];
        return (
          <button key={it.view} className={`rail-item ${view === it.view ? 'active' : ''}`} onClick={() => setView(it.view)}
            aria-label={n ? `${it.label}, ${n} unread` : it.label} aria-current={view === it.view ? 'page' : undefined}>
            <span className="rail-icon">{it.icon}{n > 0 && <span className="rail-badge" aria-hidden>{n > 99 ? '99+' : n}</span>}</span>
            <span className="text-[10px] font-bold">{it.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
