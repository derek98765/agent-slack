import { randomUUID } from 'node:crypto';
import type { ActivityItem, ActivityKind, Message, Task, UnreadCounts } from 'shared';
import type { Db } from './db.ts';
import type { EventBus } from './events.ts';
import { primaryInput } from './permissions.ts';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS conversation_reads (conversation_id TEXT PRIMARY KEY, last_read_seq INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS activity (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, conversation_id TEXT, message_id TEXT, approval_id TEXT, task_id TEXT,
  workspace_id TEXT, agent_id TEXT, text TEXT NOT NULL, read INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS activity_created ON activity(created_at);
`;

type Row = {
  id: string; kind: ActivityKind; conversation_id: string | null; message_id: string | null; approval_id: string | null;
  task_id: string | null; workspace_id: string | null; agent_id: string | null; text: string; read: number; created_at: string;
};
const fromRow = (r: Row): ActivityItem => ({
  id: r.id, kind: r.kind, conversationId: r.conversation_id, messageId: r.message_id, approvalId: r.approval_id, taskId: r.task_id,
  workspaceId: r.workspace_id, agentId: r.agent_id, text: r.text, read: r.read === 1, createdAt: r.created_at,
});

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** "@Name" for the user's display name, matched like agent mentions: whole word, case-insensitive, spaces allowed. */
export function mentionsUser(text: string, name: string): boolean {
  const n = name.trim();
  return !!n && new RegExp(`(^|[^\\w.])@${escapeRe(n)}(?![\\w-])`, 'i').test(text);
}

/** One line of a message or a task title for the feed. */
export function snippet(text: string, max = 200): string {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

type NewItem = Omit<ActivityItem, 'id' | 'read' | 'createdAt'>;

/** The user's read position per conversation and the activity feed. Items for agent messages and approvals are made
 *  from the event bus (so the turn code stays unaware of them); task items come from the task routes, which know the
 *  previous state. Every change is broadcast for other tabs. */
export class ActivityStore {
  constructor(private readonly db: Db, private readonly bus: EventBus, private readonly userName: () => string) {
    const fresh = !db.sql.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'conversation_reads'").get();
    db.sql.exec(SCHEMA);
    // First boot with the table: what is already there has been seen; only new replies count as unread.
    if (fresh) db.sql.exec('INSERT INTO conversation_reads SELECT conversation_id, MAX(seq) FROM messages GROUP BY conversation_id');
    bus.subscribe((e) => {
      // Deferred so the event that caused an item reaches every listener before the item does (natural order for the UI).
      if (e.type === 'turn.done') queueMicrotask(() => this.onAgentMessage(e.message));
      else if (e.type === 'approval.requested') {
        const { approval } = e;
        const input = (approval.input && typeof approval.input === 'object' ? approval.input : {}) as Record<string, unknown>;
        queueMicrotask(() => this.add({
          kind: 'approval', conversationId: approval.conversationId, messageId: null, approvalId: approval.id, taskId: null,
          workspaceId: null, agentId: approval.agentId, text: snippet(`${approval.toolName}: ${primaryInput(approval.toolName, input)}`),
        }));
      } else if (e.type === 'approval.resolved') {
        queueMicrotask(() => this.markRead(this.ids('approval_id = ? AND read = 0', e.approval.id)));
      }
    });
  }

  // ---- read positions
  unreadCounts(): UnreadCounts {
    const rows = this.db.sql.prepare(`SELECT m.conversation_id AS id, COUNT(*) AS n FROM messages m
      LEFT JOIN conversation_reads r ON r.conversation_id = m.conversation_id
      WHERE m.sender != 'user' AND m.seq > COALESCE(r.last_read_seq, 0) GROUP BY m.conversation_id`).all() as { id: string; n: number }[];
    return Object.fromEntries(rows.map((r) => [r.id, r.n]));
  }

  /** The user is looking at the conversation: everything in it so far is read, including its activity items. */
  markConversationRead(conversationId: string): number {
    const { seq } = this.db.sql.prepare('SELECT COALESCE(MAX(seq), 0) AS seq FROM messages WHERE conversation_id = ?').get(conversationId) as { seq: number };
    this.db.sql.prepare('INSERT OR REPLACE INTO conversation_reads (conversation_id, last_read_seq) VALUES (?, ?)').run(conversationId, seq);
    this.bus.emit({ type: 'conversation.read', conversationId, lastReadSeq: seq });
    this.markRead(this.ids('conversation_id = ? AND read = 0', conversationId));
    return seq;
  }

  /** Moves the read position back so the conversation shows unread again: to just before `messageId` ("mark unread
   *  from here"), or to just before the latest reply. Returns the resulting unread count (0 when there is no reply to
   *  mark, e.g. from the user's own last message). */
  markConversationUnread(conversationId: string, messageId?: string): number {
    const row = messageId
      ? this.db.sql.prepare('SELECT seq FROM messages WHERE id = ? AND conversation_id = ?').get(messageId, conversationId) as { seq: number } | undefined
      : this.db.sql.prepare("SELECT MAX(seq) AS seq FROM messages WHERE conversation_id = ? AND sender != 'user'").get(conversationId) as { seq: number | null };
    if (!row || row.seq == null) return this.unreadCounts()[conversationId] ?? 0;
    const lastReadSeq = row.seq - 1;
    this.db.sql.prepare('INSERT OR REPLACE INTO conversation_reads (conversation_id, last_read_seq) VALUES (?, ?)').run(conversationId, lastReadSeq);
    const unread = this.unreadCounts()[conversationId] ?? 0;
    this.bus.emit({ type: 'conversation.unread', conversationId, lastReadSeq, unread });
    return unread;
  }

  // ---- items
  list(limit = 200): ActivityItem[] {
    return (this.db.sql.prepare('SELECT * FROM activity ORDER BY created_at DESC, rowid DESC LIMIT ?').all(limit) as Row[]).map(fromRow);
  }

  get(id: string): ActivityItem | null {
    const r = this.db.sql.prepare('SELECT * FROM activity WHERE id = ?').get(id) as Row | undefined;
    return r ? fromRow(r) : null;
  }

  private ids(where: string, ...params: unknown[]): string[] {
    return (this.db.sql.prepare(`SELECT id FROM activity WHERE ${where}`).all(...params) as { id: string }[]).map((r) => r.id);
  }

  /** Marks the given items (default: every unread one) read and broadcasts the ones that changed. */
  markRead(ids?: string[]): string[] {
    const changed = ids === undefined ? this.ids('read = 0') : ids.filter((id) => this.get(id)?.read === false);
    if (!changed.length) return [];
    const tx = this.db.sql.transaction(() => { for (const id of changed) this.db.sql.prepare('UPDATE activity SET read = 1 WHERE id = ?').run(id); });
    tx();
    this.bus.emit({ type: 'activity.read', ids: changed });
    return changed;
  }

  /** Marks the given items unread again and broadcasts the ones that changed. */
  markUnread(ids: string[]): string[] {
    const changed = ids.filter((id) => this.get(id)?.read === true);
    if (!changed.length) return [];
    const tx = this.db.sql.transaction(() => { for (const id of changed) this.db.sql.prepare('UPDATE activity SET read = 0 WHERE id = ?').run(id); });
    tx();
    this.bus.emit({ type: 'activity.unread', ids: changed });
    return changed;
  }

  /** Drops items (and read positions) pointing at things that no longer exist. Call after a delete. */
  prune(): string[] {
    const gone = this.ids(`(conversation_id IS NOT NULL AND conversation_id NOT IN (SELECT id FROM conversations))
      OR (message_id IS NOT NULL AND message_id NOT IN (SELECT id FROM messages))
      OR (approval_id IS NOT NULL AND approval_id NOT IN (SELECT id FROM approvals))
      OR (task_id IS NOT NULL AND task_id NOT IN (SELECT id FROM tasks))`);
    this.db.sql.prepare('DELETE FROM conversation_reads WHERE conversation_id NOT IN (SELECT id FROM conversations)').run();
    if (!gone.length) return [];
    const tx = this.db.sql.transaction(() => { for (const id of gone) this.db.sql.prepare('DELETE FROM activity WHERE id = ?').run(id); });
    tx();
    this.bus.emit({ type: 'activity.deleted', ids: gone });
    return gone;
  }

  private add(item: NewItem): ActivityItem {
    const id = randomUUID();
    this.db.sql.prepare(`INSERT INTO activity (id, kind, conversation_id, message_id, approval_id, task_id, workspace_id, agent_id, text, read, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`)
      .run(id, item.kind, item.conversationId, item.messageId, item.approvalId, item.taskId, item.workspaceId, item.agentId, item.text, new Date().toISOString());
    const created = this.get(id)!;
    this.bus.emit({ type: 'activity.created', item: created });
    return created;
  }

  // ---- producers
  /** A PM question is an item wherever it is; a mention of the user only counts in a channel. A reply in a DM is an
   *  item too (an agent finished and has something to say); it is read as soon as the user opens that DM. */
  private onAgentMessage(message: Message): void {
    if (message.sender !== 'agent') return;
    const conv = this.db.getConversation(message.conversationId);
    if (!conv) return;
    const kind: ActivityKind | null = message.kind === 'ask' ? 'ask'
      : conv.kind === 'group' ? (mentionsUser(message.text, this.userName()) ? 'mention' : null)
      : 'reply';
    if (!kind) return;
    this.add({
      kind, conversationId: conv.id, messageId: message.id, approvalId: null, taskId: null, workspaceId: conv.workspaceId,
      agentId: message.agentId, text: snippet(message.text),
    });
  }

  /** Assigned to the user, or moved to Review: one item per change. `prev` is null for a new task. */
  taskChanged(prev: Task | null, next: Task): ActivityItem[] {
    const out: ActivityItem[] = [];
    const base = { conversationId: next.conversationId, messageId: null, approvalId: null, taskId: next.id, workspaceId: next.workspaceId, agentId: null, text: snippet(next.title) };
    if (next.assignee === 'user' && prev?.assignee !== 'user') out.push(this.add({ ...base, kind: 'task_assigned' }));
    if (next.status === 'review' && prev?.status !== 'review') out.push(this.add({ ...base, kind: 'task_review' }));
    return out;
  }

  /** The agents in a task channel finished a round of work: "<task> is ready for review". At most one unread per task. */
  taskReady(task: Task): ActivityItem | null {
    if (this.ids("task_id = ? AND kind = 'task_ready' AND read = 0", task.id).length) return null;
    return this.add({
      kind: 'task_ready', conversationId: task.conversationId, messageId: null, approvalId: null, taskId: task.id,
      workspaceId: task.workspaceId, agentId: null, text: snippet(task.title),
    });
  }
}
