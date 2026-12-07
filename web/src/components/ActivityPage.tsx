import { Button, Card, Tabs } from './ui/Controls.tsx';
import { Checkbox } from './ui/Checkbox.tsx';
import { useEffect, useMemo, useRef, type KeyboardEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { needsYou, type ActivityItem, type ConversationWithMembers, type WorkspaceInfo } from 'shared';
import { dayLabel, inFilter, KIND_ICON, kindTone, placeLine, tabCount, unreadItems, useActivity, type ActivityFilter } from '../activity.ts';
import { openActivityItem, showActivityItem } from '../notify.ts';
import { useStore } from '../store.ts';
import { formatWhen } from '../tasks.ts';
import { AgentAvatar } from './Avatar.tsx';
import Icon from './Icon.tsx';
import MessagePane from './MessagePane.tsx';
import { MoreButton, openMenuAt } from '../menu.tsx';
import TabMark from './TabMark.tsx';
import { Skeleton, SkelBox, SkelLines, SkelMessages } from './Skeleton.tsx';
import { listItem, spring } from '../motion.ts';
import { activityMenu } from '../menus.ts';

const TABS: { id: ActivityFilter; label: string; empty: string }[] = [
  { id: 'all', label: 'All', empty: 'Nothing here yet.' },
  { id: 'messages', label: 'Messages', empty: 'No direct messages or mentions yet.' },
  { id: 'needs', label: 'Needs you', empty: 'Nothing needs you right now.' },
  { id: 'work', label: 'Work', empty: 'No finished work, pull requests or files yet.' },
];

const isTask = (item: ActivityItem) => item.kind === 'task_assigned' || item.kind === 'task_review' || item.kind === 'task_ready';

/** The Activity rail item, laid out like Slack's: the list on the left, the selected item's conversation on the right.
 *  The newest item is selected when nothing else is. */
export default function ActivityPage() {
  const items = useActivity((s) => s.items);
  const loaded = useActivity((s) => s.loaded);
  const selectedId = useActivity((s) => s.selectedId);
  const filter = useActivity((s) => s.filter);
  const unreadOnly = useActivity((s) => s.unreadOnly);
  const empty = loaded && items.length === 0;
  const { markRead, setFilter, setUnreadOnly } = useActivity.getState();
  const conversations = useStore((s) => s.conversations);
  const workspaces = useStore((s) => s.workspaces);
  const unread = unreadItems(items).length;
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const listRef = useRef<HTMLDivElement>(null);
  // Each tab starts at the top of its list.
  useEffect(() => { listRef.current?.scrollTo({ top: 0 }); }, [filter]);

  // The selected item stays listed under "Unreads" after viewing it reads it; it goes once another is picked.
  const shown = useMemo(
    () => items.filter((i) => inFilter(i, filter) && (!unreadOnly || !i.read || i.id === selectedId)),
    [items, filter, unreadOnly, selectedId],
  );
  const unreadHere = items.filter((i) => !i.read && inFilter(i, filter)).length;
  const selected = shown.find((i) => i.id === selectedId) ?? null;
  const first = shown[0];
  useEffect(() => {
    if (!selected && first) void showActivityItem(first, false); // not your pick: Chat's list stays (stage 50)
  }, [selected, first]);

  // A tab row: ← → (and Home / End) move between the tabs and pick, Tab leaves the row from the picked one.
  const onTabKey = (e: KeyboardEvent) => {
    const at = TABS.findIndex((t) => t.id === filter);
    const to = e.key === 'ArrowRight' ? (at + 1) % TABS.length : e.key === 'ArrowLeft' ? (at + TABS.length - 1) % TABS.length
      : e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    setFilter(TABS[to].id);
    tabRefs.current[to]?.focus();
  };

  return (
    <div className="act-page">
      <section className="act-list-pane on-frame" aria-label="Activity">
        <header className="act-list-head">
          <h1 className="font-black text-heading">Activity</h1>
          <Button className="ml-auto" disabled={!unread} onClick={() => void markRead()}>Mark all as read</Button>
        </header>
        <Tabs appearance="activity" role="tablist" aria-label="Show" onKeyDown={onTabKey}>
          {TABS.map((t, i) => {
            const n = tabCount(items, t.id);
            const on = filter === t.id;
            return (
              <Button appearance="plain" key={t.id} ref={(el) => { tabRefs.current[i] = el; }} role="tab" id={`act-tab-${t.id}`} aria-controls="act-panel"
                aria-selected={on} tabIndex={on ? 0 : -1}
                className={`act-tab ${on ? 'active' : ''}`} onClick={() => setFilter(t.id)}>
                {t.label}
                {n > 0 && <span className="act-tab-count" aria-label={`${n} unread`}>{n}</span>}
                {on && <TabMark id="activity" />}
              </Button>
            );
          })}
        </Tabs>
        <div className="act-toolbar">
          <label className="act-unreads">
            <Checkbox checked={unreadOnly} onChange={(e) => setUnreadOnly(e.target.checked)} /> Unreads only
          </label>
          <span className="ml-auto text-xs">{unreadHere ? `${unreadHere} unread` : 'All caught up'}</span>
        </div>
        <div className="act-list dark-scroll" ref={listRef} id="act-panel" role="tabpanel" aria-labelledby={`act-tab-${filter}`}>
          {!loaded ? <ActivitySkeleton /> : empty ? <ActivityExamples /> : shown.length === 0 && (
            <p className="px-4 py-8 text-sm">{unreadOnly ? 'No unread items here.' : TABS.find((t) => t.id === filter)?.empty}</p>
          )}
          <div role="list" aria-label={TABS.find((t) => t.id === filter)?.label}>
          <AnimatePresence initial={false}>
          {shown.map((item, idx) => {
            const day = dayLabel(item.createdAt);
            const newDay = idx === 0 || dayLabel(shown[idx - 1].createdAt) !== day;
            return (
              <motion.div key={item.id} layout="position" transition={{ layout: spring }} variants={listItem} custom={idx} initial="initial" animate="animate" exit="exit">
                {newDay && <div className="act-day"><span>{day}</span></div>}
                <ActivityRow item={item} conversations={conversations} workspaces={workspaces} selected={item.id === selected?.id} />
              </motion.div>
            );
          })}
          </AnimatePresence>
          </div>
        </div>
      </section>
      <SelectedPane item={selected} empty={empty} />
    </div>
  );
}

/** The feed before it loads: a day line and grey cards shaped like activity rows. */
function ActivitySkeleton() {
  return (
    <SkelBox label="Loading activity…">
      <div className="act-day" aria-hidden><span><Skeleton h={12} w={48} dark /></span></div>
      {Array.from({ length: 6 }, (_, i) => (
        <Card appearance="activity" key={i} aria-hidden>
          <Skeleton w={36} h={36} shape="md" dark />
          <span className="flex flex-col gap-2 min-w-0">
            <span className="flex items-center gap-2"><Skeleton h={13} w={`${35 + ((i * 11) % 20)}%`} dark /><Skeleton h={10} w={40} className="ml-auto" dark /></span>
            <Skeleton h={10} w="45%" dark />
            <SkelLines lines={2} seed={i} h={11} dark />
          </span>
        </Card>
      ))}
    </SkelBox>
  );
}

/** What the feed is for, before anything has landed in it: one example per tab's kind of item. */
const EXAMPLES = [
  { icon: 'chat', text: 'An agent replied in your DM or mentioned you' },
  { icon: 'code', text: 'An agent asks before running a command' },
  { icon: 'warning', text: 'A reply or a task ran into a problem' },
  { icon: 'check-circle', text: 'Agents finished work, opened a PR or created files' },
];
function ActivityExamples() {
  return (
    <div className="act-empty">
      <p className="text-ui">When an agent needs you or finishes work, it shows up here. For example:</p>
      <ul className="act-empty-list">
        {EXAMPLES.map((x) => <li key={x.text}><Icon name={x.icon} size={20} />{x.text}</li>)}
      </ul>
    </div>
  );
}

/** A row: who (the agent, or the channel for news no agent sent), what happened and where (the kind's icon and label),
 *  then the text. */
function ActivityRow({ item, conversations, workspaces, selected }: {
  item: ActivityItem; conversations: ConversationWithMembers[]; workspaces: WorkspaceInfo[]; selected: boolean;
}) {
  const conv = conversations.find((c) => c.id === item.conversationId);
  const agent = item.agentId ? conv?.members.find((m) => m.id === item.agentId) : undefined;
  const channel = conv?.kind === 'group' ? `#${conv.title}` : null;
  // Every project has a #general: name a channel's project once there is more than one. A DM has none.
  const project = channel && conv?.workspaceId && workspaces.length > 1 ? workspaces.find((w) => w.id === conv.workspaceId)?.name : undefined;
  // News that no agent sent (finished work, a PR, a merge, a failed start) is the channel's own: it leads the row.
  const byChannel = !agent && !isTask(item) && !!channel;
  const name = isTask(item) ? 'Tasks' : byChannel ? channel! : agent?.name ?? 'An agent';
  const what = placeLine(item, byChannel ? null : channel);
  const tone = kindTone(item);
  const open = () => void showActivityItem(item);
  return (
    <Card appearance="activity" role="listitem" tabIndex={0} aria-current={selected || undefined}
      className={`${item.read ? '' : 'unread'} ${selected ? 'selected' : ''} ${item.kind === 'problem' ? 'problem' : ''}`} onClick={open}
      onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); open(); } }}
      onContextMenu={(e) => openMenuAt(e, activityMenu(item))}>
      {agent ? <AgentAvatar agent={agent} size={36} /> : (
        <span className="msg-avatar act-face" aria-hidden>
          <Icon name={isTask(item) ? 'task' : conv?.taskId ? 'branch' : channel ? 'hash' : 'user'} size={18} stroke={1.6} />
        </span>
      )}
      <span className="min-w-0">
        <span className="flex items-baseline gap-2">
          <span className="act-name truncate">{name}</span>
          <span className="act-when ml-auto shrink-0">{formatWhen(item.createdAt)}</span>
          {!item.read && <span className={`act-dot shrink-0 ${needsYou(item.kind) ? '' : 'quiet'}`} role="img" aria-label="unread" />}
        </span>
        <span className={`act-place ${tone ?? ''}`}>
          <Icon name={KIND_ICON[item.kind]} size={14} />
          <span className="act-place-what">{what}</span>
          {project && <span className="act-place-project">· {project}</span>}
        </span>
        <span className="act-text block">{item.text}</span>
      </span>
      <span className="act-more"><MoreButton items={() => activityMenu(item)} label="Activity actions" /></span>
    </Card>
  );
}

/** The right side: the item's conversation, or for a task item without a channel, a way to open the task. */
function SelectedPane({ item, empty }: { item: ActivityItem | null; empty: boolean }) {
  const activeId = useStore((s) => s.activeId);
  const hasConv = useStore((s) => !!item?.conversationId && s.conversations.some((c) => c.id === item.conversationId));
  if (item && hasConv && activeId === item.conversationId) return <MessagePane />;
  // Its conversation is opening: the same skeleton the chat shows.
  if (item && hasConv) return <main className="flex flex-col min-h-0 justify-end"><SkelMessages /></main>;
  return (
    <main className="grid place-items-center px-6 text-center text-ink-muted">
      {!item ? (
        <div className="empty-pane">
          <div className="empty-pane-icon"><Icon name="bell" size={24} /></div>
          <div className="grid gap-1">
            {empty && <h2 className="font-black text-lead text-ink">Nothing here yet</h2>}
            <p>Pick an item on the left to see it here.</p>
          </div>
        </div>
      ) : isTask(item) ? (
          <div className="max-w-sm">
            <Icon name="task" size={40} stroke={1.4} className="mx-auto mb-3" />
            <p className="font-bold text-lead text-ink">{item.text}</p>
            <p className="mt-1 mb-4">{placeLine(item, null)}</p>
            <Button appearance="primary" onClick={() => void openActivityItem(item)}>Open the task</Button>
          </div>
        ) : <p>This conversation is no longer here.</p>}
    </main>
  );
}
