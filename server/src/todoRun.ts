import { execFileSync } from 'node:child_process';
import { ENGINES, canWrite, onVacation, type Agent, type ConversationWithMembers, type Task, type TodoBarInfo } from 'shared';
import { ChannelError, createChannel, type ChannelDeps } from './channels.ts';
import { estimateNote, money } from './laneReport.ts';
import type { LaneMerger } from './laneMerge.ts';
import { waitsOnUser, type LaneRunner } from './laneRun.ts';
import { MAX_LANES, openLanes, type LanePlan, type LaneRunPlan, type LaneState, type LaneTeam, type OpenLanesDeps } from './lanes.ts';
import type { Orchestrator } from './orchestrator.ts';
import { TodoError, type TodoCleanup } from './todo.ts';
import { CLEANUP_OVER, type TodoBoard } from './todoBoard.ts';
import { isBranchMerged, isGitRepo } from './worktrees.ts';

/** An item the user approved with Start, as the file had it then. `id` is its row's fixed id. */
interface RunItem {
  id: string; title: string; text: string;
  /** What the row said when the user approved it (title and text, before any note was added to `text`): a row that says
   *  something else at the end was changed during the run, so it isn't ticked off. */
  seen?: string;
}
const seenOf = (i: { title: string; text: string }) => `${i.title}\n${i.text}`;
type Verdict = 'pass' | 'fail' | null;
/** A reviewer's verdict: PASS or FAIL at the start, "Verdict: FAIL", or the word in capitals anywhere ("Item 1: FAIL, ...").
 *  Null when the review doesn't say. */
export function verdictOf(text: string): Verdict {
  const word = (w: string | undefined): Verdict => (w ? (w.toLowerCase() === 'pass' ? 'pass' : 'fail') : null);
  const first = /^[\s\W]*(pass|fail)\b/i.exec(text)?.[1] ?? /\bverdict\W{0,4}(pass|fail)\b/i.exec(text)?.[1];
  if (first) return word(first);
  if (/\bFAIL\b/.test(text)) return 'fail';
  return /\bPASS\b/.test(text) ? 'pass' : null;
}

/** A project's latest run, in the synced settings. */
interface TodoRun {
  workspaceId: string;
  /** The laptop it was started on: its branches and folders are there. */
  machineId: string;
  /** The work channel it runs in (lane 1). */
  channelId: string;
  status: 'running' | 'ended';
  /** Why it ends early; set before anything is stopped, so nothing starts any more. */
  end?: 'stopped' | 'limit' | 'stuck';
  limitUsd: number;
  /** In the app's numbering, which the Manager's lanes use. */
  items: RunItem[];
  /** Times the Manager was asked to open the lanes. */
  nudges: number;
  /** After it ended: what stayed open, so the next run knows. */
  left?: { id: string; why: string; branch: string | null }[];
}

const END_WORDS = { stopped: 'you stopped the run before it was finished', limit: 'the run reached its cost limit before it was finished', stuck: 'it was never started' } as const;
const MAX_NUDGES = 2;
const SHOTS_PER_LANE = 4;
const link = (c: { id: string; title: string }) => `[#${c.title}](#/c/${c.id})`;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const uniq = <T>(xs: T[]) => [...new Set(xs)];

export interface TodoRunDeps extends ChannelDeps {
  todos: TodoBoard; orchestrator: Orchestrator; lanes: LaneRunner; merger: LaneMerger;
  /** Starts a lane and logs it, as for any lane run. */
  openLanes: Pick<OpenLanesDeps, 'startLane' | 'opened'>;
}

/** Stage 54: building a project's open TODO items with the team. Start approves the items open then; the Manager groups
 *  them into lanes (open_lanes) and the lane machinery of stage 49 builds, reviews and merges them. What must not depend
 *  on the model is here: which items are in the run, the cost limit, what counts as done, Stop, and moving the rows. A
 *  row turns Partial (In progress on the board) when its lane gets to it, and Done at the end, once its item passed review
 *  and its work is in the run's branch; every other row is Open again then, and the next Start takes it again. */
export class TodoRuns {
  /** Runs started or continued since the app started. Any other running one was interrupted by a restart. */
  private alive = new Set<string>();
  private starting = new Set<string>();
  private stopping = new Map<string, Promise<void>>();
  /** Per project, the card moves under way, one after another: the end of a run waits for them. */
  private moving = new Map<string, Promise<void>>();
  /** The items a run already moved to In progress (`channelId:itemId`). Each moves once, so a row
   *  someone changes in the file stays that way. */
  private moved = new Set<string>();

  constructor(private readonly d: TodoRunDeps) {
    const { orchestrator, lanes, merger, bus } = d;
    const later = (work: () => Promise<unknown>) => { work().catch((e) => console.error('TODO run:', e)); };
    orchestrator.runGate = async (id) => {
      const run = await this.runOf(id);
      if (run) return !!run.end || await this.overLimit(run);
      return this.orphaned(id); // the run's channel is gone: closed, not open
    };
    orchestrator.holdAssignments = async (id) => { const run = await this.runOf(id); return !!run && !await lanes.planOf(run.channelId); };
    orchestrator.addPmNote((id) => this.planningNote(id));
    orchestrator.onIdle((id) => later(() => this.idle(id)));
    lanes.checkDone = (conv, state, plan, newly) => this.checkDone(conv, state, plan, newly);
    lanes.endReason = async (id) => { const end = (await this.runOf(id))?.end; return end ? END_WORDS[end] : null; };
    merger.stopped = async (id) => !!(await this.runOf(id))?.end;
    bus.subscribe((e) => {
      if (e.type === 'conversation.changed' && e.conversation.lane) later(async () => { const run = await this.runOf(e.conversation.id); if (run) { this.changed(run); await this.moveCards(run.workspaceId); } });
      // Its cost is saved right after the turn ends.
      const id = e.type === 'turn.done' ? e.message.conversationId : e.type === 'turn.silent' ? e.conversationId : null;
      if (id) setTimeout(() => later(async () => { const run = await this.runOf(id); if (run) { this.changed(run); await this.overLimit(run); } }), 200).unref();
    });
  }

  private changed(run: Pick<TodoRun, 'workspaceId'>): void { this.d.bus.emit({ type: 'todo.changed', workspaceId: run.workspaceId }); }
  private save(run: TodoRun): Promise<void> { return this.d.db.setSetting(`todo_run:${run.workspaceId}`, JSON.stringify(run)); }
  private async last(workspaceId: string): Promise<TodoRun | null> {
    try { return JSON.parse(await this.d.db.getSetting(`todo_run:${workspaceId}`) ?? 'null') as TodoRun | null; } catch { return null; }
  }
  /** The run going on in the project. One whose channel was deleted or archived is over. */
  async current(workspaceId: string): Promise<TodoRun | null> {
    const run = await this.last(workspaceId);
    if (run?.status !== 'running') return null;
    const conv = await this.d.db.getConversation(run.channelId);
    return conv && !conv.archivedAt ? run : null;
  }
  /** The run a channel is part of (its own channel, or a lane's). */
  private async runOf(conversationId: string): Promise<TodoRun | null> {
    const conv = await this.d.db.getConversation(conversationId);
    const run = conv?.kind === 'group' && conv.workspaceId ? await this.current(conv.workspaceId) : null;
    return run && run.channelId === (conv!.laneOf ?? conv!.id) ? run : null;
  }
  /** True when the channel belongs to a run that is still marked running, but whose own channel is deleted or archived
   *  (so `current` can't see it). Nothing may run there: the limit and Stop can't be applied to it any more. */
  private async orphaned(conversationId: string): Promise<boolean> {
    const conv = await this.d.db.getConversation(conversationId);
    if (conv?.kind !== 'group' || !conv.workspaceId) return false;
    const run = await this.last(conv.workspaceId);
    return run?.status === 'running' && run.channelId === (conv.laneOf ?? conv.id) && !await this.current(conv.workspaceId);
  }
  async has(conversationId: string): Promise<boolean> { return !!await this.runOf(conversationId); }
  async hasItem(workspaceId: string, itemId: string | null | undefined): Promise<boolean> {
    return !!itemId && !!(await this.current(workspaceId))?.items.some((i) => i.id === itemId);
  }

  /** Why the user can't move this card now: the run going on has it, as one of its items or as a channel's card. A run
   *  can't stop one item. Null when nothing holds it. */
  async holds(task: Pick<Task, 'workspaceId' | 'todoId' | 'conversationId'>): Promise<string | null> {
    const run = await this.current(task.workspaceId);
    if (!run || !(await this.hasItem(task.workspaceId, task.todoId) || (task.conversationId && await this.has(task.conversationId)))) return null;
    return run.machineId === this.d.db.machineId
      ? "The team is building this as part of the TODO, and one task can't be stopped on its own. To move it, press Stop on the TODO bar first."
      : 'The team is building this as part of the TODO on your other laptop. To move it, stop the TODO there first.';
  }

  // ---- cost

  private async channels(run: TodoRun): Promise<string[]> { return uniq([run.channelId, ...(await this.d.lanes.planOf(run.channelId))?.laneIds ?? []]); }
  private async spent(run: TodoRun) { return this.d.db.spend(await this.channels(run)); }
  /** True once the run has spent its limit, which stops it. */
  private async overLimit(run: TodoRun): Promise<boolean> {
    const s = await this.spent(run);
    if (s.costUsd + s.estimatedUsd < run.limitUsd) return false;
    void this.stop(run.workspaceId, 'limit').catch((e) => console.error('TODO run:', e));
    return true;
  }

  // ---- the bar

  private async readiness(workspaceId: string): Promise<{ problem: string | null; git: boolean }> {
    const ws = await this.d.db.getWorkspace(workspaceId);
    const git = !!ws?.path && isGitRepo(ws.path);
    const { builders, reviewers } = this.team();
    const problem = !ws?.path ? `${ws?.name ?? 'This project'}'s folder isn't set on this laptop yet.`
      : git && !hasCommit(ws.path) ? `${ws.name} has no saved version in Git yet. Make a first commit, then start.`
      : !builders.length ? "None of your agents can build yet. Create one that can change files first."
      : reviewers.length < 2 ? 'You need two agents: one to build, and another to check the work. Create one more first.' : null;
    return { problem, git };
  }
  /** Who can be picked: at work, on this Mac. A Mind can't see the files. */
  private team(): { builders: Agent[]; reviewers: Agent[] } {
    const reviewers = this.d.db.listAgents().filter((a) => !a.admin && !onVacation(a) && !a.linked?.error && ENGINES[a.engine].localFiles);
    return { reviewers, builders: reviewers.filter(canWrite) };
  }

  async bar(workspaceId: string): Promise<TodoBarInfo> {
    const { db, lanes, todos } = this.d;
    // A file that is missing, empty or on the other laptop has nothing to start; the Tasks page says what to do about it.
    const items = await todos.openItems(workspaceId).catch((e) => { if (e instanceof TodoError) return []; throw e; });
    const run = await this.current(workspaceId);
    const { problem, git } = await this.readiness(workspaceId);
    const own = new Set(run?.items.map((i) => i.id));
    const open = items.filter((i) => !own.has(i.id)).length;
    const base = { workspaceId, open, problem, maxLanes: git ? MAX_LANES : 1, cleanFirst: open > CLEANUP_OVER, suggestedLimitUsd: Math.min(50, Math.max(5, open * 3)) };
    if (!run) return { ...base, run: null };
    const plan = await lanes.planOf(run.channelId);
    const ids = await this.channels(run);
    let done = 0, working = 0, needsYou: { id: string; title: string } | null = null;
    for (const id of ids) {
      const conv = await db.getConversation(id);
      if (!conv) continue;
      const state = await lanes.stateOf(id);
      done += state?.items.filter((i) => i.done).length ?? 0;
      if (state?.status === 'finished' && plan?.phase !== 'merging') continue;
      const waits = !this.d.orchestrator.isActive(id) && waitsOnUser(await db.listMessages(id, { last: 20 }), conv);
      const asks = waits || (await db.listApprovals('pending', id)).length > 0;
      if (asks) needsYou ??= { id, title: conv.title };
      if (state?.status === 'running' && !waits) working += 1;
    }
    const state = run.machineId !== db.machineId ? 'elsewhere' as const : this.stopping.has(workspaceId) ? 'stopping' as const
      : run.end || !this.alive.has(run.channelId) ? 'interrupted' as const : !plan ? 'preparing' as const : plan.phase === 'running' ? 'building' as const : 'merging' as const;
    const s = await this.spent(run);
    const idle = state === 'interrupted' || state === 'elsewhere';
    return { ...base, run: {
      channelId: run.channelId, title: (await db.getConversation(run.channelId))!.title, state, done, total: run.items.length, working: idle ? 0 : working,
      spentUsd: s.costUsd + s.estimatedUsd, limitUsd: run.limitUsd, needsYou: idle ? null : needsYou,
    } };
  }

  // ---- start

  /** The user's Start: approves the items open now (`expected`: how many the confirm showed) and hands them to the Manager
   *  in a work channel of their own. */
  async start(workspaceId: string, limitUsd: number, expected: number): Promise<{ channelId: string }> {
    const { db, todos, bus, orchestrator } = this.d;
    if (this.starting.has(workspaceId) || await this.current(workspaceId)) throw new TodoError('The team is already building this TODO.');
    this.starting.add(workspaceId);
    try {
      const { problem, git } = await this.readiness(workspaceId);
      if (problem) throw new TodoError(problem);
      const items = await todos.openItems(workspaceId, { stamp: true });
      if (!items.length) throw new TodoError('There is nothing open in this TODO.');
      if (items.length !== expected) throw new TodoError(`The TODO changed while you were looking: it has ${plural(items.length, 'open item')} now. Press Start again to see them.`);
      const ws = (await db.getWorkspace(workspaceId))!;
      // What an earlier run left: the new one carries on from its branch while that isn't merged, so nothing is lost.
      const before = await this.last(workspaceId);
      const old = before ? await db.getConversation(before.channelId) : null;
      const base = git && before?.machineId === db.machineId && old?.branch && !isBranchMerged(ws.path!, 'HEAD', old.branch) ? old.branch : null;
      for (const item of items) {
        (item as RunItem).seen = seenOf(item);
        const left = before?.left?.find((l) => l.id === item.id);
        if (left) item.text = `${item.text}\n\nTried in an earlier run: ${left.why}.${left.branch && git && left.branch !== base ? ` That work is on the branch \`${left.branch}\`: look at it first and reuse what is right.` : ''}`.trim();
      }
      let conversation: ConversationWithMembers;
      try { ({ conversation } = await createChannel(this.d, { kind: 'work', title: 'todo-run', taskTitle: `Build the TODO (${plural(items.length, 'item')})`, workspaceId, memberIds: [], ...(base ? { baseBranch: base } : {}) })); }
      catch (e) { throw e instanceof ChannelError ? new TodoError(e.message) : e; }
      await this.save({ workspaceId, machineId: db.machineId, channelId: conversation.id, status: 'running', limitUsd, items, nudges: 0 });
      this.alive.add(conversation.id);
      await todos.started(workspaceId);
      const text = [`Build the TODO: ${plural(items.length, 'item')}`, '', ...items.map((i, n) => `${n + 1}. ${i.title}`), '', `Spend at most ${money(limitUsd)}.`].join('\n');
      bus.emit({ type: 'message.created', message: await db.insertMessage({ conversationId: conversation.id, sender: 'user', kind: 'task', text }) });
      await this.tellMain(workspaceId, `Started building ${plural(items.length, 'TODO item')} in ${link(conversation)}.`, false);
      orchestrator.handleTaskBrief(conversation);
      return { channelId: conversation.id };
    } finally { this.starting.delete(workspaceId); }
  }

  /** The Manager's instructions until the lanes are open. */
  private async planningNote(conversationId: string): Promise<string> {
    const run = await this.runOf(conversationId);
    if (!run || run.channelId !== conversationId || await this.d.lanes.planOf(conversationId)) return '';
    const git = (await this.readiness(run.workspaceId)).git;
    const max = git ? MAX_LANES : 1;
    const clean = run.items.length > CLEANUP_OVER;
    return [
      `The user pressed Start on this project's TODO. That approved exactly these items, in the app's numbers:`,
      this.itemList(run, true),
      ``,
      `Do these steps now, in this turn, without asking whether to go on:`,
      ...(clean ? [`- First clean up, because there are more than ${CLEANUP_OVER} items: read list_todo, then call clean_up_todo once with only items of this list. It answers with the new numbers. Go straight on.`] : []),
      `- Use ASK only when two items conflict or one is too unclear to build. Make every other choice yourself.`,
      `- Call open_lanes. This step is required, also when everything fits in one lane: nobody can be assigned before it. Use the item numbers above and put every item in a lane.`,
      max > 1 ? `  At most ${max} lanes. Items that touch the same files, or where one needs another, share a lane. Items that don't get lanes of their own, so they are built at the same time. An item that changes sign-in, dependencies or project-wide config runs alone, in the last lane.`
        : `  This project has no git, so use one lane with every item.`,
      `  For each lane name "builders", one agent per item in the lane's order, picked for that item: a designer for a new screen, flow or feature; a visual designer when only the look changes; a bug fixer or developer for the rest. Name a "reviewer" who builds nothing in that lane. Only use agents from your list.`,
      `  When you assign a reviewer, tell them to start the review with PASS or FAIL. An item counts as done only after its builder replied and its reviewer then answered PASS; if a review doesn't say, ask the reviewer again for PASS or FAIL.`,
      `- Then assign lane 1's first item here: its builder, THEN its reviewer.`,
      `Don't change these items' status: the app marks them Partial while they are built, and Done at the end.`,
    ].join('\n');
  }

  private itemList(run: TodoRun, text = false): string {
    return run.items.map((i, n) => `${n + 1}. ${i.title}${text && i.text ? `\n${i.text.slice(0, 1200).replace(/^/gm, '   ')}` : ''}`).join('\n');
  }

  /** open_lanes in a run: the items are the approved ones, whatever the Manager wrote, with a team per lane. Null when the
   *  channel isn't a run's. */
  async openLanes(conversationId: string, lanes: { items: number[]; builders?: string[]; reviewer?: string }[], alone: number[] | undefined, brief: string) {
    const run = await this.runOf(conversationId);
    if (!run || run.channelId !== conversationId) return null;
    const list = `The items:\n${this.itemList(run)}`;
    const { builders, reviewers } = this.team();
    const problems: string[] = [];
    const named = (from: Agent[], name: string) => from.find((a) => [a.id, a.name.toLowerCase(), a.slug].includes(name.trim().replace(/^@/, '').toLowerCase()));
    const planned: LanePlan['lanes'] = lanes.map((lane, i) => {
      const n = i + 1;
      const names = lane.builders?.length === 1 ? lane.items.map(() => lane.builders![0]) : lane.builders ?? [];
      if (!names.length || names.length !== lane.items.length) { problems.push(`Lane ${n} needs "builders": one agent per item, in the same order.`); return { items: lane.items }; }
      const picked = names.map((name) => named(builders, name));
      const missing = names.filter((_, j) => !picked[j]);
      if (missing.length) problems.push(`Lane ${n}: ${uniq(missing).join(', ')} can't build here. Agents who can: ${builders.map((a) => a.name).join(', ')}.`);
      const reviewer = lane.reviewer ? named(reviewers, lane.reviewer) : undefined;
      if (!reviewer || picked.includes(reviewer)) problems.push(`Lane ${n} needs a "reviewer" who builds nothing in it. Agents who can review: ${reviewers.filter((a) => !picked.includes(a)).map((a) => a.name).join(', ') || 'none left, so give its items to one builder'}.`);
      const who = (a: Agent) => ({ id: a.id, name: a.name });
      return { items: lane.items, ...(reviewer && !missing.length ? { team: { builders: picked.map((a) => who(a!)), reviewer: who(reviewer) } satisfies LaneTeam } : {}) };
    });
    if (problems.length) throw new ChannelError(`${problems.join(' ')}\n${list}`);
    try {
      return await openLanes({ ...this.d, ...this.d.openLanes }, conversationId, { items: run.items.map((i) => i.title), texts: run.items.map((i) => i.text), lanes: planned, alone }, brief);
    } catch (e) { throw e instanceof ChannelError && e.status === 400 ? new ChannelError(`${e.message}\n${list}`) : e; }
  }

  /** The Manager's clean-up while a run is on: only before the lanes are open, and never approved items with others. */
  async checkCleanUp(workspaceId: string, c: TodoCleanup): Promise<void> {
    const run = await this.current(workspaceId);
    if (!run) return;
    if (await this.d.lanes.planOf(run.channelId) || run.end) throw new TodoError('The team is building this TODO now, so nothing was changed. Clean it up after the run.');
    const own = new Set(run.items.map((i) => i.id));
    if (c.merge?.some((m) => m.items.some((id) => own.has(id)) && m.items.some((id) => !own.has(id)))) throw new TodoError("That would merge an item the user approved with one they didn't, so nothing was changed. Merge only items of the run with each other.");
  }
  /** After it: the run's items as they are now, with their new numbers. */
  async cleanedUp(workspaceId: string): Promise<string | null> {
    const run = await this.current(workspaceId);
    if (!run) return null;
    const own = new Set(run.items.map((i) => i.id));
    const items = (await this.d.todos.openItems(workspaceId)).filter((i) => own.has(i.id)).map((i) => ({ ...i, seen: seenOf(i) }));
    await this.save({ ...run, items });
    this.changed(run);
    return `The run's items are now:\n${this.itemList({ ...run, items })}`;
  }

  // ---- while it runs

  /** Moves the item each running lane is on now to In progress: the first one it hasn't reported yet. */
  private moveCards(workspaceId: string): Promise<void> {
    const { db, lanes, todos, tasks } = this.d;
    const next = (this.moving.get(workspaceId) ?? Promise.resolve()).then(async () => {
      const run = await this.current(workspaceId);
      if (!run || run.end || run.machineId !== db.machineId) return;
      const plan = await lanes.planOf(run.channelId);
      if (plan?.phase !== 'running') return;
      for (const [i, id] of plan.laneIds.entries()) {
        const state = await lanes.stateOf(id);
        const n = state?.status === 'running' ? plan.lanes[i].items.find((x) => !state.items.some((r) => r.n === x)) : undefined;
        const item = n === undefined ? undefined : run.items[n - 1];
        const key = `${run.channelId}:${item?.id}`;
        if (!item || this.moved.has(key)) continue;
        this.moved.add(key);
        if ((await tasks.list(workspaceId)).find((t) => t.todoId === item.id)?.status === 'backlog') await todos.updateItem(workspaceId, item.id, { status: 'in_progress' });
      }
    }).catch((e) => console.error('TODO run:', e));
    this.moving.set(workspaceId, next);
    return next;
  }

  /** Nobody but the app decides that an item is done. For each item reported done, since the last item that was recorded:
   *  its own builder replied, then the reviewer replied after that with a clear PASS (not a FAIL, and not unclear), and
   *  nothing is left uncommitted. Items are taken in the lane's order, each one after the review of the one before. */
  private async checkDone(conv: ConversationWithMembers, state: LaneState, plan: LaneRunPlan, newly: number[]): Promise<string | null> {
    const lane = plan.lanes[state.n - 1];
    const team = lane.team;
    if (!team) return null;
    const messages = await this.d.db.listMessages(conv.id);
    const start = Math.max(-1, ...state.items.flatMap((r) => (r.done && r.after ? [messages.findIndex((m) => m.id === r.after)] : [])));
    let rest = messages.slice(start + 1).filter((m) => m.sender === 'agent' && m.agentId && m.agentId !== conv.orchestratorId && m.text.trim());
    const ordered = [...newly].sort((a, b) => lane.items.indexOf(a) - lane.items.indexOf(b));
    const reviewer = team.reviewer;
    for (const [at, n] of ordered.entries()) {
      const builder = team.builders[lane.items.indexOf(n)] ?? team.builders[0];
      const more = at < ordered.length - 1; // another item follows: this one ends at its first PASS
      let built = false, verdict: Verdict = null, reviewed = false, passed = -1;
      for (const [k, m] of rest.entries()) {
        if (m.agentId === builder.id) { built = true; verdict = null; reviewed = false; }
        else if (m.agentId === reviewer.id && built) {
          reviewed = true; verdict = verdictOf(m.text);
          if (more && verdict === 'pass') { passed = k; break; }
        }
      }
      if (!built) return `Nothing was built for item ${n} yet: ${builder.name} hasn't replied since the last item was recorded. Assign ${builder.name} to build it, THEN ${reviewer.name} to review it.`;
      if (!reviewed) return `The work on item ${n} hasn't been reviewed. Assign ${reviewer.name} to review it, then report.`;
      if (verdict === 'fail') return `The review of item ${n} says FAIL. Give ${builder.name} the issues, THEN ${reviewer.name} again, or report the item open.`;
      if (verdict !== 'pass') return `${reviewer.name}'s review of item ${n} doesn't say PASS or FAIL. Ask ${reviewer.name} to review it again and start the reply with PASS or FAIL, then report.`;
      if (passed >= 0) rest = rest.slice(passed + 1);
    }
    const dir = conv.branch ? await this.d.workspaces.ensureCwd(conv).catch(() => null) : null;
    const loose = dir ? uncommitted(dir) : [];
    if (loose.length) return `These changes aren't committed, so they would be lost: ${loose.slice(0, 8).join(', ')}. Have the builder commit what belongs to the work and remove the rest, THEN the reviewer confirm it.`;
    return null;
  }

  /** The run's channel went quiet before its lanes were open: ask the Manager for them, then give up. */
  private async idle(conversationId: string): Promise<void> {
    const run = await this.runOf(conversationId);
    if (!run) return;
    this.changed(run);
    if (run.channelId !== conversationId || run.end || !this.alive.has(conversationId) || await this.d.lanes.planOf(conversationId)) return;
    const conv = (await this.d.db.getConversation(conversationId))!;
    if (waitsOnUser(await this.d.db.listMessages(conversationId, { last: 20 }), conv)) return;
    if (run.nudges >= MAX_NUDGES) { await this.stop(run.workspaceId, 'stuck'); return; }
    await this.save({ ...run, nudges: run.nudges + 1 });
    await this.ask(conv, '(From the app: no lanes are open yet, so nobody has started. Call open_lanes now, with builders and a reviewer for each lane, then assign lane 1.)');
  }

  private async ask(conv: ConversationWithMembers, text: string): Promise<void> {
    this.d.bus.emit({ type: 'message.created', message: await this.d.db.insertMessage({ conversationId: conv.id, sender: 'user', kind: 'task', text }) });
    this.d.orchestrator.handleTaskBrief(conv);
  }

  private async here(workspaceId: string): Promise<TodoRun> {
    const run = await this.current(workspaceId);
    if (!run) throw new TodoError('The team isn\'t building this TODO any more.');
    if (run.machineId !== this.d.db.machineId) throw new TodoError('This run was started on your other laptop. Go on with it there.');
    return run;
  }

  /** After a restart, on the user's click: each unfinished lane carries on from what is in its channel and folder. */
  async resume(workspaceId: string): Promise<void> {
    const run = await this.here(workspaceId);
    if (run.end) return this.stop(workspaceId, run.end);
    if (this.alive.has(run.channelId)) return;
    this.alive.add(run.channelId);
    this.changed(run);
    const plan = await this.d.lanes.planOf(run.channelId);
    let asked = 0;
    for (const id of plan ? plan.laneIds : [run.channelId]) {
      const conv = await this.d.db.getConversation(id);
      if (!conv || (plan && (await this.d.lanes.stateOf(id))?.status !== 'running')) continue;
      asked += 1;
      await this.ask(conv, '(From the app: the app was restarted in the middle of this. Look at what is already done here and carry on from there.)');
    }
    if (!asked) void this.wrapUp(run.channelId);
  }

  /** Every lane has finished: merge, then the report (onMerged). */
  private wrapUp(channelId: string): Promise<void> {
    const { lanes, merger } = this.d;
    return lanes.serial(channelId, async () => {
      const phase = (await lanes.planOf(channelId))?.phase;
      if (phase === 'running') await lanes.advance(channelId);
      else if (phase === 'merging') await merger.merge(channelId);
      else await this.finish(channelId); // no lanes yet, or the app went away between the last merge and the report
    });
  }

  // ---- the end

  /** Stops every lane: no turn starts any more, the running ones are ended, and unfinished items are left open. Lanes
   *  whose items had all passed are still merged when that needs no work; every other branch stays as it is. */
  stop(workspaceId: string, why: NonNullable<TodoRun['end']> = 'stopped'): Promise<void> {
    const going = this.stopping.get(workspaceId);
    if (going) return going;
    const p = (async () => {
      const { lanes, orchestrator } = this.d;
      const run = await this.here(workspaceId);
      const end = run.end ?? why;
      await this.save({ ...run, end });
      this.changed(run);
      const plan = await lanes.planOf(run.channelId);
      const ids = await this.channels(run);
      const close = async () => {
        for (const [i, id] of ids.entries()) {
          const state = await lanes.stateOf(id);
          if (!plan || !state || state.status === 'finished') continue;
          const items = plan.lanes[i].items.map((n) => state.items.find((r) => r.n === n) ?? { n, done: false, issues: END_WORDS[end] });
          await lanes.save({ id }, { ...state, status: 'finished', items, finishedAt: new Date().toISOString() });
        }
      };
      await close();
      for (const id of ids) orchestrator.stop(id);
      for (const id of ids) await orchestrator.whenIdle(id);
      await close(); // a step that was already under way may have saved its lane again
      await this.wrapUp(run.channelId);
    })().finally(() => { this.stopping.delete(workspaceId); this.changed({ workspaceId }); });
    this.stopping.set(workspaceId, p);
    return p;
  }

  /** The end of a run, once (the merger calls it after the last lane): ticks off what is done, posts the one report in the
   *  run's channel, and says so in #general. False when the channel isn't a run's. */
  async finish(channelId: string): Promise<boolean> {
    const run = await this.runOf(channelId);
    if (!run || run.channelId !== channelId) return false;
    const { db, lanes, todos, tasks, bus } = this.d;
    await this.moving.get(run.workspaceId);
    const conv = (await db.getConversation(channelId))!;
    const plan = await lanes.planOf(channelId);
    const git = !!conv.branch;
    const results: { item: RunItem; done: boolean; why: string; branch: string | null }[] = [];
    const branches: string[] = [];
    const shots: string[] = [];
    for (const [i, id] of (plan?.laneIds ?? []).entries()) {
      const lane = await db.getConversation(id);
      const state = await lanes.stateOf(id);
      const merge = plan!.merges.find((m) => m.laneId === id);
      const merged = i === 0 || merge?.result === 'merged';
      for (const n of plan!.lanes[i].items) {
        const r = state?.items.find((x) => x.n === n);
        const passed = !!r?.done;
        results.push({ item: run.items[n - 1], done: passed && merged, branch: lane?.branch ?? null,
          why: passed && !merged ? `it passed review, but its part couldn't be added to the rest (${(merge?.note ?? 'it was not merged').split('\n')[0].replace(/\.$/, '')})` : (r?.issues || 'it was not finished').replace(/\.$/, '') });
      }
      if (git && i > 0 && lane) branches.push(`- \`${lane.branch}\` (${link(lane)}): ${merged ? `added to \`${conv.branch}\`` : 'not added, kept as it is'}`);
      if (merge?.result === 'merged' && lane?.taskId) { const t = await tasks.update(lane.taskId, { status: 'done' }); if (t) bus.emit({ type: 'task.changed', task: t }); }
      shots.push(...uniq((await db.listMessages(id)).flatMap((m) => m.blocks.flatMap((b) => (b.type === 'tool_result' ? b.images ?? [] : [])))).slice(-SHOTS_PER_LANE));
    }
    for (const item of run.items) if (!results.some((r) => r.item.id === item.id)) results.push({ item, done: false, why: END_WORDS[run.end ?? 'stuck'], branch: null });
    // A row the user (or an agent) rewrote while the run went on is no longer what was approved and built: leave it open.
    const now = new Map((await todos.openItems(run.workspaceId, { started: true }).catch(() => [])).map((i) => [i.id, seenOf(i)]));
    for (const r of results) {
      if (r.done && r.item.seen && now.has(r.item.id) && now.get(r.item.id) !== r.item.seen) {
        r.done = false;
        r.why = 'it passed review, but its text in TODO.md was changed while the team worked, so it is left open. Check that the work still fits, then tick it off yourself or start again';
      }
    }
    const unticked: string[] = [];
    for (const r of results.filter((x) => x.done)) {
      try { await todos.updateItem(run.workspaceId, r.item.id, { status: 'done' }); } catch (e) { unticked.push(`- ${r.item.title}: ${e instanceof Error ? e.message : e}`); }
    }
    const open = results.filter((r) => !r.done);
    // Nobody works on these any more: back to To-do, for the next Start.
    const cards = await tasks.list(run.workspaceId);
    for (const r of open) {
      if (cards.find((t) => t.todoId === r.item.id)?.status !== 'in_progress') continue;
      try { await todos.updateItem(run.workspaceId, r.item.id, { status: 'backlog' }); } catch (e) { console.error('TODO run:', e); }
    }
    // Half-finished work may not be committed: say in which folder it is, here and to the next run.
    const loose = new Map<string, string>();
    for (const branch of uniq(open.flatMap((r) => r.branch ?? []))) {
      const at = (await db.getWorktree(run.workspaceId, branch))?.path;
      if (at && uncommitted(at).length) loose.set(branch, at);
    }
    for (const r of open) if (r.branch && loose.has(r.branch)) r.why += `; some of the work isn't saved in Git yet, and is still in the folder of the branch \`${r.branch}\``;
    const half = git && plan ? open.filter((r) => r.branch === conv.branch) : [];
    await this.save({ ...run, status: 'ended', left: open.map((r) => ({ id: r.item.id, why: r.why, branch: r.branch })) });
    this.alive.delete(channelId);

    const s = await this.spent(run);
    const total = s.costUsd + s.estimatedUsd;
    const unpriced = uniq((await Promise.all((plan?.laneIds ?? [channelId]).map((id) => db.getConversation(id)))).flatMap((c) => c?.members ?? []).filter((a) => a.engine !== 'claude' && a.engine !== 'codex').map((a) => ENGINES[a.engine].short));
    const count = results.length - open.length;
    const opener = run.end === 'stopped' ? `I stopped the team. ${count ? `${count} of ${plural(results.length, 'item')} got done first.` : 'Nothing was finished yet.'}`
      : run.end === 'limit' ? `I stopped because the run reached its ${money(run.limitUsd)} limit. ${count} of ${plural(results.length, 'item')} got done.`
      : run.end === 'stuck' ? "I couldn't get this run going, so nothing was built. Please try Start again."
      : open.length ? `We're done with this round. ${count} of ${plural(results.length, 'item')} are finished, and ${open.length} still ${open.length === 1 ? 'needs' : 'need'} work.`
      : `It's all done: ${results.length === 1 ? 'the item is' : results.length === 2 ? 'both items are' : `all ${results.length} items are`} built and checked.`;
    const text = [
      `@${this.d.userName()} ${opener}`,
      ...(count ? ['', '**Done**', ...results.filter((r) => r.done).map((r) => `- ${r.item.title}`)] : []),
      ...(open.length ? ['', '**Still open** (the next Start takes these again)', ...open.map((r) => `- ${r.item.title}: ${r.why}`)] : []),
      ...(unticked.length ? ['', "**Done, but I couldn't tick these off in the TODO**", ...unticked] : []),
      '', `**Cost**: ${money(total)} of the ${money(run.limitUsd)} limit.${estimateNote(s.estimatedUsd)}${unpriced.length ? ` ${unpriced.join(' and ')} agents don't say what they cost, so they aren't in it.` : ''}`,
      ...(git && plan ? ['', `**Where it is**: ${count ? `the finished work is on the branch \`${conv.branch}\`. Nothing was pushed: have a look, then merge it from this channel.` : 'nothing is ready to merge yet, and nothing was pushed.'}${
        count && half.length ? ` That branch may also hold unfinished work on ${half.map((r) => `"${r.item.title}"`).join(', ')}.` : ''}`, ...branches]
        : plan ? ['', '**Where it is**: in the project folder itself, since this project has no Git.'] : []),
      ...(shots.length ? ['', '**Screenshots** the team took:'] : []),
    ].join('\n');
    const admin = db.admin();
    const blocks = [{ type: 'text' as const, text }, ...(shots.length ? [{ type: 'tool_result' as const, toolUseId: `todo-run-${channelId}`, content: '', isError: false, images: shots }] : [])];
    bus.emit({ type: 'message.created', message: await db.insertMessage(admin ? { conversationId: channelId, sender: 'agent', agentId: admin.id, text, blocks } : { conversationId: channelId, sender: 'system', text }) });
    await this.tellMain(run.workspaceId, `${opener} The details are in ${link(conv)}.`, true);
    this.changed(run);
    return true;
  }

  private async tellMain(workspaceId: string, text: string, fromManager: boolean): Promise<void> {
    const { db, bus } = this.d;
    const main = (await db.conversationsInWorkspace(workspaceId)).find((c) => c.isMain);
    const admin = fromManager ? db.admin() : null;
    if (main) bus.emit({ type: 'message.created', message: await db.insertMessage(admin ? { conversationId: main.id, sender: 'agent', agentId: admin.id, text } : { conversationId: main.id, sender: 'system', text }) });
  }
}

function hasCommit(repo: string): boolean {
  try { execFileSync('git', ['-C', repo, 'rev-parse', '--verify', '--quiet', 'HEAD'], { stdio: 'ignore' }); return true; } catch { return false; }
}
/** Files changed or new in a worktree and not committed. */
function uncommitted(dir: string): string[] {
  try { return execFileSync('git', ['-C', dir, 'status', '--porcelain'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split('\n').filter(Boolean).map((l) => l.slice(3)); } catch { return []; }
}
