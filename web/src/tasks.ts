import { create } from 'zustand';
import { positionAt, TASK_STATUSES, type Agent, type ServerEvent, type Task, type TaskStatus, type TodoAccess, type TodoInfo } from 'shared';
import { api, BusyError, InRunError, type TaskBody } from './api.ts';
import { ask, tell } from './dialog.tsx';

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

const FILTER_KEY = 'agent-chat.taskProject';
function savedFilter(): string[] | null {
  try {
    const saved = localStorage.getItem(FILTER_KEY);
    if (!saved) return null;
    // A single id is what was saved while the filter picked one project.
    return saved.startsWith('[') ? JSON.parse(saved) as string[] : [saved];
  } catch { return null; }
}

/** The tasks the board and list show: every project's, or the filter's projects only. */
export function visibleTasks(tasks: Task[], filter: string[] | null): Task[] {
  return filter ? tasks.filter((t) => filter.includes(t.workspaceId)) : tasks;
}

/** The filter without projects that were removed: null (all) when none of its projects are left, or all are in it. */
export function liveFilter(ids: string[], filter: string[] | null): string[] | null {
  if (!filter) return null;
  const kept = ids.filter((id) => filter.includes(id));
  return kept.length && kept.length < ids.length ? kept : null;
}

/** The filter after ticking or unticking one project. The last ticked one stays, so the board always shows a project. */
export function toggleProject(ids: string[], filter: string[] | null, id: string): string[] | null {
  const now = filter ?? ids;
  const next = now.includes(id) ? now.filter((x) => x !== id) : [...now, id];
  return next.length ? liveFilter(ids, next) : filter;
}

/** Where a dropped card lands among every project's cards in its column (the board can show several projects at once,
 *  and with a filter some are hidden): the number of them above the spot it was dropped on. */
export function boardIndex(tasks: Task[], id: string, status: TaskStatus, position: number): number {
  return columnOf(tasks, status, id).filter((t) => t.position < position).length;
}

/** The one TODO.md offer to show for these projects: moving or merging a file first, then a clean-up. */
export function todoOffer(todos: TodoInfo[], shown: string[]): { kind: 'move' | 'cleanup'; todo: TodoInfo } | null {
  const mine = shown.flatMap((id) => todos.find((t) => t.workspaceId === id) ?? []);
  const move = mine.find((t) => t.suggestMove);
  if (move) return { kind: 'move', todo: move };
  const cleanup = mine.find((t) => t.suggestCleanup);
  return cleanup ? { kind: 'cleanup', todo: cleanup } : null;
}

/** The shown projects whose TODO.md can't be found or read: their cards can't be changed. */
export const todoProblems = (todos: TodoInfo[], shown: string[]) => todos.filter((t) => t.error && !t.hidden && shown.includes(t.workspaceId));

/** Text typed in the task panel and not saved: the panel then stays open when its card leaves the board. */
export const unsavedTask = { id: null as string | null };

/** The open panel after the cards changed. */
export function stillOpen(open: OpenTask, before: Task[], after: Task[]): OpenTask {
  if (open?.mode !== 'edit' || open.id === unsavedTask.id) return open;
  return before.some((t) => t.id === open.id) && !after.some((t) => t.id === open.id) ? null : open;
}

/** Whether a field of the open panel may take the card's new value: only when its text is still what it started from,
 *  so what is being typed is never overwritten. */
export const takesNew = (typed: string, started: string) => typed.trim() === started.trim();

/** A card the project's TODO.md has no row for. Nothing to say in a project without the file. */
export const notInTodo = (task: Task, todos: TodoInfo[]) => !task.todoId && todos.some((t) => t.workspaceId === task.workspaceId && !t.error);

let todoReload: ReturnType<typeof setTimeout> | undefined;

/** Saves a card. Moving one that agents are working on asks first, then stops them; one that is part of a TODO run can't be
 *  moved, and the dialog says why. Null when it wasn't saved for either reason: the card stays where it was. */
async function saveTask(task: Task | undefined, id: string, b: TaskBody): Promise<Task | null> {
  try { return await api.updateTask(id, b); } catch (e) {
    if (e instanceof InRunError) { await tell(e.message, 'The team is working on this'); return null; }
    if (!(e instanceof BusyError)) throw e;
    const to = TASK_STATUSES.find((s) => s.id === b.status)?.label ?? 'another column';
    const stop = await ask({
      title: `Stop working on “${task?.title ?? 'this task'}”?`, confirmLabel: 'Stop and move', danger: true,
      body: `Agents are still working on this. Moving it to ${to} stops them.\n\nThe work so far is kept, and moving it back to In progress continues from there.`,
    });
    return stop ? api.updateTask(id, { ...b, stop: true }) : null;
  }
}

interface TaskState {
  /** Each project's TODO.md (stage 53); projects without one aren't in it. */
  todos: TodoInfo[];
  todoAccess: TodoAccess | null;
  /** Every project's tasks that aren't archived (stage 47): one board covers them all. */
  tasks: Task[];
  agents: Agent[];
  /** False until the tasks have loaded: the board shows skeletons, not "No tasks". */
  loaded: boolean;
  error: string | null;
  view: TaskView;
  setView: (v: TaskView) => void;
  /** The Project filter: the ticked projects' ids, or null for all of them. Remembered in this browser. */
  filter: string[] | null;
  setFilter: (ids: string[] | null) => void;
  open: OpenTask;
  setOpen: (o: OpenTask) => void;
  /** `quiet` keeps an error that is on screen: why a move was refused must outlive the reload that follows it. */
  load: (opts?: { quiet?: boolean }) => Promise<void>;
  create: (workspaceId: string, b: TaskBody) => Promise<Task>;
  /** False when the user kept the card as it was (agents are working on it). */
  update: (id: string, b: TaskBody) => Promise<boolean>;
  /** Moves a card to `index` of a column as the board shows it (with the filter), right away, and asks the server;
   *  reloads the board if the server refuses. */
  move: (id: string, status: TaskStatus, index: number) => Promise<void>;
  remove: (id: string) => Promise<void>;
  handle: (e: ServerEvent) => void;
}

export const useTasks = create<TaskState>((set, get) => ({
  tasks: [],
  todos: [],
  todoAccess: null,
  agents: [],
  loaded: false,
  error: null,
  view: savedView(),
  setView: (view) => {
    try { localStorage.setItem(VIEW_KEY, view); } catch { /* the choice just isn't remembered */ }
    set({ view });
  },
  filter: savedFilter(),
  setFilter: (filter) => {
    try { if (filter) localStorage.setItem(FILTER_KEY, JSON.stringify(filter)); else localStorage.removeItem(FILTER_KEY); } catch { /* not remembered */ }
    set({ filter });
  },
  open: null,
  setOpen: (open) => set({ open }),

  load: async (opts) => {
    try {
      const [tasks, agents, todo] = await Promise.all([api.allTasks(), api.agents(), api.todos().catch(() => null)]);
      set((s) => ({
        tasks, agents, loaded: true, ...(opts?.quiet ? {} : { error: null }), ...(todo ? { todos: todo.todos, todoAccess: todo.access } : {}),
        // A card whose row left TODO.md takes its panel with it.
        open: stillOpen(s.open, s.tasks, tasks),
      }));
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e), loaded: true });
    }
  },

  create: async (workspaceId, b) => {
    const task = await api.createTask(workspaceId, b);
    set((s) => ({ tasks: upsertTask(s.tasks, task) }));
    return task;
  },

  update: async (id, b) => {
    const task = await saveTask(get().tasks.find((t) => t.id === id), id, b);
    if (task) set((s) => ({ tasks: upsertTask(s.tasks, task) }));
    return !!task;
  },

  move: async (id, status, index) => {
    const { tasks, filter } = get();
    const cur = tasks.find((t) => t.id === id);
    if (!cur) return;
    const position = positionAt(columnOf(visibleTasks(tasks, filter), status, id), index);
    const at = boardIndex(tasks, id, status, position);
    set((s) => ({ tasks: s.tasks.map((t) => (t.id === id ? { ...t, status, position } : t)) }));
    try {
      const task = await saveTask(cur, id, status === cur.status ? { index: at, acrossProjects: true } : { status, index: at, acrossProjects: true });
      if (task) set((s) => ({ tasks: upsertTask(s.tasks, task), error: null }));
      // Kept: back to its place, with what changed on the card while the question was open.
      else set((s) => ({ tasks: s.tasks.map((t) => (t.id === id ? { ...t, status: cur.status, position: cur.position } : t)) }));
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e) });
      await get().load({ quiet: true });
    }
  },

  remove: async (id) => {
    await api.deleteTask(id);
    set((s) => ({ tasks: s.tasks.filter((t) => t.id !== id), open: s.open?.mode === 'edit' && s.open.id === id ? null : s.open }));
  },

  handle: (e) => {
    if (e.type === 'task.changed') {
      // An archived card leaves the board for good (stage 47); one coming back (the cleanup's Undo) returns to its column.
      set((s) => (e.task.archivedAt
        ? { tasks: s.tasks.filter((t) => t.id !== e.task.id), open: s.open?.mode === 'edit' && s.open.id === e.task.id ? null : s.open }
        : { tasks: upsertTask(s.tasks, e.task) }));
    } else if (e.type === 'task.deleted') {
      set((s) => ({
        tasks: s.tasks.filter((t) => t.id !== e.taskId),
        open: s.open?.mode === 'edit' && s.open.id === e.taskId ? null : s.open,
      }));
    } else if (e.type === 'todo.changed') {
      // Several can come at once (a clean-up, then the save it caused): one reload covers them.
      clearTimeout(todoReload);
      if (get().loaded) todoReload = setTimeout(() => void get().load({ quiet: true }), 120);
    } else if (e.type === 'agents.changed') {
      // Assignee pickers and avatars on cards use this list.
      api.agents().then((agents) => set({ agents })).catch(() => { /* kept until the next load */ });
    }
  },
}));
