import { describe, expect, it, vi } from 'vitest';
import type { Task, TodoInfo } from 'shared';
import { api } from '../src/api.ts';
import { useDialogs } from '../src/dialog.tsx';
import { deleteChannelAndTask } from '../src/menus.ts';
import { notInTodo, stillOpen, todoOffer, todoProblems, unsavedTask } from '../src/tasks.ts';

const todo = (workspaceId: string, more: Partial<TodoInfo> = {}): TodoInfo => ({
  workspaceId, place: 'app', file: `/data/${workspaceId}/TODO.md`, tracked: false, foreign: false, open: 3, total: 5, suggestMove: false, suggestCleanup: false, error: null, ...more,
});

describe('the TODO.md offer on the Tasks page', () => {
  const todos = [todo('a', { suggestCleanup: true, open: 12 }), todo('b', { place: 'project', suggestMove: true, suggestCleanup: true })];

  it('shows one at a time, a move before a clean-up, for the shown projects only', () => {
    expect(todoOffer(todos, ['a', 'b'])).toMatchObject({ kind: 'move', todo: { workspaceId: 'b' } });
    expect(todoOffer(todos, ['a'])).toMatchObject({ kind: 'cleanup', todo: { workspaceId: 'a' } });
    expect(todoOffer(todos, ['c'])).toBeNull();
    expect(todoOffer([], ['a'])).toBeNull();
  });
});

describe('a TODO.md that has gone', () => {
  it('is reported for the shown projects, and its cards are not called outsiders', () => {
    const gone = todo('a', { place: 'missing', error: "a's TODO.md can't be found on this laptop." });
    expect(todoProblems([gone, todo('b')], ['a', 'b'])).toEqual([gone]);
    expect(todoProblems([gone], ['b'])).toEqual([]);
    expect(todoProblems([{ ...gone, hidden: true }], ['a'])).toEqual([]);
    expect(todoOffer([gone], ['a'])).toBeNull();
    expect(notInTodo({ workspaceId: 'a', todoId: null } as Task, [gone])).toBe(false);
  });
});

describe('deleting a card while its row changes', () => {
  const task = { id: 'x', title: 'Add tests' };
  /** Asks to delete, changes the row to `after` while the question is open, presses Delete. */
  async function remove(after: string) {
    let row = '| Open | Add tests | |';
    const gone: string[] = [];
    vi.spyOn(api, 'todoDetail').mockImplementation(async () => ({ section: null, solution: '', notes: [], row }));
    vi.spyOn(api, 'deleteTask').mockImplementation(async (id) => { gone.push(id); });
    const done = deleteChannelAndTask(undefined, task);
    await vi.waitFor(() => expect(useDialogs.getState().list).toHaveLength(1));
    const [question] = useDialogs.getState().list;
    if (question.kind !== 'ask') throw new Error('not a question');
    expect(question.opts.body).toContain('Its row in TODO.md is removed too.');
    row = after;
    question.done({ checked: false });
    await done;
    const [told] = useDialogs.getState().list;
    if (told?.kind === 'tell') told.done();
    return { gone, told: told?.opts.title };
  }

  it('stops when the solution or the status is new, and deletes when nothing is', async () => {
    expect(await remove('| Open | Add tests | Use vitest |')).toEqual({ gone: [], told: 'Not deleted' });
    expect(await remove('| Done | Add tests | |')).toEqual({ gone: [], told: 'Not deleted' });
    expect(await remove('| Open | Add tests | |')).toEqual({ gone: ['x'], told: undefined });
  });
});

describe('the open panel when its card leaves the board', () => {
  const tasks = [{ id: 'x' }] as Task[];

  it('closes, unless it holds text that is not saved', () => {
    const open = { mode: 'edit' as const, id: 'x' };
    expect(stillOpen(open, tasks, [])).toBeNull();
    expect(stillOpen(open, tasks, tasks)).toBe(open);
    unsavedTask.id = 'x';
    expect(stillOpen(open, tasks, [])).toBe(open);
    unsavedTask.id = null;
    const fresh = { mode: 'new' as const, status: 'backlog' as const };
    expect(stillOpen(fresh, tasks, [])).toBe(fresh);
  });
});

describe('cards with no row', () => {
  const card = (todoId: string | null, workspaceId = 'a') => ({ workspaceId, todoId }) as Task;

  it('are marked only where the project has a readable TODO.md', () => {
    expect(notInTodo(card(null), [todo('a')])).toBe(true);
    expect(notInTodo(card('x1'), [todo('a')])).toBe(false);
    expect(notInTodo(card(null, 'b'), [todo('a')])).toBe(false);
    expect(notInTodo(card(null), [todo('a', { error: 'no' })])).toBe(false);
  });
});

describe('the open task panel when its task changes on disk', () => {
  it('takes a new value only for a field that is still what it started from', async () => {
    const { takesNew } = await import('../src/tasks.ts');
    expect(takesNew('Fix it', 'Fix it')).toBe(true);
    expect(takesNew(' Fix it ', 'Fix it')).toBe(true);
    expect(takesNew('Fix it now', 'Fix it')).toBe(false);
    expect(takesNew('', 'Fix it')).toBe(false);
  });

  it('gives the Solution a new list of TODO files to reload from on every board load', async () => {
    const { useTasks } = await import('../src/tasks.ts');
    vi.spyOn(api, 'allTasks').mockResolvedValue([]);
    vi.spyOn(api, 'agents').mockResolvedValue([]);
    vi.spyOn(api, 'todos').mockImplementation(async () => ({ todos: [], access: null as never }));
    await useTasks.getState().load({ quiet: true });
    const before = useTasks.getState().todos;
    await useTasks.getState().load({ quiet: true });
    expect(useTasks.getState().todos).not.toBe(before);
  });
});
