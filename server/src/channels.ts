import { execFileSync } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { LEGACY_STARTER_PORTRAITS, MAIN_CHANNEL_TITLE, STARTER_AGENTS, TASK_AGENT_TURNS, isProjectPlanningChannel, sameAgentName, type Agent, type ConversationMode, type ConversationWithMembers, type Task, type Workspace } from 'shared';
import type { Db } from './db.ts';
import { chooseWorkChannelName } from './workChannelNames.ts';
import type { EventBus } from './events.ts';
import type { TaskStore } from './tasks.ts';
import type { WorkspaceService } from './workspaces.ts';
import { checkedOutAt, defaultBranch, isBranchMerged, isGitRepo, isProtectedBranch, isValidBranchName } from './worktrees.ts';

export async function projectStarterIds(db: Db): Promise<string[]> {
  const saved = await db.getSetting('starter_agent_ids');
  const agents = db.listAgents();
  if (saved) {
    try {
      const ids: unknown = JSON.parse(saved);
      if (Array.isArray(ids)) return ids.filter((id): id is string => typeof id === 'string' && !!db.getAgent(id));
    } catch { /* Old installs have no starter ids. Fall back to the original starter names. */ }
  }
  const names = [...STARTER_AGENTS.map(({ agent }) => agent.name), ...Object.keys(LEGACY_STARTER_PORTRAITS), 'UX UI Designer'];
  return agents.filter((agent) => names.some((name) => sameAgentName(name, agent.name))).map((agent) => agent.id);
}

export async function ensureMainChannel(db: Db, project: Pick<Workspace, 'id'>, starterIds?: readonly string[]): Promise<ConversationWithMembers> {
  return db.ensureMainChannel(project.id, db.admin()?.id, starterIds ?? await projectStarterIds(db), starterIds !== undefined);
}

/** Existing projects and projects loaded from a pre-migration sync get their main channel once. */
export async function ensureMainChannels(db: Db): Promise<void> {
  for (const project of await db.listWorkspaces()) await ensureMainChannel(db, project);
}

/** A refused channel change: the route answers with `status` and the message (plus `extra`, e.g. `busy`). */
export class ChannelError extends Error {
  constructor(message: string, readonly status: 400 | 404 | 409 = 400, readonly extra: Record<string, unknown> = {}) { super(message); }
}

const isInside = (path: string, dir: string) => {
  const real = (p: string) => { try { return realpathSync(p); } catch { return resolve(p); } };
  const rel = relative(real(dir), real(path));
  return !!rel && !rel.startsWith('..') && !isAbsolute(rel);
};

/** A channel's branch: blank = auto (chat/<slug>); otherwise a valid name that is not the repo's main branch and is not
 *  checked out somewhere other than the app's own worktrees (`appWorktrees`), since git allows one checkout per branch. */
export function parseBranch(v: unknown, repoPath: string | null, appWorktrees: string): { error: string } | { value: string | null } {
  if (v === undefined || v === null || v === '') return { value: null };
  if (typeof v !== 'string') return { error: 'branch must be a string' };
  const b = v.trim();
  if (!b) return { value: null };
  if (!isValidBranchName(b)) return { error: 'branch must be a valid git branch name' };
  if (repoPath && isGitRepo(repoPath)) {
    if (isProtectedBranch(repoPath, b)) return { error: `agents never work on ${b}; pick another branch` };
    const at = checkedOutAt(repoPath, b);
    if (at && !isInside(at, appWorktrees)) {
      return { error: `${b} is checked out in ${at}, and git allows only one checkout per branch. Switch that folder to another branch first, or pick another name.` };
    }
  }
  return { value: b };
}

const names = (xs: string[]) => (xs.length === 1 ? xs[0] : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);

async function note(db: Db, bus: EventBus, conversationId: string, text: string): Promise<void> {
  const message = await db.insertMessage({ conversationId, sender: 'system', text });
  bus.emit({ type: 'message.created', message });
}

/** Adds agents to a channel with the checks every path shares (the Members modal, the admin's add_member tool and its
 *  staffing of a task), then posts one note naming them ("@QA Reviewer joined the channel, invited by Oscary."). Agents already
 *  in are skipped (`strict`: refused, for one agent asked for by name). `by` is who did it. Returns the channel as it is after. */
export async function addChannelMembers(db: Db, bus: EventBus, conversationId: string, agentIds: string[], by: string, opts: { strict?: boolean } = {}): Promise<ConversationWithMembers> {
  const conv = await db.getConversation(conversationId);
  if (!conv) throw new ChannelError('not found', 404);
  if (conv.kind !== 'group') throw new ChannelError('only channels have members you can change');
  if (conv.archivedAt) throw new ChannelError(`#${conv.title} is archived: unarchive it first`, 409);
  const fresh: Agent[] = [];
  for (const id of [...new Set(agentIds)]) {
    const agent = db.getAgent(id);
    if (!agent) throw new ChannelError('agentId must be an existing agent');
    if (!conv.members.some((m) => m.id === id)) fresh.push(agent);
  }
  if (!fresh.length) {
    if (opts.strict) throw new ChannelError(`${db.getAgent(agentIds[0])!.name} is already in the channel`);
    return conv;
  }
  for (const a of fresh) await db.addMember(conv.id, a.id);
  await note(db, bus, conv.id, `${names(fresh.map((a) => `@${a.name}`))} joined the channel, invited by ${by}.`);
  const after = (await db.getConversation(conv.id))!;
  bus.emit({ type: 'conversation.changed', conversation: after });
  return after;
}

export interface ChannelDeps {
  db: Db;
  bus: EventBus;
  tasks: TaskStore;
  workspaces: WorkspaceService;
  /** The app's data folder: its worktrees don't count as "checked out elsewhere". */
  dataDir: string;
  userName: () => string;
}

/** A manually opened work channel gets a card. A task-driven work channel already has a card. */
export type ChannelKind = 'work' | 'task' | 'discuss';

export interface NewChannel {
  kind: ChannelKind;
  title: string;
  /** A short readable name for the task card ("Launch page for Hello Minds"), written by the Manager. The channel and
   *  branch keep `title` (the slug). Blank or missing: the card is named like the channel, as before. */
  taskTitle?: string;
  /** null: a channel with no project (stage 48). It has no branch and no card, whatever `kind` says, and stays in
   *  Discuss mode like every channel without a card. */
  workspaceId: string | null;
  /** Unchecked input; blank uses the default work branch. */
  branch?: unknown;
  /** Agents besides the Manager. At least one, except for a task channel: the admin picks its team when the task starts. */
  memberIds: string[];
  /** Discuss mode and channel type are independent. */
  mode?: ConversationMode;
  /** A lane channel (stage 49): the work channel it is opened from, and its branch, where the lane's branch starts. */
  lane?: { of: string; baseBranch: string };
}

/** The one way a channel is made (stage 39): the new channel modal, the admin's create_channel tool, and task
 *  channels. The admin always joins (and orchestrates); a work channel gets its card. Everything is
 *  checked before anything is created. */
const channelQueues = new WeakMap<Db, Map<string, Promise<unknown>>>();

export async function createChannel(d: ChannelDeps, input: NewChannel): Promise<{ conversation: ConversationWithMembers; task: Task | null }> {
  const queues = channelQueues.get(d.db) ?? new Map<string, Promise<unknown>>();
  channelQueues.set(d.db, queues);
  const key = input.workspaceId ?? '';
  const previous = queues.get(key) ?? Promise.resolve();
  const next = previous.catch(() => {}).then(() => createNextChannel(d, input));
  queues.set(key, next);
  try {
    return await next;
  } finally {
    if (queues.get(key) === next) queues.delete(key);
  }
}

async function createNextChannel(d: ChannelDeps, input: NewChannel): Promise<{ conversation: ConversationWithMembers; task: Task | null }> {
  const { db, bus, tasks } = d;
  const requested = input.title.trim().replace(/^#/, '');
  if (!requested) throw new ChannelError('title is required');
  if (requested.toLowerCase() === MAIN_CHANNEL_TITLE) throw new ChannelError('#general is the project’s main channel');
  if (input.workspaceId === null) return createChannelWithoutProject(d, requested, input.memberIds);
  const ws = await db.getWorkspace(input.workspaceId);
  if (!ws) throw new ChannelError('workspaceId must be an existing project');
  const admin = db.admin();
  if (!admin) throw new ChannelError('there is no Manager; restart the app to set one up', 409);
  const ids = [...new Set(input.memberIds)].filter((id) => id !== admin.id);
  if (ids.some((id) => !db.getAgent(id))) throw new ChannelError('unknown agent id');
  const discussion = input.kind === 'discuss';
  const parsed = parseBranch(input.branch, ws.path, join(d.dataDir, 'worktrees'));
  if ('error' in parsed) throw new ChannelError(parsed.error);
  if (discussion && parsed.value) throw new ChannelError('a planning channel has no work branch');
  const channels = await db.conversationsInWorkspace(ws.id);
  const git = !!ws.path && isGitRepo(ws.path);
  const title = chooseWorkChannelName({
    desired: input.kind === 'task' ? parsed.value ?? requested : requested,
    repoPath: discussion ? null : ws.path,
    reservedTitles: channels.map((channel) => channel.title),
    reservedBranches: discussion ? [] : channels.flatMap((channel) => channel.branch ? [channel.branch] : []),
  });
  // Both labels share the allocated name. Previously linked channels never come through this path.
  const branch = git && !discussion ? title : null;
  if (branch && git && isProtectedBranch(ws.path!, branch)) throw new ChannelError(`agents never work on ${branch}; pick another branch`);
  const mode = discussion ? 'discuss' : input.mode ?? 'work';

  const created = await db.createConversation({
    kind: 'group', title, workspaceId: ws.id, branch, mode, maxAgentTurns: TASK_AGENT_TURNS,
    ...(input.lane && branch ? { laneOf: input.lane.of, baseBranch: input.lane.baseBranch } : {}),
  });
  for (const id of [admin.id, ...ids]) await db.addMember(created.id, id);
  let task: Task | null = null;
  if (input.kind === 'work') {
    task = await tasks.create(ws.id, {
      title: input.taskTitle?.trim() || requested, description: '', status: 'in_progress', assignee: null, priority: 'medium', branch, conversationId: created.id,
    });
    bus.emit({ type: 'task.changed', task });
  }
  const conversation = (await db.getConversation(created.id))!;
  bus.emit({ type: 'conversation.created', conversation });
  return { conversation, task };
}

/** A channel with no project (stage 48): a discussion with the Manager and the agents picked, in its own empty folder.
 *  No branch, no worktree and no task card, so it never reaches the board or a project's usage. */
async function createChannelWithoutProject(d: ChannelDeps, requested: string, memberIds: string[]): Promise<{ conversation: ConversationWithMembers; task: null }> {
  const { db, bus } = d;
  const admin = db.admin();
  if (!admin) throw new ChannelError('there is no Manager; restart the app to set one up', 409);
  const ids = [...new Set(memberIds)].filter((id) => id !== admin.id);
  if (ids.some((id) => !db.getAgent(id))) throw new ChannelError('unknown agent id');
  const title = chooseWorkChannelName({
    desired: requested, repoPath: null,
    reservedTitles: (await db.channelsWithoutProject()).map((channel) => channel.title), reservedBranches: [],
  });
  const created = await db.createConversation({ kind: 'group', title, workspaceId: null, branch: null, mode: 'discuss', maxAgentTurns: TASK_AGENT_TURNS });
  for (const id of [admin.id, ...ids]) await db.addMember(created.id, id);
  const conversation = (await db.getConversation(created.id))!;
  bus.emit({ type: 'conversation.created', conversation });
  return { conversation, task: null };
}

/** Where a channel's branch stands: whether removing its worktree would lose work. `merged` is null outside git. */
export interface BranchState { git: boolean; branch: string | null; merged: boolean | null; worktree: string | null; dirty: boolean }

export interface ChannelOpsDeps extends ChannelDeps {
  /** Agents are running or queued in the conversation. */
  busy: (conversationId: string) => boolean;
  /** Stops everything in the conversation and waits until it's idle. */
  stop: (conversationId: string) => Promise<void>;
  /** Ends what else runs for the conversation (its preview), before its folder may go. */
  closing?: (conversationId: string) => Promise<void>;
  /** Drops activity items pointing at deleted things. */
  prune: () => Promise<unknown>;
}

/** A work channel and its card: whichever side the user started from, both are found. */
interface Pair { conv: ConversationWithMembers | null; task: Task | null }

/** Archive, unarchive and delete for a channel and its card together (stage 39: one object, two views). Renaming touches only the channel. */
export class ChannelOps {
  constructor(private readonly d: ChannelOpsDeps) {}

  async fromConversation(id: string): Promise<Pair> {
    const conv = await this.d.db.getConversation(id);
    if (!conv) throw new ChannelError('not found', 404);
    return { conv, task: await this.d.tasks.forConversation(id) };
  }

  async fromTask(id: string): Promise<Pair> {
    const task = await this.d.tasks.get(id);
    if (!task) throw new ChannelError('not found', 404);
    return { conv: task.conversationId ? await this.d.db.getConversation(task.conversationId) : null, task };
  }

  async branchState(conv: ConversationWithMembers | null): Promise<BranchState> {
    const none: BranchState = { git: false, branch: null, merged: null, worktree: null, dirty: false };
    if (!conv || conv.kind !== 'group' || !conv.workspaceId || isProjectPlanningChannel(conv)) return none;
    const ws = await this.d.db.getWorkspace(conv.workspaceId);
    if (!ws?.path || !isGitRepo(ws.path)) return none;
    const branch = this.d.workspaces.branchFor(conv);
    const known = await this.d.db.getWorktree(ws.id, branch);
    const worktree = known && existsSync(join(known.path, '.git')) ? known.path : null;
    let dirty = false;
    if (worktree) {
      try { dirty = !!execFileSync('git', ['-C', worktree, 'status', '--porcelain'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); }
      catch { dirty = true; }
    }
    return { git: true, branch, merged: isBranchMerged(ws.path, defaultBranch(ws.path), branch), worktree, dirty };
  }

  private changed(p: Pair): void {
    if (p.task) this.d.bus.emit({ type: 'task.changed', task: p.task });
  }

  /** Archives both. Agents still working are stopped only with `stop` (the user confirmed); otherwise it refuses with
   *  `busy`. The worktree goes only when the branch is merged and nothing is left uncommitted; the branch always stays. */
  async archive(p: Pair, opts: { stop?: boolean } = {}): Promise<Pair & { keptWorktree: string | null; warning: string | null }> {
    const { db, bus, tasks } = this.d;
    if (p.conv?.kind === 'direct') throw new ChannelError('a DM cannot be archived');
    if (p.conv?.isMain) throw new ChannelError('#general cannot be archived');
    if ((p.conv?.archivedAt ?? p.task?.archivedAt)) throw new ChannelError('already archived', 409);
    if (p.conv && this.d.busy(p.conv.id)) {
      if (!opts.stop) throw new ChannelError(`agents are working in #${p.conv.title}`, 409, { busy: true });
      await this.d.stop(p.conv.id);
    }
    const at = new Date().toISOString();
    let keptWorktree: string | null = null;
    let warning: string | null = null;
    if (p.conv) {
      await this.d.closing?.(p.conv.id);
      const state = await this.branchState(p.conv);
      if (state.worktree && state.merged && !state.dirty) {
        const ws = (await db.getWorkspace(p.conv.workspaceId!))!;
        try { await this.d.workspaces.removeWorktree(ws, state.branch!); }
        catch (e) { keptWorktree = state.worktree; warning = `The worktree could not be removed: ${e instanceof Error ? e.message : String(e)}`; }
      } else if (state.worktree) {
        keptWorktree = state.worktree;
        warning = `${state.branch} has work that isn't merged${state.dirty ? ' (or uncommitted changes)' : ''}, so its worktree stays at ${state.worktree}. The branch is kept either way.`;
      }
      await db.updateConversation(p.conv.id, { archivedAt: at });
      await note(db, bus, p.conv.id, `${this.d.userName()} archived this channel.${keptWorktree ? ` Its worktree stays at ${keptWorktree} for the unmerged work.` : ''}`);
    }
    const task = p.task ? await tasks.setArchived(p.task.id, at) : null;
    const conv = p.conv ? (await db.getConversation(p.conv.id))! : null;
    if (conv) bus.emit({ type: 'conversation.changed', conversation: conv });
    const after = { conv, task };
    this.changed(after);
    return { ...after, keptWorktree, warning };
  }

  /** Brings both back: the card to the column it was in. A removed worktree is made again on the next turn. */
  async unarchive(p: Pair): Promise<Pair> {
    const { db, bus, tasks } = this.d;
    if (!(p.conv?.archivedAt ?? p.task?.archivedAt)) throw new ChannelError('not archived', 409);
    if (p.conv) {
      await db.updateConversation(p.conv.id, { archivedAt: null });
      await note(db, bus, p.conv.id, `${this.d.userName()} unarchived this channel.`);
    }
    const task = p.task ? await tasks.setArchived(p.task.id, null) : null;
    const conv = p.conv ? (await db.getConversation(p.conv.id))! : null;
    if (conv) bus.emit({ type: 'conversation.changed', conversation: conv });
    const after = { conv, task };
    this.changed(after);
    return after;
  }

  /** Deletes both (the channel's history too). The branch and any worktree stay on disk; the UI warns about unmerged work first. */
  async remove(p: Pair): Promise<void> {
    const { db, bus, tasks } = this.d;
    if (p.conv?.kind === 'direct' && p.conv.members.length) throw new ChannelError('delete the agent to remove a direct chat');
    if (p.conv?.isMain) throw new ChannelError('#general is removed only when the project is removed');
    if (p.conv && this.d.busy(p.conv.id)) throw new ChannelError('agents are still replying', 409, { busy: true });
    if (p.conv) {
      await this.d.closing?.(p.conv.id);
      await db.deleteConversation(p.conv.id);
      bus.emit({ type: 'conversation.deleted', conversationId: p.conv.id });
    }
    if (p.task) {
      await tasks.delete(p.task.id);
      bus.emit({ type: 'task.deleted', taskId: p.task.id, workspaceId: p.task.workspaceId });
    }
    await this.d.prune();
  }

  /** Renames the channel only; its card keeps its own title. A channel on the automatic branch (chat/<old name>) keeps it: the branch is pinned first. */
  async rename(p: Pair, title: string): Promise<Pair> {
    const { db, bus, tasks } = this.d;
    const t = title.trim().replace(/^#/, '');
    if (!t) throw new ChannelError('title is required');
    if (p.conv?.kind === 'direct') throw new ChannelError("a DM is named after its agent: rename the agent instead");
    if (p.conv?.isMain && t !== p.conv.title) throw new ChannelError('the main channel is always named #general');
    if (p.conv && t !== p.conv.title && t.toLowerCase() === MAIN_CHANNEL_TITLE) throw new ChannelError('#general is the project’s main channel');
    if (p.conv && t !== p.conv.title) {
      // A channel with no project has no branch to keep.
      const branch = p.conv.workspaceId ? p.conv.branch ?? this.d.workspaces.branchFor(p.conv) : null;
      if (branch !== p.conv.branch && this.d.busy(p.conv.id)) throw new ChannelError('agents are still replying', 409, { busy: true });
      await db.updateConversation(p.conv.id, { title: t, branch });
    }
    // The card keeps its own title: it is renamed from the card, never by a channel rename.
    const conv = p.conv ? (await db.getConversation(p.conv.id))! : null;
    if (conv && t !== p.conv!.title) bus.emit({ type: 'conversation.changed', conversation: conv });
    return { conv, task: p.task };
  }

  /** "Make this a task": a discussion channel gets its card (In progress) and a branch, and switches to Work mode. */
  async makeTask(conv: ConversationWithMembers, title?: string): Promise<Pair> {
    const { db, bus, tasks, workspaces } = this.d;
    if (conv.kind !== 'group') throw new ChannelError('only a channel can become a task');
    if (conv.isMain) throw new ChannelError('#general cannot become a task');
    if (conv.taskId) throw new ChannelError('this channel already has a task', 409);
    if (conv.archivedAt) throw new ChannelError('unarchive the channel first', 409);
    if (!conv.workspaceId) throw new ChannelError('a channel with no project has no board for a task card');
    const ws = await db.getWorkspace(conv.workspaceId);
    if (!ws) throw new ChannelError("the channel's project no longer exists");
    const branch = conv.branch ?? workspaces.branchFor(conv);
    if (ws.path && isGitRepo(ws.path) && isProtectedBranch(ws.path, branch)) throw new ChannelError(`agents never work on ${branch}; pick another branch`);
    if (this.d.busy(conv.id)) throw new ChannelError('agents are still replying', 409, { busy: true });
    const task = await tasks.create(ws.id, {
      title: title?.trim() || conv.title, description: '', status: 'in_progress', assignee: null, priority: 'medium', branch, conversationId: conv.id,
    });
    await db.updateConversation(conv.id, { branch, mode: 'work' });
    const git = !!ws.path && isGitRepo(ws.path);
    await note(db, bus, conv.id, `${this.d.userName()} made this channel a task: ${task.title}.${git ? ` Agents here work on ${branch}.` : ''}`);
    const after = (await db.getConversation(conv.id))!;
    bus.emit({ type: 'conversation.changed', conversation: after });
    bus.emit({ type: 'task.changed', task });
    return { conv: after, task };
  }
}
