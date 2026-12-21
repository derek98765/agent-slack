import { Button, Card, Pill } from './ui/Controls.tsx';
import Icon from './Icon.tsx';
import { useState, type DragEvent } from 'react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { TASK_STATUSES, type Task, type TaskStatus } from 'shared';
import { columnOf, liveFilter, notInTodo, useTasks, visibleTasks } from '../tasks.ts';
import { useStore } from '../store.ts';
import WsTag from './WsTag.tsx';
import { MoreButton, openMenuAt } from '../menu.tsx';
import { archiveItem, taskMenu } from '../menus.ts';
import { fade, LANE_RADIUS, listItem, spring } from '../motion.ts';
import { Skeleton, SkelBox } from './Skeleton.tsx';
import { ChannelLink, formatCost, PriorityBadge, StartError, TaskWork, WaitingFlag } from './TaskBits.tsx';
import { LaneTag } from './GroupBits.tsx';

const DONE_SHOWN = 20;

type Drop = { status: TaskStatus; index: number };

/** Everything in a lane moves on the cards' spring, so when one comes or goes the rest makes room together. */
const glide = { layout: 'position', transition: { layout: spring } } as const;
/** A lane's coloured box, behind its content: it stretches on its own, so nothing in the lane is stretched with it. */
const LaneBox = () => <motion.div layout transition={{ layout: spring }} className="task-col-box" style={{ borderRadius: LANE_RADIUS }} aria-hidden />;

/** Where in a column the pointer is: the number of other cards whose middle is above it. */
function dropIndex(e: DragEvent<HTMLElement>, dragId: string): number {
  const cards = [...e.currentTarget.querySelectorAll<HTMLElement>('[data-task-id]')].filter((el) => el.dataset.taskId !== dragId);
  const i = cards.findIndex((el) => { const r = el.getBoundingClientRect(); return e.clientY < r.top + r.height / 2; });
  return i === -1 ? cards.length : i;
}

/** Card view: the four fixed columns, cards dragged between and within them. */
export default function TaskBoard() {
  const { tasks: all, filter, open, setOpen, move, loaded } = useTasks();
  const workspaces = useStore((s) => s.workspaces);
  const tasks = visibleTasks(all, liveFilter(workspaces.map((w) => w.id), filter));
  const [dragId, setDragId] = useState<string | null>(null);
  const [drop, setDrop] = useState<Drop | null>(null);
  const [allDone, setAllDone] = useState(false);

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
        const all = columnOf(tasks, col.id);
        // A TODO.md keeps its finished items, often hundreds: Done starts with the first few.
        const cards = col.id === 'done' && !allDone ? all.slice(0, DONE_SHOWN) : all;
        const shown = cards.filter((t) => t.id !== dragId);
        const indicatorAt = drop?.status === col.id ? drop.index : -1;
        const line = <motion.div key="drop-line" {...glide} variants={fade} initial="initial" animate="animate" exit="exit" className="drop-line" />;
        return (
          <section key={col.id} className={`task-col s-${col.id} ${indicatorAt >= 0 ? 'drop-over' : ''}`} aria-label={col.label}
            onDragOver={(e) => { if (!dragId) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; const index = dropIndex(e, dragId); setDrop((d) => (d?.status === col.id && d.index === index ? d : { status: col.id, index })); }}
            onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrop((d) => (d?.status === col.id ? null : d)); }}
            onDrop={(e) => { e.preventDefault(); onDrop(col.id); }}>
            <LaneBox />
            <motion.header {...glide} className="task-col-head">
              <h2><Pill className="lg task-col-title"><span className="status-dot" aria-hidden />{col.label}</Pill></h2>
              <span className="task-count" aria-label={`${all.length} ${all.length === 1 ? 'task' : 'tasks'}`}>{all.length}</span>
            </motion.header>
            <div className="task-col-body">
              <AnimatePresence initial={false} mode="popLayout">
              {cards.flatMap((t, i) => {
                const hidden = t.id === dragId;
                const at = shown.indexOf(t);
                // Cards glide to their new place when one moves (a drop, another tab's change), and fade in and out.
                return [
                  !hidden && at === indicatorAt && line,
                  <motion.div key={t.id} layoutId={`task-${t.id}`} layout="position" transition={{ layout: spring }}
                    variants={listItem} custom={i} initial="initial" animate="animate" exit="exit">
                    <TaskCard task={t} active={open?.mode === 'edit' && open.id === t.id} dragging={hidden}
                      onOpen={() => setOpen({ mode: 'edit', id: t.id })}
                      onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', t.id); setDragId(t.id); }}
                      onDragEnd={end} />
                  </motion.div>,
                ];
              })}
              {indicatorAt === shown.length && line}
              </AnimatePresence>
              {all.length > cards.length && <Button appearance="link" type="button" className="task-col-more" onClick={() => setAllDone(true)}>Show {all.length - cards.length} more</Button>}
            </div>
            <motion.div {...glide} className="shrink-0">
              <Button appearance="plain" type="button" className="task-col-new" onClick={() => setOpen({ mode: 'new', status: col.id })}><Icon name="plus" size={16} />New task</Button>
            </motion.div>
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
          <div className="task-col-box" />
          <header className="task-col-head">
            <Pill className="lg task-col-title"><span className="status-dot" />{col.label}</Pill>
          </header>
          <div className="task-col-body">
            {Array.from({ length: SKEL_CARDS[c] }, (_, i) => (
              <Card appearance="task" key={i}>
                <div className="task-card-heading">
                  <Skeleton h={14} w={`${70 + ((i * 13 + c * 7) % 25)}%`} />
                  <Skeleton h={16} w={50} shape="round" />
                </div>
                <div className="task-card-project-row">
                  <Skeleton h={14} w="45%" />
                  <Skeleton h={18} w={18} shape="md" className="ml-auto" />
                </div>
                <div className="task-card-where">
                  <div className="task-card-links"><Skeleton h={11} w="35%" /><Skeleton h={11} w="16%" className="ml-auto" /></div>
                  <Skeleton h={11} w="42%" />
                </div>
              </Card>
            ))}
          </div>
        </section>
      ))}
    </SkelBox>
  );
}

function TaskCard({ task, active, dragging, onOpen, onDragStart, onDragEnd }: {
  task: Task; active: boolean; dragging: boolean; onOpen: () => void;
  onDragStart: (e: DragEvent<HTMLElement>) => void; onDragEnd: () => void;
}) {
  const agents = useTasks((s) => s.agents);
  const outside = useTasks((s) => notInTodo(task, s.todos));
  const channel = useStore((s) => s.conversations.find((conversation) => conversation.id === task.conversationId));
  const hasChannelLink = !!channel;
  const cost = task.channel?.costUsd ?? 0;

  return (
    <Card appearance="task" as="article" data-task-id={task.id} className={`${active ? 'active' : ''} ${dragging ? 'dragging' : ''}`} draggable tabIndex={0}
      onClick={onOpen} onKeyDown={(e) => {
        if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
        e.preventDefault();
        onOpen();
      }}
      onDragStart={onDragStart} onDragEnd={onDragEnd} aria-label={task.title} onContextMenu={(e) => openMenuAt(e, taskMenu(task))}>
      <div className="task-card-heading">
        <div className="task-card-title">{task.title}</div>
        <PriorityBadge priority={task.priority} />
      </div>
      <div className="task-card-project-row">
        <WsTag id={task.workspaceId} className="task-card-project" />
        {outside && <Pill className="square shrink-0" data-tip="Only on the board: the project's TODO.md has no row for it">Not in TODO</Pill>}
        <div className="task-card-people">
          <TaskWork task={task} agents={agents} size={18} />
          {task.status === 'done' && (
            <Button compact className="task-archive" onClick={(e) => { e.stopPropagation(); void archiveItem({ taskId: task.id }, `"${task.title}"`); }}
              onKeyDown={(e) => e.stopPropagation()}>Archive</Button>
          )}
          <MoreButton items={() => taskMenu(task)} label={`${task.title}: more actions`} />
        </div>
      </div>
      {task.lastReport && <p className="task-card-report" data-tip={task.lastReport}>{task.lastReport}</p>}
      {task.assignee === 'user' && <div className="task-card-state"><WaitingFlag task={task} /></div>}
      {(hasChannelLink || cost > 0 || task.branch || task.prUrl) && (
        <div className="task-card-where">
          {(hasChannelLink || cost > 0 || task.prUrl) && (
            <div className="task-card-links">
              {task.conversationId && <ChannelLink conversationId={task.conversationId} className="task-card-channel" />}
              <LaneTag c={channel} />
              {task.prUrl && <a className="task-link shrink-0" href={task.prUrl} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>PR</a>}
              {cost > 0 && <span className="task-card-cost" data-tip="Spent in the task channel">{formatCost(cost)}</span>}
            </div>
          )}
          {task.branch && <span className="task-branch" data-tip={task.branch}><Icon name="branch" size={11} /><span className="truncate">{task.branch}</span></span>}
        </div>
      )}
      <StartError task={task} compact />
    </Card>
  );
}
