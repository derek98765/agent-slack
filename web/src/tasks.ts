import { create } from 'zustand';
import { positionAt, type Agent, type ServerEvent, type Task, type TaskStatus } from 'shared';
import { api, type TaskBody } from './api.ts';

export type TaskView = 'board' | 'list';
export type OpenTask = { mode: 'edit'; id: string } | { mode: 'new'; status: TaskStatus } | null;

/** A column's tasks in board order. */
export function columnOf(tasks: Task[], status: TaskStatus, without?: string): Task[] {
  return tasks.filter((t) => t.status === status && t.id !== without).sort((a, b) => a.position - b.position);
}

/** The list after moving a task to `index` of a column (index counts that column without the task), as the server does it. */
export function applyMove(tasks: Task[], id: string, status: TaskStatus, index: number): Task[] {
  const position = positionAt(columnOf(tasks, status, id), index);
  return tasks.map((t) => (t.id === id ? { ...t, status, position } : t));
}

export function upsertTask(tasks: Task[], task: Task): Task[] {
  return tasks.some((t) => t.id === task.id) ? tasks.map((t) => (t.id === task.id ? task : t)) : [...tasks, task];
}

/** Time for today, otherwise a short date ("Sep 24", with the year when it isn't this year). */
export function formatWhen(iso: string, now = new Date()): string {
  const d = new Date(iso);
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const opts: Intl.DateTimeFormatOptions = d.getFullYear() === now.getFullYear() ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' };
  return d.toLocaleDateString([], opts);
}

const VIEW_KEY = 'agent-chat.taskView';
function savedView(): TaskView {
  try { return localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'board'; } catch { return 'board'; }
}

interface TaskState {
  workspaceId: string | null;
  tasks: Task[];
  agents: Agent[];
  /** False until this workspace's tasks have loaded: the board shows skeletons, not "No tasks". */
  loaded: boolean;
  error: string | null;
  view: TaskView;
  setView: (v: TaskView) => void;
  open: OpenTask;
  setOpen: (o: OpenTask) => void;
  load: (workspaceId: string | null) => Promise<void>;
  create: (b: TaskBody) => Promise<Task>;
  update: (id: string, b: TaskBody) => Promise<void>;
  /** Moves a card right away and asks the server; reloads the board if the server refuses. */
  move: (id: string, status: TaskStatus, index: number) => Promise<void>;
  remove: (id: string) => Promise<void>;
  handle: (e: ServerEvent) => void;
}

export const useTasks = create<TaskState>((set, get) => ({
  workspaceId: null,
  tasks: [],
  agents: [],
  loaded: false,
  error: null,
  view: savedView(),
  setView: (view) => {
    try { localStorage.setItem(VIEW_KEY, view); } catch { /* the choice just isn't remembered */ }
    set({ view });
  },
  open: null,
  setOpen: (open) => set({ open }),

  load: async (workspaceId) => {
    if (workspaceId !== get().workspaceId) set({ workspaceId, tasks: [], open: null, loaded: false });
    if (!workspaceId) { set({ loaded: true }); return; }
    try {
      const [tasks, agents] = await Promise.all([api.tasks(workspaceId), api.agents()]);
      if (get().workspaceId === workspaceId) set({ tasks, agents, error: null, loaded: true });
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e), loaded: true });
    }
  },

  create: async (b) => {
    const workspaceId = get().workspaceId;
    if (!workspaceId) throw new Error('Pick a project first: tasks belong to one.');
    const task = await api.createTask(workspaceId, b);
    set((s) => ({ tasks: upsertTask(s.tasks, task) }));
    return task;
  },

  update: async (id, b) => {
    const task = await api.updateTask(id, b);
    set((s) => ({ tasks: upsertTask(s.tasks, task) }));
  },

  move: async (id, status, index) => {
    const cur = get().tasks.find((t) => t.id === id);
    if (!cur) return;
    set((s) => ({ tasks: applyMove(s.tasks, id, status, index) }));
    try {
      const task = await api.updateTask(id, status === cur.status ? { index } : { status, index });
      set((s) => ({ tasks: upsertTask(s.tasks, task), error: null }));
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e) });
      await get().load(get().workspaceId);
    }
  },

  remove: async (id) => {
    await api.deleteTask(id);
    set((s) => ({ tasks: s.tasks.filter((t) => t.id !== id), open: s.open?.mode === 'edit' && s.open.id === id ? null : s.open }));
  },

  handle: (e) => {
    if (e.type === 'task.changed') {
      // An archived card leaves the board for good (stage 47); one coming back (the cleanup's Undo) returns to its column.
      if (e.task.workspaceId === get().workspaceId) {
        set((s) => (e.task.archivedAt
          ? { tasks: s.tasks.filter((t) => t.id !== e.task.id), open: s.open?.mode === 'edit' && s.open.id === e.task.id ? null : s.open }
          : { tasks: upsertTask(s.tasks, e.task) }));
      }
    } else if (e.type === 'task.deleted') {
      set((s) => ({
        tasks: s.tasks.filter((t) => t.id !== e.taskId),
        open: s.open?.mode === 'edit' && s.open.id === e.taskId ? null : s.open,
      }));
    } else if (e.type === 'agents.changed') {
      // Assignee pickers and avatars on cards use this list.
      api.agents().then((agents) => set({ agents })).catch(() => { /* kept until the next load */ });
    }
  },
}));
