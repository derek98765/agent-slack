import { ENGINES, type AgentEngine, type AgentHandover, type ConversationSummary, type Message } from 'shared';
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

type HandoverRow = {
  conversation_id: string; agent_id: string; text: string; from_engine: AgentEngine; to_engine: AgentEngine;
  up_to_message_id: string | null; created_at: string; updated_at: string;
};
const handoverFromRow = (r: HandoverRow): AgentHandover => ({
  conversationId: r.conversation_id, agentId: r.agent_id, text: r.text, fromEngine: r.from_engine, toEngine: r.to_engine,
  upToMessageId: r.up_to_message_id, createdAt: r.created_at, updatedAt: r.updated_at,
});

/** Handovers between engines, one per agent and conversation. A new switch replaces the agent's one before (the session
 *  that wrote it started from that one). The conversation's shared summary is never touched by a switch. */
export class HandoverStore {
  constructor(private readonly sql: Sql) {}

  async get(conversationId: string, agentId: string): Promise<AgentHandover | null> {
    const r = await this.sql.one<HandoverRow>('SELECT * FROM agent_handovers WHERE conversation_id = $1 AND agent_id = $2', [conversationId, agentId]);
    return r ? handoverFromRow(r) : null;
  }

  /** Every agent's, newest first. */
  async list(conversationId: string): Promise<AgentHandover[]> {
    return (await this.sql.many<HandoverRow>('SELECT * FROM agent_handovers WHERE conversation_id = $1 ORDER BY created_at DESC', [conversationId])).map(handoverFromRow);
  }

  async set(h: Pick<AgentHandover, 'conversationId' | 'agentId' | 'text' | 'fromEngine' | 'toEngine' | 'upToMessageId'>): Promise<void> {
    await this.sql.run(`INSERT INTO agent_handovers (conversation_id, agent_id, text, from_engine, to_engine, up_to_message_id, created_at, updated_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $7) ON CONFLICT (conversation_id, agent_id) DO UPDATE SET text = EXCLUDED.text,
      from_engine = EXCLUDED.from_engine, to_engine = EXCLUDED.to_engine, up_to_message_id = EXCLUDED.up_to_message_id,
      created_at = EXCLUDED.created_at, updated_at = EXCLUDED.updated_at`,
    [h.conversationId, h.agentId, h.text, h.fromEngine, h.toEngine, h.upToMessageId, new Date().toISOString()]);
  }

  /** The user edited it. */
  async edit(conversationId: string, agentId: string, text: string): Promise<AgentHandover | null> {
    const r = await this.sql.one<HandoverRow>('UPDATE agent_handovers SET text = $1, updated_at = $2 WHERE conversation_id = $3 AND agent_id = $4 RETURNING *',
      [text, new Date().toISOString(), conversationId, agentId]);
    return r ? handoverFromRow(r) : null;
  }

  async delete(conversationId: string, agentId: string): Promise<void> {
    await this.sql.run('DELETE FROM agent_handovers WHERE conversation_id = $1 AND agent_id = $2', [conversationId, agentId]);
  }

  async deleteAll(conversationId: string): Promise<void> {
    await this.sql.run('DELETE FROM agent_handovers WHERE conversation_id = $1', [conversationId]);
  }
}

/** What the old engine is asked before its agent moves to another one. It answers from the session it has, which the new
 *  engine can't read: what it said in the chat is there for anyone, what it found out and didn't say is not. */
export function buildHandoverPrompt(conversationTitle: string, isGroup: boolean): string {
  return [
    `(From the app, not the user.) You are about to move to another AI engine. Your next session in this ${isGroup ? `channel, #${conversationTitle},` : 'conversation'}`,
    `can't see this one: it starts from the handover you write now, and carries on as you. What you leave out is lost, so write`,
    `down the actual values it needs (results, ids, numbers, paths), not that you have them, also those you were asked to keep`,
    `out of your replies. The exception is passwords and keys: say where they are instead. Include what you found out or decided`,
    `and never said in the chat. If your last reply was cut off, say how far you got. Do not use any tools. Use these headings,`,
    `and skip one that has nothing under it:`,
    `## Goal — what the user is trying to get done.`,
    `## Done so far — work finished, with file paths, branch names and commands that matter.`,
    `## In progress — what you were doing when you stopped, what is half done, and the exact next step.`,
    `## Findings — what you learned that isn't in the chat: causes, dead ends, things to watch out for.`,
    `## Decisions and preferences — what was agreed, and how the user wants things done.`,
    `## Open — questions still open, and who is doing what next.`,
    `Be specific (names, paths, numbers) and brief: at most about 500 words. Reply with the handover only.`,
  ].join('\n');
}

/** The handover as a fresh session on the new engine reads it, then the last few messages word for word. */
export function handoverContext(h: AgentHandover, tail: Message[], nameOf: (m: Message) => string): string {
  return [handoverNotes(h), ...tailLines(tail, nameOf)].join('\n');
}

/** The notes alone, for a session that starts from a newer summary of the conversation. */
export const handoverNotes = (h: AgentHandover): string =>
  `(You have been in this conversation before, on ${ENGINES[h.fromEngine].short}. That session wrote these notes for you before the switch; what you said in the chat is yours:)\n${h.text.trim()}`;

const tailLines = (tail: Message[], nameOf: (m: Message) => string): string[] => {
  const lines = tail.filter((m) => m.sender !== 'system').map((m) => `[${nameOf(m)}]: ${m.text}`);
  return lines.length ? [``, `(The last messages before that point, word for word:)`, ...lines] : [];
};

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
  return [
    `(A summary of the conversation so far; the full transcript is not part of this session:)`,
    summary.text.trim(),
    ...tailLines(tail, nameOf),
  ].join('\n');
}

/** The messages a fresh session's first prompt should carry word for word when there is a summary: up to
 *  TAIL_MESSAGES before `from` (the first message the agent hasn't seen), for continuity. */
export function tailBefore(messages: Message[], fromIndex: number): Message[] {
  return messages.slice(0, fromIndex).filter((m) => m.sender !== 'system').slice(-TAIL_MESSAGES);
}
