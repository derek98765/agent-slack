import type { HqChannels, AgentHandover, SwitchWhen, ActivityItem, CleanupRow, Agent, AgentFileInfo, AgentTemplate, ConversationMode, ConversationSummary, ConversationUsage, MemoryStatus, BranchChanges, AgentEngine, AgentOverview, UsagePeriod, UsageOverview, CodexEffort, CodexSandbox, EnginesInfo, MindDetails, MindSummary, Approval, ReplyLength, AgentStatus, ConversationWithMembers, Message, RunTarget, SearchHit, Task, TaskPriority, TaskStatus, TodoAccess, TodoBarInfo, TodoDetail, TodoInfo, UnreadCounts, UserProfile, WorkspaceInfo, Worktree, SyncStatus, TipKind, QuestionReply, PlanReply, Reaction, SkillFolder, SetupDraft, SetupProviders, SetupState, WorkChoice, SessionReviewState, TaskResultState, PreviewStatus } from 'shared';

/** The server refused because the workspace's saved folder was moved or deleted (`folderMissing: true`). */
export class FolderMissingError extends Error {}

/** A card's text wasn't saved, because its row in TODO.md changed since the form opened; `current` is what is there now. */
export class TodoChangedError extends Error {
  constructor(message: string, readonly current: { title: string; description: string }) { super(message); }
}

/** A failed response: its status, and whether the server sent a message of its own (`said`). Without one the reply
 *  likely came from the dev proxy because the API server isn't answering. */
export class HttpError extends Error {
  constructor(message: string, readonly status: number, readonly said: boolean) { super(message); }
}

/** Throws what a failed response says: a FolderMissingError for a moved folder, else an HttpError with the server's message. */
async function fail(res: Response): Promise<never> {
  const b = await res.json().catch(() => ({}));
  if (b.folderMissing) throw new FolderMissingError(b.error);
  if (b.current) throw new TodoChangedError(b.error, b.current);
  throw new HttpError(b.error ?? res.statusText, res.status, typeof b.error === 'string');
}

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) await fail(res);
  return res.json() as Promise<T>;
}

export interface AgentBody {
  name?: string; avatar?: string; portrait?: string | null; description?: string; role?: string; persona?: string; model?: string | null;
  language?: string | null; replyLength?: ReplyLength; tone?: string | null;
  askPatterns?: string[]; disallowedTools?: string[]; maxBudgetUsd?: number | null;
  engine?: AgentEngine; reasoningEffort?: CodexEffort | null; sandbox?: CodexSandbox; networkAccess?: boolean; mindId?: string | null; skills?: string[];
  status?: AgentStatus; useChrome?: boolean;
  /** Only when it is made: the template it starts from. */
  templateId?: string;
  /** What to do about the replies an engine switch would interrupt (after a ReplyingError). */
  handover?: { when: SwitchWhen; conversationIds: string[] };
}
export type Decision = 'allow' | 'always' | 'deny';
export interface LimitsBody {
  maxAgentTurns?: number; maxCostUsd?: number | null; branch?: string | null;
  /** A DM's project (stage 47); null is No project. */
  workspaceId?: string | null;
  mode?: ConversationMode; discussRounds?: number; starred?: boolean; title?: string;
}
/** A work channel gets a task card and a branch; a discussion has neither (stage 39). */
export type ChannelKind = 'work' | 'discuss';
/** What archiving did: the pair as it is now, and the worktree kept for unmerged work (with why). */
export interface ArchiveResult { conversation: ConversationWithMembers | null; task: Task | null; keptWorktree: string | null; warning: string | null }
/** Whether a channel's branch has work that isn't merged (for the archive and delete confirms). */
export interface BranchState { git: boolean; branch: string | null; merged: boolean | null; worktree: string | null; dirty: boolean }
/** An engine switch refused, with nothing saved, because the agent is replying in these chats: ask, then save again with
 *  `handover`. */
export class ReplyingError extends Error {
  constructor(message: string, readonly chats: { id: string; title: string; kind: 'direct' | 'group' }[]) { super(message); }
}
/** Refused because agents are working: ask, then call again with `stop`. */
export class BusyError extends Error {}
export interface WorkspaceList { workspaces: WorkspaceInfo[]; legacyWorktrees: string[] }
export interface DirListing {
  path: string; parent: string | null; exists: boolean; isGit: boolean; branch: string | null; defaultBranch: string | null;
  dirs: { name: string; path: string; isGit: boolean }[];
}
export interface TaskBody {
  title?: string; description?: string; status?: TaskStatus; assignee?: string | null; priority?: TaskPriority;
  branch?: string | null; conversationId?: string | null; index?: number;
  /** With `index`: it counts every project's cards in the column, as the board shows them (stage 47). */
  acrossProjects?: boolean;
  /** The text the form started from: the server refuses to save over newer text in TODO.md (TodoChangedError). */
  base?: { title?: string; description?: string };
}
/** What Codex still needs before it can draw a portrait (server/src/portraitGen.ts). */
export interface CodexSetup { needs: 'install' | 'login' | null; reason: string | null; installCommand: string }
export class CodexSetupError extends Error {
  constructor(readonly setup: CodexSetup) { super(setup.reason ?? 'Codex is not ready'); }
}
export type PortraitJob =
  | { id: string; status: 'running'; startedAt: string }
  | { id: string; status: 'done'; portrait: string }
  | { id: string; status: 'error'; error: string }
  | { id: string; status: 'cancelled' };
/** Agent files to import: Claude Code subagents or Codex custom agents. */
export type ImportSource = 'claude' | 'codex' | 'gemini' | 'grok';

export interface ImportCandidate { file: string; name: string; description: string; model: string | null; imported: boolean; source?: string }

const post = (url: string, method: string, body?: unknown) =>
  fetch(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
const noBody = async (r: Response) => { if (!r.ok) await fail(r); };
/** Like json(), but a 409 with `busy` is a BusyError. */
async function orBusy<T>(r: Response): Promise<T> {
  if (r.status === 409) { const b = await r.json().catch(() => ({})); throw b.busy ? new BusyError(b.error) : new Error(b.error ?? r.statusText); }
  return json<T>(r);
}

/** A save refused because the file changed since it was loaded (an agent wrote to it); `text` is what is there now. */
export class ChangedError extends Error {
  constructor(readonly text: string) { super('changed since you opened it'); }
}
const saved = async (r: Response) => {
  if (r.status === 409) { const b = await r.json().catch(() => ({})); if (b.error === 'changed') throw new ChangedError(b.text ?? ''); }
  return json<{ text: string; status: MemoryStatus }>(r);
};

/** An index plus topic files: an agent's memory (`/api/agents/<id>/memory`) or a workspace's team memory (`/api/workspaces/<id>/team`). */
export function memoryApi(base: string) {
  const topic = (name: string) => `${base}/topics/${encodeURIComponent(name)}`;
  return {
    get: () => fetch(base).then((r) => json<{ text: string; status: MemoryStatus }>(r)),
    /** With `loaded` (the text as it was loaded) the save is refused with ChangedError when the file changed since. */
    put: (text: string, loaded?: string) => post(base, 'PUT', { text, base: loaded }).then(saved),
    topic: (name: string) => fetch(topic(name)).then((r) => json<{ text: string }>(r)),
    putTopic: (name: string, text: string, loaded?: string) => post(topic(name), 'PUT', { text, base: loaded }).then(saved),
    deleteTopic: (name: string) => post(topic(name), 'DELETE').then((r) => json<{ status: MemoryStatus }>(r)),
  };
}
export type MemoryApi = ReturnType<typeof memoryApi>;

export const api = {
  agents: () => fetch('/api/agents').then((r) => json<Agent[]>(r)),
  /** Size and existence of files agents made, for the file cards. */
  fileInfos: (conversationId: string, paths: string[]) => post(`/api/conversations/${conversationId}/files`, 'POST', { paths }).then((r) => json<AgentFileInfo[]>(r)),
  createConversation: (b: { title: string; memberIds: string[]; workspaceId: string; branch: string | null; kind: ChannelKind }) => post('/api/conversations', 'POST', b).then((r) => json<ConversationWithMembers>(r)),
  /** Channels with no project, from before stage 56, and where their backup would go. */
  hqChannels: () => fetch('/api/hq-channels').then((r) => json<HqChannels>(r)),
  /** Backs them up, then deletes them. `channels`: what the user was shown; one that changed since is refused. */
  deleteHqChannels: (channels: { id: string; messages: number }[]) => post('/api/hq-channels/delete', 'POST', { channels }).then((r) => json<{ deleted: string[]; backup: string }>(r)),
  /** Archives a channel and its card (`stop`: stop agents still working first; without it that's a BusyError). */
  archiveConversation: (id: string, stop = false) => post(`/api/conversations/${id}/archive`, 'POST', { stop }).then((r) => orBusy<ArchiveResult>(r)),
  archiveTask: (id: string, stop = false) => post(`/api/tasks/${id}/archive`, 'POST', { stop }).then((r) => orBusy<ArchiveResult>(r)),
  unarchiveConversation: (id: string) => post(`/api/conversations/${id}/unarchive`, 'POST', {}).then((r) => json<Pick<ArchiveResult, 'conversation' | 'task'>>(r)),
  unarchiveTask: (id: string) => post(`/api/tasks/${id}/unarchive`, 'POST', {}).then((r) => json<Pick<ArchiveResult, 'conversation' | 'task'>>(r)),
  archiveOffer: (id: string, signal?: AbortSignal) => fetch(`/api/conversations/${id}/archive-offer`, { signal }).then((r) => json<{ ready: boolean }>(r)),
  branchState: (id: string) => fetch(`/api/conversations/${id}/branch-state`).then((r) => json<BranchState>(r)),
  /** "Make this a task": a discussion channel gets its card and a branch. */
  makeTask: (id: string, title?: string) => post(`/api/conversations/${id}/task`, 'POST', title ? { title } : {}).then((r) => json<{ conversation: ConversationWithMembers; task: Task }>(r)),
  /** Moves the admin badge to this agent. */
  setAdmin: (agentId: string) => post(`/api/agents/${agentId}/admin`, 'POST').then((r) => json<Agent>(r)),
  cleanupRows: (messageId: string) => fetch(`/api/cleanup/${messageId}`).then((r) => json<CleanupRow[]>(r)),
  cleanupAll: (messageId: string, channelIds: string[]) => post(`/api/cleanup/${messageId}/all`, 'POST', { channelIds }).then((r) => json<Message>(r)),
  sessionReview: (conversationId: string) => fetch(`/api/conversations/${conversationId}/session-review`).then((r) => json<SessionReviewState>(r)),
  startSessionReview: (conversationId: string) => post(`/api/conversations/${conversationId}/session-review`, 'POST').then((r) => json<SessionReviewState>(r)),
  approveSessionReview: (messageId: string, lessonIds: string[]) => post(`/api/session-reviews/${messageId}/approve`, 'POST', { lessonIds }).then((r) => json<{ message: Message }>(r)),
  cleanupUndo: (messageId: string) => post(`/api/cleanup/${messageId}/undo`, 'POST').then((r) => json<Message>(r)),
  updateConversation: (id: string, b: LimitsBody) => post(`/api/conversations/${id}`, 'PUT', b).then((r) => json<ConversationWithMembers>(r)),
  /** Drag-to-reorder in the sidebar: `index` within the conversation's section, counted without it. */
  moveConversation: (id: string, index: number) => post(`/api/conversations/${id}/move`, 'POST', { index }).then((r) => json<ConversationWithMembers>(r)),
  deleteConversation: (id: string) => post(`/api/conversations/${id}`, 'DELETE').then(noBody),
  stop: (id: string) => post(`/api/conversations/${id}/stop`, 'POST').then(noBody),
  /** Stops one agent in a channel: its running turn and its queued work (the orchestrator: everything). */
  stopAgent: (id: string, agentId: string) => post(`/api/conversations/${id}/stop`, 'POST', { agentId }).then(noBody),
  queues: () => fetch('/api/queues').then((r) => json<Record<string, string[][]>>(r)),
  addMember: (id: string, agentId: string) => post(`/api/conversations/${id}/members`, 'POST', { agentId }).then((r) => json<ConversationWithMembers>(r)),
  removeMember: (id: string, agentId: string) => post(`/api/conversations/${id}/members/${agentId}`, 'DELETE', {}).then((r) => json<ConversationWithMembers>(r)),
  approvals: (id: string) => fetch(`/api/conversations/${id}/approvals`).then((r) => json<Approval[]>(r)),
  decide: (approvalId: string, decision: Decision) => post(`/api/approvals/${approvalId}`, 'POST', { decision }).then((r) => json<Approval>(r)),
  /** Answers an agent's question card (by its message id). */
  answerQuestion: (messageId: string, reply: QuestionReply) => post(`/api/questions/${messageId}`, 'POST', reply).then((r) => json<{ message: Message }>(r)),
  /** Approves an agent's plan or sends it back (Plan mode, by its message id). */
  answerPlan: (messageId: string, reply: PlanReply) => post(`/api/plans/${messageId}`, 'POST', reply).then((r) => json<{ message: Message }>(r)),
  /** Answers a DM's "Move this chat to …?" card (by its message id). */
  answerProjectOffer: (messageId: string, accept: boolean) => post(`/api/messages/${messageId}/project-offer`, 'POST', { accept }).then((r) => json<{ message: Message }>(r)),
  /** Starts a task an agent suggested (by its message id) in `workspaceId`; answers with its new work channel. */
  startSuggestedTask: (messageId: string, workspaceId: string, option?: number) => post(`/api/messages/${messageId}/task/start`, 'POST', { workspaceId, ...(option === undefined ? {} : { option }) }).then((r) => json<{ conversation: ConversationWithMembers }>(r)),
  /** Adds a task an agent suggested (by its message id) to the TODO.md of `workspaceId`. */
  addSuggestedTaskToTodo: (messageId: string, workspaceId: string) => post(`/api/messages/${messageId}/task/todo`, 'POST', { workspaceId }).then((r) => json<{ message: Message | null }>(r)),
  /** "Keep chatting": the user isn't choosing a suggested task's option yet. */
  keepChattingAboutTask: (messageId: string) => post(`/api/messages/${messageId}/task/chat`, 'POST', {}).then((r) => json<{ message: Message }>(r)),
  /** "Do it here": the agent does the suggested task in its DM. */
  doSuggestedTaskHere: (messageId: string) => post(`/api/messages/${messageId}/task/here`, 'POST', {}).then((r) => json<{ message: Message }>(r)),
  /** Whether a started task's channel waits for the user's answer or approval. */
  taskWaiting: (conversationId: string) => fetch(`/api/conversations/${conversationId}/waiting`).then((r) => json<{ waiting: boolean }>(r)),
  /** Whether a started task has code to review and merge. */
  /** What a channel's preview is doing now; its card's Start again and Stop act on the message that shows it. */
  preview: (id: string) => fetch(`/api/previews/${encodeURIComponent(id)}`).then((r) => json<PreviewStatus>(r)),
  startPreview: (messageId: string) => post(`/api/messages/${messageId}/preview/start`, 'POST').then((r) => json<PreviewStatus>(r)),
  stopPreview: (messageId: string) => post(`/api/messages/${messageId}/preview/stop`, 'POST').then((r) => json<PreviewStatus>(r)),
  /** The answer to a start command the card shows, waiting for the user (preview safety). */
  allowPreview: (messageId: string) => post(`/api/messages/${messageId}/preview/allow`, 'POST').then((r) => json<PreviewStatus>(r)),
  declinePreview: (messageId: string) => post(`/api/messages/${messageId}/preview/decline`, 'POST').then((r) => json<PreviewStatus>(r)),
  taskResult: (conversationId: string) => fetch(`/api/conversations/${conversationId}/task-result`).then((r) => json<TaskResultState>(r)),
  search: (q: string) => fetch(`/api/search?q=${encodeURIComponent(q)}`).then((r) => json<SearchHit[]>(r)),
  createAgent: (b: AgentBody) => post('/api/agents', 'POST', b).then((r) => json<{ agent: Agent; conversation: ConversationWithMembers }>(r)),
  importCandidates: (source: ImportSource = 'claude') => fetch(`/api/import/agents?source=${source}`).then((r) => json<ImportCandidate[]>(r)),
  importAgents: (files: string[], source: ImportSource = 'claude') => post('/api/import/agents', 'POST', { files, source }).then((r) => json<{ created: Agent[]; skipped: string[] }>(r)),
  importableMinds: () => fetch('/api/import/minds').then((r) => json<{ available: boolean; reason: string | null; minds: (MindSummary & { imported: boolean })[] }>(r)),
  /** Streams each Mind's cognition balance as it lands: `onSome` gets a batch at a time (all that arrived together). */
  mindCognitions: async (onSome: (batch: Record<string, number | null>) => void, signal?: AbortSignal) => {
    const res = await fetch('/api/import/minds/cognition', { signal });
    if (!res.ok || !res.body) throw new Error(`Cognition balances failed (${res.status})`);
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let rest = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      const lines = (rest + value).split('\n');
      rest = lines.pop() ?? '';
      const batch: Record<string, number | null> = {};
      for (const line of lines) if (line.trim()) { const { id, value: v } = JSON.parse(line) as { id: string; value: number | null }; batch[id] = v; }
      if (Object.keys(batch).length) onSome(batch);
    }
  },
  importMinds: (mindIds: string[]) => post('/api/import/minds', 'POST', { mindIds }).then((r) => json<{ created: Agent[]; skipped: string[] }>(r)),
  templates: () => fetch('/api/templates').then((r) => json<{ templates: AgentTemplate[] }>(r)),
  /** When each agent last replied, in any conversation (agents that never replied are missing). */
  lastUsed: () => fetch('/api/agents-last-used').then((r) => json<Record<string, string>>(r)),
  summary: (id: string) => fetch(`/api/conversations/${id}/summary`).then((r) => json<{ summary: ConversationSummary | null }>(r)),
  putSummary: (id: string, text: string) => post(`/api/conversations/${id}/summary`, 'PUT', { text }).then((r) => json<{ summary: ConversationSummary | null }>(r)),
  conversationUsage: (id: string) => fetch(`/api/conversations/${id}/usage`).then((r) => json<ConversationUsage>(r)),
  target: (id: string) => fetch(`/api/conversations/${id}/target`).then((r) => json<RunTarget>(r)),
  workspaces: () => fetch('/api/workspaces').then((r) => json<WorkspaceList>(r)),
  removeLegacyWorktree: (path: string) => post(`/api/legacy-worktrees?path=${encodeURIComponent(path)}`, 'DELETE').then(noBody),
  createWorkspace: (b: { path?: string; name?: string; color?: string; newFolder?: boolean }) => post('/api/workspaces', 'POST', b).then((r) => json<WorkspaceInfo>(r)),
  updateWorkspace: (id: string, b: { name?: string; color?: string }) => post(`/api/workspaces/${id}`, 'PUT', b).then((r) => json<WorkspaceInfo>(r)),
  setWorkspaceLogo: (id: string, dataUrl: string) => post(`/api/workspaces/${id}/logo`, 'PUT', { dataUrl }).then((r) => json<WorkspaceInfo>(r)),
  /** Where the workspace's folder is on this laptop. */
  setWorkspacePath: (id: string, path: string) => post(`/api/workspaces/${id}/path`, 'PUT', { path }).then((r) => json<WorkspaceInfo>(r)),
  sync: () => fetch('/api/sync').then((r) => json<SyncStatus>(r)),
  syncNow: () => post('/api/sync/now', 'POST').then((r) => json<SyncStatus>(r)),
  resolveSync: (keep: 'this' | 'other') => post('/api/sync/resolve', 'POST', { keep }).then((r) => json<SyncStatus>(r)),
  removeWorkspaceLogo: (id: string) => post(`/api/workspaces/${id}/logo`, 'DELETE').then((r) => json<WorkspaceInfo>(r)),
  deleteWorkspace: (id: string) => post(`/api/workspaces/${id}`, 'DELETE').then(noBody),
  moveWorkspace: (id: string, index: number) => post(`/api/workspaces/${id}/move`, 'POST', { index }).then((r) => json<{ workspaces: WorkspaceInfo[] }>(r)),
  worktrees: (id: string) => fetch(`/api/workspaces/${id}/worktrees`).then((r) => json<Worktree[]>(r)),
  removeWorktree: (id: string, branch: string) => post(`/api/workspaces/${id}/worktrees?branch=${encodeURIComponent(branch)}`, 'DELETE').then(noBody),
  settings: () => fetch('/api/settings').then((r) => json<{ tipsSeen: TipKind[] }>(r)),
  projectLocation: () => fetch('/api/settings/project-location').then((r) => json<{ path: string; defaultPath: string }>(r)),
  setProjectLocation: (path: string | null) => post('/api/settings/project-location', 'PUT', { path }).then((r) => json<{ path: string; defaultPath: string }>(r)),
  /** Marks one tip as shown, or with `null` brings every tip back ("Show tips again"). */
  tipSeen: (kind: TipKind | null) => post('/api/settings', 'PUT', kind ? { tipSeen: kind } : { tipsSeen: [] }).then((r) => json<{ tipsSeen: TipKind[] }>(r)),
  pickFolder: (prompt?: string, showHidden?: boolean) => post('/api/fs/pick', 'POST', { prompt, showHidden }).then((r) => json<{ path: string | null; info: DirListing | null }>(r)),
  dirs: (path?: string) => fetch(`/api/fs/dirs${path ? `?path=${encodeURIComponent(path)}` : ''}`).then((r) => json<DirListing>(r)),
  uploadAgentAvatar: (id: string, dataUrl: string) => post(`/api/agents/${id}/avatar`, 'PUT', { dataUrl }).then((r) => json<Agent>(r)),
  updateAgent: async (id: string, b: AgentBody) => {
    const r = await post(`/api/agents/${id}`, 'PUT', b);
    if (r.status === 409) { const e = await r.json().catch(() => ({})); throw e.replying ? new ReplyingError(e.error, e.replying) : new Error(e.error ?? r.statusText); }
    return json<Agent>(r);
  },
  /** Cancels an engine switch that is still waiting. */
  cancelSwitch: (id: string) => post(`/api/agents/${id}/switch`, 'DELETE').then((r) => json<Agent>(r)),
  /** What agents' old engines wrote for their new ones in a conversation, newest first. */
  handovers: (id: string) => fetch(`/api/conversations/${id}/handovers`).then((r) => json<AgentHandover[]>(r)),
  putHandover: (id: string, agentId: string, text: string) => post(`/api/conversations/${id}/handovers/${agentId}`, 'PUT', { text }).then((r) => json<AgentHandover>(r)),
  clearHistory: (id: string) => post(`/api/conversations/${id}/messages`, 'DELETE').then(noBody),
  deleteAgent: (id: string) => post(`/api/agents/${id}`, 'DELETE').then(noBody),
  setup: () => fetch('/api/setup').then((r) => json<SetupState>(r)),
  setupProviders: (fresh = false) => fetch(`/api/setup/providers?fresh=${fresh}`).then((r) => json<SetupProviders>(r)),
  connectSetupProvider: (engine: AgentEngine) => post(`/api/setup/providers/${engine}/connect`, 'POST', {}).then((r) => json<{ ok: true }>(r)),
  startSetup: () => post('/api/setup/start', 'POST', {}).then((r) => json<SetupState>(r)),
  completeSetup: (draft: SetupDraft) => post('/api/setup/complete', 'POST', draft).then((r) => json<SetupState>(r)),
  advanceSetup: (step: 'name' | 'work' | 'team' | 'dismiss-team', extra?: { starterNames?: string[]; work?: WorkChoice[] }) =>
    post('/api/setup/advance', 'POST', { step, ...extra }).then((r) => json<SetupState>(r)),
  addSetupStarter: (name: string) => post('/api/setup/starter-agent', 'POST', { name }).then((r) => json<ConversationWithMembers>(r)),
  engines: () => fetch('/api/engines').then((r) => json<EnginesInfo>(r)),
  portraits: () => fetch('/api/portraits').then((r) => json<{ id: string; url: string }[]>(r)),
  /** Starts a Codex portrait; a CodexSetupError when Codex isn't installed or signed in yet. */
  /** A random character's prompt to edit before generating; `gender` picks a man or a woman. */
  portraitPrompt: (gender?: 'man' | 'woman') => fetch(`/api/portraits/prompt${gender ? `?gender=${gender}` : ''}`)
    .then((r) => json<{ prompt: string; gender: 'man' | 'woman' | 'person' }>(r)),
  generatePortrait: async (prompt: string) => {
    const r = await post('/api/portraits/generate', 'POST', { prompt });
    if (r.status === 409) { const b = await r.json() as CodexSetup; throw new CodexSetupError(b); }
    return json<PortraitJob>(r);
  },
  portraitJob: (id: string) => fetch(`/api/portraits/generate/${id}`).then((r) => json<PortraitJob>(r)),
  cancelPortraitJob: (id: string) => post(`/api/portraits/generate/${id}`, 'DELETE').then(noBody),
  codexSetup: () => fetch('/api/portraits/codex').then((r) => json<CodexSetup>(r)),
  installCodex: () => post('/api/portraits/codex/install', 'POST').then((r) => json<{ ok: boolean; output: string; setup: CodexSetup }>(r)),
  loginCodex: () => post('/api/portraits/codex/login', 'POST').then(noBody),
  inspectSkills: (paths: string[]) => post('/api/skills/inspect', 'POST', { paths }).then((r) => json<SkillFolder[]>(r)),
  mindDetails: (id: string) => fetch(`/api/agents/${id}/mind`).then((r) => json<MindDetails>(r)),
  overview: (period: UsagePeriod, workspaceId: string | null = null) =>
    fetch(`/api/overview?period=${period}${workspaceId ? `&workspace=${encodeURIComponent(workspaceId)}` : ''}`).then((r) => json<UsageOverview>(r)),
  /** Every project's tasks that aren't archived, done ones too: the Tasks page. */
  allTasks: () => fetch('/api/tasks').then((r) => json<Task[]>(r)),
  agentOverview: (id: string) => fetch(`/api/agents/${id}/overview`).then((r) => json<AgentOverview>(r)),
  getMemory: (id: string) => memoryApi(`/api/agents/${id}/memory`).get(),
  putMemory: (id: string, text: string) => memoryApi(`/api/agents/${id}/memory`).put(text),
  tidyMemory: (id: string) => post(`/api/agents/${id}/memory/tidy`, 'POST').then(noBody),
  profile: () => fetch('/api/profile').then((r) => json<UserProfile>(r)),
  updateProfile: (b: { displayName?: string; avatar?: string }) => post('/api/profile', 'PUT', b).then((r) => json<UserProfile>(r)),
  uploadAvatar: (dataUrl: string) => post('/api/profile/avatar', 'PUT', { dataUrl }).then((r) => json<UserProfile>(r)),
  /** Every project's TODO.md (stage 53), and whether Claude Code and Codex may write where moved ones are. */
  todos: () => fetch('/api/todos').then((r) => json<{ todos: TodoInfo[]; access: TodoAccess }>(r)),
  todoDetail: (taskId: string) => fetch(`/api/tasks/${taskId}/todo`).then((r) => json<TodoDetail | null>(r)),
  answerTodoAccess: (allow: boolean) => post('/api/todos/access', 'POST', { allow }).then((r) => json<{ problems: string[] }>(r)),
  moveTodo: (workspaceId: string, allowAccess: boolean) => post(`/api/workspaces/${workspaceId}/todo/move`, 'POST', { allowAccess }).then((r) => json<{ backups: string[]; merged: boolean; problems: string[] }>(r)),
  dismissTodoOffer: (workspaceId: string, offer: 'move' | 'cleanup' | 'elsewhere') => post(`/api/workspaces/${workspaceId}/todo/dismiss`, 'POST', { offer }).then(noBody),
  /** TODO.md is gone: its cards stay as cards of their own. */
  detachTodo: (workspaceId: string) => post(`/api/workspaces/${workspaceId}/todo/detach`, 'POST', {}).then(noBody),
  askTodoCleanup: (workspaceId: string) => post(`/api/workspaces/${workspaceId}/todo/ask-clean-up`, 'POST').then((r) => json<{ conversationId: string }>(r)),
  /** The TODO bar (stage 54), and its Start, Stop and Continue. `items`: how many the confirm showed. */
  todoBar: (workspaceId: string) => fetch(`/api/workspaces/${workspaceId}/todo-run`).then((r) => json<TodoBarInfo>(r)),
  startTodo: (workspaceId: string, limitUsd: number, items: number) => post(`/api/workspaces/${workspaceId}/todo-run/start`, 'POST', { limitUsd, items }).then((r) => json<{ channelId: string }>(r)),
  stopTodo: (workspaceId: string) => post(`/api/workspaces/${workspaceId}/todo-run/stop`, 'POST', {}).then(noBody),
  continueTodo: (workspaceId: string) => post(`/api/workspaces/${workspaceId}/todo-run/continue`, 'POST', {}).then(noBody),
  tasks: (workspaceId: string) => fetch(`/api/workspaces/${workspaceId}/tasks`).then((r) => json<Task[]>(r)),
  createTask: (workspaceId: string, b: TaskBody) => post(`/api/workspaces/${workspaceId}/tasks`, 'POST', b).then((r) => json<Task>(r)),
  updateTask: (id: string, b: TaskBody) => post(`/api/tasks/${id}`, 'PUT', b).then((r) => json<Task>(r)),
  deleteTask: (id: string) => post(`/api/tasks/${id}`, 'DELETE').then(noBody),
  startTask: (id: string) => post(`/api/tasks/${id}/start`, 'POST').then((r) => json<Task>(r)),
  changes: (conversationId: string) => fetch(`/api/conversations/${conversationId}/changes`).then((r) => json<BranchChanges>(r)),
  merge: (conversationId: string, b: { moveToDone: boolean; removeWorktree: boolean }) =>
    post(`/api/conversations/${conversationId}/merge`, 'POST', b).then((r) => json<{ commit: string; task: Task | null; worktreeError: string | null }>(r)),
  openPr: (conversationId: string) => post(`/api/conversations/${conversationId}/pr`, 'POST').then((r) => json<{ url: string; task: Task | null }>(r)),
  unread: () => fetch('/api/unread').then((r) => json<UnreadCounts>(r)),
  markUnread: (id: string) => post(`/api/conversations/${id}/unread`, 'POST').then((r) => json<{ unread: number }>(r)),
  markActivityUnread: (ids: string[]) => post('/api/activity/unread', 'POST', { ids }).then((r) => json<{ ids: string[] }>(r)),
  revealWorkspace: (id: string) => post(`/api/workspaces/${id}/reveal`, 'POST').then(noBody),
  markRead: (id: string) => post(`/api/conversations/${id}/read`, 'POST').then((r) => json<{ lastReadSeq: number }>(r)),
  activity: () => fetch('/api/activity').then((r) => json<ActivityItem[]>(r)),
  markActivityRead: (ids?: string[]) => post('/api/activity/read', 'POST', ids ? { ids } : {}).then((r) => json<{ ids: string[] }>(r)),
  conversations: () => fetch('/api/conversations').then((r) => json<ConversationWithMembers[]>(r)),
  messages: (id: string) => fetch(`/api/conversations/${id}/messages`).then((r) => json<Message[]>(r)),
  send: (id: string, text: string, images: string[] = []) => post(`/api/conversations/${id}/messages`, 'POST', { text, images }).then((r) => json<{ message: Message }>(r)),
  chooseProjectTeam: (id: string, proposalId: string, agentIds: string[]) =>
    post(`/api/conversations/${id}/team-proposal/${proposalId}`, 'PUT', { agentIds }).then((r) => json<{ message: Message }>(r)),
  setReaction: (messageId: string, reaction: Reaction | null) => post(`/api/messages/${messageId}/reaction`, 'PUT', { reaction }).then((r) => json<Message>(r)),
};
