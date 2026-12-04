import { useState, type DragEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { DUR, EASE_IN, EASE_OUT } from '../motion.ts';
import { Skeleton, SkelBox } from './Skeleton.tsx';
import { onVacation, sidebarColumn, sidebarColumnOf, type ConversationWithMembers } from 'shared';
import { useActivity, waitingByConversation } from '../activity.ts';
import { adminDm as findAdminDm, archivedChannels, badgeFor, liveTurnsFor, useStore, visibleConversations } from '../store.ts';
import { WorkspaceName } from './WorkspaceSwitcher.tsx';
import { AgentAvatar } from './Avatar.tsx';
import Icon from './Icon.tsx';
import { MoreButton, openMenuAt } from '../menu.tsx';
import { agentMenu, channelMenu } from '../menus.ts';
import { ownAgents, runAction, sidebarHints, type Hint } from '../onboarding.ts';

interface SectionAction { icon: string; label: string; onClick: () => void }

/** A collapsible sidebar section. Its actions (e.g. "+") show on the right while the header is hovered or focused. */
function Section({ title, open, onToggle, actions = [], children }: { title: string; open: boolean; onToggle: () => void; actions?: SectionAction[]; children: React.ReactNode }) {
  return (
    <>
      <div className="sb-section">
        <button className="sb-section-toggle" onClick={onToggle} aria-expanded={open}>
          <span className="w-3 inline-flex sb-chevron"><Icon name="chevron-right" size={12} /></span>
          <span>{title}</span>
        </button>
        {actions.length > 0 && (
          <span className="sb-section-actions">
            {actions.map((a) => (
              <button key={a.label} className="sb-section-action" onClick={a.onClick} data-tip={a.label} aria-label={a.label}><Icon name={a.icon} size={14} /></button>
            ))}
          </span>
        )}
      </div>
      {/* Opening and closing a section folds its rows in and out instead of jumping. */}
      <AnimatePresence initial={false}>
        {open && (
          <motion.div key="rows" style={{ overflow: 'hidden' }}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1, transition: { duration: DUR.slow, ease: EASE_OUT }, transitionEnd: { overflow: 'visible' } }}
            exit={{ height: 0, opacity: 0, overflow: 'hidden', transition: { duration: DUR.base, ease: EASE_IN } }}>
            {children}
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

/** An explanation in place of an empty section, with the one button that fills it. */
function SectionHint({ hint }: { hint: Hint }) {
  return (
    <div className="sb-hint">
      <p>{hint.text}</p>
      <button className="sb-hint-btn" onClick={() => runAction(hint.action)}>{hint.action.label}</button>
    </div>
  );
}

/** Live dot and red badge at the end of a sidebar row. */
function RowEnd({ live, badge }: { live: boolean; badge: number }) {
  if (!live && !badge) return null;
  return (
    <span className="ml-auto flex items-center gap-1.5 shrink-0">
      {live && <span className="w-2 h-2 rounded-full bg-(--green)" />}
      {badge > 0 && <span key={badge} className="sb-badge" aria-label={`${badge} unread`}>{badge > 99 ? '99+' : badge}</span>}
    </span>
  );
}

/** Where in a section the pointer is: the number of other draggable rows whose middle is above it. */
function dropIndex(e: DragEvent<HTMLElement>, dragId: string): number {
  const rows = [...e.currentTarget.querySelectorAll<HTMLElement>('[data-conv-id]')].filter((el) => el.dataset.convId !== dragId);
  const i = rows.findIndex((el) => { const r = el.getBoundingClientRect(); return e.clientY < r.top + r.height / 2; });
  return i === -1 ? rows.length : i;
}

/** Drag-to-reorder within a sidebar section (stage 37), the same native drag events as the task board. A row only drops
 *  into its own section; the drop line shows where it will land. Mouse only for now. */
function useRowDrag(move: (id: string, index: number) => Promise<void>) {
  const [drag, setDrag] = useState<{ id: string; key: string } | null>(null);
  const [drop, setDrop] = useState<{ key: string; index: number } | null>(null);
  const end = () => { setDrag(null); setDrop(null); };
  /** Props for a draggable row. */
  const row = (c: ConversationWithMembers) => ({
    draggable: true,
    'data-conv-id': c.id,
    onDragStart: (e: DragEvent<HTMLElement>) => {
      const key = sidebarColumn(c);
      if (!key) return;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', c.id);
      setDrag({ id: c.id, key });
    },
    onDragEnd: end,
  });
  /** Props for the element around a section's rows. */
  const zone = (key: string) => ({
    onDragOver: (e: DragEvent<HTMLElement>) => {
      if (drag?.key !== key) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      setDrop({ key, index: dropIndex(e, drag.id) });
    },
    onDragLeave: (e: DragEvent<HTMLElement>) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrop((d) => (d?.key === key ? null : d));
    },
    onDrop: (e: DragEvent<HTMLElement>) => {
      e.preventDefault();
      if (drag && drop?.key === key) void move(drag.id, drop.index);
      end();
    },
  });
  /** The rows of a section with the drop line where the dragged row would land. */
  const rows = (list: ConversationWithMembers[], key: string, render: (c: ConversationWithMembers) => React.ReactNode) => {
    const at = drop?.key === key ? drop.index : -1;
    const shown = list.filter((c) => c.id !== drag?.id);
    return (
      <>
        {list.map((c) => (
          <div key={c.id}>
            {c.id !== drag?.id && shown.indexOf(c) === at && <div className="drop-line on-dark" />}
            {render(c)}
          </div>
        ))}
        {at === shown.length && <div className="drop-line on-dark" />}
      </>
    );
  };
  return { dragId: drag?.id ?? null, row, zone, rows };
}

export default function Sidebar() {
  const { conversations, activeId, trySelect, liveTurns, openPanel, selectedWorkspaceId, unread, goHome, agentPage, moveConversation, loaded } = useStore();
  const drag = useRowDrag(moveConversation);
  const items = useActivity((s) => s.items);
  const [showStarred, setShowStarred] = useState(true);
  const [showChannels, setShowChannels] = useState(true);
  const [showTalks, setShowTalks] = useState(true);
  const [showDMs, setShowDMs] = useState(true);
  const visible = visibleConversations(conversations, selectedWorkspaceId);
  const groupChannels = visible.filter((c) => c.kind === 'group');
  // Every section is in the order its rows were dragged to. Channels are the work channels (each has a task card);
  // Discussions have no card.
  const starKey = `${selectedWorkspaceId}:starred`;
  const channelKey = `${selectedWorkspaceId}:task`;
  const talkKey = `${selectedWorkspaceId}:own`;
  const starredChannels = sidebarColumnOf(groupChannels, starKey);
  const channels = sidebarColumnOf(groupChannels, channelKey);
  const discussions = sidebarColumnOf(groupChannels, talkKey);
  const archived = archivedChannels(conversations, selectedWorkspaceId).length;
  // The admin's DM is always the first row and doesn't move.
  const assistantDm = findAdminDm(visible);
  const movableDms = sidebarColumnOf(visible, 'dm');
  const dms = assistantDm ? [assistantDm, ...movableDms] : movableDms;
  const hints = sidebarHints({ hasWorkspace: !!selectedWorkspaceId, channelCount: channels.length + discussions.length, ownAgentCount: ownAgents(dms.flatMap((c) => c.members)).length });
  const waiting = waitingByConversation(items);
  // Slack-style: any unread reply makes the row bold; the badge counts what is for the user.
  const rowClass = (c: ConversationWithMembers) =>
    `sb-item ${activeId === c.id ? 'active' : ''} ${(unread[c.id] ?? 0) > 0 || badgeFor(c, unread, waiting) > 0 ? 'unread' : ''}`;
  const channelRow = (c: ConversationWithMembers) => (
    <div key={c.id} className={`sb-row ${drag.dragId === c.id ? 'dragging' : ''}`} onContextMenu={(e) => openMenuAt(e, channelMenu(c))}
      {...drag.row(c)}>
      <button className={rowClass(c)} onClick={() => void trySelect(c.id)}>
        <span className="opacity-70">#</span><span className="truncate">{c.title}</span>
        <RowEnd live={liveTurnsFor(liveTurns, c.id).length > 0} badge={badgeFor(c, unread, waiting)} />
      </button>
      <MoreButton items={() => channelMenu(c)} label={`#${c.title}: more actions`} />
    </div>
  );
  const dmRow = (c: ConversationWithMembers) => (
    <div key={c.id} className={`sb-row ${drag.dragId === c.id ? 'dragging' : ''}`} onContextMenu={(e) => c.members[0] && openMenuAt(e, agentMenu(c.members[0]))}
      {...(c.id === assistantDm?.id ? {} : drag.row(c))}>
      <button className={`${rowClass(c)} tall`} onClick={() => void trySelect(c.id)}>
        <AgentAvatar agent={c.members[0]} size={24} badge={false} className="rounded-sm bg-white/90 grid place-items-center shrink-0 overflow-hidden" />
        <span className="truncate">{c.title}</span>
        {onVacation(c.members[0]) && <span className="shrink-0" data-tip="On vacation: won't reply" aria-label="On vacation">🌴</span>}
        {c.members[0]?.admin && <span className="app-badge" data-tip="The admin: sets up the app for you and runs every channel">admin</span>}
        <RowEnd live={liveTurnsFor(liveTurns, c.id).length > 0} badge={badgeFor(c, unread, waiting)} />
      </button>
      {c.members[0] && <MoreButton items={() => agentMenu(c.members[0])} label={`${c.title}: more actions`} />}
    </div>
  );
  return (
    <aside className="flex flex-col min-h-0 min-w-0 bg-(image:--sb-grad) text-(--sb-text)">
      <div className="flex items-center justify-between gap-2 px-4 shrink-0" style={{ height: 49, borderBottom: '1px solid var(--sb-border)' }}>
        <WorkspaceName />
      </div>
      <nav className="flex-1 overflow-y-auto py-2 dark-scroll">
        {!loaded ? <SidebarSkeleton /> : <>
        <button className={`sb-item ${!activeId && !agentPage ? 'active' : ''}`} onClick={goHome}>
          <span className="w-5 inline-flex justify-center shrink-0"><Icon name="home" size={16} /></span><span>Home</span>
        </button>
        {starredChannels.length > 0 && (
          <Section title="Starred" open={showStarred} onToggle={() => setShowStarred(!showStarred)}>
            <div {...drag.zone(starKey)}>{drag.rows(starredChannels, starKey, (c) => channelRow(c))}</div>
          </Section>
        )}
        <Section title="Channels" open={showChannels} onToggle={() => setShowChannels(!showChannels)}
          actions={[selectedWorkspaceId
            ? { icon: 'plus', label: 'Add channel', onClick: () => openPanel({ kind: 'newChannel' }) }
            : { icon: 'plus', label: 'Add workspace', onClick: () => openPanel({ kind: 'addWorkspace' }) }]}>
          {hints.channels ? <SectionHint hint={hints.channels} /> : (
            <div {...drag.zone(channelKey)}>
              {drag.rows(channels, channelKey, (c) => channelRow(c))}
              <button className="sb-item" onClick={() => openPanel({ kind: 'newChannel' })}>
                <span className="w-5 h-5 rounded-sm bg-[rgb(var(--frame)/.2)] grid place-items-center text-ui shrink-0">+</span>
                <span>Add channel</span>
              </button>
            </div>
          )}
        </Section>
        {discussions.length > 0 && (
          <Section title="Discussions" open={showTalks} onToggle={() => setShowTalks(!showTalks)}>
            <div {...drag.zone(talkKey)}>{drag.rows(discussions, talkKey, (c) => channelRow(c))}</div>
          </Section>
        )}
        <Section title="My Agents" open={showDMs} onToggle={() => setShowDMs(!showDMs)}
          actions={[{ icon: 'plus', label: 'Add agent', onClick: () => openPanel({ kind: 'new' }) }]}>
          <div {...drag.zone('dm')}>
            {assistantDm && dmRow(assistantDm)}
            {drag.rows(movableDms, 'dm', dmRow)}
            {hints.agents && <SectionHint hint={hints.agents} />}
            <button className="sb-item" onClick={() => openPanel({ kind: 'new' })}>
              <span className="w-5 h-5 rounded-sm bg-[rgb(var(--frame)/.2)] grid place-items-center text-ui shrink-0">+</span>
              <span>Add agent</span>
            </button>
          </div>
        </Section>
        {archived > 0 && (
          <button className="sb-item" onClick={() => openPanel({ kind: 'archived' })}>
            <span className="w-5 inline-flex justify-center shrink-0"><Icon name="archive" size={15} /></span>
            <span>Archived</span><span className="ml-auto text-xs opacity-70">{archived}</span>
          </button>
        )}
        </>}
      </nav>
    </aside>
  );
}

/** The sidebar before the conversations arrive: section titles and rows of faint blocks on the purple. */
function SidebarSkeleton() {
  const section = (rows: number, avatar: boolean, seed: number) => (
    <>
      <div className="sb-section" aria-hidden><span className="px-3 flex"><Skeleton dark h={12} w={70 + seed * 6} /></span></div>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="sb-item tall pointer-events-none" aria-hidden>
          {avatar ? <Skeleton dark w={20} h={20} shape="md" /> : <Skeleton dark w={14} h={14} />}
          <Skeleton dark h={11} w={`${40 + ((i * 23 + seed * 11) % 40)}%`} />
        </div>
      ))}
    </>
  );
  return (
    <SkelBox label="Loading conversations…">
      <div className="sb-item pointer-events-none" aria-hidden><Skeleton dark w={16} h={16} /><Skeleton dark h={11} w="30%" /></div>
      {section(3, false, 1)}
      {section(6, true, 3)}
    </SkelBox>
  );
}
