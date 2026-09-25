import Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type {
  Agent, AgentSession, Approval, ApprovalStatus, Conversation, ConversationKind, ConversationMode, ConversationWithMembers,
  Message, MessageBlock, MessageKind, Sender, Workspace, Worktree,
} from 'shared';
import { AgentStore, migrateAgentsTable, slugify, type AgentPatch, type NewAgent } from './agents.ts';
import { ensureTaskSchema } from './tasks.ts';
import { UsageStore } from './usage.ts';
import { SummaryStore } from './summaries.ts';

export { slugify };
export type { NewAgent };

export interface NewMessage {
  conversationId: string;
  sender: Sender;
  agentId?: string | null;
  kind?: MessageKind;
  text: string;
  blocks?: MessageBlock[];
  costUsd?: number | null;
}

/** Additive schema changes for databases created before the column existed. */
const COLUMNS: { table: string; column: string; ddl: string }[] = [
  { table: 'messages', column: 'kind', ddl: "TEXT NOT NULL DEFAULT 'chat'" },
  { table: 'conversations', column: 'orchestrator_id', ddl: 'TEXT' },
  { table: 'conversations', column: 'workspace_id', ddl: 'TEXT' },
  { table: 'conversations', column: 'branch', ddl: 'TEXT' },
  { table: 'conversations', column: 'cwd_override', ddl: 'TEXT' },
  { table: 'conversations', column: 'mode', ddl: "TEXT NOT NULL DEFAULT 'work'" },
  { table: 'conversations', column: 'discuss_rounds', ddl: 'INTEGER NOT NULL DEFAULT 2' },
  { table: 'workspaces', column: 'logo', ddl: "TEXT NOT NULL DEFAULT ''" },
];

/** Settings keys. `selected_workspace_id` is server-side so a DM turn knows which workspace to run in. */
export type SettingKey = 'selected_workspace_id' | 'display_name' | 'user_avatar' | 'seeded';

// Agents are not here: they are files (see agents.ts). Everything that is history or wiring stays in SQLite.
const SCHEMA = `
CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL,
  max_agent_turns INTEGER NOT NULL DEFAULT 4, max_cost_usd REAL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS conversation_members (
  conversation_id TEXT NOT NULL, agent_id TEXT NOT NULL,
  PRIMARY KEY (conversation_id, agent_id)
);
CREATE TABLE IF NOT EXISTS agent_sessions (
  conversation_id TEXT NOT NULL, agent_id TEXT NOT NULL, workspace_id TEXT NOT NULL DEFAULT '', claude_session_id TEXT,
  last_seen_message_id TEXT, cost_usd REAL NOT NULL DEFAULT 0, updated_at TEXT NOT NULL,
  PRIMARY KEY (conversation_id, agent_id, workspace_id)
);
CREATE TABLE IF NOT EXISTS workspaces (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, path TEXT NOT NULL, color TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS worktrees (
  workspace_id TEXT NOT NULL, branch TEXT NOT NULL, path TEXT NOT NULL, created_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, branch)
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL, seq INTEGER NOT NULL,
  sender TEXT NOT NULL, agent_id TEXT, text TEXT NOT NULL, blocks TEXT NOT NULL,
  cost_usd REAL, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS messages_conv_seq ON messages(conversation_id, seq);
CREATE UNIQUE INDEX IF NOT EXISTS messages_seq ON messages(seq);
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

/** The data layer: SQLite for conversations, messages, sessions and approvals; AGENT.md files for agents. */
export class Db {
  /** Tokens per turn (stage 19). */
  readonly usage: UsageStore;
  /** Rolling summaries of long conversations (stage 19). */
  readonly summaries: SummaryStore;
  constructor(readonly sql: Database.Database, readonly agents: AgentStore) {
    sql.pragma('journal_mode = WAL');
    this.rebuildSessionsIfUnscoped();
    sql.exec(SCHEMA);
    ensureTaskSchema(sql);
    this.usage = new UsageStore(sql);
    this.summaries = new SummaryStore(sql);
    for (const c of COLUMNS) {
      if (!this.hasColumn(c.table, c.column)) sql.exec(`ALTER TABLE ${c.table} ADD COLUMN ${c.column} ${c.ddl}`);
    }
  }

  private hasColumn(table: string, column: string): boolean {
    return (this.sql.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).some((col) => col.name === column);
  }

  /** Stage 9 put the workspace into the sessions primary key. SQLite can't change a key in place, so a pre-stage-9
   *  table is rebuilt with every row in the '' scope; ensureDefaultWorkspace() moves them into the Default workspace. */
  private rebuildSessionsIfUnscoped(): void {
    const has = this.sql.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'agent_sessions'").get();
    if (!has || this.hasColumn('agent_sessions', 'workspace_id')) return;
    this.sql.exec(`
      ALTER TABLE agent_sessions RENAME TO agent_sessions_old;
      CREATE TABLE agent_sessions (
        conversation_id TEXT NOT NULL, agent_id TEXT NOT NULL, workspace_id TEXT NOT NULL DEFAULT '', claude_session_id TEXT,
        last_seen_message_id TEXT, cost_usd REAL NOT NULL DEFAULT 0, updated_at TEXT NOT NULL,
        PRIMARY KEY (conversation_id, agent_id, workspace_id)
      );
      INSERT INTO agent_sessions (conversation_id, agent_id, workspace_id, claude_session_id, last_seen_message_id, cost_usd, updated_at)
        SELECT conversation_id, agent_id, '', claude_session_id, last_seen_message_id, cost_usd, updated_at FROM agent_sessions_old;
      DROP TABLE agent_sessions_old;`);
  }

  /** First boot after stage 9: everything that existed lands in one "Default" workspace. Its folder is the most common
   *  old per-agent workingDir, else `fallbackPath`. Channels and session rows without a workspace move into it. Returns it. */
  ensureDefaultWorkspace(fallbackPath: string): Workspace | null {
    if (this.listWorkspaces().length) return null;
    const stale = this.sql.prepare("SELECT 1 FROM conversations WHERE kind = 'group' AND workspace_id IS NULL LIMIT 1").get()
      || this.sql.prepare("SELECT 1 FROM agent_sessions WHERE workspace_id = '' LIMIT 1").get()
      || this.agents.legacyWorkingDirs().length;
    if (!stale) return null;
    const counts = new Map<string, number>();
    for (const dir of this.agents.legacyWorkingDirs()) counts.set(dir, (counts.get(dir) ?? 0) + 1);
    const path = [...counts.entries()].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))[0]?.[0] ?? fallbackPath;
    const ws = this.createWorkspace({ name: 'Default', path });
    this.sql.prepare("UPDATE conversations SET workspace_id = ? WHERE kind = 'group' AND workspace_id IS NULL").run(ws.id);
    this.sql.prepare("UPDATE agent_sessions SET workspace_id = ? WHERE workspace_id = ''").run(ws.id);
    this.setSetting('selected_workspace_id', ws.id);
    return ws;
  }

  close() { this.sql.close(); }

  /** Moves a pre-stage-6 `agents` table into files. Safe to call on every boot. */
  migrateLegacyAgents(): number { return migrateAgentsTable(this.sql, this.agents); }

  // ---- agents (files; see agents.ts)
  createAgent(input: NewAgent): Agent { return this.agents.create(input); }
  getAgent(id: string): Agent | null { return this.agents.get(id); }
  listAgents(): Agent[] { return this.agents.list(); }
  updateAgent(id: string, patch: AgentPatch): Agent | null { return this.agents.update(id, patch); }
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
  /** Removes the agent file, its memberships, and every conversation it was the sole member of (with messages and sessions). */
  deleteAgent(id: string): void {
    const tx = this.sql.transaction(() => {
      for (const conv of this.conversationsForAgent(id)) {
        if (conv.members.length === 1) this.deleteConversation(conv.id);
      }
      this.sql.prepare('DELETE FROM conversation_members WHERE agent_id = ?').run(id);
      this.sql.prepare('DELETE FROM agent_sessions WHERE agent_id = ?').run(id);
      this.sql.prepare('DELETE FROM approvals WHERE agent_id = ?').run(id);
      this.sql.prepare('UPDATE conversations SET orchestrator_id = NULL WHERE orchestrator_id = ?').run(id);
    });
    tx();
    this.agents.delete(id);
  }

  // ---- conversations
  createConversation(input: { kind: ConversationKind; title: string; workspaceId?: string | null; branch?: string | null; mode?: ConversationMode }): Conversation {
    const id = randomUUID();
    this.sql.prepare('INSERT INTO conversations (id, kind, title, workspace_id, branch, mode, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, input.kind, input.title, input.workspaceId ?? null, input.branch ?? null, input.mode ?? 'work', now());
    return conversationFromRow(this.sql.prepare('SELECT * FROM conversations WHERE id = ?').get(id) as ConversationRow);
  }
  addMember(conversationId: string, agentId: string): void {
    this.sql.prepare('INSERT OR IGNORE INTO conversation_members VALUES (?, ?)').run(conversationId, agentId);
  }
  removeMember(conversationId: string, agentId: string): void {
    this.sql.prepare('DELETE FROM conversation_members WHERE conversation_id = ? AND agent_id = ?').run(conversationId, agentId);
  }
  /** Members whose AGENT.md still exists, in creation order. A membership pointing at a missing file is simply skipped. */
  private members(conversationId: string): Agent[] {
    const ids = (this.sql.prepare('SELECT agent_id AS id FROM conversation_members WHERE conversation_id = ?').all(conversationId) as { id: string }[]);
    return ids.map((r) => this.agents.get(r.id)).filter((a): a is Agent => a !== null)
      .sort((x, y) => x.createdAt.localeCompare(y.createdAt) || x.name.localeCompare(y.name));
  }
  /** The task a channel was made for (the tasks table points at the conversation). */
  private taskIdFor(conversationId: string): string | null {
    return (this.sql.prepare('SELECT id FROM tasks WHERE conversation_id = ? LIMIT 1').get(conversationId) as { id: string } | undefined)?.id ?? null;
  }
  private withMembers(r: ConversationRow): ConversationWithMembers {
    return { ...conversationFromRow(r), members: this.members(r.id), taskId: this.taskIdFor(r.id) };
  }
  getConversation(id: string): ConversationWithMembers | null {
    const r = this.sql.prepare('SELECT * FROM conversations WHERE id = ?').get(id) as ConversationRow | undefined;
    return r ? this.withMembers(r) : null;
  }
  deleteConversation(id: string): void {
    this.usage.deleteConversation(id);
    this.summaries.delete(id);
    this.sql.prepare('DELETE FROM messages WHERE conversation_id = ?').run(id);
    this.sql.prepare('DELETE FROM approvals WHERE conversation_id = ?').run(id);
    this.sql.prepare('DELETE FROM agent_sessions WHERE conversation_id = ?').run(id);
    this.sql.prepare('DELETE FROM conversation_members WHERE conversation_id = ?').run(id);
    this.sql.prepare('DELETE FROM conversations WHERE id = ?').run(id);
  }
  listConversations(): ConversationWithMembers[] {
    return (this.sql.prepare('SELECT * FROM conversations ORDER BY created_at').all() as ConversationRow[]).map((r) => this.withMembers(r));
  }
  updateConversation(id: string, patch: {
    maxAgentTurns?: number; maxCostUsd?: number | null; orchestratorId?: string | null; branch?: string | null; cwdOverride?: string | null;
    mode?: ConversationMode; discussRounds?: number;
  }): Conversation | null {
    const cur = this.getConversation(id);
    if (!cur) return null;
    const pick = <T,>(v: T | undefined, have: T): T => (v === undefined ? have : v);
    this.sql.prepare(`UPDATE conversations SET max_agent_turns = ?, max_cost_usd = ?, orchestrator_id = ?, branch = ?, cwd_override = ?,
      mode = ?, discuss_rounds = ? WHERE id = ?`).run(
      patch.maxAgentTurns ?? cur.maxAgentTurns, pick(patch.maxCostUsd, cur.maxCostUsd), pick(patch.orchestratorId, cur.orchestratorId),
      pick(patch.branch, cur.branch), pick(patch.cwdOverride, cur.cwdOverride), patch.mode ?? cur.mode, patch.discussRounds ?? cur.discussRounds, id,
    );
    return conversationFromRow(this.sql.prepare('SELECT * FROM conversations WHERE id = ?').get(id) as ConversationRow);
  }
  /** Channels of one workspace (DMs have none). */
  conversationsInWorkspace(workspaceId: string): ConversationWithMembers[] {
    return (this.sql.prepare('SELECT * FROM conversations WHERE workspace_id = ? ORDER BY created_at').all(workspaceId) as ConversationRow[]).map((r) => this.withMembers(r));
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
    this.sql.prepare(`INSERT INTO messages (id, conversation_id, seq, sender, agent_id, kind, text, blocks, cost_usd, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, input.conversationId, seq, input.sender, input.agentId ?? null, input.kind ?? 'chat', input.text,
        JSON.stringify(blocks), input.costUsd ?? null, now());
    return messageFromRow(this.sql.prepare('SELECT * FROM messages WHERE id = ?').get(id) as MessageRow);
  }
  deleteMessage(id: string): void {
    this.sql.prepare('DELETE FROM messages WHERE id = ?').run(id);
  }
  listMessages(conversationId: string): Message[] {
    return (this.sql.prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY seq').all(conversationId) as MessageRow[])
      .map(messageFromRow);
  }
  deleteMessages(conversationId: string): void {
    this.summaries.delete(conversationId);
    this.sql.prepare('DELETE FROM messages WHERE conversation_id = ?').run(conversationId);
    this.sql.prepare('DELETE FROM approvals WHERE conversation_id = ?').run(conversationId);
  }
  searchMessages(q: string, limit = 50): Message[] {
    // Every word must appear, in any order: each is quoted on its own (FTS5 joins them with AND).
    const words = q.replace(/["*]/g, ' ').split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    return (this.sql.prepare(
      `SELECT m.* FROM messages_fts f JOIN messages m ON m.seq = f.rowid WHERE messages_fts MATCH ? ORDER BY m.seq DESC LIMIT ?`,
    ).all(words.map((w) => `"${w}"`).join(' '), limit) as MessageRow[]).map(messageFromRow);
  }

  // ---- sessions (scoped: one per conversation, agent and workspace; '' when there is no workspace at all)
  getSession(conversationId: string, agentId: string, workspaceId = ''): AgentSession | null {
    const r = this.sql.prepare('SELECT * FROM agent_sessions WHERE conversation_id = ? AND agent_id = ? AND workspace_id = ?')
      .get(conversationId, agentId, workspaceId) as SessionRow | undefined;
    return r ? sessionFromRow(r) : null;
  }
  /** Forgets every session of one agent, in every conversation: after an engine switch it starts fresh and re-reads history. */
  resetAgentSessions(agentId: string): void {
    this.sql.prepare('UPDATE agent_sessions SET claude_session_id = NULL, cost_usd = 0, last_seen_message_id = NULL, updated_at = ? WHERE agent_id = ?')
      .run(now(), agentId);
  }
  /** Forgets every Claude session of the conversation, in every workspace. */
  resetSessions(conversationId: string): void {
    this.sql.prepare('UPDATE agent_sessions SET claude_session_id = NULL, cost_usd = 0, last_seen_message_id = NULL, updated_at = ? WHERE conversation_id = ?')
      .run(now(), conversationId);
  }
  /** costUsd is the SDK's cumulative total for the current Claude session (set, not added). */
  upsertSession(input: {
    conversationId: string; agentId: string; workspaceId?: string; claudeSessionId?: string | null;
    costUsd?: number; lastSeenMessageId?: string | null;
  }): AgentSession {
    const workspaceId = input.workspaceId ?? '';
    const existing = this.getSession(input.conversationId, input.agentId, workspaceId);
    const next: SessionRow = {
      conversation_id: input.conversationId,
      agent_id: input.agentId,
      workspace_id: workspaceId,
      claude_session_id: input.claudeSessionId === undefined ? (existing?.claudeSessionId ?? null) : input.claudeSessionId,
      last_seen_message_id: input.lastSeenMessageId === undefined ? (existing?.lastSeenMessageId ?? null) : input.lastSeenMessageId,
      cost_usd: input.costUsd ?? existing?.costUsd ?? 0,
      updated_at: now(),
    };
    this.sql.prepare(`INSERT OR REPLACE INTO agent_sessions VALUES (@conversation_id,@agent_id,@workspace_id,@claude_session_id,
      @last_seen_message_id,@cost_usd,@updated_at)`).run(next);
    return sessionFromRow(next);
  }

  // ---- workspaces, worktrees, settings
  createWorkspace(input: { name: string; path: string; color?: string }): Workspace {
    const id = randomUUID();
    this.sql.prepare('INSERT INTO workspaces (id, name, path, color, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(id, input.name, input.path, input.color ?? colorFor(id), now());
    return this.getWorkspace(id)!;
  }
  getWorkspace(id: string): Workspace | null {
    const r = this.sql.prepare('SELECT * FROM workspaces WHERE id = ?').get(id) as WorkspaceRow | undefined;
    return r ? workspaceFromRow(r) : null;
  }
  listWorkspaces(): Workspace[] {
    return (this.sql.prepare('SELECT * FROM workspaces ORDER BY created_at').all() as WorkspaceRow[]).map(workspaceFromRow);
  }
  updateWorkspace(id: string, patch: { name?: string; color?: string; logo?: string }): Workspace | null {
    const cur = this.getWorkspace(id);
    if (!cur) return null;
    this.sql.prepare('UPDATE workspaces SET name = ?, color = ?, logo = ? WHERE id = ?').run(patch.name ?? cur.name, patch.color ?? cur.color, patch.logo ?? cur.logo, id);
    return this.getWorkspace(id);
  }
  /** Removes the workspace, its worktree rows, and its channels (with their history). Sessions of DMs in it are dropped too. */
  deleteWorkspace(id: string): void {
    const tx = this.sql.transaction(() => {
      for (const conv of this.conversationsInWorkspace(id)) this.deleteConversation(conv.id);
      this.sql.prepare('DELETE FROM agent_sessions WHERE workspace_id = ?').run(id);
      this.sql.prepare('DELETE FROM worktrees WHERE workspace_id = ?').run(id);
      this.sql.prepare('DELETE FROM workspaces WHERE id = ?').run(id);
      if (this.getSetting('selected_workspace_id') === id) this.sql.prepare('DELETE FROM settings WHERE key = ?').run('selected_workspace_id');
    });
    tx();
  }
  registerWorktree(input: { workspaceId: string; branch: string; path: string }): void {
    this.sql.prepare('INSERT OR REPLACE INTO worktrees (workspace_id, branch, path, created_at) VALUES (?, ?, ?, ?)')
      .run(input.workspaceId, input.branch, input.path, now());
  }
  getWorktree(workspaceId: string, branch: string): Omit<Worktree, 'exists'> | null {
    const r = this.sql.prepare('SELECT * FROM worktrees WHERE workspace_id = ? AND branch = ?').get(workspaceId, branch) as WorktreeRow | undefined;
    return r ? { workspaceId: r.workspace_id, branch: r.branch, path: r.path, createdAt: r.created_at } : null;
  }
  listWorktrees(workspaceId: string): Omit<Worktree, 'exists'>[] {
    return (this.sql.prepare('SELECT * FROM worktrees WHERE workspace_id = ? ORDER BY created_at').all(workspaceId) as WorktreeRow[])
      .map((r) => ({ workspaceId: r.workspace_id, branch: r.branch, path: r.path, createdAt: r.created_at }));
  }
  unregisterWorktree(workspaceId: string, branch: string): void {
    this.sql.prepare('DELETE FROM worktrees WHERE workspace_id = ? AND branch = ?').run(workspaceId, branch);
  }
  getSetting(key: SettingKey): string | null {
    const r = this.sql.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
    return r?.value ?? null;
  }
  setSetting(key: SettingKey, value: string | null): void {
    if (value === null) this.sql.prepare('DELETE FROM settings WHERE key = ?').run(key);
    else this.sql.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(key, value);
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

/** `agentsDir` is where AGENT.md files live (data/agents). Omitted → a throwaway temp folder, for tests. */
export function openDb(path: string, agentsDir?: string): Db {
  return new Db(new Database(path), new AgentStore(agentsDir ?? mkdtempSync(join(tmpdir(), 'agents-'))));
}
