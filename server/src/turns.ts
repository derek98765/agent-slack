import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Db } from './db.ts';
import type { EventBus } from './events.ts';
import { runTurn, type RunTurnInput, type RunTurnResult } from './runner.ts';

export class TurnBusyError extends Error {
  constructor(conversationId: string) {
    super(`A turn is already running in conversation ${conversationId}`);
  }
}

export type RunFn = (input: RunTurnInput) => Promise<RunTurnResult>;

export interface TurnCoordinatorDeps {
  db: Db;
  bus: EventBus;
  dataDir: string;
  run?: RunFn;
}

export class TurnCoordinator {
  private running = new Map<string, { turnId: string; abort: AbortController }>();
  private readonly run: RunFn;

  constructor(private readonly deps: TurnCoordinatorDeps) {
    this.run = deps.run ?? ((i) => runTurn(i));
  }

  agentMemoryDir(agentId: string): string {
    const dir = join(this.deps.dataDir, 'agents', agentId);
    mkdirSync(dir, { recursive: true });
    return dir;
  }

  isBusy(conversationId: string): boolean {
    return this.running.has(conversationId);
  }

  stopAll(): void {
    for (const r of this.running.values()) r.abort.abort();
  }

  /** Starts a turn in the background and returns its id immediately. */
  startTurn(conversationId: string, agentId: string, prompt: string): string {
    if (this.running.has(conversationId)) throw new TurnBusyError(conversationId);
    const { db, bus } = this.deps;
    const agent = db.getAgent(agentId);
    if (!agent) throw new Error(`Unknown agent ${agentId}`);
    const turnId = randomUUID();
    const abort = new AbortController();
    this.running.set(conversationId, { turnId, abort });
    bus.emit({ type: 'turn.started', turnId, conversationId, agentId });

    const session = db.getSession(conversationId, agentId);
    void this.run({
      agent,
      prompt,
      sessionId: session?.claudeSessionId ?? null,
      memoryDir: this.agentMemoryDir(agentId),
      signal: abort.signal,
      onEvent: (e) => {
        if (e.type === 'delta') bus.emit({ type: 'turn.delta', turnId, text: e.text });
        else bus.emit({ type: 'turn.block', turnId, block: e.block });
      },
    })
      .then((result) => {
        // The SDK reports a running total for a resumed session, so the turn's own cost is the delta.
        const priorTotal = session?.claudeSessionId && session.claudeSessionId === result.sessionId ? session.costUsd : 0;
        const turnCost = Math.max(0, result.costUsd - priorTotal);
        db.upsertSession({ conversationId, agentId, claudeSessionId: result.sessionId, costUsd: result.costUsd });
        if (result.blocks.length || result.text) {
          const message = db.insertMessage({
            conversationId, sender: 'agent', agentId, text: result.text, blocks: result.blocks, costUsd: turnCost,
          });
          bus.emit({ type: 'turn.done', turnId, message });
        }
        if (result.error) this.fail(conversationId, agentId, turnId, result.error);
        else if (!result.blocks.length && !result.text) this.fail(conversationId, agentId, turnId, 'Agent returned no output');
      })
      .catch((err: unknown) => this.fail(conversationId, agentId, turnId, err instanceof Error ? err.message : String(err)))
      .finally(() => this.running.delete(conversationId));

    return turnId;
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
