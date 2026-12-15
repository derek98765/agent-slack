import { ENGINES, leavesEngine, switchLabel, type Agent, type AgentEngine, type EngineSettings, type EngineSwitch, type SwitchWhen } from 'shared';
import type { Db } from './db.ts';
import type { EventBus } from './events.ts';
import type { Orchestrator } from './orchestrator.ts';
import { buildHandoverPrompt } from './summaries.ts';
import type { TurnCoordinator } from './turns.ts';

/** What the new engine starts from in one conversation. `text`: the old engine's handover. `summary`: the conversation's
 *  own summary, which the agent wrote a moment ago. `history`: the chat, with why there is no handover (null when none
 *  was due: the agent wasn't replying there). */
type Start =
  | { kind: 'text'; text: string; upTo: string | null; costUsd: number | null }
  | { kind: 'summary' }
  | { kind: 'history'; why: string | null };

interface Waiting {
  from: Agent;
  /** The chats it was replying in, and the scope (workspace) each reply ran in: its session is there, also when another
   *  workspace is selected by the time the handover is written. */
  scopes: Record<string, string>;
  /** Set once it is cancelled or the server is stopping: nothing more happens to the agent. */
  over: boolean;
  /** Resolves once it is in the database. */
  recorded: Promise<void>;
  /** Resolves when it has finished, whatever the outcome, and the agent may work again. */
  done: Promise<void>;
}

/** An old engine gets this long to write its handover, then the new one starts from the chat. */
const HANDOVER_TIMEOUT_MS = 180_000;
/** How long a turn may take to end after it was told to stop. */
const STOP_GRACE_MS = 10_000;

const firstLine = (s: string) => {
  const l = s.split('\n').map((x) => x.trim()).find(Boolean) ?? '';
  return (l.length > 160 ? `${l.slice(0, 159)}…` : l).replace(/\.$/, '');
};

export interface EngineSwitcherDeps {
  db: Db;
  bus: EventBus;
  turns: TurnCoordinator;
  orchestrator: Orchestrator;
  timeoutMs?: number;
  graceMs?: number;
}

/** Moves an agent to another engine (or another Mind) without losing its work. An idle agent moves at once. One that is
 *  replying finishes first or is stopped, then its old engine writes a handover in each of those conversations, and only
 *  then does it move. Meanwhile it takes no new turns: messages for it wait, and the new engine answers them. The waiting
 *  switch is a row in the database, so closing the tab changes nothing and a restart carries on with it. */
export class EngineSwitcher {
  private waiting = new Map<string, Waiting>();
  constructor(private readonly d: EngineSwitcherDeps) {}

  /** A switch that hasn't happened yet. */
  has(agentId: string): boolean { return this.waiting.has(agentId); }

  /** The conversations the agent is replying in now. */
  replyingIn(agentId: string): string[] { return this.d.orchestrator.workingIn(agentId); }

  /** Moves an idle agent now. */
  async switchIdle(agent: Agent, to: EngineSettings): Promise<void> {
    const release = this.d.orchestrator.hold(agent.id);
    try { await this.apply(agent, to, new Map()); } finally { release(); }
  }

  /** Moves an agent that is replying: `done` waits for those replies, `now` stops them. `asked` is the conversations the
   *  user was told about; one whose reply ended meanwhile still gets its handover. Returns once the switch is recorded. */
  async begin(agent: Agent, to: EngineSettings, when: SwitchWhen, asked: string[] = []): Promise<void> {
    const conversationIds = [...new Set([...asked, ...this.replyingIn(agent.id)])];
    const { db } = this.d;
    const release = this.d.orchestrator.hold(agent.id);
    db.switching.set(agent.id, { to, phase: this.replyingIn(agent.id).length ? 'replying' : 'summary', conversationIds });
    const w = this.start(agent, when, release, {}, async () => {
      for (const id of conversationIds) w.scopes[id] = await this.scopeOf(agent.id, id);
      const sw = db.switching.get(agent.id);
      if (!sw) return; // cancelled meanwhile
      await db.sql.run(`INSERT INTO engine_switches (agent_id, machine_id, from_engine, target, conversation_ids, created_at) VALUES ($1, $2, $3, $4, $5, $6)
        ON CONFLICT (agent_id, machine_id) DO UPDATE SET from_engine = EXCLUDED.from_engine, target = EXCLUDED.target,
        conversation_ids = EXCLUDED.conversation_ids, created_at = EXCLUDED.created_at`,
      [agent.id, db.machineId, agent.engine, JSON.stringify(sw.to), JSON.stringify(w.scopes), new Date().toISOString()]);
    });
    await w.recorded;
  }

  /** Where the reply in this chat runs, or ran when it has just ended. */
  private async scopeOf(agentId: string, conversationId: string): Promise<string> {
    const { db, orchestrator, turns } = this.d;
    await orchestrator.until(() => orchestrator.scopeOf(agentId, conversationId) !== null);
    const now = orchestrator.scopeOf(agentId, conversationId) ?? await db.lastScope(conversationId, agentId);
    if (now != null) return now;
    const conv = await db.getConversation(conversationId);
    return conv ? turns.workspaces.scopeFor(conv) : '';
  }

  /** The user picked another target (or model) while the switch waits. */
  async retarget(agentId: string, to: EngineSettings): Promise<void> {
    const sw = this.d.db.switching.get(agentId);
    if (!sw) return;
    this.d.db.switching.set(agentId, { ...sw, to });
    await this.d.db.sql.run('UPDATE engine_switches SET target = $1 WHERE agent_id = $2 AND machine_id = $3', [JSON.stringify(to), agentId, this.d.db.machineId]);
  }

  /** Drops a waiting switch: the agent stays on its engine, in the sessions it has. A reply already stopped stays stopped.
   *  False when there is none (any more). */
  async cancel(agentId: string): Promise<boolean> {
    const w = this.waiting.get(agentId);
    const sw = this.d.db.switching.get(agentId);
    if (!w || !sw || w.over) return false;
    w.over = true;
    this.d.db.switching.delete(agentId);
    // A handover being written is of no use now. The replies themselves carry on.
    if (sw.phase === 'summary') for (const id of sw.conversationIds) this.d.turns.stopAgent(id, agentId);
    this.d.orchestrator.wake();
    await w.done;
    await this.forget(agentId); // last: the row may only have been written while this waited
    this.d.bus.emit({ type: 'agents.changed' });
    return true;
  }

  /** On boot: the switches this laptop was waiting for. Their replies died with the server, so the old engine writes from
   *  the session as it was left. */
  async resume(): Promise<void> {
    const { db, orchestrator } = this.d;
    const rows = await db.sql.many<{ agent_id: string; from_engine: AgentEngine; target: string; conversation_ids: string }>(
      'SELECT agent_id, from_engine, target, conversation_ids FROM engine_switches WHERE machine_id = $1', [db.machineId]);
    for (const r of rows) {
      const agent = db.getAgent(r.agent_id);
      // Deleted or moved some other way since: nothing to do.
      if (!agent || agent.engine !== r.from_engine) { await this.forget(r.agent_id); continue; }
      const scopes = JSON.parse(r.conversation_ids) as Record<string, string>;
      db.switching.set(agent.id, { to: JSON.parse(r.target) as EngineSettings, phase: 'summary', conversationIds: Object.keys(scopes) });
      this.start(agent, 'done', orchestrator.hold(agent.id), scopes, async () => {});
    }
  }

  /** The server is stopping: nothing is switched any more; the rows stay for `resume`. */
  close(): void {
    for (const w of this.waiting.values()) w.over = true;
    this.d.orchestrator.wake();
  }

  /** Every waiting switch has finished (tests). */
  async whenIdle(): Promise<void> {
    while (this.waiting.size) await Promise.all([...this.waiting.values()].map((w) => w.done));
  }

  private forget(agentId: string): Promise<number> {
    return this.d.db.sql.run('DELETE FROM engine_switches WHERE agent_id = $1 AND machine_id = $2', [agentId, this.d.db.machineId]);
  }

  /** `record` writes the switch down; nothing happens to the agent before it has. */
  private start(agent: Agent, when: SwitchWhen, release: () => void, scopes: Record<string, string>, record: () => Promise<void>): Waiting {
    const w: Waiting = { from: agent, scopes, over: false, recorded: Promise.resolve(), done: Promise.resolve() };
    this.waiting.set(agent.id, w);
    w.recorded = Promise.resolve().then(record);
    w.done = w.recorded.then(() => this.carryOut(w, when))
      .catch(async (err: unknown) => {
        console.error(`Switching ${agent.name} failed:`, err);
        // It stays on its engine rather than held for ever.
        this.d.db.switching.delete(agent.id);
        await this.forget(agent.id).catch(() => {});
        this.d.bus.emit({ type: 'agents.changed' });
      })
      .finally(() => { this.waiting.delete(agent.id); release(); });
    return w;
  }

  private async carryOut(w: Waiting, when: SwitchWhen): Promise<void> {
    const { db, bus, orchestrator } = this.d;
    const id = w.from.id;
    const idle = () => w.over || !orchestrator.workingIn(id).length;
    // A reply may be about to start its turn, which a stop can't reach yet: look again until it has ended. Only this
    // agent's reply is stopped; what is queued behind it stays, for the new engine.
    while (when === 'now' && !idle()) {
      for (const cv of orchestrator.workingIn(id)) this.d.turns.stopAgent(cv, id);
      await Promise.race([orchestrator.until(idle), new Promise((r) => setTimeout(r, 250))]);
    }
    await orchestrator.until(idle);
    if (w.over) return;
    const sw = db.switching.get(id)!;
    if (sw.phase !== 'summary') { db.switching.set(id, { ...sw, phase: 'summary' }); bus.emit({ type: 'agents.changed' }); }
    // Each conversation has its own session, so they can be written side by side.
    const starts = new Map(await Promise.all(sw.conversationIds.map(async (cv) => [cv, await this.handover(cv, w)] as const)));
    // From this check to the move inside `apply` nothing is awaited: a cancel or another target comes before it and counts,
    // or after it and is told that the switch has happened.
    if (w.over) return;
    const now = db.getAgent(id);
    const target = db.switching.get(id)!.to;
    // Gone or moved by hand meanwhile: leave it as it is.
    if (!now || leavesEngine(w.from, now)) { db.switching.delete(id); await this.forget(id); bus.emit({ type: 'agents.changed' }); return; }
    await this.apply(now, target, starts);
  }

  /** Asks the old engine for its handover in one conversation. Never throws: without one, the new engine reads the chat. */
  private async handover(conversationId: string, w: Waiting): Promise<Start> {
    const { db, turns } = this.d;
    const agent = w.from;
    try {
      const conv = await db.getConversation(conversationId);
      if (!conv?.members.some((m) => m.id === agent.id)) return { kind: 'history', why: null };
      // A Mind works in the chat only: no files, no commands, so there is nothing it did that isn't there. (And a reply it
      // was stopped in still arrives on HelloMinds, where it would be taken for the handover.)
      if (!ENGINES[agent.engine].localFiles) return { kind: 'history', why: null };
      const scope = w.scopes[conversationId];
      const session = await db.getSession(conversationId, agent.id, scope);
      if (!session?.claudeSessionId) {
        // It has just summarized the conversation and was to start fresh from that anyway.
        const messages = await db.listMessages(conversationId);
        const divider = messages.map((m) => m.kind).lastIndexOf('summary');
        const since = messages.slice(divider + 1).some((m) => m.sender === 'agent' && m.agentId === agent.id);
        return divider >= 0 && !since && (await db.summaries.get(conversationId))?.agentId === agent.id ? { kind: 'summary' } : { kind: 'history', why: 'it had only just started' };
      }
      if (w.over) return { kind: 'history', why: null };
      const { done } = turns.startTurn(conversationId, agent.id, buildHandoverPrompt(conv.title, conv.kind === 'group'), { handover: true, scope });
      const result = await this.inTime(conversationId, agent.id, done, w);
      if (result === 'late') return { kind: 'history', why: 'it took too long' };
      if (!result || result.stopped) return { kind: 'history', why: 'it was stopped' };
      const failed = result.apiError ?? result.error;
      if (failed) return { kind: 'history', why: firstLine(failed) };
      const text = result.text.trim();
      if (!text) return { kind: 'history', why: 'it wrote nothing' };
      return { kind: 'text', text: text.slice(0, 20_000), upTo: session.lastSeenMessageId, costUsd: result.turnCostUsd ?? null };
    } catch (e) {
      return { kind: 'history', why: firstLine(e instanceof Error ? e.message : String(e)) };
    }
  }

  /** The handover turn's result, or 'late' when it ran out of time. One that won't even stop is given up on. */
  private async inTime<T>(conversationId: string, agentId: string, done: Promise<T>, w: Waiting): Promise<T | 'late'> {
    const { turns, orchestrator } = this.d;
    let ended = false;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const after = (ms: number) => new Promise<'late'>((r) => { timers.push(setTimeout(() => r('late'), ms)); });
    try {
      const first = await Promise.race([done, after(this.d.timeoutMs ?? HANDOVER_TIMEOUT_MS), orchestrator.until(() => w.over || ended).then(() => 'late' as const)]);
      if (first !== 'late') return first;
      turns.stopAgent(conversationId, agentId);
      if (await Promise.race([done, after(this.d.graceMs ?? STOP_GRACE_MS)]) === 'late') turns.abandon(conversationId, agentId);
      return 'late';
    } finally { ended = true; for (const t of timers) clearTimeout(t); }
  }

  /** The move itself: the new settings, fresh sessions, the handovers, and a note in each chat it has worked in, or where the
   *  last note about its engine would now be wrong. The agent has moved by the time the first await is reached. */
  private async apply(agent: Agent, to: EngineSettings, starts: Map<string, Start>): Promise<void> {
    const { db, bus } = this.d;
    const name = db.updateAgent(agent.id, to)?.name ?? agent.name; // it may have been renamed in the same save
    db.switching.delete(agent.id);
    const worked = await db.workedIn(agent.id);
    const noted = new Set(await db.switchNoteConversations(agent.id));
    await db.sql.tx(async () => {
      for (const [conversationId, s] of starts) {
        if (s.kind === 'text') await db.handovers.set({ conversationId, agentId: agent.id, text: s.text, fromEngine: agent.engine, toEngine: to.engine, upToMessageId: s.upTo });
      }
      // A session belongs to one engine (and a Minds session to one Mind).
      await db.resetAgentSessions(agent.id);
      await this.forget(agent.id);
    });
    bus.emit({ type: 'agents.changed' });
    // Everywhere else it has worked, it starts over from the chat.
    for (const id of [...worked, ...noted]) if (!starts.has(id)) starts.set(id, { kind: 'history', why: null });
    const [old, next] = [ENGINES[agent.engine].short, ENGINES[to.engine].short];
    for (const [conversationId, s] of starts) {
      const conv = await db.getConversation(conversationId);
      if (!conv || (conv.archivedAt && !noted.has(conversationId)) || !conv.members.some((m) => m.id === agent.id)) continue;
      const history = await db.handovers.get(conversationId, agent.id) ? 'its earlier summary and the messages since'
        : await db.summaries.get(conversationId) ? "this chat's summary and the messages since" : 'the full chat history';
      const switched = `${name} switched ${switchLabel(agent.engine, to.engine)}.`;
      const message = await db.insertMessage({
        conversationId, sender: 'system', agentId: agent.id, kind: s.kind === 'history' ? 'chat' : 'handover', costUsd: s.kind === 'text' ? s.costUsd : null,
        text: s.kind !== 'history' ? switched
          : s.why ? `${switched} ${old} couldn't write a summary (${s.why}), so ${next} starts from ${history}.`
          : `${switched} ${agent.engine === to.engine ? 'It' : next} starts from ${history}.`,
      });
      bus.emit({ type: 'message.created', message });
    }
  }
}
