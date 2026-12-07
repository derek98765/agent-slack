import { IconButton } from './ui/Controls.tsx';
import { TASK_STATUSES } from 'shared';
import { AnimatePresence, motion } from 'motion/react';
import { columnOf, formatWhen, useTasks, visibleTasks } from '../tasks.ts';
import { useStore } from '../store.ts';
import WsTag from './WsTag.tsx';
import { MoreButton, openMenuAt } from '../menu.tsx';
import { taskMenu } from '../menus.ts';
import Icon from './Icon.tsx';
import { listItem, spring } from '../motion.ts';
import { Skeleton, SkelBox } from './Skeleton.tsx';
import { ChannelLink, PriorityBadge, TaskWork, WaitingFlag } from './TaskBits.tsx';

/** The same tasks as the board, as rows grouped by status in board order. Branch and Updated drop out when narrow. */
export default function TaskList() {
  const { tasks: all, filter, agents, open, setOpen, loaded } = useTasks();
  const hasFilter = useStore((s) => s.workspaces.some((w) => w.id === filter));
  const tasks = visibleTasks(all, hasFilter ? filter : null);
  return (
    <div className="task-list" role="table" aria-label="Tasks">
      <div className="task-grid task-list-head" role="row">
        <span role="columnheader">Title</span><span role="columnheader">Priority</span><span role="columnheader">Agents</span>
        <span role="columnheader" className="opt">Branch</span><span role="columnheader" className="opt">Updated</span>
      </div>
      {TASK_STATUSES.map((col) => {
        const rows = columnOf(tasks, col.id);
        return (
          <div key={col.id} role="rowgroup">
            <div className="task-group-row" role="row">
              <div className="task-group-head" role="rowheader" aria-colspan={5}>
                <span className={`status-dot s-${col.id}`} aria-hidden />{col.label}
                <span className="task-count" aria-label={loaded ? `${rows.length} ${rows.length === 1 ? 'task' : 'tasks'}` : 'Loading tasks'}>{loaded ? rows.length : '…'}</span>
                <IconButton className="task-col-add ml-auto" onClick={() => setOpen({ mode: 'new', status: col.id })} aria-label={`New task in ${col.label}`} data-tip="New task"><Icon name="plus" size={18} /></IconButton>
              </div>
            </div>
            <AnimatePresence initial={false}>
            {!loaded && col.id === TASK_STATUSES[0].id && <ListSkeleton key="skel" />}
            {rows.map((t, i) => (
              <motion.div key={t.id} layout="position" transition={{ layout: spring }} variants={listItem} custom={i} initial="initial" animate="animate" exit="exit" role="row" className={`task-grid task-row ${open?.mode === 'edit' && open.id === t.id ? 'active' : ''}`} tabIndex={0}
                onClick={() => setOpen({ mode: 'edit', id: t.id })} onContextMenu={(e) => openMenuAt(e, taskMenu(t))}
                onKeyDown={(e) => {
                  if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
                  e.preventDefault();
                  setOpen({ mode: 'edit', id: t.id });
                }}>
                <div role="cell" className="task-row-identity">
                  <div className="task-row-details">
                    <div className="task-row-heading">
                      <span className="task-row-title" data-tip={t.title}>{t.title}</span>
                      {t.startError && <span className="task-err-dot" data-tip={`Couldn't start: ${t.startError}`} aria-label="Couldn't start" />}
                    </div>
                    <div className="task-row-meta">
                      <WsTag id={t.workspaceId} className="task-row-project" />
                      <span className="task-row-separator" aria-hidden>·</span>
                      {t.conversationId && <ChannelLink conversationId={t.conversationId} className="task-row-channel" />}
                    </div>
                  </div>
                  <MoreButton items={() => taskMenu(t)} label={`${t.title}: more actions`} />
                </div>
                <span role="cell" className="task-row-priority"><PriorityBadge priority={t.priority} /></span>
                <span role="cell" className="task-row-agents">
                  <TaskWork task={t} agents={agents} size={18} />
                  <WaitingFlag task={t} />
                </span>
                <span role="cell" className="opt truncate">{t.branch ? <span className="task-branch" data-tip={t.branch}><Icon name="branch" size={12} /><span className="truncate">{t.branch}</span></span> : <span className="text-ink-muted">from main</span>}</span>
                <span role="cell" className="opt text-ink-muted">{formatWhen(t.updatedAt)}</span>
              </motion.div>
            ))}
            </AnimatePresence>
          </div>
        );
      })}
    </div>
  );
}

/** Rows on their way: grey title, priority and assignee cells. */
function ListSkeleton() {
  return (
    <SkelBox label="Loading tasks…">
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="task-grid task-row" aria-hidden>
          <div className="task-row-identity">
            <div className="task-row-details">
              <Skeleton h={14} w={`${45 + ((i * 17) % 35)}%`} />
              <Skeleton h={12} w="55%" />
            </div>
          </div>
          <span className="task-row-priority"><Skeleton h={18} w={56} shape="round" /></span>
          <span className="task-row-agents"><Skeleton w={20} h={20} shape="md" /><Skeleton h={12} w="60%" /></span>
          <span className="opt"><Skeleton h={16} w="70%" /></span>
          <span className="opt"><Skeleton h={12} w="50%" /></span>
        </div>
      ))}
    </SkelBox>
  );
}
