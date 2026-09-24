import Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import type {
  Agent, AgentSession, Approval, ApprovalStatus, Conversation, ConversationKind, ConversationWithMembers,
  Message, MessageBlock, Sender,
} from 'shared';

export type NewAgent = Partial<Omit<Agent, 'id' | 'createdAt' | 'updatedAt' | 'slug'>> & {
  name: string;
  workingDir: string;
};

export interface NewMessage {
  conversationId: string;
  sender: Sender;
  agentId?: string | null;
  text: string;
  blocks?: MessageBlock[];
  costUsd?: number | null;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS agents (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, slug TEXT NOT NULL, avatar TEXT NOT NULL,
  persona TEXT NOT NULL, model TEXT, working_dir TEXT NOT NULL, isolation TEXT NOT NULL,
  repo_path TEXT, branch TEXT, disallowed_tools TEXT NOT NULL, ask_patterns TEXT NOT NULL,
  always_allow TEXT NOT NULL, max_budget_usd REAL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL,
  max_agent_turns INTEGER NOT NULL DEFAULT 4, max_cost_usd REAL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS conversation_members (
  conversation_id TEXT NOT NULL, agent_id TEXT NOT NULL,
  PRIMARY KEY (conversation_id, agent_id)
);
CREATE TABLE IF NOT EXISTS agent_sessions (
  conversation_id TEXT NOT NULL, agent_id TEXT NOT NULL, claude_session_id TEXT,
  last_seen_message_id TEXT, cost_usd REAL NOT NULL DEFAULT 0, updated_at TEXT NOT NULL,
  PRIMARY KEY (conversation_id, agent_id)
);
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL, seq INTEGER NOT NULL,
  sender TEXT NOT NULL, agent_id TEXT, text TEXT NOT NULL, blocks TEXT NOT NULL,
  cost_usd REAL, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS messages_conv_seq ON messages(conversation_id, seq);
CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(text, content='messages', content_rowid='seq');
CREATE TRIGGER IF NOT EXISTS messages_ai AFTER INSERT ON messages BEGIN
  INSERT INTO messages_fts(rowid, text) VALUES (new.seq, new.text);
END;
CREATE TRIGGER IF NOT EXISTS messages_ad AFTER DELETE ON messages BEGIN
  INSERT INTO messages_fts(messages_fts, rowid, text) VALUES ('delete', old.seq, old.text);
END;
CREATE TABLE IF NOT EXISTS approvals (
  id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL, agent_id TEXT NOT NULL,
  tool_name TEXT NOT NULL, input TEXT NOT NULL, status TEXT NOT NULL,
  created_at TEXT NOT NULL, resolved_at TEXT
);
`;

const now = () => new Date().toISOString();
export const slugify = (s: string) =>
  s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'agent';

type AgentRow = {
  id: string; name: string; slug: string; avatar: string; persona: string; model: string | null;
  working_dir: string; isolation: 'dir' | 'worktree'; repo_path: string | null; branch: string | null;
  disallowed_tools: string; ask_patterns: string; always_allow: string; max_budget_usd: number | null;
  created_at: string; updated_at: string;
};
type ConversationRow = {
  id: string; kind: ConversationKind; title: string; max_agent_turns: number;
  max_cost_usd: number | null; created_at: string;
};
type MessageRow = {
  id: string; conversation_id: string; seq: number; sender: Sender; agent_id: string | null;
  text: string; blocks: string; cost_usd: number | null; created_at: string;
};
type SessionRow = {
  conversation_id: string; agent_id: string; claude_session_id: string | null;
  last_seen_message_id: string | null; cost_usd: number; updated_at: string;
};
type ApprovalRow = {
  id: string; conversation_id: string; agent_id: string; tool_name: string; input: string;
  status: ApprovalStatus; created_at: string; resolved_at: string | null;
};

const agentFromRow = (r: AgentRow): Agent => ({
  id: r.id, name: r.name, slug: r.slug, avatar: r.avatar, persona: r.persona, model: r.model,
  workingDir: r.working_dir, isolation: r.isolation, repoPath: r.repo_path, branch: r.branch,
  disallowedTools: JSON.parse(r.disallowed_tools), askPatterns: JSON.parse(r.ask_patterns),
  alwaysAllow: JSON.parse(r.always_allow), maxBudgetUsd: r.max_budget_usd,
  createdAt: r.created_at, updatedAt: r.updated_at,
});
const conversationFromRow = (r: ConversationRow): Conversation => ({
  id: r.id, kind: r.kind, title: r.title, maxAgentTurns: r.max_agent_turns,
  maxCostUsd: r.max_cost_usd, createdAt: r.created_at,
});
const messageFromRow = (r: MessageRow): Message => ({
  id: r.id, conversationId: r.conversation_id, sender: r.sender, agentId: r.agent_id,
  text: r.text, blocks: JSON.parse(r.blocks), costUsd: r.cost_usd, createdAt: r.created_at,
});
const sessionFromRow = (r: SessionRow): AgentSession => ({
  conversationId: r.conversation_id, agentId: r.agent_id, claudeSessionId: r.claude_session_id,
  lastSeenMessageId: r.last_seen_message_id, costUsd: r.cost_usd, updatedAt: r.updated_at,
});
const approvalFromRow = (r: ApprovalRow): Approval => ({
  id: r.id, conversationId: r.conversation_id, agentId: r.agent_id, toolName: r.tool_name,
  input: JSON.parse(r.input), status: r.status, createdAt: r.created_at, resolvedAt: r.resolved_at,
});

export class Db {
  constructor(private readonly sql: Database.Database) {
    sql.pragma('journal_mode = WAL');
    sql.exec(SCHEMA);
  }

  close() { this.sql.close(); }

  // ---- agents
  createAgent(input: NewAgent): Agent {
    const id = randomUUID();
    const ts = now();
    this.sql.prepare(`INSERT INTO agents VALUES (@id,@name,@slug,@avatar,@persona,@model,@working_dir,
      @isolation,@repo_path,@branch,@disallowed_tools,@ask_patterns,@always_allow,@max_budget_usd,@created_at,@updated_at)`)
      .run({
        id, name: input.name, slug: slugify(input.name), avatar: input.avatar ?? '🤖',
        persona: input.persona ?? '', model: input.model ?? null, working_dir: input.workingDir,
        isolation: input.isolation ?? 'dir', repo_path: input.repoPath ?? null, branch: input.branch ?? null,
        disallowed_tools: JSON.stringify(input.disallowedTools ?? []),
        ask_patterns: JSON.stringify(input.askPatterns ?? ['Bash(rm *)', 'Bash(git push *)']),
        always_allow: JSON.stringify(input.alwaysAllow ?? []),
        max_budget_usd: input.maxBudgetUsd ?? null, created_at: ts, updated_at: ts,
      });
    return this.getAgent(id)!;
  }
  getAgent(id: string): Agent | null {
    const r = this.sql.prepare('SELECT * FROM agents WHERE id = ?').get(id) as AgentRow | undefined;
    return r ? agentFromRow(r) : null;
  }
  listAgents(): Agent[] {
    return (this.sql.prepare('SELECT * FROM agents ORDER BY created_at').all() as AgentRow[]).map(agentFromRow);
  }
  updateAgent(id: string, patch: Partial<Omit<Agent, 'id' | 'createdAt' | 'updatedAt' | 'slug'>>): Agent | null {
    const cur = this.getAgent(id);
    if (!cur) return null;
    const next = { ...cur, ...patch, slug: patch.name ? slugify(patch.name) : cur.slug, updatedAt: now() };
    this.sql.prepare(`UPDATE agents SET name=@name, slug=@slug, avatar=@avatar, persona=@persona, model=@model,
      working_dir=@working_dir, isolation=@isolation, repo_path=@repo_path, branch=@branch,
      disallowed_tools=@disallowed_tools, ask_patterns=@ask_patterns, always_allow=@always_allow,
      max_budget_usd=@max_budget_usd, updated_at=@updated_at WHERE id=@id`).run({
      id, name: next.name, slug: next.slug, avatar: next.avatar, persona: next.persona, model: next.model,
      working_dir: next.workingDir, isolation: next.isolation, repo_path: next.repoPath, branch: next.branch,
      disallowed_tools: JSON.stringify(next.disallowedTools), ask_patterns: JSON.stringify(next.askPatterns),
      always_allow: JSON.stringify(next.alwaysAllow), max_budget_usd: next.maxBudgetUsd, updated_at: next.updatedAt,
    });
    return this.getAgent(id);
  }
  /** Direct chats are titled after their single member; keep them in sync on rename. */
  renameDirectConversations(agentId: string, title: string): void {
    for (const conv of this.conversationsForAgent(agentId)) {
      if (conv.kind === 'direct' && conv.members.length === 1) {
        this.sql.prepare('UPDATE conversations SET title = ? WHERE id = ?').run(title, conv.id);
      }
    }
  }
  conversationsForAgent(agentId: string): ConversationWithMembers[] {
    const ids = (this.sql.prepare('SELECT conversation_id AS id FROM conversation_members WHERE agent_id = ?').all(agentId) as { id: string }[]).map((r) => r.id);
    return ids.map((id) => this.getConversation(id)).filter((c): c is ConversationWithMembers => c !== null);
  }
  /** Removes the agent, its memberships, and every conversation it was the sole member of (with messages and sessions). */
  deleteAgent(id: string): void {
    const tx = this.sql.transaction(() => {
      for (const conv of this.conversationsForAgent(id)) {
        if (conv.members.length === 1) this.deleteConversation(conv.id);
      }
      this.sql.prepare('DELETE FROM conversation_members WHERE agent_id = ?').run(id);
      this.sql.prepare('DELETE FROM agent_sessions WHERE agent_id = ?').run(id);
      this.sql.prepare('DELETE FROM approvals WHERE agent_id = ?').run(id);
      this.sql.prepare('DELETE FROM agents WHERE id = ?').run(id);
    });
    tx();
  }

  // ---- conversations
  createConversation(input: { kind: ConversationKind; title: string }): Conversation {
    const id = randomUUID();
    this.sql.prepare('INSERT INTO conversations (id, kind, title, created_at) VALUES (?, ?, ?, ?)')
      .run(id, input.kind, input.title, now());
    return conversationFromRow(this.sql.prepare('SELECT * FROM conversations WHERE id = ?').get(id) as ConversationRow);
  }
  addMember(conversationId: string, agentId: string): void {
    this.sql.prepare('INSERT OR IGNORE INTO conversation_members VALUES (?, ?)').run(conversationId, agentId);
  }
  private members(conversationId: string): Agent[] {
    return (this.sql.prepare(
      'SELECT a.* FROM agents a JOIN conversation_members m ON m.agent_id = a.id WHERE m.conversation_id = ? ORDER BY a.created_at',
    ).all(conversationId) as AgentRow[]).map(agentFromRow);
  }
  getConversation(id: string): ConversationWithMembers | null {
    const r = this.sql.prepare('SELECT * FROM conversations WHERE id = ?').get(id) as ConversationRow | undefined;
    return r ? { ...conversationFromRow(r), members: this.members(id) } : null;
  }
  deleteConversation(id: string): void {
    this.sql.prepare('DELETE FROM messages WHERE conversation_id = ?').run(id);
    this.sql.prepare('DELETE FROM approvals WHERE conversation_id = ?').run(id);
    this.sql.prepare('DELETE FROM agent_sessions WHERE conversation_id = ?').run(id);
    this.sql.prepare('DELETE FROM conversation_members WHERE conversation_id = ?').run(id);
    this.sql.prepare('DELETE FROM conversations WHERE id = ?').run(id);
  }
  listConversations(): ConversationWithMembers[] {
    return (this.sql.prepare('SELECT * FROM conversations ORDER BY created_at').all() as ConversationRow[])
      .map((r) => ({ ...conversationFromRow(r), members: this.members(r.id) }));
  }
  updateConversation(id: string, patch: { maxAgentTurns?: number; maxCostUsd?: number | null }): Conversation | null {
    const cur = this.getConversation(id);
    if (!cur) return null;
    this.sql.prepare('UPDATE conversations SET max_agent_turns = ?, max_cost_usd = ? WHERE id = ?').run(
      patch.maxAgentTurns ?? cur.maxAgentTurns, patch.maxCostUsd === undefined ? cur.maxCostUsd : patch.maxCostUsd, id,
    );
    return conversationFromRow(this.sql.prepare('SELECT * FROM conversations WHERE id = ?').get(id) as ConversationRow);
  }
  /** Total spend so far: the sum of every message's cost in the conversation. */
  conversationCost(id: string): number {
    return (this.sql.prepare('SELECT COALESCE(SUM(cost_usd), 0) AS c FROM messages WHERE conversation_id = ?').get(id) as { c: number }).c;
  }

  // ---- messages
  insertMessage(input: NewMessage): Message {
    const id = randomUUID();
    const seq = (this.sql.prepare('SELECT COALESCE(MAX(seq), 0) + 1 AS n FROM messages').get() as { n: number }).n;
    const blocks = input.blocks ?? [{ type: 'text', text: input.text }];
    this.sql.prepare(`INSERT INTO messages (id, conversation_id, seq, sender, agent_id, text, blocks, cost_usd, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, input.conversationId, seq, input.sender, input.agentId ?? null, input.text,
        JSON.stringify(blocks), input.costUsd ?? null, now());
    return messageFromRow(this.sql.prepare('SELECT * FROM messages WHERE id = ?').get(id) as MessageRow);
  }
  listMessages(conversationId: string): Message[] {
    return (this.sql.prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY seq').all(conversationId) as MessageRow[])
      .map(messageFromRow);
  }
  deleteMessages(conversationId: string): void {
    this.sql.prepare('DELETE FROM messages WHERE conversation_id = ?').run(conversationId);
    this.sql.prepare('DELETE FROM approvals WHERE conversation_id = ?').run(conversationId);
  }
  searchMessages(q: string, limit = 50): Message[] {
    const safe = q.replace(/["*]/g, ' ').trim();
    if (!safe) return [];
    return (this.sql.prepare(
      `SELECT m.* FROM messages_fts f JOIN messages m ON m.seq = f.rowid WHERE messages_fts MATCH ? ORDER BY m.seq DESC LIMIT ?`,
    ).all(`"${safe}"`, limit) as MessageRow[]).map(messageFromRow);
  }

  // ---- sessions
  getSession(conversationId: string, agentId: string): AgentSession | null {
    const r = this.sql.prepare('SELECT * FROM agent_sessions WHERE conversation_id = ? AND agent_id = ?')
      .get(conversationId, agentId) as SessionRow | undefined;
    return r ? sessionFromRow(r) : null;
  }
  resetSessions(conversationId: string): void {
    this.sql.prepare('UPDATE agent_sessions SET claude_session_id = NULL, cost_usd = 0, last_seen_message_id = NULL, updated_at = ? WHERE conversation_id = ?')
      .run(now(), conversationId);
  }
  /** costUsd is the SDK's cumulative total for the current Claude session (set, not added). */
  upsertSession(input: {
    conversationId: string; agentId: string; claudeSessionId?: string | null;
    costUsd?: number; lastSeenMessageId?: string | null;
  }): AgentSession {
    const existing = this.getSession(input.conversationId, input.agentId);
    const next: SessionRow = {
      conversation_id: input.conversationId,
      agent_id: input.agentId,
      claude_session_id: input.claudeSessionId === undefined ? (existing?.claudeSessionId ?? null) : input.claudeSessionId,
      last_seen_message_id: input.lastSeenMessageId === undefined ? (existing?.lastSeenMessageId ?? null) : input.lastSeenMessageId,
      cost_usd: input.costUsd ?? existing?.costUsd ?? 0,
      updated_at: now(),
    };
    this.sql.prepare(`INSERT OR REPLACE INTO agent_sessions VALUES (@conversation_id,@agent_id,@claude_session_id,
      @last_seen_message_id,@cost_usd,@updated_at)`).run(next);
    return sessionFromRow(next);
  }

  // ---- approvals
  insertApproval(input: { conversationId: string; agentId: string; toolName: string; input: unknown }): Approval {
    const id = randomUUID();
    this.sql.prepare(`INSERT INTO approvals (id, conversation_id, agent_id, tool_name, input, status, created_at, resolved_at)
      VALUES (?, ?, ?, ?, ?, 'pending', ?, NULL)`)
      .run(id, input.conversationId, input.agentId, input.toolName, JSON.stringify(input.input ?? {}), now());
    return this.getApproval(id)!;
  }
  getApproval(id: string): Approval | null {
    const r = this.sql.prepare('SELECT * FROM approvals WHERE id = ?').get(id) as ApprovalRow | undefined;
    return r ? approvalFromRow(r) : null;
  }
  /** Marks a pending approval. Returns null when it doesn't exist or was already resolved (the row is left alone). */
  resolveApproval(id: string, status: Exclude<ApprovalStatus, 'pending'>): Approval | null {
    const { changes } = this.sql.prepare(`UPDATE approvals SET status = ?, resolved_at = ? WHERE id = ? AND status = 'pending'`).run(status, now(), id);
    return changes ? this.getApproval(id) : null;
  }
  listApprovals(status: ApprovalStatus, conversationId?: string): Approval[] {
    const rows = conversationId
      ? this.sql.prepare('SELECT * FROM approvals WHERE status = ? AND conversation_id = ? ORDER BY created_at').all(status, conversationId)
      : this.sql.prepare('SELECT * FROM approvals WHERE status = ? ORDER BY created_at').all(status);
    return (rows as ApprovalRow[]).map(approvalFromRow);
  }
}

export function openDb(path: string): Db {
  return new Db(new Database(path));
}
