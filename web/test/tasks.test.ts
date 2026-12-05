import { describe, expect, it } from 'vitest';
import type { Task, TaskStatus } from 'shared';
import { applyMove, columnOf, formatWhen, useTasks } from '../src/tasks.ts';

const task = (id: string, status: TaskStatus, position: number, workspaceId = 'w1'): Task => ({
  id, workspaceId, title: id, description: '', status, assignee: null, priority: 'medium', branch: null,
  conversationId: null, position, createdAt: '2026-09-25T10:00:00Z', updatedAt: '2026-09-25T10:00:00Z',
});

const ids = (tasks: Task[], status: TaskStatus) => columnOf(tasks, status).map((t) => t.id);

describe('board ordering', () => {
  const tasks = [task('b', 'backlog', 2), task('a', 'backlog', 1), task('c', 'backlog', 3), task('x', 'done', 1)];

  it('sorts a column by position', () => {
    expect(ids(tasks, 'backlog')).toEqual(['a', 'b', 'c']);
    expect(ids(tasks, 'review')).toEqual([]);
  });

  it('moves within a column', () => {
    expect(ids(applyMove(tasks, 'c', 'backlog', 0), 'backlog')).toEqual(['c', 'a', 'b']);
    expect(ids(applyMove(tasks, 'a', 'backlog', 2), 'backlog')).toEqual(['b', 'c', 'a']);
    expect(ids(applyMove(tasks, 'a', 'backlog', 1), 'backlog')).toEqual(['b', 'a', 'c']);
  });

  it('moves across columns, including into an empty one', () => {
    const moved = applyMove(tasks, 'b', 'done', 0);
    expect(ids(moved, 'backlog')).toEqual(['a', 'c']);
    expect(ids(moved, 'done')).toEqual(['b', 'x']);
    expect(ids(applyMove(tasks, 'b', 'review', 5), 'review')).toEqual(['b']);
  });
});

describe('formatWhen', () => {
  const now = new Date('2026-09-25T15:00:00');
  it('shows a time for today and a date otherwise', () => {
    expect(formatWhen(new Date('2026-09-25T09:30:00').toISOString(), now)).toMatch(/9:30/);
    expect(formatWhen(new Date('2026-09-20T09:30:00').toISOString(), now)).toMatch(/Sep/);
    expect(formatWhen(new Date('2025-09-20T09:30:00').toISOString(), now)).toMatch(/2025/);
  });
});

describe('task events', () => {
  it("upserts every project's tasks (stage 47), and closes a deleted open task", () => {
    useTasks.setState({ tasks: [], open: null });
    const s = useTasks.getState();
    s.handle({ type: 'task.changed', task: task('t1', 'backlog', 1) });
    s.handle({ type: 'task.changed', task: task('t2', 'backlog', 2, 'w2') });
    s.handle({ type: 'task.changed', task: { ...task('t1', 'review', 1), title: 'renamed' } });
    expect(useTasks.getState().tasks.map((t) => [t.id, t.status, t.title])).toEqual([['t1', 'review', 'renamed'], ['t2', 'backlog', 't2']]);
    useTasks.getState().setOpen({ mode: 'edit', id: 't1' });
    useTasks.getState().handle({ type: 'task.deleted', taskId: 't1', workspaceId: 'w1' });
    expect(useTasks.getState().tasks.map((t) => t.id)).toEqual(['t2']);
    expect(useTasks.getState().open).toBeNull();
  });
});
