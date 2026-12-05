import { CLEANUP_DAYS, cleanupOf, type CleanupRow, type Message } from 'shared';
import type { ChannelOps } from './channels.ts';
import { ChannelError } from './channels.ts';
import type { Db } from './db.ts';
import type { EventBus } from './events.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** The reminder's text while it waits for the user. */
export const reminderText = (n: number) => (n
  ? `You have ${plural(n, 'inactive channel')}. Want to clean them up?`
  : 'No inactive channels right now.');

/** Instead of archiving on its own, the admin reminds the user in its DM about channels whose task is Done and where
 *  nobody (the user or an agent) has posted for CLEANUP_DAYS. There is one reminder message, kept up to date: new
 *  inactive channels change its count, and a channel drops out once someone posts in it or its task is reopened. Its id
 *  is a synced setting, so with two laptops there is still just one. */
export class CleanupReminder {
  private timer: ReturnType<typeof setInterval> | null = null;
  private pending: ReturnType<typeof setTimeout> | null = null;
  private listed = new Set<string>();
  constructor(private readonly d: { db: Db; bus: EventBus; ops: ChannelOps; now?: () => number }) {
    // A post in a listed channel, or its task leaving Done, takes it out: look again shortly after.
    d.bus.subscribe((e) => {
      const id = e.type === 'message.created' && e.message.sender !== 'system' ? e.message.conversationId
        : e.type === 'task.changed' && e.task.status !== 'done' ? e.task.conversationId
        : e.type === 'conversation.changed' ? e.conversation.id : null;
      if (id && this.listed.has(id)) this.soon();
    });
  }

  private get now(): number { return this.d.now?.() ?? Date.now(); }

  /** Checks now, then once a day. */
  start(): void {
    void this.check().catch((err) => console.error('cleanup reminder:', err));
    this.timer = setInterval(() => void this.check().catch((err) => console.error('cleanup reminder:', err)), DAY_MS);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    if (this.pending) clearTimeout(this.pending);
  }

  private soon(): void {
    if (this.pending) return;
    this.pending = setTimeout(() => { this.pending = null; void this.check().catch((err) => console.error('cleanup reminder:', err)); }, 500);
    this.pending.unref?.();
  }

  /** Channels whose task is Done and whose last post (by the user or an agent) and last card change are older than the
   *  limit. Discussion channels (no card) and archived ones never count. */
  async inactive(): Promise<string[]> {
    const cutoff = new Date(this.now - CLEANUP_DAYS * DAY_MS).toISOString();
    const rows = await this.d.db.sql.many<{ id: string }>(`SELECT c.id FROM conversations c JOIN tasks t ON t.conversation_id = c.id
      WHERE c.kind = 'group' AND c.archived_at IS NULL AND t.archived_at IS NULL AND t.status = 'done'
        AND GREATEST(t.updated_at, c.created_at, COALESCE((SELECT MAX(m.created_at) FROM messages m
          WHERE m.conversation_id = c.id AND m.sender IN ('user', 'agent')), '')) < $1
      ORDER BY c.created_at`, [cutoff]);
    return rows.map((r) => r.id);
  }

  /** The reminder message, if it is still in the admin's DM. */
  async message(): Promise<Message | null> {
    const id = await this.d.db.getSetting('cleanup_message_id');
    const m = id ? await this.d.db.getMessage(id) : null;
    return m && cleanupOf(m) ? m : null;
  }

  private async adminDm(): Promise<string | null> {
    const admin = this.d.db.admin();
    if (!admin) return null;
    return (await this.d.db.conversationsForAgent(admin.id)).find((c) => c.kind === 'direct')?.id ?? null;
  }

  private async save(m: Message, channelIds: string[], extra: { cleaned?: string[]; kept?: string[] } = {}, text = reminderText(channelIds.length)): Promise<Message> {
    const blocks = [{ type: 'text' as const, text }, { type: 'cleanup' as const, channelIds, ...extra }];
    const updated = (await this.d.db.updateMessage(m.id, { text, blocks }))!;
    await this.d.db.sql.run('UPDATE activity SET text = $1 WHERE message_id = $2', [text, m.id]);
    this.d.bus.emit({ type: 'message.updated', message: updated });
    return updated;
  }

  /** Posts the reminder, or brings the one there is up to date. Returns it (null when there is nothing to say). */
  async check(): Promise<Message | null> {
    const ids = await this.inactive();
    const dm = await this.adminDm();
    let m = await this.message();
    // A reminder that was acted on, or sits in a former admin's DM, is left as it is: the next one is new.
    if (m && (cleanupOf(m)!.cleaned || m.conversationId !== dm)) m = null;
    this.listed = new Set(ids);
    if (m) {
      const had = cleanupOf(m)!.channelIds;
      if (had.length === ids.length && had.every((id) => ids.includes(id))) return m;
      return this.save(m, ids);
    }
    if (!ids.length || !dm) return null;
    const text = reminderText(ids.length);
    const posted = await this.d.db.insertMessage({
      conversationId: dm, sender: 'agent', agentId: this.d.db.adminId, kind: 'cleanup', text,
      blocks: [{ type: 'text', text }, { type: 'cleanup', channelIds: ids }],
    });
    await this.d.db.setSetting('cleanup_message_id', posted.id);
    this.d.bus.emit({ type: 'message.created', message: posted });
    return posted;
  }

  private async own(messageId: string): Promise<Message> {
    const m = await this.message();
    if (!m || m.id !== messageId) throw new ChannelError('that reminder is out of date', 404);
    return m;
  }

  /** Clean up all: archives each listed channel (stopping nothing: a Done channel that is busy is skipped). Channels
   *  with unmerged work keep their worktree, and the message names them. */
  async cleanAll(messageId: string, confirmedIds?: string[]): Promise<Message> {
    const m = await this.own(messageId);
    const block = cleanupOf(m)!;
    if (block.cleaned) throw new ChannelError('already cleaned up', 409);
    const confirmed = confirmedIds ? new Set(confirmedIds) : null;
    const ids = confirmed ? block.channelIds.filter((id) => confirmed.has(id)) : block.channelIds;
    if (!ids.length) throw new ChannelError('the inactive channels changed; check the reminder again', 409);
    const cleaned: string[] = [];
    const kept: string[] = [];
    for (const id of ids) {
      try {
        const r = await this.d.ops.archive(await this.d.ops.fromConversation(id));
        cleaned.push(id);
        if (r.keptWorktree) kept.push(r.conv!.title);
      } catch { /* gone, busy or already archived: left out */ }
    }
    const text = [`Cleaned up ${plural(cleaned.length, 'channel')}.`,
      kept.length ? `${kept.map((t) => `#${t}`).join(', ')} ${kept.length === 1 ? 'has' : 'have'} work that isn't merged, so ${kept.length === 1 ? 'its worktree stays' : 'their worktrees stay'}.` : '']
      .filter(Boolean).join(' ');
    this.listed = new Set();
    return this.save(m, block.channelIds, { cleaned, kept }, text);
  }

  /** Undo: unarchives what Clean up all archived, and the reminder asks again. */
  async undo(messageId: string): Promise<Message> {
    const m = await this.own(messageId);
    const block = cleanupOf(m)!;
    if (!block.cleaned) throw new ChannelError('nothing to undo', 409);
    for (const id of block.cleaned) {
      try { await this.d.ops.unarchive(await this.d.ops.fromConversation(id)); } catch { /* deleted since, or unarchived by hand */ }
    }
    const ids = await this.inactive();
    this.listed = new Set(ids);
    return this.save(m, ids);
  }

  /** Take a look: each listed channel with its last activity and whether its branch is merged. */
  async rows(messageId: string): Promise<CleanupRow[]> {
    const m = await this.own(messageId);
    const out: CleanupRow[] = [];
    for (const id of cleanupOf(m)!.channelIds) {
      const conv = await this.d.db.getConversation(id);
      if (!conv) continue;
      const last = await this.d.db.sql.one<{ at: string | null }>(`SELECT MAX(created_at) AS at FROM messages
        WHERE conversation_id = $1 AND sender IN ('user', 'agent')`, [id]);
      const state = await this.d.ops.branchState(conv);
      out.push({ id, title: conv.title, lastActivityAt: last?.at ?? conv.createdAt, merged: state.merged, archived: !!conv.archivedAt });
    }
    return out;
  }
}
