import { Button, IconButton, Pill, Card } from './ui/Controls.tsx';
import { useEffect, useState } from 'react';
import { APP_TOOLS, CODEX_EFFORTS, TASK_STATUSES, engineFacts, keepsNotes, type AgentOverview, type MindDetails, type Task } from 'shared';
import { api } from '../api.ts';
import { useStore } from '../store.ts';
import { formatWhen } from '../tasks.ts';
import { plainText } from '../format.ts';
import { AgentAvatar } from './Avatar.tsx';
import { PriorityBadge } from './TaskBits.tsx';
import Icon from './Icon.tsx';
import { MINDS_PORTRAIT_URL, NONE_PORTRAIT_URL, portraitUrl } from '../portraits.ts';
import { Skeleton, SkelBox, SkelLines } from './Skeleton.tsx';
import { motion } from 'motion/react';
import { fade, variants } from '../motion.ts';
import { PortraitNone } from './PortraitPanel.tsx';
import { confirmDeleteAgent, permanent } from '../menus.ts';
import { tell } from '../dialog.tsx';

const usd = (n: number) => (n > 0 && n < 0.01 ? '<$0.01' : `$${n.toFixed(2)}`);
const statusLabel = (s: Task['status']) => TASK_STATUSES.find((x) => x.id === s)?.label ?? s;

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="profile-stat">
      <div className="profile-stat-label">{label}</div>
      <div className="profile-stat-value">{value}</div>
      {sub && <div className="profile-stat-sub">{sub}</div>}
    </div>
  );
}

/** The figures and lists before they load: the same cards with grey blocks. */
function ProfileSkeleton() {
  return (
    <SkelBox label="Loading…" className="flex flex-col gap-5">
      <Card as="section" large className="profile-stats" aria-hidden>
        <div className="profile-card-title"><Skeleton h={14} w={72} /></div>
        <div className="profile-stat-row" style={{ '--cells': 4 } as React.CSSProperties}>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="profile-stat"><Skeleton h={10} w="50%" /><Skeleton h={22} w="70%" className="mt-2" /><Skeleton h={9} w="40%" className="mt-2" /></div>
          ))}
        </div>
      </Card>
      {[0, 1].map((c) => (
        <Card as="section" large key={c} className="profile-card" aria-hidden>
          <Skeleton h={14} w={162} className="mb-5" />
          <div className="flex flex-col gap-5">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex items-start gap-6">
                <span className="flex flex-col gap-2 flex-1"><Skeleton h={12} w={`${30 + ((i * 17 + c * 9) % 30)}%`} /><SkelLines lines={2} seed={i + c} h={10} /></span>
                <Skeleton h={16} w={50} />
              </div>
            ))}
          </div>
        </Card>
      ))}
    </SkelBox>
  );
}

/** A row of figures in one card, split by thin lines. */
function Stats({ title, children }: { title: string; children: React.ReactNode[] }) {
  const cells = children.flat().filter(Boolean);
  return (
    <Card as="section" large className="profile-stats">
      <h2 className="profile-card-title">{title}</h2>
      <div className="profile-stat-row" style={{ '--cells': cells.length } as React.CSSProperties}>{cells}</div>
    </Card>
  );
}

function ProfileCard({ title, aside, children }: { title: string; aside?: string; children: React.ReactNode }) {
  return (
    <Card as="section" large className="profile-card">
      <div className="profile-card-head">
        <h2 className="profile-card-title">{title}</h2>
        {aside && <span className="text-xs text-ink-muted">{aside}</span>}
      </div>
      {children}
    </Card>
  );
}


const PAGE = 10;

/** One page of a long list, and the ‹ 1 2 3 › under it. Goes back to the first page when the list changes size. */
function usePage<T>(list: T[]) {
  const [page, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(list.length / PAGE));
  useEffect(() => { setPage(0); }, [list.length]);
  const at = Math.min(page, pages - 1);
  return { items: list.slice(at * PAGE, at * PAGE + PAGE), pager: <Pager page={at} pages={pages} total={list.length} onPage={setPage} /> };
}

function Pager({ page, pages, total, onPage }: { page: number; pages: number; total: number; onPage: (p: number) => void }) {
  if (pages < 2) return null;
  // Every page number when there are few; otherwise the first, the last and the ones next to the current page.
  const shown = Array.from({ length: pages }, (_, i) => i).filter((i) => pages <= 7 || i === 0 || i === pages - 1 || Math.abs(i - page) <= 1);
  return (
    <nav className="pager" aria-label="Pages">
      <span className="pager-range">{page * PAGE + 1}–{Math.min(total, page * PAGE + PAGE)} of {total}</span>
      <div className="pager-pages">
        <IconButton disabled={page === 0} onClick={() => onPage(page - 1)} data-tip="Previous page" aria-label="Previous page"><Icon name="chevron-left" size={14} /></IconButton>
        {shown.map((i, k) => (
          <span key={i} className="contents">
            {k > 0 && i - shown[k - 1] > 1 && <span className="pager-gap" aria-hidden>…</span>}
            <Button appearance="plain" className="pager-num" aria-current={i === page ? 'page' : undefined} onClick={() => onPage(i)}>{i + 1}</Button>
          </span>
        ))}
        <IconButton disabled={page === pages - 1} onClick={() => onPage(page + 1)} data-tip="Next page" aria-label="Next page"><Icon name="chevron-right" size={14} /></IconButton>
      </div>
    </nav>
  );
}

/** One agent's page: who it is, what it has cost, what it said recently, and its tasks. Edit opens the settings modal.
 *  `onBack` is where Back goes (the Agents grid when opened there); without it Back opens the agent's DM. */
export default function AgentPage({ agentId: agentPage, onBack }: { agentId: string; onBack?: () => void }) {
  const { conversations, openDetails, trySelect, jumpToMessage, openTask: openTaskOnBoard, refresh } = useStore();
  const agents = useStore((s) => s.agents);
  // Every agent, also one with no DM or channel (opened from the Agents page).
  const agent = agents.find((a) => a.id === agentPage) ?? conversations.flatMap((c) => c.members).find((a) => a.id === agentPage);
  const dm = conversations.find((c) => c.kind === 'direct' && c.members[0]?.id === agentPage);
  const [data, setData] = useState<AgentOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [memProblems, setMemProblems] = useState<string[]>([]);
  const [tidyNote, setTidyNote] = useState('');
  const [mind, setMind] = useState<MindDetails | null>(null);
  const mindsAgent = agent?.engine === 'minds' ? agent : undefined;
  // A Mind's name, cognition balance, skills and apps come from HelloMinds.
  useEffect(() => {
    setMind(null);
    if (!mindsAgent?.mindId) return;
    let live = true;
    api.mindDetails(mindsAgent.id).then((d) => live && setMind(d)).catch((e) => live && setMind({ mind: null, cognition: null, skills: null, apps: null, error: String(e) }));
    return () => { live = false; };
  }, [mindsAgent?.id, mindsAgent?.mindId]);
  // Reload when the agent changes or anything it says lands (its cost and recent replies move).
  const lastReply = useStore((s) => Object.values(s.messages).flat().filter((m) => m.agentId === agentPage).length);

  useEffect(() => {
    if (!agentPage) return;
    let live = true;
    api.agentOverview(agentPage).then((d) => { if (live) { setData(d); setError(null); } }).catch((e) => live && setError(String(e)));
    api.getMemory(agentPage).then((m) => { if (live) setMemProblems(m.status.problems); }).catch(() => { /* no warning */ });
    return () => { live = false; };
  }, [agentPage, lastReply]);

  const recentPage = usePage(data?.recent ?? []);
  // Open tasks first, then the completed ones, paged together; each page shows the heading of the group it is in.
  const taskList = [...(data?.tasks.open ?? []).map((t) => ({ t, group: 'Open' })), ...(data?.tasks.done ?? []).map((t) => ({ t, group: 'Completed' }))];
  const taskPage = usePage(taskList);

  if (!agent) return <main className="grid place-items-center text-ink-muted">This agent no longer exists.</main>;

  const openTask = (t: Task) => openTaskOnBoard(t.id, t.workspaceId);
  // The coding CLIs' and Minds' replies carry no $ figure, so their breakdown is by replies instead.
  const facts = engineFacts(agent.engine);
  const effort = CODEX_EFFORTS.find((x) => x.id === agent.reasoningEffort);
  const byReplies = !facts.costUsd;
  const measure = (c: AgentOverview['cost']['byConversation'][number]) => (byReplies ? c.replies : c.usd);
  const maxConv = Math.max(0, ...(data?.cost.byConversation.map(measure) ?? []));

  // A Mind that hasn't picked its own portrait shows the Minds one, like a real portrait (not the "no portrait" ghost).
  const portrait = portraitUrl(agent.portrait) ?? (agent.engine === 'minds' ? MINDS_PORTRAIT_URL : null);
  const edit = dm ? () => openDetails('about', dm.id) : undefined;
  // Deleting leaves the page: Back's place (the Agents grid), else Chat with no agent page over it.
  const remove = async () => {
    if (!(await confirmDeleteAgent(agent))) return;
    try {
      await api.deleteAgent(agent.id);
      if (onBack) onBack(); else useStore.setState({ agentPage: null });
      await refresh();
    } catch (e) { void tell(String(e)); }
  };

  return (
    <main className={`agent-profile${portrait || NONE_PORTRAIT_URL ? ' has-portrait' : ''}`}>
      <div className="profile-inner">
        {(onBack || dm) && <Button appearance="link" className="agent-editor-back" onClick={() => (onBack ? onBack() : dm && void trySelect(dm.id))}><Icon name="arrow-left" size={14} />Back</Button>}
        <header className="profile-hero">
          <span className="profile-avatar"><AgentAvatar agent={agent} size={65} /></span>
          <div className="min-w-0 flex-1">
            <h1 className="profile-name">{agent.name}{agent.admin && <span className="app-badge light" data-tip="The Manager: sets up the app for you and runs every channel">Manager</span>}</h1>
            <p className="profile-desc">{agent.description || agent.persona.split('\n')[0]}</p>
            <div className="profile-tags">
              {agent.engine === 'minds'
                ? <Pill className="framed">Minds · {mind?.mind?.name ?? 'Mind'}{mind?.mind?.model ? ` · ${mind.mind.model}` : ''}</Pill>
                : <Pill className="framed">{facts.label} · {agent.model || 'default model'}{effort ? ` · ${effort.label.toLowerCase()} effort` : ''}</Pill>}
              {mind?.mind && !mind.mind.isEnabled && <Pill className="framed danger">turned off</Pill>}
              {facts.sandbox && <Pill className="framed">{agent.sandbox.replace(/-/g, ' ')}{facts.networkToggle && agent.sandbox === 'workspace-write' && agent.networkAccess ? ' + network' : ''}</Pill>}
              <Pill className="framed">{agent.replyLength} replies</Pill>
              {agent.language && <Pill className="framed">{agent.language}</Pill>}
              {facts.costUsd && agent.maxBudgetUsd != null && <Pill className="framed">max {usd(agent.maxBudgetUsd)} / turn</Pill>}
            </div>
          </div>
          {dm && (
            <div className="profile-actions">
              {!permanent(agent) && <IconButton className="profile-delete" onClick={() => void remove()} data-tip="Delete agent" aria-label={`Delete ${agent.name}`}><Icon name="trash" size={16} /></IconButton>}
              <Button onClick={() => void trySelect(dm.id)}><Icon name="chat" size={14} />Message</Button>
              <Button appearance="primary" onClick={edit}><Icon name="wrench" size={14} />Edit Settings</Button>
            </div>
          )}
        </header>

        <div className="profile-body">
          <div className="profile-main">
            {memProblems.length > 0 && (
              <div className="mem-warn" role="alert">
                <span className="min-w-0">{tidyNote || `${agent.name}'s memory is over its cap: ${memProblems.join('; ')}.`}</span>
                {!tidyNote && keepsNotes(agent) && (
                  <Button compact className="shrink-0" onClick={() => api.tidyMemory(agent.id).then(() => setTidyNote('Asked to tidy. The reply shows in the direct chat.')).catch((e) => setTidyNote(String(e)))}>Tidy memory</Button>
                )}
              </div>
            )}
            {agent.admin && (
              <ProfileCard title="What it can do in the app" aside="the Manager only; in channels just the channel ones">
                <div className="grid gap-4 md:grid-cols-2 text-ui">
                  {([['Right away', false], ['Asks you first', true]] as const).map(([label, ask]) => (
                    <div key={label}>
                      <div className="profile-stat-label mb-1">{label}</div>
                      <ul className="space-y-1">
                        {APP_TOOLS.filter((t) => t.ask === ask).map((t) => (
                          <li key={t.name} className="flex items-center gap-2"><Icon name={ask ? 'info' : 'check'} size={13} className="shrink-0" />{t.label}</li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
                <p className="text-xs mt-3 text-ink-muted">Everything it does goes through the app like your own clicks, so you see it happen. It isn't a channel member: it can post in a channel for you.</p>
              </ProfileCard>
            )}
            {error && <div className="text-ui text-danger">{error}</div>}
            {!data && !error && <ProfileSkeleton />}

            {data && (
              <motion.div className="flex flex-col gap-5" {...variants(fade)}>
                <Stats title={agent.engine === 'minds' || facts.billing ? 'Activity' : 'Spend'}>
                  {agent.engine === 'minds' ? [
                    // Minds replies carry no $ figure: they use the Mind's cognition on HelloMinds.
                    <Stat key="r" label="Replies" value={String(data.cost.replies)} />,
                    <Stat key="c" label="Cognition" value={mind?.cognition == null ? '—' : mind.cognition.toFixed(2)}
                      sub={mind?.cognition != null && mind.cognition <= 0 ? 'Out: it can\'t reply until topped up' : 'balance on HelloMinds'} />,
                    data.cost.totalUsd > 0 && <Stat key="e" label="Earlier cost" value={usd(data.cost.totalUsd)} sub="before switching to Minds" />,
                  ] : facts.billing ? [
                    // The coding CLIs' replies carry no $ figure (the user's plan); any cost shown is from Claude turns before a switch.
                    <Stat key="r" label="Replies" value={String(data.cost.replies)} />,
                    <Stat key="c" label="Cost" value="Plan" sub={`${facts.short} bills ${facts.billing}`} />,
                    data.cost.totalUsd > 0 && <Stat key="e" label="Earlier Claude cost" value={usd(data.cost.totalUsd)} sub={`before switching to ${facts.short}`} />,
                  ] : [
                    <Stat key="t" label="Total cost" value={usd(data.cost.totalUsd)} sub={`${data.cost.replies} ${data.cost.replies === 1 ? 'reply' : 'replies'}`} />,
                    <Stat key="7" label="Last 7 days" value={usd(data.cost.last7dUsd)} sub="spent" />,
                    <Stat key="p" label="Per reply" value={data.cost.replies ? usd(data.cost.totalUsd / data.cost.replies) : '—'} sub="average" />,
                  ]}
                  {[<Stat key="d" label="Tasks done" value={String(data.tasks.done.length)} sub={`${data.tasks.open.length} open`} />]}
                </Stats>

                {agent.engine === 'minds' && mind && (
                  <ProfileCard title="On HelloMinds" aside="change these on HelloMinds">
                    {mind.error && <p className="text-ui mb-2 text-danger">{mind.error}</p>}
                    <div className="text-ui space-y-2">
                      <p><span className="font-bold">Skills: </span>{mind.skills == null ? '—' : mind.skills.length ? mind.skills.join(', ') : 'none'}</p>
                      <p><span className="font-bold">Apps: </span>{mind.apps == null ? '—' : mind.apps.length ? mind.apps.join(', ') : 'none'}</p>
                      <p className="text-ink-muted">It runs on HelloMinds, so it can't see or change this project's files. It keeps its own memory there.</p>
                    </div>
                  </ProfileCard>
                )}

                <ProfileCard title={byReplies ? 'Replies by conversation' : 'Cost by conversation'}>
                  {data.cost.byConversation.length === 0 ? (
                    <p className="text-ui text-ink-muted">No replies yet, so nothing spent.</p>
                  ) : (
                    <ul className="cost-list">
                      {data.cost.byConversation.map((c) => (
                        <li key={c.conversationId} className="cost-row" data-tip={`${c.kind === 'group' ? '#' : ''}${c.title}: $${c.usd.toFixed(4)} over ${c.replies} ${c.replies === 1 ? 'reply' : 'replies'}`}>
                          <Button appearance="link" className="quiet truncate text-left text-sm" onClick={() => void trySelect(c.conversationId)}>{c.kind === 'group' ? '#' : ''}{c.title}</Button>
                          <div className="cost-track"><div className="cost-bar" style={{ width: `${maxConv ? Math.max(2, (measure(c) / maxConv) * 100) : 0}%` }} /></div>
                          <span className="text-sm font-bold tabular-nums text-right">{byReplies ? (c.usd > 0 ? usd(c.usd) : '') : usd(c.usd)}</span>
                          <span className="text-xs tabular-nums text-right text-ink-muted">{c.replies} {c.replies === 1 ? 'reply' : 'replies'}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </ProfileCard>

                <ProfileCard title="Recent activity">
                  {data.recent.length === 0 ? (
                    <p className="text-ui text-ink-muted">{agent.name} hasn't replied anywhere yet.</p>
                  ) : (
                    <>
                      <ul className="profile-list">
                        {recentPage.items.map((r) => (
                          <li key={r.messageId}>
                            <Button appearance="plain" className="activity-row" onClick={() => void jumpToMessage(r.conversationId, r.messageId)}>
                              <div className="min-w-0">
                                <div className="activity-meta">
                                  <span className="activity-where">{r.kind === 'group' && <Icon name="hash" size={13} />}{r.title}</span>
                                  <span className="activity-when">{formatWhen(r.createdAt)}</span>
                                </div>
                                <p className="activity-text">{r.text ? plainText(r.text) : <i>(tool calls only)</i>}</p>
                              </div>
                              {r.costUsd != null && <span className="activity-cost">{usd(r.costUsd)}</span>}
                            </Button>
                          </li>
                        ))}
                      </ul>
                      {recentPage.pager}
                    </>
                  )}
                </ProfileCard>

                <ProfileCard title="Tasks" aside={`${data.tasks.done.length} done · ${data.tasks.open.length} open`}>
                  {data.tasks.open.length + data.tasks.done.length === 0 ? (
                    <p className="text-ui text-ink-muted">No tasks assigned to {agent.name}.</p>
                  ) : (
                    <>
                      <ul className="profile-list">
                        {taskPage.items.map(({ t, group }, i) => (
                          <li key={t.id}>
                            {(i === 0 || taskPage.items[i - 1].group !== group) && <div className="profile-list-group">{group}</div>}
                            <Button appearance="plain" className="agent-activity flex items-center gap-2" onClick={() => void openTask(t)}>
                              <span className={`text-sm truncate flex-1 ${t.status === 'done' ? 'line-through text-ink-muted' : ''}`}>{t.title}</span>
                              {/* The status carries its board dot, so it never reads like the grey priority pill beside it. */}
                              {t.status !== 'done' && <Pill className="framed task-status"><span className={`status-dot s-${t.status}`} aria-hidden />{statusLabel(t.status)}</Pill>}
                              <PriorityBadge priority={t.priority} />
                              <span className="text-xs shrink-0 text-ink-muted">{formatWhen(t.updatedAt)}</span>
                            </Button>
                          </li>
                        ))}
                      </ul>
                      {taskPage.pager}
                    </>
                  )}
                </ProfileCard>
              </motion.div>
            )}
          </div>

          <aside className="profile-side">
            <div className="portrait-panel">
              <div className="portrait-frame">
                {portrait ? <img src={portrait} alt={`${agent.name}'s portrait`} />
                  : NONE_PORTRAIT_URL ? <PortraitNone /> : <span className="portrait-none"><Icon name="user" size={50} stroke={1.5} /><span>No portrait</span></span>}
              </div>
            </div>
          </aside>
        </div>
      </div>
    </main>
  );
}
