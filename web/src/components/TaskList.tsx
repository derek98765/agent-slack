import { TASK_STATUSES } from 'shared';
import { useStore } from '../store.ts';
import { columnOf, formatWhen, useTasks } from '../tasks.ts';
import { MoreButton, openMenuAt } from '../menu.tsx';
import { taskMenu } from '../menus.ts';
import Icon from './Icon.tsx';
import { AssigneeFace, assigneeName, ChannelLink, PriorityBadge, TaskWork } from './TaskBits.tsx';

/** The same tasks as the board, as rows grouped by status in board order. Branch and Updated drop out when narrow. */
export default function TaskList() {
  const { tasks, agents, open, setOpen } = useTasks();
  const userName = useStore((s) => s.profile.displayName);
  return (
    <div className="task-list" role="table" aria-label="Tasks">
      <div className="task-grid task-list-head" role="row">
        <span role="columnheader">Title</span><span role="columnheader">Priority</span><span role="columnheader">Assignee</span>
        <span role="columnheader" className="opt">Branch</span><span role="columnheader" className="opt">Updated</span>
      </div>
      {TASK_STATUSES.map((col) => {
        const rows = columnOf(tasks, col.id);
        return (
          <div key={col.id} role="rowgroup">
            <div className="task-group-row" role="row">
              <span className={`status-dot s-${col.id}`} aria-hidden />{col.label}
              <span className="font-normal text-ink-muted">{rows.length}</span>
              <button className="icon-btn task-add ml-auto" onClick={() => setOpen({ mode: 'new', status: col.id })} aria-label={`New task in ${col.label}`} title="New task"><Icon name="plus" size={20} /></button>
            </div>
            {rows.map((t) => (
              <div key={t.id} role="row" className={`task-grid task-row ${open?.mode === 'edit' && open.id === t.id ? 'active' : ''}`} tabIndex={0}
                onClick={() => setOpen({ mode: 'edit', id: t.id })} onContextMenu={(e) => openMenuAt(e, taskMenu(t))}
                onKeyDown={(e) => { if (e.key === 'Enter') setOpen({ mode: 'edit', id: t.id }); }}>
                <span role="cell" className="flex items-center gap-2 min-w-0">
                  <span className="font-bold truncate">{t.title}</span>
                  {t.startError && <span className="task-err-dot" title={`Couldn't start: ${t.startError}`} aria-label="Couldn't start" />}
                  {t.conversationId && <ChannelLink conversationId={t.conversationId} className="text-xs truncate shrink min-w-0" />}
                  <span className="ml-auto shrink-0"><TaskWork task={t} agents={agents} size={18} /></span>
                  <MoreButton items={() => taskMenu(t)} label={`${t.title}: more actions`} className="shrink-0" />
                </span>
                <span role="cell"><PriorityBadge priority={t.priority} /></span>
                <span role="cell" className="flex items-center gap-2 min-w-0">
                  <AssigneeFace assignee={t.assignee} agents={agents} size={20} />
                  <span className="truncate">{assigneeName(t.assignee, agents, userName)}</span>
                </span>
                <span role="cell" className="opt truncate">{t.branch ? <span className="branch-chip">{t.branch}</span> : <span className="text-ink-muted">from main</span>}</span>
                <span role="cell" className="opt text-ink-muted">{formatWhen(t.updatedAt)}</span>
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}
