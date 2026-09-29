import { useEffect, useState } from 'react';
import { TASK_STATUSES, type ActivityItem, type ConversationWithMembers, type Message, type Task, type TaskStatus } from 'shared';
import { api } from '../api.ts';
import { checklistSteps, onboardingOver, runAction, useOnboarding, type Step } from '../onboarding.ts';
import { adminDm, useStore, visibleConversations, type LiveTurn } from '../store.ts';
import { formatWhen, useTasks } from '../tasks.ts';
import { headline, useActivity } from '../activity.ts';
import { openActivityItem } from '../notify.ts';
import { plainText } from '../format.ts';
import { MINDS_PORTRAIT_URL, portraitUrl } from '../portraits.ts';
import { AgentAvatar } from './Avatar.tsx';
import { PriorityBadge, TaskWork, WaitingFlag } from './TaskBits.tsx';
import WorkspaceAvatar from './WorkspaceAvatar.tsx';
import Icon from './Icon.tsx';
import { motion } from 'motion/react';
import { fade, listItem, variants } from '../motion.ts';
import { Skeleton, SkelAvatarRow, SkelBox } from './Skeleton.tsx';

/** The main pane when no conversation is open. Someone new gets a short intro and the Getting started checklist; once
 *  every step is done (or they dismiss it) it is Home: an overview of the selected workspace. */
export default function Welcome() {
  const state = useOnboarding((s) => s.state);
  // Steps can tick from anywhere (another tab, the admin, the other laptop): look again whenever the page shows.
  useEffect(() => { void useOnboarding.getState().refresh(); }, []);
  return (
    <main className="welcome-page min-w-0 min-h-0 overflow-y-auto">
      <div className="welcome-inner">
        {!state ? <WelcomeSkeleton /> : (
          <motion.div key={onboardingOver(state) ? 'home' : 'start'} {...variants(fade)}>
            {onboardingOver(state) ? <Home /> : <GettingStarted />}
          </motion.div>
        )}
      </div>
    </main>
  );
}

/** Before we know which page it is: a title, a card of rows and the admin card's outline. */
function WelcomeSkeleton() {
  return (
    <SkelBox label="Loading…">
      <div className="flex items-center gap-4"><Skeleton w={48} h={48} shape="lg" /><span className="flex-1"><Skeleton h={24} w={220} /><Skeleton h={13} w={340} className="mt-2" /></span></div>
      <div className="welcome-grid" aria-hidden>
        <section className="card lg welcome-card"><Skeleton h={18} w={180} className="mb-4" /><RowsSkeleton /></section>
        <section className="card lg welcome-card"><Skeleton h={320} w="100%" shape="md" /><Skeleton h={12} w="90%" className="mt-4" /><Skeleton h={36} w="100%" shape="md" className="mt-4" /></section>
      </div>
    </SkelBox>
  );
}

function RowsSkeleton({ n = 4 }: { n?: number }) {
  return (
    <div aria-hidden className="flex flex-col gap-4 py-1">
      {Array.from({ length: n }, (_, i) => <SkelAvatarRow key={i} size={36} lines={2} seed={i} />)}
    </div>
  );
}

function GettingStarted() {
  const state = useOnboarding((s) => s.state)!;
  const hasWorkspace = useStore((s) => s.workspaces.length > 0);
  const firstChannelId = useStore((s) => s.conversations.find((c) => c.kind === 'group' && c.workspaceId === s.selectedWorkspaceId)?.id
    ?? s.conversations.find((c) => c.kind === 'group')?.id ?? null);
  const steps = checklistSteps(state, { hasWorkspace, firstChannelId });
  const done = steps.filter((s) => s.done).length;
  // The first step not done yet gets the filled button.
  const next = steps.find((s) => !s.done)?.id;
  return (
    <>
      <h1 className="welcome-title">Welcome to Agent Chat</h1>
      <p className="welcome-lead">Work with AI agents the way you work with a team on Slack.<br />Put them in channels on your projects: the admin hands out the work, and they build and review it together.</p>
      <div className="welcome-grid">
        <section className="card lg welcome-card" aria-labelledby="getting-started">
          <div className="flex items-baseline gap-2 mb-1">
            <h2 id="getting-started" className="font-black text-lead">Getting started</h2>
            <span className="text-xs text-ink-muted">{done} of {steps.length} done</span>
            <button className="link-btn text-xs ml-auto" onClick={() => void useOnboarding.getState().setDismissed(true)}>Dismiss</button>
          </div>
          <div className="welcome-progress" aria-hidden><span style={{ width: `${(done / steps.length) * 100}%` }} /></div>
          <ol className="welcome-steps">
            {steps.map((s, i) => <StepRow key={s.id} step={s} n={i + 1} primary={s.id === next} />)}
          </ol>
        </section>
        <AssistantCard lead="Or just tell the admin what you're building and it sets this up for you." />
      </div>
    </>
  );
}

function StepRow({ step, n, primary }: { step: Step; n: number; primary: boolean }) {
  return (
    <li className={`welcome-step ${step.done ? 'done' : ''}`}>
      <span className="welcome-step-mark" aria-label={step.done ? 'Done' : `Step ${n}`}>{step.done ? <Icon name="check" size={14} /> : n}</span>
      <span className="min-w-0 flex-1">
        <span className="welcome-step-title">{step.title}</span>
        <span className="welcome-step-text">{step.text}</span>
      </span>
      {!step.done && step.action && (
        <button className={`btn small shrink-0 ${primary ? 'primary' : ''}`} onClick={() => runAction(step.action!)}>{step.action.label}</button>
      )}
    </li>
  );
}

/** The admin, on the right: its whole portrait (like the profile page), what it can do, and a way to message it. */
function AssistantCard({ lead }: { lead: string }) {
  const dm = useStore((s) => adminDm(s.conversations));
  const openConversation = useStore((s) => s.openConversation);
  const assistant = dm?.members[0];
  if (!dm || !assistant) return null;
  const portrait = portraitUrl(assistant.portrait) ?? (assistant.engine === 'minds' ? MINDS_PORTRAIT_URL : null);
  return (
    <section className="card lg assistant-card" aria-label={assistant.name}>
      {portrait && <div className="portrait-frame"><img src={portrait} alt={`${assistant.name}'s portrait`} /></div>}
      <div className="assistant-card-body">
        <div className="flex items-center gap-3">
          <span className="assistant-face shrink-0"><AgentAvatar agent={assistant} size={44} /></span>
          <h2 className="font-black text-lead truncate">{assistant.name}</h2>
          <span className="pill accent shrink-0">Admin</span>
        </div>
        <p className="mt-2 text-ui text-ink-muted">{lead}</p>
        <p className="assistant-try">Try “Set me up for a web app in ~/Projects/shop.”</p>
        <button className="btn primary assistant-cta" onClick={() => void openConversation(dm.id)}><Icon name="chat" size={16} />Message {assistant.name}</button>
      </div>
    </section>
  );
}

/** Minutes or hours since `iso`, for "working for 4m". */
function since(iso: string | undefined, now: number): string {
  if (!iso) return 'just now';
  const m = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60_000));
  return m < 1 ? 'just now' : m < 60 ? `for ${m}m` : `for ${Math.floor(m / 60)}h ${m % 60}m`;
}

const OPEN_ORDER: TaskStatus[] = ['review', 'in_progress', 'backlog'];
const PRIORITY_ORDER = ['urgent', 'high', 'medium', 'low'];

/** Home: an overview of the selected workspace. What needs you, who is working, its channels and its tasks, with the
 *  admin on the right. The sidebar is for going somewhere; this page is for seeing how things stand. */
function Home() {
  const ws = useStore((s) => s.workspaces.find((w) => w.id === s.selectedWorkspaceId));
  const conversations = useStore((s) => s.conversations);
  const openPanel = useStore((s) => s.openPanel);
  const setView = useStore((s) => s.setView);
  const dismissed = useOnboarding((s) => s.state?.dismissed && !Object.values(s.state.steps).every(Boolean));
  const visible = visibleConversations(conversations, ws?.id ?? null);
  const channels = visible.filter((c) => c.kind === 'group' && !c.taskId);
  const newTask = () => { setView('task'); useTasks.getState().setOpen({ mode: 'new', status: 'backlog' }); };

  return (
    <>
      <header className="home-head">
        {ws && <WorkspaceAvatar ws={ws} size={48} />}
        <div className="min-w-0 flex-1">
          <h1 className="welcome-title truncate">{ws?.name ?? 'Home'}</h1>
          {ws && (
            <div className="home-meta">
              <span className="font-mono truncate" title={ws.path ?? undefined}>{ws.path ?? 'Folder not set on this laptop'}</span>
              {ws.branch && <span className="pill framed shrink-0"><Icon name="branch" size={13} />{ws.branch}</span>}
            </div>
          )}
        </div>
        {ws && (
          <div className="home-actions">
            <button className="btn home-action" onClick={newTask}><Icon name="task" size={16} />New task</button>
            <button className="btn home-action" onClick={() => openPanel({ kind: 'newChannel' })}><Icon name="plus" size={16} />New channel</button>
          </div>
        )}
      </header>
      <div className="welcome-grid">
        <div className="home-main">
          <div className="home-pair">
            <NeedsYou conversations={visible} workspaceId={ws?.id ?? null} />
            <WorkingNow conversations={visible} />
          </div>
          <Channels channels={channels} hasWorkspace={!!ws} />
          {ws && <Tasks workspaceId={ws.id} onNew={newTask} />}
          {dismissed && <button className="link-btn text-xs self-start" onClick={() => void useOnboarding.getState().setDismissed(false)}>Show Getting started again</button>}
        </div>
        <div className="home-side">
          <AssistantCard lead="Tell the admin what you're working on: it can add workspaces, agents, teams, channels and tasks for you." />
        </div>
      </div>
    </>
  );
}

function CardHead({ title, count, tone, action }: { title: string; count?: number; tone?: string; action?: { label: string; onClick: () => void } }) {
  return (
    <div className="home-card-head">
      <h2>{title}</h2>
      {count != null && count > 0 && <span className={`pill ${tone ?? ''}`}>{count}</span>}
      {action && <button className="link-btn text-ui ml-auto" onClick={action.onClick}>{action.label}<Icon name="chevron-right" size={16} /></button>}
    </div>
  );
}

/** Unread approvals, questions, mentions and tasks waiting for review, in this workspace (DMs count too). */
function NeedsYou({ conversations, workspaceId }: { conversations: ConversationWithMembers[]; workspaceId: string | null }) {
  const loaded = useActivity((s) => s.loaded);
  const items = useActivity((s) => s.items);
  const setView = useStore((s) => s.setView);
  const ids = new Set(conversations.map((c) => c.id));
  const waiting = items.filter((i) => !i.read && ((i.conversationId && ids.has(i.conversationId)) || (!i.conversationId && i.workspaceId === workspaceId)));
  return (
    <section className="card lg home-card" aria-labelledby="needs-you">
      <CardHead title="Needs you" count={waiting.length} tone="danger" action={waiting.length > 5 ? { label: 'View all', onClick: () => setView('activity') } : undefined} />
      {!loaded ? <RowsSkeleton n={2} /> : waiting.length === 0 ? (
        <p className="home-empty"><Icon name="check-circle" size={18} />You're all caught up.</p>
      ) : (
        <ul className="home-rows">
          {waiting.slice(0, 5).map((item, i) => <NeedRow key={item.id} item={item} conv={conversations.find((c) => c.id === item.conversationId)} i={i} />)}
        </ul>
      )}
    </section>
  );
}

function NeedRow({ item, conv, i }: { item: ActivityItem; conv: ConversationWithMembers | undefined; i: number }) {
  const agent = item.agentId ? conv?.members.find((m) => m.id === item.agentId) : undefined;
  const where = conv?.kind === 'group' ? `#${conv.title}` : null;
  const icon = item.kind === 'approval' ? 'flag' : item.kind === 'ask' ? 'info' : item.taskId ? 'clipboard' : null;
  return (
    <motion.li variants={listItem} custom={i} initial="initial" animate="animate">
      <button className="home-row" onClick={() => void openActivityItem(item)}>
        {agent ? <AgentAvatar agent={agent} size={36} /> : <span className="home-tile" aria-hidden><Icon name={icon ?? 'bell'} size={18} /></span>}
        <span className="min-w-0 flex-1">
          <span className="home-row-top">
            <span className="home-row-name">{headline(item, agent?.name ?? 'An agent', where)}</span>
            <span className="home-row-when">{formatWhen(item.createdAt)}</span>
          </span>
          {item.text && <span className="home-row-text">{plainText(item.text)}</span>}
        </span>
        {icon && agent && <span className={`pill shrink-0 ${item.kind === 'approval' ? 'warn' : ''}`}>{item.kind === 'approval' ? 'Approval' : item.kind === 'ask' ? 'Question' : 'Task'}</span>}
      </button>
    </motion.li>
  );
}

/** The agents running right now in this workspace's conversations, one row per agent and conversation. */
function WorkingNow({ conversations }: { conversations: ConversationWithMembers[] }) {
  const liveTurns = useStore((s) => s.liveTurns);
  const openConversation = useStore((s) => s.openConversation);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  const byKey = new Map<string, LiveTurn>();
  for (const t of Object.values(liveTurns)) {
    const key = `${t.conversationId}:${t.agentId}`;
    const had = byKey.get(key);
    if (!had || (t.startedAt ?? '') < (had.startedAt ?? '')) byKey.set(key, t);
  }
  const rows = [...byKey.values()].flatMap((t) => {
    const conv = conversations.find((c) => c.id === t.conversationId);
    const agent = conv?.members.find((m) => m.id === t.agentId);
    return conv && agent ? [{ t, conv, agent }] : [];
  });
  return (
    <section className="card lg home-card" aria-labelledby="working-now">
      <CardHead title="Working now" count={rows.length} tone="success" />
      {rows.length === 0 ? (
        <p className="home-empty"><Icon name="smile" size={18} />No agents are working right now.</p>
      ) : (
        <ul className="home-rows">
          {rows.map(({ t, conv, agent }, i) => (
            <motion.li key={`${conv.id}:${agent.id}`} variants={listItem} custom={i} initial="initial" animate="animate">
              <button className="home-row" onClick={() => void openConversation(conv.id)}>
                <span className="home-live"><AgentAvatar agent={agent} size={36} /><span className="home-live-dot" aria-hidden /></span>
                <span className="min-w-0 flex-1">
                  <span className="home-row-top">
                    <span className="home-row-name">{agent.name}<span className="font-normal text-ink-muted"> in {conv.kind === 'group' ? `#${conv.title}` : 'a direct message'}</span></span>
                    <span className="home-row-when">{since(t.startedAt, now)}</span>
                  </span>
                  <span className="home-row-text">{t.liveText ? plainText(t.liveText.split('\n').filter(Boolean).pop() ?? '') : 'Working…'}</span>
                </span>
              </button>
            </motion.li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** This workspace's channels (not task channels), the busiest first: last message, unread count, who is in it. */
function Channels({ channels, hasWorkspace }: { channels: ConversationWithMembers[]; hasWorkspace: boolean }) {
  const openConversation = useStore((s) => s.openConversation);
  const openPanel = useStore((s) => s.openPanel);
  const unread = useStore((s) => s.unread);
  const messages = useStore((s) => s.messages);
  const liveTurns = useStore((s) => s.liveTurns);
  const [recent, setRecent] = useState<Message[] | null>(null);
  useEffect(() => { api.recent().then(setRecent).catch(() => setRecent([])); }, [channels.length]);
  const last = (c: ConversationWithMembers): Message | undefined => messages[c.id]?.at(-1) ?? recent?.find((m) => m.conversationId === c.id);
  const when = (c: ConversationWithMembers) => last(c)?.createdAt ?? c.createdAt;
  const sorted = [...channels].sort((a, b) => when(b).localeCompare(when(a)));
  const working = new Set(Object.values(liveTurns).map((t) => t.conversationId));
  return (
    <section className="card lg home-card" aria-labelledby="channels">
      <CardHead title="Channels" count={channels.length} action={hasWorkspace ? { label: 'New channel', onClick: () => openPanel({ kind: 'newChannel' }) } : undefined} />
      {!recent ? <RowsSkeleton n={3} /> : sorted.length === 0 ? (
        <p className="home-empty"><Icon name="hash" size={18} />{hasWorkspace ? 'No channels yet. Make one to put agents to work together.' : 'Add a workspace to make channels.'}</p>
      ) : (
        <ul className="home-rows">
          {sorted.map((c, i) => {
            const m = last(c);
            const n = unread[c.id] ?? 0;
            return (
              <motion.li key={c.id} variants={listItem} custom={i} initial="initial" animate="animate">
                <button className="home-row" onClick={() => void openConversation(c.id)}>
                  <span className="home-tile" aria-hidden><Icon name="hash" size={18} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="home-row-top">
                      <span className={`home-row-name ${n ? '' : 'quiet'}`}>{c.title}</span>
                      {working.has(c.id) && <span className="pill success shrink-0">Working</span>}
                      <span className="home-row-when">{m ? formatWhen(m.createdAt) : ''}</span>
                    </span>
                    <span className="home-row-text">{m ? plainText(m.text) || 'Tool calls only' : c.members.map((a) => a.name).join(', ')}</span>
                  </span>
                  <span className="avatar-stack framed shrink-0" aria-label={`${c.members.length} members`}>
                    {c.members.slice(0, 3).map((a, k) => <div key={a.id} style={{ zIndex: 10 - k }}><AgentAvatar agent={a} size={24} badge={false} /></div>)}
                    {c.members.length > 3 && <div className="avatar-more">+{c.members.length - 3}</div>}
                  </span>
                  {n > 0 && <span className="pill solid danger shrink-0" aria-label={`${n} unread`}>{n}</span>}
                </button>
              </motion.li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** How the workspace's board stands: a count per column, then the open tasks (Review first, then by priority). */
function Tasks({ workspaceId, onNew }: { workspaceId: string; onNew: () => void }) {
  const setView = useStore((s) => s.setView);
  const mine = useTasks((s) => s.workspaceId === workspaceId);
  const loaded = useTasks((s) => s.loaded) && mine;
  const tasks = useTasks((s) => s.tasks);
  const agents = useTasks((s) => s.agents);
  useEffect(() => { void useTasks.getState().load(workspaceId); }, [workspaceId]);
  const list: Task[] = mine ? tasks : [];
  const open = list.filter((t) => t.status !== 'done')
    .sort((a, b) => OPEN_ORDER.indexOf(a.status) - OPEN_ORDER.indexOf(b.status) || PRIORITY_ORDER.indexOf(a.priority) - PRIORITY_ORDER.indexOf(b.priority));
  const openTask = (t: Task) => { setView('task'); useTasks.getState().setOpen({ mode: 'edit', id: t.id }); };
  return (
    <section className="card lg home-card" aria-labelledby="tasks">
      <CardHead title="Tasks" action={{ label: 'Open board', onClick: () => setView('task') }} />
      <div className="home-task-counts">
        {TASK_STATUSES.map((s) => (
          <div key={s.id} className="home-task-count">
            <span className="home-task-count-label"><span className={`status-dot s-${s.id}`} aria-hidden />{s.label}</span>
            <span className="home-task-count-num">{loaded ? list.filter((t) => t.status === s.id).length : '…'}</span>
          </div>
        ))}
      </div>
      {!loaded ? <RowsSkeleton n={2} /> : open.length === 0 ? (
        <p className="home-empty"><Icon name="clipboard" size={18} />No open tasks.<button className="link-btn" onClick={onNew}>New task</button></p>
      ) : (
        <ul className="home-rows">
          {open.slice(0, 5).map((t, i) => (
            <motion.li key={t.id} variants={listItem} custom={i} initial="initial" animate="animate">
              <button className="home-row compact" onClick={() => openTask(t)}>
                <span className={`status-dot s-${t.status}`} aria-label={TASK_STATUSES.find((s) => s.id === t.status)?.label} />
                <span className="home-row-name flex-1">{t.title}</span>
                <PriorityBadge priority={t.priority} />
                <WaitingFlag task={t} />
                <TaskWork task={t} agents={agents} size={22} />
              </button>
            </motion.li>
          ))}
          {open.length > 5 && <li className="text-xs text-ink-muted px-3 pt-2">and {open.length - 5} more on the board</li>}
        </ul>
      )}
    </section>
  );
}
