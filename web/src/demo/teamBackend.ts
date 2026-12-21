/** The team demo's pretend server (/team-demo.html): the Manager and the three starter agents in a work channel of a
 *  demo project, kept in memory. Sending a message there plays the scripted round (teamRound.ts). Nothing reaches the
 *  API or a model. Anything it doesn't know answers 501. */
import {
  BUILT_IN_TEMPLATES, DEFAULT_MANAGER_NAME, PM_ID, PORTRAIT_AVATAR, STARTER_AGENTS,
  type Agent, type ConversationWithMembers, type Message, type ServerEvent, type Task, type WorkspaceInfo,
} from 'shared';
import type { Reply } from './channelStage.ts';
import { createTeamRound } from './teamRound.ts';
import * as S from './teamScript.ts';

type Body = Record<string, any>;
export type { Reply };
const ok = (data: unknown = {}): Reply => ({ status: 200, data });
const no = (status: number, error: string): Reply => ({ status, data: { error } });

export function createTeamBackend(emit: (e: ServerEvent) => void, speed: number) {
  let serial = 0;
  const id = (prefix: string) => `demo-${prefix}-${++serial}`;
  const now = () => new Date().toISOString();

  const agent = (fields: Partial<Agent> & { id: string; name: string }): Agent => ({
    slug: fields.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), avatar: PORTRAIT_AVATAR, description: '', persona: '',
    language: null, replyLength: 'medium', tone: null, engine: 'claude', model: 'sonnet', sandbox: 'workspace-write',
    networkAccess: false, mindId: null, disallowedTools: [], askPatterns: [], alwaysAllow: [], maxBudgetUsd: null,
    createdAt: now(), updatedAt: now(), ...fields,
  });
  const oscar = agent({
    id: PM_ID, name: DEFAULT_MANAGER_NAME, role: 'Manager', admin: true, portrait: 'oscar-yip.webp',
    description: 'Coordinates your agents and keeps you up to date on their work.',
  });
  // The scripted round's three starters, by name (the first-run pool has more). Onboarding gives the starters their
  // portraits, not the templates' emoji.
  const starter = (id: string, name: string) => {
    const { agent: a } = STARTER_AGENTS.find(({ agent: candidate }) => candidate.name === name)!;
    return agent({ ...a, id, avatar: PORTRAIT_AVATAR });
  };
  const design = starter('design', 'Design Engineer'), visual = starter('visual', 'Visual Designer'), qa = starter('qa', 'QA Reviewer');
  const agents: Agent[] = [oscar, design, visual, qa];

  const ws: WorkspaceInfo = {
    id: 'demo-project', name: S.PROJECT.name, path: S.PROJECT.path, color: 'var(--accent)', logo: '', position: 1,
    createdAt: now(), isGit: true, branch: 'main', missing: false,
  };
  const conv = (fields: Partial<ConversationWithMembers> & { id: string; kind: 'direct' | 'group'; title: string }): ConversationWithMembers => ({
    maxAgentTurns: 12, maxCostUsd: null, mode: 'work', discussRounds: 1, orchestratorId: null, workspaceId: null,
    branch: null, starred: false, position: ++serial, archivedAt: null, createdAt: now(), members: [], taskId: null,
    lastMessageAt: null, ...fields,
  });
  const general = conv({ id: 'demo-general', kind: 'group', title: 'general', workspaceId: ws.id, isMain: true, members: agents, orchestratorId: PM_ID });
  const channel = conv({
    id: 'demo-channel', kind: 'group', title: S.CHANNEL, workspaceId: ws.id, branch: S.BRANCH, members: [oscar],
    orchestratorId: PM_ID, taskId: 'demo-task',
  });
  const conversations: ConversationWithMembers[] = [
    ...agents.map((a) => conv({ id: `dm-${a.id}`, kind: 'direct', title: a.name, members: [a] })),
    general, channel,
  ];
  const task: Task = {
    id: 'demo-task', workspaceId: ws.id, title: S.TASK_TITLE, description: S.REQUEST, status: 'in_progress', assignee: null,
    priority: 'high', branch: S.BRANCH, conversationId: channel.id, position: 1, prUrl: null, lastReport: null,
    startError: null, archivedAt: null, channel: { memberIds: [PM_ID], costUsd: 0 }, createdAt: now(), updatedAt: now(),
  };
  const tasks: Task[] = [task];
  const messages: Record<string, Message[]> = {};
  const store = (message: Message) => {
    (messages[message.conversationId] ??= []).push(message);
    const c = conversations.find((x) => x.id === message.conversationId);
    if (c) c.lastMessageAt = message.createdAt;
  };
  const say = (conversationId: string, sender: Message['sender'], text: string, agentId: string | null = null) => {
    const message: Message = {
      id: id('message'), conversationId, sender, agentId, kind: 'chat', text, blocks: [{ type: 'text', text }],
      costUsd: null, createdAt: now(),
    };
    store(message);
    emit({ type: 'message.created', message });
    return message;
  };

  const noUsage = { costUsd: 0, turns: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
  const noMemory = { indexChars: 0, indexLines: 0, topics: [], totalChars: 0, problems: [], limits: { indexLines: 200, indexChars: 25000, totalChars: 100000 } };
  const noEngine = { available: false, version: null, authMode: null, models: [], reason: 'Not available in the demo.' };
  const round = createTeamRound({ emit, speed, id, store, channel, task, projectPath: S.PROJECT.path, team: { oscar, design, visual, qa } });

  const handle = (method: string, url: URL, body: Body): Reply => {
    const path = url.pathname.replace(/^\/api\//, '');
    const [root, key, sub] = path.split('/');
    const is = (m: string, p: string) => method === m && path === p;
    const fromRound = round.handle(method, url, body);
    if (fromRound) return fromRound;
    if (is('GET', 'local-file')) return no(404, 'This file was moved or deleted.');
    if (root === 'workspaces' && sub === 'worktrees') return ok(round.worktree());

    if (is('GET', 'setup')) return ok({ page: 'app', guidedStep: null, conversationId: null, chiefEngine: 'claude' });
    if (is('GET', 'conversations')) return ok(conversations);
    if (is('GET', 'agents')) return ok(agents);
    if (is('GET', 'unread')) return ok({});
    if (is('GET', 'queues')) return ok({ [channel.id]: round.queue() });
    if (is('GET', 'agents-last-used')) return ok({});
    if (is('GET', 'activity') || is('GET', 'portraits')) return ok([]);
    if (root === 'activity' && method === 'POST') return ok({ ids: [] });
    if (is('GET', 'sync')) return ok({ state: 'off', message: null, lastSyncAt: null, otherMachine: null });
    if (is('GET', 'search')) return ok([]);
    if (is('GET', 'templates')) return ok({ templates: BUILT_IN_TEMPLATES });
    if (is('GET', 'engines')) return ok({ codex: noEngine, gemini: noEngine, grok: noEngine, muse: noEngine, minds: { available: false, version: null, minds: [], reason: noEngine.reason } });
    if (is('GET', 'overview')) return ok({ period: url.searchParams.get('period'), usd: task.channel?.costUsd ?? 0, replies: 0, finishedTasks: 0, channels: [], direct: { usd: 0, replies: 0 } });
    if (root === 'settings' && key === 'project-location') return ok({ path: '/Users/you/Projects', defaultPath: '/Users/you/Projects' });
    if (is('GET', 'profile')) return ok({ displayName: 'You', avatar: 'tpl:initials' });

    if (is('GET', 'workspaces')) return ok({ workspaces: [ws], legacyWorktrees: [] });
    if (root === 'workspaces' && sub === 'tasks' && method === 'GET') return ok(tasks.filter((t) => t.workspaceId === key));
    if (is('GET', 'tasks')) return ok(tasks);

    if (root === 'agents') {
      const a = agents.find((x) => x.id === key);
      if (!a) return no(404, 'not found');
      if (sub === 'overview') return ok({ usage: noUsage, cost: { totalUsd: 0, last7dUsd: 0, replies: 0, byConversation: [] }, recent: [], tasks: { open: task.status === 'done' ? [] : [task], done: task.status === 'done' ? [task] : [] } });
      if (sub === 'memory' && method === 'GET') return ok({ text: '', status: noMemory });
      if (!sub && method === 'GET') return ok(a);
    }

    if (root === 'conversations') {
      const c = conversations.find((x) => x.id === key);
      if (!c) return no(404, 'not found');
      if (sub === 'messages' && method === 'GET') return ok(messages[key] ?? []);
      if (sub === 'messages' && method === 'POST') {
        const text = String(body.text ?? '').trim();
        const message = say(key, 'user', text);
        if (c.id === channel.id) void round.play();
        else if (c.kind === 'direct' || c.isMain) {
          const replier = c.kind === 'direct' ? c.members[0] : oscar;
          setTimeout(() => say(key, 'agent', `This is a demo, so no agent is running here. Head to #${S.CHANNEL} to watch the team work.`, replier.id), 900 / speed);
        }
        return ok({ message });
      }
      if (sub === 'approvals' || sub === 'handovers') return ok([]);
      if (sub === 'read') return ok({ lastReadSeq: 0 });
      if (sub === 'target') return ok({ cwd: S.PROJECT.path, mode: 'dir', workspaceId: c.workspaceId, branch: null, warning: null });
      if (sub === 'summary') return ok({ summary: null });
      if (sub === 'usage') return ok({ totals: noUsage, byAgent: [], summaryThreshold: 100000 });
      if (sub === 'session-review') return ok({ status: 'unavailable' });
      if (sub === 'archive-offer') return ok({ ready: false });
      if (!sub && method === 'PUT') { Object.assign(c, body); return ok(c); }
    }

    return no(501, 'Not part of this demo.');
  };

  return { handle, play: round.play, onFinished: round.onFinished, channelId: channel.id, request: S.REQUEST };
}
