import { execFileSync } from 'node:child_process';
import { TASK_PRIORITIES, TASK_STATUSES, type ConversationWithMembers, type Task, type TaskStatus, type TodoDetail } from 'shared';
import { quietly, type ActivityStore } from './activity.ts';
import type { Db } from './db.ts';
import type { EventBus } from './events.ts';
import type { Orchestrator } from './orchestrator.ts';
import { ChannelError, createChannel } from './channels.ts';
import type { TaskStore } from './tasks.ts';
import type { WorkspaceService } from './workspaces.ts';
import { defaultBranch, isGitRepo, isProtectedBranch } from './worktrees.ts';

export type StartKind = 'staff' | 'review';

/** Which moves start agents: Backlog → In progress staffs the task (and so does reopening it from Done, in the same
 *  channel and branch), In progress → Review starts a review. */
export function startKindFor(prev: TaskStatus, next: TaskStatus): StartKind | null {
  if ((prev === 'backlog' || prev === 'done') && next === 'in_progress') return 'staff';
  if (prev === 'in_progress' && next === 'review') return 'review';
  return null;
}

/** A readable slug for channel and branch names; non-Latin titles fall back to the task id. */
export function taskSlug(task: Pick<Task, 'id' | 'title'>): string {
  const s = task.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '');
  return s || task.id.slice(0, 8);
}

/** The task card shows the first SAY: line of the admin's latest wrap-up, so every brief says what it is for. */
const WRAP_UP = 'When the work is done, wrap it up with "SAY: ..." lines. The task card shows the first one, so start with the result.';

const statusLabel = (s: TaskStatus) => TASK_STATUSES.find((x) => x.id === s)?.label ?? s;
const priorityLabel = (t: Task) => TASK_PRIORITIES.find((p) => p.id === t.priority)?.label ?? t.priority;

/** `git diff --stat` of the branch against base, for sizing a review. Empty when there is nothing or git fails. */
function diffStat(repo: string, base: string, branch: string): string {
  try { return execFileSync('git', ['-C', repo, 'diff', '--stat', `${base}...${branch}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); }
  catch { return ''; }
}

export interface TaskFlowDeps {
  db: Db;
  bus: EventBus;
  tasks: TaskStore;
  activity: ActivityStore;
  orchestrator: Orchestrator;
  workspaces: WorkspaceService;
  /** The app's data folder (a task's branch may be checked out in its worktrees). */
  dataDir: string;
  userName: () => string;
  /** What the project's TODO.md says about the card beyond its title and details (stage 53). */
  todoDetail?: (task: Task) => Promise<TodoDetail | null>;
}

/** Turns task card moves into agent work in the task's own channel, and carries the channel's news back to the card. */
export class TaskFlow {
  /** A TODO run (stage 54) reports once, at its end, and builds its own items: its channels post no updates and its cards
   *  start nobody. */
  inRun: { channel: (conversationId: string) => Promise<boolean>; task: (task: Task) => Promise<boolean> } | null = null;

  constructor(private readonly d: TaskFlowDeps) {
    const later = (work: () => Promise<unknown>) => { work().catch((err) => console.error('task flow:', err)); };
    d.orchestrator.onPmReply((conversationId, parsed, followingAssignment) => {
      const say = parsed.say;
      // Said along with assignments, it tells the user who is doing what (stage 57): no result yet.
      if (!say || parsed.assignments.length) return;
      later(async () => {
        const task = await d.tasks.forConversation(conversationId);
        if (!task) return;
        this.changed(await d.tasks.setMeta(task.id, { lastReport: say.split('\n')[0].trim() }));
        if (await this.inRun?.channel(conversationId)) return;
        // In progress, the "ready for review" item (onIdle) already says so; any other status gets the report as news.
        if (task.status !== 'in_progress') await d.activity.workDone(conversationId, say.split('\n')[0]);
        if (!followingAssignment || parsed.ask) return;
        const channel = await d.db.getConversation(conversationId);
        if (!channel?.workspaceId || channel.isMain) return;
        const main = (await d.db.conversationsInWorkspace(channel.workspaceId)).find((item) => item.isMain);
        // The Manager's own reply in the planning channel, not a system line: it reports what its work channel did.
        if (main) await this.reply(main.id, `Update from [#${channel.title}](#/c/${channel.id}):\n\n${say}`);
      });
    });
    d.orchestrator.onIdle((conversationId, ran) => later(async () => {
      if (await this.inRun?.channel(conversationId)) return;
      const task = await d.tasks.forConversation(conversationId);
      if (task?.status === 'in_progress' && ran.length) await d.activity.taskReady(task);
      else if (!task && ran.length) await d.activity.workDone(conversationId);
    }));
    // The card shows the channel's members and cost: refresh it when either changes.
    d.bus.subscribe((e) => {
      const id = e.type === 'turn.done' ? e.message.conversationId : e.type === 'conversation.changed' ? e.conversation.id : null;
      if (!id) return;
      // Deferred so the event that caused the refresh reaches every listener first.
      queueMicrotask(() => later(async () => {
        const task = await d.tasks.forConversation(id);
        if (task) this.changed(task);
      }));
    });
  }

  private changed(task: Task | null): void {
    if (task) this.d.bus.emit({ type: 'task.changed', task });
  }

  /** Called after a task's status changed. Returns the task as it is afterwards (its channel or start error may be new). */
  async onMove(prev: Task, next: Task): Promise<Task> {
    if (await this.inRun?.task(next)) return next;
    const kind = startKindFor(prev.status, next.status);
    if (kind) return this.start(next, kind);
    const conv = next.conversationId ? await this.d.db.getConversation(next.conversationId) : null;
    if (conv) await this.post(conv.id, 'system', `${this.d.userName()} moved this to ${statusLabel(next.status)}.`);
    return next;
  }

  /** Makes sure the task has a channel and a worktree, then hands the admin a brief. A failure is saved on the task. */
  async start(task: Task, kind: StartKind): Promise<Task> {
    let conv: ConversationWithMembers;
    try {
      conv = await this.ensureChannel(task);
      await this.d.workspaces.ensureCwd(conv);
    } catch (e) {
      const t = (await this.d.tasks.setMeta(task.id, { startError: e instanceof Error ? e.message : String(e) }))!;
      this.changed(t);
      await quietly(this.d.activity.startFailed(t, t.startError ?? 'unknown reason'));
      return t;
    }
    let t = (await this.d.tasks.get(task.id))!;
    if (t.startError) { t = (await this.d.tasks.setMeta(t.id, { startError: null }))!; this.changed(t); }
    await this.post(conv.id, 'user', await this.brief(t, conv, kind), 'task');
    await this.d.orchestrator.handleTaskBrief((await this.d.db.getConversation(conv.id))!);
    return t;
  }

  /** The task's channel: the linked one when it still exists in the task's workspace, else a new channel and branch with one allocated name with just the admin, which picks the team once it reads the brief. Throws a
   *  readable reason. */
  async ensureChannel(task: Task): Promise<ConversationWithMembers> {
    const { db, tasks, bus } = this.d;
    const admin = db.admin();
    if (!admin) throw new Error('there is no admin; restart the app to set one up');
    const linked = task.conversationId ? await db.getConversation(task.conversationId) : null;
    if (linked && linked.workspaceId === task.workspaceId) {
      if (!linked.members.some((m) => m.id === admin.id)) await db.addMember(linked.id, admin.id);
      return (await db.getConversation(linked.id))!;
    }
    const ws = await db.getWorkspace(task.workspaceId);
    if (!ws) throw new Error('the task\'s workspace no longer exists');
    let created: ConversationWithMembers;
    try {
      ({ conversation: created } = await createChannel(this.d, {
        kind: 'task', title: taskSlug(task), workspaceId: ws.id, branch: task.branch, memberIds: [],
      }));
    } catch (e) {
      throw new Error(e instanceof ChannelError ? e.message.replace('pick another branch', 'set another branch on the task') : String(e));
    }
    this.changed(await tasks.update(task.id, { conversationId: created.id, branch: created.branch }));
    const conv = (await db.getConversation(created.id))!;
    bus.emit({ type: 'conversation.changed', conversation: conv });
    const general = (await db.conversationsInWorkspace(ws.id)).find((channel) => channel.isMain);
    if (general) await this.post(general.id, 'system', `Started [#${conv.title}](#/c/${conv.id}) for ${task.title}.`);
    return conv;
  }

  private async post(conversationId: string, sender: 'user' | 'system', text: string, kind: 'task' | 'chat' = 'chat'): Promise<void> {
    const message = await this.d.db.insertMessage({ conversationId, sender, kind, text });
    this.d.bus.emit({ type: 'message.created', message });
  }

  /** A message from the Manager (a system note when there is none). */
  private async reply(conversationId: string, text: string): Promise<void> {
    const admin = this.d.db.admin();
    if (!admin) return this.post(conversationId, 'system', text);
    const message = await this.d.db.insertMessage({ conversationId, sender: 'agent', agentId: admin.id, kind: 'chat', text, blocks: [{ type: 'text', text }] });
    this.d.bus.emit({ type: 'message.created', message });
  }

  /** What the admin reads. The first line is what the channel shows on the task card. */
  private async brief(task: Task, conv: ConversationWithMembers, kind: StartKind): Promise<string> {
    const ws = await this.d.db.getWorkspace(task.workspaceId);
    const repo = ws?.path ?? null;
    const git = repo !== null && isGitRepo(repo);
    const base = git ? defaultBranch(repo) : null;
    const branch = this.d.workspaces.branchFor(conv);
    if (kind === 'staff') {
      const todo = await this.d.todoDetail?.(task).catch(() => null) ?? null;
      return [
        `Moved to In progress: ${task.title}`,
        ``,
        `Priority: ${priorityLabel(task)}`,
        ``,
        task.description.trim() || '(no description)',
        ``,
        ...(todo?.solution ? [`Approved solution: ${todo.solution}`, ``] : []),
        ...(todo?.notes ?? []).flatMap((n) => [`From TODO.md, "${n.heading}":`, n.text.slice(0, 6000), ``]),
        git
          ? `Pick the agents for this and assign the work. Agents: you work on the branch \`${branch}\`; commit your work there with clear messages when you finish, and never merge or push to \`${base}\`.`
          : `Pick the agents for this and assign the work.`,
        ``,
        WRAP_UP,
      ].join('\n');
    }
    const stat = git ? diffStat(repo, base!, branch) : '';
    return [
      `Moved to Review: ${task.title}`,
      ``,
      git
        ? `This task is ready for review. Have a reviewer check the changes on this branch against \`${base}\` (\`git diff ${base}...HEAD\`) and report findings.`
        : `This task is ready for review. Have a reviewer check the work in this folder and report findings.`,
      ``,
      WRAP_UP,
      ...(stat ? [``, `Changes so far:`, '```', stat, '```'] : git ? [``, `(No committed changes on \`${branch}\` yet.)`] : []),
    ].join('\n');
  }
}
