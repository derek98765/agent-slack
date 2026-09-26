import { randomUUID } from 'node:crypto';
import type { ActivityItem, ActivityKind, Message, Task, UnreadCounts } from 'shared';
import type { Db } from './db.ts';
import type { EventBus } from './events.ts';
import { primaryInput } from './permissions.ts';

type Row = {
  id: string; kind: ActivityKind; conversation_id: string | null; message_id: string | null; approval_id: string | null;
  task_id: string | null; workspace_id: string | null; agent_id: string | null; text: string; read: boolean; created_at: string;
};
const fromRow = (r: Row): ActivityItem => ({
  id: r.id, kind: r.kind, conversationId: r.conversation_id, messageId: r.message_id, approvalId: r.approval_id, taskId: r.task_id,
  workspaceId: r.workspace_id, agentId: r.agent_id, text: r.text, read: r.read, createdAt: r.created_at,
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
    const later = (work: () => Promise<unknown>) => queueMicrotask(() => {
      work().catch((err) => console.error('activity:', err));
    });
    bus.subscribe((e) => {
      // Deferred so the event that caused an item reaches every listener before the item does (natural order for the UI).
      if (e.type === 'turn.done') later(() => this.onAgentMessage(e.message));
      else if (e.type === 'approval.requested') {
        const { approval } = e;
        const input = (approval.input && typeof approval.input === 'object' ? approval.input : {}) as Record<string, unknown>;
        later(() => this.add({
          kind: 'approval', conversationId: approval.conversationId, messageId: null, approvalId: approval.id, taskId: null,
          workspaceId: null, agentId: approval.agentId, text: snippet(`${approval.toolName}: ${primaryInput(approval.toolName, input)}`),
        }));
      } else if (e.type === 'approval.resolved') {
        later(async () => this.markRead(await this.ids('approval_id = $1 AND read = FALSE', e.approval.id)));
      }
    });
  }

  private get sql() { return this.db.sql; }

  // ---- read positions
  async unreadCounts(): Promise<UnreadCounts> {
    const rows = await this.sql.many<{ id: string; n: number }>(`SELECT m.conversation_id AS id, COUNT(*) AS n FROM messages m
      LEFT JOIN conversation_reads r ON r.conversation_id = m.conversation_id
      WHERE m.sender != 'user' AND m.seq > COALESCE(r.last_read_seq, 0) GROUP BY m.conversation_id`);
    return Object.fromEntries(rows.map((r) => [r.id, r.n]));
  }

  private async setReadSeq(conversationId: string, seq: number): Promise<void> {
    await this.sql.run(`INSERT INTO conversation_reads (conversation_id, last_read_seq) VALUES ($1, $2)
      ON CONFLICT (conversation_id) DO UPDATE SET last_read_seq = EXCLUDED.last_read_seq`, [conversationId, seq]);
  }

  /** The user is looking at the conversation: everything in it so far is read, including its activity items. */
  async markConversationRead(conversationId: string): Promise<number> {
    const { seq } = (await this.sql.one<{ seq: number }>('SELECT COALESCE(MAX(seq), 0) AS seq FROM messages WHERE conversation_id = $1', [conversationId]))!;
    await this.setReadSeq(conversationId, seq);
    this.bus.emit({ type: 'conversation.read', conversationId, lastReadSeq: seq });
    await this.markRead(await this.ids('conversation_id = $1 AND read = FALSE', conversationId));
    return seq;
  }

  /** Moves the read position back so the conversation shows unread again: to just before `messageId` ("mark unread
   *  from here"), or to just before the latest reply. Returns the resulting unread count (0 when there is no reply to
   *  mark, e.g. from the user's own last message). */
  async markConversationUnread(conversationId: string, messageId?: string): Promise<number> {
    const row = messageId
      ? await this.sql.one<{ seq: number }>('SELECT seq FROM messages WHERE id = $1 AND conversation_id = $2', [messageId, conversationId])
      : await this.sql.one<{ seq: number | null }>("SELECT MAX(seq) AS seq FROM messages WHERE conversation_id = $1 AND sender != 'user'", [conversationId]);
    if (!row || row.seq == null) return (await this.unreadCounts())[conversationId] ?? 0;
    const lastReadSeq = row.seq - 1;
    await this.setReadSeq(conversationId, lastReadSeq);
    const unread = (await this.unreadCounts())[conversationId] ?? 0;
    this.bus.emit({ type: 'conversation.unread', conversationId, lastReadSeq, unread });
    return unread;
  }

  // ---- items
  async list(limit = 200): Promise<ActivityItem[]> {
    return (await this.sql.many<Row>('SELECT * FROM activity ORDER BY created_at DESC, id DESC LIMIT $1', [limit])).map(fromRow);
  }

  async get(id: string): Promise<ActivityItem | null> {
    const r = await this.sql.one<Row>('SELECT * FROM activity WHERE id = $1', [id]);
    return r ? fromRow(r) : null;
  }

  private async ids(where: string, ...params: string[]): Promise<string[]> {
    return (await this.sql.many<{ id: string }>(`SELECT id FROM activity WHERE ${where}`, params)).map((r) => r.id);
  }

  /** Sets `read` on the given items and returns the ones that changed. */
  private async setRead(ids: string[], read: boolean): Promise<string[]> {
    const changed: string[] = [];
    await this.sql.tx(async () => {
      for (const id of ids) {
        if (await this.sql.run('UPDATE activity SET read = $1 WHERE id = $2 AND read = $3', [read, id, !read])) changed.push(id);
      }
    });
    return changed;
  }

  /** Marks the given items (default: every unread one) read and broadcasts the ones that changed. */
  async markRead(ids?: string[]): Promise<string[]> {
    const changed = await this.setRead(ids ?? await this.ids('read = FALSE'), true);
    if (changed.length) this.bus.emit({ type: 'activity.read', ids: changed });
    return changed;
  }

  /** Marks the given items unread again and broadcasts the ones that changed. */
  async markUnread(ids: string[]): Promise<string[]> {
    const changed = await this.setRead(ids, false);
    if (changed.length) this.bus.emit({ type: 'activity.unread', ids: changed });
    return changed;
  }

  /** Drops items (and read positions) pointing at things that no longer exist. Call after a delete. */
  async prune(): Promise<string[]> {
    const gone = (await this.sql.many<{ id: string }>(`DELETE FROM activity WHERE
        (conversation_id IS NOT NULL AND conversation_id NOT IN (SELECT id FROM conversations))
      OR (message_id IS NOT NULL AND message_id NOT IN (SELECT id FROM messages))
      OR (approval_id IS NOT NULL AND approval_id NOT IN (SELECT id FROM approvals))
      OR (task_id IS NOT NULL AND task_id NOT IN (SELECT id FROM tasks)) RETURNING id`)).map((r) => r.id);
    await this.sql.run('DELETE FROM conversation_reads WHERE conversation_id NOT IN (SELECT id FROM conversations)');
    if (gone.length) this.bus.emit({ type: 'activity.deleted', ids: gone });
    return gone;
  }

  private async add(item: NewItem): Promise<ActivityItem> {
    const r = await this.sql.one<Row>(`INSERT INTO activity (id, kind, conversation_id, message_id, approval_id, task_id, workspace_id, agent_id, text, read, created_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, FALSE, $10) RETURNING *`,
    [randomUUID(), item.kind, item.conversationId, item.messageId, item.approvalId, item.taskId, item.workspaceId, item.agentId, item.text, new Date().toISOString()]);
    const created = fromRow(r!);
    this.bus.emit({ type: 'activity.created', item: created });
    return created;
  }

  // ---- producers
  /** A PM question is an item wherever it is; a mention of the user only counts in a channel. A reply in a DM is an
   *  item too (an agent finished and has something to say); it is read as soon as the user opens that DM. */
  private async onAgentMessage(message: Message): Promise<void> {
    if (message.sender !== 'agent') return;
    const conv = await this.db.getConversation(message.conversationId);
    if (!conv) return;
    const kind: ActivityKind | null = message.kind === 'ask' ? 'ask'
      : conv.kind === 'group' ? (mentionsUser(message.text, this.userName()) ? 'mention' : null)
      : 'reply';
    if (!kind) return;
    await this.add({
      kind, conversationId: conv.id, messageId: message.id, approvalId: null, taskId: null, workspaceId: conv.workspaceId,
      agentId: message.agentId, text: snippet(message.text),
    });
  }

  /** Assigned to the user, or moved to Review: one item per change. `prev` is null for a new task. */
  async taskChanged(prev: Task | null, next: Task): Promise<ActivityItem[]> {
    const out: ActivityItem[] = [];
    const base = { conversationId: next.conversationId, messageId: null, approvalId: null, taskId: next.id, workspaceId: next.workspaceId, agentId: null, text: snippet(next.title) };
    if (next.assignee === 'user' && prev?.assignee !== 'user') out.push(await this.add({ ...base, kind: 'task_assigned' }));
    if (next.status === 'review' && prev?.status !== 'review') out.push(await this.add({ ...base, kind: 'task_review' }));
    return out;
  }

  /** The agents in a task channel finished a round of work: "<task> is ready for review". At most one unread per task. */
  async taskReady(task: Task): Promise<ActivityItem | null> {
    if ((await this.ids("task_id = $1 AND kind = 'task_ready' AND read = FALSE", task.id)).length) return null;
    return this.add({
      kind: 'task_ready', conversationId: task.conversationId, messageId: null, approvalId: null, taskId: task.id,
      workspaceId: task.workspaceId, agentId: null, text: snippet(task.title),
    });
  }
}
