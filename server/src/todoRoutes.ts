import type { Context, Hono } from 'hono';
import type { Task, TaskStatus } from 'shared';
import type { Db } from './db.ts';
import type { EventBus } from './events.ts';
import type { TaskStore } from './tasks.ts';
import type { TodoBoard } from './todoBoard.ts';
import type { TodoRuns } from './todoRun.ts';
import { todoStatus, type TodoCleanup } from './todo.ts';

const plain = (v: unknown) => (typeof v === 'string' ? v : undefined);
/** A status as the file writes it (Open, Partial, Blocked, Done), or as the board names it. */
function statusOf(v: unknown): TaskStatus | undefined {
  if (v === 'in_progress' || v === 'review' || v === 'backlog' || v === 'done') return v;
  return typeof v === 'string' && /^(open|partial|blocked|done)$/i.test(v.trim()) ? todoStatus(v) : undefined;
}

/** What the user asks the Manager when they press Clean up. */
export const CLEANUP_REQUEST = [
  "Clean up this project's TODO.md.",
  'Merge items that ask for the same thing, put related items together in the order to build them, and turn old checkboxes into table rows.',
  'Keep every requirement. Then tell me what you changed and what I need to decide.',
].join(' ');

export interface TodoRouteDeps {
  db: Db; bus: EventBus; tasks: TaskStore; todos: TodoBoard;
  busy: (conversationId: string) => boolean;
  /** Posts as the user in the project's #general and hands it to the Manager. */
  ask: (conversationId: string, text: string) => Promise<void>;
  runs: TodoRuns;
  /** The user started a TODO, so the tip about it has done its job. */
  started: () => Promise<void>;
}

/** The TODO.md routes (stage 53). A refused change (TodoError) is answered as 409 by the app's error handler. */
export function addTodoRoutes(app: Hono, { db, tasks, todos, busy, ask, runs, started }: TodoRouteDeps): void {
  const body = async (c: Context) => (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  /** Text an agent wrote for the file: row ids are for its tools, never for the words. */
  const str = (v: unknown) => { const s = plain(v); return s === undefined ? undefined : todos.hideIds(s); };
  const project = (c: Context) => db.getWorkspace(c.req.param('id') ?? '');

  /** Each project's TODO.md, and whether Claude Code and Codex may write where moved ones are. */
  app.get('/api/todos', async (c) => {
    const infos = await todos.infos();
    return c.json({ todos: infos, access: await todos.accessFor(infos) });
  });
  /** `{ allow }`: let Claude Code and Codex edit the moved files on this laptop, or don't ask again here. */
  app.post('/api/todos/access', async (c) => {
    const { allow } = await body(c);
    if (typeof allow !== 'boolean') return c.json({ error: 'allow must be true or false' }, 400);
    return c.json({ problems: await todos.answerAccess(allow) });
  });

  /** The items as text, for the Manager's list_todo. */
  app.get('/api/workspaces/:id/todo', async (c) => {
    if (!await project(c)) return c.json({ error: 'not found' }, 404);
    return c.json({ text: await todos.describe(c.req.param('id'), { all: c.req.query('all') === '1', section: c.req.query('section') || undefined }) });
  });

  /** Adds one item: `{ title, details?, status?, solution?, section? }`. Answers with its card. */
  app.post('/api/workspaces/:id/todo/items', async (c) => {
    if (!await project(c)) return c.json({ error: 'not found' }, 404);
    const b = await body(c);
    if (!str(b.title)?.trim()) return c.json({ error: 'title is required' }, 400);
    const task: Task = await todos.addItem(c.req.param('id'), { title: str(b.title)!, details: str(b.details), solution: str(b.solution), section: str(b.section), status: statusOf(b.status) });
    return c.json(task, 201);
  });

  app.put('/api/workspaces/:id/todo/items/:item', async (c) => {
    if (!await project(c)) return c.json({ error: 'not found' }, 404);
    const b = await body(c);
    if (b.status !== undefined && !statusOf(b.status)) return c.json({ error: 'status must be Open, Partial, Blocked or Done' }, 400);
    if (b.status !== undefined && await runs.hasItem(c.req.param('id'), c.req.param('item'))) return c.json({ error: 'The team is building this item now. The app marks it Done once its lane reported it passed review.' }, 409);
    return c.json(await todos.updateItem(c.req.param('id'), c.req.param('item'), { title: str(b.title)?.trim() || undefined, details: str(b.details), solution: str(b.solution), status: statusOf(b.status), replacesSolution: b.replacesSolution === true }));
  });

  /** The Manager's clean-up: `{ merge, order, convert }` (see TodoCleanup). */
  app.post('/api/workspaces/:id/todo/clean-up', async (c) => {
    if (!await project(c)) return c.json({ error: 'not found' }, 404);
    const b = await body(c) as TodoCleanup;
    if (!b.merge?.length && !b.order?.length && !b.convert?.length) return c.json({ error: 'nothing to change' }, 400);
    const merge = b.merge?.map((m) => ({ ...m, title: todos.hideIds(m.title), ...(m.details ? { details: todos.hideIds(m.details) } : {}) }));
    await runs.checkCleanUp(c.req.param('id'), b);
    const done = await todos.cleanUp(c.req.param('id'), { ...b, ...(merge ? { merge } : {}) });
    return c.json({ ...done, run: await runs.cleanedUp(c.req.param('id')) });
  });

  // ---- building the TODO with the team (stage 54)
  app.get('/api/workspaces/:id/todo-run', async (c) => (await project(c) ? c.json(await runs.bar(c.req.param('id'))) : c.json({ error: 'not found' }, 404)));
  /** `{ limitUsd, items }`: what the confirm showed. */
  app.post('/api/workspaces/:id/todo-run/start', async (c) => {
    if (!await project(c)) return c.json({ error: 'not found' }, 404);
    const { limitUsd, items } = await body(c);
    if (typeof limitUsd !== 'number' || !(limitUsd > 0) || limitUsd > 1000) return c.json({ error: 'The cost limit must be an amount above $0 and up to $1000.' }, 400);
    if (typeof items !== 'number') return c.json({ error: 'items must be the number of items shown' }, 400);
    const run = await runs.start(c.req.param('id'), limitUsd, items);
    await started();
    return c.json(run, 201);
  });
  app.post('/api/workspaces/:id/todo-run/stop', async (c) => {
    if (!await project(c)) return c.json({ error: 'not found' }, 404);
    await runs.stop(c.req.param('id'));
    return c.body(null, 204);
  });
  app.post('/api/workspaces/:id/todo-run/continue', async (c) => {
    if (!await project(c)) return c.json({ error: 'not found' }, 404);
    await runs.resume(c.req.param('id'));
    return c.body(null, 204);
  });

  /** The user's Clean up button: the Manager does it in the project's #general. */
  app.post('/api/workspaces/:id/todo/ask-clean-up', async (c) => {
    const ws = await project(c);
    if (!ws) return c.json({ error: 'not found' }, 404);
    const main = (await db.conversationsInWorkspace(ws.id)).find((x) => x.isMain);
    if (!main) return c.json({ error: 'this project has no #general' }, 409);
    if (busy(main.id)) return c.json({ error: `Agents are still replying in ${ws.name}'s #general. Try again when they're done.` }, 409);
    await todos.setPrefs(ws.id, { cleanupHidden: true });
    await ask(main.id, CLEANUP_REQUEST);
    return c.json({ conversationId: main.id });
  });

  /** Moves the file into the app's data, or merges it into the one there: `{ allowAccess? }`. */
  app.post('/api/workspaces/:id/todo/move', async (c) => {
    if (!await project(c)) return c.json({ error: 'not found' }, 404);
    return c.json(await todos.move(c.req.param('id'), { allowAccess: (await body(c)).allowAccess as boolean | undefined }));
  });

  /** The file is gone for good: keep its cards without it. */
  app.post('/api/workspaces/:id/todo/detach', async (c) => {
    if (!await project(c)) return c.json({ error: 'not found' }, 404);
    await todos.detach(c.req.param('id'));
    return c.body(null, 204);
  });

  /** "Not now" on an offer: `{ offer: 'move' | 'cleanup' | 'elsewhere' }`, or Dismiss on the "on your other laptop" notice. */
  app.post('/api/workspaces/:id/todo/dismiss', async (c) => {
    if (!await project(c)) return c.json({ error: 'not found' }, 404);
    const { offer } = await body(c);
    if (offer !== 'move' && offer !== 'cleanup' && offer !== 'elsewhere') return c.json({ error: 'offer must be move, cleanup or elsewhere' }, 400);
    if (offer === 'elsewhere') await todos.hideElsewhere(c.req.param('id'));
    else await todos.setPrefs(c.req.param('id'), offer === 'move' ? { moveHidden: true } : { cleanupHidden: true });
    return c.body(null, 204);
  });

  app.get('/api/tasks/:id/todo', async (c) => {
    const task = await tasks.get(c.req.param('id'));
    if (!task) return c.json({ error: 'not found' }, 404);
    return c.json(await todos.detail(task));
  });
}
