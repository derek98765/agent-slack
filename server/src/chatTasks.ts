import { statSync } from 'node:fs';
import {
  canWrite, currentTeamProposal, isProjectPlanningChannel, onVacation, planOf, questionOf, taskOfferOf, taskReportText,
  type Agent, type ConversationWithMembers, type Message, type PreviewBlock, type TaskOfferBlock, type TaskOutcome, type TaskReportBlock,
} from 'shared';
import { ChannelError, createChannel, type ChannelDeps } from './channels.ts';
import type { Orchestrator } from './orchestrator.ts';
import { taskSlug } from './taskFlow.ts';
import { enginesInfo } from './engines.ts';
import { finalText, rosterProblem, settleTaskOffer, shortResult } from './taskOffers.ts';
import { addToTeam, staffProblem, type SkillContext } from './teamSkills.ts';
import type { TodoBoard } from './todoBoard.ts';
import { defaultBranch, isGitRepo } from './worktrees.ts';

export interface ChatTaskDeps extends ChannelDeps {
  orchestrator: Orchestrator;
  todos: TodoBoard;
  /** What a channel's work shows in the browser (previews.ts), for its result card. */
  preview?: (conversationId: string) => Promise<PreviewBlock | null>;
  /** For the skills check on Start. Default: this Mac's engines and home folder. */
  skills?: SkillContext;
}

/** How a channel's round ended, when it didn't simply finish. */
interface RoundEnd { outcome: Exclude<TaskOutcome, 'done'>; why: string }

/** The notes a round ends with when a limit paused it (orchestrator.ts). */
const PAUSED_NOTE = /^(?:Agent-to-agent replies paused|Cost cap of )/;

const isDir = (p: string) => { try { return statSync(p).isDirectory(); } catch { return false; } };

/** What was said beside the work: the Manager's answer while agents worked, or another task suggested there. */
const isBeside = (m: Message) => m.blocks.some((b) => b.type === 'beside' || b.type === 'task_offer');

/** The agents wait for the user's answer, so the run isn't over. */
function asksUser(messages: Message[]): boolean {
  const last = messages.filter((m) => m.sender !== 'system' && !isBeside(m)).at(-1);
  if (last?.sender !== 'agent' || last.kind !== 'ask') return false;
  const block = questionOf(last) ?? planOf(last);
  return !block || block.status === 'open' || block.status === 'waiting' || block.status === 'orphaned';
}

/** Stage 52: what the card on a suggested task does (taskOffers.ts makes it), and the result it gets back. A task
 *  started from a chat runs in a work channel of its own; when that run ends, its result is posted in the chat once. */
/** What the agent says when the user picks Keep chatting on its suggested task. */
export const KEEP_CHATTING_REPLY = "Sure, let's keep talking. What would you like to change or ask before we start? When you're ready, I'll suggest it again.";

export class ChatTasks {
  /** Cards being answered now, so a double click can't open two channels or add two items. */
  private readonly answering = new Set<string>();
  private readonly ends = new Map<string, RoundEnd>();
  /** Reports of one channel are made one after the other, so two quick ends can't both post. */
  private readonly reporting = new Map<string, Promise<void>>();

  constructor(private readonly d: ChatTaskDeps) {
    d.bus.subscribe((e) => {
      // A later turn takes over from a failed one: the Manager's follow-up, say. Only the last one's end counts.
      if (e.type === 'turn.started') this.ends.delete(e.conversationId);
      // Claude's API errors (usage limit, overload, signed out, unknown model) come as a reply, with no turn.error.
      else if (e.type === 'turn.done' && e.apiError) this.ends.set(e.message.conversationId, { outcome: 'failed', why: e.apiError });
      else if (e.type === 'turn.error') {
        this.ends.set(e.conversationId, e.error === 'stopped' ? { outcome: 'stopped', why: 'It was stopped before it finished.' } : { outcome: 'failed', why: e.error });
      }
    });
    d.orchestrator.onIdle((id) => {
      const end = this.ends.get(id) ?? null;
      this.ends.delete(id);
      void this.report(id, end, d.orchestrator.unfinished(id));
    });
  }

  /** The user pressed Stop in a conversation. Queued work that never began ends no turn, so it is noted here. */
  stopped(conversationId: string): void {
    if (this.d.orchestrator.isActive(conversationId)) this.ends.set(conversationId, { outcome: 'stopped', why: 'It was stopped before it finished.' });
  }

  /** Whether the agents in a channel wait for the user's answer: a turn paused on a question or plan, or one asked at the
   *  end of a reply. */
  async waitsForUser(conversationId: string): Promise<boolean> {
    const messages = await this.d.db.listMessages(conversationId);
    return asksUser(messages) || messages.some((m) => m.kind === 'ask' && (questionOf(m) ?? planOf(m))?.status === 'waiting');
  }

  /** On boot: tasks that were running on this laptop when the server stopped never end by themselves. */
  async recover(): Promise<void> {
    for (const id of await this.d.db.unreportedTasks()) {
      if (!asksUser(await this.d.db.listMessages(id))) await this.report(id, { outcome: 'failed', why: 'The app restarted before it finished. Open the channel to carry on.' });
    }
  }

  /** Runs `work` with the card locked. `later`: nobody works on it now, so the agent may be away. */
  private async answer<T>(messageId: string, work: (offer: TaskOfferBlock, chat: ConversationWithMembers, agent: Agent) => Promise<T>, later = false): Promise<T> {
    if (this.answering.has(messageId)) throw new ChannelError('This suggestion is already being answered.', 409);
    this.answering.add(messageId);
    try {
      const message = await this.d.db.getMessage(messageId);
      const offer = message && taskOfferOf(message);
      const chat = message && await this.d.db.getConversation(message.conversationId);
      const agent = (chat?.kind === 'direct' ? chat.members[0] : this.d.db.getAgent(message?.agentId ?? '')) ?? undefined;
      if (!offer || !chat || !agent) throw new ChannelError('not found', 404);
      if (chat.archivedAt) throw new ChannelError(`#${chat.title} is archived: unarchive it first.`, 409);
      if (offer.status !== 'open' && offer.status !== 'chatting') throw new ChannelError(offer.status === 'started' ? 'This task was already started.' : offer.status === 'todo' ? 'This task is already in the TODO.' : 'This suggestion was already answered.', 409);
      if (!later && onVacation(agent)) throw new ChannelError(`${agent.name} is on vacation. Set their status back to At work first.`, 409);
      return await work(offer, chat, agent);
    } finally { this.answering.delete(messageId); }
  }

  /** In a planning channel, the team the user accepted on the team card, for the task started now (null: none, so the
   *  Manager picks). */
  private async acceptedTeam(chat: ConversationWithMembers): Promise<string[] | null> {
    if (!isProjectPlanningChannel(chat)) return null;
    const team = currentTeamProposal(await this.d.db.listMessages(chat.id));
    if (!team?.decision || team.opened) return null;
    const ids = team.decision.agentIds;
    if (ids.some((id) => { const a = this.d.db.getAgent(id); return !a || a.admin || onVacation(a); })) {
      throw new ChannelError('The team you chose is no longer available. Ask the Manager for another one.', 409);
    }
    return ids.length ? ids : null;
  }

  /** "Start as task": a work channel in the chat's project (or `workspaceId`, picked on the card), the brief in it, and
   *  the work under way. An agent that can edit files does it itself; the Manager, or a read-only agent's channel, picks
   *  the team, unless the user already accepted one. `option`: the Manager's option the user chose, which sets who does it.
   *  Nothing is made, and the card stays open, when it can't start. */
  start(messageId: string, workspaceId?: string, option?: number): Promise<{ conversation: ConversationWithMembers; message: Message | null }> {
    return this.answer(messageId, async (offer, chat, agent) => {
      const { db, bus, tasks, orchestrator } = this.d;
      const projectId = chat.kind === 'group' ? chat.workspaceId : workspaceId ?? chat.workspaceId;
      if (!projectId) throw new ChannelError('Pick a project for this task first.');
      const ws = await db.getWorkspace(projectId);
      if (!ws) throw new ChannelError('That project no longer exists. Pick another one.', 409);
      if (!ws.path || !isDir(ws.path)) throw new ChannelError(`${ws.name}'s folder isn't on this laptop. Fix its folder, then try again.`, 409);

      // A chosen option names its agents: one does it alone, several are a team the Manager assigns. Whoever it adds joins
      // the team only here, once everything else holds.
      let roster: string[] | null = null;
      if (option !== undefined && offer.options?.length) {
        const chosen = offer.options[option];
        if (!chosen) throw new ChannelError('That option no longer exists.', 400);
        const ctx = this.d.skills ?? { engines: enginesInfo };
        const adds = chosen.adds ?? [];
        const agents = db.listAgents();
        const problem = rosterProblem(agents, chosen.agentIds, adds.filter((a) => !a.agentId).length) ?? staffProblem(agents, chosen, ctx);
        if (problem) throw new ChannelError(problem, 409);
        const ids = [...new Set([...chosen.agentIds, ...(await addToTeam({ db, bus }, adds, ctx))])];
        // Nobody on it: the Manager picks from the team in the new channel.
        roster = ids.length ? ids : null;
      }
      const worker = roster?.length === 1 ? db.getAgent(roster[0]!)! : agent;
      const team = roster && roster.length > 1 ? roster : worker.admin ? await this.acceptedTeam(chat) : null;
      const { conversation, task } = await createChannel(this.d, {
        kind: 'work', title: taskSlug({ id: messageId, title: offer.title }), taskTitle: offer.title, workspaceId: ws.id,
        memberIds: team ?? (worker.admin ? [] : [worker.id]),
      });
      await db.setTaskOrigin(conversation.id, { conversationId: chat.id, messageId, title: offer.title, machineId: db.machineId, reported: false });
      const described = task && await tasks.update(task.id, { description: offer.brief });
      if (described) bus.emit({ type: 'task.changed', task: described });

      const alone = !worker.admin && canWrite(worker);
      const base = isGitRepo(ws.path) ? defaultBranch(ws.path) : null;
      const text = [
        offer.title,
        '',
        `Started from ${chat.kind === 'direct' ? 'the chat with [' : '[#'}${chat.title}](#/c/${chat.id}).${alone ? ` @${worker.name}, this is yours to do:`
          : team ? ' The agents for this are in the channel. Assign the work:' : ' Pick the agents for this and assign the work:'}`,
        '',
        offer.brief,
        '',
        ...(base ? [`${alone ? 'You work' : 'Agents: you work'} on the branch \`${conversation.branch}\`. Commit your work there with clear messages when you finish, and never merge or push to \`${base}\`.`, ''] : []),
        alone ? 'When it is done, end with a short summary of the result: it is posted back in the chat this came from.'
          : 'When the work is done, wrap it up with a few "SAY: ..." lines: they are posted back in the chat this came from.',
      ].join('\n');
      const kickoff = await db.insertMessage({ conversationId: conversation.id, sender: 'user', kind: 'task', text, ...(team ? { blocks: [{ type: 'text', text }, { type: 'work_kickoff' }] } : {}) });
      bus.emit({ type: 'message.created', message: kickoff });
      const message = await settleTaskOffer(db, bus, messageId, { status: 'started', conversationId: conversation.id, channel: conversation.title, ...(option !== undefined && offer.options?.length ? { chosen: option } : {}) }, ['open', 'replaced', 'chatting']);
      const channel = (await db.getConversation(conversation.id))!;
      // Only the agent this came from is meant, whoever else the brief happens to @mention.
      if (alone) orchestrator.handleUserMessage(channel, { ...kickoff, text: `@${worker.name}` });
      else orchestrator.handleTaskBrief(channel);
      return { conversation: channel, message };
    });
  }

  /** "Add to TODO": the title and the brief become an Open row of the project's TODO.md. Nothing starts. When the file
   *  can't be changed (TodoError), the card stays open. */
  addToTodo(messageId: string, workspaceId?: string): Promise<Message | null> {
    return this.answer(messageId, async (offer, chat) => {
      const { db, bus, todos } = this.d;
      const projectId = chat.kind === 'group' ? chat.workspaceId : workspaceId ?? chat.workspaceId;
      if (!projectId) throw new ChannelError('Pick a project for this task first.');
      if (!await db.getWorkspace(projectId)) throw new ChannelError('That project no longer exists. Pick another one.', 409);
      await todos.addItem(projectId, { title: offer.title, details: offer.brief });
      return settleTaskOffer(db, bus, messageId, { status: 'todo', workspaceId: projectId }, ['open', 'replaced', 'chatting']);
    }, true);
  }

  /** "Do it here": the agent does the work in its DM, as if the user had typed it. Not for the Manager, which can't.
   *  "Queue it here" in a work channel: it is done there after the current work, by the agent that suggested it, or by
   *  whoever the Manager assigns. */
  doHere(messageId: string): Promise<Message> {
    return this.answer(messageId, async (offer, dm, agent) => {
      const { db, bus, orchestrator } = this.d;
      if (isProjectPlanningChannel(dm)) throw new ChannelError('Nothing is built in a planning channel. Start it as a task instead.');
      const inChannel = dm.kind === 'group';
      if (agent.admin && !inChannel) throw new ChannelError('The Manager hands work to agents. Start it as a task instead.');
      if (!await settleTaskOffer(db, bus, messageId, { status: 'here' }, ['open', 'chatting'])) throw new ChannelError('This suggestion was already answered.', 409);
      const text = !inChannel ? `Do it here, in this chat: ${offer.title}. Don't suggest a task for it again.`
        : agent.admin ? `Queue it here: ${offer.title}` : `@${agent.name} queue it here: ${offer.title}`;
      const message = await db.insertMessage({ conversationId: dm.id, sender: 'user', text, blocks: [{ type: 'text', text }, { type: 'task_here', sourceMessageId: messageId }] });
      bus.emit({ type: 'message.created', message });
      orchestrator.handleUserMessage(dm, message);
      return message;
    });
  }

  /** "Keep chatting": the user isn't choosing yet. The card stays answerable, and the agent hears of it on its next turn.
   *  The agent says so at once, so the chat doesn't just stop. */
  keepChatting(messageId: string): Promise<Message> {
    return this.answer(messageId, async (_offer, chat, agent) => {
      if (chat.kind !== 'direct') throw new ChannelError('Keep chatting is only for a direct chat.', 400);
      const message = await settleTaskOffer(this.d.db, this.d.bus, messageId, { status: 'chatting' });
      if (!message) throw new ChannelError('This suggestion was already answered.', 409);
      const text = KEEP_CHATTING_REPLY;
      const reply = await this.d.db.insertMessage({ conversationId: chat.id, sender: 'agent', agentId: agent.id, kind: 'chat', text, blocks: [{ type: 'text', text }] });
      this.d.bus.emit({ type: 'message.created', message: reply });
      return message;
    }, true);
  }

  /** Posts a finished run's result in the chat it was started from: once, for the run the card started. What is asked in
   *  the channel afterwards stays there. `end`: how the round ended, when it wasn't by finishing. `unfinished`: what an
   *  agent left undone although the round went on, to the Manager's wrap-up say (stage 57): no success either. */
  report(conversationId: string, end: RoundEnd | null = null, unfinished: RoundEnd | null = null): Promise<void> {
    const next = (this.reporting.get(conversationId) ?? Promise.resolve())
      .then(() => this.postReport(conversationId, end, unfinished))
      .catch((err) => console.error('task report:', err))
      .finally(() => { if (this.reporting.get(conversationId) === next) this.reporting.delete(conversationId); });
    this.reporting.set(conversationId, next);
    return next;
  }

  private async postReport(conversationId: string, end: RoundEnd | null, unfinished: RoundEnd | null): Promise<void> {
    const { db, bus, orchestrator } = this.d;
    const origin = await db.getTaskOrigin(conversationId);
    if (!origin || origin.reported || orchestrator.isActive(conversationId)) return; // a new round's end reports instead
    const channel = await db.getConversation(conversationId);
    if (!channel) return;
    // Split into lanes: it ends when they are merged, not when this channel goes quiet.
    const lanes = (await db.getLaneData(conversationId)).plan as { phase?: string } | null;
    if (!end && lanes && lanes.phase !== 'reported') return;
    const preview = await this.d.preview?.(conversationId);
    const messages = await db.listMessages(conversationId);
    if (!end && asksUser(messages)) return;

    const lastNote = messages.at(-1);
    const last = messages.filter((m) => m.sender === 'agent' && m.kind !== 'routing' && m.text.trim() && !isBeside(m)).at(-1);
    // The Manager's wrap-up says what isn't done in plain words; without one, the reason itself.
    const told = last && last.agentId === channel.orchestratorId ? finalText(last) : null;
    const ended: { outcome: TaskOutcome; why: string } = end
      ?? (unfinished && !lanes ? { outcome: unfinished.outcome, why: told ?? unfinished.why } : null)
      ?? (lastNote?.sender === 'system' && PAUSED_NOTE.test(lastNote.text) ? { outcome: 'stopped', why: lastNote.text }
        : last ? { outcome: 'done', why: finalText(last) } : { outcome: 'failed', why: 'No agent replied in the channel.' });
    const block: TaskReportBlock = {
      type: 'task_report', conversationId, channel: channel.title, title: origin.title,
      outcome: ended.outcome, result: shortResult(ended.why, this.d.userName()), ...(preview ? { preview } : {}),
    };
    const text = taskReportText(block);
    const message = await db.sql.tx(async () => {
      await db.setTaskOrigin(conversationId, { ...origin, reported: true });
      // The chat may be gone with its agent.
      if (!await db.getConversation(origin.conversationId)) return null;
      return db.insertMessage({ conversationId: origin.conversationId, sender: 'system', text, blocks: [{ type: 'text', text }, block] });
    });
    if (message) bus.emit({ type: 'message.created', message });
  }
}
