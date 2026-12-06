import { Button } from './ui/Controls.tsx';
import { useEffect, useRef, useState, type DragEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { DUR, EASE_IN, EASE_OUT, spring } from '../motion.ts';
import { Skeleton, SkelBox } from './Skeleton.tsx';
import { onVacation, sidebarColumn, sidebarColumnOf, type ConversationWithMembers, type WorkspaceInfo } from 'shared';
import { useActivity, waitingByConversation } from '../activity.ts';
import { adminDm as findAdminDm, badgeFor, liveTurnsFor, useStore, visibleConversations } from '../store.ts';
import { orderProjectChannels, shownChannels } from '../sidebarOrder.ts';
import { CreateMenu } from './CreateMenu.tsx';
import { AgentAvatar } from './Avatar.tsx';
import Icon from './Icon.tsx';
import WorkspaceAvatar from './WorkspaceAvatar.tsx';
import { MoreButton, openMenuAt, openMenuUnder } from '../menu.tsx';
import { agentMenu, channelMenu, projectMenu, resolveMissingFolder } from '../menus.ts';
import { ownAgents, runAction, sidebarHints, type Hint } from '../onboarding.ts';

interface SectionAction { icon: string; label: string; onClick: (e: React.MouseEvent<HTMLButtonElement>) => void; menu?: boolean }

/** Rows that fold open and shut instead of jumping. */
function Fold({ open, children }: { open: boolean; children: React.ReactNode }) {
  return (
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
  );
}

/** The buttons that show on the right of a section or project row while it's hovered or focused. */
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

/** A group's icon, which turns into a chevron (down while open, right while closed) when its row is hovered or focused, like Slack. */
function FoldMark({ icon, open, size = 16 }: { icon: React.ReactNode; open: boolean; size?: number }) {
  return (
    <span className="sb-mark" style={{ width: size, height: size }} aria-hidden="true">
      <span className="sb-mark-icon">{icon}</span>
      <span className="sb-mark-chev"><Icon name={open ? 'chevron-down' : 'chevron-right'} size={14} /></span>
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

const count = (n: number) => (n > 99 ? '99+' : n);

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

/** A channel row's one mark on the right (stage 47): what needs you (red), else the working dot, else the unread count. */
function ChannelEnd({ live, needs, unread }: { live: boolean; needs: number; unread: number }) {
  if (needs > 0) return <span key={needs} className="sb-badge ml-auto" aria-label={`${needs} need you`}>{count(needs)}</span>;
  if (live) return <span className="sb-live ml-auto shrink-0" role="img" aria-label="An agent is working" />;
  if (unread > 0) return <span className="sb-count ml-auto shrink-0 text-xs" aria-label={`${unread} unread`}>{count(unread)}</span>;
  return null;
}

/** A closed project's row: a working dot when an agent is busy in any of its channels, and how many unread and
 *  needs-you items it holds (red when something needs you). */
function ProjectEnd({ live, needs, unread }: { live: boolean; needs: number; unread: number }) {
  const n = needs + unread;
  if (!live && !n) return null;
  return (
    <span className="sb-project-end ml-auto flex items-center gap-1.5 shrink-0">
      {live && <span className="sb-live" role="img" aria-label="An agent is working" />}
      {n > 0 && (needs > 0
        ? <span key={n} className="sb-badge" aria-label={`${n} unread or need you`}>{count(n)}</span>
        : <span className="sb-count text-xs" aria-label={`${n} unread`}>{count(n)}</span>)}
    </span>
  );
}

/** Where in a list the pointer is: the number of other draggable rows whose middle is above it. */
function dropIndex(e: DragEvent<HTMLElement>, attr: 'convId' | 'wsId', dragId: string): number {
  const sel = attr === 'convId' ? '[data-conv-id]' : '[data-ws-id]';
  const rows = [...e.currentTarget.querySelectorAll<HTMLElement>(sel)].filter((el) => el.dataset[attr] !== dragId);
  const i = rows.findIndex((el) => { const r = el.getBoundingClientRect(); return e.clientY < r.top + r.height / 2; });
  return i === -1 ? rows.length : i;
}

/** Drag-to-reorder with the task board's native drag events: Starred and the DMs (stage 37), and the projects
 *  (stage 47). A row only drops into its own list; the drop line shows where it lands. Mouse only for now. */
function useDrag<T extends { id: string }>(attr: 'convId' | 'wsId', keyOf: (item: T) => string | null, move: (id: string, index: number) => Promise<void>) {
  const [drag, setDrag] = useState<{ id: string; key: string } | null>(null);
  const [drop, setDrop] = useState<{ key: string; index: number } | null>(null);
  const end = () => { setDrag(null); setDrop(null); };
  const dataAttr = attr === 'convId' ? 'data-conv-id' : 'data-ws-id';
  /** Props for a draggable row. */
  const row = (item: T) => ({
    draggable: true,
    [dataAttr]: item.id,
    onDragStart: (e: DragEvent<HTMLElement>) => {
      const key = keyOf(item);
      if (!key) return;
      e.stopPropagation();
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', item.id);
      setDrag({ id: item.id, key });
    },
    onDragEnd: end,
  });
  /** Props for the element around a list's rows. */
  const zone = (key: string) => ({
    onDragOver: (e: DragEvent<HTMLElement>) => {
      if (drag?.key !== key) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      setDrop({ key, index: dropIndex(e, attr, drag.id) });
    },
    onDragLeave: (e: DragEvent<HTMLElement>) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrop((d) => (d?.key === key ? null : d));
    },
    onDrop: (e: DragEvent<HTMLElement>) => {
      if (drag?.key !== key) return;
      e.preventDefault();
      if (drop?.key === key) void move(drag.id, drop.index);
      end();
    },
  });
  /** The rows of a list with the drop line where the dragged row would land. */
  const rows = (list: T[], key: string, render: (item: T) => React.ReactNode) => {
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

/** The icon before a channel's name: # for a project's #general (and an old discussion), a branch for a work channel. */
function ChannelIcon({ c }: { c: ConversationWithMembers }) {
  return <span className="sb-icon opacity-70" aria-hidden><Icon name={c.taskId ? 'branch' : 'hash'} size={14} /></span>;
}

type SectionId = 'starred' | 'channels' | 'dms' | 'projects';
const SECTIONS_KEY = 'agent-chat.closedSections';
function readClosedSections(): SectionId[] {
  try { const v: unknown = JSON.parse(localStorage.getItem(SECTIONS_KEY) ?? '[]'); return Array.isArray(v) ? v.filter((x): x is SectionId => typeof x === 'string') : []; }
  catch { return []; }
}

/** Which of Starred, Channels, Direct messages and Projects are closed, remembered in this browser like the project groups. */
function useClosedSections() {
  const [closed, setClosed] = useState<SectionId[]>(readClosedSections);
  const toggle = (id: SectionId) => setClosed((list) => {
    const next = list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
    try { localStorage.setItem(SECTIONS_KEY, JSON.stringify(next)); } catch { /* open again next time */ }
    return next;
  });
  return { isOpen: (id: SectionId) => !closed.includes(id), toggle };
}

export default function Sidebar() {
  const { conversations, activeId, trySelect, liveTurns, openPanel, unread, moveConversation, loaded, workspaces, closedProjects, toggleProject, moveWorkspace } = useStore();
  const convDrag = useDrag<ConversationWithMembers>('convId', sidebarColumn, moveConversation);
  const wsDrag = useDrag<WorkspaceInfo>('wsId', () => 'projects', moveWorkspace);
  const items = useActivity((s) => s.items);
  const sections = useClosedSections();
  // Projects whose "Show more" is open, until the app reloads.
  const [expanded, setExpanded] = useState<string[]>([]);
  const nav = useRef<HTMLElement>(null);
  const visible = visibleConversations(conversations);
  const channels = visible.filter((c) => c.kind === 'group');
  const starred = sidebarColumnOf(channels, 'starred');
  // The Manager's DM is always the first row and doesn't move.
  const assistantDm = findAdminDm(visible);
  const movableDms = sidebarColumnOf(visible, 'dm');
  const dms = assistantDm ? [assistantDm, ...movableDms] : movableDms;
  const hints = sidebarHints({ hasWorkspace: workspaces.length > 0, channelCount: channels.length, ownAgentCount: ownAgents(dms.flatMap((c) => c.members)).length });
  const waiting = waitingByConversation(items);
  const live = (c: ConversationWithMembers) => liveTurnsFor(liveTurns, c.id).length > 0;
  const needs = (c: ConversationWithMembers) => badgeFor(c, unread, waiting);
  const busy = (c: ConversationWithMembers) => needs(c) > 0 || live(c);
  // Channels with no project (stage 48). For now they get their own group above Projects, ordered like a project's.
  const loose = orderProjectChannels(channels.filter((c) => !c.workspaceId), busy);
  const projectName = (id: string | null) => workspaces.find((w) => w.id === id)?.name ?? '';
  // Slack-style: any unread reply makes the row bold.
  const rowClass = (c: ConversationWithMembers) =>
    `sb-item ${activeId === c.id ? 'active' : ''} ${(unread[c.id] ?? 0) > 0 || needs(c) > 0 ? 'unread' : ''}`;

  // The open conversation's row comes into view, also after its group opened for a link (once the fold is done). A row
  // already in view stays put, so a click in the sidebar never scrolls it.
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

  /** `flat`: a row straight under a section title (Starred, Channels), not nested in a project. */
  const channelRow = (c: ConversationWithMembers, inStarred = false, flat = inStarred) => (
    <div key={c.id} className={`sb-row ${convDrag.dragId === c.id ? 'dragging' : ''}`} data-row-id={c.id} onContextMenu={(e) => openMenuAt(e, channelMenu(c))}
      {...(inStarred ? convDrag.row(c) : {})}>
      <Button appearance="plain" className={`${rowClass(c)} ${flat ? '' : 'nested'}`} onClick={() => void trySelect(c.id)}>
        <ChannelIcon c={c} />
        <span className="truncate">{c.title}</span>
        {inStarred && c.workspaceId && <span className="sb-project-tag">{projectName(c.workspaceId)}</span>}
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

  const projectGroup = (ws: WorkspaceInfo) => {
    const own = orderProjectChannels(channels.filter((c) => c.workspaceId === ws.id), busy);
    const open = !closedProjects.includes(ws.id);
    const more = expanded.includes(ws.id);
    const { shown, hidden } = shownChannels(own, (c) => busy(c) || c.id === activeId, more);
    const canLess = more && own.length > shownChannels(own, (c) => busy(c) || c.id === activeId, false).shown.length;
    const needed = own.reduce((n, c) => n + needs(c), 0);
    const unreadIn = own.reduce((n, c) => n + (unread[c.id] ?? 0), 0);
    return (
      <div key={ws.id} className={`sb-project ${wsDrag.dragId === ws.id ? 'dragging' : ''}`}>
        <div className={`sb-section project ${ws.missing ? 'missing' : ''}`} onContextMenu={(e) => openMenuAt(e, projectMenu(ws))} {...wsDrag.row(ws)}>
          <Button appearance="plain" className={`sb-section-toggle ${!open && (needed > 0 || unreadIn > 0) ? 'unread' : ''}`} onClick={() => toggleProject(ws.id)} aria-expanded={open}
            data-tip={`${ws.name}\n${ws.path ?? 'Folder not set on this laptop'}`}>
            <FoldMark size={20} icon={ws.logo ? <WorkspaceAvatar ws={ws} size={20} /> : <Icon name={open ? 'folder-open' : 'folder'} size={20} />} open={open} />
            <span className="truncate">{ws.name}</span>
            {!open && <ProjectEnd live={own.some(live)} needs={needed} unread={unreadIn} />}
          </Button>
          {ws.missing && (
            <Button appearance="plain" className="sb-project-warn" onClick={() => void resolveMissingFolder(ws)}
              data-tip="Its folder was moved or deleted: fix it" aria-label={`${ws.name}'s folder is missing: fix it`}>
              <Icon name="warning" size={14} />
            </Button>
          )}
          <SectionActions actions={[
            { icon: 'plus', label: `Create channel in ${ws.name}`, onClick: () => openPanel({ kind: 'newChannel', workspaceId: ws.id }) },
            { icon: 'more', label: `${ws.name}: more actions`, menu: true, onClick: (e) => openMenuUnder(e.currentTarget, projectMenu(ws)) },
          ]} />
        </div>
        <Fold open={open}>
          {shown.map((c) => (
            <motion.div key={c.id} layout="position" transition={spring}>{channelRow(c)}</motion.div>
          ))}
          {hidden > 0 && (
            <Button appearance="plain" className="sb-item nested sb-more" onClick={() => setExpanded((x) => [...x, ws.id])}>Show more ({hidden})</Button>
          )}
          {canLess && (
            <Button appearance="plain" className="sb-item nested sb-more" onClick={() => setExpanded((x) => x.filter((id) => id !== ws.id))}>Show less</Button>
          )}
        </Fold>
      </div>
    );
  };

  return (
    <aside className="on-frame flex flex-col min-h-0 min-w-0 bg-(image:--sb-grad) text-(--sb-text)">
      <div className="sb-head">
        <h2 className="sb-title">Chats</h2>
        <CreateMenu />
      </div>
      <nav ref={nav} className="flex-1 overflow-y-auto py-2 dark-scroll" aria-label="Chats">
        {!loaded ? <SidebarSkeleton /> : <>
        {starred.length > 0 && (
          <Section title="Starred" icon="star" open={sections.isOpen('starred')} onToggle={() => sections.toggle('starred')}>
            <div {...convDrag.zone('starred')}>{convDrag.rows(starred, 'starred', (c) => channelRow(c, true))}</div>
          </Section>
        )}
        {loose.length > 0 && (
          <Section title="Channels" icon="hash" open={sections.isOpen('channels')} onToggle={() => sections.toggle('channels')}
            actions={[{ icon: 'plus', label: 'Create channel', onClick: () => openPanel({ kind: 'newChannel' }) }]}>
            {loose.map((c) => (
              <motion.div key={c.id} layout="position" transition={spring}>{channelRow(c, false, true)}</motion.div>
            ))}
          </Section>
        )}
        <Section title="Projects" icon="folder" open={sections.isOpen('projects')} onToggle={() => sections.toggle('projects')}
          actions={[{ icon: 'plus', label: 'Create project', onClick: () => openPanel({ kind: 'addWorkspace' }) }]}>
          {!workspaces.length && hints.channels ? <SectionHint hint={hints.channels} /> : (
            <div {...wsDrag.zone('projects')}>{wsDrag.rows(workspaces, 'projects', projectGroup)}</div>
          )}
        </Section>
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
