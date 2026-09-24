import type { ServerEvent } from 'shared';

export class EventBus {
  private listeners = new Set<(e: ServerEvent) => void>();
  emit(e: ServerEvent): void {
    for (const l of this.listeners) l(e);
  }
  subscribe(fn: (e: ServerEvent) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}
