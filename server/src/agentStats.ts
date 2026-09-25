import type Database from 'better-sqlite3';
import type { AgentOverview, ConversationKind } from 'shared';
import type { TaskStore } from './tasks.ts';
import type { UsageStore } from './usage.ts';

const RECENT = 15;
const DONE = 20;

/** Cost, recent replies and tasks for one agent, across every conversation and workspace. */
export function agentOverview(sql: Database.Database, tasks: TaskStore, usage: UsageStore, agentId: string, now = new Date()): AgentOverview {
  const since7d = new Date(now.getTime() - 7 * 24 * 3600 * 1000).toISOString();
  const totals = sql.prepare(`SELECT COALESCE(SUM(cost_usd), 0) AS usd, COUNT(*) AS n,
      COALESCE(SUM(CASE WHEN created_at >= ? THEN cost_usd END), 0) AS week
    FROM messages WHERE sender = 'agent' AND agent_id = ?`).get(since7d, agentId) as { usd: number; n: number; week: number };

  const byConversation = (sql.prepare(`SELECT m.conversation_id AS conversationId, c.title, c.kind,
      COALESCE(SUM(m.cost_usd), 0) AS usd, COUNT(*) AS replies
    FROM messages m JOIN conversations c ON c.id = m.conversation_id
    WHERE m.sender = 'agent' AND m.agent_id = ?
    GROUP BY m.conversation_id ORDER BY usd DESC`).all(agentId) as AgentOverview['cost']['byConversation']);

  const recent = (sql.prepare(`SELECT m.id AS messageId, m.conversation_id AS conversationId, c.title, c.kind, m.text,
      m.cost_usd AS costUsd, m.created_at AS createdAt
    FROM messages m JOIN conversations c ON c.id = m.conversation_id
    WHERE m.sender = 'agent' AND m.agent_id = ?
    ORDER BY m.created_at DESC, m.seq DESC LIMIT ?`).all(agentId, RECENT) as (AgentOverview['recent'][number] & { kind: ConversationKind })[])
    .map((r) => ({ ...r, text: r.text.length > 280 ? `${r.text.slice(0, 280)}…` : r.text }));

  const assigned = tasks.listAssignedTo(agentId);
  return {
    usage: usage.agentTotals(agentId),
    cost: { totalUsd: totals.usd, last7dUsd: totals.week, replies: totals.n, byConversation },
    recent,
    tasks: {
      open: assigned.filter((t) => t.status !== 'done'),
      done: assigned.filter((t) => t.status === 'done').slice(0, DONE),
    },
  };
}
