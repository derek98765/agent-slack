import { motion } from 'motion/react';
import type { Agent, ConversationWithMembers, LiveTurn, WorkspaceInfo } from 'shared';
import { useActivity, waitingByConversation } from '../activity.ts';
import { ago, useNow } from '../agentStatus.ts';
import { shortenPath } from '../format.ts';
import { openMenuAt } from '../menu.tsx';
import { channelMenu, projectMenu, resolveMissingFolder } from '../menus.ts';
import { spring } from '../motion.ts';
import { orderProjectChannels } from '../sidebarOrder.ts';
import { badgeFor, liveTurnsFor, useStore, visibleConversations } from '../store.ts';
import { AgentAvatar } from './Avatar.tsx';
import { ChannelEnd, ChannelIcon, LaneTag } from './GroupBits.tsx';
import Icon from './Icon.tsx';
import { SkelBox, Skeleton } from './Skeleton.tsx';
import { Button, Card } from './ui/Controls.tsx';
import WorkspaceAvatar from './WorkspaceAvatar.tsx';

/** Home (stage 50; the Projects page of stage 48): the first row of Chat's Projects list, shown in Chat's main pane.
 *  An overview: every project as a card, two to a row (one when the pane is too narrow), in the projects' saved order.
 *  The full lists, drag to reorder and folding are the sidebar's. */
export default function ProjectsPage() {
  const loaded = useStore((s) => s.loaded);
  const workspaces = useStore((s) => s.workspaces);
  const openPanel = useStore((s) => s.openPanel);

  return (
    <main className="agents-page">
      <div className="agents-inner proj-inner">
        <header className="agents-head">
          <div className="min-w-0">
            <h1 className="agents-title">Home</h1>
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
            <Button className="mt-3 inline-flex items-center gap-1.5" onClick={() => openPanel({ kind: 'addWorkspace' })}><Icon name="plus" size={16} />Create project</Button>
          </div>
        ) : (
          <div className="proj-grid">
            {workspaces.map((ws) => <ProjectCard key={ws.id} ws={ws} />)}
          </div>
        )}
      </div>
    </main>
  );
}

/** A project's threads in their order (`orderProjectChannels`) and what marks them: used by the sidebar's Projects
 *  list (stage 50). */
export function useProjectThreads(ws: WorkspaceInfo) {
  const conversations = useStore((s) => s.conversations);
  const liveTurns = useStore((s) => s.liveTurns);
  const unread = useStore((s) => s.unread);
  const closedProjects = useStore((s) => s.closedProjects);
  const items = useActivity((s) => s.items);
  const waiting = waitingByConversation(items);
  const live = (c: ConversationWithMembers) => liveTurnsFor(liveTurns, c.id).length > 0;
  const needs = (c: ConversationWithMembers) => badgeFor(c, unread, waiting);
  const busy = (c: ConversationWithMembers) => needs(c) > 0 || live(c);
  const own = orderProjectChannels(projectChannels(conversations, ws.id), busy);
  return {
    own, live, needs, unread,
    open: !closedProjects.includes(ws.id),
    needed: own.reduce((n, c) => n + needs(c), 0),
    unreadIn: own.reduce((n, c) => n + (unread[c.id] ?? 0), 0),
  };
}

/** How many channels a Home card lists. */
export const CARD_CHANNELS = 3;

const projectChannels = (conversations: ConversationWithMembers[], wsId: string) =>
  visibleConversations(conversations).filter((c) => c.kind === 'group' && c.workspaceId === wsId);

/** What a Home card shows for a project's channels: the few with the newest activity (#general has no fixed place),
 *  where "Go to project" goes (the newest message, else #general), when it was last active, and every agent working in
 *  it now (first started first). */
export function homeCard(channels: ConversationWithMembers[], liveTurns: Record<string, LiveTurn>) {
  const at = (c: ConversationWithMembers) => c.lastMessageAt ?? c.createdAt;
  const byNewest = [...channels].sort((a, b) => at(b).localeCompare(at(a)));
  const active = channels.filter((c) => c.lastMessageAt).sort((a, b) => b.lastMessageAt!.localeCompare(a.lastMessageAt!));
  const working: Agent[] = [];
  for (const t of Object.values(liveTurns).sort((x, y) => (x.startedAt ?? '').localeCompare(y.startedAt ?? ''))) {
    const agent = channels.find((c) => c.id === t.conversationId)?.members.find((m) => m.id === t.agentId);
    if (agent && !working.some((a) => a.id === agent.id)) working.push(agent);
  }
  return {
    recent: byNewest.slice(0, CARD_CHANNELS),
    target: active[0] ?? channels.find((c) => c.isMain) ?? byNewest[0] ?? null,
    lastActive: active[0]?.lastMessageAt ?? null,
    working,
  };
}

/** "Builder is working", "Builder and Ada are working", "Builder, Ada and Lin are working". */
export function workingLabel(agents: Pick<Agent, 'name'>[]): string {
  const names = agents.map((a) => a.name);
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0] ?? '';
  return `${list} ${names.length === 1 ? 'is' : 'are'} working`;
}

/** One project: its head (logo, name, folder, last activity, who works in it now and Go to project) and its most
 *  recent channels. */
function ProjectCard({ ws }: { ws: WorkspaceInfo }) {
  const conversations = useStore((s) => s.conversations);
  const liveTurns = useStore((s) => s.liveTurns);
  const unread = useStore((s) => s.unread);
  const openConversation = useStore((s) => s.openConversation);
  const openPanel = useStore((s) => s.openPanel);
  const items = useActivity((s) => s.items);
  const waiting = waitingByConversation(items);
  const now = useNow();
  const channels = projectChannels(conversations, ws.id);
  const { recent, target, lastActive, working } = homeCard(channels, liveTurns);
  const path = ws.path ? shortenPath(ws.path) : 'Folder not set on this laptop';
  const shown = working.slice(0, 3);

  return (
    <Card as="section" large className="proj-card" aria-label={ws.name}>
      <div className="proj-card-head" onContextMenu={(e) => openMenuAt(e, projectMenu(ws))}>
        <span className="proj-card-logo"><WorkspaceAvatar ws={ws} size={40} /></span>
        <div className="proj-card-id">
          <div className="proj-card-title">
            <h2 className="proj-name truncate">{ws.name}</h2>
            {ws.missing && (
              <Button appearance="plain" className="pill framed warn proj-warn" onClick={() => void resolveMissingFolder(ws)}
                data-tip="Its folder was moved or deleted: fix it" aria-label={`${ws.name}'s folder is missing: fix it`}>
                <Icon name="warning" size={14} />Folder missing
              </Button>
            )}
          </div>
          <p className="proj-card-meta">
            <span className="truncate" data-tip={ws.path ?? undefined}>{path}</span>
            {lastActive && <span className="proj-card-when">Active {ago(lastActive, now)}</span>}
          </p>
        </div>
        <div className="proj-card-end">
          {working.length > 0 && (
            <span className="avatar-stack proj-working" role="img" aria-label={workingLabel(working)} data-tip={workingLabel(working)}>
              {shown.map((a) => <span key={a.id}><AgentAvatar agent={a} size={28} badge={false} /></span>)}
              {working.length > shown.length && <span className="avatar-more">+{working.length - shown.length}</span>}
            </span>
          )}
          {target && (
            <Button appearance="link" className="proj-go" onClick={() => void openConversation(target.id)}>
              Go to project<Icon name="chevron-right" size={16} />
            </Button>
          )}
        </div>
      </div>
      <div className="proj-rows">
        {recent.length === 0 && (
          <p className="proj-none">
            Nothing here yet.
            <Button appearance="link" onClick={() => openPanel({ kind: 'newChannel', workspaceId: ws.id })}>Create channel</Button>
          </p>
        )}
        {recent.map((c) => {
          const needs = badgeFor(c, unread, waiting);
          const isUnread = (unread[c.id] ?? 0) > 0 || needs > 0;
          return (
            <motion.div key={c.id} layout="position" transition={spring} data-row-id={c.id} onContextMenu={(e) => openMenuAt(e, channelMenu(c))}>
              <Button appearance="plain" className={`proj-row ${isUnread ? 'unread' : ''}`} onClick={() => void openConversation(c.id)}>
                <ChannelIcon c={c} size={16} />
                <span className="truncate">{c.title}</span>
                <LaneTag c={c} />
                <span className="proj-row-end">
                  <ChannelEnd live={liveTurnsFor(liveTurns, c.id).length > 0} needs={needs} unread={unread[c.id] ?? 0} />
                </span>
              </Button>
            </motion.div>
          );
        })}
      </div>
    </Card>
  );
}

/** The page before the conversations arrive: two cards with a head and three faint rows. */
function ProjectsSkeleton() {
  const card = (seed: number) => (
    <div className="card lg proj-card" aria-hidden>
      <div className="proj-card-head">
        <Skeleton w={40} h={40} shape="md" />
        <div className="proj-card-id"><Skeleton h={14} w={110 + seed * 20} /><Skeleton h={10} w={160 + seed * 10} /></div>
      </div>
      <div className="proj-rows">
        {Array.from({ length: CARD_CHANNELS }, (_, i) => (
          <div key={i} className="proj-row"><Skeleton w={16} h={16} /><Skeleton h={12} w={`${30 + ((i * 23 + seed * 11) % 40)}%`} /></div>
        ))}
      </div>
    </div>
  );
  return <SkelBox label="Loading projects…" className="proj-grid">{card(1)}{card(2)}</SkelBox>;
}
