import { createServer } from 'node:http';
import { describe, expect, it } from 'vitest';
import { WebSocket, type WebSocketServer } from 'ws';
import type { ServerEvent } from 'shared';
import { EventBus } from '../src/events.ts';
import { attachWebSocket } from '../src/ws.ts';

describe('live turn reconnect', () => {
  function connect(wss: WebSocketServer) {
    // Exercise the connection and broadcast paths without binding a port.
    const frames: ServerEvent[] = [];
    const client = {
      OPEN: WebSocket.OPEN,
      readyState: WebSocket.OPEN,
      send: (payload: string) => frames.push(JSON.parse(payload)),
    } as unknown as WebSocket;
    wss.clients.add(client);
    wss.emit('connection', client);
    return { frames, disconnect: () => wss.clients.delete(client) };
  }

  it('sends only active traces as the first frame, then sends each new block once', () => {
    const bus = new EventBus();
    const wss = attachWebSocket(createServer(), bus);
    const original = connect(wss);
    const startedAt = '2026-12-05T02:00:00.000Z';
    const toolUse = { type: 'tool_use', id: 'read1', name: 'Read', input: {} } as const;
    const toolResult = { type: 'tool_result', toolUseId: 'read1', content: 'read result', isError: false } as const;
    bus.emit({ type: 'turn.started', turnId: 't1', conversationId: 'c', agentId: 'a', task: 'Review sign-in', startedAt });
    bus.emit({ type: 'turn.started', turnId: 't2', conversationId: 'c', agentId: 'b', startedAt });
    bus.emit({ type: 'turn.block', turnId: 't1', block: toolUse });
    original.disconnect();
    bus.emit({ type: 'turn.block', turnId: 't1', block: toolResult });
    bus.emit({ type: 'turn.delta', turnId: 't1', text: 'part' });
    bus.emit({ type: 'turn.silent', turnId: 't2', conversationId: 'c' });

    const resumed = connect(wss);
    bus.emit({ type: 'turn.delta', turnId: 't1', text: 'ial' });
    bus.emit({ type: 'turn.block', turnId: 't1', block: { type: 'text', text: 'partial' } });
    expect(resumed.frames).toEqual([
      { type: 'turn.snapshot', turns: [
        { turnId: 't1', conversationId: 'c', agentId: 'a', task: 'Review sign-in', startedAt, blocks: [toolUse, toolResult], liveText: 'part' },
      ] },
      { type: 'turn.delta', turnId: 't1', text: 'ial' },
      { type: 'turn.block', turnId: 't1', block: { type: 'text', text: 'partial' } },
    ]);
    bus.emit({ type: 'turn.error', turnId: 't1', conversationId: 'c', error: 'stopped' });
    const idle = connect(wss);
    expect(idle.frames).toEqual([{ type: 'turn.snapshot', turns: [] }]);
    resumed.disconnect();
    idle.disconnect();
    wss.close();
  });
});
