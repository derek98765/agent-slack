// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Agent, BranchChanges, ConversationWithMembers, Message, ServerEvent, Task, TodoBarInfo } from 'shared';
import { createBackend } from '../src/demo/backend.ts';

/** The first-run demo's Tasks page: three tasks in To-do, started one by one or all at once. */
const base = 'http://demo.test/api/';

function demo(step: 'guided' | 'empty' = 'guided') {
  const events: ServerEvent[] = [];
  const backend = createBackend(step, (e) => events.push(structuredClone(e)), () => {}, 4);
  const call = (method: string, path: string, body: Record<string, unknown> = {}) => backend(method, new URL(path, base), body);
  const tasks = () => (call('GET', 'tasks').data as Task[]);
  const column = (status: Task['status']) => tasks().filter((t) => t.status === status).sort((a, b) => a.position - b.position);
  const channels = () => call('GET', 'conversations').data as ConversationWithMembers[];
  const said = (id: string) => call('GET', `conversations/${id}/messages`).data as Message[];
  const workspaceId = () => (call('GET', 'workspaces').data as { workspaces: { id: string }[] }).workspaces[0]!.id;
  const bar = () => call('GET', `workspaces/${workspaceId()}/todo-run`).data as TodoBarInfo;
  const start = (limitUsd = 9, items = bar().open) => call('POST', `workspaces/${workspaceId()}/todo-run/start`, { limitUsd, items });
  const general = () => said(channels().find((c) => c.isMain)!.id);
  return { events, call, tasks, column, channels, said, workspaceId, bar, start, general };
}

describe('demo backend: the To-do tasks', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('starts with three tasks in To-do that nobody works on, and none in the empty app', async () => {
    const d = demo();
    expect(d.column('backlog').map((t) => t.title)).toEqual(['Show today’s opening hours', 'Fix the map link in the footer', 'Make the menu readable on phones']);
    expect(d.bar()).toMatchObject({ open: 3, problem: null, run: null });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(d.column('backlog')).toHaveLength(3);
    expect(d.channels().filter((c) => c.taskId)).toHaveLength(0);
    expect(demo('empty').tasks()).toEqual([]);
  });

  it('starts one task when its card moves to In progress, in a channel and on a branch of its own', async () => {
    const d = demo();
    const card = d.column('backlog')[1]!;
    expect(d.call('PUT', `tasks/${card.id}`, { status: 'in_progress', index: 0, acrossProjects: true }).status).toBe(200);
    const moved = d.column('in_progress')[0]!;
    expect(moved).toMatchObject({ id: card.id, branch: 'chat/footer-map-link' });
    expect(moved).not.toHaveProperty('acrossProjects');
    expect(d.bar()).toMatchObject({ open: 2, run: null });
    expect((d.call('GET', 'agents').data as Agent[]).map((a) => a.name)).toEqual(expect.arrayContaining(['Bug Fixer', 'QA Reviewer']));

    await vi.advanceTimersByTimeAsync(60_000);
    // Like the app, it waits in In progress for the user to look at it.
    expect(d.column('in_progress')[0]).toMatchObject({ id: card.id, lastReport: expect.stringContaining('map link') });
    expect(d.said(moved.conversationId!).filter((m) => m.sender === 'agent').map((m) => m.text)).toEqual([
      expect.stringContaining('@Bug Fixer:'), expect.stringContaining('Fixed'), expect.stringContaining('**PASS**'), expect.stringContaining('map link'),
    ]);
    const changes = d.call('GET', `conversations/${moved.conversationId}/changes`).data as BranchChanges;
    expect(changes).toMatchObject({ branch: 'chat/footer-map-link', commits: [{ subject: 'Fix the map link in the footer' }], files: [{ path: 'src/components/Footer.tsx', added: 1, removed: 1 }] });
    expect(d.general().at(-1)!.text).toContain('Update from [#footer-map-link]');
    expect(d.column('backlog')).toHaveLength(2);

    // Back and forth again starts nothing new.
    const before = d.said(moved.conversationId!).length;
    d.call('PUT', `tasks/${card.id}`, { status: 'backlog', index: 0 });
    d.call('PUT', `tasks/${card.id}`, { status: 'in_progress', index: 0 });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(d.said(moved.conversationId!)).toHaveLength(before + 2);
  });

  it('starts a new card added under In progress, and one that comes from Blocked', async () => {
    const d = demo();
    const added = d.call('POST', `workspaces/${d.workspaceId()}/tasks`, { title: 'Add a gift card page', status: 'in_progress' }).data as Task;
    expect(added.conversationId).not.toBeNull();
    const card = d.column('backlog')[0]!;
    d.call('PUT', `tasks/${card.id}`, { status: 'review', index: 0 });
    expect(d.column('review')[0]!.conversationId).toBeNull();
    d.call('PUT', `tasks/${card.id}`, { status: 'in_progress', index: 0 });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(d.column('in_progress').map((t) => !!t.lastReport)).toEqual([true, true]);
  });

  it('a card at work only moves with stop, then starts again in the same channel', async () => {
    const d = demo();
    const { id } = d.column('backlog')[0]!;
    d.call('PUT', `tasks/${id}`, { status: 'in_progress', index: 0 });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(d.call('PUT', `tasks/${id}`, { status: 'backlog', index: 0 })).toMatchObject({ status: 409, data: { busy: true } });
    expect(d.column('in_progress')).toHaveLength(1);
    expect(d.call('PUT', `tasks/${id}`, { status: 'backlog', index: 0, stop: true }).status).toBe(200);
    const stopped = d.column('backlog')[0]!;
    expect(stopped).not.toHaveProperty('stop');
    const at = d.events.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(d.events).toHaveLength(at);
    d.call('PUT', `tasks/${id}`, { status: 'in_progress', index: 0 });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(d.column('in_progress')[0]).toMatchObject({ conversationId: stopped.conversationId, lastReport: expect.any(String) });
    expect(d.call('PUT', `tasks/${id}`, { status: 'done', index: 0 }).status).toBe(200); // finished: no question
  });

  it("holds a run's cards until the run ends", async () => {
    const d = demo();
    d.start();
    await vi.advanceTimersByTimeAsync(1_000);
    const { id } = d.column('in_progress')[0]!;
    expect(d.call('PUT', `tasks/${id}`, { status: 'backlog', index: 0, stop: true })).toMatchObject({ status: 409, data: { inRun: true } });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(d.call('PUT', `tasks/${id}`, { status: 'backlog', index: 0 }).status).toBe(200);
  });

  it('keeps the order cards are dropped in', () => {
    const d = demo();
    const [a, b, c] = d.column('backlog');
    d.call('PUT', `tasks/${c!.id}`, { index: 0, acrossProjects: true });
    expect(d.column('backlog').map((t) => t.id)).toEqual([c!.id, a!.id, b!.id]);
  });

  it('Start works on all of them at once, and each lands in Done', async () => {
    const d = demo();
    expect(d.start(9, 2).status).toBe(409);
    expect(d.start().status).toBe(200);
    expect(d.start().status).toBe(409);
    expect(d.bar().run).toMatchObject({ state: 'preparing', done: 0, total: 3 });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(d.column('in_progress')).toHaveLength(3);
    expect(d.bar()).toMatchObject({ open: 0, run: { state: 'building', working: 3, title: 'general' } });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(d.column('done')).toHaveLength(3);
    expect(d.bar()).toMatchObject({ open: 0, run: null });
    expect(d.general().at(-1)!.text).toContain('all 3 tasks are built and checked');
    // Every turn that started also ended.
    const count = (type: ServerEvent['type']) => d.events.filter((e) => e.type === type).length;
    expect(count('turn.started')).toBe(12);
    expect(count('turn.done')).toBe(12);
  });

  it('Stop puts unfinished tasks back in To-do, and they can be started again', async () => {
    const d = demo();
    d.start();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(d.call('POST', `workspaces/${d.workspaceId()}/todo-run/stop`).status).toBe(200);
    expect(d.column('backlog')).toHaveLength(3);
    expect(d.bar()).toMatchObject({ open: 3, run: null });
    expect(d.general().at(-1)!.text).toContain('I stopped the team. Nothing was finished yet.');
    const channels = d.channels().length;
    const at = d.events.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(d.events).toHaveLength(at);

    d.start();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(d.column('done')).toHaveLength(3);
    expect(d.channels()).toHaveLength(channels);
  });

  it('stops at the cost limit', async () => {
    const d = demo();
    d.start(0.05);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(d.bar().run).toBeNull();
    expect(d.general().at(-1)!.text).toContain('I stopped because the run reached its $0.05 limit.');
  });

  it('a task the user adds is started too, and says that nothing was built', async () => {
    const d = demo();
    const added = d.call('POST', `workspaces/${d.workspaceId()}/tasks`, { title: 'Add a gift card page', status: 'backlog' }).data as Task;
    expect(d.column('backlog').at(-1)!.id).toBe(added.id);
    expect(d.bar().open).toBe(4);
    d.start();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(d.column('in_progress')).toHaveLength(3); // three at a time
    await vi.advanceTimersByTimeAsync(90_000);
    expect(d.column('done')).toHaveLength(4);
    expect(d.tasks().find((t) => t.id === added.id)!.lastReport).toContain('nothing was really built');
  });

  it('archives a finished card with its channel, and brings both back', async () => {
    const d = demo();
    d.start();
    await vi.advanceTimersByTimeAsync(60_000);
    const card = d.column('done')[0]!;
    const inList = () => d.channels().find((c) => c.id === card.conversationId)!.archivedAt;
    expect(d.call('POST', `tasks/${card.id}/archive`).status).toBe(200);
    expect(d.column('done')).toHaveLength(2);
    expect(inList()).not.toBeNull();
    d.call('POST', `conversations/${card.conversationId}/unarchive`);
    expect(d.column('done')).toHaveLength(3);
    expect(inList()).toBeNull();
  });
});
