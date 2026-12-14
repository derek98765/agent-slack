import { Button, Tabs } from './ui/Controls.tsx';
import { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { DUR, spring } from '../motion.ts';
import { Skeleton, SkelBox } from './Skeleton.tsx';
import { isHqChannel, onVacation, sidebarColumn, sidebarColumnOf, type ConversationWithMembers, type WorkspaceInfo } from 'shared';
import { useActivity, waitingByConversation } from '../activity.ts';
import { ago, useNow } from '../agentStatus.ts';
import { adminDm as findAdminDm, badgeFor, liveTurnsFor, useStore, visibleConversations, type ChatMode } from '../store.ts';
import { orderProjectChannels } from '../sidebarOrder.ts';
import { ChannelEnd, ChannelIcon, count, Fold, FoldMark, LaneTag, LayoutKey, ListItem, ProjectEnd, RowPresence, useDrag, useGrow, useLayoutKey } from './GroupBits.tsx';
import { AgentAvatar } from './Avatar.tsx';
import Icon from './Icon.tsx';
import { MoreButton, openMenuAt, openMenuUnder } from '../menu.tsx';
import { agentMenu, channelMenu, projectMenu, resolveMissingFolder } from '../menus.ts';
import { ownAgents, runAction, sidebarHints, type Hint } from '../onboarding.ts';
import { railMarks } from './Rail.tsx';
import WorkspaceAvatar from './WorkspaceAvatar.tsx';

interface SectionAction { icon: string; label: string; onClick: (e: React.MouseEvent<HTMLButtonElement>) => void; menu?: boolean }

/** The buttons that show on the right of a project's head while it's hovered or focused. */
function SectionActions({ actions }: { actions: SectionAction[] }) {
  if (!actions.length) return null;
  return (
    <span className="sb-section-actions">
      {actions.map((a) => (
        <Button appearance="plain" key={a.label} className="sb-section-action" onClick={a.onClick} data-tip={a.label} aria-label={a.label}
          {...(a.menu ? { 'aria-haspopup': 'menu' as const } : {})}>
          <Icon name={a.icon} size={13} />
        </Button>
      ))}
    </span>
  );
}

/** A collapsible sidebar section. It glides (`layout`) when a row comes or goes in a section above it (stage 36). One that comes and goes itself
 *  (Starred) sits in a `RowPresence` with `appears`: it grows in like a row arriving in a removed row's place. */
function Section({ ref, title, icon, open, onToggle, appears = false, children }: { ref?: React.Ref<HTMLDivElement>; title: string; icon: string; open: boolean; onToggle: () => void; appears?: boolean; children: React.ReactNode }) {
  const layoutDependency = useLayoutKey();
  const grow = useGrow(true);
  return (
    <motion.div ref={ref} layout="position" layoutDependency={layoutDependency} transition={spring} {...(appears ? grow : {})}>
      <div className="sb-section">
        <Button appearance="plain" className="sb-section-toggle" onClick={onToggle} aria-expanded={open}>
          <FoldMark icon={<Icon name={icon} size={14} />} open={open} />
          <span>{title}</span>
        </Button>
      </div>
      <Fold open={open}>{children}</Fold>
    </motion.div>
  );
}

/** The direct messages: no header, since they are the list (stage 56). `divided` draws a line over them, under Starred.
 *  They glide like a section when something over them comes or goes. */
function DmList({ divided, children }: { divided: boolean; children: React.ReactNode }) {
  const layoutDependency = useLayoutKey();
  return <motion.div className={divided ? 'sb-dms divided' : 'sb-dms'} layout="position" layoutDependency={layoutDependency} transition={spring}>{children}</motion.div>;
}

/** An explanation in place of an empty section, with the one button that fills it. */
function SectionHint({ hint }: { hint: Hint }) {
  return (
    <div className="sb-hint">
      <p>{hint.text}</p>
      <Button appearance="plain" className="sb-hint-btn" onClick={() => runAction(hint.action)}>
        {(hint.action.label === 'Create channel' || hint.action.label === 'Create agent') && <Icon name="plus" size={13} />}{hint.action.label}
      </Button>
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

/** The groups of the Chat list that fold. The direct messages were one, with a header, until stage 56. */
type SectionId = 'starred';
const SECTIONS_KEY = 'agent-chat.closedSections';
const SIDEBAR_AVATAR_SIZE = 22;
/** The folder of a project with no logo: smaller than a logo, in the same box so names stay in line. */
const SIDEBAR_FOLDER_SIZE = 14;
function readClosedSections(): SectionId[] {
  try { const v: unknown = JSON.parse(localStorage.getItem(SECTIONS_KEY) ?? '[]'); return Array.isArray(v) ? v.filter((x): x is SectionId => x === 'starred') : []; }
  catch { return []; }
}

/** Which of the Chat list's groups are closed, remembered in this browser. One saved as closed that no longer folds
 *  (the direct messages) shows open. */
function useClosedSections() {
  const [closed, setClosed] = useState<SectionId[]>(readClosedSections);
  const toggle = (id: SectionId) => setClosed((list) => {
    const next = list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
    try { localStorage.setItem(SECTIONS_KEY, JSON.stringify(next)); } catch { /* open again next time */ }
    return next;
  });
  return { isOpen: (id: SectionId) => !closed.includes(id), toggle };
}

/** In place of an empty list of projects. A channel needs a project, so its form makes one from just a name (stage 56). */
const NO_PROJECTS: Hint = { text: 'No projects yet. A project is a folder on this laptop that agents work in, with its own channels and board.', action: { label: 'Create channel', panel: { kind: 'newChannel' } } };

/** The two lists. Their ids are from before they were called Chat and Work (stage 56), so the list saved in a browser
 *  (`agent-chat.chatMode`) keeps working. */
const MODES: { id: ChatMode; label: string; icon: string }[] = [
  { id: 'general', label: 'Chat', icon: 'chat' },
  { id: 'projects', label: 'Work', icon: 'folder-open' },
];

/** Chat | Work at the top of the sidebar (stages 50 and 56): which list shows. A radio group: Tab reaches the picked one,
 *  the arrow keys, Home and End pick the other. Work carries what needs you in a project's threads (the red badge),
 *  else the working dot while an agent works in one. */
function ChatModeSwitch() {
  const mode = useStore((s) => s.chatMode);
  const setChatMode = useStore((s) => s.setChatMode);
  const conversations = useStore((s) => s.conversations);
  const unread = useStore((s) => s.unread);
  const liveTurns = useStore((s) => s.liveTurns);
  const items = useActivity((s) => s.items);
  const marks = railMarks(conversations, unread, waitingByConversation(items), liveTurns);
  const group = useRef<HTMLDivElement>(null);
  const onKeyDown = (e: React.KeyboardEvent) => {
    const at = MODES.findIndex((m) => m.id === mode), n = MODES.length;
    const to = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? (at + 1) % n
      : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? (at + n - 1) % n
      : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : null;
    if (to === null) return;
    e.preventDefault();
    setChatMode(MODES[to].id);
    group.current?.querySelectorAll('button')[to].focus();
  };
  const mark = marks.projects > 0 ? 'needs' : marks.projectsLive ? 'live' : null;
  return (
    <Tabs appearance="segmented" ref={group} className="frame" role="radiogroup" aria-label="Sidebar list" onKeyDown={onKeyDown}>
      {MODES.map((m) => {
        const marked = m.id === 'projects' ? mark : null;
        const label = marked === 'needs' ? `${m.label}, ${marks.projects} need you` : marked === 'live' ? `${m.label}, an agent is working` : undefined;
        return (
          <Button appearance="plain" key={m.id} type="button" role="radio" aria-checked={mode === m.id} tabIndex={mode === m.id ? 0 : -1}
            aria-label={label} onClick={() => setChatMode(m.id)}>
            <Icon name={m.icon} size={13} filled={mode === m.id} />
            <span className="truncate">{m.label}</span>
            {marked === 'needs' && <span key={marks.projects} className="sb-badge" aria-hidden>{count(marks.projects)}</span>}
            {marked === 'live' && <span className="sb-live shrink-0" aria-hidden />}
          </Button>
        );
      })}
    </Tabs>
  );
}

/** A project's threads in their order (`orderProjectChannels`) and what marks them: used by the sidebar's Projects
 *  list (stage 50). */
function useProjectThreads(ws: WorkspaceInfo) {
  const conversations = useStore((s) => s.conversations);
  const liveTurns = useStore((s) => s.liveTurns);
  const unread = useStore((s) => s.unread);
  const closedProjects = useStore((s) => s.closedProjects);
  const items = useActivity((s) => s.items);
  const waiting = waitingByConversation(items);
  const live = (c: ConversationWithMembers) => liveTurnsFor(liveTurns, c.id).length > 0;
  const needs = (c: ConversationWithMembers) => badgeFor(c, unread, waiting);
  const busy = (c: ConversationWithMembers) => needs(c) > 0 || live(c);
  const own = orderProjectChannels(visibleConversations(conversations).filter((c) => c.kind === 'group' && c.workspaceId === ws.id), busy);
  return {
    own, live, needs, unread,
    open: !closedProjects.includes(ws.id),
    needed: own.reduce((n, c) => n + needs(c), 0),
    unreadIn: own.reduce((n, c) => n + (unread[c.id] ?? 0), 0),
  };
}

/** The channels with no project that have no row in their notice: "Also #council (starred) and 2 archived." */
export function oldElsewhere(old: ConversationWithMembers[]): string | null {
  const name = (c: ConversationWithMembers) => `#${c.title}`;
  const archived = old.filter((c) => c.archivedAt), starred = old.filter((c) => !c.archivedAt && c.starred);
  const bits = [...starred.map((c) => `${name(c)} (starred)`), ...(archived.length > 2 ? [`${archived.length} archived`] : archived.map((c) => `${name(c)} (archived)`))];
  if (!bits.length) return null;
  return `${archived.length + starred.length < old.length ? 'Also ' : ''}${new Intl.ListFormat('en').format(bits)}.`;
}

/** The sidebar (stages 48, 50 and 56): the Chat | Work switch, then one list. Chat: the direct messages, and while there
 *  are any, the channels with no project. Work: every project's group with its channels. */
export default function Sidebar() {
  const { conversations, activeId, trySelect, liveTurns, openPanel, unread, moveConversation, loaded, chatMode } = useStore();
  const convDrag = useDrag<ConversationWithMembers>('convId', sidebarColumn, moveConversation);
  const items = useActivity((s) => s.items);
  const sections = useClosedSections();
  const nav = useRef<HTMLElement>(null);
  const visible = visibleConversations(conversations);
  // Channels with no project, from before stage 56: no new ones are made, and they stay in a notice until the user deletes
  // them. A starred one is in Starred, and an archived one has no row: the notice names those (`elsewhere`).
  const old = conversations.filter(isHqChannel);
  const loose = old.filter((c) => !c.archivedAt);
  const elsewhere = oldElsewhere(old);
  const starred = sidebarColumnOf(loose, 'starred');
  // The Manager's DM is always the first row and doesn't move.
  const assistantDm = findAdminDm(visible);
  const movableDms = sidebarColumnOf(visible, 'dm');
  const dms = assistantDm ? [assistantDm, ...movableDms] : movableDms;
  const hints = sidebarHints({ ownAgentCount: ownAgents(dms.flatMap((c) => c.members)).length });
  const waiting = waitingByConversation(items);
  const live = (c: ConversationWithMembers) => liveTurnsFor(liveTurns, c.id).length > 0;
  const needs = (c: ConversationWithMembers) => badgeFor(c, unread, waiting);
  const busy = (c: ConversationWithMembers) => needs(c) > 0 || live(c);
  // The busy ones first, then each by newest message, like a project's threads.
  const channels = orderProjectChannels(loose.filter((c) => !sidebarColumn(c)), busy);
  // They also glide when their activity order changes (`ListItem`'s `order`).
  const channelOrder = channels.map((c) => c.id).join(' ');
  // What makes the rows, groups and sections glide, all together (`LayoutKey`): which conversations and projects there
  // are, and which list each is in.
  const layoutKey = useStore((s) => `${visibleConversations(s.conversations).map((c) => `${c.id}:${c.workspaceId ?? ''}:${sidebarColumn(c) ?? ''}`).sort().join(' ')}|${s.workspaces.map((w) => w.id).sort().join(' ')}`);
  // Slack-style: any unread reply makes the row bold.
  const rowClass = (c: ConversationWithMembers) =>
    `sb-item ${activeId === c.id ? 'active' : ''} ${(unread[c.id] ?? 0) > 0 || needs(c) > 0 ? 'unread' : ''}`;

  // The open conversation's row comes into view, also after switching lists. A row already in view stays put, so a
  // click in the sidebar never scrolls it. Waits for a group opened for it to finish folding.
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
  }, [activeId, loaded, chatMode]);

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
        <AgentAvatar agent={c.members[0]} size={SIDEBAR_AVATAR_SIZE} badge={false} className="rounded-sm bg-white/90 grid place-items-center shrink-0 overflow-hidden" />
        <span className="truncate">{c.title}</span>
        {onVacation(c.members[0]) && <span className="shrink-0" data-tip="On vacation: won't reply" aria-label="On vacation">🌴</span>}
        {c.members[0]?.admin && <span className="app-badge" data-tip="The Manager: sets up the app for you and runs every channel">Manager</span>}
        <DmEnd live={live(c)} badge={needs(c)} />
      </Button>
      {c.members[0] && <MoreButton items={() => agentMenu(c.members[0])} label={`${c.title}: more actions`} />}
    </div>
  );

  return (
    <aside className="sb on-frame flex flex-col min-h-0 min-w-0 bg-(image:--sb-grad) text-(--sb-text)">
      <div className="sb-head">
        <ChatModeSwitch />
      </div>
      {/* With no agents yet, the hint in the list has its own Create agent button instead. */}
      {(chatMode === 'projects' || !loaded || !hints.agents) && (
        <Button type="button" appearance="plain" className="sb-hint-btn sb-create mx-4 shrink-0 self-stretch justify-center" onClick={() => openPanel({ kind: chatMode === 'projects' ? 'addWorkspace' : 'new' })}>
          <Icon name="plus" size={13} />{chatMode === 'projects' ? 'Create project' : 'Create agent'}
        </Button>
      )}
      <nav ref={nav} className="relative flex-1 overflow-y-auto py-2 dark-scroll" aria-label={chatMode === 'projects' ? 'Work' : 'Chat'}>
        <LayoutKey.Provider value={layoutKey}>
        {!loaded ? <SidebarSkeleton mode={chatMode} /> : chatMode === 'projects' ? <ProjectsList /> : <>
        {/* Both come and go with their channels: they grow in over the others (`nav` is `relative`). */}
        <RowPresence>
          {old.length > 0 && (
            <ListItem key="old" late className="sb-old" role="group" aria-label="Channels with no project">
              <p className="sb-hint">{old.length === 1 ? '1 channel has' : `${old.length} channels have`} no project. Channels now belong to a project, under Work.</p>
              <div className="relative">
                <RowPresence>
                  {channels.map((c) => <ListItem key={c.id} order={channelOrder}>{channelRow(c)}</ListItem>)}
                </RowPresence>
              </div>
              <div className="sb-hint">
                {elsewhere && <p>{elsewhere}</p>}
                <Button appearance="plain" className="sb-hint-btn" onClick={() => openPanel({ kind: 'hqChannels' })}>Delete…</Button>
              </div>
            </ListItem>
          )}
          {starred.length > 0 && (
            <Section key="starred" appears title="Starred" icon="star" open={sections.isOpen('starred')} onToggle={() => sections.toggle('starred')}>
              <div className="relative" {...convDrag.zone('starred')}>{convDrag.rows(starred, 'starred', (c) => channelRow(c, true))}</div>
            </Section>
          )}
        </RowPresence>
        <DmList divided={starred.length > 0}>
          <div className="relative" {...convDrag.zone('dm')}>
            {assistantDm && dmRow(assistantDm)}
            {convDrag.rows(movableDms, 'dm', dmRow)}
            {hints.agents && <SectionHint hint={hints.agents} />}
          </div>
        </DmList>
        </>}
        </LayoutKey.Provider>
      </nav>
    </aside>
  );
}

/** Projects appear in their saved drag order. Each project controls its own threads. */
function ProjectsList() {
  const workspaces = useStore((s) => s.workspaces);
  const moveWorkspace = useStore((s) => s.moveWorkspace);
  const drag = useDrag<WorkspaceInfo>('wsId', () => 'projects', moveWorkspace);
  if (workspaces.length === 0) {
    return <SectionHint hint={NO_PROJECTS} />;
  }
  return (
    <div className="relative" {...drag.zone('projects')}>
      {drag.rows(workspaces, 'projects', (ws) => <SidebarProject ws={ws} dragging={drag.dragId === ws.id} dragProps={drag.row(ws)} />)}
    </div>
  );
}

/** One project in the sidebar: its head (logo and name; on hover Create channel and ⋯; a closed one ends with its marks)
 *  and its threads. A thread row keeps its name, lane tag and one mark; its time shows on hover. */
function SidebarProject({ ws, dragging, dragProps }: { ws: WorkspaceInfo; dragging: boolean; dragProps: object }) {
  const activeId = useStore((s) => s.activeId);
  const trySelect = useStore((s) => s.trySelect);
  const toggleProject = useStore((s) => s.toggleProject);
  const openPanel = useStore((s) => s.openPanel);
  const now = useNow();
  const { own, live, needs, unread, open, needed, unreadIn } = useProjectThreads(ws);
  const createLabel = `Create channel in ${ws.name}`;
  const nothing: Hint = { text: 'Nothing here yet.', action: { label: 'Create channel', panel: { kind: 'newChannel', workspaceId: ws.id } } };
  // The threads glide only when their order changes: when the group itself moves (a drop), they go with it.
  const order = own.map((c) => c.id).join(' ');
  return (
    <div className={`sb-proj ${dragging ? 'dragging' : ''}`}>
      <div className="sb-section sb-proj-head" onContextMenu={(e) => openMenuAt(e, projectMenu(ws))} {...dragProps}>
        <Button appearance="plain" className={`sb-section-toggle ${!open && (needed > 0 || unreadIn > 0) ? 'unread' : ''}`} onClick={() => toggleProject(ws.id)}
          aria-expanded={open} data-tip={`${ws.name}\n${ws.path ?? 'Folder not set on this laptop'}`} data-tip-side="right">
          <FoldMark size={SIDEBAR_AVATAR_SIZE} open={open} icon={ws.logo
            ? <WorkspaceAvatar ws={ws} size={SIDEBAR_AVATAR_SIZE} />
            : <Icon name={open ? 'folder-open' : 'folder'} size={SIDEBAR_FOLDER_SIZE} />} />
          <span className="sb-proj-name truncate">{ws.name}</span>
          {!open && <ProjectEnd live={own.some(live)} needs={needed} unread={unreadIn} />}
        </Button>
        {ws.missing && (
          <Button appearance="plain" className="sb-section-action sb-proj-warn" onClick={() => void resolveMissingFolder(ws)}
            data-tip="Folder missing: fix it" aria-label={`${ws.name}'s folder is missing: fix it`}>
            <Icon name="warning" size={13} />
          </Button>
        )}
        <SectionActions actions={[
          { icon: 'write', label: createLabel, onClick: () => openPanel({ kind: 'newChannel', workspaceId: ws.id }) },
          { icon: 'more', label: `${ws.name}: more actions`, menu: true, onClick: (e) => openMenuUnder(e.currentTarget, projectMenu(ws)) },
        ]} />
      </div>
      <Fold open={open}>
        <div className="sb-proj-rows relative">
          <RowPresence>
          {own.length === 0 && <ListItem key="hint" late><SectionHint hint={nothing} /></ListItem>}
          {own.map((c) => {
            const active = c.id === activeId;
            const isUnread = (unread[c.id] ?? 0) > 0 || needs(c) > 0;
            return (
              <ListItem key={c.id} order={order} className="sb-row" data-row-id={c.id} onContextMenu={(e) => openMenuAt(e, channelMenu(c))}>
                <Button appearance="plain" className={['sb-item sb-thread', active && 'active', isUnread && 'unread'].filter(Boolean).join(' ')}
                  onClick={() => void trySelect(c.id)} aria-current={active ? 'true' : undefined}>
                  <ChannelIcon c={c} />
                  <span className="truncate">{c.title}</span>
                  <LaneTag c={c} />
                  {c.lastMessageAt && <span className="sb-when">{ago(c.lastMessageAt, now)}</span>}
                  <span className="sb-end">
                    <ChannelEnd live={live(c)} needs={needs(c)} unread={unread[c.id] ?? 0} />
                  </span>
                </Button>
                <MoreButton items={() => channelMenu(c)} label={`#${c.title}: more actions`} />
              </ListItem>
            );
          })}
          </RowPresence>
        </div>
      </Fold>
    </div>
  );
}

/** The sidebar before the conversations arrive, as faint blocks on the purple: Chat's rows, or Work's projects with theirs. */
function SidebarSkeleton({ mode }: { mode: ChatMode }) {
  const section = (rows: number, avatar: boolean, seed: number, title = true) => (
    <>
      {title && <div className="sb-section" aria-hidden><span className="px-3 flex"><Skeleton dark h={11} w={63 + seed * 6} /></span></div>}
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="sb-item tall pointer-events-none" aria-hidden>
          {avatar ? <Skeleton dark w={18} h={18} shape="md" /> : <Skeleton dark w={13} h={13} />}
          <Skeleton dark h={10} w={`${40 + ((i * 23 + seed * 11) % 40)}%`} />
        </div>
      ))}
    </>
  );
  return (
    <SkelBox label="Loading conversations…">
      {mode === 'general' ? section(6, true, 3, false) : <>{section(4, false, 1)}{section(3, false, 3)}</>}
    </SkelBox>
  );
}
