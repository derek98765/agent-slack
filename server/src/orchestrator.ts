import { currentTeamProposal, effectiveMode, isProjectPlanningChannel, movedTo, onVacation, runsReadOnly, sessionEngine, taskOfferOf, taskReportOf, type Agent, type AgentHandover, type AgentSession, type ConversationWithMembers, type EditsMode, type Message } from 'shared';
import { buildBesidePrompt, channelTaskRule, droppedNote, isDroppedNote, parseBeside, queuedNote } from './beside.ts';
import { addChannelMembers } from './channels.ts';
import type { Db } from './db.ts';
import type { EventBus } from './events.ts';
import {
  buildDiscussNote, buildOrchestratorPrompt, buildPickSpeakersPrompt, buildWrapUpPrompt, isPass, parseRoutingReply, shapeReply,
  type ParsedReply,
} from './routing.ts';
import { offeredNames } from './firstRun.ts';
import { readyAlternativeProviders } from './setupProviders.ts';
import type { TurnCoordinator } from './turns.ts';
import { agentMemory, memoryStatus } from './memoryIndex.ts';
import { buildTidyPrompt, planningTaskRule, taskReminder } from './prompt.ts';
import type { RunTurnResult } from './runner.ts';
import { buildSummaryPrompt, handoverContext, handoverNotes, summaryContext, tailBefore } from './summaries.ts';
import type { ConversationSummary } from 'shared';
import { SUMMARY_THRESHOLD } from './usage.ts';
import { parseTaskBlock, taskNews } from './taskOffers.ts';
import { buildAskWrapUpPrompt, didWork, LIMIT_REACHED, STOPPED, toldToManager, unfinishedNote, unfinishedPart, type Unfinished } from './wrapUp.ts';

/** Finds @Name / @slug mentions (case-insensitive). Longest member name wins at each '@'. Ordered, de-duplicated.
 *  With `channel` (a person's message, not an agent's reply), "@channel" mentions every member. */
export function parseMentions(text: string, members: Agent[], channel = false): Agent[] {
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
    else if (!hit && channel && /^channel(?![\w-])/i.test(rest)) for (const a of members) if (!out.includes(a)) out.push(a);
  }
  return out;
}

/** A message the user wrote, or that the admin posted for them in a channel from its DM (post_message, kind 'relay'):
 *  agents read both as the user's. */
export const fromUser = (m: Message) => m.sender === 'user' || m.kind === 'relay';

/** The note the app posts when a turn is stopped (turns.ts). */
const STOP_NOTE = /^.+ was stopped\.$/;

/** A request the user sent while agents worked, until it is done (stage 52). `told`: the user knows it is queued, so the
 *  follow-up must do it; else the next Manager turn reads it like any message. `handed`: a Manager turn read it and
 *  assigned work since; the next one checks that it is done. `asked`: how many turns were told to assign it and didn't. */
interface QueuedAsk { text: string; told: boolean; handed: boolean; asked: number }

/** The user's messages that became a task of their own: not the Manager's to act on in this channel. */
const setAside = (messages: Message[]): string[] => messages.flatMap((m) => {
  const offer = taskOfferOf(m);
  return offer?.sourceMessageId && offer.status !== 'here' ? [offer.sourceMessageId, m.id] : [];
});

/** The messages an agent hasn't seen yet, as "[Name]: text" lines. Its own replies and system notes are skipped, except in
 *  a fresh session (`own`): that one never heard what the agent said, so its replies are there, marked as its own.
 *  `news` is false when there is nothing from anyone else to react to. `skip`: messages from others left out. */
export function buildCatchUp(
  messages: Message[], agent: Agent, members: Agent[], lastSeenId: string | null,
  userName: string, includeHeader: boolean, title: string, own = false, skip: ReadonlySet<string> = new Set(),
): { bundle: string; upTo: string | null; news: boolean } {
  const start = lastSeenId ? messages.findIndex((m) => m.id === lastSeenId) + 1 : 0;
  const fresh = messages.slice(start);
  const names = new Map(members.map((a) => [a.id, a.name]));
  // System notes are skipped, except what was stopped: the PM's wrap-up should know an agent didn't finish.
  // Its own relayed posts are the user's request, so the admin reads those too.
  const mine = (m: Message) => m.sender === 'agent' && m.agentId === agent.id && !fromUser(m);
  const shown = fresh.filter((m) => (m.sender !== 'system' || STOP_NOTE.test(m.text) || isDroppedNote(m.text)) && (mine(m) ? own : !skip.has(m.id)));
  const news = shown.some((m) => !mine(m));
  // A reply is stored when it ends but dated when it began. A fresh session reads them as the chat shows them, so its own
  // reply never seems to answer a message that came in while it was writing.
  const inOrder = own ? [...shown].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)) : shown;
  const lines = inOrder
    .map((m) => `[${fromUser(m) ? userName : m.sender === 'system' ? 'System' : mine(m) ? `${agent.name} (you)` : names.get(m.agentId ?? '') ?? 'Agent'}]: ${m.text}`);
  if (!lines.length) return { bundle: '', upTo: fresh.at(-1)?.id ?? lastSeenId, news };
  const header = includeHeader
    ? `(You are in the group chat #${title} with ${[userName, ...members.map((a) => a.name).sort()].join(', ')}. New messages since you last looked:)\n`
    : '';
  return { bundle: header + lines.join('\n'), upTo: fresh.at(-1)!.id, news };
}

/** A fresh DM session without a summary reads at most this many earlier messages. */
const DM_CATCH_UP_MAX = 60;

/** What a DM said while it was in other projects, for a session that is resumed back here: the messages from its first
 *  "Moved to …" note after `lastSeenId` (what this session saw last) up to the one being answered (`at`), as
 *  "[Name]: text" lines. Before that note it was still here, so this session has those already. Empty when it never
 *  left, or when `lastSeenId` is gone (history cleared). */
export function saidElsewhere(messages: Message[], at: number, lastSeenId: string | null, nameOf: (m: Message) => string): string {
  const seen = lastSeenId ? messages.findIndex((m) => m.id === lastSeenId) : -1;
  if (seen < 0) return '';
  const between = messages.slice(seen + 1, at < 0 ? messages.length : at);
  const left = between.findIndex((m) => movedTo(m) !== undefined);
  if (left < 0) return '';
  return between.slice(left).filter((m) => m.sender !== 'system' || movedTo(m) !== undefined).map((m) => `[${nameOf(m)}]: ${m.text}`).join('\n');
}

/** What the Manager is told while an onboarding card waits in its chat. `offered`: the agents the team card shows. */
function setupCardContext(step: string | null, offered: string[]): string {
  if (step === 'name') return 'The app is showing an optional name form. Answer the user’s message without asking for their name again.';
  if (step === 'work') {
    return 'The app is showing a card asking what the user mostly works on (Build websites or apps, Make presentation slides, Generate images and videos, I’ll decide later). It is still waiting. Answer the user’s message; don’t suggest a team in plain text or create agents yourself.';
  }
  if (step === 'team') {
    return `The app is showing a card that suggests adding these agents to the user’s team: ${offered.join(', ')}. It is still waiting. Answer the user’s message. To add them the user picks on the card or replies “add all” or “skip”, so don’t create these agents yourself.`;
  }
  return '';
}

/** A Discuss-mode round in progress. `speakers` speak in this order, once per round; `said` is true once someone in the
 *  round replied with more than PASS, `anySaid` once anyone did in the whole discussion. */
interface Discussion { id: number; speakers: string[]; round: number; rounds: number; said: boolean; anySaid: boolean }

/** Per-conversation bookkeeping. `chained` counts agent-triggered turns since the last user message;
 *  the "noted" flags make sure each cap posts one system note per user message; `gen` bumps on stop so queued waves skip;
 *  `ran` holds the agents (other than the orchestrator) that replied since the last user message; `stopped` the agents
 *  the user stopped in this round, which nothing but a new user message starts again; `discussion` the running
 *  discussion, if any. */
interface ConvState {
  chained: number; capNoted: boolean; costNoted: boolean; gen: number; ran: Set<string>; stopped: Set<string>;
  /** Agents on vacation already named in a note this round. */
  awayNoted: Set<string>;
  discussion: Discussion | null;
  /** How file edits are handled this round, after the user approved a plan (stage 40); null otherwise. */
  edits: EditsMode | null;
  /** For the orchestrator's wrap-up (stage 57). `led`: it assigned work; `untold`: an agent did real work, or ran into
   *  trouble, and the user hasn't been told; `wrapAsked`: it was asked for the wrap-up; `unfinished`: the agents whose
   *  part isn't done; `turned`: the agents that had a turn. */
  led: boolean; untold: boolean; wrapAsked: boolean; unfinished: Map<string, Unfinished>; turned: Set<string>;
  /** Mentions between agents that started nobody because the Manager's follow-up was queued ("writer>mentioned" -> note),
   *  until the Manager's next turn is told about them. */
  skipped: Map<string, string>;
  /** What the user asked while agents worked, by message id, and the messages the Manager answered on the spot. */
  queue: Map<string, QueuedAsk>; answered: Set<string>;
}

const freshWrapUp = () => ({ led: false, untold: false, wrapAsked: false, unfinished: new Map<string, Unfinished>(), turned: new Set<string>(), skipped: new Map<string, string>() });

/** Tags a wave of agents another agent handed work to, which runs before the orchestrator's queued follow-up. */
const HANDOVER = 'handover';

/** Called when a conversation's queue drains, with the agents (not the orchestrator) that replied in that round. */
export type IdleListener = (conversationId: string, ran: string[]) => void;
/** Called after each orchestrator reply, with what it parsed to. */
export type PmReplyListener = (conversationId: string, parsed: ParsedReply, followingAssignment?: boolean) => void;

/** A queued wave as the UI sees it. `skip` holds agents the user stopped before the wave ran: their jobs are dropped.
 *  `tag` marks a discussion's speaker waves, so a speaker can tell whether it was the last one of its round, and a
 *  hand-over (HANDOVER). */
interface Wave { id: number; agentIds: string[]; skip: Set<string>; tag?: string }

/** What a PM turn is for: routing work (Build mode), picking a discussion's speakers in a task channel nobody has
 *  joined yet, summing up a finished discussion, or the wrap-up it left out after agents did work. */
type PmPurpose = 'route' | 'pick' | 'wrapup' | 'report';

/** A speaker's turn in a discussion: where it is, who speaks after it, and a callback for a reply that isn't PASS. */
interface SpeakerTurn { round: number; rounds: number; next: string[]; onSaid: () => void }

/** One agent turn inside a wave. `run` resolves to the agents its reply @mentioned, which form the next wave. */
interface Job { agentId: string; fromAgentId?: string | null; task?: string; run: () => Promise<Agent[]> }


/** Routes messages. Direct chats get one turn per user message. Group chats run work in *waves*: every agent a message
 *  (or a PM round) dispatches runs at the same time; the mentions found in their replies become the next wave, which
 *  starts once the whole current wave has finished. Bounded by the loop and cost caps. That is Build mode; in Discuss
 *  mode each speaker is a wave of its own, so agents speak one at a time and each reads the replies before its turn. */
export class Orchestrator {
  private queues = new Map<string, Promise<void>>();
  private pending = new Map<string, number>();
  private states = new Map<string, ConvState>();
  /** Waves queued behind the running one, per conversation, so the UI can show "Next: …". */
  private waiting = new Map<string, Wave[]>();
  private waveIds = 0;
  /** Jobs running now: per agent, how many in each conversation, and the scope they run in (null until it is known). A job
   *  is the whole thing (prompt, turn, bookkeeping and a rolling summary after it), so an agent between two of those still
   *  counts as working. */
  private jobs = new Map<string, Map<string, { n: number; scope: string | null }>>();
  /** Agents that may not start a job now (an engine switch is under way), by how many ask for it. */
  private holds = new Map<string, number>();
  /** Everyone waiting in `until`, told to look again. */
  private wakers = new Set<() => void>();
  private discussionIds = 0;
  private idleListeners: IdleListener[] = [];
  private pmReplyListeners: PmReplyListener[] = [];
  constructor(private readonly deps: { db: Db; bus: EventBus; turns: TurnCoordinator; userName?: string }) {}

  /** The user's display name (the turn coordinator's, i.e. the profile's), read per turn so a rename applies to the next bundle. */
  private get userName(): string {
    return this.deps.userName ?? this.deps.turns.userName();
  }

  onIdle(fn: IdleListener): void { this.idleListeners.push(fn); }
  onPmReply(fn: PmReplyListener): void { this.pmReplyListeners.push(fn); }
  /** Extra instructions for the PM's turns in a channel ('' for none): a lane's items and how it reports (laneRun.ts). */
  private pmNotes: ((conversationId: string) => Promise<string>)[] = [];
  addPmNote(fn: (conversationId: string) => Promise<string>): void { this.pmNotes.push(fn); }
  /** A TODO run (stage 54, todoRun.ts): true when no turn may start here any more (stopped, or its cost limit). */
  runGate: ((conversationId: string) => Promise<boolean>) | null = null;
  /** True while a TODO run has no lanes yet: the Manager's assignments start nobody. */
  holdAssignments: ((conversationId: string) => Promise<boolean>) | null = null;

  /** A fresh round: caps and the "who replied" set start over. */
  private resetRound(conversationId: string): ConvState {
    const st = this.state(conversationId);
    st.chained = 0; st.capNoted = false; st.costNoted = false; st.ran = new Set(); st.stopped = new Set(); st.awayNoted = new Set();
    st.edits = null;
    // A message sent while agents still work doesn't make their work unsaid.
    if (this.isActive(conversationId)) { st.wrapAsked = false; return st; }
    // "Never mind" after a failure finishes nothing: what was left stays, until someone takes the work on.
    const left = [...st.unfinished].map(([id, part]): [string, Unfinished] => [id, { ...part, earlier: true }]);
    Object.assign(st, freshWrapUp(), { unfinished: new Map(left) });
    return st;
  }

  /** What isn't done in the round that just ended: agents that failed, were stopped or never got their turn, or a review
   *  that didn't pass (stage 57). Null when everything assigned finished. */
  unfinished(conversationId: string): Unfinished | null {
    const parts = [...this.state(conversationId).unfinished.values()];
    return parts.find((p) => p.outcome === 'failed') ?? parts[0] ?? null;
  }

  /** The orchestrator assigned work in a work channel, and the user hasn't heard how it ended. A lane run reports by itself. */
  private async owesWrapUp(conversationId: string, st: ConvState): Promise<boolean> {
    if (!st.led || !st.untold || st.wrapAsked) return false;
    const conv = await this.deps.db.getConversation(conversationId);
    return !!conv?.orchestratorId && !isProjectPlanningChannel(conv) && !await this.inLaneRun(conversationId);
  }

  private async inLaneRun(conversationId: string): Promise<boolean> {
    const { state, plan } = await this.deps.db.getLaneData(conversationId);
    return plan ? (plan as { phase?: string }).phase !== 'reported' : !!state;
  }

  /** The user approved a plan and the round that carries it out has been queued: its turns handle file edits this way. */
  setRoundEdits(conversationId: string, edits: EditsMode): void {
    this.state(conversationId).edits = edits;
  }

  /** Plan mode in a channel: the admin plans alone (read-only, on Opus) and assigns nobody. */
  private planJob(conversationId: string, pmId: string): Job {
    return { agentId: pmId, run: () => this.runCatchUp(conversationId, pmId, false, undefined, true) };
  }

  /** A task brief the app posted for the user: the orchestrator always handles it, even if the text has an @Name. */
  handleTaskBrief(conv: ConversationWithMembers): void {
    this.resetRound(conv.id);
    const pm = conv.members.find((a) => a.id === conv.orchestratorId);
    this.deps.bus.teams.begin(conv.id, pm?.id ?? null);
    if (pm) this.enqueueWave(conv.id, [conv.mode === 'plan' ? this.planJob(conv.id, pm.id) : this.pmJob(conv.id, pm.id, false)]);
  }

  /** Queues the first wave synchronously (so isActive() is true on return); the turns themselves run later. */
  handleUserMessage(conv: ConversationWithMembers, message: Message): void {
    this.resetRound(conv.id);
    if (conv.kind === 'direct') {
      const agent = conv.members[0];
      if (agent) this.enqueueWave(conv.id, [{ agentId: agent.id, run: () => this.runDirect(conv.id, agent.id, message, conv.mode === 'plan') }]);
      return;
    }
    const planning = isProjectPlanningChannel(conv);
    if (planning && message.blocks.some((block) => block.type === 'team_decision')) {
      const pm = conv.members.find((agent) => agent.id === conv.orchestratorId);
      if (pm) {
        this.deps.bus.teams.begin(conv.id, pm.id);
        this.enqueueWave(conv.id, [this.pmJob(conv.id, pm.id, false)]);
        return;
      }
    }
    // Every planning channel is Manager-led (an @mention still goes to the agent mentioned), however many members it has.
    const managerLedPlanning = planning;
    const mode = effectiveMode(conv);
    if (mode === 'discuss' && !managerLedPlanning) {
      if (!this.state(conv.id).discussion) this.deps.bus.teams.begin(conv.id, conv.orchestratorId ?? null);
      this.discuss(conv, message);
      return;
    }
    this.deps.bus.teams.begin(conv.id, conv.orchestratorId ?? null);
    const pm = conv.members.find((a) => a.id === conv.orchestratorId) ?? null;
    // Plan mode: the admin plans, even when the message mentions agents (they carry the plan out once it's approved).
    if (mode === 'plan') {
      if (pm) this.enqueueWave(conv.id, [this.planJob(conv.id, pm.id)]);
      else void this.note(conv.id, 'This channel has no admin to plan with. Switch to Build mode.').catch(() => {});
      return;
    }
    const mentioned = parseMentions(message.text, conv.members, true);
    // Mentions win; the admin stays out of it unless it was mentioned itself, in which case it orchestrates.
    if (pm && mentioned.every((a) => a.id === pm.id)) this.askPm(conv, pm, message);
    else if (mentioned.length) {
      // In a work channel an agent suggests unrelated work as a task of its own (stage 52), unless the app or the user
      // gave it this work in so many words.
      const given = !conv.taskId || message.kind === 'task' || message.blocks.some((b) => b.type === 'task_here');
      this.enqueueWave(conv.id, mentioned.map((a) => this.jobFor(conv.id, a.id, false, conv.orchestratorId, undefined, null, given ? undefined : message.id)));
    }
    else void this.note(conv.id, 'This channel has no admin to hand the message to. Mention an agent with @.').catch(() => {});
  }

  /** A message for the orchestrator in Build mode. While agents work in a work channel it answers right away, beside them
   *  (stage 52), and what it queued is done in its follow-up, or in the turn queued here for when there is none. */
  private askPm(conv: ConversationWithMembers, pm: Agent, message: Message): void {
    const queuedHere = message.blocks.some((b) => b.type === 'task_here');
    // A Manager turn under way is short, and the message is next in line behind it.
    const pmBusy = !!this.jobs.get(pm.id)?.has(conv.id) && !this.besides.has(conv.id);
    const beside = !queuedHere && !!conv.taskId && this.isActive(conv.id) && !pmBusy;
    if (!queuedHere && !beside) { this.enqueueWave(conv.id, [this.pmJob(conv.id, pm.id, false)]); return; }
    const st = this.state(conv.id);
    st.queue.set(message.id, { text: message.text, told: queuedHere, handed: false, asked: 0 });
    if (beside) this.answerBeside(conv.id, pm.id, message);
    this.enqueueWave(conv.id, [{
      agentId: pm.id,
      // Nothing left to do when the follow-up before it took the request on, or it was answered or got a card.
      run: async () => {
        await this.besidesDone(conv.id);
        return [...st.queue.values()].some((q) => !q.handed) || st.skipped.size ? this.runPm(conv.id, pm.id, false) : [];
      },
    }]);
  }

  /** The Manager's answers beside working agents, one after the other per conversation; its own turns wait for them. */
  private besides = new Map<string, Promise<void>>();
  private async besidesDone(conversationId: string): Promise<void> {
    for (let p = this.besides.get(conversationId); p; p = this.besides.get(conversationId)) await p;
  }

  private answerBeside(conversationId: string, pmId: string, message: Message): void {
    const st = this.state(conversationId);
    const gen = st.gen;
    const next: Promise<void> = (this.besides.get(conversationId) ?? Promise.resolve())
      .then(async () => {
        // On an engine switch it doesn't wait: the turn queued for the message does.
        if (st.gen !== gen || this.holds.has(pmId)) return;
        await this.runJob(conversationId, { agentId: pmId, run: () => this.runBeside(conversationId, pmId, message) }, () => st.gen !== gen);
      })
      .catch((err: unknown) => console.error(`answer in ${conversationId} failed:`, err))
      .finally(() => { if (this.besides.get(conversationId) === next) this.besides.delete(conversationId); });
    this.besides.set(conversationId, next);
  }

  /** One short turn without tools that only talks (beside.ts): the request is queued, gets a card, or is answered. When it
   *  fails, or nobody works any more, the message stays for the Manager's next turn. */
  private async runBeside(conversationId: string, pmId: string, message: Message): Promise<Agent[]> {
    const { db, turns } = this.deps;
    const st = this.state(conversationId);
    const gen = st.gen;
    const conv = await db.getConversation(conversationId);
    const pm = conv?.members.find((a) => a.id === pmId);
    const queued = st.queue.get(message.id);
    if (!conv || !pm || !queued || await this.inLaneRun(conversationId) || await this.costCapped(conv, st)) return [];
    const scope = await this.ranIn(conv, pmId);
    const { session } = await this.sessionFor(conversationId, pm, scope);
    const messages = await db.listMessages(conversationId);
    const summary = await db.summaries.get(conversationId);
    const handover = await db.handovers.get(conversationId, pmId);
    const task = messages.find((m) => m.kind === 'task');
    // Read last, so nobody has finished in between.
    const others = new Set([...this.jobs].flatMap(([id, at]) => (at.has(conversationId) ? [id] : [])).concat((this.waiting.get(conversationId) ?? []).flatMap((w) => w.agentIds)));
    const working = conv.members.filter((a) => a.id !== pmId && others.has(a.id)).map((a) => a.name);
    if (!working.length || st.gen !== gen) return [];
    const build = (resumed: boolean) => {
      const fresh = resumed ? null : this.freshStart(summary, handover, messages, this.namer(conv.members));
      const since = fresh ? messages[fresh.from - 1]?.id ?? null : session?.lastSeenMessageId ?? null;
      // What it answered before isn't answered again.
      const told = [...st.queue].flatMap(([id, q]) => (q.told ? [id] : []));
      const skip = new Set([...setAside(messages), ...st.answered, ...told, message.id]);
      const { bundle } = buildCatchUp(messages, pm, conv.members, since, this.userName, false, conv.title, !resumed, skip);
      return buildBesidePrompt({
        title: conv.title, userName: this.userName, working, task: (task?.text ?? '').slice(0, 600),
        earlier: [fresh?.context, bundle].filter(Boolean).join('\n\n'), message: message.text,
      });
    };
    let read: ReturnType<typeof parseBeside> = null;
    const result = await turns.startTurn(conversationId, pmId, build(!!session), {
      scope, noTools: true, beside: true, freshPrompt: () => build(false), taskOffers: { sourceMessageId: message.id },
      finalize: (r) => {
        read = parseBeside(r.text, conv.members, pm);
        return !read ? 'drop' : read.outcome === 'offered' ? null : { kind: 'chat', text: read.text };
      },
    }).done;
    // How far the Manager has read stays as it was, so the follow-up gets the message again with everything else.
    const outcome = (read as ReturnType<typeof parseBeside>)?.outcome;
    if (!outcome || !result || result.error || result.apiError || result.stopped || st.gen !== gen) return [];
    if (outcome === 'queued') { queued.told = true; return []; }
    st.queue.delete(message.id);
    if (outcome === 'answered') st.answered.add(message.id);
    return [];
  }

  /** A message in Discuss mode. While a discussion runs, a new message joins it: the speakers still to come read it on
   *  their turn. Otherwise the @mentioned agents speak, in the order mentioned, or else every member but the PM. In a
   *  task channel where only the PM is a member, the PM first picks who takes part. In an HQ channel with only the PM,
   *  the PM replies directly. */
  private discuss(conv: ConversationWithMembers, message: Message): void {
    const st = this.state(conv.id);
    if (st.discussion) return;
    this.resetRound(conv.id);
    const mentioned = parseMentions(message.text, conv.members, true);
    const speakers = mentioned.length ? mentioned : conv.members.filter((a) => a.id !== conv.orchestratorId && !onVacation(a));
    if (speakers.length) { this.startRounds(conv, speakers.map((a) => a.id)); return; }
    const pm = conv.members.find((a) => a.id === conv.orchestratorId);
    if (!pm) return;
    if (!conv.taskId) {
      if (!conv.workspaceId && conv.members.length === 1 && !onVacation(pm)) {
        this.enqueueWave(conv.id, [{ agentId: pm.id, run: () => this.runDirect(conv.id, pm.id, message) }]);
      }
      return;
    }
    // A placeholder until the PM has picked, so a second message meanwhile doesn't start another discussion.
    st.discussion = { id: ++this.discussionIds, speakers: [], round: 0, rounds: conv.discussRounds, said: false, anySaid: false };
    this.enqueueWave(conv.id, [this.pmJob(conv.id, pm.id, false, 'pick')]);
  }

  /** Starts round 1 with these speakers. */
  private startRounds(conv: ConversationWithMembers, speakers: string[]): void {
    const st = this.state(conv.id);
    st.discussion = { id: ++this.discussionIds, speakers, round: 1, rounds: conv.discussRounds, said: false, anySaid: false };
    this.enqueueRound(conv);
  }

  /** Queues one wave per speaker still in the channel and not stopped. The speaker whose turn ends with no speaker wave
   *  of the discussion left in the queue closes the round (a stopped last speaker's wave is simply gone). */
  private enqueueRound(conv: ConversationWithMembers): void {
    const conversationId = conv.id;
    const st = this.state(conversationId);
    const d = st.discussion;
    if (!d) return;
    const names = new Map(conv.members.map((a) => [a.id, a.name]));
    const live = d.speakers.filter((id) => names.has(id) && !st.stopped.has(id));
    if (!live.length) { this.endDiscussion(conversationId, conv.orchestratorId); return; }
    const tag = `discussion-${d.id}`;
    live.forEach((agentId, i) => {
      const turn: SpeakerTurn = {
        round: d.round, rounds: d.rounds, next: live.slice(i + 1).map((id) => names.get(id)!),
        onSaid: () => { d.said = true; d.anySaid = true; },
      };
      this.enqueueWave(conversationId, [{
        agentId,
        run: async () => {
          await this.runCatchUp(conversationId, agentId, false, turn);
          if (st.discussion === d && !(this.waiting.get(conversationId) ?? []).some((w) => w.tag === tag)) await this.endRound(conversationId);
          return [];
        },
      }], tag);
    });
  }

  /** Another round if this one had something besides PASS and rounds are left; otherwise the discussion ends. */
  private async endRound(conversationId: string): Promise<void> {
    const d = this.state(conversationId).discussion;
    const conv = await this.deps.db.getConversation(conversationId);
    if (!d || !conv) return;
    if (d.said && d.round < d.rounds) { d.round += 1; d.said = false; this.enqueueRound(conv); return; }
    this.endDiscussion(conversationId, conv.orchestratorId);
  }

  /** The PM, if the channel has one, sums up, unless every turn was PASS. */
  private endDiscussion(conversationId: string, pmId: string | null): void {
    const st = this.state(conversationId);
    const anySaid = st.discussion?.anySaid ?? false;
    st.discussion = null;
    if (pmId && anySaid) this.enqueueWave(conversationId, [this.pmJob(conversationId, pmId, false, 'wrapup')]);
  }

  /** Asks an agent to tidy its memory, as a turn in its DM (queued behind anything running there). The reply says what
   *  it changed. Throws when the agent has no DM or can't write its notes. */
  async tidyMemory(agentId: string): Promise<void> {
    const { db } = this.deps;
    const agent = db.getAgent(agentId);
    const dm = (await db.conversationsForAgent(agentId)).find((c) => c.kind === 'direct' && c.members[0]?.id === agentId);
    if (!agent || !dm) throw new Error('this agent has no direct chat');
    if (runsReadOnly(agent)) throw new Error('this agent runs read-only and cannot change its notes');
    if (agent.engine === 'minds') throw new Error('a Mind keeps its own memory on HelloMinds');
    if (onVacation(agent)) throw new Error(`${agent.name} is on vacation; set their status back to At work first`);
    await this.note(dm.id, `Asked ${agent.name} to tidy its memory.`);
    const status = memoryStatus(agentMemory(this.deps.turns.agentMemoryDir(agentId)));
    const prompt = buildTidyPrompt(status);
    this.enqueueWave(dm.id, [{
      agentId,
      run: async () => {
        const scope = await this.ranIn(dm, agentId);
        await this.deps.turns.startTurn(dm.id, agentId, prompt, { usageKind: 'tidy', scope }).done;
        const last = (await db.listMessages(dm.id, { last: 1 })).at(-1);
        await db.upsertSession({ conversationId: dm.id, agentId, workspaceId: scope, lastSeenMessageId: last?.id ?? null });
        return [];
      },
    }]);
  }

  /** The conversations where the agent is working now (replying, not just queued). */
  workingIn(agentId: string): string[] {
    return [...this.jobs.get(agentId)?.keys() ?? []];
  }

  /** The scope the agent's work in a conversation runs in: null while it isn't known yet, undefined when it isn't working
   *  there. */
  scopeOf(agentId: string, conversationId: string): string | null | undefined {
    return this.jobs.get(agentId)?.get(conversationId)?.scope;
  }

  /** The scope for a job that starts now. It holds for the whole job, also when another workspace is selected meanwhile. */
  private async ranIn(conv: ConversationWithMembers, agentId: string): Promise<string> {
    const scope = await this.deps.turns.workspaces.scopeFor(conv);
    const job = this.jobs.get(agentId)?.get(conv.id);
    if (job) { job.scope = scope; this.wake(); }
    return scope;
  }

  /** Keeps the agent from starting anything new; what it is doing carries on, and its queued work waits. Returns the
   *  release. */
  hold(agentId: string): () => void {
    this.holds.set(agentId, (this.holds.get(agentId) ?? 0) + 1);
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      const left = this.holds.get(agentId)! - 1;
      if (left) this.holds.set(agentId, left); else this.holds.delete(agentId);
      this.wake();
    };
  }

  /** Resolves once `done()` is true. It is checked again whenever a job ends, a hold is released, work is stopped, or
   *  `wake()` is called. */
  async until(done: () => boolean): Promise<void> {
    while (!done()) await new Promise<void>((resolve) => this.wakers.add(resolve));
  }

  wake(): void {
    const all = [...this.wakers];
    this.wakers.clear();
    for (const fn of all) fn();
  }

  /** Runs one job once its agent may start; dropped if it was stopped (or left on vacation) while it waited. */
  private async runJob(conversationId: string, job: Job, dropped: () => boolean): Promise<Agent[]> {
    const { agentId } = job;
    if (this.holds.has(agentId)) {
      await this.until(() => !this.holds.has(agentId) || dropped());
      if (dropped() || onVacation(this.deps.db.getAgent(agentId))) return [];
    }
    const mine = this.jobs.get(agentId) ?? new Map<string, { n: number; scope: string | null }>();
    this.jobs.set(agentId, mine);
    const here = mine.get(conversationId) ?? { n: 0, scope: null };
    mine.set(conversationId, here);
    here.n += 1;
    try { return await job.run(); } finally {
      here.n -= 1;
      if (!here.n) mine.delete(conversationId);
      if (!mine.size) this.jobs.delete(agentId);
      this.wake();
    }
  }

  /** True while the conversation has queued or running work. */
  isActive(conversationId: string): boolean {
    return (this.pending.get(conversationId) ?? 0) > 0;
  }

  /** True while any conversation has queued or running work. */
  anyActive(): boolean {
    return [...this.pending.values()].some((n) => n > 0);
  }

  /** Stop: queued waves are abandoned, every running turn is aborted (pending approvals denied), replies stop chaining. */
  stop(conversationId: string): void {
    const st = this.state(conversationId);
    st.gen += 1;
    st.discussion = null;
    // What was still queued goes too, and the user is told.
    const dropped = [...st.queue.values()].filter((q) => !q.handed).map((q) => q.text);
    st.queue.clear();
    if (dropped.length) void this.note(conversationId, droppedNote(dropped)).catch(() => {});
    if (this.waiting.get(conversationId)?.length) this.setWaiting(conversationId, []);
    this.deps.bus.teams.stop(conversationId);
    this.deps.turns.stop(conversationId);
    this.wake();
  }

  /** Stops one agent in a channel: its running turn is aborted (only its approvals denied) and it is taken out of every
   *  queued wave; a wave left empty is dropped. Everyone else carries on, including later steps and the PM's
   *  follow-up. Stopping the orchestrator, or the agent of a DM, stops everything, since nobody would wrap up. */
  async stopAgent(conversationId: string, agentId: string): Promise<void> {
    const conv = await this.deps.db.getConversation(conversationId);
    if (!conv || conv.kind === 'direct' || conv.orchestratorId === agentId) { this.stop(conversationId); return; }
    // For the rest of this round no @mention or PM assignment starts it again; the user's next message can.
    const st = this.state(conversationId);
    st.stopped.add(agentId);
    this.deps.bus.teams.stop(conversationId, agentId);
    const list = this.waiting.get(conversationId) ?? [];
    if (list.some((w) => w.agentIds.includes(agentId)) || this.deps.turns.isAgentBusyIn(conversationId, agentId)) {
      st.unfinished.set(agentId, STOPPED);
      st.untold = true;
    }
    if (list.some((w) => w.agentIds.includes(agentId))) {
      for (const w of list) {
        if (!w.agentIds.includes(agentId)) continue;
        w.skip.add(agentId);
        w.agentIds = w.agentIds.filter((id) => id !== agentId);
      }
      this.setWaiting(conversationId, list.filter((w) => w.agentIds.length));
      // Same note as a stopped turn, so the PM's follow-up knows the step was dropped on purpose (buildCatchUp).
      if (!this.deps.turns.isAgentBusyIn(conversationId, agentId)) {
        await this.note(conversationId, `${this.deps.db.getAgent(agentId)?.name ?? 'Agent'} was stopped.`);
      }
    }
    this.deps.turns.stopAgent(conversationId, agentId);
    this.wake();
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
    if (!st) {
      st = { chained: 0, capNoted: false, costNoted: false, gen: 0, ran: new Set(), stopped: new Set(), awayNoted: new Set(), discussion: null, edits: null, ...freshWrapUp(), queue: new Map(), answered: new Set() };
      this.states.set(conversationId, st);
    }
    return st;
  }

  /** The orchestrator is asked to route; anyone else just catches up. */
  private jobFor(conversationId: string, agentId: string, chained: boolean, orchestratorId: string | null | undefined, task?: string, fromAgentId: string | null = null, askedId?: string): Job {
    if (orchestratorId === agentId) return { ...this.pmJob(conversationId, agentId, chained), fromAgentId, task };
    return { agentId, fromAgentId, task, run: () => this.runCatchUp(conversationId, agentId, chained, undefined, false, task, askedId) };
  }

  private pmJob(conversationId: string, pmId: string, chained: boolean, purpose: PmPurpose = 'route', followingAssignment = false): Job {
    return { agentId: pmId, run: () => this.runPm(conversationId, pmId, chained, purpose, followingAssignment) };
  }

  /** Runs the jobs together after the previous wave, then queues the mentions they produced as the next (chained) wave. */
  private enqueueWave(conversationId: string, all: Job[], tag?: string): void {
    const st = this.state(conversationId);
    // An agent on vacation takes no turns: its job is dropped, with one note per round saying so.
    for (const j of all) {
      const agent = this.deps.db.getAgent(j.agentId);
      if (!onVacation(agent) || st.awayNoted.has(j.agentId)) continue;
      st.awayNoted.add(j.agentId);
      void this.note(conversationId, `${agent!.name} is on vacation 🌴 and won't reply. Set their status back to At work to continue.`).catch(() => {});
    }
    const jobs = all.filter((j) => !st.stopped.has(j.agentId) && !onVacation(this.deps.db.getAgent(j.agentId)));
    if (!jobs.length) return;
    const gen = st.gen;
    this.pending.set(conversationId, (this.pending.get(conversationId) ?? 0) + 1);
    const wave: Wave = { id: ++this.waveIds, agentIds: [...new Set(jobs.map((j) => j.agentId))], skip: new Set(), tag };
    const jobId = (job: Job) => `${wave.id}:${job.agentId}`;
    const previous = (this.waiting.get(conversationId) ?? []).at(-1);
    this.deps.bus.teams.schedule(conversationId, jobs.map((job) => ({
      id: jobId(job), agentId: job.agentId, fromAgentId: job.fromAgentId ?? null, task: job.task,
      waitingFor: previous?.agentIds.filter((id) => id !== job.agentId) ?? [], phase: 'queued',
    })));
    this.setWaiting(conversationId, [...(this.waiting.get(conversationId) ?? []), wave]);
    const prev = this.queues.get(conversationId) ?? Promise.resolve();
    const next = prev
      .then(async () => {
        // Work for agents that are switching engines stays queued ("Next: …", and Stop can drop it) until one is ready.
        const ready = () => st.gen !== gen || !wave.agentIds.length || wave.agentIds.some((id) => !this.holds.has(id));
        if (!ready()) await this.until(ready);
        const list = this.waiting.get(conversationId) ?? [];
        if (list.some((w) => w.id === wave.id)) this.setWaiting(conversationId, list.filter((w) => w.id !== wave.id));
        if (st.gen !== gen) return;
        const live = jobs.filter((job) => !wave.skip.has(job.agentId));
        const results = await Promise.all(live.map(async (job) => {
          this.deps.bus.teams.activate(conversationId, job.agentId, jobId(job));
          try {
            return await this.runJob(conversationId, job, () => st.gen !== gen || st.stopped.has(job.agentId));
          } catch (error) {
            console.error(`turn in ${conversationId} failed:`, error);
            return [];
          } finally {
            this.deps.bus.teams.deactivate(conversationId, job.agentId, jobId(job));
            this.deps.bus.teams.settleWithoutTurn(conversationId, jobId(job));
          }
        }));
        if (st.gen !== gen) return;
        const seen = new Set<string>();
        // A reply that @mentions the orchestrator while its follow-up turn is already queued doesn't get an extra
        // PM turn: the follow-up reads that reply anyway.
        const orchestratorId = (await this.deps.db.getConversation(conversationId))?.orchestratorId;
        const queued = new Set((this.waiting.get(conversationId) ?? []).flatMap((w) => w.agentIds));
        const pmQueued = !!orchestratorId && queued.has(orchestratorId);
        // With that follow-up queued, a mention starts only an agent that couldn't have read it: one with no turn yet, or
        // one that worked beside the assigned agent that wrote it. Anyone else it names ("as @Dana said") is the PM's to
        // send on, so no agent starts again after the wrap-up (stage 57).
        const handedTo = (a: Agent, from: Job) => !queued.has(a.id)
          && (!st.turned.has(a.id) || (!!from.task && live.some((job) => job.agentId === a.id)));
        const follow = results.flatMap((agents, i) => agents
          .filter((a) => {
            if (!pmQueued || handedTo(a, live[i])) return !seen.has(a.id) && seen.add(a.id);
            // Nobody starts it, and the Manager is told, so it doesn't say the request is under way.
            const from = this.deps.db.getAgent(live[i].agentId)?.name;
            if (a.id !== orchestratorId && a.id !== live[i].agentId && !queued.has(a.id) && from) {
              st.skipped.set(`${live[i].agentId}>${a.id}`, `${from} mentioned ${a.name}, and the app did not start ${a.name}. If ${from} asked ${a.name} for something that is still needed, assign ${a.name}; don't say it is under way.`);
            }
            return false;
          })
          .map((a) => this.jobFor(conversationId, a.id, true, orchestratorId, undefined, live[i].agentId)));
        this.enqueueWave(conversationId, follow, pmQueued ? HANDOVER : undefined);
        // The round ends here. If nobody told the user how the work went, the orchestrator is asked for it, once.
        if (this.pending.get(conversationId) === 1 && await this.owesWrapUp(conversationId, st) && st.gen === gen && orchestratorId) {
          st.wrapAsked = true;
          this.enqueueWave(conversationId, [this.pmJob(conversationId, orchestratorId, false, 'report', true)]);
        }
      })
      .catch((err: unknown) => console.error(`wave in ${conversationId} failed:`, err))
      .finally(() => {
        const left = (this.pending.get(conversationId) ?? 1) - 1;
        this.pending.set(conversationId, left);
        if (left === 0) {
          st.discussion = null; // a discussion always has a wave queued until it ends; this only clears one cut short
          const ran = [...st.ran];
          for (const fn of this.idleListeners) {
            try { fn(conversationId, ran); } catch (err) { console.error(`idle listener for ${conversationId} failed:`, err); }
          }
        }
      });
    this.queues.set(conversationId, next);
  }

  private async note(conversationId: string, text: string): Promise<void> {
    const message = await this.deps.db.insertMessage({ conversationId, sender: 'system', text });
    this.deps.bus.emit({ type: 'message.created', message });
  }

  /** True when the conversation's spend has reached its cap; posts one note per user message. */
  private async costCapped(conv: ConversationWithMembers, st: ConvState): Promise<boolean> {
    if (await this.runGate?.(conv.id)) return true;
    if (conv.maxCostUsd == null) return false;
    const spent = await this.deps.db.conversationCost(conv.id);
    if (spent < conv.maxCostUsd) return false;
    if (!st.costNoted) {
      st.costNoted = true;
      await this.note(conv.id, `Cost cap of $${conv.maxCostUsd.toFixed(2)} reached ($${spent.toFixed(2)} spent). Raise the cap in Details to continue.`);
      this.deps.bus.emit({ type: 'cost.capped', conversationId: conv.id, capUsd: conv.maxCostUsd, spentUsd: spent });
    }
    return true;
  }

  /** True (after posting one note per user message) when chained turns have hit the conversation's cap. */
  private async capReached(conv: ConversationWithMembers, st: ConvState): Promise<boolean> {
    if (st.chained < conv.maxAgentTurns) return false;
    if (!st.capNoted) {
      st.capNoted = true;
      await this.note(conv.id, `Agent-to-agent replies paused after ${conv.maxAgentTurns} turn${conv.maxAgentTurns === 1 ? '' : 's'}. Send a message to continue.`);
    }
    return true;
  }

  /** A DM turn. One session per project the DM has been in (stage 47): the first turn in a project gets the earlier
   *  transcript as a catch-up bundle (both sides, since that session never saw any of it), or the summary and the last
   *  few messages when there is one. Coming back to a project resumes its session, plus what was said in the others
   *  since. "Moved to …" notes are part of both, so the agent knows where it is. Otherwise each turn is the user's text. */
  private async runDirect(conversationId: string, agentId: string, asked: Message, plan = false): Promise<Agent[]> {
    const { db, turns } = this.deps;
    const conv = await db.getConversation(conversationId);
    const agent = conv?.members.find((a) => a.id === agentId);
    if (!conv || !agent || await this.costCapped(conv, this.state(conversationId))) return [];
    // The app's own onboarding messages never reach a resumed session, so say which card is waiting.
    const setupStep = conv.kind === 'direct' && agent.admin ? await db.getSetting('guided_setup_step') : null;
    const alternatives = agent.admin ? readyAlternativeProviders(agent.engine) : [];
    const setupContext = [
      setupCardContext(setupStep, setupStep === 'team' ? await offeredNames(db, conversationId) : []),
      alternatives.length ? `Other ready providers: ${alternatives.join(', ')}. If the user asks about providers or choosing a new agent, you can mention these options.` : '',
    ].filter(Boolean).join(' ');
    const text = setupContext ? `(${setupContext})\n\n${asked.text}` : asked.text;
    const scope = await this.ranIn(conv, agentId);
    const { session } = await this.sessionFor(conversationId, agent, scope);
    const messages = await db.listMessages(conversationId);
    const summary = await db.summaries.get(conversationId);
    const handover = await db.handovers.get(conversationId, agentId);
    const last = messages.at(-1) ?? null;
    const nameOf = (m: Message) => (m.sender === 'user' ? this.userName : m.sender === 'system' ? 'System' : agent.name);
    // The message this turn answers is the prompt itself, and the ones the user sent after it get their own turn. They
    // may not be the last: a reply to an earlier message can come after them.
    const at = messages.findIndex((m) => m.id === asked.id);
    const said = (m: Message) => m.sender !== 'system' || movedTo(m) !== undefined || !!taskReportOf(m);
    const build = (resumed: boolean) => {
      if (resumed) {
        // Tasks started from this chat ran in channels this session never read.
        const tasks = taskNews(messages, session?.lastSeenMessageId ?? null);
        const news = tasks ? `(About the tasks suggested in this chat:)\n${tasks}\n\n` : '';
        const away = saidElsewhere(messages, at, session?.lastSeenMessageId ?? null, nameOf);
        if (away) return `${news}(While this chat was in another project, it went on:)\n${away}\n\n(Now:)\n${text}`;
        return news ? `${news}(Now:)\n${text}` : text;
      }
      const past = (m: Message, i: number) => said(m) && (at < 0 || i < at || (i > at && m.sender !== 'user'));
      // With a summary, a fresh session gets it plus the last few messages instead of the whole transcript.
      const { from, context } = this.freshStart(summary, handover, messages, nameOf, past);
      const earlier = messages.filter((m, i) => i >= from && past(m, i));
      // Long without a summary yet (it moved between projects before any session got long): the last messages only.
      const cut = Math.max(0, earlier.length - DM_CATCH_UP_MAX);
      const lines = earlier.slice(cut).map((m) => `[${nameOf(m)}]: ${m.text}`);
      if (context) return `${context}\n\n${lines.length ? `(Since then:)\n${lines.join('\n')}\n\n` : ''}(Now:)\n${text}`;
      if (lines.length) return `(Earlier in this conversation, before this session started${cut ? `; the last ${lines.length} of ${earlier.length} messages` : ''}:)\n${lines.join('\n')}\n\n(Now:)\n${text}`;
      return text;
    };
    const { edits } = this.state(conversationId);
    // Work the user already asked for here ("Do it here", or a plan they approved) isn't suggested as a task again. The
    // Manager can't do a plan's work itself, so it still may.
    const doHere = asked.blocks.some((b) => b.type === 'task_here') || (!!edits && !agent.admin);
    const taskOffers = conv.kind === 'direct' && agent.engine !== 'minds' && !plan && !doHere ? { reminder: taskReminder(!!agent.admin) } : undefined;
    const result = await turns.startTurn(conversationId, agentId, build(!!session), { scope, freshPrompt: () => build(false), plan, edits, taskOffers }).done;
    await db.upsertSession({ conversationId, agentId, workspaceId: scope, lastSeenMessageId: last?.id ?? null });
    await this.maybeSummarize(conversationId, agentId, scope, result, !session, asked.id); // a later message has its own turn
    return [];
  }

  /** The PM reads what's new and answers in routing lines. Its assignments run together as the next wave, then the PM
   *  gets a follow-up turn. The first round after a user message is free; follow-up rounds count against the cap.
   *  For a discussion it instead picks the speakers ('pick': its "@Name:" lines, in order) or sums up ('wrapup'). */
  private async runPm(conversationId: string, pmId: string, chained: boolean, purpose: PmPurpose = 'route', followingAssignment = false): Promise<Agent[]> {
    const { db, turns } = this.deps;
    const st = this.state(conversationId);
    const gen = st.gen;
    await this.besidesDone(conversationId);
    const conv = await db.getConversation(conversationId);
    const pm = conv?.members.find((a) => a.id === pmId);
    if (!conv || !pm || st.gen !== gen) return [];
    // Work an agent handed on runs first, so this follow-up reads it too and wraps up once.
    if (followingAssignment && purpose === 'route' && (this.waiting.get(conversationId) ?? []).some((w) => w.tag === HANDOVER)) {
      this.enqueueWave(conversationId, [this.pmJob(conversationId, pmId, chained, purpose, followingAssignment)]);
      return [];
    }
    if (chained && await this.capReached(conv, st)) return [];
    if (await this.costCapped(conv, st)) return [];
    const scope = await this.ranIn(conv, pmId);
    const { session, seen } = await this.sessionFor(conversationId, pm, scope);
    const messages = await db.listMessages(conversationId);
    const summary = await db.summaries.get(conversationId);
    const handover = await db.handovers.get(conversationId, pmId);
    const latestUser = [...messages].reverse().find(fromUser);
    const staffedKickoff = latestUser?.blocks.some((block) => block.type === 'work_kickoff');
    // A branch opened from #general already has the team chosen for this work. Other task channels can recruit.
    // A wrap-up assigns nobody, so no line can parse as an assignment.
    // Agents on vacation aren't offered.
    const canRecruit = !!conv.taskId && !staffedKickoff;
    const pool = (purpose === 'wrapup' || purpose === 'report' ? [] : canRecruit ? db.listAgents() : conv.members).filter((a) => !onVacation(a));
    const inLanes = await this.inLaneRun(conversationId);
    // Agents that failed leave an error or nothing in the chat, so the PM is told, and of what the reply limit cut off. A stopped one has its own note there.
    const failed = unfinishedNote([...st.unfinished].filter(([, part]) => toldToManager(part) && !part.earlier).map(([id, part]) => ({ name: db.getAgent(id)?.name ?? 'Agent', part })));
    // Mentions the app left unanswered while this follow-up was queued: told once, then dropped.
    const skipped = purpose === 'route' ? [...st.skipped.values()] : [];
    // What the user asked while agents worked (stage 52): done now. A card's request is told with its brief.
    const asks = purpose === 'route' ? [...st.queue] : [];
    const askText = (id: string, q: QueuedAsk) => {
      const card = messages.find((m) => m.id === id)?.blocks.find((b) => b.type === 'task_here')?.sourceMessageId;
      const offer = card && taskOfferOf(messages.find((m) => m.id === card) ?? { blocks: [] });
      return offer ? `${offer.title}\n${offer.brief}` : q.text;
    };
    const toAssign = asks.some(([, q]) => q.told && !q.handed);
    const withSkipped = [
      failed, ...skipped.map((line) => `(From the app: ${line})`),
      ...asks.filter(([, q]) => q.told).map(([id, q]) => queuedNote(this.userName, askText(id, q), q.handed)),
    ].filter(Boolean).join('\n');
    const skip = new Set([...setAside(messages), ...st.answered]);
    const build = (resumed: boolean) => {
      const fresh = resumed ? null : this.freshStart(summary, handover, messages, this.namer(conv.members));
      const since = fresh ? messages[fresh.from - 1]?.id ?? null : session?.lastSeenMessageId ?? null;
      const caught = buildCatchUp(messages, pm, conv.members, since, this.userName, false, conv.title, !resumed, skip);
      const bundle = fresh?.context ? `${fresh.context}\n\n(New since then:)\n${caught.bundle}` : caught.bundle;
      const base = { title: conv.title, self: pm, userName: this.userName, bundle };
      // Tasks started from this channel ran in channels this session never read.
      const tasks = resumed ? taskNews(messages, session?.lastSeenMessageId ?? null) : '';
      const note = [withSkipped, tasks && `(About the tasks suggested in this channel:)\n${tasks}`].filter(Boolean).join('\n');
      const prompt = purpose === 'wrapup' ? buildWrapUpPrompt(base)
        : purpose === 'report' ? buildAskWrapUpPrompt({ ...base, note: failed })
        : purpose === 'pick' ? buildPickSpeakersPrompt({ ...base, members: pool })
        : buildOrchestratorPrompt({ ...base, members: pool, anyAgent: canRecruit, staffedTask: staffedKickoff, wrapsUp: !inLanes, note, suggestsTask: isProjectPlanningChannel(conv) });
      return { caught, prompt };
    };
    const { caught, prompt } = build(!!session);
    const news = toAssign || (caught.news && buildCatchUp(messages, pm, conv.members, seen, this.userName, false, conv.title, false, skip).news);
    if (!news && purpose !== 'report' && !(followingAssignment && failed)) { if (purpose === 'pick') st.discussion = null; return []; }
    const { upTo } = caught;
    if (purpose === 'route') st.skipped.clear();
    if (chained) st.chained += 1;
    const planning = isProjectPlanningChannel(conv);
    const team = planning ? currentTeamProposal(messages) : null;
    const teamContext = team && !team.opened
      ? team.decision?.agentIds.length
        ? `The user selected this team on the card: ${JSON.stringify(team.proposal.agents.filter(({ id }) => team.decision?.agentIds.includes(id)).map(({ name }) => name))}. The task you suggest starts with this team. If an agent is unavailable or the user wants a different team, show a revised card.`
        : team.decision ? 'The user skipped the team card. Continue the scope conversation. If they ask to start clear work, suggest the task without another team card.'
          : `A team card is waiting for the user to choose from ${JSON.stringify(team.proposal.agents.map(({ name }) => name))}. Do not repeat that roster in chat. Keep asking about unresolved scope, and wait for the team choice before suggesting the task. If the user asks to change the roster, show a revised team card.`
      : '';
    const planningInstructions = planning ? [
      `This is #${conv.title}, a project planning channel. Project files are read-only here. Start implementation in a separate branch channel.`,
      'If the user explicitly asks you to add an existing agent to this channel, call add_member directly. That invitation is separate from staffing new work.',
      'Answer ordinary questions and reviews here. A new project idea with real work to scope (such as “I want to build a website”) gets a selectable team card: use list_agents and then suggest_team with the smallest relevant group, chosen by their skills: available agents, plus the expert list_agents offers (new:<template id>) when nobody has a skill the work needs. Do not write out team suggestions in plain text or invite the suggested team into this channel.',
      'Use ASK for a focused follow-up whenever a scope decision would materially change what gets built. Continue scoping as the user answers. Choosing a team authorizes starting when the scope is clear, but never replaces an unresolved scope answer.',
      planningTaskRule,
      'Only to split a request into several channels, use open_suggested_work for each, which asks first. Give it a title too: a few readable words like a session name ("Launch page for Hello Minds"), not the channel name.',
      'For a follow-up to work with an existing channel, point the user there. Do not open another channel.',
      teamContext,
    ].join('\n') : '';
    const notes = (await Promise.all(this.pmNotes.map((fn) => fn(conversationId).catch(() => '')))).filter(Boolean);
    const staffing = staffedKickoff ? 'This work has already been staffed. Use the current members only. Do not invite more agents while handling this kickoff.' : '';
    const before = [planningInstructions, staffing, ...notes].filter(Boolean).join('\n\n');
    const withMain = (text: string) => before ? `${before}\n\n${text}` : text;
    const box: { parsed: ParsedReply | null } = { parsed: null };
    const workSourceId = planning ? [...messages].reverse().find((message) => message.sender === 'user')?.id : undefined;
    const pmResult = await turns.startTurn(conversationId, pmId, withMain(prompt), {
      scope, workSourceId, freshPrompt: () => withMain(build(false).prompt),
      ...(planning ? { taskOffers: {} } : {}),
      finalize: (r) => {
        // A suggested task starts nobody, whatever its brief says: the turn keeps the reply and makes it a card.
        const task = planning ? parseTaskBlock(r.text) : null;
        if (task) { box.parsed = { ...parseRoutingReply('', [], pm), say: task.prose }; return null; }
        box.parsed = parseRoutingReply(r.text, pool, pm);
        return shapeReply(box.parsed, r.text);
      },
    }).done;
    await db.upsertSession({ conversationId, agentId: pmId, workspaceId: scope, lastSeenMessageId: upTo });
    if (!box.parsed || pmResult?.apiError) st.wrapAsked = true; // its own turn failed: asking again wouldn't help
    else if (box.parsed.assignments.length) {
      // It handed work on, knowing what failed, so only how that goes counts. What the user stopped stays undone.
      st.led = true;
      for (const [id, part] of st.unfinished) if (part.outcome === 'failed' || part.earlier) st.unfinished.delete(id);
    } else if (shapeReply(box.parsed, pmResult?.text ?? '') !== 'drop') st.untold = false; // it told the user
    if (box.parsed && !pmResult?.apiError && st.gen === gen) for (const [id, q] of asks) {
      if (!q.told || q.handed) st.queue.delete(id);
      else if (box.parsed.assignments.length || box.parsed.ask) q.handed = true;
      else if (++q.asked > 1) st.queue.delete(id); // told twice, and it chose not to
    }
    await this.maybeSummarize(conversationId, pmId, scope, pmResult, !session, upTo);
    if (box.parsed) for (const fn of this.pmReplyListeners) {
      try { fn(conversationId, box.parsed, followingAssignment); } catch (err) { console.error(`PM reply listener for ${conversationId} failed:`, err); }
    }
    if (purpose === 'pick') {
      const picked = st.gen === gen ? box.parsed?.assignments.map((a) => a.agent) ?? [] : [];
      if (!picked.length) { if (st.gen === gen) st.discussion = null; return []; }
      const withPicked = await this.addAssignees(conversationId, pm, picked);
      if (withPicked) this.startRounds(withPicked, picked.map((a) => a.id));
      return [];
    }
    if (st.gen !== gen || !box.parsed?.assignments.length || await this.holdAssignments?.(conversationId)) return [];
    await this.addAssignees(conversationId, pm, box.parsed.assignments.map((a) => a.agent));
    // Each THEN-separated step is its own wave: agents within a step run together, steps run in order.
    for (const step of box.parsed.steps) this.enqueueWave(conversationId, step.map(({ agent, task }) => this.jobFor(conversationId, agent.id, chained, conv.orchestratorId, task, pmId)));
    this.enqueueWave(conversationId, [this.pmJob(conversationId, pmId, true, 'route', true)]);
    return [];
  }

  /** Adds assigned agents that aren't members yet, through the same checks as the add-member tool, with one note naming
   *  them. Returns the conversation as it is after (null when it is gone or refused them). */
  private async addAssignees(conversationId: string, pm: Agent, agents: Agent[]): Promise<ConversationWithMembers | null> {
    try { return await addChannelMembers(this.deps.db, this.deps.bus, conversationId, agents.map((a) => a.id), pm.name); }
    catch (err) { console.error(`staffing ${conversationId}:`, err); return null; }
  }

  /** "[Name]" for a channel message. */
  private namer(members: Agent[]): (m: Message) => string {
    const names = new Map(members.map((a) => [a.id, a.name]));
    return (m) => (fromUser(m) ? this.userName : names.get(m.agentId ?? '') ?? 'Agent');
  }

  /** The agent's session here, when its engine can resume it. Anything else starts fresh, and a fresh session has read
   *  nothing, whatever the agent had seen before it (`seen`: the last message, which only tells whether there is news). */
  private async sessionFor(conversationId: string, agent: Agent, scope: string): Promise<{ session: AgentSession | null; seen: string | null }> {
    const s = await this.deps.db.getSession(conversationId, agent.id, scope);
    return { session: s?.claudeSessionId && sessionEngine(s.claudeSessionId) === agent.engine ? s : null, seen: s?.lastSeenMessageId ?? null };
  }

  /** Where a fresh session starts reading: after what the agent's handover from another engine covers, or the
   *  conversation's summary when that one is newer, with the text and the last few messages before that point as
   *  context (the handover's notes too, next to a newer summary). With neither: from the start, no context.
   *  `keep` picks the messages that may be repeated word for word. */
  private freshStart(summary: ConversationSummary | null, handover: AgentHandover | null, messages: Message[], nameOf: (m: Message) => string,
    keep: (m: Message, i: number) => boolean = () => true): { from: number; context: string } {
    const after = (id: string | null) => (id ? messages.findIndex((m) => m.id === id) + 1 : 0);
    const tail = (from: number) => tailBefore(messages.filter((m, i) => i < from && keep(m, i)), from);
    const coveredAt = summary ? after(summary.upToMessageId) : 0;
    if (handover) {
      const from = after(handover.upToMessageId);
      if (!summary || from >= coveredAt) return { from, context: handoverContext(handover, tail(from), nameOf) };
    }
    if (!summary) return { from: 0, context: '' };
    const context = summaryContext(summary, tail(coveredAt), nameOf);
    return { from: coveredAt, context: handover ? `${handoverNotes(handover)}\n\n${context}` : context };
  }

  /** After a turn whose context passed the threshold: the agent writes a summary from its own session (cheap, it is all
   *  cached), the app posts a "summarized up to here" divider carrying that cost, and the agent's next turn starts a
   *  fresh session from the summary. Other agents keep their sessions until theirs pass the threshold too. A turn that
   *  itself started a fresh session is never summarized: its context is only the base prompt plus the summary.
   *  `seenId`: the last message this turn read. What came in since (while it replied, or while the summary was written) is
   *  not in the summary, and stays new for the agent. */
  private async maybeSummarize(conversationId: string, agentId: string, scope: string, result: RunTurnResult | null, freshSession: boolean, seenId: string | null): Promise<void> {
    // Not when a switch to another engine waits: its handover comes next, from this same session.
    if (freshSession || !result || result.error || !result.sessionId || this.holds.has(agentId) || (result.usage?.contextTokens ?? 0) < SUMMARY_THRESHOLD) return;
    const { db, bus, turns } = this.deps;
    const conv = await db.getConversation(conversationId);
    const agent = conv?.members.find((a) => a.id === agentId);
    if (!conv || !agent) return;
    const st = this.state(conversationId);
    const gen = st.gen;
    const written = await turns.startTurn(conversationId, agentId, buildSummaryPrompt(conv.title, conv.kind === 'group'), {
      scope, finalize: () => 'drop', usageKind: 'summary', noTools: true,
    }).done;
    if (!written || written.error || written.apiError || st.gen !== gen || !written.text.trim()) return;
    // Its own replies right after what it read are in its session too.
    const messages = await db.listMessages(conversationId);
    let at = messages.findIndex((m) => m.id === seenId);
    const own = (m: Message | undefined) => m?.sender === 'agent' && m.agentId === agentId && !fromUser(m);
    while (own(messages[at + 1])) at += 1;
    await db.summaries.set(conversationId, written.text.trim(), messages[at]?.id ?? null, agentId);
    // This session started from the agent's handover, if it had one, so the summary carries it on.
    await db.handovers.delete(conversationId, agentId);
    const k = Math.round((result.usage?.contextTokens ?? 0) / 1000);
    const divider = await db.insertMessage({
      conversationId, sender: 'system', kind: 'summary', costUsd: written.turnCostUsd ?? null,
      text: `Summarized up to here: ${agent.name}'s context reached ${k}k tokens, so it continues in a fresh session that starts from the summary.`,
    });
    bus.emit({ type: 'message.created', message: divider });
    await db.upsertSession({ conversationId, agentId, workspaceId: scope, claudeSessionId: null, costUsd: 0 }); // how far it read stays
  }

  /** An agent reads what's new and replies. In a discussion (`turn` set) its reply ends with the discussion note, a PASS
   *  is dropped, the turn counts toward neither the turn cap nor "who worked this round", and its mentions start no one.
   *  `askedId`: the user's message that @mentioned it in a work channel, which it may answer with a suggested task. */
  private async runCatchUp(conversationId: string, agentId: string, chained: boolean, turn?: SpeakerTurn, plan = false, task?: string, askedId?: string): Promise<Agent[]> {
    const { db, turns } = this.deps;
    const conv = await db.getConversation(conversationId);
    const agent = conv?.members.find((a) => a.id === agentId);
    if (!conv || !agent) return [];
    const st = this.state(conversationId);
    const gen = st.gen;
    if (chained && await this.capReached(conv, st)) {
      st.unfinished.set(agentId, LIMIT_REACHED);
      return [];
    }
    if (await this.costCapped(conv, st)) return [];
    const scope = await this.ranIn(conv, agentId);
    const { session, seen } = await this.sessionFor(conversationId, agent, scope);
    const messages = await db.listMessages(conversationId);
    const summary = await db.summaries.get(conversationId);
    const handover = await db.handovers.get(conversationId, agentId);
    const build = (resumed: boolean) => {
      const fresh = resumed ? null : this.freshStart(summary, handover, messages, this.namer(conv.members));
      const since = fresh ? messages[fresh.from - 1]?.id ?? null : session?.lastSeenMessageId ?? null;
      const caught = buildCatchUp(messages, agent, conv.members, since, this.userName, !resumed, conv.title, !resumed);
      const bundle = fresh?.context ? `${fresh.context}\n\n${caught.bundle}` : caught.bundle;
      const note = caught.bundle && turn ? buildDiscussNote({ ...turn, title: conv.title, userName: this.userName }) : null;
      return { caught, bundle: note ? `${bundle}\n\n${note}` : bundle };
    };
    const { caught, bundle } = build(!!session);
    if (!caught.news || !buildCatchUp(messages, agent, conv.members, seen, this.userName, false, conv.title).news) return [];
    const { upTo } = caught;
    if (chained) st.chained += 1;
    st.turned.add(agentId);
    // If the stored session is gone, the fresh one gets the header and everything from the start (or the summary).
    const taskOffers = askedId && agent.engine !== 'minds' && !st.edits && !await this.inLaneRun(conversationId)
      ? { reminder: channelTaskRule(this.userName), sourceMessageId: askedId } : undefined;
    const result = await turns.startTurn(conversationId, agentId, bundle, {
      scope, freshPrompt: () => build(false).bundle, taskOffers,
      plan, edits: st.edits, task,
      ...(turn ? { finalize: (r: RunTurnResult) => (isPass(r.text) ? 'drop' as const : null) } : {}),
    }).done;
    await db.upsertSession({ conversationId, agentId, workspaceId: scope, lastSeenMessageId: upTo });
    await this.maybeSummarize(conversationId, agentId, scope, result, !session, upTo);
    if (turn) {
      if (result && !result.error && !result.stopped && result.text.trim() && !isPass(result.text)) turn.onSaid();
      return [];
    }
    if (plan) return [];
    if (!st.stopped.has(agentId) && !result?.stopped) {
      const left = unfinishedPart(result);
      if (left) st.unfinished.set(agentId, left);
      else for (const [id, part] of st.unfinished) if (id === agentId || part.earlier) st.unfinished.delete(id);
      // Only what this turn itself did is news. What a card's brief assigned is work whatever it changed; anything else
      // counts when it changed something.
      const assigned = !!task && [...messages].reverse().find(fromUser)?.kind === 'task';
      if (left || assigned || didWork(result!.blocks)) st.untold = true;
    }
    if (result && !result.error && !result.stopped) st.ran.add(agentId);
    // A stopped reply is kept but starts no one: its @mentions don't chain.
    if (st.gen !== gen || !result?.text || result.stopped) return [];
    if (taskOffers && parseTaskBlock(result.text)) return []; // a suggested task starts nobody its brief names
    return parseMentions(result.text, conv.members).filter((other) => other.id !== agentId);
  }
}
