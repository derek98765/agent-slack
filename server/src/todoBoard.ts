import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, watch, type FSWatcher } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Task, TaskStatus, TodoDetail, TodoInfo, Workspace } from 'shared';
import type { Db } from './db.ts';
import type { EventBus } from './events.ts';
import type { TaskFields, TaskRows, TaskStore } from './tasks.ts';
import { addRow, assignIds, cleanUp, countOpen, editRow, keepNoteLinks, linkedNotes, newRowId, parseTodo, removeRow, stampIds, todoWord, TodoError, type KnownRow, type NewRow, type TodoCleanup, type TodoDoc } from './todo.ts';
import { accessFiles, allowTodoFolder, backupTodo, editTodoFile, linkTodo, locateTodo, moveTodo, TODO_FILE, todoAccess, todoDir, type AccessFiles, type TodoLocation } from './todoFiles.ts';

/** Above this many open items the Manager offers to clean the TODO up. The app counts, not the model. */
export const CLEANUP_OVER = 10;

/** The user's answers to the offers, per project, in the synced settings. */
interface Prefs { moveHidden?: boolean; cleanupHidden?: boolean }

interface Card { id: string; title: string; description: string; status: TaskStatus; position: number; todo_id: string; todo_order: number | null; archived_at: string | null; conversation_id: string | null; pr_url: string | null }

export interface TodoBoardDeps {
  db: Db;
  bus: EventBus;
  tasks: TaskStore;
  dataDir: string;
  access?: AccessFiles;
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

  private async known(workspaceId: string): Promise<KnownRow[]> {
    return (await this.cards(workspaceId)).map((c) => ({ id: c.todo_id, title: c.title, details: c.description }));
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
    if (!loc.file) return null;
    let text = readFileSync(loc.file, 'utf8');
    if (!text.trim()) return null; // emptied, or caught half-saved: the cards stay until there are rows again
    const known = await this.known(workspaceId);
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
    if (await this.apply(workspaceId, doc, ids)) this.d.bus.emit({ type: 'todo.changed', workspaceId });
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

  /** Rewrites the card's row. Refused when the same part of the row was changed in the file since the board read it. */
  async write(task: Task, patch: Partial<TaskFields>): Promise<Partial<TaskFields>> {
    return this.locked(task.workspaceId, async () => {
      const loc = locateTodo(this.d.dataDir, await this.workspace(task.workspaceId));
      if (!loc.file || !existsSync(loc.file)) return patch;
      const known = await this.known(task.workspaceId);
      let index = -1;
      try {
        const text = editTodoFile(loc.file, (now) => {
          const doc = parseTodo(now);
          const ids = assignIds(doc.rows, known);
          index = ids.indexOf(task.todoId!);
          const row = doc.rows[index];
          if (!row) throw new TodoError(`"${task.title}" is no longer in TODO.md, so nothing was saved. The board now shows the file as it is.`);
          const clash = (patch.title !== undefined && row.title !== task.title && row.title !== patch.title)
            || (patch.description !== undefined && row.details !== task.description && row.details !== patch.description)
            || (patch.status !== undefined && row.status !== task.status && row.status !== patch.status);
          if (clash) throw new TodoError(`"${task.title}" was changed in TODO.md a moment ago, so nothing was saved. The board now shows the new text: make your change again.`);
          return editRow(doc, index, { status: patch.status, title: patch.title, details: patch.description, id: ids[index] });
        });
        const row = parseTodo(text).rows[index];
        // What the row says once it is read back, so the card and the file are the same right away.
        return { ...patch, ...(patch.title !== undefined ? { title: row.title } : {}), ...(patch.description !== undefined ? { description: row.details } : {}) };
      } catch (e) {
        if (e instanceof TodoError) this.soon(task.workspaceId);
        throw e;
      }
    });
  }

  /** Takes the card's row out of the file. The notes it links to stay. */
  async remove(task: Task): Promise<void> {
    await this.locked(task.workspaceId, async () => {
      const loc = locateTodo(this.d.dataDir, await this.workspace(task.workspaceId));
      if (!loc.file || !existsSync(loc.file)) return;
      const known = await this.known(task.workspaceId);
      editTodoFile(loc.file, (now) => {
        const doc = parseTodo(now);
        const i = assignIds(doc.rows, known).indexOf(task.todoId!);
        return i < 0 ? now : removeRow(doc, i);
      });
    });
  }

  // ---- the list

  /** Adds an item to a project's TODO and returns its card. The entry point for "Add to TODO" (stage 52's card), the
   *  Manager and the board. A project without a TODO.md gets one in the app's data, with the link in its folder. */
  async addItem(workspaceId: string, item: NewRow): Promise<Task> {
    if (!item.title.trim()) throw new TodoError('An item needs a title.');
    return this.locked(workspaceId, async () => {
      const ws = await this.workspace(workspaceId);
      const loc = locateTodo(this.d.dataDir, ws);
      const file = loc.file ?? join(todoDir(this.d.dataDir, ws), TODO_FILE);
      const known = await this.known(workspaceId);
      let id = '';
      editTodoFile(file, (now) => {
        const doc = parseTodo(now);
        id = newRowId(new Set([...known.map((k) => k.id), ...doc.rows.flatMap((r) => (r.id ? [r.id] : []))]));
        return addRow(doc, item, id);
      });
      await this.read(workspaceId);
      const found = await this.d.db.sql.one<{ id: string }>('SELECT id FROM tasks WHERE workspace_id = $1 AND todo_id = $2', [workspaceId, id]);
      const task = found && await this.d.tasks.get(found.id);
      if (!task) throw new TodoError('The item was added to TODO.md, but its card could not be read back.');
      return task;
    });
  }

  /** The Manager's change to one item, by its id. */
  async updateItem(workspaceId: string, id: string, patch: { title?: string; details?: string; status?: TaskStatus; solution?: string }): Promise<Task> {
    return this.locked(workspaceId, async () => {
      const { loc } = await this.required(workspaceId);
      const known = await this.known(workspaceId);
      editTodoFile(loc.file!, (now) => {
        const doc = parseTodo(now);
        const i = assignIds(doc.rows, known).indexOf(id);
        if (i < 0) throw new TodoError(`There is no item ${id} in TODO.md.`);
        return editRow(doc, i, { ...patch, ...(patch.details !== undefined ? { details: keepNoteLinks([doc.rows[i]], patch.details) } : {}), id });
      });
      await this.read(workspaceId);
      const found = await this.d.db.sql.one<{ id: string }>('SELECT id FROM tasks WHERE workspace_id = $1 AND todo_id = $2', [workspaceId, id]);
      return (await this.d.tasks.get(found!.id))!;
    });
  }

  private async required(workspaceId: string) {
    await this.workspace(workspaceId);
    const got = await this.read(workspaceId);
    if (!got) throw new TodoError('This project has no TODO.md yet.');
    return got;
  }

  /** The items as the Manager reads them, or one section's text. */
  async describe(workspaceId: string, opts: { all?: boolean; section?: string } = {}): Promise<string> {
    return this.locked(workspaceId, async () => {
      const ws = await this.workspace(workspaceId);
      const got = await this.read(workspaceId);
      if (!got) return `${ws.name} has no TODO.md yet. add_to_todo starts one.`;
      const { doc, ids } = got;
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
      const boxes = doc.headings.filter((h, i) => /^[-*+] \[[ xX]\] /m.test(doc.text.slice(h.bodyStart, doc.headings[i + 1]?.start ?? doc.text.length))).map((h) => h.text);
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
      return { section: row.section, solution: row.solution, notes: linkedNotes(got.doc, row) };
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
      await this.read(workspaceId);
      return { before: countOpen(doc), after: countOpen(parseTodo(text)) };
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

  /** The user started the TODO (stage 54): a clean-up may be suggested again. */
  started(workspaceId: string): Promise<void> { return this.setPrefs(workspaceId, { cleanupHidden: false }); }

  async info(ws: Workspace, prefs?: Prefs): Promise<TodoInfo | null> {
    const loc = locateTodo(this.d.dataDir, ws);
    if (!loc.file) return null;
    const p = prefs ?? (await this.prefs())[ws.id] ?? {};
    const base = { workspaceId: ws.id, place: loc.place === 'project' || loc.place === 'both' ? loc.place : 'app' as const, file: loc.file, tracked: loc.tracked, foreign: loc.foreign };
    try {
      const doc = parseTodo(readFileSync(loc.file, 'utf8'));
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

  /** Moves or merges the project's file into the app's data, on the user's click. `allowAccess`: also let Claude Code and
   *  Codex write there. `problems` are settings that couldn't be changed (the move itself is done). */
  async move(workspaceId: string, opts: { allowAccess?: boolean } = {}): Promise<{ backups: string[]; merged: boolean; problems: string[] }> {
    return this.locked(workspaceId, async () => {
      const moved = moveTodo(this.d.dataDir, await this.workspace(workspaceId));
      const problems = opts.allowAccess ? allowTodoFolder(this.d.dataDir, this.access) : [];
      await this.read(workspaceId);
      this.d.bus.emit({ type: 'todo.changed', workspaceId });
      return { ...moved, problems };
    });
  }
}
