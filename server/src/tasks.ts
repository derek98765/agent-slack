import { randomUUID } from 'node:crypto';
import { positionAt, TASK_PRIORITIES, TASK_STATUSES, type Task, type TaskChannelInfo, type TaskPriority, type TaskStatus } from 'shared';
import type { Sql } from './pg.ts';

/** Tasks with their linked channel's members and spend, in one query. `channel_exists` is null when the channel is gone. */
const TASKS = `SELECT t.*, c.id AS channel_exists,
    (SELECT string_agg(m.agent_id, ',') FROM conversation_members m WHERE m.conversation_id = t.conversation_id) AS member_ids,
    (SELECT COALESCE(SUM(cost_usd), 0) FROM messages x WHERE x.conversation_id = t.conversation_id) AS channel_cost
  FROM tasks t LEFT JOIN conversations c ON c.id = t.conversation_id`;

type TaskRow = {
  id: string; workspace_id: string; title: string; description: string; status: TaskStatus; assignee: string | null;
  priority: TaskPriority; branch: string | null; conversation_id: string | null; position: number; created_at: string; updated_at: string;
  pr_url: string | null; last_report: string | null; start_error: string | null; archived_at: string | null;
  channel_exists: string | null; member_ids: string | null; channel_cost: number; todo_id: string | null;
};

export const isTaskStatus = (v: unknown): v is TaskStatus => TASK_STATUSES.some((s) => s.id === v);
export const isTaskPriority = (v: unknown): v is TaskPriority => TASK_PRIORITIES.some((p) => p.id === v);

export interface TaskFields {
  title: string; description: string; status: TaskStatus; assignee: string | null; priority: TaskPriority;
  branch: string | null; conversationId: string | null;
}

/** The text a form started from, so a save can tell when someone else changed it meanwhile. */
export interface TaskBase { title?: string; description?: string }

/** Set by the app, never by the task form. */
export interface TaskMeta { prUrl: string | null; lastReport: string | null; startError: string | null }

/** The rows of TODO.md behind the cards that have one (todoBoard.ts). Called before a card is saved: when the file
 *  can't be changed, it throws and the card stays as it was. */
export interface TaskRows {
  write(task: Task, patch: Partial<TaskFields>, base?: TaskBase): Promise<Partial<TaskFields>>;
  remove(task: Task): Promise<void>;
}

/** The task board: one table in the app database, per workspace. */
export class TaskStore {
  rows: TaskRows | null = null;

  constructor(private readonly sql: Sql) {}

  private fromRow = (r: TaskRow): Task => {
    const channel: TaskChannelInfo | null = r.conversation_id && r.channel_exists
      ? { memberIds: r.member_ids ? r.member_ids.split(',') : [], costUsd: r.channel_cost }
      : null;
    return {
      id: r.id, workspaceId: r.workspace_id, title: r.title, description: r.description, status: r.status, assignee: r.assignee,
      priority: r.priority, branch: r.branch, conversationId: r.conversation_id, position: r.position,
      prUrl: r.pr_url, lastReport: r.last_report, startError: r.start_error, archivedAt: r.archived_at ?? null, channel, todoId: r.todo_id ?? null,
      createdAt: r.created_at, updatedAt: r.updated_at,
    };
  };

  private async many(where: string, params: (string | null)[]): Promise<Task[]> {
    return (await this.sql.many<TaskRow>(`${TASKS} ${where}`, params)).map(this.fromRow);
  }

  async get(id: string): Promise<Task | null> {
    return (await this.many('WHERE t.id = $1', [id]))[0] ?? null;
  }

  /** The board: the workspace's tasks that aren't archived. */
  list(workspaceId: string): Promise<Task[]> {
    return this.many('WHERE t.workspace_id = $1 AND t.archived_at IS NULL ORDER BY t.status, t.position', [workspaceId]);
  }

  /** Every workspace's tasks that aren't archived, done ones too (the Tasks page, stage 47). */
  listAll(): Promise<Task[]> {
    return this.many('WHERE t.archived_at IS NULL ORDER BY t.status, t.position, t.created_at', []);
  }

  /** The workspace's archived tasks, newest archive first (the Archived list). */
  listArchived(workspaceId: string): Promise<Task[]> {
    return this.many('WHERE t.workspace_id = $1 AND t.archived_at IS NOT NULL ORDER BY t.archived_at DESC', [workspaceId]);
  }

  /** Archives (an ISO time) or unarchives (null) the card. It keeps its column and place for when it comes back. */
  async setArchived(id: string, archivedAt: string | null): Promise<Task | null> {
    await this.sql.run('UPDATE tasks SET archived_at = $1, updated_at = $2 WHERE id = $3', [archivedAt, new Date().toISOString(), id]);
    return this.get(id);
  }

  /** The task whose channel this is, if any. */
  async forConversation(conversationId: string): Promise<Task | null> {
    return (await this.many('WHERE t.conversation_id = $1 LIMIT 1', [conversationId]))[0] ?? null;
  }

  /** Every task an agent works on, in any workspace, most recently changed first: it is in the task's channel (the
   *  channel's members are the assignees since stage 39), or the card was assigned to it before that. */
  listAssignedTo(agentId: string): Promise<Task[]> {
    return this.many(`WHERE t.archived_at IS NULL AND (t.assignee = $1
      OR t.conversation_id IN (SELECT conversation_id FROM conversation_members WHERE agent_id = $1)) ORDER BY t.updated_at DESC`, [agentId]);
  }

  /** Sets the app-owned fields without touching the position or the form fields. */
  async setMeta(id: string, patch: Partial<TaskMeta>): Promise<Task | null> {
    const cur = await this.get(id);
    if (!cur) return null;
    const next = { ...cur, ...patch };
    await this.sql.run('UPDATE tasks SET pr_url = $1, last_report = $2, start_error = $3, updated_at = $4 WHERE id = $5',
      [next.prUrl, next.lastReport, next.startError, new Date().toISOString(), id]);
    return this.get(id);
  }

  /** A column of one project's board, or of every project's (null), as the Tasks page shows them together. */
  private async column(workspaceId: string | null, status: TaskStatus, without?: string): Promise<Task[]> {
    return (await (workspaceId ? this.list(workspaceId) : this.listAll())).filter((t) => t.status === status && t.id !== without);
  }

  /** The position for a card placed at `index` in a column. Halving the gap on every insert between two neighbours
   *  would eventually run out of precision, so a column whose gap got too small is renumbered 1, 2, 3… first. */
  private async placeAt(workspaceId: string | null, status: TaskStatus, index: number, without?: string): Promise<number> {
    let col = await this.column(workspaceId, status, without);
    const i = Math.max(0, Math.min(index, col.length));
    const before = col[i - 1]?.position;
    const after = col[i]?.position;
    if (before !== undefined && after !== undefined && after - before < 1e-6) {
      await this.sql.tx(async () => {
        for (const [n, t] of col.entries()) await this.sql.run('UPDATE tasks SET position = $1 WHERE id = $2', [n + 1, t.id]);
      });
      col = await this.column(workspaceId, status, without);
    }
    return positionAt(col, index);
  }

  /** New tasks go to the bottom of their column unless an index is given. */
  async create(workspaceId: string, f: TaskFields, index?: number): Promise<Task> {
    const id = randomUUID();
    const position = await this.placeAt(workspaceId, f.status, index ?? Infinity);
    const ts = new Date().toISOString();
    await this.sql.run(`INSERT INTO tasks (id, workspace_id, title, description, status, assignee, priority, branch, conversation_id, position, created_at, updated_at, finished_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $11, $12)`,
    [id, workspaceId, f.title, f.description, f.status, f.assignee, f.priority, f.branch, f.conversationId, position, ts, f.status === 'done' ? ts : null]);
    return (await this.get(id))!;
  }

  /** Applies a patch. Moving to Done notes when (`finished_at`), moving out of it forgets that. A status change without an index lands at the bottom of the new column; an index places it there. */
  async update(id: string, patch: Partial<TaskFields>, index?: number, acrossProjects = false, base?: TaskBase): Promise<Task | null> {
    const cur = await this.get(id);
    if (!cur) return null;
    // A card from TODO.md: the row is the real item, so it is rewritten first.
    const rowPatch = Object.fromEntries((['title', 'description', 'status'] as const).filter((k) => patch[k] !== undefined && patch[k] !== cur[k]).map((k) => [k, patch[k]]));
    if (cur.todoId && this.rows && Object.keys(rowPatch).length) patch = { ...patch, ...await this.rows.write(cur, rowPatch, base) };
    const next = { ...cur, ...patch };
    let position = cur.position;
    if (index !== undefined) position = await this.placeAt(acrossProjects ? null : cur.workspaceId, next.status, index, id);
    else if (next.status !== cur.status) position = await this.placeAt(cur.workspaceId, next.status, Infinity, id);
    await this.sql.run(`UPDATE tasks SET title = $1, description = $2, status = $3, assignee = $4, priority = $5, branch = $6, conversation_id = $7,
      position = $8, updated_at = $9,
      finished_at = CASE WHEN $3 <> 'done' THEN NULL WHEN status = 'done' THEN finished_at ELSE $9 END WHERE id = $10`,
    [next.title, next.description, next.status, next.assignee, next.priority, next.branch, next.conversationId, position, new Date().toISOString(), id]);
    return this.get(id);
  }

  async delete(id: string): Promise<void> {
    const cur = this.rows ? await this.get(id) : null;
    if (cur?.todoId) await this.rows!.remove(cur);
    await this.sql.run('DELETE FROM tasks WHERE id = $1', [id]);
  }

  async deleteForWorkspace(workspaceId: string): Promise<void> {
    await this.sql.run('DELETE FROM tasks WHERE workspace_id = $1', [workspaceId]);
  }

  /** Clears the assignee on every task of a deleted agent. Returns the tasks that changed. */
  async unassign(agentId: string): Promise<Task[]> {
    const ids = (await this.sql.many<{ id: string }>('SELECT id FROM tasks WHERE assignee = $1', [agentId])).map((r) => r.id);
    const out: Task[] = [];
    for (const id of ids) out.push((await this.update(id, { assignee: null }))!);
    return out;
  }

  /** Drops the link to a deleted conversation. */
  async unlinkConversation(conversationId: string): Promise<Task[]> {
    const ids = (await this.sql.many<{ id: string }>('SELECT id FROM tasks WHERE conversation_id = $1', [conversationId])).map((r) => r.id);
    const out: Task[] = [];
    for (const id of ids) out.push((await this.update(id, { conversationId: null }))!);
    return out;
  }
}
