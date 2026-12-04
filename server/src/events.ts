import { reduceLiveTurns, type LiveTurn, type ServerEvent } from 'shared';

export class EventBus {
  private listeners = new Set<(e: ServerEvent) => void>();
  private liveTurns: Record<string, LiveTurn> = {};

  emit(e: ServerEvent): void {
    this.liveTurns = reduceLiveTurns(this.liveTurns, e);
    for (const l of this.listeners) l(e);
  }

  liveTurnSnapshot(): ServerEvent {
    return { type: 'turn.snapshot', turns: Object.values(this.liveTurns) };
  }

  hasLiveTurn(turnId: string): boolean {
    return !!this.liveTurns[turnId];
  }

  subscribe(fn: (e: ServerEvent) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}
