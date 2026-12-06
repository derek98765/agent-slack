import { randomUUID } from 'node:crypto';
import { planOf, questionOf, sessionReviewOf, type ActivityItem, type ActivityKind, type Message, type Task, type UnreadCounts } from 'shared';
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

/** An item made after an action that already worked must never turn that success into an error: a failure is logged only. */
export async function quietly(work: Promise<unknown>): Promise<void> {
  try { await work; } catch (err) { console.error('activity:', err); }
}

type NewItem = Omit<ActivityItem, 'id' | 'read' | 'createdAt'>;

// Files that count as "created" for the feed: what a person opens (not code, not the agents' own notes).
const MADE_EXT = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'pdf', 'html', 'htm', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'key', 'pages', 'numbers', 'md', 'markdown']);
const NOTE_NAMES = new Set(['memory.md', 'team.md', 'claude.md', 'agents.md', 'gemini.md']);

/** The non-code files an agent wrote (Write tool) in one reply, in order, no repeats. Agent memory and notes, hidden
 *  folders and dependencies are left out. */
export function createdFiles(blocks: Message['blocks']): string[] {
  const out = new Set<string>();
  // A Write that was denied or failed made no file.
  const failed = new Set(blocks.flatMap((b) => (b.type === 'tool_result' && b.isError ? [b.toolUseId] : [])));
  for (const b of blocks) {
    if (b.type !== 'tool_use' || b.name !== 'Write' || failed.has(b.id)) continue;
    const path = (b.input as Record<string, unknown> | null)?.file_path;
    if (typeof path !== 'string') continue;
    const parts = path.split('/').filter(Boolean);
    const name = (parts[parts.length - 1] ?? '').toLowerCase();
    const ext = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1) : '';
    if (!MADE_EXT.has(ext) || NOTE_NAMES.has(name)) continue;
    if (parts.slice(0, -1).some((p) => p.startsWith('.') || p === 'node_modules' || p === 'memory' || p === 'topics')) continue;
    out.add(path);
  }
  return [...out];
}

/** The user's read position per conversation and the activity feed. Items for agent messages and approvals are made
 *  from the event bus (so the turn code stays unaware of them); task items come from the task routes, which know the
 *  previous state. Every change is broadcast for other tabs. */
export class ActivityStore {
  constructor(private readonly db: Db, private readonly bus: EventBus, private readonly userName: () => string) {
    const later = (work: () => Promise<unknown>) => queueMicrotask(() => {
      work().catch((err) => console.error('activity:', err));
    });
    // A turn's agent and message, to word a problem when its turn.error arrives (turn.done comes first).
    const turnAgent = new Map<string, string>();
    const turnMessage = new Map<string, string>();
    bus.subscribe((e) => {
      // How the conversation's current round went, for `workDone`: a new message from the user starts a new round, and so
      // does one the Chief of Staff posted for them (kind 'relay', the orchestrator's `fromUser`).
      if (e.type === 'message.created' && (e.message.sender === 'user' || e.message.kind === 'relay')) this.roundEnds.delete(e.message.conversationId);
      else if (e.type === 'turn.error') this.roundEnds.set(e.conversationId, e.error === 'stopped' ? 'stopped' : 'failed');
      if (e.type === 'turn.started') turnAgent.set(e.turnId, e.agentId);
      else if (e.type === 'turn.done') {
        // A failed turn's turn.error follows and needs both; any other turn is over.
        if (e.outcome === 'failed') turnMessage.set(e.turnId, e.message.id); else turnAgent.delete(e.turnId);
      } else if (e.type === 'turn.silent') turnAgent.delete(e.turnId);
      else if (e.type === 'turn.error') {
        // The user's own Stop is not a problem; everything else that ended a reply is.
        const { turnId, conversationId, error } = e;
        const agentId = turnAgent.get(turnId) ?? null;
        const messageId = turnMessage.get(turnId) ?? null;
        turnAgent.delete(turnId); turnMessage.delete(turnId);
        if (error !== 'stopped') later(() => this.add({
          kind: 'problem', conversationId, messageId, approvalId: null, taskId: null, workspaceId: null, agentId, text: snippet(error),
        }, undefined, `turn-${turnId}`));
      } else if (e.type === 'cost.capped') {
        const { conversationId, capUsd, spentUsd } = e;
        later(async () => {
          if ((await this.ids("conversation_id = $1 AND kind = 'problem' AND text LIKE 'Cost cap%' AND read = FALSE", conversationId)).length) return;
          const conv = await this.db.getConversation(conversationId);
          await this.add({
            kind: 'problem', conversationId, messageId: null, approvalId: null, taskId: null, workspaceId: conv?.workspaceId ?? null, agentId: null,
            text: `Cost cap of $${capUsd.toFixed(2)} reached ($${spentUsd.toFixed(2)} spent)`,
          });
        });
      }
      // Deferred so the event that caused an item reaches every listener before the item does (natural order for the UI).
      // A turn's reply comes as turn.done; a Mind's late reply or follow-up only as message.created.
      if (e.type === 'turn.done') later(() => this.onAgentMessage(e.message, e.outcome === 'failed'));
      else if (e.type === 'message.created' && e.message.sender === 'agent') later(() => this.onAgentMessage(e.message));
      else if (e.type === 'data.reloaded') later(() => this.backfill());
      else if (e.type === 'approval.requested') {
        const { approval } = e;
        const input = (approval.input && typeof approval.input === 'object' ? approval.input : {}) as Record<string, unknown>;
        later(() => this.add({
          kind: 'approval', conversationId: approval.conversationId, messageId: null, approvalId: approval.id, taskId: null,
          workspaceId: null, agentId: approval.agentId, text: snippet(`${approval.toolName}: ${primaryInput(approval.toolName, input)}`),
        }));
      } else if (e.type === 'approval.resolved') {
        later(async () => this.markRead(await this.ids('approval_id = $1 AND read = FALSE', e.approval.id)));
      } else if (e.type === 'message.updated' && (sessionReviewOf(e.message)?.status === 'completed'
        || ['answered', 'cancelled'].includes((questionOf(e.message) ?? planOf(e.message))?.status ?? ''))) {
        // An answered (or stopped) question needs nothing more, like a resolved approval.
        later(async () => this.markRead(await this.ids('message_id = $1 AND read = FALSE', e.message.id)));
      }
    });
  }

  /** Per conversation: a turn of the current round was stopped by the user, or ended in an error (a failure wins). */
  private readonly roundEnds = new Map<string, 'stopped' | 'failed'>();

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

  /** Moves the read position back so the conversation shows unread again: to just before the latest reply.
   *  Returns the resulting unread count (0 when there is no reply to mark). */
  async markConversationUnread(conversationId: string): Promise<number> {
    const row = await this.sql.one<{ seq: number | null }>("SELECT MAX(seq) AS seq FROM messages WHERE conversation_id = $1 AND sender != 'user'", [conversationId]);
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

  /** Inserts an item and broadcasts it. An item for a message has an id made from the message's, so the same message
   *  never gets two (the live path and the backfill, or both laptops); null when it already has one. */
  private async add(item: NewItem, at?: { createdAt: string; read: boolean }, key?: string): Promise<ActivityItem | null> {
    // A `key` names the event instead (one problem per turn, one file list per reply), so a repeat adds nothing.
    const id = key ?? (item.messageId ? `msg-${item.messageId}` : randomUUID());
    if (!key && item.messageId && (await this.ids("message_id = $1 AND kind IN ('mention', 'ask', 'plan', 'reply', 'cleanup')", item.messageId)).length) return null;
    const r = await this.sql.one<Row>(`INSERT INTO activity (id, kind, conversation_id, message_id, approval_id, task_id, workspace_id, agent_id, text, read, created_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) ON CONFLICT (id) DO NOTHING RETURNING *`,
    [id, item.kind, item.conversationId, item.messageId, item.approvalId, item.taskId, item.workspaceId, item.agentId, item.text, at?.read ?? false, at?.createdAt ?? new Date().toISOString()]);
    if (!r) return null;
    const created = fromRow(r);
    this.bus.emit({ type: 'activity.created', item: created });
    return created;
  }

  // ---- producers
  /** A PM question is an item wherever it is, and so is an @mention of the user. Any other reply in a DM is an item too
   *  (an agent finished and has something to say); it is read as soon as the user opens that DM. */
  private kindOf(message: Pick<Message, 'kind' | 'text'> & { blocks?: Message['blocks'] }, convKind: 'direct' | 'group'): ActivityKind | null {
    const review = message.blocks && sessionReviewOf({ blocks: message.blocks });
    if (review) return review.status === 'pending' ? 'ask' : null;
    if (message.kind === 'ask') return message.blocks && planOf(message as { blocks: Message['blocks'] }) ? 'plan' : 'ask';
    if (message.kind === 'cleanup') return 'cleanup';
    if (mentionsUser(message.text, this.userName())) return 'mention';
    return convKind === 'direct' ? 'reply' : null;
  }

  private async onAgentMessage(message: Message, failed = false): Promise<void> {
    if (message.sender !== 'agent') return;
    if (sessionReviewOf(message)) {
      const current = await this.db.getMessage(message.id);
      if (!current || sessionReviewOf(current)?.status !== 'pending') return;
    }
    const conv = await this.db.getConversation(message.conversationId);
    if (!conv) return;
    const files = createdFiles(message.blocks);
    if (files.length) {
      const names = files.map((f) => f.split('/').pop()!);
      await this.add({
        kind: 'files', conversationId: conv.id, messageId: message.id, approvalId: null, taskId: null, workspaceId: conv.workspaceId,
        agentId: message.agentId, text: snippet(`Created ${names.join(', ')}`),
      }, undefined, `files-${message.id}`);
    }
    const kind = this.kindOf(message, conv.kind);
    if (!kind || (failed && kind === 'reply')) return; // a failed reply is a problem item, not a DM reply too
    await this.add({
      kind, conversationId: conv.id, messageId: message.id, approvalId: null, taskId: null, workspaceId: conv.workspaceId,
      agentId: message.agentId, text: snippet(message.text),
    });
  }

  /** Adds the mentions and questions that never got an item: messages from before the feed existed, or ones that
   *  reached the app some other way (and turns old DM reply items that mention the user into mentions). Plain DM replies are left out (the old ones would flood the feed). An item is read
   *  when the user has read the conversation past its message. Returns the new items. */
  async backfill(): Promise<ActivityItem[]> {
    const rows = await this.sql.many<{ id: string; conversation_id: string; agent_id: string | null; kind: Message['kind']; text: string; blocks: string; created_at: string; conv_kind: 'direct' | 'group'; workspace_id: string | null; read: boolean }>(
      `SELECT m.id, m.conversation_id, m.agent_id, m.kind, m.text, CASE WHEN m.kind = 'ask' THEN m.blocks ELSE '[]' END AS blocks, m.created_at, c.kind AS conv_kind, c.workspace_id,
        m.seq <= COALESCE(r.last_read_seq, 0) AS read
      FROM messages m JOIN conversations c ON c.id = m.conversation_id
      LEFT JOIN conversation_reads r ON r.conversation_id = m.conversation_id
      WHERE m.sender = 'agent' AND NOT EXISTS (SELECT 1 FROM activity a WHERE a.message_id = m.id AND a.kind IN ('mention', 'ask', 'plan', 'reply', 'cleanup'))
      ORDER BY m.seq`);
    // A DM reply that mentions the user was a plain reply item before mentions counted in DMs too.
    const replies = await this.sql.many<{ id: string; text: string }>(`SELECT a.id, m.text FROM activity a
      JOIN messages m ON m.id = a.message_id WHERE a.kind = 'reply'`);
    for (const r of replies) {
      if (mentionsUser(r.text, this.userName())) await this.sql.run("UPDATE activity SET kind = 'mention' WHERE id = $1", [r.id]);
    }
    const out: ActivityItem[] = [];
    for (const m of rows) {
      const kind = this.kindOf({ ...m, blocks: JSON.parse(m.blocks) as Message['blocks'] }, m.conv_kind);
      if (kind !== 'mention' && kind !== 'ask' && kind !== 'plan') continue;
      const item = await this.add({
        kind, conversationId: m.conversation_id, messageId: m.id, approvalId: null, taskId: null, workspaceId: m.workspace_id,
        agentId: m.agent_id, text: snippet(m.text),
      }, { createdAt: m.created_at, read: m.read });
      if (item) out.push(item);
    }
    return out;
  }

  /** Assigned to the user, or moved to Review: one item per change. `prev` is null for a new task. */
  async taskChanged(prev: Task | null, next: Task): Promise<ActivityItem[]> {
    const out: ActivityItem[] = [];
    const base = { conversationId: next.conversationId, messageId: null, approvalId: null, taskId: next.id, workspaceId: next.workspaceId, agentId: null, text: snippet(next.title) };
    if (next.assignee === 'user' && prev?.assignee !== 'user') out.push((await this.add({ ...base, kind: 'task_assigned' }))!);
    if (next.status === 'review' && prev?.status !== 'review') out.push((await this.add({ ...base, kind: 'task_review' }))!);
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

  /** A task that couldn't start. It opens the task's channel, or #general of its project when the channel was never made.
   *  One unread item per task and reason. */
  async startFailed(task: Task, reason: string): Promise<ActivityItem | null> {
    const text = snippet(`${task.title}: couldn't start: ${reason}`);
    if ((await this.ids("task_id = $1 AND kind = 'problem' AND text = $2 AND read = FALSE", task.id, text)).length) return null;
    const main = task.conversationId ? null : (await this.db.conversationsInWorkspace(task.workspaceId)).find((c) => c.isMain);
    const conversationId = task.conversationId ?? main?.id ?? null;
    if (!conversationId) return null; // every item opens a conversation
    return this.add({
      kind: 'problem', conversationId, messageId: null, approvalId: null, taskId: task.id,
      workspaceId: task.workspaceId, agentId: null, text,
    });
  }

  /** A pull request was opened for the channel's branch. */
  async prOpened(conversationId: string, task: Task | null, url: string): Promise<ActivityItem | null> {
    const conv = await this.db.getConversation(conversationId);
    return this.add({
      kind: 'pr_opened', conversationId, messageId: null, approvalId: null, taskId: task?.id ?? null, workspaceId: conv?.workspaceId ?? null,
      agentId: null, text: snippet(`Pull request opened${task ? ` for ${task.title}` : conv ? ` for #${conv.title}` : ''}: ${url}`),
    }, undefined, `pr-${url}`);
  }

  /** The channel's branch was merged into the base branch, so the channel is ready to archive. */
  async branchMerged(conversationId: string, task: Task | null, branch: string, base: string, commit: string): Promise<ActivityItem | null> {
    const conv = await this.db.getConversation(conversationId);
    return this.add({
      kind: 'branch_merged', conversationId, messageId: null, approvalId: null, taskId: task?.id ?? null, workspaceId: conv?.workspaceId ?? null,
      agentId: null, text: snippet(`${branch} merged into ${base}; ready to archive`),
    }, undefined, `merged-${conversationId}-${commit}`);
  }

  /** The agents in a channel finished a round of work and reported back. At most one unread per channel. `text` is their
   *  summary when they gave one. */
  async workDone(conversationId: string, text?: string): Promise<ActivityItem | null> {
    // A stopped round was the user's call, a failed one has its problem item, and a channel the user is reading
    // (read up to its last message) was watched as it happened. The round's end is read once: the next round starts clean
    // even when nothing posts a message to start it.
    const ended = this.roundEnds.get(conversationId);
    this.roundEnds.delete(conversationId);
    if (ended) return null;
    const conv = await this.db.getConversation(conversationId);
    if (!conv || conv.kind !== 'group' || conv.archivedAt) return null;
    const pos = await this.sql.one<{ last: number; read: number | null }>(`SELECT COALESCE(MAX(m.seq), 0) AS last,
      (SELECT last_read_seq FROM conversation_reads WHERE conversation_id = $1) AS read FROM messages m WHERE m.conversation_id = $1`, [conversationId]);
    if (pos && pos.read !== null && pos.read >= pos.last) return null;
    if ((await this.ids("conversation_id = $1 AND kind = 'work_done' AND read = FALSE", conversationId)).length) return null;
    return this.add({
      kind: 'work_done', conversationId, messageId: null, approvalId: null, taskId: null, workspaceId: conv.workspaceId, agentId: null,
      // The Activity row leads with the channel, so the plain text doesn't repeat it.
      text: snippet(text?.trim() || 'Agents finished their work'),
    });
  }

  /** The Chief of Staff opened a work channel for the user's request. */
  async workOpened(channel: { id: string; title: string; workspaceId: string | null }, chiefId: string | null, added: string[]): Promise<ActivityItem | null> {
    return this.add({
      kind: 'staff_action', conversationId: channel.id, messageId: null, approvalId: null, taskId: null, workspaceId: channel.workspaceId, agentId: chiefId,
      text: snippet(`Opened #${channel.title} for your request${added.length ? `, with ${added.join(', ')}` : ''}`),
    }, undefined, `opened-${channel.id}`);
  }
}
