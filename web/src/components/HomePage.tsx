import { Button, Card, IconButton, Pill } from './ui/Controls.tsx';
import { useEffect, useState } from 'react';
import type { ActivityItem, ConversationWithMembers, LastLine, WorkspaceInfo } from 'shared';
import { adminDm, serverEventListeners, useStore } from '../store.ts';
import { ago, useNow } from '../agentStatus.ts';
import { projectGlance, recentConversations, useHome, watchHome } from '../home.ts';
import { inFilter, useActivity, waitingByConversation } from '../activity.ts';
import { openProjectBoard } from '../menus.ts';
import { plainText } from '../format.ts';
import { AgentAvatar } from './Avatar.tsx';
import WorkspaceAvatar from './WorkspaceAvatar.tsx';
import WsTag from './WsTag.tsx';
import Icon from './Icon.tsx';
import { motion } from 'motion/react';
import { fade, listItem, variants } from '../motion.ts';
import { Skeleton, SkelAvatarRow, SkelBox } from './Skeleton.tsx';

/** What Home's Needs you line counts: the rail badge's rule (unread Needs you kinds, DMs and mentions included). */
// Counts what the Needs you tab shows, since the line opens that tab. The rail badge also counts DMs and mentions.
const needsYou = (items: ActivityItem[]): ActivityItem[] => items.filter((i) => !i.read && inFilter(i, 'needs'));

export default function HomePage() {
  const loaded = useStore((state) => state.loaded);
  return (
    <main className="welcome-page min-w-0 min-h-0 overflow-y-auto">
      <div className="welcome-inner home-page">
        {!loaded ? <HomeSkeleton /> : <motion.div {...variants(fade)}><Home /></motion.div>}
      </div>
    </main>
  );
}

/** Before the conversations are in: the title, the Continue card's rows and two project cards. */
function HomeSkeleton() {
  return (
    <SkelBox label="Loading…">
      <Skeleton h={28} w={110} />
      <Skeleton h={36} w={220} shape="lg" className="mt-4" />
      <div className="home-grid" aria-hidden>
        <section><Skeleton h={18} w={100} className="mb-3" /><Card appearance="home" className="home-list"><ContinueSkeleton /></Card></section>
        <section><Skeleton h={18} w={90} className="mb-3" /><div className="home-projects">{[0, 1].map((i) => <Card key={i} appearance="home" className="home-project"><SkelAvatarRow size={32} lines={2} seed={i} /><Skeleton h={32} w="100%" shape="md" className="mt-4" /></Card>)}</div></section>
      </div>
    </SkelBox>
  );
}

function ContinueSkeleton() {
  return <div aria-hidden className="flex flex-col gap-5 p-3">{[0, 1, 2, 3, 4].map((i) => <SkelAvatarRow key={i} size={36} lines={2} seed={i} />)}</div>;
}

/** Home: a quick look at what needs you, then two ways back into work: the conversations you were last in, and each
 *  project with what's happening there. Every project at once; nothing here follows a selected project. */
function Home() {
  const openAccount = useStore((s) => s.openAccount);
  useEffect(() => watchHome(serverEventListeners), []);
  return (
    <>
      <header className="home-head">
        <h1 className="welcome-title">Home</h1>
        <Button appearance="link" className="quiet home-usage" onClick={() => openAccount('usage')}><Icon name="chart" size={16} />Usage</Button>
      </header>
      <NeedsYouLine />
      <div className="home-grid">
        <Continue />
        <Projects />
      </div>
    </>
  );
}

/** One line: how many things need you, which opens Activity; or a quiet "All caught up". Nothing until Activity loads. */
function NeedsYouLine() {
  const loaded = useActivity((s) => s.loaded);
  const items = useActivity((s) => s.items);
  const setView = useStore((s) => s.setView);
  if (!loaded) return <div className="home-needs-slot" aria-hidden />;
  const n = needsYou(items).length;
  if (!n) return <p className="home-needs-slot home-caught-up" role="status"><Icon name="check-circle" size={18} />All caught up</p>;
  // Opens Activity on its Needs you tab, whatever tab was picked there before.
  const open = () => { useActivity.getState().setFilter('needs'); setView('activity'); };
  return (
    <div className="home-needs-slot">
      <Button appearance="plain" className="home-needs" onClick={open}>
        <span className="home-needs-count">{n}</span>{' '}
        {n === 1 ? 'thing needs you' : 'things need you'}
        <Icon name="arrow-right" size={16} />
      </Button>
    </div>
  );
}

/** Which agents have a turn running, per conversation. */
function useWorking(): Map<string, string[]> {
  const liveTurns = useStore((s) => s.liveTurns);
  const out = new Map<string, string[]>();
  for (const t of Object.values(liveTurns)) {
    const list = out.get(t.conversationId) ?? [];
    if (!list.includes(t.agentId)) list.push(t.agentId);
    out.set(t.conversationId, list);
  }
  return out;
}

/** The conversations you were last in, channels and DMs mixed, newest first. One click reopens one. */
function Continue() {
  const conversations = useStore((s) => s.conversations);
  const lines = useHome((s) => s.lines);
  const items = useActivity((s) => s.items);
  const working = useWorking();
  const recent = recentConversations(conversations);
  const waiting = waitingByConversation(items);
  // Reload the lines when one of them gets a new message (its lastMessageAt moves) or the list changes.
  const key = recent.map((c) => `${c.id}@${c.lastMessageAt}`).join(',');
  const [linesFor, setLinesFor] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void useHome.getState().loadLines(recent.map((c) => c.id)).then(() => { if (live) setLinesFor(key); });
    return () => { live = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <section aria-labelledby="continue" className="min-w-0">
      <h2 id="continue" className="home-section-title">Continue</h2>
      <Card appearance="home" className="home-list">
        {recent.length === 0 ? <NoConversations /> : (
          <ul className="home-rows">
            {recent.map((c, i) => (
              <ContinueRow key={c.id} conv={c} i={i} line={lines[c.id]} lineLoading={linesFor === null} working={working.get(c.id) ?? []} waiting={waiting[c.id] ?? 0} />
            ))}
          </ul>
        )}
      </Card>
    </section>
  );
}

function NoConversations() {
  const dm = useStore((s) => adminDm(s.conversations));
  const openConversation = useStore((s) => s.openConversation);
  const admin = dm?.members[0];
  return (
    <div className="home-none">
      <span className="home-none-title">Nothing to continue yet</span>
      <span className="home-none-text">Your channels and DMs show here, newest first, once they have a message.</span>
      {dm && admin && <Button className="mt-3" onClick={() => void openConversation(dm.id)}><Icon name="chat" size={16} />Message {admin.name}</Button>}
    </div>
  );
}

function ContinueRow({ conv, i, line, lineLoading, working, waiting }: {
  conv: ConversationWithMembers; i: number; line: LastLine | undefined; lineLoading: boolean; working: string[]; waiting: number;
}) {
  const openConversation = useStore((s) => s.openConversation);
  const agents = useStore((s) => s.agents);
  const liveTurns = useStore((s) => s.liveTurns);
  const now = useNow();
  const dm = conv.kind === 'direct';
  const agent = dm ? conv.members[0] : undefined;
  const nameOf = (id: string | null) => conv.members.find((m) => m.id === id)?.name ?? agents.find((a) => a.id === id)?.name ?? 'An agent';
  // While an agent works here, its newest words are the conversation's last line.
  const live = Object.values(liveTurns).find((t) => t.conversationId === conv.id && t.liveText);
  const liveSaid = live?.liveText ? plainText(live.liveText.split('\n').filter(Boolean).pop() ?? '') : '';
  const said = liveSaid ? { who: dm ? null : nameOf(live!.agentId), text: liveSaid }
    : line ? { who: line.sender === 'user' ? 'You' : dm ? null : nameOf(line.agentId), text: plainText(line.text) } : null;
  const title = dm ? agent?.name ?? conv.title : `#${conv.title}`;
  const busy = working.length > 0;
  return (
    <motion.li variants={listItem} custom={i} initial="initial" animate="animate">
      <Button appearance="plain" className="home-row" onClick={() => void openConversation(conv.id)}>
        <span className="home-live">
          {agent ? <AgentAvatar agent={agent} size={36} badge={false} />
            : <span className="home-tile" aria-hidden><Icon name={conv.branch ? 'branch' : 'hash'} size={18} /></span>}
          {busy && <span className="home-live-dot" aria-hidden />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="home-row-top">
            <span className="home-row-name">{title}</span>
            {conv.workspaceId ? <WsTag id={conv.workspaceId} className="home-row-project" />
              : dm && <span className="ws-tag home-row-project"><Icon name="folder" size={14} />No project</span>}
          </span>
          <span className="home-row-text">
            {said ? <>{said.who && <b className="home-row-who">{said.who}: </b>}{said.text}</>
              : lineLoading ? <Skeleton h={12} w="55%" className="mt-1" /> : null}
          </span>
        </span>
        <span className="home-row-side">
          <span className="home-row-when">{ago(conv.lastMessageAt!, now)}</span>
          {waiting > 0 ? <Pill className="danger">Waiting on you</Pill>
            : busy ? <span className="home-working">{working.length > 1 ? `${working.length} working` : dm ? 'Working' : `${nameOf(working[0])} working`}</span>
            : null}
        </span>
      </Button>
    </motion.li>
  );
}

/** Every project, in the sidebar's order, each with what's happening there and its ways in. */
function Projects() {
  const workspaces = useStore((s) => s.workspaces);
  const openPanel = useStore((s) => s.openPanel);
  return (
    <section aria-labelledby="projects" className="min-w-0">
      <h2 id="projects" className="home-section-title">Projects{workspaces.length > 0 && <span className="home-section-count">{workspaces.length}</span>}</h2>
      {workspaces.length === 0 ? (
        <Card appearance="home" className="home-none">
          <span className="home-none-title">No projects yet</span>
          <span className="home-none-text">A project is a folder on this laptop that agents work in, with its own channels and board.</span>
          <Button className="mt-3" onClick={() => openPanel({ kind: 'addWorkspace' })}><Icon name="plus" size={16} />Create project</Button>
        </Card>
      ) : (
        <ul className="home-projects">
          {workspaces.map((ws) => <ProjectCard key={ws.id} ws={ws} />)}
        </ul>
      )}
    </section>
  );
}

function ProjectCard({ ws }: { ws: WorkspaceInfo }) {
  const conversations = useStore((s) => s.conversations);
  const openConversation = useStore((s) => s.openConversation);
  const openPanel = useStore((s) => s.openPanel);
  const leaveEditor = useStore((s) => s.leaveEditor);
  const tasks = useHome((s) => s.tasks);
  const items = useActivity((s) => s.items);
  const now = useNow();
  const g = projectGlance(ws.id, conversations, useWorking(), tasks, waitingByConversation(items));
  // What needs you first, then who is working, then the open tasks (a link to its board).
  const facts = [
    g.waiting > 0 && <span key="y" className="home-fact waiting">{g.waiting} waiting on you</span>,
    g.working > 0 && <span key="w" className="home-fact working"><span className="home-fact-dot" aria-hidden />{g.working} {g.working === 1 ? 'agent' : 'agents'} working</span>,
    tasks && (g.openTasks
      ? <Button key="t" appearance="link" className="quiet home-fact" onClick={() => openProjectBoard(ws.id)} aria-label={`${g.openTasks} open ${g.openTasks === 1 ? 'task' : 'tasks'}, open ${ws.name}'s board`}>{g.openTasks} open {g.openTasks === 1 ? 'task' : 'tasks'}</Button>
      : <span key="t" className="home-fact">No open tasks</span>),
  ].filter(Boolean);
  return (
    <li>
      <Card appearance="home" className="home-project">
        <div className="home-project-head">
          <WorkspaceAvatar ws={ws} size={32} />
          <span className="min-w-0">
            <span className="home-project-name">{ws.name}</span>
            <span className="home-project-when">{g.lastActive ? `Active ${ago(g.lastActive, now)}` : 'No messages yet'}</span>
          </span>
        </div>
        <p className="home-facts">{facts}</p>
        <div className="home-project-actions">
          {g.latest
            ? <Button compact className="home-continue" onClick={() => void openConversation(g.latest!.id)} data-tip={`#${g.latest.title}`}>
                <span className="truncate">Continue in #{g.latest.title}</span><Icon name="arrow-right" size={14} />
              </Button>
            : <span className="home-project-empty">No channels yet</span>}
          <IconButton aria-label={`Create channel in ${ws.name}`} data-tip="Create channel" onClick={() => openPanel({ kind: 'newChannel', workspaceId: ws.id })}><Icon name="plus" size={16} /></IconButton>
          <IconButton aria-label={`${ws.name} usage`} data-tip="Usage" onClick={() => leaveEditor(() => openPanel({ kind: 'workspaceSettings', workspaceId: ws.id, section: 'usage' }))}><Icon name="chart" size={16} /></IconButton>
        </div>
      </Card>
    </li>
  );
}
