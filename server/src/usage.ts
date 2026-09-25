import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import type { TokenUsage, UsageTotals } from 'shared';

/** What a recorded turn was for: an ordinary reply, writing a summary, or tidying memory. */
export type UsageKind = 'turn' | 'summary' | 'tidy';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS turn_usage (
  id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL, agent_id TEXT NOT NULL, message_id TEXT, kind TEXT NOT NULL DEFAULT 'turn',
  input_tokens INTEGER NOT NULL, cache_read_tokens INTEGER NOT NULL, cache_write_tokens INTEGER NOT NULL,
  output_tokens INTEGER NOT NULL, context_tokens INTEGER NOT NULL, cost_usd REAL, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS turn_usage_conv ON turn_usage(conversation_id, agent_id, created_at);
CREATE INDEX IF NOT EXISTS turn_usage_agent ON turn_usage(agent_id);
`;

const TOTALS = `COALESCE(SUM(input_tokens), 0) AS inputTokens, COALESCE(SUM(cache_read_tokens), 0) AS cacheReadTokens,
  COALESCE(SUM(cache_write_tokens), 0) AS cacheWriteTokens, COALESCE(SUM(output_tokens), 0) AS outputTokens,
  COALESCE(SUM(cost_usd), 0) AS costUsd, COUNT(*) AS turns`;

/** Tokens per turn, kept apart from messages: a turn whose reply is dropped (a PM with nothing to say, a summary) still
 *  used tokens. */
export class UsageStore {
  constructor(private readonly sql: Database.Database) {
    sql.exec(SCHEMA);
  }

  record(input: { conversationId: string; agentId: string; messageId?: string | null; kind?: UsageKind; usage: TokenUsage; costUsd: number | null }): void {
    const u = input.usage;
    this.sql.prepare(`INSERT INTO turn_usage (id, conversation_id, agent_id, message_id, kind, input_tokens, cache_read_tokens,
      cache_write_tokens, output_tokens, context_tokens, cost_usd, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(randomUUID(), input.conversationId, input.agentId, input.messageId ?? null, input.kind ?? 'turn', u.inputTokens, u.cacheReadTokens,
        u.cacheWriteTokens, u.outputTokens, u.contextTokens, input.costUsd, new Date().toISOString());
  }

  conversationTotals(conversationId: string): UsageTotals {
    return this.sql.prepare(`SELECT ${TOTALS} FROM turn_usage WHERE conversation_id = ?`).get(conversationId) as UsageTotals;
  }

  /** Per agent in a conversation, with the context size of its latest turn. */
  conversationByAgent(conversationId: string): (UsageTotals & { agentId: string; lastContextTokens: number })[] {
    const rows = this.sql.prepare(`SELECT agent_id AS agentId, ${TOTALS},
        (SELECT context_tokens FROM turn_usage l WHERE l.conversation_id = u.conversation_id AND l.agent_id = u.agent_id AND l.kind = 'turn'
          ORDER BY created_at DESC, rowid DESC LIMIT 1) AS lastContextTokens
      FROM turn_usage u WHERE conversation_id = ? GROUP BY agent_id ORDER BY costUsd DESC`).all(conversationId) as (UsageTotals & { agentId: string; lastContextTokens: number | null })[];
    return rows.map((r) => ({ ...r, lastContextTokens: r.lastContextTokens ?? 0 }));
  }

  agentTotals(agentId: string): UsageTotals {
    return this.sql.prepare(`SELECT ${TOTALS} FROM turn_usage WHERE agent_id = ?`).get(agentId) as UsageTotals;
  }

  deleteConversation(conversationId: string): void {
    this.sql.prepare('DELETE FROM turn_usage WHERE conversation_id = ?').run(conversationId);
  }
}

/** Share of the input that came from the prompt cache (0–1), or null before any input. */
export function cacheReadShare(t: Pick<UsageTotals, 'inputTokens' | 'cacheReadTokens' | 'cacheWriteTokens'>): number | null {
  const all = t.inputTokens + t.cacheReadTokens + t.cacheWriteTokens;
  return all ? t.cacheReadTokens / all : null;
}

/** When a session's context passes this many tokens, the conversation is summarized and that session starts fresh. */
export const SUMMARY_THRESHOLD = Math.max(10_000, Number(process.env.SUMMARY_THRESHOLD_TOKENS) || 100_000);
