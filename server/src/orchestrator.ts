import type { Agent, ConversationWithMembers, Message } from 'shared';
import type { Db } from './db.ts';
import type { EventBus } from './events.ts';
import { defaultDisplayName } from './profile.ts';
import { buildOrchestratorPrompt, parseRoutingReply, shapeReply, type ParsedReply } from './routing.ts';
import type { TurnCoordinator } from './turns.ts';
import { agentMemory, memoryStatus } from './memoryIndex.ts';
import { buildTidyPrompt } from './prompt.ts';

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

/** The messages an agent hasn't seen yet, as "[Name]: text" lines. Its own replies and system notes are skipped. */
export function buildCatchUp(
  messages: Message[], agent: Agent, members: Agent[], lastSeenId: string | null,
  userName: string, includeHeader: boolean, title: string,
): { bundle: string; upTo: string | null } {
  const start = lastSeenId ? messages.findIndex((m) => m.id === lastSeenId) + 1 : 0;
  const fresh = messages.slice(start);
  const names = new Map(members.map((a) => [a.id, a.name]));
  const lines = fresh
    .filter((m) => m.sender !== 'system' && !(m.sender === 'agent' && m.agentId === agent.id))
    .map((m) => `[${m.sender === 'user' ? userName : names.get(m.agentId ?? '') ?? 'Agent'}]: ${m.text}`);
  if (!lines.length) return { bundle: '', upTo: fresh.at(-1)?.id ?? lastSeenId };
  const header = includeHeader
    ? `(You are in the group chat #${title} with ${[userName, ...members.map((a) => a.name).sort()].join(', ')}. New messages since you last looked:)\n`
    : '';
  return { bundle: header + lines.join('\n'), upTo: fresh.at(-1)!.id };
}

/** Per-conversation bookkeeping. `chained` counts agent-triggered turns since the last user message;
 *  the "noted" flags make sure each cap posts one system note per user message; `gen` bumps on stop so queued waves skip;
 *  `ran` holds the agents (other than the orchestrator) that replied since the last user message. */
interface ConvState { chained: number; capNoted: boolean; costNoted: boolean; gen: number; ran: Set<string> }

/** Called when a conversation's queue drains, with the agents (not the orchestrator) that replied in that round. */
export type IdleListener = (conversationId: string, ran: string[]) => void;
/** Called after each orchestrator reply, with what it parsed to. */
export type PmReplyListener = (conversationId: string, parsed: ParsedReply) => void;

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
  private waiting = new Map<string, { id: number; agentIds: string[] }[]>();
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
    st.chained = 0; st.capNoted = false; st.costNoted = false; st.ran = new Set();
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

  /** The agent ids of each wave waiting behind the running one, in order. */
  queued(conversationId: string): string[][] {
    return (this.waiting.get(conversationId) ?? []).map((w) => w.agentIds);
  }

  /** Every conversation with waiting waves. */
  allQueued(): Record<string, string[][]> {
    return Object.fromEntries([...this.waiting.keys()].filter((id) => this.waiting.get(id)!.length).map((id) => [id, this.queued(id)]));
  }

  private setWaiting(conversationId: string, list: { id: number; agentIds: string[] }[]): void {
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
    if (!st) { st = { chained: 0, capNoted: false, costNoted: false, gen: 0, ran: new Set() }; this.states.set(conversationId, st); }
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
  private enqueueWave(conversationId: string, jobs: Job[]): void {
    if (!jobs.length) return;
    const st = this.state(conversationId);
    const gen = st.gen;
    this.pending.set(conversationId, (this.pending.get(conversationId) ?? 0) + 1);
    const wave = { id: ++this.waveIds, agentIds: [...new Set(jobs.map((j) => j.agentId))] };
    this.setWaiting(conversationId, [...(this.waiting.get(conversationId) ?? []), wave]);
    const prev = this.queues.get(conversationId) ?? Promise.resolve();
    const next = prev
      .then(async () => {
        const list = this.waiting.get(conversationId) ?? [];
        if (list.some((w) => w.id === wave.id)) this.setWaiting(conversationId, list.filter((w) => w.id !== wave.id));
        if (st.gen !== gen) return;
        const results = await Promise.all(jobs.map((job) => job.run().catch((err: unknown) => { console.error(`turn in ${conversationId} failed:`, err); return [] as Agent[]; })));
        if (st.gen !== gen) return;
        const seen = new Set<string>();
        const follow = results.flat().filter((a) => !seen.has(a.id) && seen.add(a.id));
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
    let prompt = text;
    if (!session?.claudeSessionId) {
      const earlier = messages.slice(0, -1).filter((m) => m.sender !== 'system');
      if (earlier.length) {
        const lines = earlier.map((m) => `[${m.sender === 'user' ? this.userName : agent.name}]: ${m.text}`);
        prompt = `(Earlier in this conversation, before this session started:)\n${lines.join('\n')}\n\n(Now:)\n${text}`;
      }
    }
    await turns.startTurn(conversationId, agentId, prompt).done;
    db.upsertSession({ conversationId, agentId, workspaceId: scope, lastSeenMessageId: last?.id ?? null });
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
    const { bundle, upTo } = buildCatchUp(db.listMessages(conversationId), pm, conv.members, session?.lastSeenMessageId ?? null, this.userName, false, conv.title);
    if (!bundle) return [];
    // In a task channel the PM staffs the task: it may assign any agent, and whoever it picks joins the channel.
    const pool = conv.taskId ? db.listAgents() : conv.members;
    const prompt = buildOrchestratorPrompt({ title: conv.title, members: pool, self: pm, userName: this.userName, bundle, anyAgent: !!conv.taskId });
    if (chained) st.chained += 1;
    const box: { parsed: ParsedReply | null } = { parsed: null };
    await turns.startTurn(conversationId, pmId, prompt, {
      finalize: (r) => { box.parsed = parseRoutingReply(r.text, pool, pm); return shapeReply(box.parsed, r.text); },
    }).done;
    db.upsertSession({ conversationId, agentId: pmId, workspaceId: scope, lastSeenMessageId: upTo });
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
    const { bundle, upTo } = buildCatchUp(
      db.listMessages(conversationId), agent, conv.members, session?.lastSeenMessageId ?? null,
      this.userName, !session?.claudeSessionId, conv.title,
    );
    if (!bundle) return [];
    if (chained) st.chained += 1;
    const result = await turns.startTurn(conversationId, agentId, bundle).done;
    db.upsertSession({ conversationId, agentId, workspaceId: scope, lastSeenMessageId: upTo });
    if (result && !result.error) st.ran.add(agentId);
    if (st.gen !== gen || !result?.text) return [];
    return parseMentions(result.text, conv.members).filter((other) => other.id !== agentId);
  }
}
