import { Button } from './ui/Controls.tsx';
import { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { DUR, spring } from '../motion.ts';
import { Skeleton, SkelBox } from './Skeleton.tsx';
import { onVacation, sidebarColumn, sidebarColumnOf, type ConversationWithMembers } from 'shared';
import { useActivity, waitingByConversation } from '../activity.ts';
import { adminDm as findAdminDm, badgeFor, liveTurnsFor, useStore, visibleConversations } from '../store.ts';
import { orderProjectChannels } from '../sidebarOrder.ts';
import { CreateMenu } from './CreateMenu.tsx';
import { ChannelEnd, ChannelIcon, count, Fold, FoldMark, useDrag } from './GroupBits.tsx';
import { AgentAvatar } from './Avatar.tsx';
import Icon from './Icon.tsx';
import { MoreButton, openMenuAt } from '../menu.tsx';
import { agentMenu, channelMenu } from '../menus.ts';
import { ownAgents, runAction, sidebarHints, type Hint } from '../onboarding.ts';

interface SectionAction { icon: string; label: string; onClick: (e: React.MouseEvent<HTMLButtonElement>) => void; menu?: boolean }

/** The buttons that show on the right of a section's row while it's hovered or focused. */
function SectionActions({ actions }: { actions: SectionAction[] }) {
  if (!actions.length) return null;
  return (
    <span className="sb-section-actions">
      {actions.map((a) => (
        <Button appearance="plain" key={a.label} className="sb-section-action" onClick={a.onClick} data-tip={a.label} aria-label={a.label}
          {...(a.menu ? { 'aria-haspopup': 'menu' as const } : {})}>
          <Icon name={a.icon} size={14} />
        </Button>
      ))}
    </span>
  );
}

/** A collapsible sidebar section. Its actions (e.g. "+") show on the right while the header is hovered or focused. */
function Section({ title, icon, open, onToggle, actions = [], children }: { title: string; icon: string; open: boolean; onToggle: () => void; actions?: SectionAction[]; children: React.ReactNode }) {
  return (
    <>
      <div className="sb-section">
        <Button appearance="plain" className="sb-section-toggle" onClick={onToggle} aria-expanded={open}>
          <FoldMark icon={<Icon name={icon} size={16} />} open={open} />
          <span>{title}</span>
        </Button>
        <SectionActions actions={actions} />
      </div>
      <Fold open={open}>{children}</Fold>
    </>
  );
}

/** An explanation in place of an empty section, with the one button that fills it. */
function SectionHint({ hint }: { hint: Hint }) {
  return (
    <div className="sb-hint">
      <p>{hint.text}</p>
      <Button appearance="plain" className="sb-hint-btn" onClick={() => runAction(hint.action)}>{hint.action.label}</Button>
    </div>
  );
}

/** A DM row's end: the live dot and the red badge (every unread reply, plus what waits for you). */
function DmEnd({ live, badge }: { live: boolean; badge: number }) {
  if (!live && !badge) return null;
  return (
    <span className="ml-auto flex items-center gap-1.5 shrink-0">
      {live && <span className="sb-live" />}
      {badge > 0 && <span key={badge} className="sb-badge" aria-label={`${badge} unread`}>{count(badge)}</span>}
    </span>
  );
}

type SectionId = 'channels' | 'starred' | 'dms';
const SECTIONS_KEY = 'agent-chat.closedSections';
function readClosedSections(): SectionId[] {
  try { const v: unknown = JSON.parse(localStorage.getItem(SECTIONS_KEY) ?? '[]'); return Array.isArray(v) ? v.filter((x): x is SectionId => typeof x === 'string') : []; }
  catch { return []; }
}

/** Which of Channels, Starred and Direct messages are closed, remembered in this browser. */
function useClosedSections() {
  const [closed, setClosed] = useState<SectionId[]>(readClosedSections);
  const toggle = (id: SectionId) => setClosed((list) => {
    const next = list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
    try { localStorage.setItem(SECTIONS_KEY, JSON.stringify(next)); } catch { /* open again next time */ }
    return next;
  });
  return { isOpen: (id: SectionId) => !closed.includes(id), toggle };
}

/** In place of an empty Channels group. */
const NO_CHANNELS: Hint = { text: 'Channels are chats with no project: ideas, planning, thinking a task through.', action: { label: 'Create channel', panel: { kind: 'newChannel' } } };

/** The sidebar is for chats (stage 48): Channels (no project), Starred (some of those) and Direct messages. A project's
 *  threads are on the Projects page. */
export default function Sidebar() {
  const { conversations, activeId, trySelect, liveTurns, openPanel, unread, moveConversation, loaded } = useStore();
  const convDrag = useDrag<ConversationWithMembers>('convId', sidebarColumn, moveConversation);
  const items = useActivity((s) => s.items);
  const sections = useClosedSections();
  const nav = useRef<HTMLElement>(null);
  const visible = visibleConversations(conversations);
  // Only channels with no project; a starred one moves to Starred, like Slack.
  const loose = visible.filter((c) => c.kind === 'group' && !c.workspaceId);
  const starred = sidebarColumnOf(loose, 'starred');
  // The Manager's DM is always the first row and doesn't move.
  const assistantDm = findAdminDm(visible);
  const movableDms = sidebarColumnOf(visible, 'dm');
  const dms = assistantDm ? [assistantDm, ...movableDms] : movableDms;
  const hints = sidebarHints({ hasWorkspace: true, channelCount: loose.length, ownAgentCount: ownAgents(dms.flatMap((c) => c.members)).length });
  const waiting = waitingByConversation(items);
  const live = (c: ConversationWithMembers) => liveTurnsFor(liveTurns, c.id).length > 0;
  const needs = (c: ConversationWithMembers) => badgeFor(c, unread, waiting);
  const busy = (c: ConversationWithMembers) => needs(c) > 0 || live(c);
  // The busy ones first, then each by newest message, like a project's threads.
  const channels = orderProjectChannels(loose.filter((c) => !sidebarColumn(c)), busy);
  // Slack-style: any unread reply makes the row bold.
  const rowClass = (c: ConversationWithMembers) =>
    `sb-item ${activeId === c.id ? 'active' : ''} ${(unread[c.id] ?? 0) > 0 || needs(c) > 0 ? 'unread' : ''}`;

  // The open conversation's row comes into view. A row already in view stays put, so a click in the sidebar never
  // scrolls it. A project's thread has no row here: the Projects page marks it.
  useEffect(() => {
    if (!activeId || !loaded) return;
    const t = setTimeout(() => {
      const box = nav.current;
      const rows = [...(box?.querySelectorAll<HTMLElement>(`[data-row-id="${CSS.escape(activeId)}"]`) ?? [])];
      if (!box || !rows.length) return;
      const b = box.getBoundingClientRect();
      if (rows.some((r) => { const x = r.getBoundingClientRect(); return x.top >= b.top && x.bottom <= b.bottom; })) return;
      rows[0].scrollIntoView({ block: 'nearest' });
    }, DUR.slow * 1000 + 40);
    return () => clearTimeout(t);
  }, [activeId, loaded]);

  const channelRow = (c: ConversationWithMembers, inStarred = false) => (
    <div key={c.id} className={`sb-row ${convDrag.dragId === c.id ? 'dragging' : ''}`} data-row-id={c.id} onContextMenu={(e) => openMenuAt(e, channelMenu(c))}
      {...(inStarred ? convDrag.row(c) : {})}>
      <Button appearance="plain" className={rowClass(c)} onClick={() => void trySelect(c.id)}>
        <ChannelIcon c={c} />
        <span className="truncate">{c.title}</span>
        <ChannelEnd live={live(c)} needs={needs(c)} unread={unread[c.id] ?? 0} />
      </Button>
      <MoreButton items={() => channelMenu(c)} label={`#${c.title}: more actions`} />
    </div>
  );
  const dmRow = (c: ConversationWithMembers) => (
    <div key={c.id} className={`sb-row ${convDrag.dragId === c.id ? 'dragging' : ''}`} data-row-id={c.id} onContextMenu={(e) => c.members[0] && openMenuAt(e, agentMenu(c.members[0]))}
      {...(c.id === assistantDm?.id ? {} : convDrag.row(c))}>
      <Button appearance="plain" className={`${rowClass(c)} tall`} onClick={() => void trySelect(c.id)}>
        <AgentAvatar agent={c.members[0]} size={24} badge={false} className="rounded-sm bg-white/90 grid place-items-center shrink-0 overflow-hidden" />
        <span className="truncate">{c.title}</span>
        {onVacation(c.members[0]) && <span className="shrink-0" data-tip="On vacation: won't reply" aria-label="On vacation">🌴</span>}
        {c.members[0]?.admin && <span className="app-badge" data-tip="The Manager: sets up the app for you and runs every channel">Manager</span>}
        <DmEnd live={live(c)} badge={needs(c)} />
      </Button>
      {c.members[0] && <MoreButton items={() => agentMenu(c.members[0])} label={`${c.title}: more actions`} />}
    </div>
  );

  return (
    <aside className="on-frame flex flex-col min-h-0 min-w-0 bg-(image:--sb-grad) text-(--sb-text)">
      <div className="sb-head">
        <h2 className="sb-title">Chats</h2>
        <CreateMenu />
      </div>
      <nav ref={nav} className="flex-1 overflow-y-auto py-2 dark-scroll" aria-label="Chats">
        {!loaded ? <SidebarSkeleton /> : <>
        <Section title="Channels" icon="hash" open={sections.isOpen('channels')} onToggle={() => sections.toggle('channels')}
          actions={[{ icon: 'plus', label: 'Create channel', onClick: () => openPanel({ kind: 'newChannel' }) }]}>
          {channels.map((c) => (
            <motion.div key={c.id} layout="position" transition={spring}>{channelRow(c)}</motion.div>
          ))}
          {!loose.length && <SectionHint hint={NO_CHANNELS} />}
        </Section>
        {starred.length > 0 && (
          <Section title="Starred" icon="star" open={sections.isOpen('starred')} onToggle={() => sections.toggle('starred')}>
            <div {...convDrag.zone('starred')}>{convDrag.rows(starred, 'starred', (c) => channelRow(c, true))}</div>
          </Section>
        )}
        <Section title="Direct messages" icon="chat" open={sections.isOpen('dms')} onToggle={() => sections.toggle('dms')}
          actions={[{ icon: 'plus', label: 'Create agent', onClick: () => openPanel({ kind: 'new' }) }]}>
          <div {...convDrag.zone('dm')}>
            {assistantDm && dmRow(assistantDm)}
            {convDrag.rows(movableDms, 'dm', dmRow)}
            {hints.agents && <SectionHint hint={hints.agents} />}
          </div>
        </Section>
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
      {section(5, false, 1)}
      {section(4, true, 3)}
    </SkelBox>
  );
}
