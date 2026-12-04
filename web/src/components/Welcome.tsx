import { useEffect, useState } from 'react';
import { onVacation, TASK_STATUSES, type ActivityItem, type Agent, type ConversationWithMembers, type Task, type TaskStatus, type WorkspaceCost } from 'shared';
import { api } from '../api.ts';
import { checklistSteps, onboardingOver, runAction, useOnboarding, type Step } from '../onboarding.ts';
import { adminDm, useStore, visibleConversations, type LiveTurn } from '../store.ts';
import { formatWhen, useTasks } from '../tasks.ts';
import { headline, useActivity } from '../activity.ts';
import { openActivityItem } from '../notify.ts';
import { dmOf } from '../menus.ts';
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
      <div className={`welcome-inner ${state && onboardingOver(state) ? 'is-home' : ''}`}>
        {!state ? <WelcomeSkeleton /> : (
          <motion.div key={onboardingOver(state) ? 'home' : 'start'} className="welcome-body" {...variants(fade)}>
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
          <div className="welcome-progress" aria-hidden><span style={{ transform: `translateX(${(done / steps.length) * 100 - 100}%)` }} /></div>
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
function AssistantCard({ lead, changeable = false }: { lead: string; changeable?: boolean }) {
  const dm = useStore((s) => adminDm(s.conversations));
  const openConversation = useStore((s) => s.openConversation);
  const openPanel = useStore((s) => s.openPanel);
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
          {changeable && <button className="link-btn text-ui ml-auto shrink-0" onClick={() => openPanel({ kind: 'admin' })}>Change</button>}
        </div>
        <p className="mt-2 text-ui text-ink-muted">{lead}</p>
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

/** Home: an overview of the selected workspace. What needs you, its tasks, what it has cost and what each agent is doing, with the
 *  admin on the right. The sidebar is for going somewhere; this page is for seeing how things stand. */
function Home() {
  const ws = useStore((s) => s.workspaces.find((w) => w.id === s.selectedWorkspaceId));
  const conversations = useStore((s) => s.conversations);
  const openPanel = useStore((s) => s.openPanel);
  const setView = useStore((s) => s.setView);
  const dismissed = useOnboarding((s) => s.state?.dismissed && !Object.values(s.state.steps).every(Boolean));
  const visible = visibleConversations(conversations, ws?.id ?? null);
  const newTask = () => { setView('task'); useTasks.getState().setOpen({ mode: 'new', status: 'backlog' }); };

  return (
    <>
      <header className="home-head">
        {ws && <WorkspaceAvatar ws={ws} size={48} />}
        <div className="min-w-0 flex-1">
          <h1 className="welcome-title truncate">{ws?.name ?? 'Home'}</h1>
          {ws && (
            <div className="home-meta">
              <span className="font-mono truncate" data-tip={ws.path ?? undefined}>{ws.path ?? 'Folder not set on this laptop'}</span>
              {ws.branch && <span className="pill framed shrink-0"><Icon name="branch" size={13} />{ws.branch}</span>}
            </div>
          )}
        </div>
        {ws && (
          <div className="home-actions">
            <button className="btn home-action" onClick={newTask}><Icon name="task" size={16} />New task</button>
            <button className="btn home-action" onClick={() => openPanel({ kind: 'newChannel' })}><Icon name="plus" size={16} />Create channel</button>
          </div>
        )}
      </header>
      <div className="welcome-grid">
        <div className="home-main">
          <NeedsYou conversations={visible} workspaceId={ws?.id ?? null} />
          {ws && <Tasks workspaceId={ws.id} onNew={newTask} />}
          {ws && <Cost workspaceId={ws.id} />}
          <Team conversations={visible} />
          {dismissed && <button className="link-btn text-xs self-start" onClick={() => void useOnboarding.getState().setDismissed(false)}>Show Getting started again</button>}
        </div>
        <div className="home-side">
          <AssistantCard changeable lead="Tell the admin what you're working on: it can create workspaces, agents, teams, channels and tasks for you." />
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
  // Nothing waiting: a quiet green banner instead of an empty card. Nothing at all until Activity has loaded.
  if (!loaded) return null;
  if (waiting.length === 0) return <p className="home-clear" role="status"><span className="home-clear-mark" aria-hidden><Icon name="check" size={12} stroke={3} /></span>You're all caught up.</p>;
  return (
    <section className="card lg home-card" aria-labelledby="needs-you">
      <CardHead title="Needs you" count={waiting.length} tone="danger" action={waiting.length > 5 ? { label: 'View all', onClick: () => setView('activity') } : undefined} />
      <ul className="home-rows">
        {waiting.slice(0, 5).map((item, i) => <NeedRow key={item.id} item={item} conv={conversations.find((c) => c.id === item.conversationId)} i={i} />)}
      </ul>
    </section>
  );
}

function NeedRow({ item, conv, i }: { item: ActivityItem; conv: ConversationWithMembers | undefined; i: number }) {
  const agent = item.agentId ? conv?.members.find((m) => m.id === item.agentId) : undefined;
  const where = conv?.kind === 'group' ? `#${conv.title}` : null;
  const icon = item.kind === 'approval' ? 'flag' : item.kind === 'ask' || item.kind === 'plan' ? 'info' : item.taskId ? 'clipboard' : null;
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
        {icon && agent && <span className={`pill shrink-0 ${item.kind === 'approval' ? 'warn' : ''}`}>{item.kind === 'approval' ? 'Approval' : item.kind === 'ask' ? 'Question' : item.kind === 'plan' ? 'Plan' : 'Task'}</span>}
      </button>
    </motion.li>
  );
}

const usd = (n: number) => (n > 0 && n < 0.01 ? '<$0.01' : `$${n.toFixed(2)}`);
const COST_ROWS = 5;

/** What the agents' replies in this workspace's channels have cost (like the agent page's Spend): three figures, then
 *  the costliest channels as bars. Refetched whenever a turn starts or ends. */
function Cost({ workspaceId }: { workspaceId: string }) {
  const running = useStore((s) => Object.keys(s.liveTurns).length);
  const openConversation = useStore((s) => s.openConversation);
  const [data, setData] = useState<WorkspaceCost | null>(null);
  useEffect(() => { api.workspaceCost(workspaceId).then(setData).catch(() => setData({ totalUsd: 0, last7dUsd: 0, replies: 0, byChannel: [] })); }, [workspaceId, running]);
  const rows = data?.byChannel.slice(0, COST_ROWS) ?? [];
  const max = Math.max(0, ...rows.map((c) => c.usd));
  const cells = data ? [
    { label: 'Total cost', value: usd(data.totalUsd), sub: `${data.replies} ${data.replies === 1 ? 'reply' : 'replies'}` },
    { label: 'Last 7 days', value: usd(data.last7dUsd), sub: 'spent' },
    { label: 'Per reply', value: data.replies ? usd(data.totalUsd / data.replies) : '—', sub: 'average' },
  ] : [];
  return (
    <section className="card lg home-card" aria-labelledby="cost">
      <div className="home-card-head"><h2 id="cost">Cost</h2></div>
      {!data ? <RowsSkeleton n={2} /> : (
        <>
          <div className="home-task-counts home-cost-stats">
            {cells.map((c) => (
              <div key={c.label} className="home-task-count">
                <span className="home-task-count-label">{c.label}</span>
                <span className="home-task-count-num">{c.value}</span>
                <span className="home-stat-sub">{c.sub}</span>
              </div>
            ))}
          </div>
          {rows.length === 0 ? (
            <p className="home-empty"><Icon name="info" size={18} />No replies in this workspace's channels yet, so nothing spent.</p>
          ) : (
            <>
              <h3 className="home-sub">By channel</h3>
              <ul className="cost-list">
                {rows.map((c) => (
                  <li key={c.conversationId} className="cost-row" data-tip={`#${c.title}: $${c.usd.toFixed(4)} over ${c.replies} ${c.replies === 1 ? 'reply' : 'replies'}`}>
                    <button className="link-btn quiet truncate text-left text-sm" onClick={() => void openConversation(c.conversationId)}>#{c.title}{c.archived && <span className="text-ink-muted font-normal"> · archived</span>}</button>
                    <div className="cost-track"><div className="cost-bar" style={{ width: `${max ? Math.max(2, (c.usd / max) * 100) : 0}%` }} /></div>
                    <span className="text-sm font-bold tabular-nums text-right">{usd(c.usd)}</span>
                    <span className="text-xs tabular-nums text-right text-ink-muted">{c.replies} {c.replies === 1 ? 'reply' : 'replies'}</span>
                  </li>
                ))}
              </ul>
              {data.byChannel.length > COST_ROWS && <p className="text-xs text-ink-muted pt-2">and {data.byChannel.length - COST_ROWS} more channels</p>}
            </>
          )}
        </>
      )}
    </section>
  );
}

type Job = { conv: ConversationWithMembers; turn: LiveTurn };
type Member = { agent: Agent; jobs: Job[]; channels: number };

/** Everyone on this workspace (in one of its channels, plus the admin): who is working and on what, who is idle and
 *  who is on vacation. One agent can work in several channels at once, each on its own branch and worktree, so a
 *  working agent lists every one of those jobs under its name. */
function Team({ conversations }: { conversations: ConversationWithMembers[] }) {
  const liveTurns = useStore((s) => s.liveTurns);
  const openConversation = useStore((s) => s.openConversation);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  const running = Object.keys(liveTurns).length;
  const [lastUsed, setLastUsed] = useState<Record<string, string> | null>(null);
  useEffect(() => { api.lastUsed().then(setLastUsed).catch(() => setLastUsed({})); }, [running]);

  const members = new Map<string, Member>();
  const add = (agent: Agent) => members.get(agent.id) ?? members.set(agent.id, { agent, jobs: [], channels: 0 }).get(agent.id)!;
  for (const c of conversations) if (c.kind === 'group') for (const a of c.members) add(a).channels++;
  const admin = conversations.find((c) => c.kind === 'direct' && c.members[0]?.admin)?.members[0];
  if (admin) add(admin);
  // The oldest turn per agent and conversation (a second one there is queued work in the same place).
  const seen = new Set<string>();
  for (const t of [...Object.values(liveTurns)].sort((x, y) => (x.startedAt ?? '').localeCompare(y.startedAt ?? ''))) {
    const key = `${t.conversationId}:${t.agentId}`;
    const conv = conversations.find((c) => c.id === t.conversationId);
    const agent = conv?.members.find((m) => m.id === t.agentId);
    if (seen.has(key) || !conv || !agent) continue;
    seen.add(key);
    add(agent).jobs.push({ conv, turn: t });
  }
  const rank = (m: Member) => (m.jobs.length ? 0 : onVacation(m.agent) ? 2 : 1);
  const list = [...members.values()].sort((x, y) => rank(x) - rank(y)
    || (lastUsed?.[y.agent.id] ?? '').localeCompare(lastUsed?.[x.agent.id] ?? '') || x.agent.name.localeCompare(y.agent.name));
  const working = list.filter((m) => rank(m) === 0).length;
  const away = list.filter((m) => rank(m) === 2).length;
  const summary = [working && `${working} working`, list.length - working - away && `${list.length - working - away} idle`, away && `${away} on vacation`].filter(Boolean).join(' · ');
  const openDm = (a: Agent) => { const dm = dmOf(a.id); if (dm) void openConversation(dm.id); };

  return (
    <section className="card lg home-card" aria-labelledby="team">
      <div className="home-card-head">
        <h2 id="team">Team</h2>
        {summary && <span className="text-ui text-ink-muted">{summary}</span>}
      </div>
      {!lastUsed ? <RowsSkeleton n={3} /> : list.length === 0 ? (
        <p className="home-empty"><Icon name="users" size={18} />No agents in this workspace yet. Add some to a channel to put them to work.</p>
      ) : (
        <ul className="home-rows">
          {list.map(({ agent, jobs, channels }) => {
            const off = onVacation(agent);
            const last = lastUsed[agent.id];
            return (
              <li key={agent.id} className={`team-row ${off ? 'off' : ''}`}>
                <button className="home-row" onClick={() => (jobs.length === 1 ? void openConversation(jobs[0].conv.id) : openDm(agent))}
                  data-tip={jobs.length === 1 ? `Open #${jobs[0].conv.title}` : `Open DM with ${agent.name}`}>
                  <span className="home-live"><AgentAvatar agent={agent} size={36} />{jobs.length > 0 && <span className="home-live-dot" aria-hidden />}</span>
                  <span className="min-w-0 flex-1">
                    <span className="home-row-top">
                      <span className="home-row-name">{agent.name}{agent.description && <span className="font-normal text-ink-muted"> · {agent.description.split(/[.\n]/)[0]}</span>}</span>
                    </span>
                    <span className="home-row-text">
                      {jobs.length === 1 ? <JobLine job={jobs[0]} />
                        : jobs.length > 1 ? `In ${jobs.map((j) => jobWhere(j.conv)).join(', ')}`
                        : off ? "Won't reply or work until set back to At work"
                        : `${channels ? `In ${channels} channel${channels === 1 ? '' : 's'}` : 'Admin'} · ${last ? `last replied ${formatWhen(last)}` : 'no replies yet'}`}
                    </span>
                  </span>
                  {jobs.length > 0 ? <span className="pill lg team-status warn shrink-0">{jobs.length > 1 ? `Working on ${jobs.length} tasks` : `Working ${since(jobs[0].turn.startedAt, now).replace(/^for /, '')}`}</span>
                    : off ? <span className="pill lg team-status shrink-0"><span className="team-status-emoji" aria-hidden>🌴</span>On vacation</span>
                    : <span className="pill lg team-status success shrink-0">Idle</span>}
                </button>
                {jobs.length > 1 && (
                  <ul className="team-jobs">
                    {jobs.map((j) => (
                      <li key={j.conv.id}>
                        <button className="team-job" onClick={() => void openConversation(j.conv.id)} data-tip={`Open ${jobWhere(j.conv)}`}>
                          <span className="min-w-0 flex-1 truncate"><JobLine job={j} /></span>
                          <span className="home-row-when">{since(j.turn.startedAt, now).replace(/^for /, '')}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

const jobWhere = (c: ConversationWithMembers) => (c.kind === 'group' ? `#${c.title}` : 'a DM');

/** Where a job runs (the channel and its branch, which is its own worktree) and the last line it wrote. */
function JobLine({ job }: { job: Job }) {
  const { conv, turn } = job;
  const said = turn.liveText ? plainText(turn.liveText.split('\n').filter(Boolean).pop() ?? '') : 'Working…';
  return (
    <>
      <span className="font-bold text-ink">{jobWhere(conv)}</span>
      {conv.branch && <span className="team-branch"><Icon name="branch" size={12} />{conv.branch}</span>}
      <span> · {said}</span>
    </>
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
