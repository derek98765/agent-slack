import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { positionAt, TASK_PRIORITIES, TASK_STATUSES, type Task, type TaskPriority, type TaskStatus } from 'shared';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL, assignee TEXT, priority TEXT NOT NULL, branch TEXT, conversation_id TEXT,
  position REAL NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS tasks_ws ON tasks(workspace_id, status, position);
`;

type TaskRow = {
  id: string; workspace_id: string; title: string; description: string; status: TaskStatus; assignee: string | null;
  priority: TaskPriority; branch: string | null; conversation_id: string | null; position: number; created_at: string; updated_at: string;
};

const fromRow = (r: TaskRow): Task => ({
  id: r.id, workspaceId: r.workspace_id, title: r.title, description: r.description, status: r.status, assignee: r.assignee,
  priority: r.priority, branch: r.branch, conversationId: r.conversation_id, position: r.position, createdAt: r.created_at, updatedAt: r.updated_at,
});

export const isTaskStatus = (v: unknown): v is TaskStatus => TASK_STATUSES.some((s) => s.id === v);
export const isTaskPriority = (v: unknown): v is TaskPriority => TASK_PRIORITIES.some((p) => p.id === v);

export interface TaskFields {
  title: string; description: string; status: TaskStatus; assignee: string | null; priority: TaskPriority;
  branch: string | null; conversationId: string | null;
}

/** The task board: one table in the app database, per workspace. */
export class TaskStore {
  constructor(private readonly sql: Database.Database) {
    sql.exec(SCHEMA);
  }

  get(id: string): Task | null {
    const r = this.sql.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as TaskRow | undefined;
    return r ? fromRow(r) : null;
  }

  list(workspaceId: string): Task[] {
    return (this.sql.prepare('SELECT * FROM tasks WHERE workspace_id = ? ORDER BY status, position').all(workspaceId) as TaskRow[]).map(fromRow);
  }

  /** Every task assigned to an agent, in any workspace, most recently changed first. */
  listAssignedTo(agentId: string): Task[] {
    return (this.sql.prepare('SELECT * FROM tasks WHERE assignee = ? ORDER BY updated_at DESC').all(agentId) as TaskRow[]).map(fromRow);
  }

  private column(workspaceId: string, status: TaskStatus, without?: string): Task[] {
    return this.list(workspaceId).filter((t) => t.status === status && t.id !== without);
  }

  /** New tasks go to the bottom of their column unless an index is given. */
  create(workspaceId: string, f: TaskFields, index?: number): Task {
    const id = randomUUID();
    const col = this.column(workspaceId, f.status);
    const position = positionAt(col, index ?? col.length);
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
    if (index !== undefined) position = positionAt(this.column(cur.workspaceId, next.status, id), index);
    else if (next.status !== cur.status) position = positionAt(this.column(cur.workspaceId, next.status, id), Infinity);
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
