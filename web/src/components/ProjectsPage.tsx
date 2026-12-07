import { useEffect, useRef } from 'react';
import { motion } from 'motion/react';
import type { ConversationWithMembers, WorkspaceInfo } from 'shared';
import { useActivity, waitingByConversation } from '../activity.ts';
import { ago, useNow } from '../agentStatus.ts';
import { MoreButton, openMenuAt, openMenuUnder } from '../menu.tsx';
import { channelMenu, projectMenu, resolveMissingFolder } from '../menus.ts';
import { DUR, spring } from '../motion.ts';
import { orderProjectChannels } from '../sidebarOrder.ts';
import { badgeFor, liveTurnsFor, useStore, visibleConversations } from '../store.ts';
import { ChannelEnd, ChannelIcon, Fold, FoldMark, LaneTag, ProjectEnd, useDrag } from './GroupBits.tsx';
import Icon from './Icon.tsx';
import { SkelBox, Skeleton } from './Skeleton.tsx';
import { Button, IconButton } from './ui/Controls.tsx';
import WorkspaceAvatar from './WorkspaceAvatar.tsx';

/** The Projects rail item (stage 48): every project as a group with its threads, in the order you dragged them into.
 *  A thread opens in Chat; coming back, the open one is marked. Groups open and close like the sidebar's, and which
 *  are closed is remembered in this browser (the store's `closedProjects`). */
export default function ProjectsPage() {
  const loaded = useStore((s) => s.loaded);
  const workspaces = useStore((s) => s.workspaces);
  const activeId = useStore((s) => s.activeId);
  const openPanel = useStore((s) => s.openPanel);
  const moveWorkspace = useStore((s) => s.moveWorkspace);
  const drag = useDrag<WorkspaceInfo>('wsId', () => 'projects', moveWorkspace, false);
  const page = useRef<HTMLElement>(null);

  // The open thread is marked when the page shows and whenever it changes (a link, Activity, search, Back): its group
  // opens if it was closed, and its row comes into view once the fold is done. Only then: a click that closes the group
  // afterwards keeps it closed, and the other closed groups stay as they are. A row already in view stays put.
  useEffect(() => {
    if (!loaded || !activeId) return;
    const s = useStore.getState();
    const ws = groupToOpen(s.conversations, s.closedProjects, activeId);
    if (ws) s.toggleProject(ws);
    const t = setTimeout(() => {
      const row = page.current?.querySelector<HTMLElement>(`[data-row-id="${CSS.escape(activeId)}"]`);
      if (!row || !page.current) return;
      const box = page.current.getBoundingClientRect(), r = row.getBoundingClientRect();
      if (r.top < box.top || r.bottom > box.bottom) row.scrollIntoView({ block: 'center' });
    }, ws ? DUR.slow * 1000 + 40 : 0);
    return () => clearTimeout(t);
  }, [loaded, activeId]);

  return (
    <main className="agents-page" ref={page}>
      <div className="agents-inner proj-inner">
        <header className="agents-head">
          <div className="min-w-0">
            <h1 className="agents-title">Projects</h1>
            {loaded && workspaces.length > 0 && (
              <p className="task-sub">{workspaces.length} {workspaces.length === 1 ? 'project' : 'projects'}</p>
            )}
          </div>
          <div className="agents-head-actions">
            <Button appearance="primary" className="agents-new inline-flex items-center gap-1.5" onClick={() => openPanel({ kind: 'addWorkspace' })}>
              <Icon name="plus" size={18} />Create project
            </Button>
          </div>
        </header>
        {!loaded ? <ProjectsSkeleton /> : workspaces.length === 0 ? (
          <div className="empty col">
            <span className="empty-title">No projects yet</span>
            <span className="empty-text">A project is a folder on this laptop that agents work in, with its own channels and board.</span>
            <Button className="mt-3" onClick={() => openPanel({ kind: 'addWorkspace' })}><Icon name="plus" size={16} />Create project</Button>
          </div>
        ) : (
          <div className="proj-list" {...drag.zone('projects')}>
            {drag.rows(workspaces, 'projects', (ws) => <ProjectGroup ws={ws} dragging={drag.dragId === ws.id} dragProps={drag.row(ws)} />)}
          </div>
        )}
      </div>
    </main>
  );
}

/** The closed group holding the open thread, which the page opens so the thread is marked; null when it has none or it
 *  is open (a DM or a channel with no project isn't on this page). */
export function groupToOpen(conversations: ConversationWithMembers[], closedProjects: string[], activeId: string | null): string | null {
  const c = conversations.find((x) => x.id === activeId);
  const ws = c?.kind === 'group' && !c.archivedAt ? c.workspaceId : null;
  return ws && closedProjects.includes(ws) ? ws : null;
}

/** One project: its head (logo, name, and on hover + and ⋯) and its threads. */
function ProjectGroup({ ws, dragging, dragProps }: { ws: WorkspaceInfo; dragging: boolean; dragProps: object }) {
  const conversations = useStore((s) => s.conversations);
  const liveTurns = useStore((s) => s.liveTurns);
  const unread = useStore((s) => s.unread);
  const activeId = useStore((s) => s.activeId);
  const closedProjects = useStore((s) => s.closedProjects);
  const toggleProject = useStore((s) => s.toggleProject);
  const openPanel = useStore((s) => s.openPanel);
  const openConversation = useStore((s) => s.openConversation);
  const items = useActivity((s) => s.items);
  const now = useNow();
  const waiting = waitingByConversation(items);
  const live = (c: ConversationWithMembers) => liveTurnsFor(liveTurns, c.id).length > 0;
  const needs = (c: ConversationWithMembers) => badgeFor(c, unread, waiting);
  const busy = (c: ConversationWithMembers) => needs(c) > 0 || live(c);
  const own = orderProjectChannels(visibleConversations(conversations).filter((c) => c.kind === 'group' && c.workspaceId === ws.id), busy);
  const open = !closedProjects.includes(ws.id);
  const needed = own.reduce((n, c) => n + needs(c), 0);
  const unreadIn = own.reduce((n, c) => n + (unread[c.id] ?? 0), 0);
  const createLabel = `Create channel in ${ws.name}`;

  return (
    <section className={`card proj-group ${dragging ? 'dragging' : ''}`} aria-label={ws.name}>
      <div className={`proj-head ${open ? 'open' : ''}`} onContextMenu={(e) => openMenuAt(e, projectMenu(ws))} {...dragProps}>
        <Button appearance="plain" className={`proj-toggle ${!open && (needed > 0 || unreadIn > 0) ? 'unread' : ''}`} onClick={() => toggleProject(ws.id)}
          aria-expanded={open} data-tip={`${ws.name}\n${ws.path ?? 'Folder not set on this laptop'}`}>
          <FoldMark size={24} icon={ws.logo ? <WorkspaceAvatar ws={ws} size={24} /> : <Icon name={open ? 'folder-open' : 'folder'} size={20} />} open={open} />
          <span className="proj-name truncate">{ws.name}</span>
          {!open && <ProjectEnd live={own.some(live)} needs={needed} unread={unreadIn} />}
        </Button>
        {ws.missing && (
          <Button appearance="plain" className="pill framed warn proj-warn" onClick={() => void resolveMissingFolder(ws)}
            data-tip="Its folder was moved or deleted: fix it" aria-label={`${ws.name}'s folder is missing: fix it`}>
            <Icon name="warning" size={14} />Folder missing
          </Button>
        )}
        <span className="proj-actions">
          <IconButton onClick={() => openPanel({ kind: 'newChannel', workspaceId: ws.id })} data-tip={createLabel} aria-label={createLabel}>
            <Icon name="write" size={18} />
          </IconButton>
          <IconButton onClick={(e) => openMenuUnder(e.currentTarget, projectMenu(ws))} data-tip={`${ws.name}: more actions`} aria-label={`${ws.name}: more actions`} aria-haspopup="menu">
            <Icon name="more" size={18} />
          </IconButton>
        </span>
      </div>
      <Fold open={open}>
        <div className="proj-rows">
          {own.length === 0 && (
            <p className="proj-none">
              Nothing here yet.
              <Button appearance="link" onClick={() => openPanel({ kind: 'newChannel', workspaceId: ws.id })}>Create channel</Button>
            </p>
          )}
          {own.map((c) => {
            const active = c.id === activeId;
            const isUnread = (unread[c.id] ?? 0) > 0 || needs(c) > 0;
            return (
              <motion.div key={c.id} layout="position" transition={spring} className="proj-row-wrap" data-row-id={c.id}
                onContextMenu={(e) => openMenuAt(e, channelMenu(c))}>
                <Button appearance="plain" className={['proj-row', active && 'active', isUnread && 'unread'].filter(Boolean).join(' ')}
                  onClick={() => void openConversation(c.id)} aria-current={active ? 'true' : undefined}>
                  <ChannelIcon c={c} size={16} />
                  <span className="truncate">{c.title}</span>
                  <LaneTag c={c} />
                  <span className="proj-row-end">
                    {c.lastMessageAt && <span className="proj-row-when">{ago(c.lastMessageAt, now)}</span>}
                    <ChannelEnd live={live(c)} needs={needs(c)} unread={unread[c.id] ?? 0} />
                  </span>
                </Button>
                <MoreButton items={() => channelMenu(c)} label={`#${c.title}: more actions`} />
              </motion.div>
            );
          })}
        </div>
      </Fold>
    </section>
  );
}

/** The page before the conversations arrive: two group cards with faint rows. */
function ProjectsSkeleton() {
  const group = (rows: number, seed: number) => (
    <div className="card proj-group" aria-hidden>
      <div className="proj-head open"><span className="proj-toggle"><Skeleton w={24} h={24} shape="md" /><Skeleton h={14} w={120 + seed * 20} /></span></div>
      <div className="proj-rows">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="proj-row"><Skeleton w={16} h={16} /><Skeleton h={12} w={`${30 + ((i * 23 + seed * 11) % 40)}%`} /></div>
        ))}
      </div>
    </div>
  );
  return <SkelBox label="Loading projects…" className="proj-list">{group(4, 1)}{group(3, 2)}</SkelBox>;
}
