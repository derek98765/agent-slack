import { ContextTip } from './TipCard.tsx';
import { Button, Tabs } from './ui/Controls.tsx';
import { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { DUR, EASE_IN, EASE_OUT, fade, variants } from '../motion.ts';
import Icon from './Icon.tsx';
import { useStore } from '../store.ts';
import { useTasks } from '../tasks.ts';
import TaskBoard from './TaskBoard.tsx';
import TaskDetail from './TaskDetail.tsx';
import TaskList from './TaskList.tsx';
import TabMark from './TabMark.tsx';
import WorkspaceAvatar from './WorkspaceAvatar.tsx';

/** The Task rail item: the selected workspace's board (kanban or list) with a detail panel on the right. */
export default function TaskPage() {
  const { workspaces, selectedWorkspaceId, openPanel } = useStore();
  const { view, setView, load, open, setOpen, error, tasks, loaded } = useTasks();
  const ws = workspaces.find((w) => w.id === selectedWorkspaceId);

  useEffect(() => { void load(selectedWorkspaceId); }, [load, selectedWorkspaceId]);

  if (!ws) {
    return (
      <main className="grid place-items-center text-ink-muted">
        <div className="text-center max-w-md">
          <h2 className="font-black text-title text-ink">Tasks</h2>
          <p className="mt-2">Tasks belong to a project: create one first. The Chief of Staff adds tasks when you ask it for work, and you can add your own.</p>
          <Button appearance="primary" className="mt-4" onClick={() => openPanel({ kind: 'addWorkspace' })}>Create project</Button>
        </div>
      </main>
    );
  }

  return (
    <main className="flex min-h-0 min-w-0">
      <div className="task-main flex flex-col flex-1 min-w-0 min-h-0">
        <ContextTip kind="tasks" ready={tasks.length > 0 && loaded} scope={ws.id} />
        <header className="task-head">
          <h1 className="agents-title">Tasks</h1>
          <p className="task-sub">
            <WorkspaceAvatar ws={ws} size={16} />
            <span className="truncate">{ws.name}</span>
            <span className="shrink-0">· {loaded ? `${tasks.length} ${tasks.length === 1 ? 'task' : 'tasks'}` : '… tasks'}</span>
          </p>
        </header>
        <Tabs appearance="tasks" role="tablist" aria-label="View">
          {([['board', 'Board', 'kanban'], ['list', 'List', 'rows']] as const).map(([id, label, icon]) => {
            const on = view === id;
            return <Button appearance="plain" key={id} role="tab" aria-selected={on} className="task-tab" onClick={() => setView(id)}><Icon name={icon} size={20} filled={on} stroke={1.6} />{label}{on && <TabMark id="task-view" kind="pill" />}</Button>;
          })}
          <Button appearance="primary" className="task-new ml-auto" onClick={() => setOpen({ mode: 'new', status: 'backlog' })}>New task</Button>
        </Tabs>
        {error && <div className="px-5 py-2 text-ui text-danger" role="alert">{error}</div>}
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={view} className="flex flex-col flex-1 min-h-0 min-w-0" {...variants(fade)}>
            {view === 'board' ? <TaskBoard /> : <TaskList />}
          </motion.div>
        </AnimatePresence>
      </div>
      {/* The detail panel opens by growing from the right edge, so the board makes room smoothly. */}
      <AnimatePresence initial={false}>
        {open && (
          <motion.div key="detail" className="flex justify-end min-h-0 overflow-hidden shrink-0"
            initial={{ width: 0, opacity: 0 }} animate={{ width: 400, opacity: 1, transition: { duration: DUR.slow, ease: EASE_OUT } }}
            exit={{ width: 0, opacity: 0, transition: { duration: DUR.base, ease: EASE_IN } }}>
            <TaskDetail />
          </motion.div>
        )}
      </AnimatePresence>
    </main>
  );
}
