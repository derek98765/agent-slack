import { ContextTip } from './TipCard.tsx';
import { Button } from './ui/Controls.tsx';
import { useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { DUR, EASE_IN, EASE_OUT } from '../motion.ts';
import Icon from './Icon.tsx';
import { useStore } from '../store.ts';
import { useTasks, visibleTasks } from '../tasks.ts';
import TaskBoard from './TaskBoard.tsx';
import TaskDetail from './TaskDetail.tsx';
import WorkspaceAvatar from './WorkspaceAvatar.tsx';
import Select from './Select.tsx';

/** The Task rail item: one board  with every project's tasks (stage 47), narrowed by the Project filter,
 *  and a detail panel on the right. */
export default function TaskPage() {
  const { workspaces, openPanel } = useStore();
  const { load, open, setOpen, error, loaded, filter, setFilter, tasks: all } = useTasks();
  // A filter for a project that was removed shows every project.
  const ws = workspaces.find((w) => w.id === filter);
  const tasks = visibleTasks(all, ws ? ws.id : null);
  const lastTaskControl = useRef<HTMLElement>(null);
  const detailSlot = useRef<HTMLDivElement>(null);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (filter && workspaces.length && !ws) setFilter(null); }, [filter, workspaces.length, ws, setFilter]);

  useEffect(() => {
    if (open?.mode !== 'edit' || detailSlot.current?.contains(document.activeElement)) return;
    detailSlot.current?.querySelector('button')?.focus({ preventScroll: true });
  }, [open]);

  if (!workspaces.length) {
    return (
      <main className="grid place-items-center">
        <div className="empty-pane max-w-md">
          <div className="empty-pane-icon">
            <Icon name="task" size={24} />
          </div>
          <h2 className="font-black text-title text-ink">Tasks</h2>
          <p className="text-ink-muted">Tasks belong to a project: create one first. The Manager adds tasks when you ask it for work, and you can add your own.</p>
          <Button appearance="primary" className="h-9! px-4!" onClick={() => openPanel({ kind: 'addWorkspace' })}>Create project</Button>
        </div>
      </main>
    );
  }

  return (
    <main className="task-page flex min-h-0 min-w-0">
      <div className="task-main flex flex-col flex-1 min-w-0 min-h-0"
        onFocusCapture={(event) => { lastTaskControl.current = event.target; }}>
        <ContextTip kind="tasks" ready={tasks.length > 0 && loaded} scope="tasks" />
        <header className="task-header">
          <div className="task-head">
            <div className="min-w-0">
              <h1 className="agents-title">Tasks</h1>
              <p className="task-sub">
                {ws && <WorkspaceAvatar ws={ws} size={16} />}
                <span className="truncate">{ws ? ws.name : `${workspaces.length} ${workspaces.length === 1 ? 'project' : 'projects'}`}</span>
                <span className="shrink-0">· {loaded ? `${tasks.length} ${tasks.length === 1 ? 'task' : 'tasks'}` : '… tasks'}</span>
              </p>
            </div>
            <div className="task-controls">
              <Select aria-label="Project" className="task-project-select" value={ws?.id ?? ''} onChange={(v) => setFilter(v || null)}
                options={[{ value: '', label: 'All projects' }, ...workspaces.map((w) => ({ value: w.id, label: w.name }))]} />
              <Button appearance="primary" className="task-new" onClick={() => setOpen({ mode: 'new', status: 'backlog' })}>
                <Icon name="plus" size={16} />New task
              </Button>
            </div>
          </div>
        </header>
        {error && <div className="px-5 py-2 text-ui text-danger" role="alert">{error}</div>}
        <div className="flex flex-col flex-1 min-h-0 min-w-0"><TaskBoard /></div>
      </div>
      {/* The detail panel opens by growing from the right edge, so the board makes room smoothly. */}
      <AnimatePresence initial={false} onExitComplete={() => {
        // Wait for the mobile overlay to unmount before focusing the revealed board.
        requestAnimationFrame(() => {
          if (document.activeElement === document.body) lastTaskControl.current?.focus({ preventScroll: true });
        });
      }}>
        {open && (
          <motion.div key="detail" ref={detailSlot} className="task-detail-slot flex justify-end min-h-0 overflow-hidden shrink-0"
            initial={{ width: 0, opacity: 0 }} animate={{ width: 400, opacity: 1, transition: { duration: DUR.slow, ease: EASE_OUT } }}
            exit={{ width: 0, opacity: 0, transition: { duration: DUR.base, ease: EASE_IN } }}>
            <TaskDetail />
          </motion.div>
        )}
      </AnimatePresence>
    </main>
  );
}
