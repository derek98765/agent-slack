/** The demo's pretend server: just enough of the API, kept in memory, to walk through first run. It copies what
 *  server/src/firstRun.ts creates. Once the guided chat is over, anything you tell the Manager gets a suggested task card
 *  with the team for it; Start plays the team demo's scripted round (teamRound.ts) in a new work channel. Anything it doesn't know answers 501. */
import {
  BUILT_IN_TEMPLATES, CLAUDE_MODELS, DEFAULT_MANAGER_NAME, FIRST_CHAT_NAME_SKIP_REPLY, FIRST_CHAT_REPLY_TYPING_MS, MAX_DISPLAY_NAME, MUSE_INSTALL, MUSE_MODELS, PM_ID, PORTRAIT_AVATAR,
  STARTER_AGENTS, WORK_OPTIONS, firstChatClosing, firstChatRoster, firstChatStarterSelection, firstChatTeamOffer, firstChatTeamReply, firstChatWelcome,
  firstChatWorkPrompt, firstChatWorkReply, sameAgentName, setupNameAnswer, setupTeamAnswer, setupWorkAnswer, taskOfferOf, taskOfferText, workTeam,
  type Agent, type AgentEngine, type ConversationWithMembers, type Message, type ServerEvent, type SetupDraft, type SetupProviders,
  type Task, type TaskOfferBlock, type TipKind, type UserProfile, type WorkChoice, type WorkspaceInfo,
} from 'shared';
import { createTeamRound, type Reply } from './teamRound.ts';
import * as S from './teamScript.ts';

export const STEPS = [
  { id: 'welcome', label: 'Welcome' },
  { id: 'name', label: 'Step 1' },
  { id: 'connect', label: 'Step 2' },
  { id: 'model', label: 'Step 3' },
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
const CONNECT_CODEX = 'Connect Codex first.';
/** How long a demo provider takes to turn ready after Connect (signing in, pretended). */
const CONNECT_MS = 1_500;

/** The work card's picks: known options, at least one, and "I'll decide later" only on its own (as the server checks). */
function workChoices(value: unknown): WorkChoice[] | null {
  if (!Array.isArray(value) || !value.length) return null;
  const ids = WORK_OPTIONS.map(({ id }) => id);
  if (!value.every((choice) => ids.includes(choice))) return null;
  if (value.includes('later') && value.length > 1) return null;
  return ids.filter((id) => value.includes(id));
}
const ok = (data: unknown = {}): Reply => ({ status: 200, data });
const no = (status: number, error: string): Reply => ({ status, data: { error } });

/** The agents the scripted round needs. The Manager adds any the user didn't pick in the guided chat. */
const ROUND_TEAM = ['Design Engineer', 'Visual Designer', 'QA Reviewer'] as const;
/** What the Manager says to Keep chatting (server/src/chatTasks.ts). */
const KEEP_CHATTING_REPLY = "Sure, let's keep talking. What would you like to change or ask before we start? When you're ready, I'll suggest it again.";

/** `open` shows a conversation in the app, as clicking it in the sidebar does. `speed` 2 plays the round twice as fast. */
export function createBackend(step: Step, emit: (e: ServerEvent) => void, open: (conversationId: string) => void = () => {}, speed = 1) {
  let page: 'welcome' | 'provider' | 'app' = step === 'welcome' ? 'welcome' : 'provider';
  let guided: 'name' | 'work' | 'team' | null = null;
  let firstMain: ConversationWithMembers | undefined;
  let profile: UserProfile = { displayName: 'You', avatar: 'tpl:initials' };
  let tipsSeen: TipKind[] = [];
  const defaultProjectPath = '/Users/you/Projects';
  let projectPath = defaultProjectPath;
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
  const post = (conversationId: string, sender: 'user' | 'agent', text: string, agentId: string | null = null, typingMs?: number, blocks: Message['blocks'] = [{ type: 'text', text }]) => {
    const message: Message = {
      id: id('message'), conversationId, sender, agentId, kind: 'chat' as Message['kind'], text,
      blocks, costUsd: null, createdAt: now(),
    };
    (messages[conversationId] ??= []).push(message);
    const conv = conversations.find((c) => c.id === conversationId);
    if (conv) conv.lastMessageAt = message.createdAt;
    emit({ type: 'message.created', message, ...(typingMs && { typingMs }) });
    return message;
  };

  const dmOf = (agentId: string) => conversations.find((c) => c.kind === 'direct' && c.members[0]?.id === agentId);
  const admin = () => agents.find((a) => a.admin);
  const addStarters = (names: string[]) => {
    const manager = admin()!;
    const starters = STARTER_AGENTS.filter(({ agent }) => names.includes(agent.name)).map(({ agent: starter }) => {
      // An agent that needs a provider (2D Artist: Codex) is made there, on its template's model, as the server does.
      const on = starter.needsEngine ? { engine: starter.needsEngine, model: starter.model } : { engine: manager.engine, model: manager.model };
      const agent = agents.find((candidate) => sameAgentName(candidate.name, starter.name))
        ?? addAgent({ ...starter, avatar: PORTRAIT_AVATAR, ...on });
      if (!dmOf(agent.id)) addConversation({ kind: 'direct', title: agent.name, members: [agent] });
      return agent;
    });
    if (firstMain) {
      const existing = new Set(firstMain.members.map((member) => member.id));
      firstMain.members = [...firstMain.members, ...starters.filter((agent) => !existing.has(agent.id))];
      emit({ type: 'conversation.changed', conversation: firstMain });
    }
    emit({ type: 'agents.changed' });
  };

  /** The agents the Manager's last team offer showed, in the pool's order (server/src/firstRun.ts `offeredNames`). */
  const offeredNames = () => {
    const offer = [...(messages[dmOf(PM_ID)?.id ?? ''] ?? [])].reverse().find((m) => m.sender === 'agent' && firstChatRoster(m.text)?.suggested);
    const shown = offer ? firstChatRoster(offer.text)!.agents.map(({ name }) => name) : [];
    return STARTER_AGENTS.map(({ agent }) => agent.name).filter((name) => shown.some((n) => sameAgentName(n, name)));
  };
  /** Splits `names` into the agents that can be made now and those whose provider isn't connected. */
  const splitAvailable = (names: string[]) => {
    const needs = (name: string) => STARTER_AGENTS.find(({ agent }) => agent.name === name)?.agent.needsEngine;
    const ready = (name: string) => { const engine = needs(name); return !engine || providerReady(engine); };
    return { available: names.filter(ready), leftOut: names.filter((name) => !ready(name)) };
  };

  /** The Manager's replies, each after its own typing: the next one comes once the one before has shown. */
  const managerSays = (conversationId: string, texts: string[]) => texts.forEach((text, i) => {
    const send = () => post(conversationId, 'agent', text, PM_ID, FIRST_CHAT_REPLY_TYPING_MS);
    if (i === 0) send(); else setTimeout(send, i * FIRST_CHAT_REPLY_TYPING_MS);
  });

  /** Answers the work question, from the card or a typed reply: the team offer, or the closing message for "later". */
  const resolveWork = (choices: WorkChoice[], said: string) => {
    const team = workTeam(choices);
    guided = team.length ? 'team' : null;
    const conversationId = dmOf(PM_ID)!.id;
    const message = post(conversationId, 'user', said);
    managerSays(conversationId, team.length ? [firstChatTeamOffer(team)] : firstChatClosing(false, []));
    emit({ type: 'setup.changed' });
    return message;
  };

  /** Answers the team offer, from the card or a typed reply; none of `names` means skipped. Agents whose provider
   *  isn't connected are left out and named in the closing message (the card can't pick them). */
  const resolveTeam = (names: string[], said: string) => {
    const { available, leftOut } = splitAvailable(names);
    if (available.length) addStarters(available);
    guided = null;
    const conversationId = dmOf(PM_ID)!.id;
    const message = post(conversationId, 'user', said);
    managerSays(conversationId, firstChatClosing(available.length > 0, leftOut));
    emit({ type: 'setup.changed' });
    return message;
  };

  /** What finishing setup creates. `bare` (the Empty app step) leaves out the starter agents and the first project. */
  const provision = (draft: SetupDraft, bare = false) => {
    const manager = addAgent({ ...draft, id: PM_ID, role: 'Manager', admin: true });
    addConversation({ kind: 'direct', title: manager.name, members: [manager] });
    if (!bare) {
      firstMain = addProject('My Workspace', `${projectPath}/My Workspace`, []).main;
      guided = 'name';
      post(dmOf(PM_ID)!.id, 'agent', firstChatWelcome(manager.name), PM_ID);
    }
    page = 'app';
  };

  /** The work channel's round: none until the user starts the Manager's suggested task. */
  let round: ReturnType<typeof createTeamRound> | null = null;
  let roundChannelId: string | null = null;
  const channelLink = () => `[#${S.CHANNEL}](#/c/${roundChannelId})`;
  const member = (name: string) => agents.find((a) => sameAgentName(a.name, name))!;

  const findMessage = (messageId: string) => Object.values(messages).flat().find((m) => m.id === messageId);
  /** Records the user's answer on a suggested task's card. */
  const settleOffer = (message: Message, patch: Partial<TaskOfferBlock>) => {
    const offer: TaskOfferBlock = { ...taskOfferOf(message)!, ...patch, decidedAt: now() };
    const prose = message.blocks.flatMap((b) => (b.type === 'text' ? b.text : [])).join('\n\n');
    const next: Message = { ...message, text: taskOfferText(prose, offer), blocks: message.blocks.map((b) => (b.type === 'task_offer' ? offer : b)) };
    const list = messages[message.conversationId]!;
    list[list.indexOf(message)] = next;
    emit({ type: 'message.updated', message: next });
    return next;
  };

  /** The Manager's reply to the first request: the task, and the team to confirm on the card. Agents the user didn't pick
   *  in the guided chat are added first, so the card can show them. A newer card replaces the one before. */
  const offerWork = (dm: ConversationWithMembers) => {
    const manager = admin()!;
    for (const m of [...messages[dm.id] ?? []]) {
      const status = taskOfferOf(m)?.status;
      if (status === 'open' || status === 'chatting') settleOffer(m, { status: 'replaced' });
    }
    const missing = ROUND_TEAM.filter((name) => !agents.some((a) => sameAgentName(a.name, name)));
    if (missing.length) addStarters([...missing]);
    const names = missing.length < 2 ? missing.join('') : `${missing.slice(0, -1).join(', ')} and ${missing.at(-1)}`;
    const adding = missing.length ? ` I’ve added ${names} to your agents for it.` : '';
    const ws = workspaces.find((w) => w.id === firstMain!.workspaceId)!;
    const prose = `Let’s start with something small so you can watch the team work: a newsletter signup on the landing page of ${ws.name}.${adding}`;
    const offer: TaskOfferBlock = {
      type: 'task_offer', title: S.TASK_TITLE, brief: S.REQUEST, status: 'open',
      options: [
        { label: 'Design, build and test', agentIds: ROUND_TEAM.map((name) => member(name).id), reason: 'Designed first, then built and tested. The most careful way.' },
        { label: 'Just build it', agentIds: [member('Design Engineer').id], reason: 'Design Engineer does it alone. Faster, with no separate design or QA.' },
      ],
    };
    post(dm.id, 'agent', taskOfferText(prose, offer), manager.id, FIRST_CHAT_REPLY_TYPING_MS, [{ type: 'text', text: prose }, offer]);
  };

  /** Start on the card, as the server's chatTasks.ts does it: a task in progress with its own channel and the team in it,
   *  the brief there, and the card pointing to it. The app opens the channel and the round starts there. */
  const startWork = (message: Message, workspaceId: string, option?: number) => {
    const manager = admin()!;
    const dm = conversations.find((c) => c.id === message.conversationId)!;
    const ws = workspaces.find((w) => w.id === workspaceId)!;
    // The round works on a branch, so the project is a git repo from here on.
    Object.assign(ws, { isGit: true, branch: 'main' });
    emit({ type: 'workspaces.changed' });

    const ids = taskOfferOf(message)!.options![option ?? 0]!.agentIds;
    const team = agents.filter((a) => ids.includes(a.id));
    const solo = team.length === 1;
    const taskId = id('task');
    const channel = addConversation({
      kind: 'group', title: S.CHANNEL, workspaceId: ws.id, branch: S.BRANCH, members: [manager, ...team], orchestratorId: manager.id, taskId,
    });
    roundChannelId = channel.id;
    const task: Task = {
      id: taskId, workspaceId: ws.id, title: S.TASK_TITLE, description: S.REQUEST, status: 'in_progress', assignee: null,
      priority: 'high', branch: S.BRANCH, conversationId: channel.id, position: serial, prUrl: null, lastReport: null,
      startError: null, archivedAt: null, channel: { memberIds: channel.members.map((a) => a.id), costUsd: 0 }, createdAt: now(), updatedAt: now(),
    };
    tasks.push(task);
    emit({ type: 'conversation.created', conversation: channel });
    emit({ type: 'task.changed', task });

    const list = messages[dm.id]!;
    const request = list.slice(0, list.indexOf(message)).reverse().find((m) => m.sender === 'user')!;
    const brief = `Request from your chat with ${manager.name}:\n\n${request.text}\n\nWork brief:\n${S.REQUEST}`;
    const kickoff: Message = {
      id: id('message'), conversationId: channel.id, sender: 'user', agentId: null, kind: 'task', text: brief,
      blocks: [{ type: 'text', text: brief }, { type: 'work_kickoff' }], costUsd: null, createdAt: now(),
    };
    (messages[channel.id] ??= []).push(kickoff);
    channel.lastMessageAt = kickoff.createdAt;
    emit({ type: 'message.created', message: kickoff });
    const settled = settleOffer(message, { status: 'started', conversationId: channel.id, channel: channel.title, chosen: option });

    round = createTeamRound({
      emit, speed, id, channel, task, projectPath: ws.path!,
      store: (m) => { (messages[m.conversationId] ??= []).push(m); channel.lastMessageAt = m.createdAt; },
      team: { oscar: manager, design: member('Design Engineer'), visual: member('Visual Designer'), qa: member('QA Reviewer') },
    });
    round.onFinished(() => post(dm.id, 'agent', `${task.lastReport} The details are in ${channelLink()}.`, manager.id, FIRST_CHAT_REPLY_TYPING_MS));
    open(channel.id);
    // A moment to land in the channel before the round starts.
    setTimeout(() => void (solo ? round!.playSolo() : round!.play()), 1_200);
    return { conversation: channel, message: settled };
  };

  /** The buttons on a suggested task's card. */
  const answerOffer = (messageId: string, what: string | undefined, body: Body): Reply => {
    const message = findMessage(messageId);
    const offer = message && taskOfferOf(message);
    if (!message || !offer) return no(404, 'not found');
    if (offer.status !== 'open' && offer.status !== 'chatting') return no(409, 'This suggestion was already answered.');
    if (what === 'chat') {
      const settled = settleOffer(message, { status: 'chatting' });
      post(message.conversationId, 'agent', KEEP_CHATTING_REPLY, PM_ID);
      return ok({ message: settled });
    }
    if (!workspaces.some((w) => w.id === body.workspaceId)) return no(409, 'That project no longer exists. Pick another one.');
    if (what === 'start' && !offer.options?.[body.option ?? 0]) return no(400, 'That option no longer exists.');
    if (what === 'start') return ok(startWork(message, body.workspaceId, body.option));
    if (what === 'todo') {
      const task: Task = {
        id: id('task'), workspaceId: body.workspaceId, title: offer.title, description: offer.brief, status: 'backlog', assignee: null,
        priority: 'medium', branch: null, conversationId: null, position: serial, prUrl: null, lastReport: null, startError: null,
        archivedAt: null, channel: null, createdAt: now(), updatedAt: now(),
      };
      tasks.push(task);
      emit({ type: 'task.changed', task });
      return ok({ message: settleOffer(message, { status: 'todo', workspaceId: body.workspaceId }) });
    }
    return no(501, 'Not part of this demo.');
  };

  /** The Manager's answer to anything said once the round has started: where the work is. */
  const roundStatus = () => round!.hasPlayed()
    ? `The newsletter signup is done: see ${channelLink()}. This demo plays one round; reload to start over.`
    : `${conversations.find((c) => c.id === roundChannelId)?.members.length === 2 ? 'Design Engineer' : 'The team'} is still on the newsletter signup in ${channelLink()}. I’ll tell you here when it’s done.`;

  if (step === 'guided') provision(DEFAULT_DRAFT);
  if (step === 'empty') {
    provision(DEFAULT_DRAFT, true);
    tipsSeen = ['channel', 'dm', 'approval', 'tasks', 'skills', 'memory'];
  }

  const starterWorkspaceId = () => guided === null ? firstMain?.workspaceId : null;
  const setupState = () => {
    const workspaceId = starterWorkspaceId();
    return page === 'app'
      ? { page, guidedStep: guided, conversationId: guided || workspaceId ? dmOf(PM_ID)?.id ?? null : null, chiefEngine: admin()?.engine ?? null,
        ...(workspaceId && { starterWorkspaceId: workspaceId }) }
      : { page };
  };

  // The real server picks commands for its machine; the demo goes by the browser, or ?os=windows.
  const windows = new URLSearchParams(location.search).get('os') === 'windows' || /^Win/.test(navigator.platform);
  /** Commands the user has copied: the demo takes them as run, so the next check moves that provider on. */
  // Claude Code starts connected, so setup can go on. Codex starts not installed, so the first chat's 2D Artist shows
  // Needs Codex and Connect Codex.
  const ran = new Set<string>(['claude auth login']);
  // The models a real Codex lists from its own cache (~/.codex/models_cache.json), as it named them.
  const CODEX_MODELS = [
    { id: 'gpt-6.2-sol', label: 'GPT-6.2-Sol' }, { id: 'gpt-6.2-astra', label: 'GPT-6.2-Astra' }, { id: 'gpt-6.1-terra', label: 'GPT-6.1 Terra' },
    { id: 'gpt-6.1-sol', label: 'GPT-6.1-Sol' }, { id: 'gpt-6-astra', label: 'GPT-6-Astra' }, { id: 'gpt-6-sol', label: 'GPT-6-Sol' },
    { id: 'gpt-6-luna', label: 'GPT-6-Luna' }, { id: 'gpt-5.6-luna', label: 'GPT-5.6-Luna' },
  ];
  const providers = (): SetupProviders => {
    const provider = (install: string, signIn: string, models: { id: string; label: string }[] = [], recommended: string | null = null) => ({
      state: ran.has(signIn) ? 'ready' as const : ran.has(install) ? 'sign-in-needed' as const : 'not-installed' as const,
      models, recommended, install, signIn, shell: windows ? 'PowerShell' as const : 'Terminal' as const, automatic: !windows,
    });
    return {
      claude: provider(windows ? 'irm https://claude.ai/install.ps1 | iex' : 'brew install --cask claude-code', 'claude auth login', [...CLAUDE_MODELS], 'opus'),
      codex: provider(windows ? 'npm install -g @openai/codex' : 'brew install codex', 'codex login', CODEX_MODELS, 'gpt-6.2-sol'),
      gemini: provider('curl -fsSL https://antigravity.google/cli/install.sh | bash', 'agy'),
      grok: provider('npm install -g @xai-official/grok', 'grok login'),
      muse: provider(windows ? MUSE_INSTALL.windows : MUSE_INSTALL.unix, 'muse', MUSE_MODELS),
      minds: provider('npm install -g @animocabrands/minds-cli', windows ? 'setx MINDS_BUILDER_API_KEY "YOUR_KEY"' : "echo 'export MINDS_BUILDER_API_KEY=YOUR_KEY' >> ~/.zshenv"),
    };
  };
  const providerReady = (engine: AgentEngine) => providers()[engine as keyof SetupProviders]?.state === 'ready';

  const noUsage = { costUsd: 0, turns: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
  const noMemory = { indexChars: 0, indexLines: 0, topics: [], totalChars: 0, problems: [], limits: { indexLines: 200, indexChars: 25000, totalChars: 100000 } };
  const noEngine = { available: false, version: null, authMode: null, models: [], reason: 'Not available in the demo.' };
  const folder = { path: FOLDER, parent: '/Users/you/Projects', exists: true, isGit: false, branch: null, defaultBranch: null, dirs: [] };

  return (method: string, url: URL, body: Body): Reply => {
    const path = url.pathname.replace(/^\/api\//, '');
    const [root, key, sub, extra] = path.split('/');
    const is = (m: string, p: string) => method === m && path === p;
    const fromRound = round?.handle(method, url, body);
    if (fromRound) return fromRound;

    if (is('GET', 'setup')) return ok(setupState());
    if (is('GET', 'setup/providers')) return ok(providers());
    if (method === 'POST' && root === 'setup' && key === 'providers' && extra === 'connect') {
      const info = Object.entries(providers()).find(([engine]) => engine === sub)?.[1];
      if (!info?.automatic) return no(409, 'Open the manual steps to set up this provider.');
      // Signing in takes the user a moment in Terminal: the demo's provider turns ready after a short pretend wait.
      setTimeout(() => {
        ran.add(info.install);
        if (sub !== 'minds') ran.add(info.signIn);
      }, CONNECT_MS);
      return ok({ ok: true });
    }
    if (is('POST', 'demo/copied')) { ran.add(String(body.text)); return ok(); }
    if (is('POST', 'setup/start')) { page = 'provider'; return ok(setupState()); }
    if (is('POST', 'setup/complete')) { provision(body as SetupDraft); return ok(setupState()); }
    if (is('POST', 'setup/starter-agent')) {
      const names = firstChatStarterSelection([body.name], offeredNames());
      if (!names) return no(400, 'Choose a suggested agent.');
      if (splitAvailable(names).leftOut.length) return no(409, CONNECT_CODEX);
      if (!firstMain || !starterWorkspaceId()) return no(409, 'The starter team is unavailable.');
      addStarters(names);
      return ok(firstMain);
    }
    if (is('POST', 'setup/advance')) {
      const step = body.step;
      if (step !== 'name' && step !== 'work' && step !== 'team' && step !== 'dismiss-team') return no(400, 'Unknown setup step.');
      // A repeated or stale answer changes nothing.
      if (step === 'name' && guided === 'name') {
        guided = 'work';
        const conversationId = dmOf(PM_ID)!.id;
        post(conversationId, 'user', FIRST_CHAT_NAME_SKIP_REPLY);
        post(conversationId, 'agent', firstChatWorkPrompt(), PM_ID, FIRST_CHAT_REPLY_TYPING_MS);
        emit({ type: 'setup.changed' });
      } else if (step === 'work' && guided === 'work') {
        const choices = workChoices(body.work);
        if (!choices) return no(400, 'Choose what you mostly work on.');
        resolveWork(choices, firstChatWorkReply(choices));
      } else if ((step === 'team' || step === 'dismiss-team') && guided === 'team') {
        const names = step === 'team' ? firstChatStarterSelection(body.starterNames, offeredNames()) : [];
        if (!names || (step === 'team' && !names.length)) return no(400, 'Select at least one suggested agent.');
        if (splitAvailable(names).leftOut.length) return no(409, CONNECT_CODEX);
        resolveTeam(names, firstChatTeamReply(names.length));
      }
      return ok(setupState());
    }

    if (is('GET', 'conversations')) return ok(conversations);
    if (is('GET', 'agents')) return ok(agents);
    if (is('GET', 'unread')) return ok(unread);
    if (is('GET', 'queues')) return ok(round && roundChannelId ? { [roundChannelId]: round.queue() } : {});
    if (is('GET', 'agents-last-used')) return ok({});
    if (is('GET', 'activity') || is('GET', 'portraits')) return ok([]);
    if (root === 'activity' && method === 'POST') return ok({ ids: [] });
    if (is('GET', 'sync')) return ok({ state: 'off', message: null, lastSyncAt: null, otherMachine: null });
    if (is('GET', 'search')) return ok([]);
    if (is('GET', 'templates')) return ok({ templates: BUILT_IN_TEMPLATES });
    if (is('GET', 'engines')) return ok({
      codex: noEngine, gemini: noEngine, grok: noEngine,
      muse: ran.has('muse') ? { available: true, version: null, authMode: 'browser', models: MUSE_MODELS, reason: null } : noEngine,
      minds: { available: false, version: null, minds: [], reason: noEngine.reason },
    });
    if (is('GET', 'overview')) return ok({ period: url.searchParams.get('period'), usd: 0, replies: 0, finishedTasks: 0, channels: [], direct: { usd: 0, replies: 0 } });

    if (root === 'settings' && key === 'project-location') {
      if (method === 'PUT') {
        const path = body.path?.trim();
        if (body.path !== null && !path?.startsWith('/') && path !== '~' && !path?.startsWith('~/')) {
          return no(400, 'Choose an existing folder for new projects.');
        }
        projectPath = path?.startsWith('~') ? `/Users/you${path.slice(1)}` : path ?? defaultProjectPath;
      }
      return ok({ path: projectPath, defaultPath: defaultProjectPath });
    }
    if (is('GET', 'settings')) return ok({ tipsSeen });
    if (is('PUT', 'settings')) {
      tipsSeen = body.tipSeen ? [...new Set([...tipsSeen, body.tipSeen as TipKind])] : [];
      return ok({ tipsSeen });
    }
    if (is('GET', 'profile')) return ok(profile);
    if (is('PUT', 'profile')) { profile = { ...profile, ...body }; emit({ type: 'profile.changed', profile }); return ok(profile); }

    if (is('GET', 'workspaces')) return ok({ workspaces, legacyWorktrees: [] });
    if (is('POST', 'workspaces')) {
      const path = body.path ?? `${projectPath}/${body.name}`;
      const { ws, main } = addProject(body.name || path.split('/').pop(), path, []);
      emit({ type: 'conversation.created', conversation: main });
      return ok(ws);
    }
    // The demo has no real file picker. A pick for where new projects go answers with a parent folder, not a project.
    if (is('POST', 'fs/pick')) return ok(body.prompt?.includes('new projects') ? { path: '/Users/you/Documents', info: null } : { path: FOLDER, info: folder });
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
    if (root === 'messages' && sub === 'task' && method === 'POST') return answerOffer(key, extra, body);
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
        const work = manager && guided === 'work' && !body.images?.length ? setupWorkAnswer(text) : undefined;
        if (work) return ok({ message: resolveWork(work, text) });
        const offered = manager && guided === 'team' && !body.images?.length ? offeredNames() : [];
        const team = offered.length ? setupTeamAnswer(text, offered) : undefined;
        if (team) return ok({ message: resolveTeam(team, text) });
        const message = post(key, 'user', text);
        if (manager && guided === null && firstMain) {
          // After the guided chat, the Manager answers with the task and its team, until the user starts it.
          if (!round) offerWork(conv);
          else post(key, 'agent', roundStatus(), manager.id, FIRST_CHAT_REPLY_TYPING_MS);
        } else if (manager && name) {
          profile = { ...profile, displayName: name };
          guided = 'work';
          post(key, 'agent', firstChatWorkPrompt(name), manager.id, FIRST_CHAT_REPLY_TYPING_MS);
          emit({ type: 'profile.changed', profile });
          emit({ type: 'setup.changed' });
        } else {
          const replier = conv.members[0];
          if (replier) setTimeout(() => post(key, 'agent', 'This is a demo, so no agent is running. In the real app I’d reply here.', replier.id), 900);
        }
        return ok({ message });
      }
      if (sub === 'approvals' || sub === 'handovers') return ok([]);
      if (sub === 'files') return ok([]);
      if (sub === 'waiting') return ok({ waiting: false });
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
