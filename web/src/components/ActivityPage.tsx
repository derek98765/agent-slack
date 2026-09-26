import { useEffect, useMemo } from 'react';
import type { ActivityItem, ConversationWithMembers } from 'shared';
import { dayLabel, inFilter, placeLine, unreadItems, useActivity, type ActivityFilter } from '../activity.ts';
import { openActivityItem, showActivityItem } from '../notify.ts';
import { useStore } from '../store.ts';
import { formatWhen } from '../tasks.ts';
import { AgentAvatar } from './Avatar.tsx';
import MessagePane from './MessagePane.tsx';
import { PiClipboardText } from 'react-icons/pi';
import { MoreButton, openMenuAt } from '../menu.tsx';
import { activityMenu } from '../menus.ts';

const TABS: { id: ActivityFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'mentions', label: 'Mentions' },
  { id: 'dms', label: 'DMs' },
  { id: 'approvals', label: 'Approvals' },
  { id: 'tasks', label: 'Tasks' },
];

const isTask = (item: ActivityItem) => item.kind === 'task_assigned' || item.kind === 'task_review' || item.kind === 'task_ready';

/** The Activity rail item, laid out like Slack's: the list of what needs the user on the left, the selected item's
 *  conversation on the right. The newest item is selected when nothing else is. */
export default function ActivityPage() {
  const items = useActivity((s) => s.items);
  const selectedId = useActivity((s) => s.selectedId);
  const filter = useActivity((s) => s.filter);
  const unreadOnly = useActivity((s) => s.unreadOnly);
  const { markRead, setFilter, setUnreadOnly } = useActivity.getState();
  const conversations = useStore((s) => s.conversations);
  const unread = unreadItems(items).length;

  // The selected item stays listed under "Unreads" after viewing it reads it; it goes once another is picked.
  const shown = useMemo(
    () => items.filter((i) => inFilter(i, filter) && (!unreadOnly || !i.read || i.id === selectedId)),
    [items, filter, unreadOnly, selectedId],
  );
  const selected = shown.find((i) => i.id === selectedId) ?? null;
  const first = shown[0];
  useEffect(() => {
    if (!selected && first) void showActivityItem(first);
  }, [selected, first]);

  const tabCount = (id: ActivityFilter) => items.filter((i) => !i.read && inFilter(i, id)).length;

  return (
    <div className="act-page" style={{ gridColumn: '2 / -1' }}>
      <section className="act-list-pane" aria-label="Activity">
        <header className="act-list-head">
          <h1 className="font-black text-[19px]">Activity</h1>
          <button className="btn ml-auto" disabled={!unread} onClick={() => void markRead()}>Mark all as read</button>
        </header>
        <div className="act-tabs" role="tablist">
          {TABS.map((t) => {
            const n = tabCount(t.id);
            return (
              <button key={t.id} role="tab" aria-selected={filter === t.id} className={`act-tab ${filter === t.id ? 'active' : ''}`} onClick={() => setFilter(t.id)}>
                {t.label}{n > 0 && <span className="act-tab-count">{n}</span>}
              </button>
            );
          })}
        </div>
        <div className="act-toolbar">
          <label className="act-unreads">
            <input type="checkbox" checked={unreadOnly} onChange={(e) => setUnreadOnly(e.target.checked)} /> Unreads only
          </label>
          <span className="ml-auto text-[13px]" style={{ color: 'var(--ink-muted)' }}>{unread ? `${unread} unread` : 'All caught up'}</span>
        </div>
        <div className="act-list" role="list">
          {items.length === 0 ? <EmptyActivity /> : shown.length === 0 && (
            <p className="px-4 py-8 text-[15px]" style={{ color: 'var(--ink-muted)' }}>{unreadOnly ? 'No unread items here.' : 'Nothing of this kind yet.'}</p>
          )}
          {shown.map((item, idx) => {
            const day = dayLabel(item.createdAt);
            const newDay = idx === 0 || dayLabel(shown[idx - 1].createdAt) !== day;
            return (
              <div key={item.id}>
                {newDay && <div className="act-day"><span>{day}</span></div>}
                <ActivityRow item={item} conversations={conversations} selected={item.id === selected?.id} />
              </div>
            );
          })}
        </div>
      </section>
      <SelectedPane item={selected} />
    </div>
  );
}

/** What the feed is for, before anything has landed in it. */
const EXAMPLES = [
  { icon: '💬', text: 'An agent replied in your DM' },
  { icon: '❓', text: 'The PM asks you to decide something' },
  { icon: '🛡️', text: 'An agent asks before running a command' },
  { icon: '📋', text: 'A task is ready for your review' },
];
function EmptyActivity() {
  return (
    <div className="act-empty">
      <h2 className="font-black text-[17px]">Nothing needs you yet</h2>
      <p className="text-[14px] mt-1" style={{ color: 'var(--ink-muted)' }}>When an agent needs you, it shows up here. For example:</p>
      <ul className="act-empty-list">
        {EXAMPLES.map((x) => <li key={x.text}><span className="act-empty-icon" aria-hidden>{x.icon}</span>{x.text}</li>)}
      </ul>
    </div>
  );
}

function ActivityRow({ item, conversations, selected }: { item: ActivityItem; conversations: ConversationWithMembers[]; selected: boolean }) {
  const conv = conversations.find((c) => c.id === item.conversationId);
  const agent = item.agentId ? conv?.members.find((m) => m.id === item.agentId) : undefined;
  const where = conv?.kind === 'group' ? `#${conv.title}` : null;
  const name = isTask(item) ? 'Tasks' : agent?.name ?? 'An agent';
  const open = () => void showActivityItem(item);
  return (
    <div role="listitem" tabIndex={0} aria-current={selected || undefined}
      className={`act-card ${item.read ? '' : 'unread'} ${selected ? 'selected' : ''}`} onClick={open}
      onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); open(); } }}
      onContextMenu={(e) => openMenuAt(e, activityMenu(item))}>
      {isTask(item)
        ? <span className="msg-avatar grid place-items-center" style={{ width: 36, height: 36, background: '#F2EFF2' }} aria-hidden><PiClipboardText size={18} /></span>
        : <AgentAvatar agent={agent} size={36} />}
      <span className="min-w-0">
        <span className="flex items-baseline gap-2">
          <span className="act-name truncate">{name}</span>
          <span className="act-when ml-auto shrink-0">{formatWhen(item.createdAt)}</span>
          {!item.read && <span className="act-dot shrink-0" role="img" aria-label="unread" />}
        </span>
        <span className="act-place block truncate">{placeLine(item, where)}</span>
        <span className="act-text block">{item.text}</span>
      </span>
      <span className="act-more"><MoreButton items={() => activityMenu(item)} label="Activity actions" /></span>
    </div>
  );
}

/** The right side: the item's conversation, or for a task item without a channel, a way to open the task. */
function SelectedPane({ item }: { item: ActivityItem | null }) {
  const activeId = useStore((s) => s.activeId);
  const hasConv = useStore((s) => !!item?.conversationId && s.conversations.some((c) => c.id === item.conversationId));
  if (item && hasConv && activeId === item.conversationId) return <MessagePane />;
  return (
    <main className="grid place-items-center px-6 text-center" style={{ color: 'var(--ink-muted)' }}>
      {!item ? <p>Pick an item on the left to see it here.</p>
        : isTask(item) ? (
          <div className="max-w-sm">
            <PiClipboardText size={40} className="mx-auto mb-3" />
            <p className="font-bold text-[17px]" style={{ color: 'var(--ink)' }}>{item.text}</p>
            <p className="mt-1 mb-4">{placeLine(item, null)}</p>
            <button className="btn primary" onClick={() => void openActivityItem(item)}>Open the task</button>
          </div>
        ) : hasConv ? <p>Loading…</p> : <p>This conversation is no longer here.</p>}
    </main>
  );
}
