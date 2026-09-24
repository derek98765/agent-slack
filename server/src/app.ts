import { Hono } from 'hono';
import { mkdirSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import type { Db } from './db.ts';
import { readMemory, writeMemory } from './memory.ts';
import type { EventBus } from './events.ts';
import { isLocalOrigin } from './origin.ts';
import { TurnBusyError, type TurnCoordinator } from './turns.ts';

export interface AppDeps {
  db: Db;
  bus: EventBus;
  turns: TurnCoordinator;
}

type AgentBody = {
  name?: unknown; avatar?: unknown; persona?: unknown; model?: unknown; workingDir?: unknown;
  askPatterns?: unknown; disallowedTools?: unknown; maxBudgetUsd?: unknown;
};
const strList = (v: unknown): string[] | undefined =>
  Array.isArray(v) && v.every((x) => typeof x === 'string') ? v : undefined;

/** Validates an agent body. `partial` allows omitted fields (PUT). Returns { error } or { patch }. */
function parseAgentBody(b: AgentBody, partial: boolean): { error: string } | { patch: Record<string, unknown> } {
  const patch: Record<string, unknown> = {};
  if (b.name !== undefined || !partial) {
    if (typeof b.name !== 'string' || !b.name.trim()) return { error: 'name is required' };
    patch.name = b.name.trim();
  }
  if (b.workingDir !== undefined || !partial) {
    if (typeof b.workingDir !== 'string' || !isAbsolute(b.workingDir)) return { error: 'workingDir must be an absolute path' };
    patch.workingDir = b.workingDir;
  }
  if (b.avatar !== undefined) patch.avatar = String(b.avatar).trim() || '🤖';
  if (b.persona !== undefined) patch.persona = String(b.persona);
  if (b.model !== undefined) patch.model = b.model ? String(b.model) : null;
  if (b.askPatterns !== undefined) { const l = strList(b.askPatterns); if (!l) return { error: 'askPatterns must be a string array' }; patch.askPatterns = l; }
  if (b.disallowedTools !== undefined) { const l = strList(b.disallowedTools); if (!l) return { error: 'disallowedTools must be a string array' }; patch.disallowedTools = l; }
  if (b.maxBudgetUsd !== undefined) {
    if (b.maxBudgetUsd !== null && (typeof b.maxBudgetUsd !== 'number' || b.maxBudgetUsd < 0)) return { error: 'maxBudgetUsd must be a non-negative number or null' };
    patch.maxBudgetUsd = b.maxBudgetUsd;
  }
  return { patch };
}

/** mkdir -p that reports a user-facing reason instead of a bare 500. */
function ensureDir(dir: string): string | null {
  try { mkdirSync(dir, { recursive: true }); return null; }
  catch (e) { return `could not create working directory: ${e instanceof Error ? e.message : String(e)}`; }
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

  app.post('/api/agents', async (c) => {
    const parsed = parseAgentBody((await c.req.json().catch(() => ({}))) as AgentBody, false);
    if ('error' in parsed) return c.json({ error: parsed.error }, 400);
    const dirError = ensureDir(parsed.patch.workingDir as string);
    if (dirError) return c.json({ error: dirError }, 400);
    const agent = db.createAgent(parsed.patch as { name: string; workingDir: string });
    const conversation = db.createConversation({ kind: 'direct', title: agent.name });
    db.addMember(conversation.id, agent.id);
    return c.json({ agent, conversation: db.getConversation(conversation.id) }, 201);
  });

  app.put('/api/agents/:id', async (c) => {
    if (!db.getAgent(c.req.param('id'))) return c.json({ error: 'not found' }, 404);
    const parsed = parseAgentBody((await c.req.json().catch(() => ({}))) as AgentBody, true);
    if ('error' in parsed) return c.json({ error: parsed.error }, 400);
    if (parsed.patch.workingDir) {
      const dirError = ensureDir(parsed.patch.workingDir as string);
      if (dirError) return c.json({ error: dirError }, 400);
    }
    const agent = db.updateAgent(c.req.param('id'), parsed.patch)!;
    if (parsed.patch.name) db.renameDirectConversations(agent.id, agent.name);
    return c.json(agent);
  });

  app.delete('/api/agents/:id', (c) => {
    const id = c.req.param('id');
    if (!db.getAgent(id)) return c.json({ error: 'not found' }, 404);
    if (turns.isAgentBusy(id)) return c.json({ error: 'agent has a turn running' }, 409);
    db.deleteAgent(id);
    return c.body(null, 204);
  });

  app.get('/api/agents/:id/memory', (c) => {
    if (!db.getAgent(c.req.param('id'))) return c.json({ error: 'not found' }, 404);
    return c.json({ text: readMemory(turns.agentMemoryDir(c.req.param('id'))) });
  });

  app.put('/api/agents/:id/memory', async (c) => {
    if (!db.getAgent(c.req.param('id'))) return c.json({ error: 'not found' }, 404);
    const body = (await c.req.json().catch(() => ({}))) as { text?: unknown };
    if (typeof body.text !== 'string') return c.json({ error: 'text must be a string' }, 400);
    writeMemory(turns.agentMemoryDir(c.req.param('id')), body.text);
    return c.json({ text: body.text });
  });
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

  app.delete('/api/conversations/:id/messages', (c) => {
    const conv = db.getConversation(c.req.param('id'));
    if (!conv) return c.json({ error: 'not found' }, 404);
    if (turns.isBusy(conv.id)) return c.json({ error: 'a turn is already running' }, 409);
    db.deleteMessages(conv.id);
    db.resetSessions(conv.id);
    bus.emit({ type: 'conversation.cleared', conversationId: conv.id });
    return c.body(null, 204);
  });

  app.get('/api/search', (c) => {
    const titles = new Map(db.listConversations().map((cv) => [cv.id, cv.title]));
    return c.json(db.searchMessages(c.req.query('q') ?? '').map((message) => ({ message, conversationTitle: titles.get(message.conversationId) ?? '' })));
  });

  return app;
}
