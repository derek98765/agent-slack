/** The demo's pretend server: just enough of the API, kept in memory, to walk through first run. It copies what
 *  server/src/firstRun.ts creates. Anything it doesn't know answers 501. */
import {
  BUILT_IN_TEMPLATES, CLAUDE_MODELS, DEFAULT_MANAGER_NAME, FIRST_CHAT_TASK_PROMPT, MAX_DISPLAY_NAME, MUSE_INSTALL, MUSE_MODELS, PM_ID, PORTRAIT_AVATAR,
  STARTER_AGENTS, TEAM_PACKS, firstChatTeamOffer, firstChatWelcome, sameAgentName, setupNameAnswer,
  type Agent, type ConversationWithMembers, type Message, type ServerEvent, type SetupDraft, type SetupProviders,
  type Task, type TipKind, type UserProfile, type WorkspaceInfo,
} from 'shared';

export const STEPS = [
  { id: 'welcome', label: 'Welcome' },
  { id: 'connect', label: 'Step 1' },
  { id: 'manager', label: 'Step 2' },
  { id: 'guided', label: 'First chat' },
  { id: 'empty', label: 'Empty app' },
] as const;
export type Step = (typeof STEPS)[number]['id'];

const DEFAULT_DRAFT: SetupDraft = {
  name: DEFAULT_MANAGER_NAME, description: 'Coordinates your agents and keeps you up to date on their work.',
  avatar: PORTRAIT_AVATAR, portrait: 'oscar-yip.webp', engine: 'claude', model: 'sonnet',
};
const FOLDER = '/Users/you/Projects/my-app';

type Body = Record<string, any>;
type Reply = { status: number; data: unknown };
const ok = (data: unknown = {}): Reply => ({ status: 200, data });
const no = (status: number, error: string): Reply => ({ status, data: { error } });

export function createBackend(step: Step, emit: (e: ServerEvent) => void) {
  let page: 'welcome' | 'provider' | 'app' = step === 'welcome' ? 'welcome' : 'provider';
  let guided: 'name' | 'team' | 'task' | null = null;
  let firstMain: ConversationWithMembers | undefined;
  let profile: UserProfile = { displayName: 'You', avatar: 'tpl:initials' };
  let tipsSeen: TipKind[] = [];
  let agents: Agent[] = [];
  let conversations: ConversationWithMembers[] = [];
  let workspaces: WorkspaceInfo[] = [];
  let tasks: Task[] = [];
  const messages: Record<string, Message[]> = {};
  const unread: Record<string, number> = {};
  let serial = 0;
  const id = (prefix: string) => `demo-${prefix}-${++serial}`;
  const now = () => new Date().toISOString();

  const addAgent = (fields: Partial<Agent> & { name: string }): Agent => {
    const agent: Agent = {
      id: id('agent'), slug: fields.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), avatar: '', description: '',
      persona: '', language: null, replyLength: 'medium', tone: null, engine: 'claude', model: 'sonnet',
      sandbox: 'workspace-write', networkAccess: false, mindId: null, disallowedTools: [], askPatterns: [],
      alwaysAllow: [], maxBudgetUsd: null, createdAt: now(), updatedAt: now(), ...fields,
    };
    agents.push(agent);
    return agent;
  };
  const addConversation = (fields: Partial<ConversationWithMembers> & { kind: 'direct' | 'group'; title: string }) => {
    const conv: ConversationWithMembers = {
      id: id('conv'), maxAgentTurns: 12, maxCostUsd: null, mode: 'work', discussRounds: 1, orchestratorId: null,
      workspaceId: null, branch: null, starred: false, position: serial, archivedAt: null, createdAt: now(),
      members: [], taskId: null, lastMessageAt: null, ...fields,
    };
    conversations.push(conv);
    return conv;
  };
  const addProject = (name: string, path: string, memberIds: string[]) => {
    const ws: WorkspaceInfo = {
      id: id('project'), name, path, color: 'var(--accent)', logo: '', position: workspaces.length + 1, createdAt: now(),
      isGit: false, branch: null, missing: false,
    };
    workspaces.push(ws);
    const members = agents.filter((a) => a.admin || memberIds.includes(a.id));
    const main = addConversation({ kind: 'group', title: 'general', workspaceId: ws.id, isMain: true, members, orchestratorId: agents.find((a) => a.admin)?.id ?? null });
    return { ws, main };
  };
  const post = (conversationId: string, sender: 'user' | 'agent', text: string, agentId: string | null = null) => {
    const message: Message = {
      id: id('message'), conversationId, sender, agentId, kind: 'chat' as Message['kind'], text,
      blocks: [{ type: 'text', text }], costUsd: null, createdAt: now(),
    };
    (messages[conversationId] ??= []).push(message);
    const conv = conversations.find((c) => c.id === conversationId);
    if (conv) conv.lastMessageAt = message.createdAt;
    emit({ type: 'message.created', message });
    return message;
  };

  const dmOf = (agentId: string) => conversations.find((c) => c.kind === 'direct' && c.members[0]?.id === agentId);
  const admin = () => agents.find((a) => a.admin);

  /** What finishing setup creates. `bare` (the Empty app step) leaves out the starter agents and the first project. */
  const provision = (draft: SetupDraft, bare = false) => {
    const manager = addAgent({ ...draft, id: PM_ID, role: 'Manager', admin: true });
    addConversation({ kind: 'direct', title: manager.name, members: [manager] });
    if (!bare) {
      firstMain = addProject('My Workspace', '/Users/you/Agent Chat/My Workspace', []).main;
      guided = 'name';
      post(dmOf(PM_ID)!.id, 'agent', firstChatWelcome(manager.name), PM_ID);
    }
    page = 'app';
  };

  if (step === 'guided') provision(DEFAULT_DRAFT);
  if (step === 'empty') {
    provision(DEFAULT_DRAFT, true);
    tipsSeen = ['channel', 'dm', 'approval', 'tasks', 'skills', 'memory'];
  }

  const setupState = () => page === 'app'
    ? { page, guidedStep: guided, conversationId: guided ? dmOf(PM_ID)?.id ?? null : null, chiefEngine: admin()?.engine ?? null }
    : { page };

  // The real server picks commands for its machine; the demo goes by the browser, or ?os=windows.
  const windows = new URLSearchParams(location.search).get('os') === 'windows' || /^Win/.test(navigator.platform);
  /** Commands the user has copied: the demo takes them as run, so the next check moves that provider on. */
  // Claude Code starts connected, so setup can go on. Codex starts installed but signed out, to show a half-done one.
  const ran = new Set<string>(['claude auth login', 'brew install codex', 'npm install -g @openai/codex']);
  const providers = (): SetupProviders => {
    const provider = (install: string, signIn: string, models: { id: string; label: string }[] = [], recommended: string | null = null) => ({
      state: ran.has(signIn) ? 'ready' as const : ran.has(install) ? 'sign-in-needed' as const : 'not-installed' as const,
      models, recommended, install, signIn, shell: windows ? 'PowerShell' as const : 'Terminal' as const,
    });
    return {
      claude: provider(windows ? 'irm https://claude.ai/install.ps1 | iex' : 'brew install --cask claude-code', 'claude auth login', [...CLAUDE_MODELS], 'sonnet'),
      codex: provider(windows ? 'npm install -g @openai/codex' : 'brew install codex', 'codex login', [{ id: 'gpt-6.2-sol', label: 'GPT-6.2 Sol' }], 'gpt-6.2-sol'),
      gemini: provider('npm install -g @google/gemini-cli', 'gemini'),
      grok: provider('npm install -g @xai-official/grok', 'grok login'),
      muse: provider(windows ? MUSE_INSTALL.windows : MUSE_INSTALL.unix, 'muse', MUSE_MODELS),
      minds: provider('npm install -g @animocabrands/minds-cli', windows ? 'setx MINDS_BUILDER_API_KEY "YOUR_KEY"' : "echo 'export MINDS_BUILDER_API_KEY=YOUR_KEY' >> ~/.zshenv"),
    };
  };

  const noUsage = { costUsd: 0, turns: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
  const noMemory = { indexChars: 0, indexLines: 0, topics: [], totalChars: 0, problems: [], limits: { indexLines: 200, indexChars: 25000, totalChars: 100000 } };
  const noEngine = { available: false, version: null, authMode: null, models: [], reason: 'Not available in the demo.' };
  const folder = { path: FOLDER, parent: '/Users/you/Projects', exists: true, isGit: false, branch: null, defaultBranch: null, dirs: [] };

  return (method: string, url: URL, body: Body): Reply => {
    const path = url.pathname.replace(/^\/api\//, '');
    const [root, key, sub, extra] = path.split('/');
    const is = (m: string, p: string) => method === m && path === p;

    if (is('GET', 'setup')) return ok(setupState());
    if (is('GET', 'setup/providers')) return ok(providers());
    if (is('POST', 'demo/copied')) { ran.add(String(body.text)); return ok(); }
    if (is('POST', 'setup/start')) { page = 'provider'; return ok(setupState()); }
    if (is('POST', 'setup/complete')) { provision(body as SetupDraft); return ok(setupState()); }
    if (is('POST', 'setup/advance')) {
      if (body.step === 'name' && guided === 'name') {
        guided = 'team';
        post(dmOf(PM_ID)!.id, 'agent', firstChatTeamOffer(), PM_ID);
        emit({ type: 'setup.changed' });
      } else if ((body.step === 'team' || body.step === 'dismiss-team') && guided === 'team') {
        if (body.step === 'team') {
          const manager = admin()!;
          const starters = STARTER_AGENTS.map(({ agent: starter }) => {
            const agent = agents.find((candidate) => sameAgentName(candidate.name, starter.name))
              ?? addAgent({ ...starter, avatar: PORTRAIT_AVATAR, engine: manager.engine, model: manager.model });
            if (!dmOf(agent.id)) addConversation({ kind: 'direct', title: agent.name, members: [agent] });
            return agent;
          });
          if (firstMain) firstMain.members = [manager, ...starters];
          emit({ type: 'agents.changed' });
        }
        guided = 'task';
        post(dmOf(PM_ID)!.id, 'agent', FIRST_CHAT_TASK_PROMPT, PM_ID);
        emit({ type: 'setup.changed' });
      } else if (body.step === 'finish-task' && guided === 'task') {
        guided = null;
        emit({ type: 'setup.changed' });
      }
      return ok(setupState());
    }

    if (is('GET', 'conversations')) return ok(conversations);
    if (is('GET', 'agents')) return ok(agents);
    if (is('GET', 'unread')) return ok(unread);
    if (is('GET', 'queues') || is('GET', 'agents-last-used')) return ok({});
    if (is('GET', 'activity') || is('GET', 'portraits')) return ok([]);
    if (root === 'activity' && method === 'POST') return ok({ ids: [] });
    if (is('GET', 'sync')) return ok({ state: 'off', message: null, lastSyncAt: null, otherMachine: null });
    if (is('GET', 'search')) return ok([]);
    if (is('GET', 'templates')) return ok({ templates: BUILT_IN_TEMPLATES, packs: TEAM_PACKS });
    if (is('GET', 'engines')) return ok({
      codex: noEngine, gemini: noEngine, grok: noEngine,
      muse: ran.has('muse') ? { available: true, version: null, authMode: 'browser', models: MUSE_MODELS, reason: null } : noEngine,
      minds: { available: false, version: null, minds: [], reason: noEngine.reason },
    });
    if (is('GET', 'overview')) return ok({ period: url.searchParams.get('period'), usd: 0, replies: 0, finishedTasks: 0, channels: [], direct: { usd: 0, replies: 0 } });

    if (is('GET', 'settings')) return ok({ tipsSeen });
    if (is('PUT', 'settings')) {
      tipsSeen = body.tipSeen ? [...new Set([...tipsSeen, body.tipSeen as TipKind])] : [];
      return ok({ tipsSeen });
    }
    if (is('GET', 'profile')) return ok(profile);
    if (is('PUT', 'profile')) { profile = { ...profile, ...body }; emit({ type: 'profile.changed', profile }); return ok(profile); }

    if (is('GET', 'workspaces')) return ok({ workspaces, legacyWorktrees: [] });
    if (is('POST', 'workspaces')) {
      const { ws, main } = addProject(body.name || body.path.split('/').pop(), body.path, []);
      emit({ type: 'conversation.created', conversation: main });
      return ok(ws);
    }
    if (is('POST', 'fs/pick')) return ok({ path: FOLDER, info: folder });
    if (is('GET', 'fs/dirs')) return ok(folder);
    if (root === 'workspaces' && sub === 'tasks') {
      if (method === 'GET') return ok(tasks.filter((t) => t.workspaceId === key));
      const task: Task = {
        id: id('task'), workspaceId: key, title: '', description: '', status: 'backlog', assignee: null, priority: 'medium' as Task['priority'],
        branch: null, conversationId: null, position: serial, prUrl: null, lastReport: null, startError: null,
        createdAt: now(), updatedAt: now(), ...body,
      } as Task;
      tasks.push(task);
      return ok(task);
    }
    if (is('GET', 'tasks')) return ok(tasks);
    if (root === 'tasks' && !sub) {
      if (method === 'DELETE') { tasks = tasks.filter((t) => t.id !== key); return ok(); }
      const task = tasks.find((t) => t.id === key);
      return task && method === 'PUT' ? ok(Object.assign(task, body)) : no(404, 'not found');
    }

    if (is('POST', 'agents')) {
      const agent = addAgent(body as Agent);
      const conversation = addConversation({ kind: 'direct', title: agent.name, members: [agent] });
      emit({ type: 'conversation.created', conversation });
      return ok({ agent, conversation });
    }
    if (root === 'agents') {
      const agent = agents.find((a) => a.id === key);
      if (!agent) return no(404, 'not found');
      if (sub === 'overview') return ok({ usage: noUsage, cost: { totalUsd: 0, last7dUsd: 0, replies: 0, byConversation: [] }, recent: [], tasks: { open: [], done: [] } });
      if (sub === 'memory' && method === 'GET') return ok({ text: '', status: noMemory });
      if (!sub && method === 'PUT') return ok(Object.assign(agent, body));
    }

    if (is('POST', 'conversations')) {
      const members = agents.filter((a) => a.admin || body.memberIds.includes(a.id));
      const conv = addConversation({ kind: 'group', title: body.title, workspaceId: body.workspaceId, branch: body.branch, members, orchestratorId: admin()?.id ?? null });
      emit({ type: 'conversation.created', conversation: conv });
      return ok(conv);
    }
    if (root === 'conversations') {
      const conv = conversations.find((c) => c.id === key);
      if (!conv) return no(404, 'not found');
      if (sub === 'messages' && method === 'GET') return ok(messages[key] ?? []);
      if (sub === 'messages' && method === 'DELETE') { messages[key] = []; emit({ type: 'conversation.cleared', conversationId: key }); return ok(); }
      if (sub === 'messages' && method === 'POST') {
        const text = String(body.text ?? '').trim();
        const manager = conv.kind === 'direct' && conv.members[0]?.admin ? conv.members[0] : null;
        const name = manager && guided === 'name' && !body.images?.length
          ? setupNameAnswer(text)?.replace(/\s+/g, ' ').trim()
          : undefined;
        if (name && (name.length > MAX_DISPLAY_NAME || name.startsWith('@'))) {
          return no(400, `Enter a name of up to ${MAX_DISPLAY_NAME} characters that doesn’t start with @.`);
        }
        const message = post(key, 'user', text);
        if (manager && name) {
          profile = { ...profile, displayName: name };
          guided = 'team';
          post(key, 'agent', firstChatTeamOffer(name), manager.id);
          emit({ type: 'profile.changed', profile });
          emit({ type: 'setup.changed' });
        } else {
          if (manager && guided === 'task') {
            guided = null;
            emit({ type: 'setup.changed' });
          }
          const replier = conv.members[0];
          if (replier) setTimeout(() => post(key, 'agent', 'This is a demo, so no agent is running. In the real app I’d reply here.', replier.id), 900);
        }
        return ok({ message });
      }
      if (sub === 'approvals' || sub === 'handovers') return ok([]);
      if (sub === 'files') return ok([]);
      if (sub === 'read') return ok({ lastReadSeq: 0 });
      if (sub === 'target') {
        const ws = workspaces.find((w) => w.id === conv.workspaceId);
        return ok({ cwd: ws?.path ?? '/Users/you/Agent Chat/scratch', mode: ws ? 'dir' : 'scratch', workspaceId: ws?.id ?? null, branch: null, warning: null });
      }
      if (sub === 'summary') return ok({ summary: null });
      if (sub === 'usage') return ok({ totals: noUsage, byAgent: [], summaryThreshold: 100000 });
      if (sub === 'session-review') return ok({ status: 'unavailable' });
      if (sub === 'archive-offer') return ok({ ready: false });
      if (sub === 'members') {
        conv.members = method === 'POST'
          ? [...conv.members, ...agents.filter((a) => a.id === body.agentId)]
          : conv.members.filter((a) => a.id !== extra);
        return ok(conv);
      }
      if (!sub && method === 'PUT') {
        Object.assign(conv, body);
        if (guided === 'task' && conv.kind === 'direct' && conv.members[0]?.admin && body.workspaceId) {
          guided = null;
          emit({ type: 'setup.changed' });
        }
        return ok(conv);
      }
      if (!sub && method === 'DELETE') {
        conversations = conversations.filter((c) => c.id !== key);
        emit({ type: 'conversation.deleted', conversationId: key });
        return ok();
      }
    }

    return no(501, 'Not part of this demo.');
  };
}
