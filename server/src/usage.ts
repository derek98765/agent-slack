import { randomUUID } from 'node:crypto';
import type { TokenUsage, UsageTotals } from 'shared';
import type { Sql } from './pg.ts';

/** What a recorded turn was for: an ordinary reply, writing a summary, or tidying memory. */
export type UsageKind = 'turn' | 'summary' | 'tidy';

const TOTALS = `COALESCE(SUM(input_tokens), 0) AS "inputTokens", COALESCE(SUM(cache_read_tokens), 0) AS "cacheReadTokens",
  COALESCE(SUM(cache_write_tokens), 0) AS "cacheWriteTokens", COALESCE(SUM(output_tokens), 0) AS "outputTokens",
  COALESCE(SUM(cost_usd), 0) AS "costUsd", COUNT(*) AS turns`;

/** Tokens per turn, kept apart from messages: a turn whose reply is dropped (a PM with nothing to say, a summary) still
 *  used tokens. */
export class UsageStore {
  constructor(private readonly sql: Sql) {}

  /** `estimatedUsd`: the turn's estimate when the engine reports tokens only (Codex), kept here too because a dropped reply
   *  has no message to hold it. */
  async record(input: { conversationId: string; agentId: string; messageId?: string | null; kind?: UsageKind; usage: TokenUsage; costUsd: number | null; estimatedUsd?: number | null }): Promise<void> {
    const u = input.usage;
    await this.sql.run(`INSERT INTO turn_usage (id, conversation_id, agent_id, message_id, kind, input_tokens, cache_read_tokens,
      cache_write_tokens, output_tokens, context_tokens, cost_usd, estimated_cost_usd, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
    [randomUUID(), input.conversationId, input.agentId, input.messageId ?? null, input.kind ?? 'turn', u.inputTokens, u.cacheReadTokens,
      u.cacheWriteTokens, u.outputTokens, u.contextTokens, input.costUsd, input.estimatedUsd ?? null, new Date().toISOString()]);
  }

  async conversationTotals(conversationId: string): Promise<UsageTotals> {
    return (await this.sql.one<UsageTotals>(`SELECT ${TOTALS} FROM turn_usage WHERE conversation_id = $1`, [conversationId]))!;
  }

  /** Per agent in a conversation, with the context size of its latest turn. */
  async conversationByAgent(conversationId: string): Promise<(UsageTotals & { agentId: string; lastContextTokens: number })[]> {
    const rows = await this.sql.many<UsageTotals & { agentId: string; lastContextTokens: number | null }>(`SELECT agent_id AS "agentId", ${TOTALS},
        (SELECT context_tokens FROM turn_usage l WHERE l.conversation_id = u.conversation_id AND l.agent_id = u.agent_id AND l.kind = 'turn'
          ORDER BY created_at DESC, id DESC LIMIT 1) AS "lastContextTokens"
      FROM turn_usage u WHERE conversation_id = $1 GROUP BY agent_id, conversation_id ORDER BY "costUsd" DESC`, [conversationId]);
    return rows.map((r) => ({ ...r, lastContextTokens: r.lastContextTokens ?? 0 }));
  }

  async agentTotals(agentId: string): Promise<UsageTotals> {
    return (await this.sql.one<UsageTotals>(`SELECT ${TOTALS} FROM turn_usage WHERE agent_id = $1`, [agentId]))!;
  }

  async deleteConversation(conversationId: string): Promise<void> {
    await this.sql.run('DELETE FROM turn_usage WHERE conversation_id = $1', [conversationId]);
  }
}

/** Share of the input that came from the prompt cache (0–1), or null before any input. */
export function cacheReadShare(t: Pick<UsageTotals, 'inputTokens' | 'cacheReadTokens' | 'cacheWriteTokens'>): number | null {
  const all = t.inputTokens + t.cacheReadTokens + t.cacheWriteTokens;
  return all ? t.cacheReadTokens / all : null;
}

/** When a session's context passes this many tokens, the conversation is summarized and that session starts fresh. */
export const SUMMARY_THRESHOLD = Math.max(10_000, Number(process.env.SUMMARY_THRESHOLD_TOKENS) || 100_000);
