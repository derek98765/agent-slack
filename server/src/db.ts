import { randomUUID } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type {
  Agent, AgentSession, Approval, ApprovalStatus, Conversation, ConversationKind, ConversationMode, ConversationWithMembers,
  Message, MessageBlock, MessageKind, Sender, Workspace, Worktree,
} from 'shared';
import { AgentStore, slugify, type AgentPatch, type NewAgent } from './agents.ts';
import { migrate, openSql, openTestSql, type Sql } from './pg.ts';
import { UsageStore } from './usage.ts';
import { SummaryStore } from './summaries.ts';

export { slugify };
export type { NewAgent, Sql };

export interface NewMessage {
  conversationId: string;
  sender: Sender;
  agentId?: string | null;
  kind?: MessageKind;
  text: string;
  blocks?: MessageBlock[];
  costUsd?: number | null;
}

/** Settings keys. `selected_workspace_id` is server-side so a DM turn knows which workspace to run in. */
export type SettingKey = 'selected_workspace_id' | 'display_name' | 'user_avatar' | 'seeded';

const now = () => new Date().toISOString();

/** A stable, readable color from an id, for workspace (and later agent) placeholders. */
const PALETTE = ['#E01E5A', '#36C5F0', '#2EB67D', '#ECB22E', '#4A154B', '#1264A3', '#E8912D', '#611F69', '#007A5A', '#D65C9D'];
export function colorFor(id: string): string {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

type ConversationRow = {
  id: string; kind: ConversationKind; title: string; max_agent_turns: number;
  max_cost_usd: number | null; orchestrator_id: string | null; workspace_id: string | null; branch: string | null;
  cwd_override: string | null; mode: ConversationMode; discuss_rounds: number; created_at: string;
};
/** A conversation row with its member ids (comma-joined) and task id, from one query. */
type ConversationFullRow = ConversationRow & { member_ids: string | null; task_id: string | null };
type MessageRow = {
  id: string; conversation_id: string; seq: number; sender: Sender; agent_id: string | null; kind: MessageKind;
  text: string; blocks: string; cost_usd: number | null; created_at: string;
};
type SessionRow = {
  conversation_id: string; agent_id: string; workspace_id: string; claude_session_id: string | null;
  last_seen_message_id: string | null; cost_usd: number; updated_at: string;
};
type WorkspaceRow = { id: string; name: string; path: string; color: string; logo: string; created_at: string };
type WorktreeRow = { workspace_id: string; branch: string; path: string; created_at: string };
type ApprovalRow = {
  id: string; conversation_id: string; agent_id: string; tool_name: string; input: string;
  status: ApprovalStatus; created_at: string; resolved_at: string | null;
};

const conversationFromRow = (r: ConversationRow): Conversation => ({
  id: r.id, kind: r.kind, title: r.title, maxAgentTurns: r.max_agent_turns,
  maxCostUsd: r.max_cost_usd, orchestratorId: r.orchestrator_id, workspaceId: r.workspace_id, branch: r.branch,
  cwdOverride: r.cwd_override, mode: r.mode, discussRounds: r.discuss_rounds, createdAt: r.created_at,
});
const workspaceFromRow = (r: WorkspaceRow): Workspace => ({ id: r.id, name: r.name, path: r.path, color: r.color, logo: r.logo ?? '', createdAt: r.created_at });
const messageFromRow = (r: MessageRow): Message => ({
  id: r.id, conversationId: r.conversation_id, sender: r.sender, agentId: r.agent_id, kind: r.kind,
  text: r.text, blocks: JSON.parse(r.blocks), costUsd: r.cost_usd, createdAt: r.created_at,
});
const sessionFromRow = (r: SessionRow): AgentSession => ({
  conversationId: r.conversation_id, agentId: r.agent_id, workspaceId: r.workspace_id, claudeSessionId: r.claude_session_id,
  lastSeenMessageId: r.last_seen_message_id, costUsd: r.cost_usd, updatedAt: r.updated_at,
});
const approvalFromRow = (r: ApprovalRow): Approval => ({
  id: r.id, conversationId: r.conversation_id, agentId: r.agent_id, toolName: r.tool_name,
  input: JSON.parse(r.input), status: r.status, createdAt: r.created_at, resolvedAt: r.resolved_at,
});

/** Conversations with their members and task in one round trip (members are looked up in the agent files after). */
const CONVERSATIONS = `SELECT c.*,
    (SELECT string_agg(m.agent_id, ',') FROM conversation_members m WHERE m.conversation_id = c.id) AS member_ids,
    (SELECT t.id FROM tasks t WHERE t.conversation_id = c.id LIMIT 1) AS task_id
  FROM conversations c`;

/** The data layer: Postgres for conversations, messages, sessions and approvals; AGENT.md files for agents. */
export class Db {
  /** Tokens per turn (stage 19). */
  readonly usage: UsageStore;
  /** Rolling summaries of long conversations (stage 19). */
  readonly summaries: SummaryStore;
  constructor(readonly sql: Sql, readonly agents: AgentStore) {
    this.usage = new UsageStore(sql);
    this.summaries = new SummaryStore(sql);
  }

  /** First boot after stage 9: everything that existed lands in one "Default" workspace. Its folder is the most common
   *  old per-agent workingDir, else `fallbackPath`. Channels and session rows without a workspace move into it. Returns it. */
  async ensureDefaultWorkspace(fallbackPath: string): Promise<Workspace | null> {
    if ((await this.listWorkspaces()).length) return null;
    const stale = await this.sql.one("SELECT 1 FROM conversations WHERE kind = 'group' AND workspace_id IS NULL LIMIT 1")
      || await this.sql.one("SELECT 1 FROM agent_sessions WHERE workspace_id = '' LIMIT 1")
      || this.agents.legacyWorkingDirs().length;
    if (!stale) return null;
    const counts = new Map<string, number>();
    for (const dir of this.agents.legacyWorkingDirs()) counts.set(dir, (counts.get(dir) ?? 0) + 1);
    const path = [...counts.entries()].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))[0]?.[0] ?? fallbackPath;
    const ws = await this.createWorkspace({ name: 'Default', path });
    await this.sql.run("UPDATE conversations SET workspace_id = $1 WHERE kind = 'group' AND workspace_id IS NULL", [ws.id]);
    await this.sql.run("UPDATE agent_sessions SET workspace_id = $1 WHERE workspace_id = ''", [ws.id]);
    await this.setSetting('selected_workspace_id', ws.id);
    return ws;
  }

  close(): Promise<void> { return this.sql.close(); }

  // ---- agents (files; see agents.ts)
  createAgent(input: NewAgent): Agent { return this.agents.create(input); }
  getAgent(id: string): Agent | null { return this.agents.get(id); }
  listAgents(): Agent[] { return this.agents.list(); }
  updateAgent(id: string, patch: AgentPatch): Agent | null { return this.agents.update(id, patch); }
  /** Direct chats are titled after their single member; keep them in sync on rename. */
  async renameDirectConversations(agentId: string, title: string): Promise<void> {
    for (const conv of await this.conversationsForAgent(agentId)) {
      if (conv.kind === 'direct' && conv.members.length === 1) {
        await this.sql.run('UPDATE conversations SET title = $1 WHERE id = $2', [title, conv.id]);
      }
    }
  }
  conversationsForAgent(agentId: string): Promise<ConversationWithMembers[]> {
    return this.loadConversations('WHERE c.id IN (SELECT conversation_id FROM conversation_members WHERE agent_id = $1) ORDER BY c.created_at', [agentId]);
  }
  /** Removes the agent file, its memberships, and every conversation it was the sole member of (with messages and sessions). */
  async deleteAgent(id: string): Promise<void> {
    await this.sql.tx(async () => {
      for (const conv of await this.conversationsForAgent(id)) {
        if (conv.members.length === 1) await this.deleteConversation(conv.id);
      }
      await this.sql.run('DELETE FROM conversation_members WHERE agent_id = $1', [id]);
      await this.sql.run('DELETE FROM agent_sessions WHERE agent_id = $1', [id]);
      await this.sql.run('DELETE FROM approvals WHERE agent_id = $1', [id]);
      await this.sql.run('UPDATE conversations SET orchestrator_id = NULL WHERE orchestrator_id = $1', [id]);
    });
    this.agents.delete(id);
  }

  // ---- conversations
  async createConversation(input: { kind: ConversationKind; title: string; workspaceId?: string | null; branch?: string | null; mode?: ConversationMode }): Promise<Conversation> {
    const r = await this.sql.one<ConversationRow>(`INSERT INTO conversations (id, kind, title, workspace_id, branch, mode, created_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
    [randomUUID(), input.kind, input.title, input.workspaceId ?? null, input.branch ?? null, input.mode ?? 'work', now()]);
    return conversationFromRow(r!);
  }
  async addMember(conversationId: string, agentId: string): Promise<void> {
    await this.sql.run('INSERT INTO conversation_members (conversation_id, agent_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [conversationId, agentId]);
  }
  async removeMember(conversationId: string, agentId: string): Promise<void> {
    await this.sql.run('DELETE FROM conversation_members WHERE conversation_id = $1 AND agent_id = $2', [conversationId, agentId]);
  }
  /** Members whose AGENT.md still exists, in creation order. A membership pointing at a missing file is simply skipped. */
  private withMembers(r: ConversationFullRow): ConversationWithMembers {
    const ids = r.member_ids ? r.member_ids.split(',') : [];
    const members = ids.map((id) => this.agents.get(id)).filter((a): a is Agent => a !== null)
      .sort((x, y) => x.createdAt.localeCompare(y.createdAt) || x.name.localeCompare(y.name));
    return { ...conversationFromRow(r), members, taskId: r.task_id };
  }
  private async loadConversations(where: string, params: (string | null)[] = []): Promise<ConversationWithMembers[]> {
    return (await this.sql.many<ConversationFullRow>(`${CONVERSATIONS} ${where}`, params)).map((r) => this.withMembers(r));
  }
  async getConversation(id: string): Promise<ConversationWithMembers | null> {
    return (await this.loadConversations('WHERE c.id = $1', [id]))[0] ?? null;
  }
  async deleteConversation(id: string): Promise<void> {
    await this.sql.tx(async () => {
      await this.usage.deleteConversation(id);
      await this.summaries.delete(id);
      await this.sql.run('DELETE FROM messages WHERE conversation_id = $1', [id]);
      await this.sql.run('DELETE FROM approvals WHERE conversation_id = $1', [id]);
      await this.sql.run('DELETE FROM agent_sessions WHERE conversation_id = $1', [id]);
      await this.sql.run('DELETE FROM conversation_members WHERE conversation_id = $1', [id]);
      await this.sql.run('DELETE FROM conversations WHERE id = $1', [id]);
    });
  }
  listConversations(): Promise<ConversationWithMembers[]> {
    return this.loadConversations('ORDER BY c.created_at');
  }
  async updateConversation(id: string, patch: {
    maxAgentTurns?: number; maxCostUsd?: number | null; orchestratorId?: string | null; branch?: string | null; cwdOverride?: string | null;
    mode?: ConversationMode; discussRounds?: number;
  }): Promise<Conversation | null> {
    const cur = await this.getConversation(id);
    if (!cur) return null;
    const pick = <T,>(v: T | undefined, have: T): T => (v === undefined ? have : v);
    const r = await this.sql.one<ConversationRow>(`UPDATE conversations SET max_agent_turns = $1, max_cost_usd = $2, orchestrator_id = $3, branch = $4,
      cwd_override = $5, mode = $6, discuss_rounds = $7 WHERE id = $8 RETURNING *`, [
      patch.maxAgentTurns ?? cur.maxAgentTurns, pick(patch.maxCostUsd, cur.maxCostUsd), pick(patch.orchestratorId, cur.orchestratorId),
      pick(patch.branch, cur.branch), pick(patch.cwdOverride, cur.cwdOverride), patch.mode ?? cur.mode, patch.discussRounds ?? cur.discussRounds, id,
    ]);
    return r ? conversationFromRow(r) : null;
  }
  /** Channels of one workspace (DMs have none). */
  conversationsInWorkspace(workspaceId: string): Promise<ConversationWithMembers[]> {
    return this.loadConversations('WHERE c.workspace_id = $1 ORDER BY c.created_at', [workspaceId]);
  }
  /** Total spend so far: the sum of every message's cost in the conversation. */
  async conversationCost(id: string): Promise<number> {
    return (await this.sql.one<{ c: number }>('SELECT COALESCE(SUM(cost_usd), 0) AS c FROM messages WHERE conversation_id = $1', [id]))!.c;
  }

  // ---- messages
  async insertMessage(input: NewMessage): Promise<Message> {
    const blocks = input.blocks ?? [{ type: 'text', text: input.text }];
    const r = await this.sql.one<MessageRow>(`INSERT INTO messages (id, conversation_id, sender, agent_id, kind, text, blocks, cost_usd, created_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING ${MESSAGE_COLUMNS}`,
    [randomUUID(), input.conversationId, input.sender, input.agentId ?? null, input.kind ?? 'chat', input.text,
      JSON.stringify(blocks), input.costUsd ?? null, now()]);
    return messageFromRow(r!);
  }
  /** The newest message of every conversation that has one. */
  async lastMessages(): Promise<Map<string, Message>> {
    const rows = await this.sql.many<MessageRow>(`SELECT DISTINCT ON (conversation_id) ${MESSAGE_COLUMNS} FROM messages
      ORDER BY conversation_id, seq DESC`);
    return new Map(rows.map((r) => [r.conversation_id, messageFromRow(r)]));
  }
  async deleteMessage(id: string): Promise<void> {
    await this.sql.run('DELETE FROM messages WHERE id = $1', [id]);
  }
  /** The conversation's messages in order. `afterSeq` keeps only newer ones; `last` keeps only the newest n. */
  async listMessages(conversationId: string, opts: { afterSeq?: number; last?: number } = {}): Promise<Message[]> {
    const rows = opts.last !== undefined
      ? (await this.sql.many<MessageRow>(`SELECT ${MESSAGE_COLUMNS} FROM messages WHERE conversation_id = $1 AND seq > $2 ORDER BY seq DESC LIMIT $3`,
        [conversationId, opts.afterSeq ?? 0, opts.last])).reverse()
      : await this.sql.many<MessageRow>(`SELECT ${MESSAGE_COLUMNS} FROM messages WHERE conversation_id = $1 AND seq > $2 ORDER BY seq`,
        [conversationId, opts.afterSeq ?? 0]);
    return rows.map(messageFromRow);
  }
  async deleteMessages(conversationId: string): Promise<void> {
    await this.sql.tx(async () => {
      await this.summaries.delete(conversationId);
      await this.sql.run('DELETE FROM messages WHERE conversation_id = $1', [conversationId]);
      await this.sql.run('DELETE FROM approvals WHERE conversation_id = $1', [conversationId]);
    });
  }
  async searchMessages(q: string, limit = 50): Promise<Message[]> {
    // Every word must appear, in any order. Each is quoted as a literal lexeme so punctuation can't change the query.
    const words = q.toLowerCase().split(/[^\p{L}\p{N}_]+/u).filter(Boolean);
    if (!words.length) return [];
    const query = words.map((w) => `'${w}'`).join(' & ');
    return (await this.sql.many<MessageRow>(`SELECT ${MESSAGE_COLUMNS} FROM messages WHERE tsv @@ to_tsquery('simple', $1) ORDER BY seq DESC LIMIT $2`,
      [query, limit])).map(messageFromRow);
  }

  // ---- sessions (scoped: one per conversation, agent and workspace; '' when there is no workspace at all)
  async getSession(conversationId: string, agentId: string, workspaceId = ''): Promise<AgentSession | null> {
    const r = await this.sql.one<SessionRow>('SELECT * FROM agent_sessions WHERE conversation_id = $1 AND agent_id = $2 AND workspace_id = $3',
      [conversationId, agentId, workspaceId]);
    return r ? sessionFromRow(r) : null;
  }
  /** Forgets every session of one agent, in every conversation: after an engine switch it starts fresh and re-reads history. */
  async resetAgentSessions(agentId: string): Promise<void> {
    await this.sql.run('UPDATE agent_sessions SET claude_session_id = NULL, cost_usd = 0, last_seen_message_id = NULL, updated_at = $1 WHERE agent_id = $2',
      [now(), agentId]);
  }
  /** Forgets every Claude session of the conversation, in every workspace. */
  async resetSessions(conversationId: string): Promise<void> {
    await this.sql.run('UPDATE agent_sessions SET claude_session_id = NULL, cost_usd = 0, last_seen_message_id = NULL, updated_at = $1 WHERE conversation_id = $2',
      [now(), conversationId]);
  }
  /** costUsd is the SDK's cumulative total for the current Claude session (set, not added). A field left undefined keeps
   *  its stored value; done in one statement so two turns finishing together can't lose each other's fields. */
  async upsertSession(input: {
    conversationId: string; agentId: string; workspaceId?: string; claudeSessionId?: string | null;
    costUsd?: number; lastSeenMessageId?: string | null;
  }): Promise<AgentSession> {
    const r = await this.sql.one<SessionRow>(`INSERT INTO agent_sessions AS s
        (conversation_id, agent_id, workspace_id, claude_session_id, last_seen_message_id, cost_usd, updated_at)
      VALUES ($1, $2, $3, $5, $7, COALESCE($9::double precision, 0), $10)
      ON CONFLICT (conversation_id, agent_id, workspace_id) DO UPDATE SET
        claude_session_id = CASE WHEN $4 THEN s.claude_session_id ELSE EXCLUDED.claude_session_id END,
        last_seen_message_id = CASE WHEN $6 THEN s.last_seen_message_id ELSE EXCLUDED.last_seen_message_id END,
        cost_usd = CASE WHEN $8 THEN s.cost_usd ELSE EXCLUDED.cost_usd END,
        updated_at = EXCLUDED.updated_at
      RETURNING *`, [
      input.conversationId, input.agentId, input.workspaceId ?? '',
      input.claudeSessionId === undefined, input.claudeSessionId ?? null,
      input.lastSeenMessageId === undefined, input.lastSeenMessageId ?? null,
      input.costUsd === undefined, input.costUsd ?? null, now(),
    ]);
    return sessionFromRow(r!);
  }

  // ---- workspaces, worktrees, settings
  async createWorkspace(input: { name: string; path: string; color?: string }): Promise<Workspace> {
    const id = randomUUID();
    const r = await this.sql.one<WorkspaceRow>('INSERT INTO workspaces (id, name, path, color, created_at) VALUES ($1, $2, $3, $4, $5) RETURNING *',
      [id, input.name, input.path, input.color ?? colorFor(id), now()]);
    return workspaceFromRow(r!);
  }
  async getWorkspace(id: string): Promise<Workspace | null> {
    const r = await this.sql.one<WorkspaceRow>('SELECT * FROM workspaces WHERE id = $1', [id]);
    return r ? workspaceFromRow(r) : null;
  }
  async listWorkspaces(): Promise<Workspace[]> {
    return (await this.sql.many<WorkspaceRow>('SELECT * FROM workspaces ORDER BY created_at')).map(workspaceFromRow);
  }
  async updateWorkspace(id: string, patch: { name?: string; color?: string; logo?: string }): Promise<Workspace | null> {
    const cur = await this.getWorkspace(id);
    if (!cur) return null;
    const r = await this.sql.one<WorkspaceRow>('UPDATE workspaces SET name = $1, color = $2, logo = $3 WHERE id = $4 RETURNING *',
      [patch.name ?? cur.name, patch.color ?? cur.color, patch.logo ?? cur.logo, id]);
    return r ? workspaceFromRow(r) : null;
  }
  /** Removes the workspace, its worktree rows, and its channels (with their history). Sessions of DMs in it are dropped too. */
  async deleteWorkspace(id: string): Promise<void> {
    await this.sql.tx(async () => {
      for (const conv of await this.conversationsInWorkspace(id)) await this.deleteConversation(conv.id);
      await this.sql.run('DELETE FROM agent_sessions WHERE workspace_id = $1', [id]);
      await this.sql.run('DELETE FROM worktrees WHERE workspace_id = $1', [id]);
      await this.sql.run('DELETE FROM workspaces WHERE id = $1', [id]);
      await this.sql.run("DELETE FROM settings WHERE key = 'selected_workspace_id' AND value = $1", [id]);
    });
  }
  async registerWorktree(input: { workspaceId: string; branch: string; path: string }): Promise<void> {
    await this.sql.run(`INSERT INTO worktrees (workspace_id, branch, path, created_at) VALUES ($1, $2, $3, $4)
      ON CONFLICT (workspace_id, branch) DO UPDATE SET path = EXCLUDED.path, created_at = EXCLUDED.created_at`,
    [input.workspaceId, input.branch, input.path, now()]);
  }
  async getWorktree(workspaceId: string, branch: string): Promise<Omit<Worktree, 'exists'> | null> {
    const r = await this.sql.one<WorktreeRow>('SELECT * FROM worktrees WHERE workspace_id = $1 AND branch = $2', [workspaceId, branch]);
    return r ? { workspaceId: r.workspace_id, branch: r.branch, path: r.path, createdAt: r.created_at } : null;
  }
  async listWorktrees(workspaceId: string): Promise<Omit<Worktree, 'exists'>[]> {
    return (await this.sql.many<WorktreeRow>('SELECT * FROM worktrees WHERE workspace_id = $1 ORDER BY created_at', [workspaceId]))
      .map((r) => ({ workspaceId: r.workspace_id, branch: r.branch, path: r.path, createdAt: r.created_at }));
  }
  async unregisterWorktree(workspaceId: string, branch: string): Promise<void> {
    await this.sql.run('DELETE FROM worktrees WHERE workspace_id = $1 AND branch = $2', [workspaceId, branch]);
  }
  async getSetting(key: SettingKey): Promise<string | null> {
    return (await this.sql.one<{ value: string }>('SELECT value FROM settings WHERE key = $1', [key]))?.value ?? null;
  }
  async setSetting(key: SettingKey, value: string | null): Promise<void> {
    if (value === null) await this.sql.run('DELETE FROM settings WHERE key = $1', [key]);
    else await this.sql.run('INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [key, value]);
  }

  // ---- approvals
  async insertApproval(input: { conversationId: string; agentId: string; toolName: string; input: unknown }): Promise<Approval> {
    const r = await this.sql.one<ApprovalRow>(`INSERT INTO approvals (id, conversation_id, agent_id, tool_name, input, status, created_at, resolved_at)
      VALUES ($1, $2, $3, $4, $5, 'pending', $6, NULL) RETURNING *`,
    [randomUUID(), input.conversationId, input.agentId, input.toolName, JSON.stringify(input.input ?? {}), now()]);
    return approvalFromRow(r!);
  }
  async getApproval(id: string): Promise<Approval | null> {
    const r = await this.sql.one<ApprovalRow>('SELECT * FROM approvals WHERE id = $1', [id]);
    return r ? approvalFromRow(r) : null;
  }
  /** Marks a pending approval. Returns null when it doesn't exist or was already resolved (the row is left alone). */
  async resolveApproval(id: string, status: Exclude<ApprovalStatus, 'pending'>): Promise<Approval | null> {
    const r = await this.sql.one<ApprovalRow>(`UPDATE approvals SET status = $1, resolved_at = $2 WHERE id = $3 AND status = 'pending' RETURNING *`,
      [status, now(), id]);
    return r ? approvalFromRow(r) : null;
  }
  async listApprovals(status: ApprovalStatus, conversationId?: string): Promise<Approval[]> {
    const rows = conversationId
      ? await this.sql.many<ApprovalRow>('SELECT * FROM approvals WHERE status = $1 AND conversation_id = $2 ORDER BY created_at', [status, conversationId])
      : await this.sql.many<ApprovalRow>('SELECT * FROM approvals WHERE status = $1 ORDER BY created_at', [status]);
    return rows.map(approvalFromRow);
  }
}

/** Every column but the search vector, which is only for the WHERE clause. */
const MESSAGE_COLUMNS = 'id, conversation_id, seq, sender, agent_id, kind, text, blocks, cost_usd, created_at';

/** Opens the database (`DATABASE_URL`, else PGlite in `pgDir`) and brings its schema up to date. `agentsDir` is where
 *  AGENT.md files live (data/agents). */
export async function openDb(pgDir: string, agentsDir: string): Promise<Db> {
  const sql = await openSql(pgDir);
  await migrate(sql);
  return new Db(sql, new AgentStore(agentsDir));
}

/** A fresh in-memory database for a test. `agentsDir` omitted → a throwaway temp folder. */
export async function openTestDb(agentsDir?: string): Promise<Db> {
  return new Db(await openTestSql(), new AgentStore(agentsDir ?? mkdtempSync(join(tmpdir(), 'agents-'))));
}
