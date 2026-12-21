import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Task } from 'shared';
import { useDialogs } from '../src/dialog.tsx';
import { useTasks } from '../src/tasks.ts';

/** Moving a card that agents are working on: the question, and what each answer does. */
const card = (over: Partial<Task> = {}): Task => ({
  id: 't1', workspaceId: 'w', title: 'Fix login', description: '', status: 'in_progress', assignee: null, priority: 'medium', branch: null,
  conversationId: 'c1', position: 3, prUrl: null, lastReport: null, startError: null, archivedAt: null, channel: null, createdAt: '', updatedAt: '', ...over,
});
const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const dialog = async () => { await vi.waitFor(() => expect(useDialogs.getState().list).toHaveLength(1)); return useDialogs.getState().list[0]!; };
const now = () => useTasks.getState().tasks[0]!;

describe('moving a card that agents are working on', () => {
  let sent: Record<string, unknown>[];
  let reply: (body: Record<string, unknown>) => Response;
  beforeEach(() => {
    sent = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: { body: string }) => { const b = JSON.parse(init.body); sent.push(b); return reply(b); }));
    useTasks.setState({ tasks: [card()], open: null, error: null, filter: null });
    useDialogs.setState({ list: [] });
    reply = (b) => (b.stop ? answer(200, card({ status: b.status as Task['status'], position: 1 })) : answer(409, { error: 'busy', busy: true }));
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('asks first, naming the task and where it goes; Stop and move stops the agents', async () => {
    const moving = useTasks.getState().move('t1', 'backlog', 0);
    const d = await dialog();
    expect(d).toMatchObject({ kind: 'ask', opts: { title: 'Stop working on “Fix login”?', confirmLabel: 'Stop and move', danger: true, body: expect.stringContaining('Moving it to To-do stops them.') } });
    expect(sent).toHaveLength(1);
    if (d.kind === 'ask') d.done({ checked: false });
    await moving;
    expect(sent[1]).toMatchObject({ status: 'backlog', stop: true });
    expect(now().status).toBe('backlog');
  });

  it('Cancel puts the card back where it was, with no error, and stops nobody', async () => {
    const moving = useTasks.getState().move('t1', 'done', 0);
    const d = await dialog();
    useTasks.getState().handle({ type: 'task.changed', task: card({ lastReport: 'news' }) }); // the agents go on meanwhile
    if (d.kind === 'ask') d.done(null);
    await moving;
    expect(sent).toHaveLength(1);
    expect(now()).toMatchObject({ status: 'in_progress', position: 3, lastReport: 'news' });
    expect(useTasks.getState().error).toBeNull();
  });

  it('asks from the details panel too, which hears that nothing was saved', async () => {
    const saving = useTasks.getState().update('t1', { status: 'review' });
    const d = await dialog();
    expect(d.kind === 'ask' && d.opts.body).toContain('Moving it to Blocked');
    if (d.kind === 'ask') d.done(null);
    expect(await saving).toBe(false);
  });

  it('says why a card of a running TODO stays, and puts it back', async () => {
    reply = () => answer(409, { error: 'Press Stop on the TODO bar first.', inRun: true });
    const moving = useTasks.getState().move('t1', 'backlog', 0);
    const d = await dialog();
    expect(d).toMatchObject({ kind: 'tell', opts: { title: 'The team is working on this', body: 'Press Stop on the TODO bar first.' } });
    if (d.kind === 'tell') d.done();
    await moving;
    expect(sent).toHaveLength(1);
    expect(now()).toMatchObject({ status: 'in_progress', position: 3 });
  });

  it('asks nothing when nobody is working on it', async () => {
    reply = (b) => answer(200, card({ status: b.status as Task['status'] }));
    await useTasks.getState().move('t1', 'done', 0);
    expect(useDialogs.getState().list).toEqual([]);
    expect(now().status).toBe('done');
  });
});
