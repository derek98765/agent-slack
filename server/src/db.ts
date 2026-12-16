import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type {
  Agent, AgentSession, Approval, ApprovalStatus, Conversation, ConversationKind, ConversationMode, ConversationWithMembers,
  EngineSwitch, Message, MessageBlock, MessageKind, Reaction, Sender, Workspace, Worktree,
} from 'shared';
import { DEFAULT_AGENT_TURNS, MAIN_CHANNEL_TITLE, positionAt, sidebarColumn, sidebarColumnOf } from 'shared';
import { AgentStore, slugify, type AgentPatch, type NewAgent } from './agents.ts';
import { migrate, openSql, openTestSql, type Sql } from './pg.ts';
import { UsageStore } from './usage.ts';
import { HandoverStore, SummaryStore } from './summaries.ts';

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
  estimatedCostUsd?: number;
  /** ISO; defaults to now. An agent's reply is dated when its turn started, so it shows where it appeared while live. */
  createdAt?: string;
}

/** Settings keys. `selected_workspace_id` is legacy: nothing writes or reads it since stage 47 (each DM has its own
 *  project, and migration 013 used it once to give old DMs theirs), so an old row is harmless. `tips_seen` is
 *  the tip kinds already shown (JSON list); `onboarding_dismissed` and `agents_page_seen` feed the welcome checklist.
 *  Settings are synced between laptops with the rest of the data. */
export type SettingKey = 'selected_workspace_id' | 'display_name' | 'user_avatar' | 'seeded' | 'tips_seen' | 'onboarding_dismissed' | 'agents_page_seen'
  /** Stage 39: the agent holding the admin badge; the cleanup reminder's message; channels given cards on upgrade. */
  | 'admin_id' | 'cleanup_message_id' | 'work_cards_done' | 'first_run_started' | 'guided_setup_step' | 'starter_agent_ids'
  | 'first_run_workspace_id' | `project_location:${string}`
  /** Stage 53: which TODO.md offers were answered, per project (JSON). */
  | 'todo_prefs'
  /** Where each laptop last read each project's TODO.md (JSON, by machine id). */
  | `todo_files:${string}`
  | `todo_access_hidden:${string}`
  /** Stage 54: each project's latest TODO run (JSON, todoRun.ts). */
  | `todo_run:${string}`;

/** Where a task started from a chat came from: the DM, its message with the card, the task's title, the laptop that runs
 *  it, and whether the result was posted back. */
export interface TaskOrigin { conversationId: string; messageId: string; title: string; machineId: string; reported: boolean }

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
  mode: ConversationMode; discuss_rounds: number; starred: boolean; position: number;
  archived_at: string | null; created_at: string; is_main: boolean; base_branch: string | null; lane_of: string | null; lane_state?: string | null;
};
/** A conversation row with its member ids (comma-joined) and task id, from one query. */
type ConversationFullRow = ConversationRow & { member_ids: string | null; task_id: string | null; last_message_at: string | null };
type MessageRow = {
  id: string; conversation_id: string; seq: number; sender: Sender; agent_id: string | null; kind: MessageKind;
  text: string; blocks: string; cost_usd: number | null; estimated_cost_usd: number | null; created_at: string; reaction: Reaction | null;
};
type SessionRow = {
  conversation_id: string; agent_id: string; workspace_id: string; claude_session_id: string | null;
  last_seen_message_id: string | null; cost_usd: number; updated_at: string;
};
type WorkspaceRow = { id: string; name: string; path: string | null; color: string; logo: string; position: number; created_at: string };
type WorktreeRow = { workspace_id: string; branch: string; path: string; created_at: string };
type ApprovalRow = {
  id: string; conversation_id: string; agent_id: string; tool_name: string; input: string;
  status: ApprovalStatus; created_at: string; resolved_at: string | null;
};

const conversationFromRow = (r: ConversationRow): Conversation => ({
  id: r.id, kind: r.kind, title: r.title, maxAgentTurns: r.max_agent_turns,
  maxCostUsd: r.max_cost_usd, orchestratorId: r.orchestrator_id, workspaceId: r.workspace_id, branch: r.branch,
  mode: r.mode, discussRounds: r.discuss_rounds, starred: r.starred, position: r.position,
  archivedAt: r.archived_at ?? null, createdAt: r.created_at,
  ...(r.is_main ? { isMain: true } : {}),
  ...(r.lane_of ? { laneOf: r.lane_of } : {}),
  ...(r.base_branch ? { baseBranch: r.base_branch } : {}),
  ...laneOfRow(r.lane_state),
});

/** The lane tag's data from a channel's saved lane state (laneRun.ts): its number, the run's size, and where it stands. */
function laneOfRow(raw: string | null | undefined): { lane?: Conversation['lane'] } {
  if (!raw) return {};
  try {
    const s = JSON.parse(raw) as { n?: unknown; of?: unknown; status?: unknown; merge?: unknown };
    if (typeof s.n !== 'number' || typeof s.of !== 'number') return {};
    const status = s.merge === 'merged' || s.merge === 'skipped' ? s.merge : s.status === 'waiting' || s.status === 'finished' ? s.status : 'running';
    return { lane: { n: s.n, of: s.of, status } };
  } catch { return {}; }
}
const workspaceFromRow = (r: WorkspaceRow): Workspace => ({ id: r.id, name: r.name, path: r.path, color: r.color, logo: r.logo ?? '', position: r.position ?? 0, createdAt: r.created_at });
const messageFromRow = (r: MessageRow): Message => ({
  id: r.id, conversationId: r.conversation_id, sender: r.sender, agentId: r.agent_id, kind: r.kind,
  text: r.text, blocks: JSON.parse(r.blocks), costUsd: r.cost_usd, createdAt: r.created_at, reaction: r.reaction,
  ...(r.estimated_cost_usd != null ? { estimatedCostUsd: r.estimated_cost_usd } : {}),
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
const CONVERSATIONS_QUERY = `SELECT c.*,
    (SELECT string_agg(m.agent_id, ',') FROM conversation_members m WHERE m.conversation_id = c.id) AS member_ids,
    (SELECT t.id FROM tasks t WHERE t.conversation_id = c.id LIMIT 1) AS task_id,
    (SELECT MAX(msg.created_at) FROM messages msg WHERE msg.conversation_id = c.id) AS last_message_at
  FROM conversations c`;
const workspacesQuery = (machineId: string) => `SELECT w.*, p.path FROM workspaces w
  LEFT JOIN workspace_paths p ON p.workspace_id = w.id AND p.machine_id = '${machineId}'`;

/** Tables with a per-laptop column, and that column. Rows from before stage 27 have '' there. */
const MACHINE_COLUMNS = [
  ['workspace_paths', 'machine_id'], ['conversation_paths', 'machine_id'], ['worktrees', 'machine_id'],
  ['agent_sessions', 'machine_id'], ['approvals', 'machine_id'], ['messages', 'origin_machine'],
] as const;

/** Gives rows without a machine (from before stage 27, or just imported from an old SQLite file) to `machineId`. */
export async function claimRows(sql: Sql, machineId: string): Promise<void> {
  await sql.tx(async () => {
    for (const [table, col] of MACHINE_COLUMNS) await sql.run(`UPDATE ${table} SET ${col} = $1 WHERE ${col} = ''`, [machineId]);
  });
}

/** The data layer: Postgres for conversations, messages, sessions and approvals; AGENT.md files for agents.
 *  `machineId` is this laptop: folders, worktrees, sessions and approvals are read and written for it only. */
export class Db {
  /** Tokens per turn (stage 19). */
  readonly usage: UsageStore;
  /** Rolling summaries of long conversations (stage 19). */
  readonly summaries: SummaryStore;
  /** What an agent's old engine wrote for its new one. */
  readonly handovers: HandoverStore;
  /** Switches to another engine that haven't happened yet, by agent id (engineSwitch.ts): agent reads are synchronous. */
  readonly switching = new Map<string, EngineSwitch>();
  private readonly CONVERSATIONS: string;
  private readonly WORKSPACES: string;
  /** Who holds the admin badge (the `admin_id` setting), read by loadAdmin(): agent reads are synchronous. */
  adminId: string | null = null;
  constructor(readonly sql: Sql, readonly agents: AgentStore, readonly machineId: string) {
    if (!/^[\w-]+$/.test(machineId)) throw new Error(`bad machine id ${machineId}`);
    this.usage = new UsageStore(sql);
    this.summaries = new SummaryStore(sql);
    this.handovers = new HandoverStore(sql);
    this.CONVERSATIONS = CONVERSATIONS_QUERY;
    this.WORKSPACES = workspacesQuery(machineId);
  }

  /** Rows from before stage 27 (machine '') belong to this laptop: its data is where they came from. */
  claimLocalRows(): Promise<void> { return claimRows(this.sql, this.machineId); }

  /** First boot after stage 9 (only after importing an old SQLite file: a channel with no project is normal since
   *  stage 48): everything that existed lands in one "Default" workspace. Its folder is the most common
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
    return ws;
  }

  close(): Promise<void> { return this.sql.close(); }

  // ---- agents (files; see agents.ts). Every agent read goes through `mark`, which adds the admin badge and a waiting
  // engine switch.
  private mark = (a: Agent): Agent => {
    const switching = this.switching.get(a.id);
    return { ...a, ...(a.id === this.adminId ? { admin: true } : {}), ...(switching ? { switching } : {}) };
  };
  createAgent(input: NewAgent): Agent { return this.mark(this.agents.create(input)); }
  getAgent(id: string): Agent | null { const a = this.agents.get(id); return a && this.mark(a); }
  listAgents(): Agent[] { return this.agents.list().map(this.mark); }
  updateAgent(id: string, patch: AgentPatch): Agent | null { const a = this.agents.update(id, patch); return a && this.mark(a); }
  /** The admin badge's holder, or null when the setting points nowhere (admin.ts ensureAdmin fixes that on boot). */
  admin(): Agent | null { return this.adminId ? this.getAgent(this.adminId) : null; }
  /** Reads the `admin_id` setting again (on boot, and after the other laptop's data was loaded). */
  async loadAdmin(): Promise<string | null> {
    this.adminId = await this.getSetting('admin_id');
    return this.adminId;
  }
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
      await this.sql.run('DELETE FROM agent_handovers WHERE agent_id = $1', [id]);
      await this.sql.run('UPDATE conversations SET orchestrator_id = NULL WHERE orchestrator_id = $1', [id]);
    });
    this.agents.delete(id);
  }

  /** Gives an agent a new id, keeping its file folder (memory, avatar) and every row that points at it: memberships,
   *  messages, sessions, approvals, usage, summaries, tasks, activity and orchestrator picks. */
  async renameAgentId(from: string, to: string): Promise<void> {
    if (!this.agents.get(from)) throw new Error(`no agent ${from}`);
    if (existsSync(join(this.agents.dir, to))) throw new Error(`the folder for ${to} already exists`);
    await this.sql.tx(async () => {
      for (const table of ['conversation_members', 'messages', 'agent_sessions', 'approvals', 'turn_usage', 'conversation_summaries', 'agent_handovers', 'activity']) {
        await this.sql.run(`UPDATE ${table} SET agent_id = $1 WHERE agent_id = $2`, [to, from]);
      }
      await this.sql.run('UPDATE conversations SET orchestrator_id = $1 WHERE orchestrator_id = $2', [to, from]);
      await this.sql.run('UPDATE tasks SET assignee = $1 WHERE assignee = $2', [to, from]);
      // Last, so a failure above leaves the files as they were; a failure here rolls the rows back.
      this.agents.move(from, to);
    });
  }

  // ---- conversations
  /** New conversations go to the end of their sidebar section: after every DM, or after every channel of the workspace
   *  (a task channel isn't linked to its task yet here, and the end of all of them is the end of each section). */
  async createConversation(input: {
    kind: ConversationKind; title: string; workspaceId?: string | null; branch?: string | null; mode?: ConversationMode; maxAgentTurns?: number;
    /** A lane channel (stage 49): the channel it was opened from, and the branch its own branch starts from. */
    laneOf?: string | null; baseBranch?: string | null;
  }): Promise<Conversation> {
    const workspaceId = input.workspaceId ?? null;
    const last = await this.sql.one<{ p: number | null }>(
      "SELECT MAX(position) AS p FROM conversations WHERE kind = $1 AND (kind = 'direct' OR workspace_id IS NOT DISTINCT FROM $2)", [input.kind, workspaceId]);
    const r = await this.sql.one<ConversationRow>(`INSERT INTO conversations (id, kind, title, workspace_id, branch, mode, position, created_at, max_agent_turns, lane_of, base_branch)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING *`,
    [randomUUID(), input.kind, input.title, workspaceId, input.branch ?? null, input.mode ?? 'work', (last?.p ?? 0) + 1, now(), input.maxAgentTurns ?? DEFAULT_AGENT_TURNS,
      input.laneOf ?? null, input.baseBranch ?? null]);
    return conversationFromRow(r!);
  }

  /** A lane run's saved progress (stage 49, laneRun.ts): the original's plan, and each lane channel's own state. JSON;
   *  null when the channel isn't part of a run. */
  async getLaneData(id: string): Promise<{ plan: unknown; state: unknown }> {
    const r = await this.sql.one<{ lane_plan: string | null; lane_state: string | null }>('SELECT lane_plan, lane_state FROM conversations WHERE id = $1', [id]);
    const parse = (s: string | null | undefined) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
    return { plan: parse(r?.lane_plan), state: parse(r?.lane_state) };
  }
  async setLanePlan(id: string, plan: unknown): Promise<void> {
    await this.sql.run('UPDATE conversations SET lane_plan = $2 WHERE id = $1', [id, plan == null ? null : JSON.stringify(plan)]);
  }
  async setLaneState(id: string, state: unknown): Promise<void> {
    await this.sql.run('UPDATE conversations SET lane_state = $2 WHERE id = $1', [id, state == null ? null : JSON.stringify(state)]);
  }

  /** The chat a work channel was started from (stage 52, chatTasks.ts), or null for any other channel. */
  async getTaskOrigin(id: string): Promise<TaskOrigin | null> {
    const r = await this.sql.one<{ task_origin: string | null }>('SELECT task_origin FROM conversations WHERE id = $1', [id]);
    return r?.task_origin ? JSON.parse(r.task_origin) as TaskOrigin : null;
  }
  async setTaskOrigin(id: string, origin: TaskOrigin): Promise<void> {
    await this.sql.run('UPDATE conversations SET task_origin = $2 WHERE id = $1', [id, JSON.stringify(origin)]);
  }
  /** Channels started from a chat on this laptop whose result hasn't been posted there yet. */
  async unreportedTasks(): Promise<string[]> {
    const rows = await this.sql.many<{ id: string; task_origin: string }>('SELECT id, task_origin FROM conversations WHERE task_origin IS NOT NULL');
    return rows.filter((r) => { const o = JSON.parse(r.task_origin) as TaskOrigin; return !o.reported && o.machineId === this.machineId; }).map((r) => r.id);
  }

  /** The lane channels opened from a work channel (stage 49), oldest first: lane 2, then lane 3. Archived ones too. */
  async listLanes(originalId: string): Promise<ConversationWithMembers[]> {
    const rows = await this.sql.many<{ id: string }>('SELECT id FROM conversations WHERE lane_of = $1 ORDER BY created_at, id', [originalId]);
    const out: ConversationWithMembers[] = [];
    for (const { id } of rows) { const c = await this.getConversation(id); if (c) out.push(c); }
    return out;
  }

  /** The workspace id gives both laptops the same main channel when they upgrade independently. */
  async ensureMainChannel(workspaceId: string, chiefId: string | undefined, starterIds: readonly string[], addStarters = false): Promise<ConversationWithMembers> {
    return this.sql.tx(async () => {
      const findMain = () => this.sql.one<{ id: string }>('SELECT id FROM conversations WHERE workspace_id = $1 AND is_main', [workspaceId]);
      const insert = (id: string) => this.sql.one<{ id: string }>(`INSERT INTO conversations
        (id, kind, title, workspace_id, position, created_at, is_main)
        VALUES ($1, 'group', $2, $3, 0, $4, TRUE)
        ON CONFLICT DO NOTHING RETURNING id`,
      [id, MAIN_CHANNEL_TITLE, workspaceId, now()]);
      const existing = await findMain();
      // A #general that left its project (stage 48: it became a no-project channel) keeps its id, so the new one
      // takes the second id, the same on both laptops.
      const created = existing ? undefined : await insert(`general-${workspaceId}`) ?? (await findMain() ? undefined : await insert(`main-${workspaceId}`));
      const main = created ?? existing ?? (await findMain())!;
      const members = new Set(created || addStarters ? starterIds : []);
      if (chiefId) members.add(chiefId);
      for (const id of members) await this.addMember(main.id, id);
      return (await this.getConversation(main.id))!;
    });
  }
  /** Moves a channel or DM to `index` of its sidebar section (the index counts the section without it). Halving the gap
   *  on every drop would run out of precision, so a section whose gap got too small is renumbered 1, 2, 3… first, as
   *  the task board does. Returns every conversation whose position changed, or null when it's missing or can't move
   *  (the Assistant's DM). */
  async moveConversation(id: string, index: number): Promise<ConversationWithMembers[] | null> {
    const conv = await this.getConversation(id);
    const key = conv && sidebarColumn(conv);
    if (!conv || !key) return null;
    let col = sidebarColumnOf(await this.listConversations(), key, id);
    const i = Math.max(0, Math.min(index, col.length));
    const before = col[i - 1]?.position;
    const after = col[i]?.position;
    const renumber = before !== undefined && after !== undefined && after - before < 1e-6;
    if (renumber) {
      await this.sql.tx(async () => {
        for (const [n, c] of col.entries()) await this.sql.run('UPDATE conversations SET position = $1 WHERE id = $2', [n + 1, c.id]);
      });
      col = sidebarColumnOf(await this.listConversations(), key, id);
    }
    await this.sql.run('UPDATE conversations SET position = $1 WHERE id = $2', [positionAt(col, i), id]);
    const moved = (await this.getConversation(id))!;
    return renumber ? [...col, moved] : [moved];
  }
  async addMember(conversationId: string, agentId: string): Promise<void> {
    await this.sql.run('INSERT INTO conversation_members (conversation_id, agent_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [conversationId, agentId]);
  }
  async removeMember(conversationId: string, agentId: string): Promise<void> {
    await this.sql.run('DELETE FROM conversation_members WHERE conversation_id = $1 AND agent_id = $2', [conversationId, agentId]);
  }
  /** Members whose AGENT.md still exists, in creation order. A membership pointing at a missing file is simply skipped. */
  /** A channel's orchestrator is always the admin (stage 39), when it is a member; a DM has none. */
  private withMembers(r: ConversationFullRow): ConversationWithMembers {
    const ids = r.member_ids ? r.member_ids.split(',') : [];
    const members = ids.map((id) => this.getAgent(id)).filter((a): a is Agent => a !== null)
      .sort((x, y) => x.createdAt.localeCompare(y.createdAt) || x.name.localeCompare(y.name));
    const conv = conversationFromRow(r);
    const orchestratorId = conv.kind === 'group' ? members.find((m) => m.admin)?.id ?? null : null;
    return { ...conv, orchestratorId, members, taskId: r.task_id, lastMessageAt: r.last_message_at ?? null };
  }
  private async loadConversations(where: string, params: (string | null)[] = []): Promise<ConversationWithMembers[]> {
    return (await this.sql.many<ConversationFullRow>(`${this.CONVERSATIONS} ${where}`, params)).map((r) => this.withMembers(r));
  }
  async getConversation(id: string): Promise<ConversationWithMembers | null> {
    return (await this.loadConversations('WHERE c.id = $1', [id]))[0] ?? null;
  }
  async deleteConversation(id: string): Promise<void> {
    await this.sql.tx(async () => {
      await this.usage.deleteConversation(id);
      await this.summaries.delete(id);
      await this.handovers.deleteAll(id);
      await this.sql.run('DELETE FROM messages WHERE conversation_id = $1', [id]);
      await this.sql.run('DELETE FROM approvals WHERE conversation_id = $1', [id]);
      await this.sql.run('DELETE FROM agent_sessions WHERE conversation_id = $1', [id]);
      await this.sql.run('DELETE FROM conversation_paths WHERE conversation_id = $1', [id]);
      await this.sql.run('DELETE FROM conversation_members WHERE conversation_id = $1', [id]);
      await this.sql.run('DELETE FROM conversations WHERE id = $1', [id]);
    });
  }
  listConversations(): Promise<ConversationWithMembers[]> {
    return this.loadConversations('ORDER BY c.is_main DESC, c.position, c.created_at');
  }
  async updateConversation(id: string, patch: {
    maxAgentTurns?: number; maxCostUsd?: number | null; orchestratorId?: string | null; branch?: string | null;
    mode?: ConversationMode; discussRounds?: number; starred?: boolean; title?: string; archivedAt?: string | null;
    /** A DM's sticky project (moveDmProject in dmProject.ts); a channel's never changes. */
    workspaceId?: string | null;
  }): Promise<Conversation | null> {
    const cur = await this.getConversation(id);
    if (!cur) return null;
    const pick = <T,>(v: T | undefined, have: T): T => (v === undefined ? have : v);
    const r = await this.sql.one<ConversationRow>(`UPDATE conversations SET max_agent_turns = $1, max_cost_usd = $2, orchestrator_id = $3, branch = $4,
      mode = $5, discuss_rounds = $6, starred = $7, title = $8, archived_at = $9, workspace_id = $10 WHERE id = $11 RETURNING *`, [
      patch.maxAgentTurns ?? cur.maxAgentTurns, pick(patch.maxCostUsd, cur.maxCostUsd), pick(patch.orchestratorId, cur.orchestratorId),
      pick(patch.branch, cur.branch), patch.mode ?? cur.mode, patch.discussRounds ?? cur.discussRounds, pick(patch.starred, cur.starred),
      patch.title ?? cur.title, pick(patch.archivedAt, cur.archivedAt), pick(patch.workspaceId, cur.workspaceId), id,
    ]);
    return r ? conversationFromRow(r) : null;
  }
  /** This laptop's DM folder overrides from before stage 47, which dmProject.ts turns into projects. */
  async folderOverrides(): Promise<{ conversationId: string; path: string }[]> {
    return (await this.sql.many<{ conversation_id: string; path: string }>('SELECT conversation_id, path FROM conversation_paths WHERE machine_id = $1 ORDER BY conversation_id', [this.machineId]))
      .map((r) => ({ conversationId: r.conversation_id, path: r.path }));
  }
  async dropFolderOverride(conversationId: string): Promise<void> {
    await this.sql.run('DELETE FROM conversation_paths WHERE conversation_id = $1 AND machine_id = $2', [conversationId, this.machineId]);
  }
  /** Channels of one workspace (not the DMs that are in it now). */
  conversationsInWorkspace(workspaceId: string): Promise<ConversationWithMembers[]> {
    return this.loadConversations("WHERE c.workspace_id = $1 AND c.kind = 'group' ORDER BY c.is_main DESC, c.created_at", [workspaceId]);
  }
  /** Channels with no project (stage 48): chats with no folder, branch or task card. */
  channelsWithoutProject(): Promise<ConversationWithMembers[]> {
    return this.loadConversations("WHERE c.workspace_id IS NULL AND c.kind = 'group' ORDER BY c.created_at");
  }
  /** Total spend so far in one conversation, for a channel's cost cap: the same count as a run's limit (`spend`), so a
   *  turn stopped before its reply was saved and Codex's estimates count too. */
  async conversationCost(id: string): Promise<number> {
    const s = await this.spend([id]);
    return s.costUsd + s.estimatedUsd;
  }

  /** What these conversations cost together, for a run's limit and its report (stage 54). `costUsd` has the replies that
   *  were never shown too (turn_usage); `estimatedUsd` is the engines that only report tokens (Codex), also counted from
   *  turn_usage, so a dropped reply or a summary turn counts once like any other (per conversation the larger of the two
   *  sums: every turn that has an estimate also has a turn_usage row). */
  async spend(ids: string[]): Promise<{ costUsd: number; estimatedUsd: number }> {
    const list = JSON.stringify(ids);
    return (await this.sql.one<{ costUsd: number; estimatedUsd: number }>(`SELECT
      (SELECT COALESCE(SUM(GREATEST(
        (SELECT COALESCE(SUM(cost_usd), 0) FROM messages m WHERE m.conversation_id = c.value),
        (SELECT COALESCE(SUM(cost_usd), 0) FROM turn_usage u WHERE u.conversation_id = c.value))), 0) FROM jsonb_array_elements_text($1::jsonb) c) AS "costUsd",
      (SELECT COALESCE(SUM(GREATEST(
        (SELECT COALESCE(SUM(estimated_cost_usd), 0) FROM messages m WHERE m.conversation_id = c.value AND m.cost_usd IS NULL),
        (SELECT COALESCE(SUM(estimated_cost_usd), 0) FROM turn_usage u WHERE u.conversation_id = c.value AND u.cost_usd IS NULL))), 0) FROM jsonb_array_elements_text($1::jsonb) c) AS "estimatedUsd"`, [list]))!;
  }

  // ---- messages
  async insertMessage(input: NewMessage): Promise<Message> {
    const blocks = input.blocks ?? [{ type: 'text', text: input.text }];
    const r = await this.sql.one<MessageRow>(`INSERT INTO messages (id, conversation_id, sender, agent_id, kind, text, blocks, cost_usd, estimated_cost_usd, created_at, origin_machine)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING ${MESSAGE_COLUMNS}`,
    [randomUUID(), input.conversationId, input.sender, input.agentId ?? null, input.kind ?? 'chat', input.text,
      JSON.stringify(blocks), input.costUsd ?? null, input.estimatedCostUsd ?? null, input.createdAt ?? now(), this.machineId]);
    return messageFromRow(r!);
  }
  async getMessage(id: string): Promise<Message | null> {
    const r = await this.sql.one<MessageRow>(`SELECT ${MESSAGE_COLUMNS} FROM messages WHERE id = $1`, [id]);
    return r ? messageFromRow(r) : null;
  }
  /** Rewrites a message's text and blocks (a question being answered). With `ifBlocks`, only while its blocks are still
   *  those: null when the message is gone or someone changed it first. */
  async updateMessage(id: string, patch: { text: string; blocks: MessageBlock[] }, ifBlocks?: MessageBlock[]): Promise<Message | null> {
    const r = ifBlocks
      ? await this.sql.one<MessageRow>(`UPDATE messages SET text = $1, blocks = $2 WHERE id = $3 AND blocks = $4 RETURNING ${MESSAGE_COLUMNS}`,
        [patch.text, JSON.stringify(patch.blocks), id, JSON.stringify(ifBlocks)])
      : await this.sql.one<MessageRow>(`UPDATE messages SET text = $1, blocks = $2 WHERE id = $3 RETURNING ${MESSAGE_COLUMNS}`,
        [patch.text, JSON.stringify(patch.blocks), id]);
    return r ? messageFromRow(r) : null;
  }
  /** The user's like or dislike (null takes it off). Null when the message is gone. */
  async setReaction(id: string, reaction: Reaction | null): Promise<Message | null> {
    const r = await this.sql.one<MessageRow>(`UPDATE messages SET reaction = $1 WHERE id = $2 RETURNING ${MESSAGE_COLUMNS}`, [reaction, id]);
    return r ? messageFromRow(r) : null;
  }
  /** The newest message of every conversation that has one. */
  async lastMessages(): Promise<Map<string, Message>> {
    const rows = await this.sql.many<MessageRow>(`SELECT DISTINCT ON (conversation_id) ${MESSAGE_COLUMNS} FROM messages
      ORDER BY conversation_id, seq DESC`);
    return new Map(rows.map((r) => [r.conversation_id, messageFromRow(r)]));
  }
  /** True when the message was written on this laptop (only this laptop may act on it, e.g. recover its cut-off turn). */
  async isLocalMessage(id: string): Promise<boolean> {
    return !!await this.sql.one('SELECT 1 FROM messages WHERE id = $1 AND origin_machine = $2', [id, this.machineId]);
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
      await this.handovers.deleteAll(conversationId);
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

  // ---- sessions (scoped: one per conversation, agent and workspace; '' when there is no workspace at all). Each laptop
  // has its own: a Claude session lives in that laptop's ~/.claude, so the other laptop's rows are never read or written
  // here, and an agent starts fresh (catching up from history) after a switch.
  async getSession(conversationId: string, agentId: string, workspaceId = ''): Promise<AgentSession | null> {
    const r = await this.sql.one<SessionRow>('SELECT * FROM agent_sessions WHERE conversation_id = $1 AND agent_id = $2 AND workspace_id = $3 AND machine_id = $4',
      [conversationId, agentId, workspaceId, this.machineId]);
    return r ? sessionFromRow(r) : null;
  }
  /** Forgets every session of one agent, in every conversation: after an engine switch it starts fresh and re-reads history.
   *  How far it had read stays: it doesn't shorten what a fresh session gets, it only tells what was already answered.
   *  This and resetSessions clear the other laptop's rows too: the reason (engine switch, new branch, cleared history)
   *  holds there as well. */
  async resetAgentSessions(agentId: string): Promise<void> {
    await this.sql.run('UPDATE agent_sessions SET claude_session_id = NULL, cost_usd = 0, updated_at = $1 WHERE agent_id = $2',
      [now(), agentId]);
  }
  /** The agent's sessions on this laptop that could be resumed, newest first. */
  async liveSessions(agentId: string): Promise<AgentSession[]> {
    return (await this.sql.many<SessionRow>(`SELECT * FROM agent_sessions WHERE agent_id = $1 AND machine_id = $2 AND claude_session_id IS NOT NULL
      ORDER BY updated_at DESC`, [agentId, this.machineId])).map(sessionFromRow);
  }
  /** The scope the agent last worked in here, on this laptop (null: never). */
  async lastScope(conversationId: string, agentId: string): Promise<string | null> {
    return (await this.sql.one<{ s: string }>(`SELECT workspace_id AS s FROM agent_sessions WHERE conversation_id = $1 AND agent_id = $2 AND machine_id = $3
      ORDER BY updated_at DESC LIMIT 1`, [conversationId, agentId, this.machineId]))?.s ?? null;
  }
  /** Every conversation the agent has worked in: it read or replied there, whether or not it has a session now (a rolling
   *  summary and a new branch end one). Posts the app wrote in its name (the admin's) don't count. */
  async workedIn(agentId: string): Promise<string[]> {
    return (await this.sql.many<{ id: string }>(`SELECT conversation_id AS id FROM agent_sessions
        WHERE agent_id = $1 AND (claude_session_id IS NOT NULL OR last_seen_message_id IS NOT NULL)
      UNION SELECT conversation_id FROM messages WHERE sender = 'agent' AND agent_id = $1 AND kind NOT IN ('relay', 'cleanup')`, [agentId])).map((r) => r.id);
  }
  /** The conversations with a note about this agent switching engines: system messages that name an agent are only those. */
  async switchNoteConversations(agentId: string): Promise<string[]> {
    return (await this.sql.many<{ id: string }>("SELECT DISTINCT conversation_id AS id FROM messages WHERE sender = 'system' AND agent_id = $1", [agentId])).map((r) => r.id);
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
        (conversation_id, agent_id, workspace_id, claude_session_id, last_seen_message_id, cost_usd, updated_at, machine_id)
      VALUES ($1, $2, $3, $5, $7, COALESCE($9::double precision, 0), $10, $11)
      ON CONFLICT (conversation_id, agent_id, workspace_id, machine_id) DO UPDATE SET
        claude_session_id = CASE WHEN $4 THEN s.claude_session_id ELSE EXCLUDED.claude_session_id END,
        last_seen_message_id = CASE WHEN $6 THEN s.last_seen_message_id ELSE EXCLUDED.last_seen_message_id END,
        cost_usd = CASE WHEN $8 THEN s.cost_usd ELSE EXCLUDED.cost_usd END,
        updated_at = EXCLUDED.updated_at
      RETURNING *`, [
      input.conversationId, input.agentId, input.workspaceId ?? '',
      input.claudeSessionId === undefined, input.claudeSessionId ?? null,
      input.lastSeenMessageId === undefined, input.lastSeenMessageId ?? null,
      input.costUsd === undefined, input.costUsd ?? null, now(), this.machineId,
    ]);
    return sessionFromRow(r!);
  }

  // ---- workspaces, worktrees, settings
  async createWorkspace(input: { name: string; path: string; color?: string }): Promise<Workspace> {
    const id = randomUUID();
    await this.sql.tx(async () => {
      const last = await this.sql.one<{ p: number | null }>('SELECT MAX(position) AS p FROM workspaces');
      await this.sql.run('INSERT INTO workspaces (id, name, color, position, created_at) VALUES ($1, $2, $3, $4, $5)',
        [id, input.name, input.color ?? colorFor(id), (last?.p ?? 0) + 1, now()]);
      await this.setWorkspacePath(id, input.path);
    });
    return (await this.getWorkspace(id))!;
  }
  /** Where the workspace's folder is on this laptop. */
  async setWorkspacePath(id: string, path: string): Promise<void> {
    await this.sql.run(`INSERT INTO workspace_paths (workspace_id, machine_id, path) VALUES ($1, $2, $3)
      ON CONFLICT (workspace_id, machine_id) DO UPDATE SET path = EXCLUDED.path`, [id, this.machineId, path]);
  }
  async getWorkspace(id: string): Promise<Workspace | null> {
    const r = await this.sql.one<WorkspaceRow>(`${this.WORKSPACES} WHERE w.id = $1`, [id]);
    return r ? workspaceFromRow(r) : null;
  }
  /** Every workspace; `path` is null for one whose folder hasn't been set on this laptop yet. */
  async listWorkspaces(): Promise<Workspace[]> {
    return (await this.sql.many<WorkspaceRow>(`${this.WORKSPACES} ORDER BY w.position, w.created_at`)).map(workspaceFromRow);
  }
  /** Moves a project to `index` of the sidebar's Projects (counted without it), renumbering when the gap got too small,
   *  like moveConversation. Returns false when it's missing. */
  async moveWorkspace(id: string, index: number): Promise<boolean> {
    const all = await this.listWorkspaces();
    if (!all.some((w) => w.id === id)) return false;
    let others = all.filter((w) => w.id !== id);
    const i = Math.max(0, Math.min(index, others.length));
    const before = others[i - 1]?.position;
    const after = others[i]?.position;
    if (before !== undefined && after !== undefined && after - before < 1e-6) {
      await this.sql.tx(async () => {
        for (const [n, w] of others.entries()) await this.sql.run('UPDATE workspaces SET position = $1 WHERE id = $2', [n + 1, w.id]);
      });
      others = (await this.listWorkspaces()).filter((w) => w.id !== id);
    }
    await this.sql.run('UPDATE workspaces SET position = $1 WHERE id = $2', [positionAt(others, i), id]);
    return true;
  }
  async updateWorkspace(id: string, patch: { name?: string; color?: string; logo?: string }): Promise<Workspace | null> {
    const cur = await this.getWorkspace(id);
    if (!cur) return null;
    await this.sql.run('UPDATE workspaces SET name = $1, color = $2, logo = $3 WHERE id = $4',
      [patch.name ?? cur.name, patch.color ?? cur.color, patch.logo ?? cur.logo, id]);
    return this.getWorkspace(id);
  }
  /** Removes the workspace, its folders and worktree rows (on every laptop), and its channels (with their history).
   *  DMs in it move to No project, and their sessions in it are dropped. */
  async deleteWorkspace(id: string): Promise<void> {
    await this.sql.tx(async () => {
      for (const conv of await this.conversationsInWorkspace(id)) await this.deleteConversation(conv.id);
      await this.sql.run("UPDATE conversations SET workspace_id = NULL WHERE kind = 'direct' AND workspace_id = $1", [id]);
      await this.sql.run('DELETE FROM agent_sessions WHERE workspace_id = $1', [id]);
      await this.sql.run('DELETE FROM worktrees WHERE workspace_id = $1', [id]);
      await this.sql.run('DELETE FROM workspace_paths WHERE workspace_id = $1', [id]);
      await this.sql.run('DELETE FROM workspaces WHERE id = $1', [id]);
    });
  }
  async registerWorktree(input: { workspaceId: string; branch: string; path: string }): Promise<void> {
    await this.sql.run(`INSERT INTO worktrees (workspace_id, branch, path, created_at, machine_id) VALUES ($1, $2, $3, $4, $5)
      ON CONFLICT (workspace_id, machine_id, branch) DO UPDATE SET path = EXCLUDED.path, created_at = EXCLUDED.created_at`,
    [input.workspaceId, input.branch, input.path, now(), this.machineId]);
  }
  async getWorktree(workspaceId: string, branch: string): Promise<Omit<Worktree, 'exists'> | null> {
    const r = await this.sql.one<WorktreeRow>('SELECT * FROM worktrees WHERE workspace_id = $1 AND branch = $2 AND machine_id = $3', [workspaceId, branch, this.machineId]);
    return r ? { workspaceId: r.workspace_id, branch: r.branch, path: r.path, createdAt: r.created_at } : null;
  }
  async listWorktrees(workspaceId: string): Promise<Omit<Worktree, 'exists'>[]> {
    return (await this.sql.many<WorktreeRow>('SELECT * FROM worktrees WHERE workspace_id = $1 AND machine_id = $2 ORDER BY created_at', [workspaceId, this.machineId]))
      .map((r) => ({ workspaceId: r.workspace_id, branch: r.branch, path: r.path, createdAt: r.created_at }));
  }
  async unregisterWorktree(workspaceId: string, branch: string): Promise<void> {
    await this.sql.run('DELETE FROM worktrees WHERE workspace_id = $1 AND branch = $2 AND machine_id = $3', [workspaceId, branch, this.machineId]);
  }
  async getSetting(key: SettingKey, lock = false): Promise<string | null> {
    return (await this.sql.one<{ value: string }>(`SELECT value FROM settings WHERE key = $1${lock ? ' FOR UPDATE' : ''}`, [key]))?.value ?? null;
  }
  async setSetting(key: SettingKey, value: string | null): Promise<void> {
    if (value === null) await this.sql.run('DELETE FROM settings WHERE key = $1', [key]);
    else await this.sql.run('INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [key, value]);
  }

  // ---- approvals (this laptop's only: the turn waiting on one lives in this process)
  async insertApproval(input: { conversationId: string; agentId: string; toolName: string; input: unknown }): Promise<Approval> {
    const r = await this.sql.one<ApprovalRow>(`INSERT INTO approvals (id, conversation_id, agent_id, tool_name, input, status, created_at, resolved_at, machine_id)
      VALUES ($1, $2, $3, $4, $5, 'pending', $6, NULL, $7) RETURNING *`,
    [randomUUID(), input.conversationId, input.agentId, input.toolName, JSON.stringify(input.input ?? {}), now(), this.machineId]);
    return approvalFromRow(r!);
  }
  async getApproval(id: string): Promise<Approval | null> {
    const r = await this.sql.one<ApprovalRow>('SELECT * FROM approvals WHERE id = $1 AND machine_id = $2', [id, this.machineId]);
    return r ? approvalFromRow(r) : null;
  }
  /** Marks a pending approval. Returns null when it doesn't exist or was already resolved (the row is left alone). */
  async resolveApproval(id: string, status: Exclude<ApprovalStatus, 'pending'>): Promise<Approval | null> {
    const r = await this.sql.one<ApprovalRow>(`UPDATE approvals SET status = $1, resolved_at = $2 WHERE id = $3 AND status = 'pending' AND machine_id = $4 RETURNING *`,
      [status, now(), id, this.machineId]);
    return r ? approvalFromRow(r) : null;
  }
  async listApprovals(status: ApprovalStatus, conversationId?: string): Promise<Approval[]> {
    const rows = conversationId
      ? await this.sql.many<ApprovalRow>('SELECT * FROM approvals WHERE status = $1 AND conversation_id = $2 AND machine_id = $3 ORDER BY created_at', [status, conversationId, this.machineId])
      : await this.sql.many<ApprovalRow>('SELECT * FROM approvals WHERE status = $1 AND machine_id = $2 ORDER BY created_at', [status, this.machineId]);
    return rows.map(approvalFromRow);
  }
}

/** Every column but the search vector, which is only for the WHERE clause. */
const MESSAGE_COLUMNS = 'id, conversation_id, seq, sender, agent_id, kind, text, blocks, cost_usd, estimated_cost_usd, created_at, reaction';

/** Opens the database (`DATABASE_URL`, else PGlite in `pgDir`), brings its schema up to date and claims rows from
 *  before stage 27 for this laptop. `agentsDir` is where AGENT.md files live (data/agents). `beforeMigrate` runs on the
 *  database as it was (the data sync checks for local changes at the schema they were made in). */
export async function openDb(pgDir: string, agentsDir: string, machineId: string, beforeMigrate?: (sql: Sql) => Promise<void>): Promise<Db> {
  const sql = await openSql(pgDir);
  await beforeMigrate?.(sql);
  await migrate(sql);
  const db = new Db(sql, new AgentStore(agentsDir), machineId);
  await db.claimLocalRows();
  return db;
}

/** The machine id tests run as. */
export const TEST_MACHINE = 'test-machine';

/** A fresh in-memory database for a test. `agentsDir` omitted → a throwaway temp folder. */
export async function openTestDb(agentsDir?: string, machineId = TEST_MACHINE): Promise<Db> {
  return new Db(await openTestSql(), new AgentStore(agentsDir ?? mkdtempSync(join(tmpdir(), 'agents-'))), machineId);
}
