import { Button, Card, Pill, Tabs } from './ui/Controls.tsx';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { HOME_PERIODS, onVacation, TASK_STATUSES, type ActivityItem, type Agent, type ConversationWithMembers, type HomeStats, type Task, type TaskStatus } from 'shared';
import { api } from '../api.ts';
import { checklistSteps, onboardingOver, runAction, useOnboarding, type Step } from '../onboarding.ts';
import { adminDm, serverEventListeners, useStore, type LiveTurn } from '../store.ts';
import { useHome, watchHome } from '../home.ts';
import { formatWhen } from '../tasks.ts';
import { headline, unreadItems, useActivity } from '../activity.ts';
import { openActivityItem } from '../notify.ts';
import { dmOf } from '../menus.ts';
import { plainText } from '../format.ts';
import { MINDS_PORTRAIT_URL, portraitUrl } from '../portraits.ts';
import { errText, tell } from '../dialog.tsx';
import { AgentAvatar } from './Avatar.tsx';
import { PriorityBadge, TaskWork, WaitingFlag } from './TaskBits.tsx';
import WorkspaceAvatar from './WorkspaceAvatar.tsx';
import Icon from './Icon.tsx';
import { motion } from 'motion/react';
import { fade, listItem, variants } from '../motion.ts';
import { Skeleton, SkelAvatarRow, SkelBox } from './Skeleton.tsx';

/** The Home rail item: an overview of every workspace. Someone new gets a short intro and the Getting started checklist
 *  here instead, until every step is done or they dismiss it. */
export default function HomePage() {
  const loaded = useStore((s) => s.loaded);
  const state = useOnboarding((s) => s.state);
  // Steps can tick from anywhere (another tab, the admin, the other laptop): look again whenever the page shows.
  useEffect(() => { void useOnboarding.getState().refresh(); }, []);
  const start = !!state && !onboardingOver(state);
  return (
    <main className="welcome-page min-w-0 min-h-0 overflow-y-auto">
      <div className={`welcome-inner ${loaded && !start ? 'is-home' : ''}`}>
        {!loaded ? <WelcomeSkeleton /> : (
          <motion.div key={start ? 'start' : 'home'} className="welcome-body" {...variants(fade)}>
            {start ? <GettingStarted /> : <Home />}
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
      <div><Skeleton h={24} w={120} /><Skeleton h={13} w={260} className="mt-2" /></div>
      <div className="welcome-grid" aria-hidden>
        <Card as="section" large className="welcome-card"><Skeleton h={18} w={180} className="mb-4" /><RowsSkeleton /></Card>
        <Card as="section" large className="welcome-card"><Skeleton h={320} w="100%" shape="md" /><Skeleton h={12} w="90%" className="mt-4" /><Skeleton h={36} w="100%" shape="md" className="mt-4" /></Card>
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
        <Card as="section" large className="welcome-card" aria-labelledby="getting-started">
          <div className="flex items-baseline gap-2 mb-1">
            <h2 id="getting-started" className="font-black text-lead">Getting started</h2>
            <span className="text-xs text-ink-muted">{done} of {steps.length} done</span>
            <Button appearance="link" className="text-xs ml-auto" onClick={() => void useOnboarding.getState().setDismissed(true)}>Dismiss</Button>
          </div>
          <div className="welcome-progress" aria-hidden><span style={{ transform: `translateX(${(done / steps.length) * 100 - 100}%)` }} /></div>
          <ol className="welcome-steps">
            {steps.map((s, i) => <StepRow key={s.id} step={s} n={i + 1} primary={s.id === next} />)}
          </ol>
        </Card>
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
        <Button compact className={`shrink-0 ${primary ? 'primary' : ''}`} onClick={() => runAction(step.action!)}>{step.action.label}</Button>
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
    <Card as="section" large className="assistant-card" aria-label={assistant.name}>
      {portrait && <div className="portrait-frame"><img src={portrait} alt={`${assistant.name}'s portrait`} /></div>}
      <div className="assistant-card-body">
        <div className="flex items-center gap-3">
          <span className="assistant-face shrink-0"><AgentAvatar agent={assistant} size={44} /></span>
          <h2 className="font-black text-lead truncate">{assistant.name}</h2>
          <Pill className="accent shrink-0">Admin</Pill>
          {changeable && <Button appearance="link" className="text-ui ml-auto shrink-0" onClick={() => openPanel({ kind: 'admin' })}>Change</Button>}
        </div>
        <p className="mt-2 text-ui text-ink-muted">{lead}</p>
        <Button appearance="primary" className="assistant-cta" onClick={() => void openConversation(dm.id)}><Icon name="chat" size={16} />Message {assistant.name}</Button>
      </div>
    </Card>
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
const ROWS = 5;

/** Home: how things stand in every workspace. What needs you, the stats over a period, the open tasks and what each agent
 *  is doing, with the admin on the right. Only the stats follow the period; the rest is always now. It doesn't depend on
 *  the selected workspace, so every row says which one it belongs to. */
function Home() {
  const count = useStore((s) => s.workspaces.length);
  const dismissed = useOnboarding((s) => s.state?.dismissed && !Object.values(s.state.steps).every(Boolean));
  useEffect(() => watchHome(serverEventListeners), []);
  return (
    <>
      <header>
        <h1 className="welcome-title">Home</h1>
        <p className="home-lead">{count > 1 ? `Everything across your ${count} workspaces` : count ? 'Everything in your workspace' : 'No workspace yet'}</p>
      </header>
      <div className="welcome-grid">
        <div className="home-main">
          <NeedsYou />
          <Stats />
          <Tasks />
          <Team />
          {dismissed && <Button appearance="link" className="text-xs self-start" onClick={() => void useOnboarding.getState().setDismissed(false)}>Show Getting started again</Button>}
        </div>
        <div className="home-side">
          <AssistantCard changeable lead="Tell the admin what you're working on: it can create workspaces, agents, teams, channels and tasks for you." />
        </div>
      </div>
    </>
  );
}

/** Which workspace something belongs to: its logo and name. Nothing for a DM, which isn't in one. */
function WsTag({ id, lead }: { id: string | null | undefined; /** Text follows it on the same line. */ lead?: boolean }) {
  const ws = useStore((s) => s.workspaces.find((w) => w.id === id));
  return ws ? <span className={`ws-tag ${lead ? 'lead' : ''}`}><WorkspaceAvatar ws={ws} size={16} /><span className="truncate">{ws.name}</span></span> : null;
}

function LoadFailed({ what, retry }: { what: string; retry: () => void }) {
  return <p className="home-empty" role="alert">Couldn't load {what}.<Button appearance="link" onClick={retry}>Try again</Button></p>;
}

/** Everything unread in Activity, whichever workspace it's from (the same items as the rail's badge). */
function NeedsYou() {
  const loaded = useActivity((s) => s.loaded);
  const items = useActivity((s) => s.items);
  const conversations = useStore((s) => s.conversations);
  const setView = useStore((s) => s.setView);
  const waiting = unreadItems(items);
  // Nothing waiting: a quiet green banner instead of an empty card. Nothing at all until Activity has loaded.
  if (!loaded) return null;
  if (waiting.length === 0) return <p className="home-clear" role="status"><span className="home-clear-mark" aria-hidden><Icon name="check" size={12} stroke={3} /></span>You're all caught up.</p>;
  // A tab picked there earlier could hide some of these.
  const viewAll = () => { useActivity.getState().setFilter('all'); setView('activity'); };
  return (
    <Card appearance="home" as="section" aria-labelledby="needs-you">
      <div className="home-card-head">
        <h2 id="needs-you">Needs you</h2>
        <Pill className="danger">{waiting.length}</Pill>
        {waiting.length > ROWS && <Button appearance="link" className="text-ui ml-auto" onClick={viewAll}>View all<Icon name="chevron-right" size={16} /></Button>}
      </div>
      <ul className="home-rows">
        {waiting.slice(0, ROWS).map((item, i) => <NeedRow key={item.id} item={item} conv={conversations.find((c) => c.id === item.conversationId)} i={i} />)}
      </ul>
    </Card>
  );
}

function NeedRow({ item, conv, i }: { item: ActivityItem; conv: ConversationWithMembers | undefined; i: number }) {
  const agent = item.agentId ? conv?.members.find((m) => m.id === item.agentId) : undefined;
  const where = conv?.kind === 'group' ? `#${conv.title}` : null;
  const workspaceId = conv ? conv.kind === 'group' ? conv.workspaceId : null : item.workspaceId;
  const text = item.text && plainText(item.text);
  const icon = item.kind === 'approval' ? 'flag' : item.kind === 'ask' || item.kind === 'plan' ? 'info' : item.taskId ? 'clipboard' : null;
  return (
    <motion.li variants={listItem} custom={i} initial="initial" animate="animate">
      <Button appearance="plain" className="home-row" onClick={() => void openActivityItem(item)}>
        {agent ? <AgentAvatar agent={agent} size={36} /> : <span className="home-tile" aria-hidden><Icon name={icon ?? 'bell'} size={18} /></span>}
        <span className="min-w-0 flex-1">
          <span className="home-row-top">
            <span className="home-row-name">{headline(item, agent?.name ?? 'An agent', where)}</span>
            <span className="home-row-when">{formatWhen(item.createdAt)}</span>
          </span>
          {(text || workspaceId) && <span className="home-row-text"><WsTag id={workspaceId} lead={!!text} />{text}</span>}
        </span>
        {icon && agent && <Pill className={`shrink-0 ${item.kind === 'approval' ? 'warn' : ''}`}>{item.kind === 'approval' ? 'Approval' : item.kind === 'ask' ? 'Question' : item.kind === 'plan' ? 'Plan' : 'Task'}</Pill>}
      </Button>
    </motion.li>
  );
}

const usd = (n: number) => (n > 0 && n < 0.01 ? '<$0.01' : `$${n.toFixed(2)}`);
const replies = (n: number) => `${n} ${n === 1 ? 'reply' : 'replies'}`;

/** Weekly, Monthly or All time. A radio group: Tab reaches the picked one, the arrow keys, Home and End pick another. */
function PeriodSwitch() {
  const period = useHome((s) => s.period);
  const setPeriod = useHome((s) => s.setPeriod);
  const group = useRef<HTMLDivElement>(null);
  const onKeyDown = (e: KeyboardEvent) => {
    const at = HOME_PERIODS.findIndex((p) => p.id === period), n = HOME_PERIODS.length;
    const to = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? (at + 1) % n
      : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? (at + n - 1) % n
      : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : null;
    if (to === null) return;
    e.preventDefault();
    setPeriod(HOME_PERIODS[to].id);
    group.current?.querySelectorAll('button')[to].focus();
  };
  return (
    <Tabs appearance="segmented" ref={group} className="ml-auto shrink-0" role="radiogroup" aria-label="Period" onKeyDown={onKeyDown}>
      {HOME_PERIODS.map((p) => (
        <Button appearance="plain" key={p.id} type="button" role="radio" aria-checked={period === p.id} tabIndex={period === p.id ? 0 : -1} onClick={() => setPeriod(p.id)}>{p.label}</Button>
      ))}
    </Tabs>
  );
}

/** What happened in the period: what the agents' replies cost, how many there were and how many tasks were finished,
 *  then where the money went. While another period loads, the figures on show keep saying what they cover. */
function Stats() {
  const period = useHome((s) => s.period);
  const stats = useHome((s) => s.stats);
  const failed = useHome((s) => s.statsFailed);
  const shown = HOME_PERIODS.find((p) => p.id === (stats?.period ?? period))!;
  return (
    <Card appearance="home" as="section" aria-labelledby="stats" aria-busy={!failed && stats?.period !== period}>
      <div className="home-card-head">
        <h2 id="stats">Stats</h2>
        <span className="text-ui text-ink-muted" role="status">{shown.covers}</span>
        <PeriodSwitch />
      </div>
      {stats ? <StatsBody stats={stats} covers={shown.covers} /> : failed ? <LoadFailed what="the stats" retry={() => void useHome.getState().loadStats()} /> : <RowsSkeleton n={3} />}
    </Card>
  );
}

function StatsBody({ stats, covers }: { stats: HomeStats; covers: string }) {
  const openConversation = useStore((s) => s.openConversation);
  const cells = [
    { label: 'Cost', value: usd(stats.usd), sub: stats.usd ? `${usd(stats.usd / stats.replies)} per reply` : 'nothing spent' },
    { label: 'Replies', value: stats.replies, sub: 'from agents' },
    { label: 'Tasks finished', value: stats.finishedTasks, sub: 'moved to Done' },
  ];
  // The DMs are one row among the channels: they aren't in a workspace.
  const places: (Partial<HomeStats['channels'][number]> & { usd: number; replies: number })[] =
    [...stats.channels, ...(stats.direct.replies ? [stats.direct] : [])].sort((a, b) => b.usd - a.usd || b.replies - a.replies);
  const max = places[0]?.usd ?? 0;
  return (
    <>
      <div className="home-task-counts home-counts-3">
        {cells.map((c) => (
          <div key={c.label} className="home-task-count">
            <span className="home-task-count-label">{c.label}</span>
            <span className="home-task-count-num">{c.value}</span>
            <span className="home-stat-sub">{c.sub}</span>
          </div>
        ))}
      </div>
      {places.length === 0 ? (
        <p className="home-empty"><Icon name="info" size={18} />{stats.period === 'all' ? 'No replies yet.' : `No replies in the ${covers.toLowerCase()}.`}</p>
      ) : (
        <>
          <h3 className="home-sub">By channel</h3>
          <ul className="cost-list">
            {places.slice(0, ROWS).map((c) => (
              <li key={c.conversationId ?? 'direct'} className="cost-row" data-tip={`${c.title ? `#${c.title}` : 'Direct messages'}: $${c.usd.toFixed(4)} over ${replies(c.replies)}`}>
                <span className="min-w-0">
                  {c.conversationId
                    ? <Button appearance="link" className="quiet block max-w-full truncate text-left text-sm" onClick={() => void openConversation(c.conversationId!)}>#{c.title}{c.archived && <span className="text-ink-muted font-normal"> · archived</span>}</Button>
                    : <span className="block truncate text-sm">Direct messages</span>}
                  <WsTag id={c.workspaceId} />
                </span>
                <div className="cost-track"><div className="cost-bar" style={{ width: `${c.usd ? Math.max(2, (c.usd / max) * 100) : 0}%` }} /></div>
                <span className="text-sm font-bold tabular-nums text-right">{usd(c.usd)}</span>
                <span className="text-xs tabular-nums text-right text-ink-muted">{replies(c.replies)}</span>
              </li>
            ))}
          </ul>
          {places.length > ROWS && <p className="text-xs text-ink-muted pt-2">and {places.length - ROWS} more</p>}
        </>
      )}
    </>
  );
}

type Job = { conv: ConversationWithMembers; turn: LiveTurn };
type Member = { agent: Agent; jobs: Job[]; channels: number };

/** Every agent: who is working and on what, who is idle and who is on vacation. One agent can work in several channels at
 *  once, each on its own branch and worktree, so a working agent lists every one of those jobs under its name. */
function Team() {
  const conversations = useStore((s) => s.conversations);
  const liveTurns = useStore((s) => s.liveTurns);
  const openConversation = useStore((s) => s.openConversation);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  const running = Object.keys(liveTurns).length;
  const [lastUsed, setLastUsed] = useState<Record<string, string> | null>(null);
  useEffect(() => { api.lastUsed().then(setLastUsed).catch(() => setLastUsed({})); }, [running]);

  const members = new Map<string, Member>();
  const add = (agent: Agent) => members.get(agent.id) ?? members.set(agent.id, { agent, jobs: [], channels: 0 }).get(agent.id)!;
  for (const c of conversations) for (const a of c.members) { const m = add(a); if (c.kind === 'group' && !c.archivedAt) m.channels++; }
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
    <Card appearance="home" as="section" aria-labelledby="team">
      <div className="home-card-head">
        <h2 id="team">Team</h2>
        {summary && <span className="text-ui text-ink-muted">{summary}</span>}
      </div>
      {!lastUsed ? <RowsSkeleton n={3} /> : list.length === 0 ? (
        <p className="home-empty"><Icon name="users" size={18} />No agents yet.</p>
      ) : (
        <ul className="home-rows">
          {list.map(({ agent, jobs, channels }) => {
            const off = onVacation(agent);
            const last = lastUsed[agent.id];
            return (
              <li key={agent.id} className={`team-row ${off ? 'off' : ''}`}>
                <Button appearance="plain" className="home-row" onClick={() => (jobs.length === 1 ? void openConversation(jobs[0].conv.id) : openDm(agent))}
                  data-tip={jobs.length === 1 ? `Open ${jobs[0].conv.kind === 'group' ? `#${jobs[0].conv.title}` : 'the DM'}` : `Open DM with ${agent.name}`}>
                  <span className="home-live"><AgentAvatar agent={agent} size={36} />{jobs.length > 0 && <span className="home-live-dot" aria-hidden />}</span>
                  <span className="min-w-0 flex-1">
                    <span className="home-row-top">
                      <span className="home-row-name">{agent.name}{agent.description && <span className="font-normal text-ink-muted"> · {agent.description.split(/[.\n]/)[0]}</span>}</span>
                    </span>
                    <span className="home-row-text">
                      {jobs.length === 1 ? <JobLine job={jobs[0]} />
                        : jobs.length > 1 ? `In ${jobs.map((j) => jobWhere(j.conv)).join(', ')}`
                        : off ? "Won't reply or work until set back to At work"
                        : `${channels ? `In ${channels} channel${channels === 1 ? '' : 's'}` : agent.admin ? 'Admin' : 'Not in a channel'} · ${last ? `last replied ${formatWhen(last)}` : 'no replies yet'}`}
                    </span>
                  </span>
                  {jobs.length > 0 ? <Pill className="lg team-status warn shrink-0">{jobs.length > 1 ? `Working on ${jobs.length} tasks` : `Working ${since(jobs[0].turn.startedAt, now).replace(/^for /, '')}`}</Pill>
                    : off ? <Pill className="lg team-status shrink-0"><span className="team-status-emoji" aria-hidden>🌴</span>On vacation</Pill>
                    : <Pill className="lg team-status success shrink-0">Idle</Pill>}
                </Button>
                {jobs.length > 1 && (
                  <ul className="team-jobs">
                    {jobs.map((j) => (
                      <li key={j.conv.id}>
                        <Button appearance="plain" className="team-job" onClick={() => void openConversation(j.conv.id)} data-tip={`Open ${jobWhere(j.conv)}`}>
                          <span className="min-w-0 flex-1"><JobLine job={j} /></span>
                          <span className="home-row-when">{since(j.turn.startedAt, now).replace(/^for /, '')}</span>
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

const jobWhere = (c: ConversationWithMembers) => (c.kind === 'group' ? `#${c.title}` : 'a DM');

/** Where a job runs (the workspace, the channel and its branch, which is its own worktree) and the last line it wrote,
 *  which goes under the rest when there is no room beside it. */
function JobLine({ job }: { job: Job }) {
  const { conv, turn } = job;
  const said = turn.liveText ? plainText(turn.liveText.split('\n').filter(Boolean).pop() ?? '') : 'Working…';
  return (
    <span className="job-line">
      <span className="job-where">
        <WsTag id={conv.kind === 'group' ? conv.workspaceId : null} />
        <span className="job-place">{jobWhere(conv)}</span>
        {conv.branch && <span className="team-branch"><Icon name="branch" size={12} /><span className="truncate">{conv.branch}</span></span>}
      </span>
      <span className="job-said">{said}</span>
    </span>
  );
}

const OPEN_STATUSES = TASK_STATUSES.filter((t) => t.id !== 'done');

/** Every workspace's open tasks: a count per column, then the tasks (Review first, then by priority). "Show all" opens the
 *  rest here, and the links at the bottom each open one workspace's board, since no board covers them all. */
function Tasks() {
  const tasks = useHome((s) => s.tasks);
  const failed = useHome((s) => s.tasksFailed);
  const conversations = useStore((s) => s.conversations);
  const workspaces = useStore((s) => s.workspaces);
  const openPanel = useStore((s) => s.openPanel);
  const openTask = useStore((s) => s.openTask);
  const [all, setAll] = useState(false);
  const agents = useMemo(() => [...new Map(conversations.flatMap((c) => c.members).map((a) => [a.id, a])).values()], [conversations]);
  const open = [...(tasks ?? [])].sort((a, b) => OPEN_ORDER.indexOf(a.status) - OPEN_ORDER.indexOf(b.status) || PRIORITY_ORDER.indexOf(a.priority) - PRIORITY_ORDER.indexOf(b.priority));
  const boards = workspaces.map((ws) => ({ ws, n: open.filter((t) => t.workspaceId === ws.id).length })).filter((b) => b.n > 0);
  const openBoard = async (id: string) => {
    const s = useStore.getState();
    try { await s.selectWorkspace(id); } catch (e) { void tell(errText(e)); return; }
    s.setView('task');
  };
  let body: ReactNode;
  if (failed) body = <LoadFailed what="the tasks" retry={() => void useHome.getState().loadTasks()} />;
  else if (!tasks) body = <RowsSkeleton n={2} />;
  else if (!workspaces.length) body = <p className="home-empty">Tasks belong to a workspace.<Button appearance="link" onClick={() => openPanel({ kind: 'addWorkspace' })}>Create workspace</Button></p>;
  else if (!open.length) body = <p className="home-empty"><Icon name="clipboard" size={18} />No open tasks.</p>;
  else {
    body = (
      <>
        <ul className="home-rows">
          {open.slice(0, all ? undefined : ROWS).map((t, i) => (
            <motion.li key={t.id} variants={listItem} custom={i} initial="initial" animate="animate">
              <Button appearance="plain" className="home-row compact" onClick={() => void openTask(t.id, t.workspaceId).catch((e: unknown) => void tell(errText(e)))}>
                <span className={`status-dot s-${t.status}`} aria-label={TASK_STATUSES.find((s) => s.id === t.status)?.label} role="img" />
                <span className="min-w-0 flex-1">
                  <span className="home-row-name block">{t.title}</span>
                  <span className="home-row-text"><WsTag id={t.workspaceId} /></span>
                </span>
                <PriorityBadge priority={t.priority} />
                <WaitingFlag task={t} />
                <TaskWork task={t} agents={agents} size={22} />
              </Button>
            </motion.li>
          ))}
        </ul>
        {open.length > ROWS && <Button appearance="link" className="text-ui mt-2" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${open.length}`}</Button>}
        <div className="home-boards">
          <span>Open a board:</span>
          {boards.map(({ ws, n }) => <Button appearance="link" key={ws.id} onClick={() => void openBoard(ws.id)} aria-label={`${ws.name}'s board, ${n} open`}><WsTag id={ws.id} />({n})</Button>)}
        </div>
      </>
    );
  }
  return (
    <Card appearance="home" as="section" aria-labelledby="tasks">
      <div className="home-card-head"><h2 id="tasks">Open tasks</h2></div>
      {!failed && (
        <div className="home-task-counts home-counts-3">
          {OPEN_STATUSES.map((s) => (
            <div key={s.id} className="home-task-count">
              <span className="home-task-count-label"><span className={`status-dot s-${s.id}`} aria-hidden />{s.label}</span>
              <span className="home-task-count-num">{tasks ? open.filter((t) => t.status === s.id).length : '…'}</span>
            </div>
          ))}
        </div>
      )}
      {body}
    </Card>
  );
}
