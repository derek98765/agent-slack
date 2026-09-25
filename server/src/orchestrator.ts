import type { Agent, ConversationWithMembers, Message } from 'shared';
import type { Db } from './db.ts';
import type { EventBus } from './events.ts';
import { defaultDisplayName } from './profile.ts';
import { buildOrchestratorPrompt, parseRoutingReply, shapeReply, type ParsedReply } from './routing.ts';
import type { TurnCoordinator } from './turns.ts';
import { agentMemory, memoryStatus } from './memoryIndex.ts';
import { buildTidyPrompt } from './prompt.ts';
import type { RunTurnResult } from './runner.ts';
import { buildSummaryPrompt, summaryContext, tailBefore } from './summaries.ts';
import { SUMMARY_THRESHOLD } from './usage.ts';

/** Finds @Name / @slug mentions (case-insensitive). Longest member name wins at each '@'. Ordered, de-duplicated. */
export function parseMentions(text: string, members: Agent[]): Agent[] {
  const out: Agent[] = [];
  const sorted = [...members].sort((x, y) => y.name.length - x.name.length);
  const re = /(^|[^\w.])@/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const rest = text.slice(m.index + m[0].length);
    const hit = sorted.find((a) =>
      [a.name, a.slug].some((key) => rest.toLowerCase().startsWith(key.toLowerCase()) && !/[\w-]/.test(rest.charAt(key.length))),
    );
    if (hit && !out.includes(hit)) out.push(hit);
  }
  return out;
}

/** The note the app posts when a turn is stopped (turns.ts). */
const STOP_NOTE = /^.+ was stopped\.$/;

/** The messages an agent hasn't seen yet, as "[Name]: text" lines. Its own replies and system notes are skipped. */
export function buildCatchUp(
  messages: Message[], agent: Agent, members: Agent[], lastSeenId: string | null,
  userName: string, includeHeader: boolean, title: string,
): { bundle: string; upTo: string | null } {
  const start = lastSeenId ? messages.findIndex((m) => m.id === lastSeenId) + 1 : 0;
  const fresh = messages.slice(start);
  const names = new Map(members.map((a) => [a.id, a.name]));
  // System notes are skipped, except "X was stopped.": the PM's wrap-up should know an agent didn't finish.
  const lines = fresh
    .filter((m) => (m.sender !== 'system' || STOP_NOTE.test(m.text)) && !(m.sender === 'agent' && m.agentId === agent.id))
    .map((m) => `[${m.sender === 'user' ? userName : m.sender === 'system' ? 'System' : names.get(m.agentId ?? '') ?? 'Agent'}]: ${m.text}`);
  if (!lines.length) return { bundle: '', upTo: fresh.at(-1)?.id ?? lastSeenId };
  const header = includeHeader
    ? `(You are in the group chat #${title} with ${[userName, ...members.map((a) => a.name).sort()].join(', ')}. New messages since you last looked:)\n`
    : '';
  return { bundle: header + lines.join('\n'), upTo: fresh.at(-1)!.id };
}

/** Per-conversation bookkeeping. `chained` counts agent-triggered turns since the last user message;
 *  the "noted" flags make sure each cap posts one system note per user message; `gen` bumps on stop so queued waves skip;
 *  `ran` holds the agents (other than the orchestrator) that replied since the last user message; `stopped` the agents
 *  the user stopped in this round, which nothing but a new user message starts again. */
interface ConvState { chained: number; capNoted: boolean; costNoted: boolean; gen: number; ran: Set<string>; stopped: Set<string> }

/** Called when a conversation's queue drains, with the agents (not the orchestrator) that replied in that round. */
export type IdleListener = (conversationId: string, ran: string[]) => void;
/** Called after each orchestrator reply, with what it parsed to. */
export type PmReplyListener = (conversationId: string, parsed: ParsedReply) => void;

/** A queued wave as the UI sees it. `skip` holds agents the user stopped before the wave ran: their jobs are dropped. */
interface Wave { id: number; agentIds: string[]; skip: Set<string> }

/** One agent turn inside a wave. `run` resolves to the agents its reply @mentioned, which form the next wave. */
interface Job { agentId: string; run: () => Promise<Agent[]> }


/** Routes messages. Direct chats get one turn per user message. Group chats run work in *waves*: every agent a message
 *  (or a PM round) dispatches runs at the same time; the mentions found in their replies become the next wave, which
 *  starts once the whole current wave has finished. Bounded by the loop and cost caps. */
export class Orchestrator {
  private queues = new Map<string, Promise<void>>();
  private pending = new Map<string, number>();
  private states = new Map<string, ConvState>();
  /** Waves queued behind the running one, per conversation, so the UI can show "Next: …". */
  private waiting = new Map<string, Wave[]>();
  private waveIds = 0;
  private idleListeners: IdleListener[] = [];
  private pmReplyListeners: PmReplyListener[] = [];
  constructor(private readonly deps: { db: Db; bus: EventBus; turns: TurnCoordinator; userName?: string }) {}

  /** The user's display name from settings, read per turn so a rename applies to the next bundle. */
  private get userName(): string {
    return this.deps.db.getSetting('display_name') || this.deps.userName || defaultDisplayName();
  }

  onIdle(fn: IdleListener): void { this.idleListeners.push(fn); }
  onPmReply(fn: PmReplyListener): void { this.pmReplyListeners.push(fn); }

  /** A fresh round: caps and the "who replied" set start over. */
  private resetRound(conversationId: string): ConvState {
    const st = this.state(conversationId);
    st.chained = 0; st.capNoted = false; st.costNoted = false; st.ran = new Set(); st.stopped = new Set();
    return st;
  }

  /** A task brief the app posted for the user: the orchestrator always handles it, even if the text has an @Name. */
  handleTaskBrief(conv: ConversationWithMembers): void {
    this.resetRound(conv.id);
    const pm = conv.members.find((a) => a.id === conv.orchestratorId);
    if (pm) this.enqueueWave(conv.id, [this.pmJob(conv.id, pm.id, false)]);
  }

  handleUserMessage(conv: ConversationWithMembers, message: Message): void {
    this.resetRound(conv.id);
    if (conv.kind === 'direct') {
      const agent = conv.members[0];
      if (agent) this.enqueueWave(conv.id, [{ agentId: agent.id, run: () => this.runDirect(conv.id, agent.id, message.text) }]);
      return;
    }
    const pm = conv.members.find((a) => a.id === conv.orchestratorId) ?? null;
    const mentioned = parseMentions(message.text, conv.members);
    // Mentions win; the PM stays out of it unless it was mentioned itself, in which case it orchestrates.
    if (mentioned.length) this.enqueueWave(conv.id, mentioned.map((a) => this.jobFor(conv.id, a.id, false)));
    else if (pm) this.enqueueWave(conv.id, [this.pmJob(conv.id, pm.id, false)]);
    // No mentions and no orchestrator: nobody replies (the UI hints at this).
  }

  /** Asks an agent to tidy its memory, as a turn in its DM (queued behind anything running there). The reply says what
   *  it changed. Throws when the agent has no DM or can't write its notes. */
  tidyMemory(agentId: string): void {
    const { db } = this.deps;
    const agent = db.getAgent(agentId);
    const dm = db.listConversations().find((c) => c.kind === 'direct' && c.members[0]?.id === agentId);
    if (!agent || !dm) throw new Error('this agent has no direct chat');
    if (agent.engine === 'codex' && agent.sandbox === 'read-only') throw new Error('this agent runs read-only and cannot change its notes');
    this.note(dm.id, `Asked ${agent.name} to tidy its memory.`);
    const status = memoryStatus(agentMemory(this.deps.turns.agentMemoryDir(agentId)));
    const prompt = buildTidyPrompt(status);
    this.enqueueWave(dm.id, [{
      agentId,
      run: async () => {
        await this.deps.turns.startTurn(dm.id, agentId, prompt, { usageKind: 'tidy' }).done;
        const last = db.listMessages(dm.id).at(-1);
        db.upsertSession({ conversationId: dm.id, agentId, workspaceId: this.deps.turns.workspaces.scopeFor(dm), lastSeenMessageId: last?.id ?? null });
        return [];
      },
    }]);
  }

  /** True while the conversation has queued or running work. */
  isActive(conversationId: string): boolean {
    return (this.pending.get(conversationId) ?? 0) > 0;
  }

  /** Stop: queued waves are abandoned, every running turn is aborted (pending approvals denied), replies stop chaining. */
  stop(conversationId: string): void {
    this.state(conversationId).gen += 1;
    if (this.waiting.get(conversationId)?.length) this.setWaiting(conversationId, []);
    this.deps.turns.stop(conversationId);
  }

  /** Stops one agent in a channel: its running turn is aborted (only its approvals denied) and it is taken out of every
   *  queued wave; a wave left empty is dropped. Everyone else carries on, including later steps and the PM's
   *  follow-up. Stopping the orchestrator, or the agent of a DM, stops everything, since nobody would wrap up. */
  stopAgent(conversationId: string, agentId: string): void {
    const conv = this.deps.db.getConversation(conversationId);
    if (!conv || conv.kind === 'direct' || conv.orchestratorId === agentId) { this.stop(conversationId); return; }
    // For the rest of this round no @mention or PM assignment starts it again; the user's next message can.
    this.state(conversationId).stopped.add(agentId);
    const list = this.waiting.get(conversationId) ?? [];
    if (list.some((w) => w.agentIds.includes(agentId))) {
      for (const w of list) {
        if (!w.agentIds.includes(agentId)) continue;
        w.skip.add(agentId);
        w.agentIds = w.agentIds.filter((id) => id !== agentId);
      }
      this.setWaiting(conversationId, list.filter((w) => w.agentIds.length));
      // Same note as a stopped turn, so the PM's follow-up knows the step was dropped on purpose (buildCatchUp).
      if (!this.deps.turns.isAgentBusyIn(conversationId, agentId)) {
        this.note(conversationId, `${this.deps.db.getAgent(agentId)?.name ?? 'Agent'} was stopped.`);
      }
    }
    this.deps.turns.stopAgent(conversationId, agentId);
  }

  /** The agent ids of each wave waiting behind the running one, in order. */
  queued(conversationId: string): string[][] {
    return (this.waiting.get(conversationId) ?? []).map((w) => w.agentIds);
  }

  /** Every conversation with waiting waves. */
  allQueued(): Record<string, string[][]> {
    return Object.fromEntries([...this.waiting.keys()].filter((id) => this.waiting.get(id)!.length).map((id) => [id, this.queued(id)]));
  }

  private setWaiting(conversationId: string, list: Wave[]): void {
    if (list.length) this.waiting.set(conversationId, list); else this.waiting.delete(conversationId);
    this.deps.bus.emit({ type: 'queue.changed', conversationId, waves: this.queued(conversationId) });
  }

  /** Resolves once everything queued for the conversation, including waves chained from replies, has finished. */
  async whenIdle(conversationId: string): Promise<void> {
    let q: Promise<void> | undefined;
    while (this.isActive(conversationId) && (q = this.queues.get(conversationId))) await q;
  }

  private state(conversationId: string): ConvState {
    let st = this.states.get(conversationId);
    if (!st) { st = { chained: 0, capNoted: false, costNoted: false, gen: 0, ran: new Set(), stopped: new Set() }; this.states.set(conversationId, st); }
    return st;
  }

  /** The orchestrator is asked to route; anyone else just catches up. */
  private jobFor(conversationId: string, agentId: string, chained: boolean): Job {
    const conv = this.deps.db.getConversation(conversationId);
    if (conv?.orchestratorId === agentId) return this.pmJob(conversationId, agentId, chained);
    return { agentId, run: () => this.runCatchUp(conversationId, agentId, chained) };
  }

  private pmJob(conversationId: string, pmId: string, chained: boolean): Job {
    return { agentId: pmId, run: () => this.runPm(conversationId, pmId, chained) };
  }

  /** Runs the jobs together after the previous wave, then queues the mentions they produced as the next (chained) wave. */
  private enqueueWave(conversationId: string, all: Job[]): void {
    const st = this.state(conversationId);
    const jobs = all.filter((j) => !st.stopped.has(j.agentId));
    if (!jobs.length) return;
    const gen = st.gen;
    this.pending.set(conversationId, (this.pending.get(conversationId) ?? 0) + 1);
    const wave: Wave = { id: ++this.waveIds, agentIds: [...new Set(jobs.map((j) => j.agentId))], skip: new Set() };
    this.setWaiting(conversationId, [...(this.waiting.get(conversationId) ?? []), wave]);
    const prev = this.queues.get(conversationId) ?? Promise.resolve();
    const next = prev
      .then(async () => {
        const list = this.waiting.get(conversationId) ?? [];
        if (list.some((w) => w.id === wave.id)) this.setWaiting(conversationId, list.filter((w) => w.id !== wave.id));
        if (st.gen !== gen) return;
        const live = jobs.filter((job) => !wave.skip.has(job.agentId));
        const results = await Promise.all(live.map((job) => job.run().catch((err: unknown) => { console.error(`turn in ${conversationId} failed:`, err); return [] as Agent[]; })));
        if (st.gen !== gen) return;
        const seen = new Set<string>();
        // A reply that @mentions the orchestrator while its follow-up turn is already queued doesn't get an extra
        // PM turn: the follow-up reads that reply anyway.
        const orchestratorId = this.deps.db.getConversation(conversationId)?.orchestratorId;
        const pmQueued = !!orchestratorId && (this.waiting.get(conversationId) ?? []).some((w) => w.agentIds.includes(orchestratorId));
        const follow = results.flat().filter((a) => !(pmQueued && a.id === orchestratorId) && !seen.has(a.id) && seen.add(a.id));
        this.enqueueWave(conversationId, follow.map((a) => this.jobFor(conversationId, a.id, true)));
      })
      .catch((err: unknown) => console.error(`wave in ${conversationId} failed:`, err))
      .finally(() => {
        const left = (this.pending.get(conversationId) ?? 1) - 1;
        this.pending.set(conversationId, left);
        if (left === 0) {
          const ran = [...st.ran];
          for (const fn of this.idleListeners) {
            try { fn(conversationId, ran); } catch (err) { console.error(`idle listener for ${conversationId} failed:`, err); }
          }
        }
      });
    this.queues.set(conversationId, next);
  }

  private note(conversationId: string, text: string): void {
    const message = this.deps.db.insertMessage({ conversationId, sender: 'system', text });
    this.deps.bus.emit({ type: 'message.created', message });
  }

  /** True when the conversation's spend has reached its cap; posts one note per user message. */
  private costCapped(conv: ConversationWithMembers, st: ConvState): boolean {
    if (conv.maxCostUsd == null) return false;
    const spent = this.deps.db.conversationCost(conv.id);
    if (spent < conv.maxCostUsd) return false;
    if (!st.costNoted) {
      st.costNoted = true;
      this.note(conv.id, `Cost cap of $${conv.maxCostUsd.toFixed(2)} reached ($${spent.toFixed(2)} spent). Raise the cap in Details to continue.`);
    }
    return true;
  }

  /** True (after posting one note per user message) when chained turns have hit the conversation's cap. */
  private capReached(conv: ConversationWithMembers, st: ConvState): boolean {
    if (st.chained < conv.maxAgentTurns) return false;
    if (!st.capNoted) {
      st.capNoted = true;
      this.note(conv.id, `Agent-to-agent replies paused after ${conv.maxAgentTurns} turn${conv.maxAgentTurns === 1 ? '' : 's'}. Send a message to continue.`);
    }
    return true;
  }

  /** A DM turn. One Claude session per workspace: the first turn in a new workspace gets the earlier transcript as a
   *  catch-up bundle (both sides, since that session never saw any of it), then every turn is just the user's text. */
  private async runDirect(conversationId: string, agentId: string, text: string): Promise<Agent[]> {
    const { db, turns } = this.deps;
    const conv = db.getConversation(conversationId);
    const agent = conv?.members.find((a) => a.id === agentId);
    if (!conv || !agent || this.costCapped(conv, this.state(conversationId))) return [];
    const scope = turns.workspaces.scopeFor(conv);
    const session = db.getSession(conversationId, agentId, scope);
    const messages = db.listMessages(conversationId);
    const last = messages.at(-1) ?? null;
    const build = (resumed: boolean, lastSeen: string | null) => {
      if (resumed) return text;
      const nameOf = (m: Message) => (m.sender === 'user' ? this.userName : agent.name);
      // With a summary, a fresh session gets it plus the last few messages instead of the whole transcript.
      const { from, context } = this.freshStart(conversationId, messages, lastSeen, nameOf);
      const earlier = messages.slice(context ? from : 0, -1).filter((m) => m.sender !== 'system');
      const lines = earlier.map((m) => `[${nameOf(m)}]: ${m.text}`);
      if (context) return `${context}\n\n${lines.length ? `(Since then:)\n${lines.join('\n')}\n\n` : ''}(Now:)\n${text}`;
      if (lines.length) return `(Earlier in this conversation, before this session started:)\n${lines.join('\n')}\n\n(Now:)\n${text}`;
      return text;
    };
    const prompt = build(!!session?.claudeSessionId, session?.lastSeenMessageId ?? null);
    const result = await turns.startTurn(conversationId, agentId, prompt, { freshPrompt: () => build(false, null) }).done;
    db.upsertSession({ conversationId, agentId, workspaceId: scope, lastSeenMessageId: last?.id ?? null });
    await this.maybeSummarize(conversationId, agentId, result, !session?.claudeSessionId);
    return [];
  }

  /** The PM reads what's new and answers in routing lines. Its assignments run together as the next wave, then the PM
   *  gets a follow-up turn. The first round after a user message is free; follow-up rounds count against the cap. */
  private async runPm(conversationId: string, pmId: string, chained: boolean): Promise<Agent[]> {
    const { db, turns } = this.deps;
    const conv = db.getConversation(conversationId);
    const pm = conv?.members.find((a) => a.id === pmId);
    if (!conv || !pm) return [];
    const st = this.state(conversationId);
    const gen = st.gen;
    if (chained && this.capReached(conv, st)) return [];
    if (this.costCapped(conv, st)) return [];
    const scope = turns.workspaces.scopeFor(conv);
    const session = db.getSession(conversationId, pmId, scope);
    const messages = db.listMessages(conversationId);
    // In a task channel the PM staffs the task: it may assign any agent, and whoever it picks joins the channel.
    const pool = conv.taskId ? db.listAgents() : conv.members;
    const build = (resumed: boolean, lastSeen: string | null) => {
      const fresh = resumed ? null : this.freshStart(conversationId, messages, lastSeen, this.namer(conv.members));
      const since = fresh?.context ? messages[fresh.from - 1]?.id ?? null : lastSeen;
      const caught = buildCatchUp(messages, pm, conv.members, since, this.userName, false, conv.title);
      const bundle = fresh?.context ? `${fresh.context}\n\n(New since then:)\n${caught.bundle}` : caught.bundle;
      const prompt = buildOrchestratorPrompt({ title: conv.title, members: pool, self: pm, userName: this.userName, bundle, anyAgent: !!conv.taskId });
      return { caught, prompt };
    };
    const { caught, prompt } = build(!!session?.claudeSessionId, session?.lastSeenMessageId ?? null);
    if (!caught.bundle) return [];
    const { upTo } = caught;
    if (chained) st.chained += 1;
    const box: { parsed: ParsedReply | null } = { parsed: null };
    const pmResult = await turns.startTurn(conversationId, pmId, prompt, {
      freshPrompt: () => build(false, null).prompt,
      finalize: (r) => { box.parsed = parseRoutingReply(r.text, pool, pm); return shapeReply(box.parsed, r.text); },
    }).done;
    db.upsertSession({ conversationId, agentId: pmId, workspaceId: scope, lastSeenMessageId: upTo });
    await this.maybeSummarize(conversationId, pmId, pmResult, !session?.claudeSessionId);
    if (box.parsed) for (const fn of this.pmReplyListeners) {
      try { fn(conversationId, box.parsed); } catch (err) { console.error(`PM reply listener for ${conversationId} failed:`, err); }
    }
    if (st.gen !== gen || !box.parsed?.assignments.length) return [];
    this.addAssignees(conversationId, pm, box.parsed.assignments.map((a) => a.agent));
    // Each THEN-separated step is its own wave: agents within a step run together, steps run in order.
    for (const step of box.parsed.steps) this.enqueueWave(conversationId, step.map(({ agent }) => this.jobFor(conversationId, agent.id, chained)));
    this.enqueueWave(conversationId, [this.pmJob(conversationId, pmId, true)]);
    return [];
  }

  /** Adds assigned agents that aren't members yet, with one note naming them. */
  private addAssignees(conversationId: string, pm: Agent, agents: Agent[]): void {
    const { db, bus } = this.deps;
    const conv = db.getConversation(conversationId);
    if (!conv) return;
    const fresh = agents.filter((a, i) => agents.findIndex((b) => b.id === a.id) === i && !conv.members.some((m) => m.id === a.id));
    if (!fresh.length) return;
    for (const a of fresh) db.addMember(conversationId, a.id);
    const names = fresh.map((a) => a.name);
    this.note(conversationId, `${pm.name} added ${names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`} to the channel.`);
    bus.emit({ type: 'conversation.changed', conversation: db.getConversation(conversationId)! });
  }

  /** "[Name]" for a channel message. */
  private namer(members: Agent[]): (m: Message) => string {
    const names = new Map(members.map((a) => [a.id, a.name]));
    return (m) => (m.sender === 'user' ? this.userName : names.get(m.agentId ?? '') ?? 'Agent');
  }

  /** Where a fresh session starts reading when the conversation has a summary: after what the summary covers (or after
   *  what the agent already saw, if later), with the summary and the last few messages before that point as context.
   *  Without a summary: from the agent's last seen message, no context. */
  private freshStart(conversationId: string, messages: Message[], lastSeenId: string | null, nameOf: (m: Message) => string): { from: number; context: string } {
    const seenAt = lastSeenId ? messages.findIndex((m) => m.id === lastSeenId) + 1 : 0;
    const summary = this.deps.db.summaries.get(conversationId);
    if (!summary) return { from: seenAt, context: '' };
    const coveredAt = summary.upToMessageId ? messages.findIndex((m) => m.id === summary.upToMessageId) + 1 : 0;
    const from = Math.max(seenAt, coveredAt);
    return { from, context: summaryContext(summary, tailBefore(messages, from), nameOf) };
  }

  /** After a turn whose context passed the threshold: the agent writes a summary from its own session (cheap, it is all
   *  cached), the app posts a "summarized up to here" divider carrying that cost, and the agent's next turn starts a
   *  fresh session from the summary. Other agents keep their sessions until theirs pass the threshold too. A turn that
   *  itself started a fresh session is never summarized: its context is only the base prompt plus the summary. */
  private async maybeSummarize(conversationId: string, agentId: string, result: RunTurnResult | null, freshSession: boolean): Promise<void> {
    if (freshSession || !result || result.error || !result.sessionId || (result.usage?.contextTokens ?? 0) < SUMMARY_THRESHOLD) return;
    const { db, bus, turns } = this.deps;
    const conv = db.getConversation(conversationId);
    const agent = conv?.members.find((a) => a.id === agentId);
    if (!conv || !agent) return;
    const st = this.state(conversationId);
    const gen = st.gen;
    const written = await turns.startTurn(conversationId, agentId, buildSummaryPrompt(conv.title, conv.kind === 'group'), {
      finalize: () => 'drop', usageKind: 'summary', noTools: true,
    }).done;
    if (!written || written.error || st.gen !== gen || !written.text.trim()) return;
    const upTo = db.listMessages(conversationId).filter((m) => m.sender !== 'system').at(-1);
    db.summaries.set(conversationId, written.text.trim(), upTo?.id ?? null, agentId);
    const k = Math.round((result.usage?.contextTokens ?? 0) / 1000);
    const divider = db.insertMessage({
      conversationId, sender: 'system', kind: 'summary', costUsd: written.turnCostUsd ?? null,
      text: `Summarized up to here: ${agent.name}'s context reached ${k}k tokens, so it continues in a fresh session that starts from the summary.`,
    });
    bus.emit({ type: 'message.created', message: divider });
    db.upsertSession({ conversationId, agentId, workspaceId: turns.workspaces.scopeFor(conv), claudeSessionId: null, costUsd: 0, lastSeenMessageId: divider.id });
  }

  private async runCatchUp(conversationId: string, agentId: string, chained: boolean): Promise<Agent[]> {
    const { db, turns } = this.deps;
    const conv = db.getConversation(conversationId);
    const agent = conv?.members.find((a) => a.id === agentId);
    if (!conv || !agent) return [];
    const st = this.state(conversationId);
    const gen = st.gen;
    if (chained && this.capReached(conv, st)) return [];
    if (this.costCapped(conv, st)) return [];
    const scope = turns.workspaces.scopeFor(conv);
    const session = db.getSession(conversationId, agentId, scope);
    const messages = db.listMessages(conversationId);
    const build = (resumed: boolean, lastSeen: string | null) => {
      const fresh = resumed ? null : this.freshStart(conversationId, messages, lastSeen, this.namer(conv.members));
      const since = fresh?.context ? messages[fresh.from - 1]?.id ?? null : lastSeen;
      const caught = buildCatchUp(messages, agent, conv.members, since, this.userName, !resumed, conv.title);
      return { caught, bundle: fresh?.context ? `${fresh.context}\n\n${caught.bundle}` : caught.bundle };
    };
    const { caught, bundle } = build(!!session?.claudeSessionId, session?.lastSeenMessageId ?? null);
    if (!caught.bundle) return [];
    const { upTo } = caught;
    if (chained) st.chained += 1;
    // If the stored session is gone, the fresh one gets the header and everything from the start (or the summary).
    const result = await turns.startTurn(conversationId, agentId, bundle, { freshPrompt: () => build(false, null).bundle }).done;
    db.upsertSession({ conversationId, agentId, workspaceId: scope, lastSeenMessageId: upTo });
    await this.maybeSummarize(conversationId, agentId, result, !session?.claudeSessionId);
    if (result && !result.error && !result.stopped) st.ran.add(agentId);
    // A stopped reply is kept but starts no one: its @mentions don't chain.
    if (st.gen !== gen || !result?.text || result.stopped) return [];
    return parseMentions(result.text, conv.members).filter((other) => other.id !== agentId);
  }
}
