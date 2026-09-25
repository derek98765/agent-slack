import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { MessageKind } from 'shared';
import type { Db } from './db.ts';
import type { EventBus } from './events.ts';
import { parseMentions } from './orchestrator.ts';
import { createCanUseTool, type ApprovalBroker } from './permissions.ts';
import { defaultDisplayName } from './profile.ts';
import { runCodexTurn } from './codexRunner.ts';
import { runTurn, type RunTurnInput, type RunTurnResult } from './runner.ts';
import { WorkspaceService } from './workspaces.ts';
import type { UsageKind } from './usage.ts';
import { changedFiles, snapshotDir, teamRef } from './memoryIndex.ts';
import type { TeamMemoryRef } from './prompt.ts';
import type { AgentTools } from './browserTool.ts';

/** Codex thread ids are stored with a prefix so a session is never resumed by the wrong engine. */
export const isCodexSession = (id: string) => id.startsWith('codex:');

export class TurnBusyError extends Error {
  constructor(conversationId: string) {
    super(`That agent already has a turn running in conversation ${conversationId}`);
  }
}

export type RunFn = (input: RunTurnInput) => Promise<RunTurnResult>;

export interface StartTurnOptions {
  /** Reshape a successful reply before it is stored: change its kind/text, 'drop' it (nothing shown, session still saved),
   *  or null to keep it as it is. */
  finalize?: (result: RunTurnResult) => { kind: MessageKind; text: string } | 'drop' | null;
  /** What the turn's tokens are recorded as (default: an ordinary turn). */
  usageKind?: UsageKind;
  /** Every tool call is refused (writing a summary). */
  noTools?: boolean;
  /** The prompt to send instead when the stored session turns out to be gone and the turn starts a fresh one: a
   *  catch-up that assumed the agent remembered earlier messages must now include them. Default: the same prompt. */
  freshPrompt?: () => string;
}

export interface TurnCoordinatorDeps {
  db: Db;
  bus: EventBus;
  dataDir: string;
  run?: RunFn;
  /** Without a broker every tool call is allowed (tests, smoke script). */
  approvals?: ApprovalBroker;
  /** Resolves where each turn runs; built from db + dataDir when omitted. */
  workspaces?: WorkspaceService;
  /** The user's display name, read per turn so a rename applies to the next one. Default: the settings table, else the OS user. */
  userName?: () => string;
  /** Builds a Claude turn's browser and dev server tools for its working folder. Omitted = no tools (tests). */
  tools?: (cwd: string) => AgentTools;
}

export class TurnCoordinator {
  /** Running turns, per conversation then per agent: several agents may run in one channel at once. */
  private running = new Map<string, Map<string, { turnId: string; agentId: string; abort: AbortController; stopped: boolean }>>();
  private readonly run: RunFn;
  readonly workspaces: WorkspaceService;
  readonly userName: () => string;

  constructor(private readonly deps: TurnCoordinatorDeps) {
    // Each agent's engine picks the runner; tests inject their own `run` and bypass both.
    this.run = deps.run ?? ((i) => (i.agent.engine === 'codex' ? runCodexTurn(i) : runTurn(i)));
    this.workspaces = deps.workspaces ?? new WorkspaceService(deps.db, deps.dataDir);
    this.userName = deps.userName ?? (() => deps.db.getSetting('display_name') || defaultDisplayName());
  }

  agentMemoryDir(agentId: string): string {
    const dir = join(this.deps.dataDir, 'agents', agentId);
    mkdirSync(dir, { recursive: true });
    return dir;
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

  stopAll(): void {
    for (const byAgent of this.running.values()) for (const r of byAgent.values()) r.abort.abort();
  }

  /** The user pressed Stop: answer any approval the turn is waiting on with "deny", then abort it. Its outcome becomes "stopped". */
  stop(conversationId: string): void {
    this.deps.approvals?.denyAll(conversationId);
    for (const r of this.running.get(conversationId)?.values() ?? []) {
      r.stopped = true;
      r.abort.abort();
    }
  }

  /** Stops one agent's turn in the conversation (and denies only its approvals); other agents keep running. */
  stopAgent(conversationId: string, agentId: string): void {
    this.deps.approvals?.denyAll(conversationId, agentId);
    const r = this.running.get(conversationId)?.get(agentId);
    if (!r) return;
    r.stopped = true;
    r.abort.abort();
  }

  /** On boot: a conversation whose last message is from the user and still owed a reply was cut off by a restart. Say so.
   *  Direct chats always owe a reply; channels only when a mentioned member never caught up to that message. */
  recoverOrphanedTurns(): void {
    for (const conv of this.deps.db.listConversations()) {
      const last = this.deps.db.listMessages(conv.id).at(-1);
      if (last?.sender !== 'user') continue;
      if (conv.kind === 'group') {
        const scope = this.workspaces.scopeFor(conv);
        const owed = parseMentions(last.text, conv.members)
          .some((a) => this.deps.db.getSession(conv.id, a.id, scope)?.lastSeenMessageId !== last.id);
        if (!owed) continue;
      }
      const message = this.deps.db.insertMessage({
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
    const conv = db.getConversation(conversationId);
    if (!conv) throw new Error(`Unknown conversation ${conversationId}`);
    // Everything that can throw synchronously happens before the turn is marked running, so a failure here
    // (a memory folder that can't be made, say) never leaves the conversation busy forever.
    const memoryDir = this.agentMemoryDir(agentId);
    const scope = this.workspaces.scopeFor(conv);
    const team = this.teamFor(conv);
    const teamBefore = team ? snapshotDir(team.dir) : null;
    // Codex never asks: its sandbox is the guardrail, so the approval broker is Claude-only.
    const canUseTool = opts.noTools
      ? async () => ({ behavior: 'deny' as const, message: 'Tools are off for this request: answer from what you already know.' })
      : this.deps.approvals && agent.engine !== 'codex' ? createCanUseTool({ agent, conversationId, broker: this.deps.approvals, db }) : undefined;
    const session = db.getSession(conversationId, agentId, scope);
    const turnId = randomUUID();
    const abort = new AbortController();
    if (!this.running.has(conversationId)) this.running.set(conversationId, new Map());
    this.running.get(conversationId)!.set(agentId, { turnId, agentId, abort, stopped: false });
    bus.emit({ type: 'turn.started', turnId, conversationId, agentId });
    const runOnce = async (sessionId: string | null, text = prompt) => {
      const cwd = this.workspaces.ensureCwd(conv, agent.slug);
      // The browser tool is Claude-only for now; a summary turn has no tools at all.
      const tools = this.deps.tools && agent.engine !== 'codex' && !opts.noTools ? this.deps.tools(cwd) : undefined;
      try {
        return await this.run({
          agent,
          cwd,
          prompt: text,
          sessionId,
          userName: this.userName(),
          memoryDir,
          team,
          uploadsDir: join(this.deps.dataDir, 'uploads'),
          toolImagesDir: join(this.deps.dataDir, 'screenshots'),
          tools,
          signal: abort.signal,
          canUseTool,
          onEvent: (e) => {
            if (e.type === 'delta') bus.emit({ type: 'turn.delta', turnId, text: e.text });
            else bus.emit({ type: 'turn.block', turnId, block: e.block });
          },
        });
      } finally {
        await tools?.close();
      }
    };

    // A session id from the other engine (the agent switched engines by a hand edit) can't be resumed.
    const storedSessionId = session?.claudeSessionId && isCodexSession(session.claudeSessionId) === (agent.engine === 'codex') ? session.claudeSessionId : null;
    // ensureCwd may throw (branch is main, git failed): route that through the same error path as a failed turn.
    const done = Promise.resolve().then(() => runOnce(storedSessionId))
      .then(async (first) => {
        // A stored id that no longer resolves means "start over" (MEMORY.md is re-injected).
        if (storedSessionId && first.sessionNotFound) {
          db.upsertSession({ conversationId, agentId, workspaceId: scope, claudeSessionId: null, costUsd: 0 });
          return { result: await runOnce(null, opts.freshPrompt?.() ?? prompt), priorTotal: 0 };
        }
        const priorTotal = storedSessionId && storedSessionId === first.sessionId ? session!.costUsd : 0;
        return { result: first, priorTotal };
      })
      .then(({ result, priorTotal }) => {
        // The Claude SDK reports a running total for a resumed session, so the turn's own cost is the delta.
        // Codex reports no dollar cost (it bills a ChatGPT plan): the message stores none.
        const turnCost = result.costUsd === null ? null : Math.max(0, result.costUsd - priorTotal);
        result.turnCostUsd = turnCost;
        if (result.sessionId) db.upsertSession({ conversationId, agentId, workspaceId: scope, claudeSessionId: result.sessionId, costUsd: result.costUsd ?? 0 });
        const shaped = opts.finalize && !result.error && !this.wasStopped(conversationId, turnId) ? opts.finalize(result) : null;
        let messageId: string | null = null;
        if (shaped === 'drop') {
          bus.emit({ type: 'turn.silent', turnId, conversationId });
        } else if (result.blocks.length || result.text) {
          const text = shaped ? shaped.text : result.text;
          const blocks = shaped ? [...result.blocks.filter((b) => b.type !== 'text'), { type: 'text' as const, text }] : result.blocks;
          const message = db.insertMessage({
            conversationId, sender: 'agent', agentId, kind: shaped?.kind ?? 'chat', text, blocks, costUsd: turnCost,
          });
          messageId = message.id;
          bus.emit({ type: 'turn.done', turnId, message });
        }
        if (result.usage) db.usage.record({ conversationId, agentId, messageId, kind: opts.usageKind, usage: result.usage, costUsd: turnCost });
        if (team && teamBefore) this.noteTeamEdits(conversationId, agent.name, team, teamBefore, result.blocks);
        if (this.wasStopped(conversationId, turnId)) { result.stopped = true; this.stopped(conversationId, agentId, turnId); }
        else if (result.error) this.fail(conversationId, agentId, turnId, result.error);
        else if (!result.blocks.length && !result.text) this.fail(conversationId, agentId, turnId, 'Agent returned no output');
        return result;
      })
      .catch((err: unknown) => {
        // Reporting the error can itself fail (the db is closing); log it rather than leave an unhandled rejection.
        try {
          if (this.wasStopped(conversationId, turnId)) this.stopped(conversationId, agentId, turnId);
          else this.fail(conversationId, agentId, turnId, err instanceof Error ? err.message : String(err));
        } catch (reportErr) {
          console.error('Could not report a failed turn:', reportErr, 'original error:', err);
        }
        return null;
      })
      .finally(() => {
        const byAgent = this.running.get(conversationId);
        byAgent?.delete(agentId);
        if (byAgent && byAgent.size === 0) this.running.delete(conversationId);
      });

    return { turnId, done };
  }

  /** The team notes of the workspace a conversation's turns run in (none for a DM pointed at another folder). */
  teamFor(conv: Parameters<WorkspaceService['targetFor']>[0]): TeamMemoryRef | null {
    const id = this.workspaces.targetFor(conv).workspaceId;
    const ws = id ? this.deps.db.getWorkspace(id) : null;
    return ws ? teamRef(this.deps.dataDir, ws) : null;
  }

  /** "Builder updated team memory: TEAM.md, topics/deploy.md." when the turn changed the team folder. Another agent in
   *  the same workspace may have written at the same time, so the change only counts when this turn's tool calls name
   *  the team folder. */
  private noteTeamEdits(conversationId: string, agentName: string, team: TeamMemoryRef, before: Map<string, string>, blocks: RunTurnResult['blocks']): void {
    const changed = changedFiles(before, snapshotDir(team.dir));
    if (!changed.length) return;
    const touched = blocks.some((b) => b.type === 'tool_use' && JSON.stringify(b.input ?? '').includes(team.dir));
    if (!touched) return;
    const list = changed.length > 4 ? `${changed.slice(0, 4).join(', ')} and ${changed.length - 4} more` : changed.join(', ');
    const message = this.deps.db.insertMessage({ conversationId, sender: 'system', text: `${agentName} updated team memory: ${list}.` });
    this.deps.bus.emit({ type: 'message.created', message });
  }

  private wasStopped(conversationId: string, turnId: string): boolean {
    return [...(this.running.get(conversationId)?.values() ?? [])].some((r) => r.turnId === turnId && r.stopped);
  }

  private stopped(conversationId: string, agentId: string, turnId: string) {
    const agent = this.deps.db.getAgent(agentId);
    const message = this.deps.db.insertMessage({ conversationId, sender: 'system', text: `${agent?.name ?? 'Agent'} was stopped.` });
    this.deps.bus.emit({ type: 'message.created', message });
    this.deps.bus.emit({ type: 'turn.error', turnId, conversationId, error: 'stopped' });
  }

  private fail(conversationId: string, agentId: string, turnId: string, error: string) {
    const agent = this.deps.db.getAgent(agentId);
    const message = this.deps.db.insertMessage({
      conversationId, sender: 'system', text: `${agent?.name ?? 'Agent'} turn ended with an error: ${error}`,
    });
    this.deps.bus.emit({ type: 'message.created', message });
    this.deps.bus.emit({ type: 'turn.error', turnId, conversationId, error });
  }
}
