import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ServerEvent } from 'shared';
import { connectWebSocket, serverEventListeners, useStore } from '../src/store.ts';

class FakeSocket {
  static last: FakeSocket;
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  constructor() { FakeSocket.last = this; }
  close() {}
  send(e: ServerEvent) { this.onmessage?.({ data: JSON.stringify(e) }); }
}

describe('streamed text', () => {
  const seen: ServerEvent[] = [];
  const listen = (e: ServerEvent) => { seen.push(e); };
  let disconnect: () => void;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('WebSocket', FakeSocket);
    vi.stubGlobal('location', { protocol: 'http:', host: 'localhost' });
    seen.length = 0;
    serverEventListeners.add(listen);
    disconnect = connectWebSocket();
  });
  afterEach(() => {
    disconnect();
    serverEventListeners.delete(listen);
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('reaches the app as one piece per turn, not one per chunk', () => {
    const ws = FakeSocket.last;
    ws.send({ type: 'turn.started', turnId: 'b1', conversationId: 'c-batch', agentId: 'a1' });
    ws.send({ type: 'turn.started', turnId: 'b2', conversationId: 'c-batch', agentId: 'a2' });
    for (const text of ['Hel', 'lo', ' there']) ws.send({ type: 'turn.delta', turnId: 'b1', text });
    ws.send({ type: 'turn.delta', turnId: 'b2', text: 'Hi' });
    expect(useStore.getState().liveTurns.b1.liveText).toBe('');
    vi.advanceTimersByTime(60);
    expect(seen.filter((e) => e.type === 'turn.delta')).toEqual([
      { type: 'turn.delta', turnId: 'b1', text: 'Hello there' },
      { type: 'turn.delta', turnId: 'b2', text: 'Hi' },
    ]);
    expect(useStore.getState().liveTurns.b1.liveText).toBe('Hello there');
  });

  it('comes before the next event, so a block or the end never overtakes it', () => {
    const ws = FakeSocket.last;
    ws.send({ type: 'turn.started', turnId: 'b3', conversationId: 'c-batch', agentId: 'a1' });
    ws.send({ type: 'turn.delta', turnId: 'b3', text: 'Done.' });
    ws.send({ type: 'turn.block', turnId: 'b3', block: { type: 'text', text: 'Done.' } });
    expect(seen.slice(-2).map((e) => e.type)).toEqual(['turn.delta', 'turn.block']);
    // The paragraph is finished: its text is now a block and the live text starts again.
    expect(useStore.getState().liveTurns.b3.liveText).toBe('');
    vi.advanceTimersByTime(60);
    expect(seen.filter((e) => e.type === 'turn.delta')).toHaveLength(1);
  });
});
