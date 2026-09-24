import { Hono } from 'hono';
import type { Db } from './db.ts';
import type { EventBus } from './events.ts';
import { isLocalOrigin } from './origin.ts';
import { TurnBusyError, type TurnCoordinator } from './turns.ts';

export interface AppDeps {
  db: Db;
  bus: EventBus;
  turns: TurnCoordinator;
}

export function createApp({ db, bus, turns }: AppDeps): Hono {
  const app = new Hono();

  // Local-only app: refuse cross-site requests from other origins and non-JSON bodies (CSRF guard).
  app.use('*', async (c, next) => {
    if (!isLocalOrigin(c.req.header('origin'))) return c.json({ error: 'forbidden origin' }, 403);
    if (c.req.method !== 'GET' && !(c.req.header('content-type') ?? '').startsWith('application/json')) {
      return c.json({ error: 'content-type must be application/json' }, 415);
    }
    await next();
  });

  app.get('/api/health', (c) => c.json({ ok: true }));
  app.get('/api/agents', (c) => c.json(db.listAgents()));
  app.get('/api/conversations', (c) => c.json(db.listConversations()));

  app.get('/api/conversations/:id/messages', (c) => {
    const conv = db.getConversation(c.req.param('id'));
    if (!conv) return c.json({ error: 'not found' }, 404);
    return c.json(db.listMessages(conv.id));
  });

  app.post('/api/conversations/:id/messages', async (c) => {
    const conv = db.getConversation(c.req.param('id'));
    if (!conv) return c.json({ error: 'not found' }, 404);
    const body = (await c.req.json().catch(() => ({}))) as { text?: unknown };
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    if (!text) return c.json({ error: 'text is required' }, 400);
    if (turns.isBusy(conv.id)) return c.json({ error: 'a turn is already running' }, 409);

    const message = db.insertMessage({ conversationId: conv.id, sender: 'user', text });
    bus.emit({ type: 'message.created', message });

    // Stage 1: direct chat only. The single member replies.
    const agent = conv.members[0];
    let turnId: string | null = null;
    if (agent) {
      try {
        turnId = turns.startTurn(conv.id, agent.id, text);
      } catch (e) {
        if (e instanceof TurnBusyError) return c.json({ error: e.message }, 409);
        throw e;
      }
    }
    return c.json({ message, turnId }, 201);
  });

  app.get('/api/search', (c) => c.json(db.searchMessages(c.req.query('q') ?? '')));

  return app;
}
