import { userInfo } from 'node:os';
import type { Agent, ConversationWithMembers, Message } from 'shared';
import type { Db } from './db.ts';
import type { EventBus } from './events.ts';
import { buildOrchestratorPrompt, parseRoutingReply, shapeReply, type ParsedReply } from './routing.ts';
import type { TurnCoordinator } from './turns.ts';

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
 *  the "noted" flags make sure each cap posts one system note per user message; `gen` bumps on stop so queued jobs skip. */
interface ConvState { chained: number; capNoted: boolean; costNoted: boolean; gen: number }

/** Routes messages: direct chats get one turn per user message; group chats queue the @mentioned agents one after
 *  another, and an agent's reply can @mention other members to queue them too (bounded by the loop and cost caps). */
export class Orchestrator {
  private queues = new Map<string, Promise<void>>();
  private pending = new Map<string, number>();
  private states = new Map<string, ConvState>();
  private readonly userName: string;

  constructor(private readonly deps: { db: Db; bus: EventBus; turns: TurnCoordinator; userName?: string }) {
    this.userName = deps.userName ?? process.env.USER_NAME ?? userInfo().username;
  }

  handleUserMessage(conv: ConversationWithMembers, message: Message): void {
    const st = this.state(conv.id);
    st.chained = 0; st.capNoted = false; st.costNoted = false;
    if (conv.kind === 'direct') {
      const agent = conv.members[0];
      if (agent) this.enqueue(conv.id, () => this.runDirect(conv.id, agent.id, message.text));
      return;
    }
    const pm = conv.members.find((a) => a.id === conv.orchestratorId) ?? null;
    const mentioned = parseMentions(message.text, conv.members);
    if (mentioned.length) {
      // Mentions win; the PM stays out of it unless it was mentioned itself, in which case it orchestrates.
      for (const agent of mentioned) {
        if (pm && agent.id === pm.id) this.enqueue(conv.id, () => this.runPm(conv.id, pm.id, false));
        else this.enqueue(conv.id, () => this.runCatchUp(conv.id, agent.id, false));
      }
      return;
    }
    if (pm) this.enqueue(conv.id, () => this.runPm(conv.id, pm.id, false));
    // No mentions and no orchestrator: nobody replies (the UI hints at this).
  }

  /** True while the conversation has queued or running work. */
  isActive(conversationId: string): boolean {
    return (this.pending.get(conversationId) ?? 0) > 0;
  }

  /** Stop: queued work is abandoned, the running turn is aborted (and its pending approval denied), replies stop chaining. */
  stop(conversationId: string): void {
    this.state(conversationId).gen += 1;
    this.deps.turns.stop(conversationId);
  }

  /** Resolves once everything queued for the conversation, including turns chained from replies, has finished. */
  async whenIdle(conversationId: string): Promise<void> {
    let q: Promise<void> | undefined;
    while (this.isActive(conversationId) && (q = this.queues.get(conversationId))) await q;
  }

  private state(conversationId: string): ConvState {
    let st = this.states.get(conversationId);
    if (!st) { st = { chained: 0, capNoted: false, costNoted: false, gen: 0 }; this.states.set(conversationId, st); }
    return st;
  }

  private enqueue(conversationId: string, job: () => Promise<void>): void {
    const st = this.state(conversationId);
    const gen = st.gen;
    this.pending.set(conversationId, (this.pending.get(conversationId) ?? 0) + 1);
    const prev = this.queues.get(conversationId) ?? Promise.resolve();
    const next = prev
      .then(() => (st.gen === gen ? job() : undefined))
      .catch((err: unknown) => console.error(`queued turn in ${conversationId} failed:`, err))
      .finally(() => { this.pending.set(conversationId, (this.pending.get(conversationId) ?? 1) - 1); });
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

  private async runDirect(conversationId: string, agentId: string, text: string): Promise<void> {
    const conv = this.deps.db.getConversation(conversationId);
    if (!conv || this.costCapped(conv, this.state(conversationId))) return;
    await this.deps.turns.startTurn(conversationId, agentId, text).done;
  }

  /** The PM reads what's new and answers in routing lines. Assignments run next, then the PM gets a follow-up turn.
   *  The first round after a user message is free; follow-up rounds count against the agent-to-agent cap. */
  private async runPm(conversationId: string, pmId: string, chained: boolean): Promise<void> {
    const { db, turns } = this.deps;
    const conv = db.getConversation(conversationId);
    const pm = conv?.members.find((a) => a.id === pmId);
    if (!conv || !pm) return;
    const st = this.state(conversationId);
    const gen = st.gen;
    if (chained && this.capReached(conv, st)) return;
    if (this.costCapped(conv, st)) return;
    const session = db.getSession(conversationId, pmId);
    const { bundle, upTo } = buildCatchUp(db.listMessages(conversationId), pm, conv.members, session?.lastSeenMessageId ?? null, this.userName, false, conv.title);
    if (!bundle) return;
    const prompt = buildOrchestratorPrompt({ title: conv.title, members: conv.members, self: pm, userName: this.userName, bundle });
    if (chained) st.chained += 1;
    const box: { parsed: ParsedReply | null } = { parsed: null };
    await turns.startTurn(conversationId, pmId, prompt, {
      finalize: (r) => { box.parsed = parseRoutingReply(r.text, conv.members, pm); return shapeReply(box.parsed, r.text); },
    }).done;
    db.upsertSession({ conversationId, agentId: pmId, lastSeenMessageId: upTo });
    if (st.gen !== gen || !box.parsed?.assignments.length) return;
    for (const { agent } of box.parsed.assignments) this.enqueue(conversationId, () => this.runCatchUp(conversationId, agent.id, chained));
    this.enqueue(conversationId, () => this.runPm(conversationId, pmId, true));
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

  private async runCatchUp(conversationId: string, agentId: string, chained: boolean): Promise<void> {
    const { db, turns } = this.deps;
    const conv = db.getConversation(conversationId);
    const agent = conv?.members.find((a) => a.id === agentId);
    if (!conv || !agent) return;
    const st = this.state(conversationId);
    const gen = st.gen;
    if (chained && this.capReached(conv, st)) return;
    if (this.costCapped(conv, st)) return;
    const session = db.getSession(conversationId, agentId);
    const { bundle, upTo } = buildCatchUp(
      db.listMessages(conversationId), agent, conv.members, session?.lastSeenMessageId ?? null,
      this.userName, !session?.claudeSessionId, conv.title,
    );
    if (!bundle) return;
    if (chained) st.chained += 1;
    const result = await turns.startTurn(conversationId, agentId, bundle).done;
    db.upsertSession({ conversationId, agentId, lastSeenMessageId: upTo });
    if (st.gen !== gen || !result?.text) return;
    for (const other of parseMentions(result.text, conv.members)) {
      if (other.id === agentId) continue;
      // A reply that mentions the orchestrator asks it to route; anyone else is queued directly.
      if (other.id === conv.orchestratorId) this.enqueue(conversationId, () => this.runPm(conversationId, other.id, true));
      else this.enqueue(conversationId, () => this.runCatchUp(conversationId, other.id, true));
    }
  }
}
