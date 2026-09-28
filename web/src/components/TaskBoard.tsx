import { useState, type DragEvent } from 'react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { TASK_STATUSES, type Task, type TaskStatus } from 'shared';
import { useStore } from '../store.ts';
import { columnOf, useTasks } from '../tasks.ts';
import { MoreButton, openMenuAt } from '../menu.tsx';
import { taskMenu } from '../menus.ts';
import { listItem, spring } from '../motion.ts';
import { Skeleton, SkelBox } from './Skeleton.tsx';
import { AssigneeFace, assigneeName, ChannelLink, formatCost, PriorityBadge, StartError, TaskWork } from './TaskBits.tsx';

type Drop = { status: TaskStatus; index: number };

/** Where in a column the pointer is: the number of other cards whose middle is above it. */
function dropIndex(e: DragEvent<HTMLElement>, dragId: string): number {
  const cards = [...e.currentTarget.querySelectorAll<HTMLElement>('[data-task-id]')].filter((el) => el.dataset.taskId !== dragId);
  const i = cards.findIndex((el) => { const r = el.getBoundingClientRect(); return e.clientY < r.top + r.height / 2; });
  return i === -1 ? cards.length : i;
}

/** Kanban: the four fixed columns, cards dragged between and within them. */
const STATUS_TONE: Record<string, string> = { backlog: '', in_progress: 'warn', review: 'accent', done: 'success' };

export default function TaskBoard() {
  const { tasks, agents, open, setOpen, move, loaded } = useTasks();
  const userName = useStore((s) => s.profile.displayName);
  const [dragId, setDragId] = useState<string | null>(null);
  const [drop, setDrop] = useState<Drop | null>(null);

  const end = () => { setDragId(null); setDrop(null); };
  const onDrop = (status: TaskStatus) => {
    if (dragId && drop) void move(dragId, status, drop.index);
    end();
  };

  if (!loaded) return <BoardSkeleton />;
  return (
    <LayoutGroup>
    <div className="task-board">
      {TASK_STATUSES.map((col) => {
        const cards = columnOf(tasks, col.id);
        const shown = cards.filter((t) => t.id !== dragId);
        const indicatorAt = drop?.status === col.id ? drop.index : -1;
        return (
          <section key={col.id} className={`task-col s-${col.id} ${indicatorAt >= 0 ? 'drop-over' : ''}`} aria-label={col.label}
            onDragOver={(e) => { if (!dragId) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setDrop({ status: col.id, index: dropIndex(e, dragId) }); }}
            onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrop((d) => (d?.status === col.id ? null : d)); }}
            onDrop={(e) => { e.preventDefault(); onDrop(col.id); }}>
            <header className="task-col-head">
              <span className={`pill lg ${STATUS_TONE[col.id]}`}><span className={`status-dot s-${col.id}`} aria-hidden />{col.label}</span>
              <span className="text-ui text-ink-muted">{cards.length}</span>
              <button className="icon-btn ml-auto" onClick={() => setOpen({ mode: 'new', status: col.id })} aria-label={`New task in ${col.label}`} title="New task">+</button>
            </header>
            <div className="task-col-body">
              <AnimatePresence initial={false}>
              {cards.map((t, i) => {
                const hidden = t.id === dragId;
                const at = shown.indexOf(t);
                // Cards glide to their new place when one moves (a drop, another tab's change), and fade in and out.
                return (
                  <motion.div key={t.id} layoutId={`task-${t.id}`} layout="position" transition={{ layout: spring }}
                    variants={listItem} custom={i} initial="initial" animate="animate" exit="exit">
                    {!hidden && at === indicatorAt && <div className="drop-line" />}
                    <Card task={t} active={open?.mode === 'edit' && open.id === t.id} dragging={hidden}
                      assigneeLabel={assigneeName(t.assignee, agents, userName)}
                      onOpen={() => setOpen({ mode: 'edit', id: t.id })}
                      onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', t.id); setDragId(t.id); }}
                      onDragEnd={end} />
                  </motion.div>
                );
              })}
              </AnimatePresence>
              {indicatorAt === shown.length && <div className="drop-line" />}
              {cards.length === 0 && indicatorAt < 0 && <div className="task-empty">No tasks</div>}
            </div>
          </section>
        );
      })}
    </div>
    </LayoutGroup>
  );
}

// How many placeholder cards each column shows while the board loads: uneven, like a real board.
const SKEL_CARDS = [3, 2, 1, 2];

/** The board before its tasks arrive: the four columns with grey cards. */
function BoardSkeleton() {
  return (
    <SkelBox label="Loading tasks…" className="task-board">
      {TASK_STATUSES.map((col, c) => (
        <section key={col.id} className={`task-col s-${col.id}`} aria-hidden>
          <header className="task-col-head">
            <span className={`pill lg ${STATUS_TONE[col.id]}`}><span className={`status-dot s-${col.id}`} />{col.label}</span>
          </header>
          <div className="task-col-body">
            {Array.from({ length: SKEL_CARDS[c] }, (_, i) => (
              <div key={i} className="task-card">
                <Skeleton h={13} w={`${70 + ((i * 13 + c * 7) % 25)}%`} />
                <Skeleton h={13} w="40%" className="mt-2" />
                <span className="flex items-center gap-2 mt-3"><Skeleton h={18} w={56} shape="round" /><Skeleton h={20} w={20} shape="md" className="ml-auto" /></span>
              </div>
            ))}
          </div>
        </section>
      ))}
    </SkelBox>
  );
}

function Card({ task, active, dragging, assigneeLabel, onOpen, onDragStart, onDragEnd }: {
  task: Task; active: boolean; dragging: boolean; assigneeLabel: string; onOpen: () => void;
  onDragStart: (e: DragEvent<HTMLElement>) => void; onDragEnd: () => void;
}) {
  const agents = useTasks((s) => s.agents);
  return (
    <article data-task-id={task.id} className={`task-card ${active ? 'active' : ''} ${dragging ? 'dragging' : ''}`} draggable tabIndex={0}
      onClick={onOpen} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(); } }}
      onDragStart={onDragStart} onDragEnd={onDragEnd} aria-label={task.title} onContextMenu={(e) => openMenuAt(e, taskMenu(task))}>
      <MoreButton items={() => taskMenu(task)} label={`${task.title}: more actions`} />
      <div className="task-card-title">{task.title}</div>
      <div className="flex items-center gap-1.5 mt-2 min-w-0">
        <PriorityBadge priority={task.priority} />
        {task.branch && <span className="branch-chip" title={task.branch}>{task.branch}</span>}
        <span className="ml-auto shrink-0" title={assigneeLabel}><AssigneeFace assignee={task.assignee} agents={agents} /></span>
      </div>
      {(task.channel || task.prUrl) && (
        <div className="flex items-center gap-1.5 mt-2 min-w-0 text-xs">
          {task.conversationId && <ChannelLink conversationId={task.conversationId} className="truncate min-w-0" />}
          {task.prUrl && <a className="task-link shrink-0" href={task.prUrl} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>PR</a>}
          {task.channel && task.channel.costUsd > 0 && <span className="shrink-0 text-ink-muted" title="Spent in the task channel">{formatCost(task.channel.costUsd)}</span>}
          <span className="ml-auto shrink-0"><TaskWork task={task} agents={agents} size={18} /></span>
        </div>
      )}
      <StartError task={task} compact />
    </article>
  );
}
