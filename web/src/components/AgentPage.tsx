import { useEffect, useState } from 'react';
import { APP_TOOLS, ASSISTANT_ID, TASK_STATUSES, type AgentOverview, type MindDetails, type Task } from 'shared';
import { api } from '../api.ts';
import { useStore } from '../store.ts';
import { formatWhen, useTasks } from '../tasks.ts';
import { cacheShareLabel, formatTokens } from '../format.ts';
import { AgentAvatar } from './Avatar.tsx';
import { PriorityBadge } from './TaskBits.tsx';
import Icon from './Icon.tsx';

const usd = (n: number) => (n > 0 && n < 0.01 ? '<$0.01' : `$${n.toFixed(2)}`);
const statusLabel = (s: Task['status']) => TASK_STATUSES.find((x) => x.id === s)?.label ?? s;

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="stat-tile">
      <div className="text-[13px] font-bold uppercase tracking-wide" style={{ color: 'var(--ink-muted)' }}>{label}</div>
      <div className="font-black text-[27px] leading-tight mt-1">{value}</div>
      {sub && <div className="text-[13px] mt-0.5" style={{ color: 'var(--ink-muted)' }}>{sub}</div>}
    </div>
  );
}

function Card({ title, aside, children }: { title: string; aside?: string; children: React.ReactNode }) {
  return (
    <section className="agent-card">
      <div className="flex items-baseline gap-2 mb-3">
        <h2 className="font-black text-[16px]">{title}</h2>
        {aside && <span className="text-[13px]" style={{ color: 'var(--ink-muted)' }}>{aside}</span>}
      </div>
      {children}
    </section>
  );
}

/** One agent's page: who it is, what it has cost, what it said recently, and its tasks. Edit opens the settings modal. */
export default function AgentPage() {
  const { agentPage, conversations, openDetails, trySelect, jumpToMessage, selectWorkspace, selectedWorkspaceId, setView } = useStore();
  const agent = conversations.flatMap((c) => c.members).find((a) => a.id === agentPage);
  const dm = conversations.find((c) => c.kind === 'direct' && c.members[0]?.id === agentPage);
  const [data, setData] = useState<AgentOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [memProblems, setMemProblems] = useState<string[]>([]);
  const [tidyNote, setTidyNote] = useState('');
  const [mind, setMind] = useState<MindDetails | null>(null);
  const mindsAgent = conversations.flatMap((c) => c.members).find((a) => a.id === agentPage && a.engine === 'minds');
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

  if (!agent) return <main className="grid place-items-center" style={{ color: 'var(--ink-muted)' }}>This agent no longer exists.</main>;

  const openTask = async (t: Task) => {
    if (t.workspaceId !== selectedWorkspaceId) await selectWorkspace(t.workspaceId);
    setView('task');
    await useTasks.getState().load(t.workspaceId);
    useTasks.getState().setOpen({ mode: 'edit', id: t.id });
  };
  // Codex and Minds replies carry no $ figure, so their breakdown is by replies instead.
  const byReplies = agent?.engine !== 'claude';
  const measure = (c: AgentOverview['cost']['byConversation'][number]) => (byReplies ? c.replies : c.usd);
  const maxConv = Math.max(0, ...(data?.cost.byConversation.map(measure) ?? []));

  return (
    <main className="flex flex-col min-w-0 min-h-0 bg-white">
      <header className="flex items-center gap-2 px-5 shrink-0" style={{ height: 49, borderBottom: '1px solid var(--line)' }}>
        {dm && <button className="icon-btn" title={`Back to ${agent.name}`} aria-label="Back to the chat" onClick={() => void trySelect(dm.id)}><Icon name="arrow-left" size={16} /></button>}
        <div className="font-black text-[19px] truncate">{agent.name}</div>
        <div className="ml-auto flex gap-2 shrink-0">
          {dm && <button className="btn" onClick={() => void trySelect(dm.id)}>Message</button>}
          {dm && <button className="btn primary" onClick={() => openDetails('about', dm.id)}>Edit</button>}
        </div>
      </header>

      <div className="flex-1 overflow-y-auto">
        <div className="max-w-[880px] mx-auto px-6 py-6 space-y-5">
          <div className="flex items-center gap-4">
            <AgentAvatar agent={agent} size={72} />
            <div className="min-w-0">
              <h1 className="font-black text-[25px] leading-tight flex items-center gap-2">{agent.name}{agent.id === ASSISTANT_ID && <span className="app-badge light" title="Can set up the app for you">app</span>}</h1>
              <p className="text-[15px]" style={{ color: 'var(--ink-muted)' }}>{agent.description || agent.persona.split('\n')[0]}</p>
              <div className="flex flex-wrap gap-1.5 mt-2">
                {agent.engine === 'minds'
                  ? <span className="chip">Minds · {mind?.mind?.name ?? 'Mind'}{mind?.mind?.model ? ` · ${mind.mind.model}` : ''}</span>
                  : <span className="chip">{agent.engine === 'codex' ? 'OpenAI Codex' : 'Claude Code'} · {agent.model || 'default model'}</span>}
                {mind?.mind && !mind.mind.isEnabled && <span className="chip" style={{ color: '#E01E5A' }}>turned off</span>}
                {agent.engine === 'codex' && <span className="chip">{agent.sandbox.replace(/-/g, ' ')}{agent.sandbox === 'workspace-write' && agent.networkAccess ? ' + network' : ''}</span>}
                <span className="chip">{agent.replyLength} replies</span>
                {agent.language && <span className="chip">{agent.language}</span>}
                {agent.engine === 'claude' && agent.maxBudgetUsd != null && <span className="chip">max {usd(agent.maxBudgetUsd)} / turn</span>}
              </div>
            </div>
          </div>

          {memProblems.length > 0 && (
            <div className="mem-warn" role="alert">
              <span className="min-w-0">{tidyNote || `${agent.name}'s memory is over its cap: ${memProblems.join('; ')}.`}</span>
              {!tidyNote && agent.engine !== 'minds' && !(agent.engine === 'codex' && agent.sandbox === 'read-only') && (
                <button className="btn small shrink-0" onClick={() => api.tidyMemory(agent.id).then(() => setTidyNote('Asked to tidy. The reply shows in the direct chat.')).catch((e) => setTidyNote(String(e)))}>Tidy memory</button>
              )}
            </div>
          )}
          {agent.id === ASSISTANT_ID && (
            <Card title="What it can do in the app" aside="the only agent that can">
              <div className="grid gap-4 md:grid-cols-2 text-[14px]">
                {([['Right away', false], ['Asks you first', true]] as const).map(([label, ask]) => (
                  <div key={label}>
                    <div className="text-[13px] font-bold uppercase tracking-wide mb-1" style={{ color: 'var(--ink-muted)' }}>{label}</div>
                    <ul className="space-y-1">
                      {APP_TOOLS.filter((t) => t.ask === ask).map((t) => (
                        <li key={t.name} className="flex items-center gap-2"><Icon name={ask ? 'info' : 'check'} size={14} className="shrink-0" />{t.label}</li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
              <p className="text-[13px] mt-3" style={{ color: 'var(--ink-muted)' }}>Everything it does goes through the app like your own clicks, so you see it happen. It isn't a channel member: it can post in a channel for you.</p>
            </Card>
          )}
          {error && <div className="text-[14px]" style={{ color: '#E01E5A' }}>{error}</div>}
          {!data && !error && <div className="text-[14px]" style={{ color: 'var(--ink-muted)' }}>Loading…</div>}

          {data && (
            <>
              <div className="stat-grid">
                {agent.engine === 'minds' ? (
                  <>
                    {/* Minds replies carry no $ figure: they use the Mind's cognition on HelloMinds. */}
                    <Stat label="Replies" value={String(data.cost.replies)} />
                    <Stat label="Cognition" value={mind?.cognition == null ? '—' : mind.cognition.toFixed(2)}
                      sub={mind?.cognition != null && mind.cognition <= 0 ? 'Out: it can\'t reply until topped up' : 'balance on HelloMinds'} />
                    {data.cost.totalUsd > 0 && <Stat label="Earlier cost" value={usd(data.cost.totalUsd)} sub="before switching to Minds" />}
                  </>
                ) : agent.engine === 'codex' ? (
                  <>
                    {/* Codex replies carry no $ figure (ChatGPT plan); any cost shown is from Claude turns before a switch. */}
                    <Stat label="Replies" value={String(data.cost.replies)} />
                    <Stat label="Cost" value="Plan" sub="Codex bills your ChatGPT plan" />
                    {data.cost.totalUsd > 0 && <Stat label="Earlier Claude cost" value={usd(data.cost.totalUsd)} sub="before switching to Codex" />}
                  </>
                ) : (
                  <>
                    <Stat label="Total cost" value={usd(data.cost.totalUsd)} sub={`${data.cost.replies} ${data.cost.replies === 1 ? 'reply' : 'replies'}`} />
                    <Stat label="Last 7 days" value={usd(data.cost.last7dUsd)} />
                    <Stat label="Per reply" value={data.cost.replies ? usd(data.cost.totalUsd / data.cost.replies) : '—'} sub="average" />
                  </>
                )}
                <Stat label="Tasks done" value={String(data.tasks.done.length)} sub={`${data.tasks.open.length} open`} />
              </div>
              {data.usage.turns > 0 && (
                <div className="stat-grid">
                  <Stat label="Input tokens" value={formatTokens(data.usage.inputTokens + data.usage.cacheReadTokens + data.usage.cacheWriteTokens)} sub={`${data.usage.turns} measured ${data.usage.turns === 1 ? 'turn' : 'turns'}`} />
                  <Stat label="From cache" value={cacheShareLabel(data.usage)} sub={`${formatTokens(data.usage.cacheReadTokens)} read`} />
                  <Stat label="Cache writes" value={formatTokens(data.usage.cacheWriteTokens)} />
                  <Stat label="Output tokens" value={formatTokens(data.usage.outputTokens)} />
                </div>
              )}

              {agent.engine === 'minds' && mind && (
                <Card title="On HelloMinds" aside="change these on HelloMinds">
                  {mind.error && <p className="text-[14px] mb-2" style={{ color: '#E01E5A' }}>{mind.error}</p>}
                  <div className="text-[14px] space-y-2">
                    <p><span className="font-bold">Skills: </span>{mind.skills == null ? '—' : mind.skills.length ? mind.skills.join(', ') : 'none'}</p>
                    <p><span className="font-bold">Apps: </span>{mind.apps == null ? '—' : mind.apps.length ? mind.apps.join(', ') : 'none'}</p>
                    <p style={{ color: 'var(--ink-muted)' }}>It runs on HelloMinds, so it can't see or change this project's files. It keeps its own memory there.</p>
                  </div>
                </Card>
              )}

              <Card title={byReplies ? 'Replies by conversation' : 'Cost by conversation'}>
                {data.cost.byConversation.length === 0 ? (
                  <p className="text-[14px]" style={{ color: 'var(--ink-muted)' }}>No replies yet, so nothing spent.</p>
                ) : (
                  <ul className="space-y-2">
                    {data.cost.byConversation.map((c) => (
                      <li key={c.conversationId} className="cost-row" title={`${c.kind === 'group' ? '#' : ''}${c.title}: $${c.usd.toFixed(4)} over ${c.replies} ${c.replies === 1 ? 'reply' : 'replies'}`}>
                        <button className="truncate text-left hover:underline text-[14px]" onClick={() => void trySelect(c.conversationId)}>{c.kind === 'group' ? '#' : ''}{c.title}</button>
                        <div className="cost-track"><div className="cost-bar" style={{ width: `${maxConv ? Math.max(2, (measure(c) / maxConv) * 100) : 0}%` }} /></div>
                        <span className="text-[14px] tabular-nums text-right">{byReplies ? (c.usd > 0 ? usd(c.usd) : '') : usd(c.usd)}</span>
                        <span className="text-[13px] tabular-nums text-right" style={{ color: 'var(--ink-muted)' }}>{c.replies} {c.replies === 1 ? 'reply' : 'replies'}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>

              <div className="grid gap-5 md:grid-cols-2">
                <Card title="Recent activity" aside={data.recent.length ? `last ${data.recent.length} replies` : undefined}>
                  {data.recent.length === 0 ? (
                    <p className="text-[14px]" style={{ color: 'var(--ink-muted)' }}>{agent.name} hasn't replied anywhere yet.</p>
                  ) : (
                    <ul className="-mx-2">
                      {data.recent.map((r) => (
                        <li key={r.messageId}>
                          <button className="agent-activity" onClick={() => void jumpToMessage(r.conversationId, r.messageId)}>
                            <div className="flex items-baseline gap-2 text-[13px]" style={{ color: 'var(--ink-muted)' }}>
                              <span className="font-bold truncate" style={{ color: 'var(--ink)' }}>{r.kind === 'group' ? '#' : ''}{r.title}</span>
                              <span className="ml-auto shrink-0">{formatWhen(r.createdAt)}{r.costUsd != null ? ` · ${usd(r.costUsd)}` : ''}</span>
                            </div>
                            <div className="text-[14px] line-clamp-2">{r.text || <i style={{ color: 'var(--ink-muted)' }}>(tool calls only)</i>}</div>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>

                <Card title="Tasks" aside={`${data.tasks.done.length} done · ${data.tasks.open.length} open`}>
                  {data.tasks.open.length + data.tasks.done.length === 0 ? (
                    <p className="text-[14px]" style={{ color: 'var(--ink-muted)' }}>No tasks assigned to {agent.name}.</p>
                  ) : (
                    <div className="space-y-3">
                      {([['Open', data.tasks.open], ['Completed', data.tasks.done]] as const).map(([label, list]) => list.length > 0 && (
                        <div key={label}>
                          <div className="text-[13px] font-bold uppercase tracking-wide mb-1" style={{ color: 'var(--ink-muted)' }}>{label}</div>
                          <ul className="-mx-2">
                            {list.map((t) => (
                              <li key={t.id}>
                                <button className="agent-activity flex items-center gap-2" onClick={() => void openTask(t)}>
                                  <span className={`text-[14px] truncate flex-1 ${t.status === 'done' ? 'line-through' : ''}`} style={t.status === 'done' ? { color: 'var(--ink-muted)' } : undefined}>{t.title}</span>
                                  {t.status !== 'done' && <span className="chip">{statusLabel(t.status)}</span>}
                                  <PriorityBadge priority={t.priority} />
                                  <span className="text-[13px] shrink-0" style={{ color: 'var(--ink-muted)' }}>{formatWhen(t.updatedAt)}</span>
                                </button>
                              </li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              </div>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
