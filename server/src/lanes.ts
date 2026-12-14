/** Stage 49: a TODO run in parallel lanes. The Manager groups the items it is given (items that touch the same files or
 *  depend on each other share a lane, in order; at most 3 lanes; an item that changes sign-in, dependencies or
 *  project-wide config runs alone). The original work channel is lane 1; each other lane gets a work channel of its
 *  own, on a branch from the original's (open_lanes in appTool.ts). The grouping is the Manager's judgment (the rule is
 *  in its prompt, prompt.ts); the server only checks that the plan it hands over holds together. */
import { TASK_AGENT_TURNS, type Conversation, type ConversationWithMembers } from 'shared';
import { addChannelMembers, ChannelError, createChannel, type ChannelDeps } from './channels.ts';
import { isGitRepo } from './worktrees.ts';

export const MAX_LANES = 3;

/** A grouping of a TODO's items into lanes. `items` is the TODO in its own order; each lane lists item numbers
 *  (1-based) in the order it runs them; lane 1 stays in the original channel. `alone`: the items that change sign-in,
 *  dependencies or project-wide config. */
export interface LanePlan { items: string[]; lanes: { items: number[]; team?: LaneTeam }[]; alone?: number[];
  /** A TODO run (stage 54): what the file says about each item, in the items' order. */
  texts?: string[] }

/** The agents one lane's items need (stage 54): a builder per item, in the lane's order, and who reviews. */
export interface LaneTeam { builders: { id: string; name: string }[]; reviewer: { id: string; name: string } }

/** What is wrong with a plan, in words the Manager can act on; empty when it holds together. */
export function checkLanePlan(plan: LanePlan): string[] {
  const problems: string[] = [];
  const count = plan.items.length;
  if (!count) return ['List the TODO items first.'];
  if (!plan.lanes.length) return ['Give at least one lane.'];
  if (plan.lanes.length > MAX_LANES) problems.push(`At most ${MAX_LANES} lanes: this plan has ${plan.lanes.length}. Put items that touch the same files or depend on each other in one lane.`);
  const laneOf = new Map<number, number>();
  plan.lanes.forEach((lane, i) => {
    const n = i + 1;
    if (!lane.items.length) { problems.push(`Lane ${n} has no items.`); return; }
    lane.items.forEach((item, j) => {
      if (!Number.isInteger(item) || item < 1 || item > count) { problems.push(`Lane ${n} names item ${item}, but the items are numbered 1 to ${count}.`); return; }
      const other = laneOf.get(item);
      if (other !== undefined) problems.push(other === n ? `Lane ${n} lists item ${item} twice.` : `Item ${item} is in lanes ${other} and ${n}: each item goes in one lane.`);
      else laneOf.set(item, n);
      const before = lane.items[j - 1];
      if (j > 0 && Number.isInteger(before) && before > item) problems.push(`Lane ${n} lists item ${before} before item ${item}: keep the TODO's order inside a lane.`);
    });
  });
  const missing = plan.items.map((_, i) => i + 1).filter((item) => !laneOf.has(item));
  if (missing.length) problems.push(`${missing.length === 1 ? `Item ${missing[0]} is` : `Items ${missing.join(', ')} are`} in no lane: every item goes in one.`);
  for (const item of plan.alone ?? []) {
    if (!Number.isInteger(item) || item < 1 || item > count) { problems.push(`"alone" names item ${item}, but the items are numbered 1 to ${count}.`); continue; }
    const n = laneOf.get(item);
    if (n !== undefined && plan.lanes[n - 1].items.length > 1) problems.push(`Item ${item} changes sign-in, dependencies or project-wide config, so it runs in a lane of its own (it shares lane ${n}).`);
  }
  return problems;
}

/** The most agent-to-agent turns a channel allows (the Details form's limit). */
export const MAX_CHANNEL_TURNS = 100;

/** Turns a lane spends per item: a task channel's turns (TASK_AGENT_TURNS) plus two more (the Manager's assignment and
 *  the nudge to call finish_lane). The last item's share of those two is not needed, hence the -2 in laneTurnCap. */
const LANE_TURNS_PER_ITEM = TASK_AGENT_TURNS + 2;

/** A lane's turn cap: 12 x items - 2, never below the original's cap and at most MAX_CHANNEL_TURNS. With one task's
 *  cap, a lane of several items paused at the cap mid-run, and each pause read as the lane stopping without its
 *  report; 10 per item was still a nudge short (stage 49 QA). */
export function laneTurnCap(items: number, base: number): number {
  return Math.min(MAX_CHANNEL_TURNS, Math.max(base, items * LANE_TURNS_PER_ITEM - 2));
}

/** "2nd", "3rd": a lane channel is the original's name with its lane number (the original is lane 1). */
export function laneSuffix(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`;
}

/** The items of one lane, numbered as in the TODO. */
export function laneItemLines(plan: LanePlan, lane: number): string[] {
  const { items, team } = plan.lanes[lane - 1];
  return items.map((item, i) => `${item}. ${plan.items[item - 1]}${plan.alone?.includes(item) ? ' (runs alone)' : ''}${team ? ` (builder: ${team.builders[i].name})` : ''}`);
}

/** The items of one lane with all the TODO says about them, for the agents who build them. */
function laneBrief(plan: LanePlan, lane: number): string[] {
  const titles = laneItemLines(plan, lane);
  if (!plan.texts) return titles;
  return titles.flatMap((title, i) => { const text = plan.texts![plan.lanes[lane - 1].items[i] - 1]; return text ? [title, '', text, ''] : [title]; });
}

/** A lane that runs alone (its item changes sign-in, dependencies or project-wide config): nothing else runs beside it,
 *  so it waits until every other lane has finished, and alone lanes run one after another. */
export function isAloneLane(plan: LanePlan, n: number): boolean {
  return plan.lanes[n - 1]?.items.some((item) => plan.alone?.includes(item)) ?? false;
}

/** One item's result, as the lane's Manager reported it with finish_lane. */
export interface LaneItemResult {
  n: number; done: boolean; issues: string;
  /** A TODO run: the channel's last message when this item was accepted as done. The next item is checked after it. */
  after?: string;
}

/** A lane channel's own progress (the original's too), saved in its lane_state. */
export interface LaneState {
  /** Lane number: 1 is the original. */
  n: number;
  /** How many lanes the run has. */
  of: number;
  /** Set by the merge (a lane after the original): merged into the original's branch, or skipped. */
  merge?: 'merged' | 'skipped';
  /** The original channel (lane 1). */
  originalId: string;
  status: 'waiting' | 'running' | 'finished';
  /** Each item's result once finished. */
  items: LaneItemResult[];
  /** How many times the lane stopped without a report and was asked for one (laneRun.ts). */
  nudges?: number;
  /** The agent the Manager assigned first here: the builder a merge conflict goes back to. */
  builderId?: string;
  startedAt?: string;
  finishedAt?: string;
}

/** One lane's merge into the original's branch (laneMerge.ts). */
export interface LaneMergeResult {
  laneId: string;
  result: 'merged' | 'skipped' | 'conflict';
  /** Why it was skipped, or what the build said. */
  note: string;
  /** Rounds the original's builder had to resolve a conflict. */
  conflictRounds: number;
  /** The original's commit before this lane's merge started: a failed build goes back to it. */
  before?: string;
}

/** The run, saved on the original (lane_plan). */
export interface LaneRunPlan extends LanePlan {
  brief: string;
  /** Lane 1 (the original) first. */
  laneIds: string[];
  phase: 'running' | 'merging' | 'reported';
  merges: LaneMergeResult[];
}

/** What opening lanes needs from the app: the channel helpers, plus what starts a lane's work and logs it. */
export interface OpenLanesDeps extends ChannelDeps {
  /** Starts the lane like any new work channel with a brief: the Manager reads it and assigns the work. */
  startLane: (lane: ConversationWithMembers) => void;
  /** Logs the new lane in Activity (best effort). */
  opened?: (lane: ConversationWithMembers) => Promise<unknown>;
}

const link = (c: Pick<Conversation, 'id' | 'title'>) => `[#${c.title}](#/c/${c.id})`;

/** Originals whose lanes are being opened right now. */
const opening = new Set<string>();

/** Opens lanes 2 and 3 of a plan from a work channel, the original, which stays lane 1. Each lane is a work channel
 *  named after the original (`<original>-2nd`, `<original>-3rd`), on a branch that starts from the original's branch,
 *  with the original's agents and caps, its card, and its items as the brief. Refuses a plan that doesn't hold together
 *  (checkLanePlan), more than 3 lanes, a channel that isn't a git work channel, a lane, and a second split. */
export async function openLanes(d: OpenLanesDeps, originalId: string, plan: LanePlan, brief = ''): Promise<{ original: ConversationWithMembers; lanes: ConversationWithMembers[] }> {
  const { db, bus, tasks, workspaces } = d;
  const original = await db.getConversation(originalId);
  if (!original || original.kind !== 'group') throw new ChannelError('Lanes open from a work channel.', 404);
  if (original.isMain || !original.workspaceId) throw new ChannelError('Lanes open from a work channel, not from #general or a channel with no project.');
  if (original.archivedAt) throw new ChannelError(`#${original.title} is archived: unarchive it first.`, 409);
  if (original.laneOf) {
    const root = await db.getConversation(original.laneOf);
    throw new ChannelError(`#${original.title} is already a lane${root ? ` of #${root.title}` : ''}. Lanes are opened only from the original channel.`, 409);
  }
  const ws = await db.getWorkspace(original.workspaceId);
  // A TODO run keeps track of a single lane too, also in a project without git.
  const run = !!plan.texts;
  if (!(run && plan.lanes.length === 1) && (!original.branch || !ws?.path || !isGitRepo(ws.path))) throw new ChannelError('Lanes need a git project: each lane works on a branch of its own.');
  const existing = await db.listLanes(original.id);
  if (existing.length) throw new ChannelError(`Lanes are already open from #${original.title}: ${existing.map((c) => `#${c.title}`).join(', ')}. Run the rest of the work in them.`, 409);
  const problems = checkLanePlan(plan);
  if (problems.length) throw new ChannelError(problems.join(' '));
  if (plan.lanes.length === 1 && !run) return { original, lanes: [] }; // one lane: the work stays here
  // Lane 1 is the original, which starts at once; a lane that runs alone has to wait for every other lane.
  if (plan.lanes.length === 1) plan = { ...plan, alone: [] };
  if (isAloneLane(plan, 1)) {
    throw new ChannelError(`Lane 1 stays in #${original.title} and starts right away, so it can't be the lane that runs alone: put item ${plan.lanes[0].items.find((i) => plan.alone?.includes(i))} in the last lane.`);
  }
  if (opening.has(original.id)) throw new ChannelError(`Lanes are already being opened from #${original.title}.`, 409);
  opening.add(original.id);
  try {
    // Lanes branch from the original's branch, so it must exist: its worktree is made now if no turn has made it yet.
    try { await workspaces.ensureCwd(original); }
    catch (e) { throw new ChannelError(`#${original.title} has no branch to start lanes from: ${e instanceof Error ? e.message : e}`, 409); }
    const everyone = original.members.filter((m) => !m.admin).map((m) => m.id);
    const teamIds = (n: number) => { const t = plan.lanes[n - 1].team; return t ? [...new Set([...t.builders, t.reviewer].map((a) => a.id))] : null; };
    const own = teamIds(1);
    if (own) await addChannelMembers(db, bus, original.id, own, db.admin()?.name ?? d.userName());
    // Lane 1 runs its items in the original, so its turn cap grows to fit them too (never shrinks).
    const ownTurns = laneTurnCap(plan.lanes[0].items.length, original.maxAgentTurns);
    if (ownTurns !== original.maxAgentTurns) await db.updateConversation(original.id, { maxAgentTurns: ownTurns });
    const lanes: ConversationWithMembers[] = [];
    for (let n = 2; n <= plan.lanes.length; n++) {
      const { conversation } = await createChannel(d, {
        kind: 'work', title: `${original.title}-${laneSuffix(n)}`, workspaceId: ws!.id, memberIds: teamIds(n) ?? everyone, mode: original.mode,
        lane: { of: original.id, baseBranch: original.branch! },
      });
      // The original's cost cap (each lane spends on its own; the report adds them up), and a turn cap for its items.
      const turns = laneTurnCap(plan.lanes[n - 1].items.length, original.maxAgentTurns);
      if (original.maxCostUsd !== null || turns !== conversation.maxAgentTurns) {
        await db.updateConversation(conversation.id, { maxCostUsd: original.maxCostUsd, maxAgentTurns: turns });
      }
      lanes.push((await db.getConversation(conversation.id))!);
    }
    // The branch is made now, from the original as it is: lane 1 may commit before a lane's first turn.
    for (const lane of lanes) {
      try { await workspaces.ensureCwd(lane); }
      catch (e) { console.error(`lane ${lane.title}: its worktree will be made on its first turn:`, e instanceof Error ? e.message : e); }
    }
    const all = [original, ...lanes];
    const where = (n: number) => `lane ${n} in ${link(all[n - 1])}`;
    const now = new Date().toISOString();
    const saved: LaneRunPlan = { items: plan.items, lanes: plan.lanes, alone: plan.alone ?? [], ...(plan.texts ? { texts: plan.texts } : {}), brief: brief.trim(), laneIds: all.map((c) => c.id), phase: 'running', merges: [] };
    await db.setLanePlan(original.id, saved);
    for (const [i, c] of all.entries()) {
      const state: LaneState = { n: i + 1, of: all.length, originalId: original.id, status: isAloneLane(plan, i + 1) ? 'waiting' : 'running', items: [], ...(isAloneLane(plan, i + 1) ? {} : { startedAt: now }) };
      await db.setLaneState(c.id, state);
      const changed = await db.getConversation(c.id);
      if (changed) bus.emit({ type: 'conversation.changed', conversation: changed });
    }
    for (const [i, lane] of lanes.entries()) {
      const n = i + 2;
      const others = all.map((_, j) => j + 1).filter((m) => m !== n).map(where).join(', ');
      const alone = isAloneLane(plan, n);
      const text = [
        `Lane ${n} of ${all.length}, opened from ${link(original)}. This lane's branch \`${lane.branch}\` starts from \`${original.branch}\`.`,
        '', 'Items, in order:', ...laneBrief(plan, n),
        ...(brief.trim() ? ['', brief.trim()] : []),
        '', alone
          ? `This lane runs alone: it starts when the other lanes (${others}) have finished, and nothing else runs while it does.`
          : `The other lanes work at the same time (${others}). Work only on this lane's items and leave theirs alone.`,
      ].join('\n');
      if (lane.taskId) {
        const updated = await tasks.update(lane.taskId, { description: text });
        if (updated) bus.emit({ type: 'task.changed', task: updated });
      }
      const kickoff = await db.insertMessage({ conversationId: lane.id, sender: 'user', kind: 'task', text });
      bus.emit({ type: 'message.created', message: kickoff });
    }
    if (run) {
      const text = [lanes.length ? `Lane 1 of ${all.length}: this channel's own items, in order:` : 'The items, in order:', ...laneBrief(plan, 1), ...(brief.trim() ? ['', brief.trim()] : [])].join('\n');
      bus.emit({ type: 'message.created', message: await db.insertMessage({ conversationId: original.id, sender: 'user', kind: 'task', text }) });
    }
    if (!lanes.length) return { original, lanes };
    const summary = `Split into ${all.length} lanes: ${all.map((c, i) => `${i === 0 ? 'lane 1 here' : where(i + 1)} (${plan.lanes[i].items.length === 1 ? 'item' : 'items'} ${plan.lanes[i].items.join(', ')}${isAloneLane(plan, i + 1) ? ', runs alone after the others' : ''})`).join('; ')}.`;
    const note = await db.insertMessage({ conversationId: original.id, sender: 'system', text: summary });
    bus.emit({ type: 'message.created', message: note });
    for (const [i, lane] of lanes.entries()) {
      if (!isAloneLane(plan, i + 2)) d.startLane(lane);
      try { await d.opened?.(lane); } catch (e) { console.error('lane activity:', e); }
    }
    return { original, lanes };
  } finally {
    opening.delete(original.id);
  }
}
