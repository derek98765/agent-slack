import { useState } from 'react';
import { TASK_PRIORITIES, type Agent, type Task, type TaskPriority } from 'shared';
import { api } from '../api.ts';
import { useStore, workingAgentIds } from '../store.ts';
import { AgentAvatar, AvatarFace } from './Avatar.tsx';

/** The pill tone for each priority. */
const PRIORITY_TONE: Record<TaskPriority, string> = { urgent: 'solid danger', high: 'warn', medium: 'accent', low: '' };

export function PriorityBadge({ priority }: { priority: TaskPriority }) {
  const label = TASK_PRIORITIES.find((p) => p.id === priority)?.label ?? priority;
  return <span className={`pill ${PRIORITY_TONE[priority]}`}>{label}</span>;
}

/** "Waiting on you": the card needs the user before it can go on (stage 39; this was "assigned to you"). */
export function WaitingFlag({ task }: { task: Pick<Task, 'assignee'> }) {
  const profile = useStore((s) => s.profile);
  if (task.assignee !== 'user') return null;
  return (
    <span className="pill warn" data-tip={`Waiting on ${profile.displayName}`}>
      <AvatarFace avatar={profile.avatar} name={profile.displayName} size={14} className="task-face" />Waiting on you
    </span>
  );
}

/** Who is on the task: its channel's members (the admin, who is in every channel, left out). The ones running show
 *  with "working…"; the rest are faded. Nothing until the card has a channel. */
export function TaskWork({ task, agents, size = 20 }: { task: Task; agents: Agent[]; size?: number }) {
  const liveTurns = useStore((s) => s.liveTurns);
  const working = task.conversationId ? workingAgentIds(liveTurns, task.conversationId) : [];
  if (!task.channel) return null;
  const live = working.length > 0;
  const ids = live ? working : task.channel.memberIds;
  const faces = ids.map((id) => agents.find((a) => a.id === id)).filter((a): a is Agent => !!a && (live || !a.admin));
  if (!faces.length) return null;
  return (
    <span className={`task-work ${live ? 'live' : ''}`} data-tip={live ? `Working: ${faces.map((a) => a.name).join(', ')}` : `In the channel: ${faces.map((a) => a.name).join(', ')}`}>
      <span className="task-stack">{faces.slice(0, 4).map((a) => <AgentAvatar key={a.id} agent={a} size={size} className="task-face" />)}</span>
      {live && <span className="task-working">working…</span>}
    </span>
  );
}

export const formatCost = (usd: number) => `$${usd < 10 ? usd.toFixed(2) : usd.toFixed(0)}`;

/** "#task-x" that opens the task's channel. */
export function ChannelLink({ conversationId, className = '' }: { conversationId: string; className?: string }) {
  const conv = useStore((s) => s.conversations.find((c) => c.id === conversationId));
  const openConversation = useStore((s) => s.openConversation);
  if (!conv) return null;
  return (
    <button className={`task-link ${className}`} data-tip={`Open #${conv.title}`}
      onClick={(e) => { e.stopPropagation(); void openConversation(conv.id); }}>#{conv.title}</button>
  );
}

/** The start error on a card or in the detail panel, with Retry. */
export function StartError({ task, compact = false }: { task: Task; compact?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!task.startError) return null;
  const retry = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setBusy(true); setErr(null);
    try { await api.startTask(task.id); } catch (x) { setErr(x instanceof Error ? x.message : String(x)); } finally { setBusy(false); }
  };
  return (
    <div className="task-start-error" role="alert" onClick={(e) => e.stopPropagation()}>
      <span className={compact ? 'line-clamp-3' : ''}>Couldn't start: {err ?? task.startError}</span>
      <button className="btn small" disabled={busy} onClick={(e) => void retry(e)}>{busy ? 'Retrying…' : 'Retry'}</button>
    </div>
  );
}
