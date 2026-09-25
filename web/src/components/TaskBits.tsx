import { useState } from 'react';
import { TASK_PRIORITIES, type Agent, type Task, type TaskPriority } from 'shared';
import { api } from '../api.ts';
import { useStore, workingAgentIds } from '../store.ts';
import { AgentAvatar, AvatarFace } from './Avatar.tsx';

const PRIORITY_COLORS: Record<TaskPriority, { fg: string; bg: string }> = {
  urgent: { fg: '#fff', bg: '#E01E5A' },
  high: { fg: '#8A4B00', bg: '#FCE7C8' },
  medium: { fg: '#1264A3', bg: '#E1EEFA' },
  low: { fg: '#616061', bg: '#EFEFEF' },
};

export function PriorityBadge({ priority }: { priority: TaskPriority }) {
  const c = PRIORITY_COLORS[priority];
  const label = TASK_PRIORITIES.find((p) => p.id === priority)?.label ?? priority;
  return <span className="prio-badge" style={{ color: c.fg, background: c.bg }}>{label}</span>;
}

export function assigneeName(assignee: string | null, agents: Agent[], userName: string): string {
  if (!assignee) return 'Unassigned';
  if (assignee === 'user') return userName;
  return agents.find((a) => a.id === assignee)?.name ?? 'Unknown agent';
}

/** The user's avatar, an agent's avatar, or an empty dashed circle when unassigned. */
export function AssigneeFace({ assignee, agents, size = 22 }: { assignee: string | null; agents: Agent[]; size?: number }) {
  const profile = useStore((s) => s.profile);
  if (assignee === 'user') return <AvatarFace avatar={profile.avatar} name={profile.displayName} size={size} className="task-face" />;
  const agent = assignee ? agents.find((a) => a.id === assignee) : undefined;
  if (!agent) return <span className="task-face task-face-empty" style={{ width: size, height: size }} aria-hidden />;
  return <AgentAvatar agent={agent} size={size} className="task-face" />;
}

/** Who is on the task: the agents running in its channel (with "working…"), else the channel's members, faded. */
export function TaskWork({ task, agents, size = 20 }: { task: Task; agents: Agent[]; size?: number }) {
  const liveTurns = useStore((s) => s.liveTurns);
  const working = task.conversationId ? workingAgentIds(liveTurns, task.conversationId) : [];
  if (!task.channel) return null;
  const live = working.length > 0;
  const ids = live ? working : task.channel.memberIds;
  const faces = ids.map((id) => agents.find((a) => a.id === id)).filter((a): a is Agent => !!a);
  return (
    <span className={`task-work ${live ? 'live' : ''}`} title={live ? `Working: ${faces.map((a) => a.name).join(', ')}` : `In the channel: ${faces.map((a) => a.name).join(', ')}`}>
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
    <button className={`task-link ${className}`} title={`Open #${conv.title}`}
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
