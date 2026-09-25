import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { positionAt, TASK_PRIORITIES, TASK_STATUSES, type Task, type TaskChannelInfo, type TaskPriority, type TaskStatus } from 'shared';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL, assignee TEXT, priority TEXT NOT NULL, branch TEXT, conversation_id TEXT,
  position REAL NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS tasks_ws ON tasks(workspace_id, status, position);
`;

/** Stage 16 columns, added to boards made before them. */
const COLUMNS: { column: string; ddl: string }[] = [
  { column: 'pr_url', ddl: 'TEXT' },
  { column: 'last_report', ddl: 'TEXT' },
  { column: 'start_error', ddl: 'TEXT' },
];

/** Creates the tasks table and adds missing columns. Safe on every boot; the Db calls it so conversations can look up
 *  their task. */
export function ensureTaskSchema(sql: Database.Database): void {
  sql.exec(SCHEMA);
  const have = new Set((sql.prepare('PRAGMA table_info(tasks)').all() as { name: string }[]).map((c) => c.name));
  for (const c of COLUMNS) if (!have.has(c.column)) sql.exec(`ALTER TABLE tasks ADD COLUMN ${c.column} ${c.ddl}`);
}

type TaskRow = {
  id: string; workspace_id: string; title: string; description: string; status: TaskStatus; assignee: string | null;
  priority: TaskPriority; branch: string | null; conversation_id: string | null; position: number; created_at: string; updated_at: string;
  pr_url: string | null; last_report: string | null; start_error: string | null;
};

export const isTaskStatus = (v: unknown): v is TaskStatus => TASK_STATUSES.some((s) => s.id === v);
export const isTaskPriority = (v: unknown): v is TaskPriority => TASK_PRIORITIES.some((p) => p.id === v);

export interface TaskFields {
  title: string; description: string; status: TaskStatus; assignee: string | null; priority: TaskPriority;
  branch: string | null; conversationId: string | null;
}

/** Set by the app, never by the task form. */
export interface TaskMeta { prUrl: string | null; lastReport: string | null; startError: string | null }

/** The task board: one table in the app database, per workspace. */
export class TaskStore {
  constructor(private readonly sql: Database.Database) {
    ensureTaskSchema(sql);
  }

  /** The linked channel's members and spend, or null when there is no channel (or it was deleted). */
  private channelInfo(conversationId: string | null): TaskChannelInfo | null {
    if (!conversationId) return null;
    if (!this.sql.prepare('SELECT 1 FROM conversations WHERE id = ?').get(conversationId)) return null;
    const memberIds = (this.sql.prepare('SELECT agent_id AS id FROM conversation_members WHERE conversation_id = ?').all(conversationId) as { id: string }[]).map((r) => r.id);
    const { c } = this.sql.prepare('SELECT COALESCE(SUM(cost_usd), 0) AS c FROM messages WHERE conversation_id = ?').get(conversationId) as { c: number };
    return { memberIds, costUsd: c };
  }

  private fromRow = (r: TaskRow): Task => ({
    id: r.id, workspaceId: r.workspace_id, title: r.title, description: r.description, status: r.status, assignee: r.assignee,
    priority: r.priority, branch: r.branch, conversationId: r.conversation_id, position: r.position,
    prUrl: r.pr_url, lastReport: r.last_report, startError: r.start_error, channel: this.channelInfo(r.conversation_id),
    createdAt: r.created_at, updatedAt: r.updated_at,
  });

  get(id: string): Task | null {
    const r = this.sql.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as TaskRow | undefined;
    return r ? this.fromRow(r) : null;
  }

  list(workspaceId: string): Task[] {
    return (this.sql.prepare('SELECT * FROM tasks WHERE workspace_id = ? ORDER BY status, position').all(workspaceId) as TaskRow[]).map(this.fromRow);
  }

  /** The task whose channel this is, if any. */
  forConversation(conversationId: string): Task | null {
    const r = this.sql.prepare('SELECT * FROM tasks WHERE conversation_id = ? LIMIT 1').get(conversationId) as TaskRow | undefined;
    return r ? this.fromRow(r) : null;
  }

  /** Every task assigned to an agent, in any workspace, most recently changed first. */
  listAssignedTo(agentId: string): Task[] {
    return (this.sql.prepare('SELECT * FROM tasks WHERE assignee = ? ORDER BY updated_at DESC').all(agentId) as TaskRow[]).map(this.fromRow);
  }

  /** Sets the app-owned fields without touching the position or the form fields. */
  setMeta(id: string, patch: Partial<TaskMeta>): Task | null {
    const cur = this.get(id);
    if (!cur) return null;
    const next = { ...cur, ...patch };
    this.sql.prepare('UPDATE tasks SET pr_url = ?, last_report = ?, start_error = ?, updated_at = ? WHERE id = ?')
      .run(next.prUrl, next.lastReport, next.startError, new Date().toISOString(), id);
    return this.get(id);
  }

  private column(workspaceId: string, status: TaskStatus, without?: string): Task[] {
    return this.list(workspaceId).filter((t) => t.status === status && t.id !== without);
  }

  /** The position for a card placed at `index` in a column. Halving the gap on every insert between two neighbours
   *  would eventually run out of precision, so a column whose gap got too small is renumbered 1, 2, 3… first. */
  private placeAt(workspaceId: string, status: TaskStatus, index: number, without?: string): number {
    let col = this.column(workspaceId, status, without);
    const i = Math.max(0, Math.min(index, col.length));
    const before = col[i - 1]?.position;
    const after = col[i]?.position;
    if (before !== undefined && after !== undefined && after - before < 1e-6) {
      const renumber = this.sql.prepare('UPDATE tasks SET position = ? WHERE id = ?');
      this.sql.transaction(() => col.forEach((t, n) => renumber.run(n + 1, t.id)))();
      col = this.column(workspaceId, status, without);
    }
    return positionAt(col, index);
  }

  /** New tasks go to the bottom of their column unless an index is given. */
  create(workspaceId: string, f: TaskFields, index?: number): Task {
    const id = randomUUID();
    const position = this.placeAt(workspaceId, f.status, index ?? Infinity);
    const ts = new Date().toISOString();
    this.sql.prepare(`INSERT INTO tasks (id, workspace_id, title, description, status, assignee, priority, branch, conversation_id, position, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, workspaceId, f.title, f.description, f.status, f.assignee, f.priority, f.branch, f.conversationId, position, ts, ts);
    return this.get(id)!;
  }

  /** Applies a patch. A status change without an index lands at the bottom of the new column; an index places it there. */
  update(id: string, patch: Partial<TaskFields>, index?: number): Task | null {
    const cur = this.get(id);
    if (!cur) return null;
    const next = { ...cur, ...patch };
    let position = cur.position;
    if (index !== undefined) position = this.placeAt(cur.workspaceId, next.status, index, id);
    else if (next.status !== cur.status) position = this.placeAt(cur.workspaceId, next.status, Infinity, id);
    this.sql.prepare(`UPDATE tasks SET title = ?, description = ?, status = ?, assignee = ?, priority = ?, branch = ?, conversation_id = ?,
      position = ?, updated_at = ? WHERE id = ?`)
      .run(next.title, next.description, next.status, next.assignee, next.priority, next.branch, next.conversationId, position, new Date().toISOString(), id);
    return this.get(id);
  }

  delete(id: string): void {
    this.sql.prepare('DELETE FROM tasks WHERE id = ?').run(id);
  }

  deleteForWorkspace(workspaceId: string): void {
    this.sql.prepare('DELETE FROM tasks WHERE workspace_id = ?').run(workspaceId);
  }

  /** Clears the assignee on every task of a deleted agent. Returns the tasks that changed. */
  unassign(agentId: string): Task[] {
    const ids = (this.sql.prepare('SELECT id FROM tasks WHERE assignee = ?').all(agentId) as { id: string }[]).map((r) => r.id);
    for (const id of ids) this.update(id, { assignee: null });
    return ids.map((id) => this.get(id)!);
  }

  /** Drops the link to a deleted conversation. */
  unlinkConversation(conversationId: string): Task[] {
    const ids = (this.sql.prepare('SELECT id FROM tasks WHERE conversation_id = ?').all(conversationId) as { id: string }[]).map((r) => r.id);
    for (const id of ids) this.update(id, { conversationId: null });
    return ids.map((id) => this.get(id)!);
  }
}
