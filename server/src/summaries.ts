import type { ConversationSummary, Message } from 'shared';
import type { Sql } from './pg.ts';

type Row = { conversation_id: string; text: string; up_to_message_id: string | null; agent_id: string | null; created_at: string; updated_at: string };
const fromRow = (r: Row): ConversationSummary => ({
  conversationId: r.conversation_id, text: r.text, upToMessageId: r.up_to_message_id, agentId: r.agent_id, createdAt: r.created_at, updatedAt: r.updated_at,
});

/** How many messages before the new ones a fresh session gets word for word, next to the summary. */
export const TAIL_MESSAGES = 6;

/** One rolling summary per conversation: the latest one replaces the one before (it was written from a session that
 *  started from it, so it carries it forward). */
export class SummaryStore {
  constructor(private readonly sql: Sql) {}

  async get(conversationId: string): Promise<ConversationSummary | null> {
    const r = await this.sql.one<Row>('SELECT * FROM conversation_summaries WHERE conversation_id = $1', [conversationId]);
    return r ? fromRow(r) : null;
  }

  /** A new summary written by an agent. */
  async set(conversationId: string, text: string, upToMessageId: string | null, agentId: string | null): Promise<ConversationSummary> {
    const now = new Date().toISOString();
    const r = await this.sql.one<Row>(`INSERT INTO conversation_summaries (conversation_id, text, up_to_message_id, agent_id, created_at, updated_at)
      VALUES ($1, $2, $3, $4, $5, $5) ON CONFLICT (conversation_id) DO UPDATE SET text = EXCLUDED.text, up_to_message_id = EXCLUDED.up_to_message_id,
      agent_id = EXCLUDED.agent_id, created_at = EXCLUDED.created_at, updated_at = EXCLUDED.updated_at RETURNING *`,
    [conversationId, text, upToMessageId, agentId, now]);
    return fromRow(r!);
  }

  /** The user edited the text in Details; it applies to the next fresh session. */
  async edit(conversationId: string, text: string): Promise<ConversationSummary | null> {
    const r = await this.sql.one<Row>('UPDATE conversation_summaries SET text = $1, updated_at = $2 WHERE conversation_id = $3 RETURNING *',
      [text, new Date().toISOString(), conversationId]);
    return r ? fromRow(r) : null;
  }

  async delete(conversationId: string): Promise<void> {
    await this.sql.run('DELETE FROM conversation_summaries WHERE conversation_id = $1', [conversationId]);
  }
}

/** What an agent is asked when its session has grown too big. It answers from the session it already has (cheap: it is
 *  all in the prompt cache), and the answer replaces the transcript in its next, fresh session. */
export function buildSummaryPrompt(conversationTitle: string, isGroup: boolean): string {
  return [
    `(From the app, not the user.) This ${isGroup ? `channel, #${conversationTitle},` : 'conversation'} has grown long, so your next session will start`,
    `fresh from a summary instead of the whole transcript. Write that summary now, from everything so far (including any earlier`,
    `summary you started from). Do not use any tools. Use these headings, and skip one that has nothing under it:`,
    `## Goal — what the user is trying to get done.`,
    `## Decisions — what was agreed or chosen, and why when it matters.`,
    `## Done so far — work finished, with file paths, branch names and commands that matter.`,
    `## Open — questions still open, work in progress, who is doing what next.`,
    `## Preferences — how the user wants things done in this conversation.`,
    `Be specific (names, paths, numbers) and brief: at most about 400 words. Reply with the summary only.`,
  ].join('\n');
}

/** The start of a fresh session's first prompt: the summary, then the last few messages word for word. */
export function summaryContext(summary: ConversationSummary, tail: Message[], nameOf: (m: Message) => string): string {
  const lines = tail.filter((m) => m.sender !== 'system').map((m) => `[${nameOf(m)}]: ${m.text}`);
  return [
    `(A summary of the conversation so far; the full transcript is not part of this session:)`,
    summary.text.trim(),
    ...(lines.length ? [``, `(The last messages before that point, word for word:)`, ...lines] : []),
  ].join('\n');
}

/** The messages a fresh session's first prompt should carry word for word when there is a summary: up to
 *  TAIL_MESSAGES before `from` (the first message the agent hasn't seen), for continuity. */
export function tailBefore(messages: Message[], fromIndex: number): Message[] {
  return messages.slice(0, fromIndex).filter((m) => m.sender !== 'system').slice(-TAIL_MESSAGES);
}
