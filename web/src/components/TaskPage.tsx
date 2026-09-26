import { useEffect } from 'react';
import { PiKanban, PiKanbanFill, PiRows, PiRowsFill } from 'react-icons/pi';
import { useStore } from '../store.ts';
import { useTasks } from '../tasks.ts';
import TaskBoard from './TaskBoard.tsx';
import TaskDetail from './TaskDetail.tsx';
import TaskList from './TaskList.tsx';
import WorkspaceAvatar from './WorkspaceAvatar.tsx';

/** The Task rail item: the selected workspace's board (kanban or list) with a detail panel on the right. */
export default function TaskPage() {
  const { workspaces, selectedWorkspaceId, openPanel } = useStore();
  const { view, setView, load, open, setOpen, error, tasks } = useTasks();
  const ws = workspaces.find((w) => w.id === selectedWorkspaceId);

  useEffect(() => { void load(selectedWorkspaceId); }, [load, selectedWorkspaceId]);

  if (!ws) {
    return (
      <main className="grid place-items-center" style={{ gridColumn: '2 / -1', color: 'var(--ink-muted)' }}>
        <div className="text-center max-w-md">
          <h2 className="font-black text-[25px]" style={{ color: 'var(--ink)' }}>Tasks</h2>
          <p className="mt-2">Tasks belong to a workspace. Add a project folder to get a board.</p>
          <button className="btn primary mt-4" onClick={() => openPanel({ kind: 'addWorkspace' })}>Add workspace</button>
        </div>
      </main>
    );
  }

  return (
    <main className="flex min-h-0 min-w-0" style={{ gridColumn: '2 / -1' }}>
      <div className="task-main flex flex-col flex-1 min-w-0 min-h-0">
        <header className="task-head">
          <h1 className="agents-title">Tasks</h1>
          <p className="task-sub">
            <WorkspaceAvatar ws={ws} size={16} />
            <span className="truncate">{ws.name}</span>
            <span className="shrink-0">· {tasks.length} {tasks.length === 1 ? 'task' : 'tasks'}</span>
          </p>
        </header>
        <div className="task-tabs" role="tablist" aria-label="View">
          {([['board', 'Board', PiKanban, PiKanbanFill], ['list', 'List', PiRows, PiRowsFill]] as const).map(([id, label, Icon, IconOn]) => {
            const on = view === id;
            const I = on ? IconOn : Icon;
            return <button key={id} role="tab" aria-selected={on} className="task-tab" onClick={() => setView(id)}><I size={16} aria-hidden />{label}</button>;
          })}
          <button className="btn primary ml-auto" onClick={() => setOpen({ mode: 'new', status: 'backlog' })}>New task</button>
        </div>
        {error && <div className="px-5 py-2 text-[14px]" style={{ color: '#E01E5A' }} role="alert">{error}</div>}
        {view === 'board' ? <TaskBoard /> : <TaskList />}
      </div>
      {open && <TaskDetail />}
    </main>
  );
}
