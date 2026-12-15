import { MAX_FIX_ROUNDS, type ConversationWithMembers, type Message } from 'shared';
import type { Db } from './db.ts';
import type { EventBus } from './events.ts';
import { ChannelError } from './channels.ts';
import { laneItemLines, type LaneItemResult, type LaneRunPlan, type LaneState } from './lanes.ts';
import type { Orchestrator } from './orchestrator.ts';

/** How many times a lane that stops without a report is asked for one before it is finished with its items open. */
export const MAX_LANE_NUDGES = 2;

const STOP_NOTE = /^.+ was stopped\.$/;
const link = (c: { id: string; title: string }) => `[#${c.title}](#/c/${c.id})`;

export interface LaneRunDeps {
  db: Db;
  bus: EventBus;
  orchestrator: Orchestrator;
}

/** Stage 49: each lane runs its own loop, as a single work channel does (the Manager assigns the builder, then the
 *  reviewer, up to 3 fix rounds), on its own items. This keeps the run together:
 *  - a lane is finished when its Manager reports it with finish_lane (each item done, or open with its issues); a lane
 *    that stops without a report is asked for one, and after MAX_LANE_NUDGES it is finished with its items open;
 *  - a lane that runs alone waits until every other lane has finished, and alone lanes run one at a time;
 *  - once every lane has finished, `onAllFinished` runs (the merge, then the report). */
export class LaneRunner {
  /** One step at a time per run (keyed by the original channel). */
  private chains = new Map<string, Promise<void>>();
  /** What happens when every lane has finished: the merge and the report (set by the app). */
  onAllFinished: ((originalId: string) => Promise<void>) | null = null;
  /** Why a TODO run ended early ("you stopped the run…", "the run reached its cost limit…"), or null while it goes on. */
  endReason: ((originalId: string) => Promise<string | null>) | null = null;
  /** A TODO run's own check (stage 54): why these newly reported items (their numbers) can't be done yet, or null. */
  checkDone: ((conv: ConversationWithMembers, state: LaneState, plan: LaneRunPlan, newly: number[]) => Promise<string | null>) | null = null;

  constructor(private readonly d: LaneRunDeps) {
    const later = (work: () => Promise<unknown>) => { work().catch((err) => console.error('lanes:', err)); };
    d.orchestrator.onIdle((id) => later(() => this.idle(id)));
    d.orchestrator.addPmNote((id) => this.pmInstructions(id));
    d.orchestrator.onPmReply((id, parsed) => {
      if (parsed.assignments.length) later(() => this.assigned(id, parsed.assignments[0].agent.id));
    });
  }

  async stateOf(conversationId: string): Promise<LaneState | null> {
    return (await this.d.db.getLaneData(conversationId)).state as LaneState | null;
  }

  async planOf(originalId: string): Promise<LaneRunPlan | null> {
    return (await this.d.db.getLaneData(originalId)).plan as LaneRunPlan | null;
  }

  /** Runs `fn` after the run's earlier steps. */
  serial(originalId: string, fn: () => Promise<void>): Promise<void> {
    const next = (this.chains.get(originalId) ?? Promise.resolve()).catch(() => {}).then(fn);
    const kept = next.catch((err) => console.error('lanes:', err));
    this.chains.set(originalId, kept);
    void kept.then(() => { if (this.chains.get(originalId) === kept) this.chains.delete(originalId); });
    return next;
  }

  /** Resolves once the run has nothing left to do right now (tests). */
  async settled(originalId: string): Promise<void> {
    let c: Promise<void> | undefined;
    while ((c = this.chains.get(originalId))) await c;
  }

  /** The finish_lane tool: the lane's Manager reports its items, each once; an open item says what is still wrong.
   *  `partial`: records these items now (an item that just passed review) and the lane keeps running; a forced finish
   *  keeps what was recorded. Otherwise it finishes the lane: every item must be reported, now or earlier (a new result
   *  replaces an earlier one). Returns what the run waits for next. */
  async finish(conversationId: string, items: { n: number; done: boolean; issues?: string }[], partial = false): Promise<string> {
    const { db, bus } = this.d;
    const conv = await db.getConversation(conversationId);
    const state = await this.stateOf(conversationId);
    if (!conv || !state) throw new ChannelError('finish_lane is for a lane channel: this channel is not part of a lane run.', 409);
    const plan = await this.planOf(state.originalId);
    if (!plan) throw new ChannelError('This lane run has no plan any more.', 409);
    if (state.status === 'finished') throw new ChannelError(`Lane ${state.n} has already finished.`, 409);
    if (state.status === 'waiting') throw new ChannelError(`Lane ${state.n} runs alone and hasn't started yet: it waits for the other lanes.`, 409);
    const own = plan.lanes[state.n - 1].items;
    const given = items.map((i) => i.n);
    const problems: string[] = [];
    const extra = given.filter((n) => !own.includes(n));
    const recorded = new Map(state.items.map((r) => [r.n, r]));
    const missing = partial ? [] : own.filter((n) => !given.includes(n) && !recorded.has(n));
    if (extra.length) problems.push(`Item${extra.length > 1 ? 's' : ''} ${extra.join(', ')} ${extra.length > 1 ? 'are' : 'is'} not in lane ${state.n} (its items: ${own.join(', ')}).`);
    if (missing.length) problems.push(`Report every item of lane ${state.n}: ${missing.join(', ')} ${missing.length > 1 ? 'are' : 'is'} missing.`);
    if (new Set(given).size !== given.length) problems.push('Report each item once.');
    const noIssues = items.filter((i) => !i.done && !i.issues?.trim()).map((i) => i.n);
    if (noIssues.length) problems.push(`Say what is still wrong with open item${noIssues.length > 1 ? 's' : ''} ${noIssues.join(', ')}.`);
    if (problems.length) throw new ChannelError(problems.join(' '));
    // Items newly reported done; repeating an earlier report needs no second check.
    const newly = items.filter((i) => i.done && !recorded.get(i.n)?.done).map((i) => i.n);
    const notYet = newly.length ? await this.checkDone?.(conv, state, plan, newly) : null;
    if (notYet) throw new ChannelError(notYet, 409);
    // The newly done items remember where the channel stood, so the next item's check starts after it.
    const at = newly.length && plan.lanes[state.n - 1].team ? (await db.listMessages(conversationId, { last: 1 })).at(-1)?.id : undefined;
    for (const r of items) {
      const after = newly.includes(r.n) ? at : recorded.get(r.n)?.after;
      recorded.set(r.n, { n: r.n, done: r.done, issues: r.done ? '' : r.issues!.trim(), ...(r.done && after ? { after } : {}) });
    }
    const results: LaneItemResult[] = own.filter((n) => recorded.has(n)).map((n) => recorded.get(n)!);
    if (partial) {
      await this.save(conv, { ...state, items: results });
      const left = own.filter((n) => !recorded.has(n));
      return `Recorded ${items.map((r) => `item ${r.n} as ${r.done ? 'done' : 'open'}`).join(', ')}. Lane ${state.n} keeps running${left.length ? `: item${left.length > 1 ? 's' : ''} ${left.join(', ')} still to go` : ''}. Call finish_lane without partial when the lane is done.`;
    }
    await this.save(conv, { ...state, status: 'finished', items: results, finishedAt: new Date().toISOString() });
    const note = await db.insertMessage({ conversationId, sender: 'system', text: finishedNote(plan, state.n, results) });
    bus.emit({ type: 'message.created', message: note });
    void this.serial(state.originalId, () => this.advance(state.originalId));
    const others = await this.unfinished(plan, conversationId);
    return others.length ? `Lane ${state.n} finished. Waiting for ${others.join(', ')}.` : `Lane ${state.n} finished. Every lane has finished: the app merges the lanes and posts the report.`;
  }

  /** The lanes of the run not finished yet, as "lane N (#title)". */
  private async unfinished(plan: LaneRunPlan, except?: string): Promise<string[]> {
    const out: string[] = [];
    for (const id of plan.laneIds) {
      if (id === except) continue;
      const s = await this.stateOf(id);
      const c = await this.d.db.getConversation(id);
      if (s && s.status !== 'finished') out.push(`lane ${s.n}${c ? ` (#${c.title})` : ''}${s.status === 'waiting' ? ', which runs alone after the others' : ''}`);
    }
    return out;
  }

  /** Saves a lane's state and tells open tabs (its lane tag shows where it stands). */
  async save(conv: Pick<ConversationWithMembers, 'id'>, state: LaneState): Promise<void> {
    await this.d.db.setLaneState(conv.id, state);
    const changed = await this.d.db.getConversation(conv.id);
    if (changed) this.d.bus.emit({ type: 'conversation.changed', conversation: changed });
  }

  /** The first agent the Manager assigns in a lane is its builder (a merge conflict goes back to the original's). */
  private async assigned(conversationId: string, agentId: string): Promise<void> {
    const state = await this.stateOf(conversationId);
    if (!state || state.status !== 'running') return;
    if (!state.builderId) await this.save({ id: conversationId }, { ...state, builderId: agentId });
  }

  /** A lane went quiet. If it hasn't reported and isn't waiting on the user (a question, a turn the user stopped, or its
   *  cost cap, which the user raises), its Manager is asked for the report; after MAX_LANE_NUDGES asks it is finished:
   *  items already recorded with finish_lane keep their result, only the rest are open. */
  private async idle(conversationId: string): Promise<void> {
    const { db, orchestrator } = this.d;
    const state = await this.stateOf(conversationId);
    if (!state || state.status !== 'running') return;
    const conv = await db.getConversation(conversationId);
    if (!conv || conv.archivedAt) return;
    const messages = await db.listMessages(conversationId, { last: 20 });
    if (waitsOnUser(messages, conv)) return;
    // The cost cap paused it: raising the cap in Details and sending a message carries it on.
    if (conv.maxCostUsd != null && await db.conversationCost(conv.id) >= conv.maxCostUsd) return;
    const nudges = state.nudges ?? 0;
    if (nudges < MAX_LANE_NUDGES) {
      await this.save(conv, { ...state, nudges: nudges + 1 });
      const text = `(From the app: lane ${state.n} has stopped without reporting. Record each item that has passed review with finish_lane (partial: true). If every item has passed, or still fails after ${MAX_FIX_ROUNDS} fix rounds, call finish_lane now. Otherwise assign the next step.)`;
      const message = await db.insertMessage({ conversationId, sender: 'user', kind: 'task', text });
      this.d.bus.emit({ type: 'message.created', message });
      orchestrator.handleTaskBrief(conv);
      return;
    }
    const plan = await this.planOf(state.originalId);
    const own = plan?.lanes[state.n - 1]?.items ?? [];
    const recorded = new Map(state.items.map((r) => [r.n, r]));
    const ended = await this.endReason?.(state.originalId);
    const items = own.map((n) => recorded.get(n) ?? { n, done: false, issues: ended ?? `the team stopped working on this lane before this item was reported as finished (asked ${MAX_LANE_NUDGES} times)` });
    await this.save(conv, { ...state, status: 'finished', items, finishedAt: new Date().toISOString() });
    if (plan) {
      const note = await db.insertMessage({ conversationId, sender: 'system', text: finishedNote(plan, state.n, items) });
      this.d.bus.emit({ type: 'message.created', message: note });
    }
    void this.serial(state.originalId, () => this.advance(state.originalId));
  }

  /** After a lane finished: when every running lane has finished, the next lane that runs alone starts (one at a time);
   *  when every lane has finished, the merge and the report (onAllFinished). */
  async advance(originalId: string): Promise<void> {
    const { db, orchestrator } = this.d;
    const plan = await this.planOf(originalId);
    if (!plan || plan.phase !== 'running') return;
    const lanes: { conv: ConversationWithMembers; state: LaneState }[] = [];
    for (const id of plan.laneIds) {
      const conv = await db.getConversation(id);
      const state = await this.stateOf(id);
      if (conv && state) lanes.push({ conv, state });
    }
    if (lanes.some((l) => l.state.status === 'running')) return;
    // Nothing starts beside a lane's last turns: wait until every lane channel is quiet.
    for (const l of lanes) await orchestrator.whenIdle(l.conv.id);
    const next = lanes.find((l) => l.state.status === 'waiting');
    if (next) {
      await this.save(next.conv, { ...next.state, status: 'running', startedAt: new Date().toISOString() });
      const text = [
        `(From the app: the other lanes have finished. Lane ${next.state.n} runs alone now, with nothing else running: start on its items.)`,
        '', 'Items, in order:', ...laneItemLines(plan, next.state.n),
      ].join('\n');
      const message = await db.insertMessage({ conversationId: next.conv.id, sender: 'user', kind: 'task', text });
      this.d.bus.emit({ type: 'message.created', message });
      const note = await db.insertMessage({ conversationId: originalId, sender: 'system', text: `Lane ${next.state.n} (${link(next.conv)}) runs alone now.` });
      this.d.bus.emit({ type: 'message.created', message: note });
      orchestrator.handleTaskBrief(next.conv);
      return;
    }
    if (this.onAllFinished) await this.onAllFinished(originalId);
  }

  /** The Manager's instructions for its turns in a lane channel (orchestrator.ts), or '' outside a run. */
  async pmInstructions(conversationId: string): Promise<string> {
    const state = await this.stateOf(conversationId);
    if (!state) return '';
    const plan = await this.planOf(state.originalId);
    if (!plan) return '';
    const head = `This channel is lane ${state.n} of ${plan.laneIds.length} of a TODO run in lanes. Its items, in order:\n${laneItemLines(plan, state.n).join('\n')}`;
    if (state.status === 'waiting') return `${head}\nThis lane runs alone, after the other lanes: don't assign anything yet. The app starts it when they have finished. Reply DONE.`;
    const team = plan.lanes[state.n - 1].team;
    if (state.status === 'finished') return `${head}\nThis lane has finished and reported. The app merges the lanes when every lane has finished.`;
    return [
      head,
      ...(team ? [`Each item has its builder above; ${team.reviewer.name} reviews every one. Assign them and nobody else. The app takes an item as done only when the review came after the last build and everything is committed.`] : []),
      `Work only on these items. For each: assign the builder, THEN the reviewer. If the review fails, the same builder fixes only the listed issues, THEN the same reviewer, at most ${MAX_FIX_ROUNDS} fix rounds.`,
      `As soon as an item passes review, record it with finish_lane (partial: true). When every item has passed review, or still fails after ${MAX_FIX_ROUNDS} fix rounds, call finish_lane once without partial: each item done, or open with what is still wrong. Then reply DONE.`,
      `Don't open lanes, merge or push: the app merges the lanes when every lane has finished.`,
    ].join('\n');
  }
}

/** "Lane 2 finished: item 3 done; item 4 open (…)." */
function finishedNote(plan: LaneRunPlan, n: number, items: LaneItemResult[]): string {
  const name = (i: number) => `${i}. ${plan.items[i - 1]}`;
  return `Lane ${n} finished: ${items.map((r) => (r.done ? `${name(r.n)}: done` : `${name(r.n)}: open (${r.issues})`)).join('; ')}.`;
}

/** The lane is waiting on the user: its Manager asked a question, or the user stopped a turn here. */
export function waitsOnUser(messages: Message[], conv: ConversationWithMembers): boolean {
  const last = [...messages].reverse().find((m) => m.sender !== 'system' || STOP_NOTE.test(m.text));
  if (!last) return false;
  if (last.sender === 'system') return true; // "X was stopped."
  return last.sender === 'agent' && last.agentId === conv.orchestratorId && last.kind === 'ask';
}
