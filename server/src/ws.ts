import type { Server } from 'node:http';
import { WebSocketServer } from 'ws';
import type { EventBus } from './events.ts';

export function attachWebSocket(server: Server, bus: EventBus): WebSocketServer {
  const wss = new WebSocketServer({ server, path: '/ws' });
  bus.subscribe((event) => {
    const payload = JSON.stringify(event);
    for (const client of wss.clients) if (client.readyState === client.OPEN) client.send(payload);
  });
  return wss;
}
