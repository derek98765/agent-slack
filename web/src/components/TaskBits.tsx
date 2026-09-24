import { TASK_PRIORITIES, type Agent, type TaskPriority } from 'shared';
import { useStore } from '../store.ts';
import { AvatarFace } from './Avatar.tsx';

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

/** The user's avatar, an agent's avatar (emoji, or an uploaded image), or an empty dashed circle. */
export function AssigneeFace({ assignee, agents, size = 22 }: { assignee: string | null; agents: Agent[]; size?: number }) {
  const profile = useStore((s) => s.profile);
  if (assignee === 'user') return <AvatarFace avatar={profile.avatar} name={profile.displayName} size={size} className="task-face" />;
  const agent = assignee ? agents.find((a) => a.id === assignee) : undefined;
  if (!agent) return <span className="task-face task-face-empty" style={{ width: size, height: size }} aria-hidden />;
  if (agent.avatar.startsWith('file:')) {
    return <img className="task-face object-cover" style={{ width: size, height: size }} src={`/api/agents/${agent.id}/avatar`} alt="" />;
  }
  return <span className="task-face" style={{ width: size, height: size, fontSize: Math.round(size * 0.65) }} aria-hidden>{agent.avatar}</span>;
}
