import { useEffect } from 'react';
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
          <WorkspaceAvatar ws={ws} />
          <h1 className="font-black text-[19px] truncate">{ws.name}</h1>
          <span className="text-[14px] shrink-0" style={{ color: 'var(--ink-muted)' }}>{tasks.length} {tasks.length === 1 ? 'task' : 'tasks'}</span>
          <div className="seg ml-auto" role="group" aria-label="View">
            <button className={view === 'board' ? 'on' : ''} aria-pressed={view === 'board'} onClick={() => setView('board')}>Board</button>
            <button className={view === 'list' ? 'on' : ''} aria-pressed={view === 'list'} onClick={() => setView('list')}>List</button>
          </div>
          <button className="btn primary" onClick={() => setOpen({ mode: 'new', status: 'backlog' })}>New task</button>
        </header>
        {error && <div className="px-5 py-2 text-[14px]" style={{ color: '#E01E5A' }} role="alert">{error}</div>}
        {view === 'board' ? <TaskBoard /> : <TaskList />}
      </div>
      {open && <TaskDetail />}
    </main>
  );
}
