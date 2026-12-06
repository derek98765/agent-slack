import { ContextTip } from './TipCard.tsx';
import { Button, Tabs } from './ui/Controls.tsx';
import { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { DUR, EASE_IN, EASE_OUT, fade, variants } from '../motion.ts';
import Icon from './Icon.tsx';
import { useStore } from '../store.ts';
import { useTasks, visibleTasks } from '../tasks.ts';
import TaskBoard from './TaskBoard.tsx';
import TaskDetail from './TaskDetail.tsx';
import TaskList from './TaskList.tsx';
import TabMark from './TabMark.tsx';
import WorkspaceAvatar from './WorkspaceAvatar.tsx';
import Select from './Select.tsx';

/** The Task rail item: one board (Card view or List) with every project's tasks (stage 47), narrowed by the Project filter,
 *  and a detail panel on the right. */
export default function TaskPage() {
  const { workspaces, openPanel } = useStore();
  const { view, setView, load, open, setOpen, error, loaded, filter, setFilter, tasks: all } = useTasks();
  // A filter for a project that was removed shows every project.
  const ws = workspaces.find((w) => w.id === filter);
  const tasks = visibleTasks(all, ws ? ws.id : null);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (filter && workspaces.length && !ws) setFilter(null); }, [filter, workspaces.length, ws, setFilter]);

  if (!workspaces.length) {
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
        <ContextTip kind="tasks" ready={tasks.length > 0 && loaded} scope="tasks" />
        <header className="task-head">
          <div className="min-w-0">
            <h1 className="agents-title">Tasks</h1>
            <p className="task-sub">
              {ws && <WorkspaceAvatar ws={ws} size={16} />}
              <span className="truncate">{ws ? ws.name : `All ${workspaces.length} projects`}</span>
              <span className="shrink-0">· {loaded ? `${tasks.length} ${tasks.length === 1 ? 'task' : 'tasks'}` : '… tasks'}</span>
            </p>
          </div>
          <Tabs appearance="tasks" className="task-controls" role="tablist" aria-label="View">
            {/* The saved view id stays 'board' (agent-chat.taskView); only its name and icon changed to Card view. */}
            {([['board', 'Card', 'grid'], ['list', 'List', 'rows']] as const).map(([id, label, icon]) => {
              const on = view === id;
              return <Button appearance="plain" key={id} role="tab" aria-selected={on} aria-label={`${label} view`} data-tip={`${label} view`} className="task-tab" onClick={() => setView(id)}><Icon name={icon} size={20} filled={on} stroke={1.6} />{label}{on && <TabMark id="task-view" kind="pill" />}</Button>;
            })}
            <Select aria-label="Project" className="task-project-select ml-auto" value={ws?.id ?? ''} onChange={(v) => setFilter(v || null)}
              options={[{ value: '', label: 'All projects' }, ...workspaces.map((w) => ({ value: w.id, label: w.name }))]} />
            <Button appearance="primary" className="task-new" onClick={() => setOpen({ mode: 'new', status: 'backlog' })}>New task</Button>
          </Tabs>
        </header>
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
