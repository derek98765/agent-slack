import { reduceLiveTurns, type LiveTurn, type ServerEvent } from 'shared';
import { TeamRounds } from './teamRounds.ts';

export class EventBus {
  private listeners = new Set<(e: ServerEvent) => void>();
  private liveTurns: Record<string, LiveTurn> = {};
  readonly teams = new TeamRounds((round) => this.emit({ type: 'team.round', round }));

  emit(e: ServerEvent): void {
    this.liveTurns = reduceLiveTurns(this.liveTurns, e);
    for (const l of this.listeners) l(e);
    if (e.type === 'turn.started') this.teams.start(e.conversationId, e.agentId, e.turnId, e.startedAt ?? new Date().toISOString());
    if (e.type === 'turn.done') this.teams.finish(e.turnId, e.outcome ?? 'done', new Date().toISOString(), e.message.id);
    if (e.type === 'turn.silent') this.teams.finish(e.turnId, 'done', new Date().toISOString());
    if (e.type === 'turn.error') this.teams.finish(e.turnId, e.error === 'stopped' ? 'stopped' : 'failed', new Date().toISOString());
    if (e.type === 'conversation.deleted' || e.type === 'conversation.cleared') this.teams.clear(e.conversationId);
  }

  liveTurnSnapshot(): ServerEvent {
    const teamRounds = this.teams.all();
    return { type: 'turn.snapshot', turns: Object.values(this.liveTurns), ...(teamRounds.length ? { teamRounds } : {}) };
  }

  hasLiveTurn(turnId: string): boolean {
    return !!this.liveTurns[turnId];
  }

  subscribe(fn: (e: ServerEvent) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}
