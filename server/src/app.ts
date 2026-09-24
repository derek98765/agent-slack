import { Hono } from 'hono';
import { mkdirSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import type { Db } from './db.ts';
import { readMemory, writeMemory } from './memory.ts';
import type { EventBus } from './events.ts';
import { isLocalOrigin } from './origin.ts';
import type { Orchestrator } from './orchestrator.ts';
import { ApprovalResolvedError, type ApprovalBroker } from './permissions.ts';
import type { TurnCoordinator } from './turns.ts';
import { ImportError, importAgents, listCandidates } from './importer.ts';
import { PM_ID } from './seed.ts';
import { addWorktree, isGitRepo, removeWorktree } from './worktrees.ts';

export interface AppDeps {
  db: Db;
  bus: EventBus;
  turns: TurnCoordinator;
  orchestrator: Orchestrator;
  approvals: ApprovalBroker;
  /** Worktrees are created under <dataDir>/worktrees/<agent-id>. */
  dataDir: string;
  /** Where Claude Code subagent files are read from for import (normally ~/.claude/agents). */
  importDir: string;
}

type AgentBody = {
  name?: unknown; avatar?: unknown; description?: unknown; persona?: unknown; model?: unknown; workingDir?: unknown;
  askPatterns?: unknown; disallowedTools?: unknown; maxBudgetUsd?: unknown;
  isolation?: unknown; repoPath?: unknown; branch?: unknown;
};
const strList = (v: unknown): string[] | undefined =>
  Array.isArray(v) && v.every((x) => typeof x === 'string') ? v : undefined;

/** Validates an agent body. `partial` allows omitted fields (PUT). Returns { error } or { patch }.
 *  A worktree agent needs a repoPath instead of a workingDir; the route fills workingDir in after `git worktree add`. */
function parseAgentBody(b: AgentBody, partial: boolean): { error: string } | { patch: Record<string, unknown> } {
  const patch: Record<string, unknown> = {};
  if (b.name !== undefined || !partial) {
    if (typeof b.name !== 'string' || !b.name.trim()) return { error: 'name is required' };
    patch.name = b.name.trim();
  }
  if (b.isolation !== undefined) {
    if (b.isolation !== 'dir' && b.isolation !== 'worktree') return { error: 'isolation must be dir or worktree' };
    patch.isolation = b.isolation;
  }
  if (patch.isolation === 'worktree') {
    if (typeof b.repoPath !== 'string' || !isAbsolute(b.repoPath)) return { error: 'repoPath must be an absolute path to a git repository' };
    if (!isGitRepo(b.repoPath)) return { error: `repoPath is not a git repository: ${b.repoPath}` };
    patch.repoPath = b.repoPath;
    if (typeof b.branch === 'string' && b.branch.trim()) {
      if (!/^[\w][\w./-]*$/.test(b.branch.trim()) || b.branch.includes('..')) return { error: 'branch must be a valid git branch name' };
      patch.branch = b.branch.trim();
    }
  } else if (b.workingDir !== undefined || !partial) {
    if (typeof b.workingDir !== 'string' || !isAbsolute(b.workingDir)) return { error: 'workingDir must be an absolute path' };
    patch.workingDir = b.workingDir;
  }
  if (b.avatar !== undefined) patch.avatar = String(b.avatar).trim() || '🤖';
  if (b.description !== undefined) patch.description = String(b.description).replace(/\s+/g, ' ').trim();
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

export function createApp({ db, bus, turns, orchestrator, approvals, dataDir, importDir }: AppDeps): Hono {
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
    let agent;
    if (parsed.patch.isolation === 'worktree') {
      // The worktree path needs the agent id, so create the row first and roll it back if git refuses.
      const repoPath = parsed.patch.repoPath as string;
      agent = db.createAgent({ ...parsed.patch, workingDir: repoPath } as { name: string; workingDir: string });
      const branch = (parsed.patch.branch as string | undefined) ?? `agent/${agent.slug}`;
      const dir = join(dataDir, 'worktrees', agent.id);
      try { addWorktree({ repoPath, dir, branch }); }
      catch (e) { db.deleteAgent(agent.id); return c.json({ error: `could not create worktree: ${e instanceof Error ? e.message : String(e)}` }, 400); }
      agent = db.updateAgent(agent.id, { workingDir: dir, branch })!;
    } else {
      const dirError = ensureDir(parsed.patch.workingDir as string);
      if (dirError) return c.json({ error: dirError }, 400);
      agent = db.createAgent(parsed.patch as { name: string; workingDir: string });
    }
    const conversation = db.createConversation({ kind: 'direct', title: agent.name });
    db.addMember(conversation.id, agent.id);
    return c.json({ agent, conversation: db.getConversation(conversation.id) }, 201);
  });

  app.put('/api/agents/:id', async (c) => {
    const cur = db.getAgent(c.req.param('id'));
    if (!cur) return c.json({ error: 'not found' }, 404);
    const body = (await c.req.json().catch(() => ({}))) as AgentBody;
    // Isolation is decided at creation: switching modes or moving a worktree would mean re-running git.
    const same = (v: unknown, have: string | null) => v === undefined || v === have || (v === '' && have === null);
    if (!same(body.isolation, cur.isolation) || !same(body.repoPath, cur.repoPath) || !same(body.branch, cur.branch)) {
      return c.json({ error: 'isolation, repoPath and branch are fixed after creation; create a new agent instead' }, 400);
    }
    const parsed = parseAgentBody({ ...body, isolation: undefined, repoPath: undefined, branch: undefined }, true);
    if ('error' in parsed) return c.json({ error: parsed.error }, 400);
    if (cur.isolation === 'worktree') delete parsed.patch.workingDir;
    if (parsed.patch.workingDir) {
      const dirError = ensureDir(parsed.patch.workingDir as string);
      if (dirError) return c.json({ error: dirError }, 400);
    }
    const agent = db.updateAgent(cur.id, parsed.patch)!;
    if (parsed.patch.name) db.renameDirectConversations(agent.id, agent.name);
    return c.json(agent);
  });

  app.delete('/api/agents/:id', (c) => {
    const id = c.req.param('id');
    const agent = db.getAgent(id);
    if (!agent) return c.json({ error: 'not found' }, 404);
    if (id === PM_ID) return c.json({ error: 'the PM agent cannot be deleted; edit it instead' }, 400);
    if (turns.isAgentBusy(id)) return c.json({ error: 'agent has a turn running' }, 409);
    if (agent.isolation === 'worktree' && agent.repoPath) {
      // Best effort: a moved or deleted repo must not make the agent undeletable.
      try { removeWorktree({ repoPath: agent.repoPath, dir: agent.workingDir }); }
      catch (e) { console.error(`could not remove worktree ${agent.workingDir}:`, e instanceof Error ? e.message : e); }
    }
    db.deleteAgent(id);
    return c.body(null, 204);
  });

  app.get('/api/import/agents', (c) => c.json(listCandidates(importDir, db.listAgents())));

  app.post('/api/import/agents', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { files?: unknown; workingDir?: unknown };
    const files = Array.isArray(body.files) ? body.files.filter((f): f is string => typeof f === 'string') : [];
    if (!files.length) return c.json({ error: 'pick at least one agent file' }, 400);
    if (typeof body.workingDir !== 'string' || !isAbsolute(body.workingDir)) return c.json({ error: 'workingDir must be an absolute path' }, 400);
    const dirError = ensureDir(body.workingDir);
    if (dirError) return c.json({ error: dirError }, 400);
    try {
      return c.json(importAgents(db, importDir, files, body.workingDir), 201);
    } catch (e) {
      if (e instanceof ImportError) return c.json({ error: e.message }, 400);
      throw e;
    }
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

  app.post('/api/conversations', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { title?: unknown; memberIds?: unknown; orchestratorId?: unknown };
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    if (!title) return c.json({ error: 'title is required' }, 400);
    const ids = Array.isArray(body.memberIds) ? [...new Set(body.memberIds.filter((x): x is string => typeof x === 'string'))] : [];
    if (ids.length < 2) return c.json({ error: 'a channel needs at least 2 agents' }, 400);
    if (ids.some((id) => !db.getAgent(id))) return c.json({ error: 'unknown agent id' }, 400);
    const orchestratorId = body.orchestratorId == null ? null : body.orchestratorId;
    if (orchestratorId !== null && (typeof orchestratorId !== 'string' || !ids.includes(orchestratorId))) return c.json({ error: 'orchestratorId must be one of the members' }, 400);
    const conv = db.createConversation({ kind: 'group', title });
    for (const id of ids) db.addMember(conv.id, id);
    if (orchestratorId) db.updateConversation(conv.id, { orchestratorId });
    return c.json(db.getConversation(conv.id), 201);
  });

  app.put('/api/conversations/:id', async (c) => {
    const conv = db.getConversation(c.req.param('id'));
    if (!conv) return c.json({ error: 'not found' }, 404);
    const body = (await c.req.json().catch(() => ({}))) as { maxAgentTurns?: unknown; maxCostUsd?: unknown; orchestratorId?: unknown };
    const patch: { maxAgentTurns?: number; maxCostUsd?: number | null; orchestratorId?: string | null } = {};
    if (body.orchestratorId !== undefined) {
      const o = body.orchestratorId;
      if (o !== null && (typeof o !== 'string' || !conv.members.some((m) => m.id === o))) return c.json({ error: 'orchestratorId must be a member or null' }, 400);
      if (o !== null && conv.kind !== 'group') return c.json({ error: 'only channels have an orchestrator' }, 400);
      patch.orchestratorId = o;
    }
    if (body.maxAgentTurns !== undefined) {
      const n = body.maxAgentTurns;
      if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > 100) return c.json({ error: 'maxAgentTurns must be a whole number from 0 to 100' }, 400);
      patch.maxAgentTurns = n;
    }
    if (body.maxCostUsd !== undefined) {
      const n = body.maxCostUsd;
      if (n !== null && (typeof n !== 'number' || !Number.isFinite(n) || n < 0)) return c.json({ error: 'maxCostUsd must be a non-negative number or null' }, 400);
      patch.maxCostUsd = n;
    }
    db.updateConversation(conv.id, patch);
    return c.json(db.getConversation(conv.id));
  });

  app.delete('/api/conversations/:id', (c) => {
    const conv = db.getConversation(c.req.param('id'));
    if (!conv) return c.json({ error: 'not found' }, 404);
    // A direct chat is removed with its agent, unless the agent's file is already gone (then it is just clutter).
    if (conv.kind !== 'group' && conv.members.length) return c.json({ error: 'delete the agent to remove a direct chat' }, 400);
    if (turns.isBusy(conv.id) || orchestrator.isActive(conv.id)) return c.json({ error: 'agents are still replying' }, 409);
    db.deleteConversation(conv.id);
    return c.body(null, 204);
  });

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
    // Direct chats are one turn at a time; group posts queue and agents catch up in order.
    if (conv.kind === 'direct' && turns.isBusy(conv.id)) return c.json({ error: 'a turn is already running' }, 409);

    const message = db.insertMessage({ conversationId: conv.id, sender: 'user', text });
    bus.emit({ type: 'message.created', message });
    orchestrator.handleUserMessage(conv, message);
    return c.json({ message }, 201);
  });

  app.post('/api/conversations/:id/stop', (c) => {
    const conv = db.getConversation(c.req.param('id'));
    if (!conv) return c.json({ error: 'not found' }, 404);
    orchestrator.stop(conv.id);
    return c.body(null, 204);
  });

  app.delete('/api/conversations/:id/messages', (c) => {
    const conv = db.getConversation(c.req.param('id'));
    if (!conv) return c.json({ error: 'not found' }, 404);
    if (turns.isBusy(conv.id) || orchestrator.isActive(conv.id)) return c.json({ error: 'a turn is already running' }, 409);
    db.deleteMessages(conv.id);
    db.resetSessions(conv.id);
    bus.emit({ type: 'conversation.cleared', conversationId: conv.id });
    return c.body(null, 204);
  });

  app.get('/api/conversations/:id/approvals', (c) => {
    const conv = db.getConversation(c.req.param('id'));
    if (!conv) return c.json({ error: 'not found' }, 404);
    return c.json(approvals.pending(conv.id));
  });

  app.post('/api/approvals/:id', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { decision?: unknown };
    const decision = body.decision;
    if (decision !== 'allow' && decision !== 'always' && decision !== 'deny') return c.json({ error: 'decision must be allow, always, or deny' }, 400);
    try {
      const approval = approvals.resolve(c.req.param('id'), decision);
      return approval ? c.json(approval) : c.json({ error: 'not found' }, 404);
    } catch (e) {
      if (e instanceof ApprovalResolvedError) return c.json({ error: 'already answered' }, 409);
      throw e;
    }
  });

  app.get('/api/search', (c) => {
    const titles = new Map(db.listConversations().map((cv) => [cv.id, cv.title]));
    return c.json(db.searchMessages(c.req.query('q') ?? '').map((message) => ({ message, conversationTitle: titles.get(message.conversationId) ?? '' })));
  });

  return app;
}
