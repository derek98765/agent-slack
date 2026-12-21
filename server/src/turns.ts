import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { ENGINES, allDisallowed, allSkills, isProjectPlanningChannel, leavesEngine, sessionEngine, WRITE_TOOLS, type Agent, type AgentEngine, type Conversation, type EditsMode, type MessageBlock, type MessageKind } from 'shared';
import { ensureMemoryDir } from './linked.ts';
import type { Db } from './db.ts';
import type { EventBus } from './events.ts';
import { parseMentions } from './orchestrator.ts';
import { createCanUseTool, type ApprovalBroker, type TurnPolicy } from './permissions.ts';
import { defaultDisplayName } from './profile.ts';
import { runCodexTurn } from './codexRunner.ts';
import { runGeminiTurn } from './geminiRunner.ts';
import { runGrokTurn } from './grokRunner.ts';
import { runMuseTurn } from './museRunner.ts';
import { lateMindReplies, runMindsTurn } from './mindsRunner.ts';
import { runTurn, type RunTurnInput, type RunTurnResult } from './runner.ts';
import { ownTodoFiles } from './todoFiles.ts';
import { WorkspaceService } from './workspaces.ts';
import type { UsageKind } from './usage.ts';

/** A turn that gave an estimate but no token counts is still recorded, so its estimate counts. */
const NO_TOKENS = { inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0, contextTokens: 0 };
import { changedFiles, snapshotDir, teamRef } from './memoryIndex.ts';
import { planModeNote, type LaneInfo, type RunAgent, type TeamMemoryRef } from './prompt.ts';
import type { SkillContext } from './teamSkills.ts';
import { replaceOlderOffers, resolveOptions, taskOfferMessage } from './taskOffers.ts';
import type { AgentTools } from './browserTool.ts';
import { parsePlanBlock, parseQuestionBlocks, planMessage, questionMessage, type ParsedQuestions, type QuestionBroker } from './questions.ts';
import type { AppTools } from './appTool.ts';
import { beginTurnFileChanges } from './fileChanges.ts';

/** Each engine's runner. Session ids carry the engine's prefix (ENGINES[e].sessionPrefix), so a session is never
 *  resumed by the wrong engine. */
const RUNNERS: Record<AgentEngine, RunFn> = { claude: runTurn, codex: runCodexTurn, gemini: runGeminiTurn, grok: runGrokTurn, muse: runMuseTurn, minds: runMindsTurn };

export class TurnBusyError extends Error {
  constructor(conversationId: string) {
    super(`That agent already has a turn running in conversation ${conversationId}`);
  }
}

export type RunFn = (input: RunTurnInput) => Promise<RunTurnResult>;

export interface StartTurnOptions {
  /** Reshape a successful reply before it is stored: change its kind/text, 'drop' it (nothing shown, session still saved),
   *  or null to keep it as it is. */
  finalize?: (result: RunTurnResult) => { kind: MessageKind; text: string; questions?: ParsedQuestions | null } | 'drop' | null;
  /** What the turn's tokens are recorded as (default: an ordinary turn). */
  usageKind?: UsageKind;
  /** Every tool call is refused (writing a summary). */
  noTools?: boolean;
  /** The prompt to send instead when the turn starts a fresh session, because the stored one is gone or belongs to another
   *  engine: a catch-up that assumed the agent remembered earlier messages must now include them. Default: the same prompt. */
  freshPrompt?: () => string;
  /** The old engine writes its handover before the agent moves to another one. It only runs in the session the agent has
   *  (a fresh one would know nothing), without tools, and shows nothing in the chat whatever happens: the result says why
   *  it failed. */
  handover?: boolean;
  /** Run in this scope (WorkspaceService.scopeFor) whatever workspace is selected by now: the session and the folder of the
   *  work this turn belongs to. Default: the conversation's scope now. */
  scope?: string;
  /** Plan mode (stage 40): the agent only reads, asks what's unclear and presents a plan to approve. */
  plan?: boolean;
  /** After a plan was approved: file edits skip ask patterns ('auto') or always ask ('ask'). */
  edits?: EditsMode | null;
  /** The task the coordinator assigned this turn. Retained in the live and saved traces. */
  task?: string;
  workSourceId?: string;
  /** A turn that may suggest a task (stage 52): a TASK block in the reply becomes a card, unless `finalize` reshaped it.
   *  `reminder`: the rule, put before the prompt. `sourceMessageId`: the message a work channel's card answers. */
  taskOffers?: { reminder?: string; sourceMessageId?: string };
  /** The Manager answers a message beside the agents still working (beside.ts): the reply is marked as such. */
  beside?: boolean;
}

/** The model the admin plans with, whatever its own model is. */
const ADMIN_PLAN_MODELS: Partial<Record<AgentEngine, string>> = { claude: 'opus', codex: 'gpt-6.2-sol' };

export interface TurnCoordinatorDeps {
  db: Db;
  bus: EventBus;
  dataDir: string;
  run?: RunFn;
  /** Without a broker every tool call is allowed (tests, smoke script). */
  approvals?: ApprovalBroker;
  /** Holds a Claude turn paused on AskUserQuestion until the user answers. Without it the tool gets no answers (tests). */
  questions?: QuestionBroker;
  /** Resolves where each turn runs; built from db + dataDir when omitted. */
  workspaces?: WorkspaceService;
  /** The user's display name, read per turn so a rename applies to the next one. Default: USER_NAME, else the OS user. */
  userName?: () => string;
  /** Builds a Claude turn's browser and dev server tools for its working folder. Omitted = no tools (tests). */
  tools?: (cwd: string, backup: boolean) => AgentTools;
  /** Builds the app tools (appTool.ts), given to the admin's turns only: all of them in its DM, or with a channel id,
   *  just that channel's. Omitted = none (tests). */
  appTools?: (channelId: string | null, main?: boolean, workSourceId?: string) => AppTools;
  /** Cards the admin asked for with an app tool during its turn, for the message about to be stored (previews.ts). */
  cards?: (conversationId: string) => MessageBlock[];
  /** For matching the Manager's options to agents by skill. Default: this Mac's engines and home folder. */
  skills?: SkillContext;
  /** Reads Mind messages that arrived after the app last looked (tests pass a fake). Default: the minds CLI. */
  lateMinds?: typeof lateMindReplies;
  /** When to look again for a Mind's late reply after a turn, in ms (tests pass []). */
  mindsRecheckMs?: number[];
}

export class TurnCoordinator {
  /** Running turns, per conversation then per agent: several agents may run in one channel at once. */
  private running = new Map<string, Map<string, { turnId: string; agentId: string; abort: AbortController; stopped: boolean }>>();
  private readonly run: RunFn;
  readonly workspaces: WorkspaceService;
  /** Takes TODO.md row ids out of what the Manager writes (set by the app, todoBoard.ts). */
  tidyManager: (text: string) => string = (text) => text;
  readonly userName: () => string;

  constructor(private readonly deps: TurnCoordinatorDeps) {
    // Each agent's engine picks the runner; tests inject their own `run` and bypass both.
    this.run = deps.run ?? ((i) => (RUNNERS[i.agent.engine] ?? runTurn)(i));
    this.workspaces = deps.workspaces ?? new WorkspaceService(deps.db, deps.dataDir);
    this.userName = deps.userName ?? defaultDisplayName;
  }

  /** The agent's own folder in the app's data: AGENT.md and its avatar. */
  agentDir(agentId: string): string {
    const dir = join(this.deps.dataDir, 'agents', agentId);
    mkdirSync(dir, { recursive: true });
    return dir;
  }

  /** Where the agent's notes are: its own folder, or its repo's agent-memory/<name>/ when it is linked (stage 41). */
  agentMemoryDir(agentId: string): string {
    return ensureMemoryDir(join(this.deps.dataDir, 'agents'), this.deps.db.getAgent(agentId) ?? { id: agentId });
  }

  /** True while any agent has a turn running in the conversation. */
  isBusy(conversationId: string): boolean {
    return (this.running.get(conversationId)?.size ?? 0) > 0;
  }

  /** True while this agent has a turn running in this conversation. */
  isAgentBusyIn(conversationId: string, agentId: string): boolean {
    return this.running.get(conversationId)?.has(agentId) ?? false;
  }

  isAgentBusy(agentId: string): boolean {
    return [...this.running.values()].some((byAgent) => byAgent.has(agentId));
  }

  /** True while any agent has a turn running anywhere. */
  anyBusy(): boolean {
    return this.running.size > 0;
  }

  stopAll(): void {
    for (const byAgent of this.running.values()) for (const r of byAgent.values()) r.abort.abort();
  }

  /** The user pressed Stop: answer any approval the turn is waiting on with "deny", then abort it. Its outcome becomes "stopped". */
  stop(conversationId: string): void {
    this.deps.approvals?.denyAll(conversationId).catch((err) => console.error('stop:', err));
    this.deps.questions?.cancelAll(conversationId).catch((err) => console.error('stop:', err));
    for (const r of this.running.get(conversationId)?.values() ?? []) {
      r.stopped = true;
      r.abort.abort();
    }
  }

  /** Stops one agent's turn in the conversation (and denies only its approvals); other agents keep running. */
  stopAgent(conversationId: string, agentId: string): void {
    this.deps.approvals?.denyAll(conversationId, agentId).catch((err) => console.error('stop:', err));
    this.deps.questions?.cancelAll(conversationId, agentId).catch((err) => console.error('stop:', err));
    const r = this.running.get(conversationId)?.get(agentId);
    if (!r) return;
    r.stopped = true;
    r.abort.abort();
  }

  /** Gives up on a turn that ignored its abort, so the agent can take another one. What it still returns is dropped. */
  abandon(conversationId: string, agentId: string): void {
    const byAgent = this.running.get(conversationId);
    const running = byAgent?.get(agentId);
    byAgent?.delete(agentId);
    if (byAgent?.size === 0) this.running.delete(conversationId);
    // An abandoned turn may never reach its normal terminal event.
    if (running && this.deps.bus.hasLiveTurn(running.turnId)) {
      this.deps.bus.emit({ type: 'turn.silent', turnId: running.turnId, conversationId });
    }
  }

  /** On boot: a conversation whose last message is from the user (on this laptop) and still owed a reply was cut off by a restart. Say so.
   *  Direct chats always owe a reply; channels only when a mentioned member never caught up to that message. */
  async recoverOrphanedTurns(): Promise<void> {
    const lastByConv = await this.deps.db.lastMessages();
    for (const conv of await this.deps.db.listConversations()) {
      const last = lastByConv.get(conv.id);
      if (last?.sender !== 'user') continue;
      // A message posted on the other laptop is that laptop's to recover.
      if (!await this.deps.db.isLocalMessage(last.id)) continue;
      if (conv.kind === 'group') {
        const scope = await this.workspaces.scopeFor(conv);
        let owed = false;
        for (const a of parseMentions(last.text, conv.members, true)) {
          if ((await this.deps.db.getSession(conv.id, a.id, scope))?.lastSeenMessageId !== last.id) owed = true;
        }
        if (!owed) continue;
      }
      const message = await this.deps.db.insertMessage({
        conversationId: conv.id, sender: 'system', text: 'The server restarted before the agent replied. Send your message again.',
      });
      this.deps.bus.emit({ type: 'message.created', message });
    }
  }

  /** Starts a turn in the background. `done` resolves once the reply is persisted (null if the turn threw).
   *  The cwd comes from the conversation's workspace (a worktree is created on first use); a refusal, such as a branch
   *  that is main, ends the turn with the usual system error message. */
  startTurn(conversationId: string, agentId: string, prompt: string, opts: StartTurnOptions = {}): { turnId: string; done: Promise<RunTurnResult | null> } {
    if (this.running.get(conversationId)?.has(agentId)) throw new TurnBusyError(conversationId);
    const { db, bus } = this.deps;
    const agent = db.getAgent(agentId);
    if (!agent) throw new Error(`Unknown agent ${agentId}`);
    // Everything that can throw synchronously happens before the turn is marked running, so a failure here
    // (a memory folder that can't be made, say) never leaves the conversation busy forever. What needs the database
    // (the conversation, its scope and session) is read in `prep`, inside the turn's promise.
    // A linked agent whose file is gone has no instructions: its turn is refused in `prep`, and no notes folder is made for it.
    const agentDir = this.agentDir(agentId);
    const memoryDir = agent.linked?.error ? agentDir : this.agentMemoryDir(agentId);
    // The SDK hook handles Claude tools. The Codex app server asks separately; shell tools stay sandboxed.
    const facts = ENGINES[agent.engine];
    const noTools = !!opts.noTools || !!opts.handover;
    const plan = !!opts.plan && !noTools;
    const turnId = randomUUID();
    const abort = new AbortController();
    if (!this.running.has(conversationId)) this.running.set(conversationId, new Map());
    this.running.get(conversationId)!.set(agentId, { turnId, agentId, abort, stopped: false });
    const startedAt = new Date().toISOString();
    bus.emit({ type: 'turn.started', turnId, conversationId, agentId, startedAt, ...(opts.task ? { task: opts.task } : {}) });
    const prep = (async () => {
      if (agent.linked?.error) throw new Error(`${agent.name} can't work: ${agent.linked.error}`);
      const stored = await db.getConversation(conversationId);
      if (!stored) throw new Error(`Unknown conversation ${conversationId}`);
      const scope = opts.scope ?? await this.workspaces.scopeFor(stored);
      const conv = this.workspaces.pin(stored, scope);
      const team = await this.teamFor(conv);
      const teamBefore = team ? snapshotDir(team.dir) : null;
      const session = await db.getSession(conversationId, agentId, scope);
      const lane = await this.laneFor(conv);
      return { conv, scope, team, teamBefore, session, lane };
    })();
    type Prep = Awaited<typeof prep>;
    const runOnce = async ({ conv, team, lane }: Prep, sessionId: string | null, text = prompt) => {
      // A Mind runs on HelloMinds, not here: it gets no worktree (its "folder" is its own agent folder, never touched).
      const cwd = !facts.localFiles ? agentDir : await this.workspaces.ensureCwd(conv, agent.slug);
      const projectFiles = facts.localFiles ? await this.workspaces.projectFilesFor(conv, cwd, agent.engine) : [];
      // The browser tool is for engines with browserTools; a summary turn has no tools at all.
      const projectReadOnly = isProjectPlanningChannel(conv);
      const tools = this.deps.tools && facts.browserTools && !noTools && !projectReadOnly ? this.deps.tools(cwd, !!agent.useChrome && facts.chrome) : undefined;
      // Only the admin can change the app. In a channel it reads and coordinates: no writing tools, only the channel's
      // app tools (its members and tasks). Everything else is for its DM. Planning, it may write its plan file (only
      // that: plansOnly), and it plans on Opus. A sandboxed engine plans read-only.
      // A planning turn needs Write/Edit for its plan file only (the policy refuses any other file edit), so they are
      // lifted from the hard deny list; an agent that can't normally write stays unable to after approval (readOnly).
      const inChannel = !!agent.admin && conv.kind === 'group';
      const disallowed = [...new Set([...allDisallowed(agent), ...(inChannel || projectReadOnly ? WRITE_TOOLS : [])])];
      const readOnly = disallowed.includes('Write') || disallowed.includes('Edit');
      const runAgent: RunAgent = {
        ...agent,
        chatId: conv.id,
        // The linked file's skills and tool limits are folded in here, so the runners see one list of each.
        skills: projectReadOnly ? [] : allSkills(agent),
        ...(projectReadOnly ? { useChrome: false } : {}),
        ...(agent.linked ? { linked: { ...agent.linked, skills: [], disallowedTools: [] } } : {}),
        disallowedTools: plan && !projectReadOnly ? disallowed.filter((t) => t !== 'Write' && t !== 'Edit') : disallowed,
        ...(inChannel ? { inChannel } : {}),
        ...(inChannel && projectReadOnly ? { inPlanningChannel: true } : {}),
        ...(lane ? { lane } : {}),
        ...(conv.kind === 'direct' && agent.engine !== 'minds' ? { suggestsTasks: true } : {}),
        ...(plan && agent.admin ? { model: ADMIN_PLAN_MODELS[agent.engine] ?? agent.model } : {}),
        ...((plan || opts.handover || projectReadOnly || (inChannel && agent.engine === 'codex')) && facts.sandbox ? { sandbox: 'read-only' as const } : {}),
      };
      const ownTodo = ownTodoFiles(this.deps.dataDir, (await db.listWorkspaces()).flatMap((w) => (w.path ? [w.path] : [])));
      const policy: TurnPolicy = { edits: opts.edits ?? null, planning: plan, plansOnly: plan, readOnly, projectReadOnly, ownTodo: (path, from) => ownTodo(path, from ?? cwd) };
      const canUseTool = noTools
        ? async () => ({ behavior: 'deny' as const, message: 'Tools are off for this request: answer from what you already know.' })
        : this.deps.approvals && facts.approvals ? createCanUseTool({ agent, conversationId, broker: this.deps.approvals, db, questions: this.deps.questions, policy, handOff: inChannel }) : undefined;
      const appTools = this.deps.appTools && agent.admin && facts.assistant && !noTools ? this.deps.appTools(inChannel ? conv.id : null, projectReadOnly, opts.workSourceId) : undefined;
      const codexAppPolicy = agent.engine === 'codex' && appTools && this.deps.approvals
        ? createCanUseTool({ agent, conversationId, broker: this.deps.approvals, db })
        : undefined;
      const authorizeAppTool = codexAppPolicy ? async (name: string, input: Record<string, unknown>, signal: AbortSignal) => {
        const isCurrentAdmin = () => db.admin()?.id === agent.id && !abort.signal.aborted;
        if (!isCurrentAdmin()) return 'This app tool is only available to the active admin turn.';
        const id = randomUUID();
        const permission = await codexAppPolicy(name, input, { signal, suggestions: [], toolUseID: id, requestId: id });
        if (!isCurrentAdmin()) return 'This app tool is only available to the active admin turn.';
        return permission?.behavior === 'allow' ? null : permission?.message ?? 'This tool was not approved.';
      } : undefined;
      const fileChanges = facts.localFiles
        ? beginTurnFileChanges(cwd, agent.engine, !noTools && !projectReadOnly && (!facts.sandbox || runAgent.sandbox !== 'read-only'))
        : undefined;
      try {
        const result = await this.run({
          agent: runAgent,
          conversationId,
          cwd,
          prompt: [
            ...(projectReadOnly ? [`This is #${conv.title}, a project planning channel. Read the current project files as needed. Do not change project files here.`] : []),
            ...(plan ? [planModeNote(facts.askTool ? 'tool' : 'block', inChannel)] : []),
            ...(opts.taskOffers?.reminder ? [opts.taskOffers.reminder] : []),
            text,
          ].join('\n\n'),
          sessionId,
          userName: this.userName(),
          memoryDir,
          agentDir,
          projectFiles,
          team,
          uploadsDir: join(this.deps.dataDir, 'uploads'),
          toolImagesDir: join(this.deps.dataDir, 'screenshots'),
          tools,
          appServer: agent.engine === 'claude' ? appTools?.server : undefined,
          appToolDefinitions: authorizeAppTool ? appTools?.definitions : undefined,
          authorizeAppTool,
          signal: abort.signal,
          noTools,
          canUseTool,
          plan,
          policy,
          onEvent: (e) => {
            if (opts.handover) return; // nothing of it shows in the chat but that the agent is thinking
            if (e.type === 'delta') bus.emit({ type: 'turn.delta', turnId, text: e.text });
            else {
              // Every runner stores the same object it sends here, so the saved reply keeps this time too.
              e.block.at = new Date().toISOString();
              if (agent.admin && 'text' in e.block && typeof e.block.text === 'string') e.block.text = this.tidyManager(e.block.text);
              fileChanges?.accept(e.block);
              bus.emit({ type: 'turn.block', turnId, block: e.block });
            }
          },
        });
        const preview = fileChanges?.finish();
        if (!preview) return result;
        const block = { ...preview, at: new Date().toISOString() };
        bus.emit({ type: 'turn.block', turnId, block });
        return { ...result, blocks: [...result.blocks, block] };
      } finally {
        fileChanges?.close();
        await tools?.close();
      }
    };

    // ensureCwd may throw (branch is main, git failed): route that through the same error path as a failed turn.
    // A Mind's replies that came in since the last turn are posted first, so they sit before this turn's reply.
    const done = prep
      .then(async (p) => {
        const { scope, session } = p;
        // A session id from the other engine (the agent switched engines by a hand edit) can't be resumed.
        const storedSessionId = session?.claudeSessionId && sessionEngine(session.claudeSessionId) === agent.engine ? session.claudeSessionId : null;
        if (agent.engine === 'minds' && storedSessionId) await this.postLateMindReplies(conversationId, agentId);
        if (opts.handover && !storedSessionId) throw new Error('it has no session here to write from');
        // Posting late replies moves the stored Minds session on: read it again.
        const first = await runOnce(p, agent.engine === 'minds' && storedSessionId
          ? (await db.getSession(conversationId, agentId, scope))?.claudeSessionId ?? storedSessionId : storedSessionId,
        storedSessionId ? prompt : opts.freshPrompt?.() ?? prompt);
        if (opts.handover && first.sessionNotFound) throw new Error('its session is gone');
        // A stored id that no longer resolves means "start over" (MEMORY.md is re-injected).
        if (storedSessionId && first.sessionNotFound) {
          await db.upsertSession({ conversationId, agentId, workspaceId: scope, claudeSessionId: null, costUsd: 0 });
          return { p, result: await runOnce(p, null, opts.freshPrompt?.() ?? prompt), priorTotal: 0 };
        }
        const priorTotal = storedSessionId && storedSessionId === first.sessionId ? session!.costUsd : 0;
        return { p, result: first, priorTotal };
      })
      .then(async ({ p: { conv, scope, team, teamBefore }, result, priorTotal }) => {
        if (agent.admin) {
          result.text = this.tidyManager(result.text);
          for (const b of result.blocks) if (b.type === 'text') b.text = this.tidyManager(b.text);
        }
        // The Claude SDK reports a running total for a resumed session, so the turn's own cost is the delta.
        // The coding CLIs report no dollar cost (they bill the user's plan or key): the message stores none.
        const turnCost = result.costUsd === null ? null : Math.max(0, result.costUsd - priorTotal);
        result.turnCostUsd = turnCost;
        // The agent moved to another engine (or Mind) while this turn ran: its session is of no use any more, and saving it
        // would make the next turn look like one that remembers the chat.
        const now = db.getAgent(agentId);
        const moved = !!now && leavesEngine(agent, now);
        if (result.sessionId && !moved) await db.upsertSession({ conversationId, agentId, workspaceId: scope, claudeSessionId: result.sessionId, costUsd: Math.max(priorTotal, result.costUsd ?? 0) }); // a stopped turn reports no total
        const shaped = opts.finalize && !result.error && !this.wasStopped(conversationId, turnId) ? opts.finalize(result) : null;
        let messageId: string | null = null;
        // Every turn is recorded once, shown or not: its tokens, its cost, and its estimate (Codex reports no dollars, and
        // a dropped reply or a summary turn has no message to hold the estimate, which a TODO run's limit needs).
        const recordUsage = async (kind: UsageKind | undefined) => {
          const estimated = turnCost === null ? result.estimatedCostUsd ?? null : null;
          if (!result.usage && !estimated) return;
          await db.usage.record({ conversationId, agentId, messageId, kind, usage: result.usage ?? NO_TOKENS, costUsd: turnCost, estimatedUsd: estimated });
        };
        if (opts.handover) {
          result.stopped = this.wasStopped(conversationId, turnId);
          await recordUsage('summary');
          bus.emit({ type: 'turn.silent', turnId, conversationId });
          return result;
        }
        if (shaped === 'drop') {
          bus.emit({ type: 'turn.silent', turnId, conversationId });
        } else if (result.blocks.length || result.text) {
          const text = shaped ? shaped.text : result.text;
          // Engines without an ask tool can't pause mid-turn: they ask in a QUESTION block, answered by a new message. The
          // PM's ASK may carry options too (its finalize parses them). Claude agents use AskUserQuestion instead.
          // In Plan mode they present the plan in a PLAN block the same way (a Claude agent calls ExitPlanMode).
          const textBlocks = !facts.askTool && !noTools;
          const planned = !shaped && textBlocks && plan ? parsePlanBlock(text) : null;
          const asked = planned ? null : shaped ? shaped.questions ?? null : textBlocks ? parseQuestionBlocks(text) : null;
          const others = result.blocks.filter((b) => b.type !== 'text');
          const q = planned ? planMessage(planned, 'open', others) : asked ? questionMessage(asked, 'open', others) : null;
          // A reply that suggests a task: the block becomes a card, on every engine. Not from a reply that was cut short.
          const offer = opts.taskOffers && !shaped && !q && !result.error && !result.stopped && !this.wasStopped(conversationId, turnId)
            ? taskOfferMessage(result.blocks, text, opts.taskOffers.sourceMessageId, conv.kind === 'direct'
              ? (p) => (agent.admin ? { options: resolveOptions(db.listAgents(), p.options, this.deps.skills) } : { pick: p.pick ?? 'channel' }) : undefined) : null;
          const blocks = shaped ? [...result.blocks.filter((b) => b.type !== 'text'), { type: 'text' as const, text }] : offer?.blocks ?? result.blocks;
          // A DM reply keeps the project its turn ran in (stage 47): the DM may have moved on while it ran.
          const ranHere = conv.kind === 'direct' && facts.localFiles ? [{ type: 'ran_in' as const, workspaceId: scope || null }] : [];
          const beside = opts.beside ? [{ type: 'beside' as const, at: new Date().toISOString() }] : [];
          const trace = [...(q?.blocks ?? blocks), ...ranHere, ...beside,...(agent.admin ? this.deps.cards?.(conversationId) ?? [] : [])];
          const message = await db.insertMessage({
            conversationId, sender: 'agent', agentId, kind: q?.kind ?? shaped?.kind ?? 'chat', text: q?.text ?? offer?.text ?? text,
            blocks: opts.task ? [{ type: 'assignment', task: opts.task }, ...trace] : trace,
            costUsd: turnCost, estimatedCostUsd: result.estimatedCostUsd,
            createdAt: startedAt, // where the reply showed while live (the chat sorts by time)
          });
          messageId = message.id;
          const outcome = result.stopped || this.wasStopped(conversationId, turnId) ? 'stopped' : result.error ? 'failed' : undefined;
          bus.emit({ type: 'turn.done', turnId, message, ...(outcome ? { outcome } : {}), ...(result.apiError ? { apiError: result.apiError } : {}) });
          if (offer) await replaceOlderOffers(db, bus, message);
        }
        await recordUsage(opts.usageKind);
        if (team && teamBefore) await this.noteTeamEdits(conversationId, agent.name, team, teamBefore, result.blocks);
        if (this.wasStopped(conversationId, turnId)) { result.stopped = true; await this.stopped(conversationId, agentId, turnId); }
        else if (result.error) await this.fail(conversationId, agentId, turnId, result.error);
        else if (!result.blocks.length && !result.text) await this.fail(conversationId, agentId, turnId, 'Agent returned no output');
        return result;
      })
      .catch(async (err: unknown) => {
        if (opts.handover) {
          bus.emit({ type: 'turn.silent', turnId, conversationId });
          const error = err instanceof Error ? err.message : String(err);
          return { text: '', blocks: [], sessionId: null, costUsd: null, error, stopped: this.wasStopped(conversationId, turnId) };
        }
        // Reporting the error can itself fail (the db is closing); log it rather than leave an unhandled rejection.
        try {
          if (this.wasStopped(conversationId, turnId)) await this.stopped(conversationId, agentId, turnId);
          else await this.fail(conversationId, agentId, turnId, err instanceof Error ? err.message : String(err));
        } catch (reportErr) {
          console.error('Could not report a failed turn:', reportErr, 'original error:', err);
        }
        return null;
      })
      .finally(() => {
        if (this.running.get(conversationId)?.get(agentId)?.turnId === turnId) this.abandon(conversationId, agentId);
        // A Mind may answer after the wait, or send a second message: look again a few times.
        if (agent.engine === 'minds') this.scheduleMindsRecheck(conversationId, agentId);
      });

    return { turnId, done };
  }

  /** Posts a Mind's messages that arrived after the app last looked (a reply after a timeout, a follow-up) as that
   *  agent's messages. Skipped while the agent has a turn running there (that turn takes its own reply). Returns how many. */
  async checkMindReplies(conversationId: string, agentId: string): Promise<number> {
    if (this.isAgentBusyIn(conversationId, agentId)) return 0;
    return this.postLateMindReplies(conversationId, agentId);
  }

  private mindsChecking = new Set<string>();
  private async postLateMindReplies(conversationId: string, agentId: string): Promise<number> {
    const { db, bus } = this.deps;
    const agent = db.getAgent(agentId);
    if (agent?.engine !== 'minds') return 0;
    const conv = await db.getConversation(conversationId);
    if (!conv) return 0;
    const key = `${conversationId}:${agentId}`;
    if (this.mindsChecking.has(key)) return 0;
    this.mindsChecking.add(key);
    try {
      const scope = await this.workspaces.scopeFor(conv);
      const session = await db.getSession(conversationId, agentId, scope);
      const id = session?.claudeSessionId ?? null;
      if (!id || sessionEngine(id) !== 'minds') return 0;
      const late = await (this.deps.lateMinds ?? lateMindReplies)(id, join(this.deps.dataDir, 'uploads', 'minds'));
      if (!late) return 0;
      // The session may have moved on while history was read (a turn started): only store ours if it's unchanged.
      if ((await db.getSession(conversationId, agentId, scope))?.claudeSessionId !== id) return 0;
      await db.upsertSession({ conversationId, agentId, workspaceId: scope, claudeSessionId: late.sessionId, costUsd: session?.costUsd ?? 0 });
      for (const text of late.texts) {
        const asked = parseQuestionBlocks(text);
        const q = asked ? questionMessage(asked, 'open') : null;
        const message = await db.insertMessage({ conversationId, sender: 'agent', agentId, kind: q?.kind ?? 'chat', text: q?.text ?? text, blocks: q?.blocks ?? [{ type: 'text', text }], costUsd: null });
        bus.emit({ type: 'message.created', message });
      }
      return late.texts.length;
    } catch (e) {
      console.warn(`Could not check ${agent.name}'s Minds conversation: ${e instanceof Error ? e.message : String(e)}`);
      return 0;
    } finally {
      this.mindsChecking.delete(key);
    }
  }

  private scheduleMindsRecheck(conversationId: string, agentId: string): void {
    for (const ms of this.deps.mindsRecheckMs ?? [30_000, 120_000, 600_000]) {
      setTimeout(() => { void this.checkMindReplies(conversationId, agentId).catch(() => {}); }, ms).unref();
    }
  }

  /** The team notes of the workspace a conversation's turns run in (none for a DM pointed at another folder). */
  /** Which lane a channel is (stage 49): a lane channel, or the original once lanes were opened from it; else null. */
  async laneFor(conv: Conversation): Promise<LaneInfo | null> {
    if (conv.kind !== 'group') return null;
    const root = conv.laneOf ?? conv.id;
    const lanes = await this.deps.db.listLanes(root);
    if (!conv.laneOf && !lanes.length) return null;
    const original = conv.laneOf ? (await this.deps.db.getConversation(root))?.title ?? 'the original channel' : conv.title;
    // listLanes includes archived lanes, so a lane always finds itself; 2 is only a fallback.
    const n = conv.laneOf ? Math.max(2, lanes.findIndex((l) => l.id === conv.id) + 2) : 1;
    return { n, of: lanes.length + 1, original };
  }

  async teamFor(conv: Parameters<WorkspaceService['targetFor']>[0]): Promise<TeamMemoryRef | null> {
    const id = (await this.workspaces.targetFor(conv)).workspaceId;
    const ws = id ? await this.deps.db.getWorkspace(id) : null;
    return ws ? teamRef(this.deps.dataDir, ws) : null;
  }

  /** "Builder updated team memory: TEAM.md, topics/deploy.md." when the turn changed the team folder. Another agent in
   *  the same workspace may have written at the same time, so the change only counts when this turn's tool calls name
   *  the team folder. */
  private async noteTeamEdits(conversationId: string, agentName: string, team: TeamMemoryRef, before: Map<string, string>, blocks: RunTurnResult['blocks']): Promise<void> {
    const changed = changedFiles(before, snapshotDir(team.dir));
    if (!changed.length) return;
    const touched = blocks.some((b) => b.type === 'tool_use' && JSON.stringify(b.input ?? '').includes(team.dir));
    if (!touched) return;
    const list = changed.length > 4 ? `${changed.slice(0, 4).join(', ')} and ${changed.length - 4} more` : changed.join(', ');
    const message = await this.deps.db.insertMessage({ conversationId, sender: 'system', text: `${agentName} updated team memory: ${list}.` });
    this.deps.bus.emit({ type: 'message.created', message });
  }

  private wasStopped(conversationId: string, turnId: string): boolean {
    return [...(this.running.get(conversationId)?.values() ?? [])].some((r) => r.turnId === turnId && r.stopped);
  }

  private async stopped(conversationId: string, agentId: string, turnId: string) {
    const agent = this.deps.db.getAgent(agentId);
    const message = await this.deps.db.insertMessage({ conversationId, sender: 'system', text: `${agent?.name ?? 'Agent'} was stopped.` });
    this.deps.bus.emit({ type: 'message.created', message });
    this.deps.bus.emit({ type: 'turn.error', turnId, conversationId, error: 'stopped' });
  }

  private async fail(conversationId: string, agentId: string, turnId: string, error: string) {
    const agent = this.deps.db.getAgent(agentId);
    const message = await this.deps.db.insertMessage({
      conversationId, sender: 'system', text: `${agent?.name ?? 'Agent'} turn ended with an error: ${error}`,
    });
    this.deps.bus.emit({ type: 'message.created', message });
    this.deps.bus.emit({ type: 'turn.error', turnId, conversationId, error });
  }
}
