import type { AgentOverview, ConversationKind, WorkspaceCost } from 'shared';
import type { Sql } from './pg.ts';
import type { TaskStore } from './tasks.ts';
import type { UsageStore } from './usage.ts';

const RECENT = 100;
const DONE = 100;

/** Cost, recent replies and tasks for one agent, across every conversation and workspace. */
export async function agentOverview(sql: Sql, tasks: TaskStore, usage: UsageStore, agentId: string, now = new Date()): Promise<AgentOverview> {
  const since7d = new Date(now.getTime() - 7 * 24 * 3600 * 1000).toISOString();
  const totals = (await sql.one<{ usd: number; n: number; week: number }>(`SELECT COALESCE(SUM(cost_usd), 0) AS usd, COUNT(*) AS n,
      COALESCE(SUM(CASE WHEN created_at >= $1 THEN cost_usd END), 0) AS week
    FROM messages WHERE sender = 'agent' AND agent_id = $2`, [since7d, agentId]))!;

  const byConversation = await sql.many<AgentOverview['cost']['byConversation'][number]>(`SELECT m.conversation_id AS "conversationId", c.title, c.kind,
      COALESCE(SUM(m.cost_usd), 0) AS usd, COUNT(*) AS replies
    FROM messages m JOIN conversations c ON c.id = m.conversation_id
    WHERE m.sender = 'agent' AND m.agent_id = $1
    GROUP BY m.conversation_id, c.title, c.kind ORDER BY usd DESC`, [agentId]);

  const recent = (await sql.many<AgentOverview['recent'][number] & { kind: ConversationKind }>(`SELECT m.id AS "messageId", m.conversation_id AS "conversationId", c.title, c.kind, m.text,
      m.cost_usd AS "costUsd", m.created_at AS "createdAt"
    FROM messages m JOIN conversations c ON c.id = m.conversation_id
    WHERE m.sender = 'agent' AND m.agent_id = $1
    ORDER BY m.created_at DESC, m.seq DESC LIMIT $2`, [agentId, RECENT]))
    .map((r) => ({ ...r, text: r.text.length > 280 ? `${r.text.slice(0, 280)}…` : r.text }));

  const assigned = await tasks.listAssignedTo(agentId);
  return {
    usage: await usage.agentTotals(agentId),
    cost: { totalUsd: totals.usd, last7dUsd: totals.week, replies: totals.n, byConversation },
    recent,
    tasks: {
      open: assigned.filter((t) => t.status !== 'done'),
      done: assigned.filter((t) => t.status === 'done').slice(0, DONE),
    },
  };
}

/** What the agents' replies in one workspace's channels cost: totals, the last 7 days, and per channel. */
export async function workspaceCost(sql: Sql, workspaceId: string, now = new Date()): Promise<WorkspaceCost> {
  const since7d = new Date(now.getTime() - 7 * 24 * 3600 * 1000).toISOString();
  const totals = (await sql.one<{ usd: number; n: number; week: number }>(`SELECT COALESCE(SUM(m.cost_usd), 0) AS usd, COUNT(*) AS n,
      COALESCE(SUM(CASE WHEN m.created_at >= $1 THEN m.cost_usd END), 0) AS week
    FROM messages m JOIN conversations c ON c.id = m.conversation_id
    WHERE m.sender = 'agent' AND c.workspace_id = $2`, [since7d, workspaceId]))!;
  const byChannel = await sql.many<WorkspaceCost['byChannel'][number]>(`SELECT m.conversation_id AS "conversationId", c.title,
      COALESCE(SUM(m.cost_usd), 0) AS usd, COUNT(*) AS replies, (c.archived_at IS NOT NULL) AS archived
    FROM messages m JOIN conversations c ON c.id = m.conversation_id
    WHERE m.sender = 'agent' AND c.workspace_id = $1
    GROUP BY m.conversation_id, c.title, c.archived_at ORDER BY usd DESC, replies DESC`, [workspaceId]);
  return { totalUsd: Number(totals.usd), last7dUsd: Number(totals.week), replies: Number(totals.n), byChannel: byChannel.map((r) => ({ ...r, usd: Number(r.usd), replies: Number(r.replies) })) };
}
