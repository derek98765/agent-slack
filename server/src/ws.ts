import type { Server } from 'node:http';
import { WebSocketServer } from 'ws';
import type { EventBus } from './events.ts';
import { isLocalOrigin } from './origin.ts';

export function attachWebSocket(server: Server, bus: EventBus): WebSocketServer {
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    verifyClient: (info: { origin: string }) => isLocalOrigin(info.origin),
  });
  // Capture and queue the first frame synchronously. Later broadcasts are ordered after it on this socket.
  wss.on('connection', (client) => client.send(JSON.stringify(bus.liveTurnSnapshot())));
  const unsubscribe = bus.subscribe((event) => {
    const payload = JSON.stringify(event);
    for (const client of wss.clients) if (client.readyState === client.OPEN) client.send(payload);
  });
  wss.on('close', unsubscribe);
  return wss;
}
