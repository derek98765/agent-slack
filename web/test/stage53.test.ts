import { describe, expect, it } from 'vitest';
import type { Task, TodoInfo } from 'shared';
import { notInTodo, todoOffer } from '../src/tasks.ts';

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

describe('cards with no row', () => {
  const card = (todoId: string | null, workspaceId = 'a') => ({ workspaceId, todoId }) as Task;

  it('are marked only where the project has a readable TODO.md', () => {
    expect(notInTodo(card(null), [todo('a')])).toBe(true);
    expect(notInTodo(card('x1'), [todo('a')])).toBe(false);
    expect(notInTodo(card(null, 'b'), [todo('a')])).toBe(false);
    expect(notInTodo(card(null), [todo('a', { error: 'no' })])).toBe(false);
  });
});
