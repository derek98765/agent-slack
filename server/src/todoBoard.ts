import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, watch, type FSWatcher } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Task, TaskStatus, TodoDetail, TodoInfo, Workspace } from 'shared';
import type { Db } from './db.ts';
import type { EventBus } from './events.ts';
import type { TaskBase, TaskFields, TaskRows, TaskStore } from './tasks.ts';
import { addRow, assignIds, checklists, cleanUp, countOpen, editRow, hideRowIds, keepLinks, linkedNotes, newRowId, parseTodo, removeRow, stampIds, titleOf, todoWord, TodoError, type KnownRow, type NewRow, type TodoCleanup, type TodoDoc } from './todo.ts';
import { accessFiles, allowTodoFolder, backupTodo, editTodoFile, linkTodo, locateTodo, moveTodo, TODO_FILE, todoAccess, todoDir, type AccessFiles, type TodoLocation } from './todoFiles.ts';

/** Above this many open items the Manager offers to clean the TODO up. The app counts, not the model. */
export const CLEANUP_OVER = 10;

/** The user's answers to the offers, per project, in the synced settings. */
/** `elsewhereHidden`: the laptops that dismissed the "on your other laptop" notice. */
interface Prefs { moveHidden?: boolean; cleanupHidden?: boolean; elsewhereHidden?: string[] }

/** Where each laptop last read each project's file, in the synced settings under its own key: the cards of a file that
 *  was never moved reach the other laptop, the file doesn't. `project`: in the project's folder; `app`: in the app's data. */
interface Laptop { name: string; files: Record<string, 'project' | 'app'> }

/** Why a project's file can't be used here. `elsewhere`: it is on another laptop and was never on this one. */
type Problem = { kind: 'missing' | 'empty' } | { kind: 'elsewhere'; laptop: string; moved: boolean; ownFile: boolean };

const whereIs = (p: Problem, name: string) => (p.kind === 'elsewhere' ? `${name}'s TODO.md is on your other laptop${p.laptop ? ` (${p.laptop})` : ''}`
  : p.kind === 'empty' ? `${name}'s TODO.md is empty` : `${name}'s TODO.md can't be found on this laptop`);
const refusal = (p: Problem, name: string) => `${whereIs(p, name)}${p.kind === 'empty' ? ', while the board still has its items' : ''}, so nothing was saved${
  p.kind !== 'elsewhere' ? '.' : p.moved ? ' here. It comes with the next sync.' : " here. To use it on both, sync it from that laptop."}`;
/** A row's whole line without its id, to tell whether anything in it changed. */
const rowText = (doc: TodoDoc, i: number) => doc.text.slice(doc.rows[i].line.start, doc.rows[i].line.end).replace(/\s*<!--\s*id:[\w-]+\s*-->/g, '').trim();

interface Card { id: string; title: string; description: string; status: TaskStatus; position: number; todo_id: string; todo_order: number | null; archived_at: string | null; conversation_id: string | null; pr_url: string | null }

/** `here`: whether the file had text in it at the last read. */
interface Seen { lines: Map<string, string>; told: Map<string, string>; here?: boolean; text?: string }

export interface TodoBoardDeps {
  db: Db;
  bus: EventBus;
  tasks: TaskStore;
  dataDir: string;
  access?: AccessFiles;
  /** This laptop's name, for the notice on the other one. */
  machineName?: string;
  /** True while the other laptop's data is being loaded: the file and the cards may not match yet. */
  paused?: () => boolean;
}

/** Keeps the board and each project's TODO.md the same (stage 53). The file is the real list: a card with a `todoId`
 *  shows its row, and editing the card rewrites the row first. Reading never changes a file that is still in the
 *  project's folder; one in the app's data gets ids for its new rows. Nothing is read until somebody asks for the board. */
export class TodoBoard implements TaskRows {
  private queues = new Map<string, Promise<unknown>>();
  private watchers = new Map<string, FSWatcher>();
  private timers = new Map<string, NodeJS.Timeout>();
  private readonly access: AccessFiles;

  constructor(private readonly d: TodoBoardDeps) { this.access = d.access ?? accessFiles(); }

  /** One read or write of a project's file at a time. */
  private async locked<T>(workspaceId: string, fn: () => Promise<T>): Promise<T> {
    const next = (this.queues.get(workspaceId) ?? Promise.resolve()).catch(() => {}).then(fn);
    this.queues.set(workspaceId, next);
    try { return await next; } finally { if (this.queues.get(workspaceId) === next) this.queues.delete(workspaceId); }
  }

  private async workspace(id: string): Promise<Workspace> {
    const ws = await this.d.db.getWorkspace(id);
    if (!ws) throw new TodoError('That project no longer exists.');
    return ws;
  }

  private cards(workspaceId: string): Promise<Card[]> {
    return this.d.db.sql.many<Card>(`SELECT id, title, description, status, position, todo_id, todo_order, archived_at, conversation_id, pr_url
      FROM tasks WHERE workspace_id = $1 AND todo_id IS NOT NULL ORDER BY position`, [workspaceId]);
  }

  /** The rows the cards stand for, in the order they had in the file (not the board's order). */
  private async known(workspaceId: string): Promise<KnownRow[]> {
    const at = (c: Card) => c.todo_order ?? Infinity;
    return (await this.cards(workspaceId)).sort((a, b) => (at(a) === at(b) ? 0 : at(a) - at(b)))
      .map((c) => ({ id: c.todo_id, title: c.title, details: c.description, status: c.status }));
  }

  /** Each row as the board (`lines`) and the Manager (`told`) last saw it, so neither changes or deletes text it hasn't
   *  seen. Only in memory: after a restart the board reads the file before anyone can press anything. */
  private seen = new Map<string, Seen>();
  private seenOf(workspaceId: string): Seen {
    const s: Seen = this.seen.get(workspaceId) ?? { lines: new Map(), told: new Map() };
    this.seen.set(workspaceId, s);
    return s;
  }
  private remember(workspaceId: string, doc: TodoDoc, ids: string[]): void {
    this.seenOf(workspaceId).lines = new Map(doc.rows.map((r, i) => [ids[i], rowText(doc, i)]));
    doc.rows.forEach((r, i) => this.names.set(ids[i], r.title));
  }

  /** The title of every row the app has read, by id, also of rows that were merged away since. */
  private names = new Map<string, string>();
  /** What the Manager writes, without row ids. */
  hideIds = (text: string) => hideRowIds(text, this.names);

  // ---- which laptop has the file

  private laptopKey = () => `todo_files:${this.d.db.machineId}` as const;
  private async laptops(): Promise<{ mine: Laptop; others: Laptop[] }> {
    const parse = (v: string): Laptop => { try { return JSON.parse(v) as Laptop; } catch { return { name: '', files: {} }; } };
    const rows = await this.d.db.sql.many<{ key: string; value: string }>("SELECT key, value FROM settings WHERE key LIKE 'todo_files:%' AND value IS NOT NULL ORDER BY key", []);
    const mine = rows.find((r) => r.key === this.laptopKey());
    return { mine: mine ? parse(mine.value) : { name: '', files: {} }, others: rows.filter((r) => r !== mine).map((r) => parse(r.value)) };
  }
  private async noteLaptop(workspaceId: string, place: 'project' | 'app' | null): Promise<void> {
    const { mine } = await this.laptops();
    if ((mine.files[workspaceId] ?? null) === place) return;
    const { [workspaceId]: _was, ...files } = mine.files;
    await this.d.db.setSetting(this.laptopKey(), JSON.stringify({ name: this.d.machineName ?? mine.name, files: place ? { ...files, [workspaceId]: place } : files }));
  }

  /** Why the project's file can't be used on this laptop, or null: it can, or there never was one. */
  private async problemOf(ws: Workspace, loc: TodoLocation, known: readonly KnownRow[]): Promise<Problem | null> {
    if (!known.length) return null;
    const text = loc.file && existsSync(loc.file) ? readFileSync(loc.file, 'utf8') : null;
    const { mine, others } = await this.laptops();
    const other = others.find((l) => l.files[ws.id]);
    if (!mine.files[ws.id] && other) {
      // A file of this laptop's own is another list, unless git keeps it or it has the same items: the cards are the
      // other file's, and reading this one would throw them out there too.
      const titles = new Set(text === null ? [] : parseTodo(text).rows.map((r) => r.title));
      const same = text !== null && (loc.place !== 'project' || loc.tracked || known.every((k) => titles.has(k.title)));
      if (!same) return { kind: 'elsewhere', laptop: other.name, moved: other.files[ws.id] === 'app', ownFile: text !== null };
    }
    return text === null ? { kind: 'missing' } : text.trim() ? null : { kind: 'empty' };
  }

  /** The project's file to change, or why it can't be. The cards of a file that has gone stay as they are: an edit would
   *  be lost, and a new file would take the place of the old one's items. Null: the project never had a TODO.md. */
  private async fileOf(ws: Workspace): Promise<{ loc: TodoLocation; file: string; known: KnownRow[] } | null> {
    const loc = locateTodo(this.d.dataDir, ws);
    const known = await this.known(ws.id);
    const problem = await this.problemOf(ws, loc, known);
    if (problem) throw new TodoError(refusal(problem, ws.name));
    return loc.file && existsSync(loc.file) ? { loc, file: loc.file, known } : null;
  }

  // ---- reading

  /** Brings every project's cards up to date with its file. A file that can't be read never breaks the board. */
  async syncAll(): Promise<void> {
    for (const ws of await this.d.db.listWorkspaces()) await this.sync(ws.id).catch((e) => console.error(`TODO.md of ${ws.name}:`, e instanceof Error ? e.message : e));
  }

  sync(workspaceId: string): Promise<void> {
    return this.locked(workspaceId, async () => { await this.read(workspaceId); });
  }

  /** The file's rows with their ids, after the cards were updated to match. Null without a file. Runs inside the lock. */
  private async read(workspaceId: string): Promise<{ doc: TodoDoc; ids: string[]; loc: TodoLocation } | null> {
    if (this.d.paused?.()) return null;
    const ws = await this.d.db.getWorkspace(workspaceId);
    if (!ws) return null;
    let loc = locateTodo(this.d.dataDir, ws);
    if (linkTodo(loc)) loc = locateTodo(this.d.dataDir, ws);
    this.watch(ws, loc);
    let text = loc.file ? readFileSync(loc.file, 'utf8') : '';
    const seen = this.seenOf(workspaceId);
    const known = await this.known(workspaceId);
    const here = !!text.trim() && !await this.problemOf(ws, loc, known);
    // Open boards say so when the file goes, and when it is back.
    if (seen.here !== undefined && seen.here !== here) this.d.bus.emit({ type: 'todo.changed', workspaceId });
    seen.here = here;
    if (!loc.file || !here) return null; // gone, emptied, caught half-saved, or another laptop's: the cards stay as they are
    await this.noteLaptop(workspaceId, loc.place === 'project' ? 'project' : 'app');
    let doc = parseTodo(text);
    let ids = assignIds(doc.rows, known);
    if (loc.place !== 'project' && doc.rows.some((r, i) => r.id !== ids[i])) {
      text = editTodoFile(loc.file, (now) => {
        const d = parseTodo(now);
        return stampIds(d, now === text ? ids : assignIds(d.rows, known));
      });
      doc = parseTodo(text);
      ids = assignIds(doc.rows, known);
    }
    this.remember(workspaceId, doc, ids);
    // A change the cards don't show (a solution, a note) still reaches an open task panel.
    const before = seen.text, after = text.replace(/\s*<!--\s*id:[\w-]+\s*-->/g, '');
    seen.text = after;
    if (await this.apply(workspaceId, doc, ids) || (before !== undefined && before !== after)) this.d.bus.emit({ type: 'todo.changed', workspaceId });
    return { doc, ids, loc };
  }

  /** Makes the cards match the rows. True when something changed. The status a row got in the file never starts agents. */
  private async apply(workspaceId: string, doc: TodoDoc, ids: string[]): Promise<boolean> {
    const { sql } = this.d.db;
    return sql.tx(async () => {
      const cards = new Map((await this.cards(workspaceId)).map((c) => [c.todo_id, c]));
      const ts = new Date().toISOString();
      let changed = false;
      const arrived = new Set<string>(); // task ids new to their column
      const taskIds: string[] = [];
      for (const [i, row] of doc.rows.entries()) {
        const card = cards.get(ids[i]);
        if (!card) {
          const id = randomUUID();
          await sql.run(`INSERT INTO tasks (id, workspace_id, title, description, status, assignee, priority, branch, conversation_id, position, created_at, updated_at, finished_at, todo_id, todo_order)
            VALUES ($1, $2, $3, $4, $5, NULL, 'medium', NULL, NULL, 0, $6, $6, $7, $8, NULL)`,
          [id, workspaceId, row.title, row.details, row.status, ts, row.status === 'done' ? ts : null, ids[i]]);
          arrived.add(id);
          taskIds.push(id);
          changed = true;
          continue;
        }
        taskIds.push(card.id);
        if (card.title === row.title && card.description === row.details && card.status === row.status) continue;
        // An archived card whose item was opened again comes back, without the archived channel.
        const back = card.archived_at !== null && row.status !== 'done';
        await sql.run(`UPDATE tasks SET title = $1, description = $2, status = $3, updated_at = $4,
          finished_at = CASE WHEN $3 <> 'done' THEN NULL WHEN status = 'done' THEN finished_at ELSE $4 END
          ${back ? ', archived_at = NULL, conversation_id = NULL, branch = NULL' : ''} WHERE id = $5`, [row.title, row.details, row.status, ts, card.id]);
        if (card.status !== row.status || back) arrived.add(card.id);
        changed = true;
      }
      const inFile = new Set(ids);
      for (const card of cards.values()) {
        if (inFile.has(card.todo_id)) continue;
        // The row is gone. A card with work of its own stays, no longer in the TODO.
        if (card.conversation_id || card.pr_url) await sql.run('UPDATE tasks SET todo_id = NULL, todo_order = NULL WHERE id = $1', [card.id]);
        else await sql.run('DELETE FROM tasks WHERE id = $1', [card.id]);
        changed = true;
      }
      return await this.arrange(workspaceId, doc, taskIds, arrived) || changed;
    });
  }

  /** Puts cards in the file's order: new ones after the row before them, all of them when the file was reordered. Cards
   *  dragged on the board otherwise keep their place. */
  private async arrange(workspaceId: string, doc: TodoDoc, taskIds: string[], arrived: Set<string>): Promise<boolean> {
    const { sql } = this.d.db;
    const all = await sql.many<{ id: string; status: TaskStatus; position: number; todo_order: number | null }>(
      'SELECT id, status, position, todo_order FROM tasks WHERE workspace_id = $1 AND archived_at IS NULL ORDER BY position, created_at', [workspaceId]);
    const orderOf = new Map(all.map((t) => [t.id, t.todo_order]));
    const before = taskIds.map((id) => orderOf.get(id)).filter((o): o is number => typeof o === 'number');
    const reordered = before.some((o, i) => i > 0 && o < before[i - 1]);
    const place = new Map(taskIds.map((id, i) => [id, i]));
    for (const status of new Set(doc.rows.map((r) => r.status))) {
      const column = all.filter((t) => t.status === status);
      const rows = column.filter((t) => place.has(t.id)).sort((a, b) => place.get(a.id)! - place.get(b.id)!);
      if (!reordered && !rows.some((t) => arrived.has(t.id))) continue;
      const list = column.filter((t) => !arrived.has(t.id));
      if (reordered) {
        const queue = rows.filter((t) => !arrived.has(t.id));
        list.forEach((t, i) => { if (place.has(t.id)) list[i] = queue.shift()!; });
      }
      for (const [i, t] of rows.entries()) {
        if (!arrived.has(t.id)) continue;
        const prev = i > 0 ? list.indexOf(rows[i - 1]) : -1;
        const next = rows.slice(i + 1).find((x) => !arrived.has(x.id));
        list.splice(prev >= 0 ? prev + 1 : next ? list.indexOf(next) : list.length, 0, t);
      }
      const firstNew = list.findIndex((t) => arrived.has(t.id));
      const tail = !reordered && list.slice(firstNew).every((t) => arrived.has(t.id));
      const base = tail ? list[firstNew - 1]?.position ?? 0 : 0;
      const positions = Object.fromEntries((tail ? list.slice(firstNew) : list).map((t, i) => [t.id, base + i + 1]));
      await sql.run('UPDATE tasks SET position = v.value::float8 FROM jsonb_each_text($1::jsonb) AS v WHERE tasks.id = v.key', [JSON.stringify(positions)]);
    }
    if (taskIds.some((id, i) => orderOf.get(id) !== i)) {
      await sql.run('UPDATE tasks SET todo_order = v.value::int FROM jsonb_each_text($1::jsonb) AS v WHERE tasks.id = v.key AND todo_order IS DISTINCT FROM v.value::int',
        [JSON.stringify(Object.fromEntries(taskIds.map((id, i) => [id, i])))]);
    }
    return reordered;
  }

  /** Watches the folders, not the file: Claude Code saves by putting a new file in its place. */
  private watch(ws: Workspace, loc: TodoLocation): void {
    const dirs = new Set([loc.inProject && dirname(loc.inProject), loc.file && dirname(loc.file)].filter((d): d is string => !!d));
    for (const dir of dirs) {
      const key = `${ws.id}:${dir}`;
      if (this.watchers.has(key) || !existsSync(dir)) continue;
      try {
        const w = watch(dir, { persistent: false }, (_event, name) => { if (name === TODO_FILE) this.soon(ws.id); });
        w.on('error', () => { w.close(); this.watchers.delete(key); });
        this.watchers.set(key, w);
      } catch (e) { console.error(`cannot watch ${dir}:`, e instanceof Error ? e.message : e); }
    }
  }

  private soon(workspaceId: string): void {
    clearTimeout(this.timers.get(workspaceId));
    this.timers.set(workspaceId, setTimeout(() => {
      this.timers.delete(workspaceId);
      this.sync(workspaceId).catch((e) => console.error('TODO.md:', e instanceof Error ? e.message : e));
    }, 150).unref());
  }

  close(): void {
    for (const w of this.watchers.values()) w.close();
    for (const t of this.timers.values()) clearTimeout(t);
    this.watchers.clear(); this.timers.clear();
  }

  // ---- a card's row (TaskStore calls these before it saves)

  /** Rewrites the card's row. `base` is the text the user started from; without it, what the card has. Refused, with the
   *  text as it is now, when the same part of the row was changed in the file since. */
  async write(task: Task, patch: Partial<TaskFields>, base: TaskBase = {}): Promise<Partial<TaskFields>> {
    return this.locked(task.workspaceId, async () => {
      const ws = await this.workspace(task.workspaceId);
      const at = await this.fileOf(ws);
      if (!at) throw new TodoError(refusal({ kind: 'missing' }, ws.name));
      let index = -1;
      try {
        const text = editTodoFile(at.file, (now) => {
          const doc = parseTodo(now);
          const ids = assignIds(doc.rows, at.known);
          index = ids.indexOf(task.todoId!);
          const row = doc.rows[index];
          if (!row) throw new TodoError(`"${task.title}" is no longer in TODO.md, so nothing was saved.`);
          const from = { title: base.title ?? task.title, description: base.description ?? task.description };
          const clash = (patch.title !== undefined && row.title !== from.title && row.title !== patch.title)
            || (patch.description !== undefined && row.details !== from.description && row.details !== patch.description)
            || (patch.status !== undefined && row.status !== task.status && row.status !== patch.status);
          if (clash) throw new TodoError(`"${task.title}" was changed in TODO.md since you opened it, so nothing was saved.`, { title: row.title, description: row.details });
          return editRow(doc, index, { status: patch.status, title: patch.title, details: patch.description, id: ids[index] });
        });
        const doc = parseTodo(text);
        const row = doc.rows[index];
        this.seenOf(ws.id).lines.set(task.todoId!, rowText(doc, index));
        // What the row says once it is read back, so the card and the file are the same right away.
        return { ...patch, ...(patch.title !== undefined ? { title: row.title } : {}), ...(patch.description !== undefined ? { description: row.details } : {}) };
      } catch (e) {
        if (e instanceof TodoError) this.soon(task.workspaceId);
        throw e;
      }
    });
  }

  /** Takes the card's row out of the file. The notes it links to stay. Refused when the row holds text the board hasn't
   *  shown yet. */
  async remove(task: Task): Promise<void> {
    await this.locked(task.workspaceId, async () => {
      const ws = await this.workspace(task.workspaceId);
      const at = await this.fileOf(ws);
      if (!at) return;
      const { lines } = this.seenOf(ws.id);
      editTodoFile(at.file, (now) => {
        const doc = parseTodo(now);
        const i = assignIds(doc.rows, at.known).indexOf(task.todoId!);
        if (i < 0) return now;
        const last = lines.get(task.todoId!);
        const same = last === undefined ? doc.rows[i].title === task.title && doc.rows[i].details === task.description : last === rowText(doc, i);
        if (!same) {
          this.soon(ws.id);
          throw new TodoError(`"${task.title}" was changed in TODO.md a moment ago, so it was not deleted. Look at the new text first.`);
        }
        return removeRow(doc, i);
      });
    });
  }

  /** Cards can only let go of a file that is gone everywhere: with a copy in the other laptop's project folder, its rows
   *  would come back there as a second set of cards. */
  private async canDetach(workspaceId: string): Promise<boolean> {
    const { mine, others } = await this.laptops();
    return !others.some((l) => l.files[workspaceId] === 'project' || (l.files[workspaceId] && !mine.files[workspaceId]));
  }

  /** The user's way out when the file is really gone: its cards stay on the board as cards of their own. */
  async detach(workspaceId: string): Promise<void> {
    await this.locked(workspaceId, async () => {
      const ws = await this.workspace(workspaceId);
      const loc = locateTodo(this.d.dataDir, ws);
      if (loc.file) throw new TodoError('TODO.md is there again, so its cards stay with it.');
      if (!await this.canDetach(ws.id)) throw new TodoError(`${ws.name}'s TODO.md is still on your other laptop, so its cards stay with it.`);
      await this.noteLaptop(ws.id, null);
      await this.d.db.sql.run('UPDATE tasks SET todo_id = NULL, todo_order = NULL WHERE workspace_id = $1', [workspaceId]);
    });
    this.d.bus.emit({ type: 'todo.changed', workspaceId });
  }

  // ---- the list

  /** Adds an item to a project's TODO and returns its card. The entry point for "Add to TODO" (stage 52's card), the
   *  Manager and the board. A project without a TODO.md gets one in the app's data, with the link in its folder. */
  async addItem(workspaceId: string, item: NewRow): Promise<Task> {
    if (!item.title.trim()) throw new TodoError('An item needs a title.');
    return this.locked(workspaceId, async () => {
      const ws = await this.workspace(workspaceId);
      const at = await this.fileOf(ws);
      let id = '';
      editTodoFile(at?.file ?? join(todoDir(this.d.dataDir, ws), TODO_FILE), (now) => {
        const doc = parseTodo(now);
        id = newRowId(new Set([...(at?.known ?? []).map((k) => k.id), ...doc.rows.flatMap((r) => (r.id ? [r.id] : []))]));
        return addRow(doc, item, id);
      }, { create: !at });
      await this.read(workspaceId);
      const found = await this.d.db.sql.one<{ id: string }>('SELECT id FROM tasks WHERE workspace_id = $1 AND todo_id = $2', [workspaceId, id]);
      const task = found && await this.d.tasks.get(found.id);
      if (!task) throw new TodoError('The item was added to TODO.md, but its card could not be read back.');
      return task;
    });
  }

  /** The Manager's change to one item, by its id. A solution that is recorded was approved by the user: it is only
   *  replaced or emptied with `replacesSolution`, and then it moves to the details. */
  async updateItem(workspaceId: string, id: string, { replacesSolution, ...patch }: { title?: string; details?: string; status?: TaskStatus; solution?: string; replacesSolution?: boolean }): Promise<Task> {
    return this.locked(workspaceId, async () => {
      const { loc } = await this.required(workspaceId);
      const known = await this.known(workspaceId);
      const { told } = this.seenOf(workspaceId);
      const rewrites = patch.title !== undefined || patch.details !== undefined || patch.solution !== undefined;
      const text = editTodoFile(loc.file!, (now) => {
        const doc = parseTodo(now);
        const i = assignIds(doc.rows, known).indexOf(id);
        if (i < 0) throw new TodoError(`There is no item ${id} in TODO.md.`);
        const row = doc.rows[i];
        const last = told.get(id);
        if (rewrites && last !== undefined && last !== rowText(doc, i)) {
          told.set(id, rowText(doc, i));
          throw new TodoError(`"${row.title}" was changed in TODO.md since you read it, so nothing was saved. It is now: ${rowText(doc, i)}\nMake your change on that text.`);
        }
        let details = patch.details === undefined ? undefined : keepLinks(row.details, patch.details, titleOf(row.raw));
        if (patch.solution !== undefined && row.solution && !patch.solution.includes(row.solution)) {
          if (!replacesSolution) throw new TodoError(`"${row.title}" has a solution the user approved, so nothing was saved: ${row.solution}\nLeave solution out to keep it. Only when the user replaced or withdrew it, pass replacesSolution: true.`);
          details = [details ?? row.details, `Earlier solution: ${row.solution}`].filter(Boolean).join('\n');
        }
        return editRow(doc, i, { ...patch, ...(details !== undefined ? { details } : {}), id });
      });
      const after = parseTodo(text);
      const at = after.rows.findIndex((r) => r.id === id);
      if (at >= 0) told.set(id, rowText(after, at));
      await this.read(workspaceId);
      const found = await this.d.db.sql.one<{ id: string }>('SELECT id FROM tasks WHERE workspace_id = $1 AND todo_id = $2', [workspaceId, id]);
      return (await this.d.tasks.get(found!.id))!;
    });
  }

  private async required(workspaceId: string) {
    await this.fileOf(await this.workspace(workspaceId));
    const got = await this.read(workspaceId);
    if (!got) throw new TodoError('This project has no TODO.md yet.');
    return got;
  }

  /** The open items in the file's order, each with all the file says about it (stage 54). `stamp` writes the rows' fixed ids
   *  into the file first, so an item stays the same one however its text changes. `started`: the ones in progress too. */
  async openItems(workspaceId: string, opts: { stamp?: boolean; started?: boolean } = {}): Promise<{ id: string; title: string; text: string }[]> {
    return this.locked(workspaceId, async () => {
      let { doc, ids, loc } = await this.required(workspaceId);
      if (opts.stamp && doc.rows.some((r, i) => r.id !== ids[i])) {
        const known = await this.known(workspaceId);
        editTodoFile(loc.file!, (now) => { const d = parseTodo(now); return stampIds(d, assignIds(d.rows, known)); });
        ({ doc, ids, loc } = await this.required(workspaceId));
      }
      return doc.rows.flatMap((row, i) => (row.status !== 'backlog' && !(opts.started && row.status === 'in_progress') ? [] : [{
        id: ids[i], title: row.title,
        text: [row.details, ...(row.solution ? [`Approved solution: ${row.solution}`] : []),
          ...linkedNotes(doc, row).map((n) => `From TODO.md, "${n.heading}":\n${n.text.slice(0, 6000)}`)].filter((s) => s.trim()).join('\n\n'),
      }]));
    });
  }

  /** The items as the Manager reads them, or one section's text. */
  async describe(workspaceId: string, opts: { all?: boolean; section?: string } = {}): Promise<string> {
    return this.locked(workspaceId, async () => {
      const ws = await this.workspace(workspaceId);
      await this.fileOf(ws);
      const got = await this.read(workspaceId);
      if (!got) return `${ws.name} has no TODO.md yet. add_to_todo starts one.`;
      const { doc, ids } = got;
      this.seenOf(workspaceId).told = new Map(doc.rows.map((r, i) => [ids[i], rowText(doc, i)]));
      if (opts.section) {
        const at = doc.headings.findIndex((h) => h.text.toLowerCase().includes(opts.section!.toLowerCase()) || h.slug === opts.section!.replace(/^#/, ''));
        if (at < 0) throw new TodoError(`There is no section "${opts.section}" in TODO.md.`);
        const h = doc.headings[at];
        const end = doc.headings.slice(at + 1).find((x) => x.level <= h.level)?.start ?? doc.text.length;
        return doc.text.slice(h.start, end).slice(0, 40_000);
      }
      const out: string[] = [];
      let section: string | null | undefined;
      doc.rows.forEach((r, i) => {
        if (r.status === 'done' && !opts.all) return;
        if (r.section !== section) { section = r.section; out.push(`## ${section ?? '(no section)'}`); }
        out.push(`- [${ids[i]}] ${r.rawStatus || todoWord(r.status)}: ${r.raw}${r.solution ? ` · Solution: ${r.solution.replace(/\n/g, ' ')}` : ''}`);
      });
      const done = doc.rows.filter((r) => r.status === 'done').length;
      const boxes = checklists(doc).map((h) => h.text);
      return [`TODO.md of ${ws.name}: ${countOpen(doc)} open, ${doc.rows.length} items.`, ...out, ...(done && !opts.all ? [`(${done} done, not listed)`] : []),
        ...(boxes.length ? [`Sections with checkboxes, not in the table yet: ${boxes.join('; ')}`] : [])].join('\n').slice(0, 80_000);
    });
  }

  /** What the file says about a card beyond its title and details: for its panel and for the agents who build it. */
  async detail(task: Task): Promise<TodoDetail | null> {
    if (!task.todoId) return null;
    return this.locked(task.workspaceId, async () => {
      const got = await this.read(task.workspaceId);
      const i = got ? got.ids.indexOf(task.todoId!) : -1;
      if (!got || i < 0) return null;
      const row = got.doc.rows[i];
      return { section: row.section, solution: row.solution, notes: linkedNotes(got.doc, row), row: rowText(got.doc, i) };
    });
  }

  /** The clean-up the Manager worked out. The file as it was is kept in the backups first. */
  async cleanUp(workspaceId: string, change: TodoCleanup): Promise<{ before: number; after: number }> {
    return this.locked(workspaceId, async () => {
      const ws = await this.workspace(workspaceId);
      const { doc, loc } = await this.required(workspaceId);
      const known = await this.known(workspaceId);
      backupTodo(this.d.dataDir, ws, doc.text, 'before-clean-up');
      const text = editTodoFile(loc.file!, (now) => {
        const d = parseTodo(now);
        return cleanUp(stampIds(d, assignIds(d.rows, known)), change);
      });
      // The Manager wrote the merged items itself, so it knows them as they are now.
      const after = parseTodo(text);
      const { told } = this.seenOf(workspaceId);
      for (const m of change.merge ?? []) { const i = after.rows.findIndex((r) => r.id === m.items[0]); if (i >= 0) told.set(m.items[0], rowText(after, i)); }
      await this.read(workspaceId);
      return { before: countOpen(doc), after: countOpen(after) };
    });
  }

  // ---- the offers

  private async prefs(): Promise<Record<string, Prefs>> {
    try { return JSON.parse(await this.d.db.getSetting('todo_prefs') ?? '{}') as Record<string, Prefs>; } catch { return {}; }
  }

  async setPrefs(workspaceId: string, patch: Prefs): Promise<void> {
    const all = await this.prefs();
    await this.d.db.setSetting('todo_prefs', JSON.stringify({ ...all, [workspaceId]: { ...all[workspaceId], ...patch } }));
    this.d.bus.emit({ type: 'todo.changed', workspaceId });
  }

  async hideElsewhere(workspaceId: string): Promise<void> {
    const hidden = (await this.prefs())[workspaceId]?.elsewhereHidden ?? [];
    await this.setPrefs(workspaceId, { elsewhereHidden: [...new Set([...hidden, this.d.db.machineId])] });
  }

  /** The user started the TODO (stage 54): a clean-up may be suggested again. */
  started(workspaceId: string): Promise<void> { return this.setPrefs(workspaceId, { cleanupHidden: false }); }

  async info(ws: Workspace, prefs?: Prefs): Promise<TodoInfo | null> {
    const loc = locateTodo(this.d.dataDir, ws);
    const known = await this.known(ws.id);
    const problem = await this.problemOf(ws, loc, known);
    if (problem && problem.kind !== 'empty') {
      // Where it should be, so the user can put it back.
      const dir = todoDir(this.d.dataDir, ws);
      const file = existsSync(dir) || !loc.inProject ? join(dir, TODO_FILE) : loc.inProject;
      return {
        workspaceId: ws.id, place: problem.kind, file, tracked: false, foreign: false, open: 0, total: known.length, suggestMove: false, suggestCleanup: false,
        error: `${whereIs(problem, ws.name)}.`, canDetach: problem.kind === 'missing' && await this.canDetach(ws.id),
        ...(problem.kind === 'elsewhere' ? {
          moved: problem.moved, ownFile: problem.ownFile,
          hidden: !!(prefs ?? (await this.prefs())[ws.id])?.elsewhereHidden?.includes(this.d.db.machineId),
        } : {}),
      };
    }
    if (!loc.file) return null;
    const p = prefs ?? (await this.prefs())[ws.id] ?? {};
    const base = { workspaceId: ws.id, place: loc.place === 'project' || loc.place === 'both' ? loc.place : 'app' as const, file: loc.file, tracked: loc.tracked, foreign: loc.foreign };
    try {
      const text = readFileSync(loc.file, 'utf8');
      const doc = parseTodo(text);
      if (problem) return { ...base, open: 0, total: known.length, suggestMove: false, suggestCleanup: false, error: `${whereIs(problem, ws.name)}.` };
      const open = countOpen(doc);
      return {
        ...base, open, total: doc.rows.length, error: null,
        suggestMove: (loc.place === 'project' || loc.place === 'both') && !loc.foreign && !loc.tracked && !p.moveHidden,
        suggestCleanup: open > CLEANUP_OVER && !p.cleanupHidden,
      };
    } catch (e) {
      return { ...base, open: 0, total: 0, suggestMove: false, suggestCleanup: false, error: `TODO.md can't be read: ${e instanceof Error ? e.message : String(e)}` };
    }
  }

  async infos(): Promise<TodoInfo[]> {
    const prefs = await this.prefs();
    const out: TodoInfo[] = [];
    for (const ws of await this.d.db.listWorkspaces()) { const i = await this.info(ws, prefs[ws.id] ?? {}); if (i) out.push(i); }
    return out;
  }

  folderAccess() { return todoAccess(this.d.dataDir, this.access); }

  private accessKey = () => `todo_access_hidden:${this.d.db.machineId}` as const;
  private needsAccess(): boolean { const a = this.folderAccess(); return a.claude === 'missing' || a.codex === 'missing'; }

  /** The folder's access, and whether to ask for it: the checkbox on the move only reaches the laptop it was ticked on. */
  async accessFor(infos: TodoInfo[]) {
    const synced = infos.some((t) => t.place === 'app' && !t.error);
    return { ...this.folderAccess(), suggest: synced && this.needsAccess() && !await this.d.db.getSetting(this.accessKey()) };
  }

  /** The user's answer to that: allow the folder, or don't ask again on this laptop. Returns the settings that couldn't be changed. */
  async answerAccess(allow: boolean): Promise<string[]> {
    if (allow) return allowTodoFolder(this.d.dataDir, this.access);
    await this.d.db.setSetting(this.accessKey(), '1');
    return [];
  }

  /** Moves or merges the project's file into the app's data, on the user's click. `allowAccess`: also let Claude Code and
   *  Codex write there. `problems` are settings that couldn't be changed (the move itself is done). */
  async move(workspaceId: string, opts: { allowAccess?: boolean } = {}): Promise<{ backups: string[]; merged: boolean; problems: string[] }> {
    return this.locked(workspaceId, async () => {
      const ws = await this.workspace(workspaceId);
      // The other laptop's list goes first: moving this one's now would take its place on the board.
      const problem = await this.problemOf(ws, locateTodo(this.d.dataDir, ws), await this.known(workspaceId));
      if (problem?.kind === 'elsewhere') throw new TodoError(refusal(problem, ws.name));
      const moved = moveTodo(this.d.dataDir, ws);
      // An unticked box is an answer too.
      const problems = opts.allowAccess === true || (opts.allowAccess === false && this.needsAccess()) ? await this.answerAccess(opts.allowAccess === true) : [];
      await this.read(workspaceId);
      this.d.bus.emit({ type: 'todo.changed', workspaceId });
      return { ...moved, problems };
    });
  }
}
