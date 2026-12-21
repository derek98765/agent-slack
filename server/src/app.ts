import { Hono, type Context } from 'hono';
import { stream } from 'hono/streaming';
import { existsSync, mkdirSync, readFileSync, rmdirSync, statSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import {
  AGENT_ENGINES, AGENT_STATUSES, attachmentLine, onVacation, BUILT_IN_TEMPLATES, nextFreeName, CODEX_EFFORTS, CODEX_SANDBOXES, isCodexEffort, DISCUSS_ROUNDS_MAX, REPLY_LENGTHS,
  isDiscussionChannel, isProjectPlanningChannel, projectOfferOf, checkPlanReply, currentTeamProposal, type TeamProposalAgent, FIRST_CHAT_REPLY_TYPING_MS, planAnswerMessageText, questionOf, type Message, type PlanReply, REACTIONS, type Reaction,
  type Agent, type AgentEngine, type ConversationMode, type ConversationUsage, type EnginesInfo, type MindDetails, type ReplyLength,
  type ConversationWithMembers, type Workspace, TIP_KINDS, type TipKind,
  ENGINES, ENGINE_FIELDS, CLI_ENGINES, USAGE_PERIODS, PORTRAIT_AVATAR, engineStatus, leavesEngine, sidebarColumn, type EngineSettings, type SwitchWhen, type TaskResultState, PREVIEW_PAGES_MAX } from 'shared';
import { setAdmin } from './admin.ts';
import { addChannelMembers, ChannelError, ChannelOps, createChannel, ensureMainChannel, parseBranch } from './channels.ts';
import { ChatTasks } from './chatTasks.ts';
import { CleanupReminder } from './cleanup.ts';
import { branchHasWork, pullRequestMerged } from './archiveOffer.ts';
import { ActivityStore, quietly } from './activity.ts';
import { addSessionReviewRoutes, SessionReviewService } from './sessionReview.ts';
import { agentOverview, usageOverview } from './agentStats.ts';
import { MAX_LANGUAGE, MAX_TONE, isPortraitName, slugify, tidyLines } from './agents.ts';
import { enginesInfo } from './engines.ts';
import { addToTeam, resolveStaff, skillsNow, staffProblem, teamSkills, type SkillContext } from './teamSkills.ts';
import { listHqChannels, removeHqChannels } from './hqChannels.ts';
import { addFirstRunRoutes, postFirstChatName, postFirstChatTeam, postFirstChatWork } from './firstRun.ts';
import { EngineSwitcher } from './engineSwitch.ts';
import { codexSetup, GENERATED_FILE, installCodex, listGenerated, PortraitJobs, portraitsDir, startCodexLogin, type CodexSetup } from './portraitGen.ts';
import { pickTraits, portraitPrompt } from './portraitTraits.ts';
import { inspectSkillFolder, isSkillPath, tildify } from './skills.ts';
import { mindCognitions, readMindDetails } from './minds.ts';
import type { Db } from './db.ts';
import { listDirs, pickFolder, revealFolder } from './fs.ts';
import { agentMemory, deleteTopic, isTopicName, memoryStatus, readIndex, readTopic, teamMemory, writeIndex, writeTopic, type MemoryPlace } from './memoryIndex.ts';
import type { EventBus } from './events.ts';
import { isLocalOrigin } from './origin.ts';
import type { Orchestrator } from './orchestrator.ts';
import { ApprovalResolvedError, type ApprovalBroker } from './permissions.ts';
import { answerMessageText, QuestionBroker, QuestionError } from './questions.ts';
import type { TurnCoordinator } from './turns.ts';
import { IMPORT_SOURCES, ImportError, importAgents, listCandidates, type ImportSource } from './importer.ts';
import type { ProfileStore } from './profile.ts';
import { isTaskPriority, isTaskStatus, TaskStore, type TaskFields } from './tasks.ts';
import { avatarFiles, decodeAvatar, imageTypeOf, readAvatarFile, readUpload, removeAvatarFiles, saveUpload, writeAvatarFile } from './images.ts';
import { defaultBranch, isGitRepo } from './worktrees.ts';
import { folderMissingMessage, needsPathMessage, projectLocation, setProjectLocation } from './workspaces.ts';
import { branchChanges, canOpenPr, MergeRefused, mergeBranch, openPr } from './branchChanges.ts';
import { TaskFlow } from './taskFlow.ts';
import { openLanes } from './lanes.ts';
import type { Previews } from './previews.ts';
import { LaneRunner } from './laneRun.ts';
import { LaneMerger } from './laneMerge.ts';
import { postLaneReport } from './laneReport.ts';
import { SUMMARY_THRESHOLD } from './usage.ts';
import { contentTypeOf, fileInfos, MAX_FILE_BYTES, resolveInside } from './files.ts';
import { SYNC_OFF, type DataSync } from './sync.ts';
import { TodoError } from './todo.ts';
import { TodoBoard } from './todoBoard.ts';
import { TodoRuns } from './todoRun.ts';
import type { AccessFiles } from './todoFiles.ts';
import { addTodoRoutes } from './todoRoutes.ts';
import { addProjectFolder, inferDmProject, mentionedProject, moveDmProject, openProjectOffers, postProjectOffer, settleProjectOffer } from './dmProject.ts';

export interface AppDeps {
  db: Db;
  bus: EventBus;
  turns: TurnCoordinator;
  orchestrator: Orchestrator;
  approvals: ApprovalBroker;
  /** Agents' question cards (stage 32). Default: a broker of its own, which never has a paused turn (tests). */
  questions?: QuestionBroker;
  dataDir: string;
  /** Where Claude Code subagent files are read from for import (normally ~/.claude/agents). */
  importDir: string;
  /** Where Codex custom agent files are read from for import. Default: ~/.codex/agents. */
  codexImportDir?: string;
  /** Where Gemini CLI and Grok CLI agent files are read from. Default: ~/.gemini/agents, ~/.grok/agents. */
  geminiImportDir?: string;
  grokImportDir?: string;
  profile: ProfileStore;
  /** Which engines this machine has (tests pass a fixed answer). Default: probe the codex CLI. */
  engines?: () => EnginesInfo;
  setupProjectPath?: () => string;
  /** Whether the gh CLI is signed in (tests pass a fixed answer). Default: `gh auth status`. */
  ghSignedIn?: () => boolean;
  /** A Mind's name, cognition, skills and apps for the agent page (tests pass a fake). Default: the minds CLI. */
  mindDetails?: (mindId: string) => Promise<MindDetails>;
  /** Cognition balances for the import list, each told to `onEach` as it lands (tests pass a fake). Default: one minds
   *  CLI call per Mind, cached. */
  cognitions?: (mindIds: string[], onEach: (id: string, value: number | null) => void) => Promise<unknown>;
  /** The data sync between laptops, when set up (sync.ts). */
  sync?: DataSync | null;
  /** Portrait generation with Codex (tests pass one with a fake draw). Default: runs the codex CLI. */
  portraitJobs?: PortraitJobs;
  /** Whether Codex is installed and signed in, and installing / signing in (tests pass fakes). */
  codex?: { setup: () => CodexSetup; install: () => Promise<{ ok: boolean; output: string }>; login: () => boolean };
  /** Moves agents between engines (the server passes the one it resumes on boot and closes on shutdown). */
  switcher?: EngineSwitcher;
  /** The home folder, for `~` in a DM's folder paths. Default: the user's. */
  home?: string;
  /** Start the admin's daily cleanup check (the server does; tests call POST /api/cleanup/check instead). */
  startCleanup?: boolean;
  /** The clock the cleanup check reads (tests move it forward). */
  now?: () => number;
  /** Shows a channel's work in the browser (stage 58). Without it there are no previews (tests). */
  previews?: Previews | null;
  /** Claude Code's and Codex's settings files, for a moved TODO.md (tests pass copies). Default: the user's. */
  todoAccessFiles?: AccessFiles;
  /** This laptop's name (machine.ts). */
  machineName?: string;
}

type AgentBody = {
  name?: unknown; avatar?: unknown; portrait?: unknown; description?: unknown; role?: unknown; persona?: unknown; model?: unknown;
  language?: unknown; replyLength?: unknown; tone?: unknown;
  askPatterns?: unknown; disallowedTools?: unknown; maxBudgetUsd?: unknown;
  engine?: unknown; reasoningEffort?: unknown; sandbox?: unknown; networkAccess?: unknown; mindId?: unknown; skills?: unknown; status?: unknown; useChrome?: unknown; templateId?: unknown;
};
const MAX_AVATAR_TEXT = 16;

/** Blank = null; otherwise trimmed text up to `max` characters. `multiline` keeps line breaks (a custom tone). */
function optText(v: unknown, key: string, max: number, multiline = false): { error: string } | { value: string | null } {
  if (v === null) return { value: null };
  if (typeof v !== 'string') return { error: `${key} must be a string or null` };
  const t = multiline ? tidyLines(v) : v.replace(/\s+/g, ' ').trim();
  if (t.length > max) return { error: `${key} must be at most ${max} characters` };
  return { value: t || null };
}
const strList = (v: unknown): string[] | undefined =>
  Array.isArray(v) && v.every((x) => typeof x === 'string') ? v : undefined;

/** Validates an agent body. `current` is the agent being edited (PUT); without it every required field must be there.
 *  An image avatar (`file:...`) is only set by uploading, so the body may repeat the current one but not name a new one. */
function parseAgentBody(b: AgentBody, current?: Agent): { error: string } | { patch: Record<string, unknown> } {
  const partial = !!current;
  const patch: Record<string, unknown> = {};
  // A linked agent's description and instructions are its source file's (the form sends them back unchanged).
  for (const k of ['description', 'persona'] as const) {
    if (!current?.source || b[k] === undefined) continue;
    const same = (v: unknown) => String(v).replace(/\s+/g, ' ').trim();
    if (same(b[k]) !== same(current[k])) return { error: `${current.name}'s ${k === 'persona' ? 'instructions are' : 'description is'} read from ${current.source}. Change that file instead.` };
    b = { ...b, [k]: undefined };
  }
  if (b.name !== undefined || !partial) {
    if (typeof b.name !== 'string' || !b.name.trim()) return { error: 'name is required' };
    patch.name = b.name.trim();
  }
  if (b.avatar !== undefined) {
    if (typeof b.avatar !== 'string') return { error: 'avatar must be a string' };
    const v = b.avatar.trim();
    if (v.startsWith('file:') && v !== current?.avatar) return { error: 'upload an image with PUT /api/agents/:id/avatar' };
    if (!v.startsWith('file:') && [...v].length > MAX_AVATAR_TEXT) return { error: `avatar must be an emoji or at most ${MAX_AVATAR_TEXT} characters` };
    patch.avatar = v; // '' = the coloured initial; 'portrait' = a crop of the portrait
  }
  if (b.portrait !== undefined) {
    if (b.portrait !== null && !isPortraitName(b.portrait)) return { error: 'portrait must be a file name or null' };
    patch.portrait = b.portrait;
  }
  if (b.language !== undefined) { const r = optText(b.language, 'language', MAX_LANGUAGE); if ('error' in r) return r; patch.language = r.value; }
  if (b.tone !== undefined) { const r = optText(b.tone, 'tone', MAX_TONE, true); if ('error' in r) return r; patch.tone = r.value; }
  if (b.replyLength !== undefined) {
    if (!REPLY_LENGTHS.includes(b.replyLength as ReplyLength)) return { error: `replyLength must be one of ${REPLY_LENGTHS.join(', ')}` };
    patch.replyLength = b.replyLength;
  }
  if (b.description !== undefined) {
    if (typeof b.description !== 'string') return { error: 'description must be a string' };
    patch.description = b.description.replace(/\s+/g, ' ').trim();
  }
  if (b.role !== undefined) { const r = optText(b.role, 'role', 40); if ('error' in r) return r; patch.role = r.value ?? ''; }
  if (b.persona !== undefined) {
    if (typeof b.persona !== 'string') return { error: 'persona must be a string' };
    patch.persona = b.persona;
  }
  if (b.model !== undefined) {
    if (b.model !== null && typeof b.model !== 'string') return { error: 'model must be a string or null' };
    patch.model = b.model || null;
  }
  if (b.reasoningEffort !== undefined) {
    if (b.reasoningEffort !== null && !isCodexEffort(b.reasoningEffort)) return { error: `reasoningEffort must be null or one of ${CODEX_EFFORTS.map((x) => x.id).join(', ')}` };
    patch.reasoningEffort = b.reasoningEffort;
  }
  if (b.askPatterns !== undefined) { const l = strList(b.askPatterns); if (!l) return { error: 'askPatterns must be a string array' }; patch.askPatterns = l; }
  if (b.disallowedTools !== undefined) { const l = strList(b.disallowedTools); if (!l) return { error: 'disallowedTools must be a string array' }; patch.disallowedTools = l; }
  if (b.maxBudgetUsd !== undefined) {
    if (b.maxBudgetUsd !== null && (typeof b.maxBudgetUsd !== 'number' || !(b.maxBudgetUsd > 0))) return { error: 'maxBudgetUsd must be a positive number or null' };
    patch.maxBudgetUsd = b.maxBudgetUsd;
  }
  if (b.engine !== undefined) {
    if (!AGENT_ENGINES.includes(b.engine as AgentEngine)) return { error: `engine must be one of ${AGENT_ENGINES.join(', ')}` };
    patch.engine = b.engine;
  }
  if (b.sandbox !== undefined) {
    if (!CODEX_SANDBOXES.some((x) => x.id === b.sandbox)) return { error: `sandbox must be one of ${CODEX_SANDBOXES.map((x) => x.id).join(', ')}` };
    patch.sandbox = b.sandbox;
  }
  if (b.networkAccess !== undefined) {
    if (typeof b.networkAccess !== 'boolean') return { error: 'networkAccess must be true or false' };
    patch.networkAccess = b.networkAccess;
  }
  if (b.useChrome !== undefined) {
    if (typeof b.useChrome !== 'boolean') return { error: 'useChrome must be true or false' };
    patch.useChrome = b.useChrome;
  }
  if (b.mindId !== undefined) {
    if (b.mindId !== null && (typeof b.mindId !== 'string' || !b.mindId.trim())) return { error: 'mindId must be a string or null' };
    patch.mindId = b.mindId ? b.mindId.trim() : null;
  }
  if (b.skills !== undefined) {
    const l = b.skills === null ? [] : strList(b.skills)?.map((x) => tildify(x.trim()));
    if (!l || !l.every(isSkillPath)) return { error: 'skills must be a list of folder paths (absolute or ~/…)' };
    patch.skills = [...new Set(l)];
  }
  // Set once, when it is made: it says where the agent came from.
  if (b.templateId !== undefined && !partial) {
    if (!BUILT_IN_TEMPLATES.some((t) => t.id === b.templateId)) return { error: 'templateId must be a built-in template' };
    patch.templateId = b.templateId;
  }
  if (b.status !== undefined) {
    if (!AGENT_STATUSES.some((x) => x.id === b.status)) return { error: `status must be one of ${AGENT_STATUSES.map((x) => x.id).join(', ')}` };
    patch.status = b.status;
  }
  return { patch };
}

/** mkdir -p that reports a user-facing reason instead of a bare 500. */
function ensureDir(dir: string): string | null {
  try { mkdirSync(dir, { recursive: true }); return null; }
  catch (e) { return `could not create the folder: ${e instanceof Error ? e.message : String(e)}`; }
}

type TaskBody = {
  title?: unknown; description?: unknown; status?: unknown; assignee?: unknown; priority?: unknown;
  branch?: unknown; conversationId?: unknown; index?: unknown;
  /** With `index`: it counts every project's cards in the column, as the Tasks board shows them (stage 47). */
  acrossProjects?: unknown;
  /** The title and description the form started from (a card from TODO.md): a save over newer text is refused. */
  base?: unknown;
};

/** Validates a task body against its workspace. `partial` allows omitted fields (PUT). */
async function parseTaskBody(b: TaskBody, partial: boolean, db: Db, repoPath: string | null, appWorktrees: string):
  Promise<{ error: string } | { patch: Partial<TaskFields>; index?: number }> {
  const patch: Partial<TaskFields> = {};
  if (b.title !== undefined || !partial) {
    if (typeof b.title !== 'string' || !b.title.trim()) return { error: 'title is required' };
    patch.title = b.title.trim();
  }
  if (b.description !== undefined) {
    if (typeof b.description !== 'string') return { error: 'description must be a string' };
    patch.description = b.description;
  }
  if (b.status !== undefined) {
    if (!isTaskStatus(b.status)) return { error: 'status must be backlog, in_progress, review or done' };
    patch.status = b.status;
  }
  if (b.priority !== undefined) {
    if (!isTaskPriority(b.priority)) return { error: 'priority must be low, medium, high or urgent' };
    patch.priority = b.priority;
  }
  if (b.assignee !== undefined) {
    const a = b.assignee;
    if (a !== null && (typeof a !== 'string' || (a !== 'user' && !db.getAgent(a)))) return { error: 'assignee must be "user", an agent id, or null' };
    patch.assignee = a;
  }
  if (b.branch !== undefined) {
    const branch = parseBranch(b.branch, repoPath, appWorktrees);
    if ('error' in branch) return { error: branch.error };
    patch.branch = branch.value;
  }
  if (b.conversationId !== undefined) {
    const id = b.conversationId;
    const conversation = typeof id === 'string' ? await db.getConversation(id) : null;
    if (id !== null && !conversation) return { error: 'conversationId must be an existing conversation or null' };
    if (conversation?.isMain) return { error: '#general cannot be linked to a task' };
    patch.conversationId = conversation?.id ?? null;
  }
  if (b.index !== undefined) {
    if (typeof b.index !== 'number' || !Number.isInteger(b.index) || b.index < 0) return { error: 'index must be a whole number from 0' };
    return { patch, index: b.index };
  }
  return { patch };
}

const isDir = (p: string) => { try { return statSync(p).isDirectory(); } catch { return false; } };
const isMode = (v: unknown): v is ConversationMode => v === 'work' || v === 'discuss' || v === 'plan';
/** What people call each mode. Work became Build in stage 56 (Work is a list in the sidebar); its id stays 'work'. */
const MODE_NAMES: Record<ConversationMode, string> = { work: 'Build', discuss: 'Discuss', plan: 'Plan' };
const isHexColor = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v);

/** A refused channel change as a response; anything else is rethrown. */
function refused(c: Context, e: unknown) {
  if (e instanceof ChannelError) return c.json({ error: e.message, ...e.extra }, e.status);
  throw e;
}

export function createApp({ db, bus, turns, orchestrator, approvals, questions = new QuestionBroker({ db, bus }), dataDir, importDir, codexImportDir = join(homedir(), '.codex', 'agents'), geminiImportDir = join(homedir(), '.gemini', 'agents'), grokImportDir = join(homedir(), '.grok', 'agents'), profile, engines = () => enginesInfo(), setupProjectPath, ghSignedIn, mindDetails = (id) => readMindDetails(id), cognitions = (ids, onEach) => mindCognitions(ids, undefined, undefined, onEach), sync = null, portraitJobs = new PortraitJobs({ dataDir }), codex = { setup: codexSetup, install: installCodex, login: startCodexLogin }, startCleanup = false, now, switcher = new EngineSwitcher({ db, bus, turns, orchestrator }), home = homedir(), previews = null, todoAccessFiles, machineName }: AppDeps): Hono {
  const app = new Hono();
  const tasks = new TaskStore(db.sql);
  const todos = new TodoBoard({ db, bus, tasks, dataDir, access: todoAccessFiles, machineName, paused: () => !!sync?.loading });
  tasks.rows = todos;
  turns.tidyManager = todos.hideIds;
  app.onError((e, c) => {
    if (e instanceof TodoError) return c.json({ error: e.message, ...(e.current ? { current: e.current } : {}) }, 409);
    console.error(e);
    return c.text('Internal Server Error', 500);
  });
  const activity = new ActivityStore(db, bus, () => profile.get().displayName);
  const sessionReviews = new SessionReviewService({ db, bus, dataDir, isAgentBusy: (id) => turns.isAgentBusy(id) || switcher.has(id) });
  // Mentions and questions from before the feed kept them (or that reached the app another way) get their items.
  void activity.backfill().catch((err: unknown) => console.error('activity backfill:', err));
  const userName = () => profile.get().displayName;
  const flow = new TaskFlow({ db, bus, tasks, activity, orchestrator, workspaces: turns.workspaces, dataDir, userName, todoDetail: (task) => todos.detail(task) });
  const laneRuns = new LaneRunner({ db, bus, orchestrator });
  const laneMerges = new LaneMerger({ db, bus, orchestrator, workspaces: turns.workspaces, runner: laneRuns });
  const busy = (conversationId: string) => turns.isBusy(conversationId) || orchestrator.isActive(conversationId);
  const channelDeps = { db, bus, tasks, workspaces: turns.workspaces, dataDir, userName };
  // Before the tasks: a round's preview is settled first, so its result card can show it.
  previews?.watch(orchestrator);
  const skillContext: SkillContext = { engines, home };
  const chatTasks = new ChatTasks({ ...channelDeps, skills: skillContext, orchestrator, todos, preview: previews ? (id) => previews.latest(id) : undefined });
  void chatTasks.recover().catch((err: unknown) => console.error('task reports:', err));
  const startsLanes = {
    startLane: (lane: ConversationWithMembers) => orchestrator.handleTaskBrief(lane),
    opened: (lane: ConversationWithMembers) => quietly(activity.workOpened(lane, db.admin()?.id ?? null, lane.members.filter((m) => !m.admin).map((m) => m.name))),
  };
  const todoRuns = new TodoRuns({ ...channelDeps, todos, orchestrator, lanes: laneRuns, merger: laneMerges, openLanes: startsLanes });
  flow.inRun = { channel: (id) => todoRuns.has(id), task: (t) => todoRuns.hasItem(t.workspaceId, t.todoId) };
  laneMerges.onMerged = async (id) => {
    // A TODO run posts its own report; other lane runs get the lanes' one.
    if (!await todoRuns.finish(id)) await postLaneReport({ db, bus, userName }, id);
    await previews?.finishLanes(id).catch((err: unknown) => console.error('previews:', err));
    await chatTasks.report(id);
  };
  const ops = new ChannelOps({
    ...channelDeps, busy, prune: () => activity.prune(), inRun: (id) => todoRuns.has(id), closing: async (id) => { await previews?.close(id); },
    stop: async (id) => { chatTasks.stopped(id); orchestrator.stop(id); await orchestrator.whenIdle(id); },
  });
  const cleanup = new CleanupReminder({ db, bus, ops, now });
  if (startCleanup) cleanup.start();
  /** Busy anywhere: running or queued in any conversation. */
  const agentBusy = async (agentId: string) => turns.isAgentBusy(agentId) || switcher.has(agentId) || (await db.conversationsForAgent(agentId)).some((cv) => orchestrator.isActive(cv.id));

  /** A channel's branch in its git workspace: where Changes, Merge and Open PR act. */
  const branchOf = async (id: string): Promise<{ error: string; status: 400 | 404 | 409; needsPath?: boolean } | { conv: ConversationWithMembers; ws: Workspace; repo: string; branch: string; base: string; worktree: string | null }> => {
    const conv = (await db.getConversation(id));
    if (!conv) return { error: 'not found', status: 404 };
    if (isProjectPlanningChannel(conv)) return { error: 'This channel does not work on a git branch', status: 400 };
    const ws = conv.kind === 'group' && conv.workspaceId ? (await db.getWorkspace(conv.workspaceId)) : null;
    if (ws && ws.path === null) return { error: needsPathMessage(ws), status: 409, needsPath: true };
    const repo = ws?.path;
    if (!ws || !repo || !isGitRepo(repo)) return { error: 'this channel does not work on a git branch', status: 400 };
    const branch = turns.workspaces.branchFor(conv);
    const known = (await db.getWorktree(ws.id, branch));
    const worktree = known && existsSync(join(known.path, '.git')) ? known.path : null;
    return { conv, ws, repo, branch, base: defaultBranch(repo), worktree };
  };
  const agentDir = (id: string) => join(db.agents.dir, id);
  /** True when a DM running in this workspace (and matching `also`) has a turn going. */
  const dmBusyIn = async (workspaceId: string, also: (cv: ConversationWithMembers) => boolean = () => true) => {
    for (const cv of await db.listConversations()) {
      if (cv.kind === 'direct' && turns.isBusy(cv.id) && also(cv) && await turns.workspaces.scopeFor(cv) === workspaceId) return true;
    }
    return false;
  };
  /** After a member change: a note in the channel and the new member list for every tab. */
  const memberChange = async (conversationId: string, text: string) => {
    const message = (await db.insertMessage({ conversationId, sender: 'system', text }));
    bus.emit({ type: 'message.created', message });
    const conversation = (await db.getConversation(conversationId))!;
    bus.emit({ type: 'conversation.changed', conversation });
    return conversation;
  };
  const uploadsDir = join(dataDir, 'uploads');

  // Local-only app: refuse cross-site requests from other origins and non-JSON bodies (CSRF guard).
  app.use('*', async (c, next) => {
    if (!isLocalOrigin(c.req.header('origin'))) return c.json({ error: 'forbidden origin' }, 403);
    if (c.req.method !== 'GET' && !(c.req.header('content-type') ?? '').startsWith('application/json')) {
      return c.json({ error: 'content-type must be application/json' }, 415);
    }
    await next();
  });

  addSessionReviewRoutes(app, sessionReviews);
  addTodoRoutes(app, {
    db, bus, tasks, todos, busy, runs: todoRuns, started: () => markTipSeen('add_todo'),
    ask: async (id, text) => {
      const message = await db.insertMessage({ conversationId: id, sender: 'user', text });
      bus.emit({ type: 'message.created', message });
      orchestrator.handleUserMessage((await db.getConversation(id))!, message);
    },
  });
  app.get('/api/health', async (c) => c.json({ ok: true }));
  /** Why a Minds agent can't use this Mind, or null when it can. */
  const mindProblem = (mindId: string | null | undefined): string | null => {
    const m = engines().minds;
    if (!m?.available) return `Minds is not available: ${m?.reason ?? 'the minds CLI was not found'}`;
    if (!mindId) return 'Pick which Mind this agent is';
    return m.minds.some((x) => x.mindId === mindId) ? null : 'That Mind is not on your HelloMinds account';
  };
  /** Why a coding CLI engine can't be picked on this Mac, or null (Claude, Minds and installed CLIs). */
  const engineMissing = (engine: AgentEngine | undefined): string | null => {
    if (!engine || !CLI_ENGINES.includes(engine)) return null;
    return engineStatus(engines(), engine).available ? null : `${ENGINES[engine].label} is not available on this Mac`;
  };
  app.get('/api/agents', async (c) => c.json(db.listAgents()));
  /** When each agent last replied, in any conversation: `{ [agentId]: ISO time }`. Agents that never replied are left out. */
  app.get('/api/agents-last-used', async (c) => {
    const rows = await db.sql.many<{ id: string; at: string }>(`SELECT agent_id AS id, MAX(created_at) AS at FROM messages
      WHERE sender = 'agent' AND agent_id IS NOT NULL GROUP BY agent_id`);
    return c.json(Object.fromEntries(rows.map((r) => [r.id, r.at])));
  });
  /** Another agent whose name or slug is the same (so @mentions could not tell them apart). */
  const nameTaken = (name: string, exceptId?: string) =>
    db.listAgents().find((a) => a.id !== exceptId && (a.name.toLowerCase() === name.trim().toLowerCase() || a.slug === slugify(name))) ?? null;

  app.post('/api/agents', async (c) => {
    const parsed = parseAgentBody((await c.req.json().catch(() => ({}))) as AgentBody);
    if ('error' in parsed) return c.json({ error: parsed.error }, 400);
    const unavailable = engineMissing(parsed.patch.engine as AgentEngine | undefined);
    if (unavailable) return c.json({ error: unavailable }, 400);
    if (parsed.patch.engine === 'minds') {
      const bad = mindProblem(parsed.patch.mindId as string | null | undefined);
      if (bad) return c.json({ error: bad }, 400);
    }
    const taken = nameTaken(parsed.patch.name as string);
    if (taken) return c.json({ error: `There is already an agent called ${taken.name}. @mentions need names to be unique: pick another.` }, 409);
    const agent = db.createAgent(parsed.patch as { name: string });
    const conversation = (await db.createConversation({ kind: 'direct', title: agent.name }));
    (await db.addMember(conversation.id, agent.id));
    bus.emit({ type: 'agents.changed' });
    return c.json({ agent, conversation: (await db.getConversation(conversation.id)) }, 201);
  });

  /** Edits an agent. Another engine (or Mind) while it is replying is refused with the chats it is replying in, and nothing
   *  is saved, until the body says what to do about them: `handover: { when: 'done' | 'now', conversationIds }` (the chats
   *  the user was told about). Then everything else is saved now and the engine's settings wait for the switch
   *  (engineSwitch.ts). While one waits, picking the engine it is on cancels it and another one changes the target. */
  app.put('/api/agents/:id', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as AgentBody & { handover?: { when?: unknown; conversationIds?: unknown } };
    const cur = db.getAgent(c.req.param('id'));
    if (!cur) return c.json({ error: 'not found' }, 404);
    const when = body.handover?.when;
    if (body.handover !== undefined && when !== 'done' && when !== 'now') return c.json({ error: "handover.when must be 'done' or 'now'" }, 400);
    const asked = body.handover?.conversationIds ?? [];
    if (!Array.isArray(asked) || !asked.every((x) => typeof x === 'string')) return c.json({ error: 'handover.conversationIds must be a list of ids' }, 400);
    const parsed = parseAgentBody(body, cur);
    if ('error' in parsed) return c.json({ error: parsed.error }, 400);
    const taken = typeof parsed.patch.name === 'string' ? nameTaken(parsed.patch.name, cur.id) : null;
    if (taken) return c.json({ error: `There is already an agent called ${taken.name}. @mentions need names to be unique: pick another.` }, 409);
    // The engine's settings move together. With a switch waiting they are about where it goes.
    const settings = { ...Object.fromEntries(ENGINE_FIELDS.map((k) => [k, (cur.switching?.to ?? cur)[k]])), ...Object.fromEntries(ENGINE_FIELDS.filter((k) => parsed.patch[k] !== undefined).map((k) => [k, parsed.patch[k]])) } as EngineSettings;
    const touched = ENGINE_FIELDS.some((k) => parsed.patch[k] !== undefined);
    // The admin needs a provider with app tools and must be available to orchestrate every channel.
    if (cur.admin && !ENGINES[settings.engine].assistant) return c.json({ error: `${cur.name} is the Manager. Choose Claude or Codex, or make another agent Manager first.` }, 400);
    if (cur.admin && parsed.patch.status === 'vacation') return c.json({ error: `${cur.name} is the Manager and can't go on vacation. Make another agent Manager first.` }, 400);
    const unavailable = touched && settings.engine !== cur.engine ? engineMissing(settings.engine) : null;
    if (unavailable) return c.json({ error: unavailable }, 400);
    if (touched && settings.engine === 'minds' && (cur.engine !== 'minds' || settings.mindId !== cur.mindId)) {
      const bad = mindProblem(settings.mindId);
      if (bad) return c.json({ error: bad }, 400);
    }
    const leaves = leavesEngine(cur, settings);
    const replying = touched && leaves && !cur.switching && !when ? switcher.replyingIn(cur.id) : [];
    if (replying.length) {
      const chats = (await Promise.all(replying.map((id) => db.getConversation(id)))).filter((x) => x !== null).map(({ id, title, kind }) => ({ id, title, kind }));
      return c.json({ error: `${cur.name} is still replying in ${chats.map((x) => (x.kind === 'group' ? `#${x.title}` : 'its direct chat')).join(', ')}`, replying: chats }, 409);
    }
    // Everything but the engine's settings is saved now, whatever happens to the switch.
    const rest = { ...parsed.patch };
    for (const k of ENGINE_FIELDS) delete rest[k];
    if (Object.keys(rest).length) db.updateAgent(cur.id, rest);
    if (touched) {
      if (cur.switching && leaves) await switcher.retarget(cur.id, settings);
      else if (cur.switching) { await switcher.cancel(cur.id); db.updateAgent(cur.id, settings); }
      else if (!leaves) db.updateAgent(cur.id, settings);
      else if (when) await switcher.begin(cur, settings, when as SwitchWhen, asked as string[]);
      else await switcher.switchIdle(cur, settings);
    }
    const agent = db.getAgent(cur.id)!;
    if (cur.avatar.startsWith('file:') && !agent.avatar.startsWith('file:')) removeAvatarFiles(agentDir(cur.id));
    if (parsed.patch.name) (await db.renameDirectConversations(agent.id, agent.name));
    // Off on vacation: whatever it is running or queued for stops now.
    if (onVacation(agent) && !onVacation(cur)) {
      for (const cv of await db.conversationsForAgent(agent.id)) {
        if (turns.isAgentBusyIn(cv.id, agent.id) || orchestrator.queued(cv.id).some((w) => w.includes(agent.id))) await orchestrator.stopAgent(cv.id, agent.id);
      }
    }
    bus.emit({ type: 'agents.changed' });
    return c.json(agent);
  });

  /** Cancels an engine switch that is still waiting: the agent stays where it is. */
  app.delete('/api/agents/:id/switch', async (c) => {
    if (!db.getAgent(c.req.param('id'))) return c.json({ error: 'not found' }, 404);
    if (!(await switcher.cancel(c.req.param('id')))) return c.json({ error: 'There is no switch waiting any more: it has already happened or was cancelled.' }, 409);
    return c.json(db.getAgent(c.req.param('id')));
  });

  // An uploaded image lives next to AGENT.md; the frontmatter says `avatar: file:avatar.<ext>`.
  app.put('/api/agents/:id/avatar', async (c) => {
    const cur = db.getAgent(c.req.param('id'));
    if (!cur) return c.json({ error: 'not found' }, 404);
    const img = await decodeAvatar(((await c.req.json().catch(() => ({}))) as { dataUrl?: unknown }).dataUrl);
    if ('error' in img) return c.json({ error: img.error }, 400);
    const file = writeAvatarFile(agentDir(cur.id), img);
    const agent = db.updateAgent(cur.id, { avatar: `file:${file}` })!;
    bus.emit({ type: 'agents.changed' });
    return c.json(agent);
  });
  app.get('/api/agents/:id/avatar', async (c) => {
    const agent = db.getAgent(c.req.param('id'));
    const img = agent?.avatar.startsWith('file:') ? readAvatarFile(agentDir(agent.id), agent.avatar.slice(5)) : null;
    if (!img) return c.json({ error: 'no avatar image' }, 404);
    // The UI adds ?v=<updatedAt>, so a new upload is a new URL.
    return c.body(new Uint8Array(img.bytes), 200, { 'content-type': img.type, 'cache-control': 'private, max-age=31536000' });
  });

  app.delete('/api/agents/:id', async (c) => {
    const id = c.req.param('id');
    const agent = db.getAgent(id);
    if (!agent) return c.json({ error: 'not found' }, 404);
    if (agent.admin) return c.json({ error: `${agent.name} is the Manager and can't be deleted. Make another agent Manager first.` }, 400);
    // Running, or queued to run: a queued turn would otherwise start for an agent that no longer exists.
    if (await agentBusy(id)) {
      return c.json({ error: 'agent has a turn running' }, 409);
    }
    (await db.deleteAgent(id));
    for (const task of (await tasks.unassign(id))) bus.emit({ type: 'task.changed', task });
    (await activity.prune());
    bus.emit({ type: 'agents.changed' });
    return c.body(null, 204);
  });

  /** `?source=codex|gemini|grok` reads that CLI's agent files; the default is Claude Code subagents. */
  const importSource = (v: unknown): ImportSource => (IMPORT_SOURCES.includes(v as ImportSource) ? v as ImportSource : 'claude');
  const importFolder = (source: ImportSource) => ({ claude: importDir, codex: codexImportDir, gemini: geminiImportDir, grok: grokImportDir })[source];
  app.get('/api/import/agents', async (c) => {
    const source = importSource(c.req.query('source'));
    return c.json(listCandidates(importFolder(source), db.listAgents(), source));
  });

  app.post('/api/import/agents', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { files?: unknown; source?: unknown };
    const source = importSource(body.source);
    const files = Array.isArray(body.files) ? body.files.filter((f): f is string => typeof f === 'string') : [];
    if (!files.length) return c.json({ error: 'pick at least one agent file' }, 400);
    const unavailable = engineMissing(source);
    if (unavailable) return c.json({ error: unavailable }, 400);
    try {
      const result = (await importAgents(db, importFolder(source), files, source));
      bus.emit({ type: 'agents.changed' });
      return c.json(result, 201);
    } catch (e) {
      if (e instanceof ImportError) return c.json({ error: e.message }, 400);
      throw e;
    }
  });

  /** Your Minds on HelloMinds, each marked when an agent already is that Mind. Minds are only added by import. */
  app.get('/api/import/minds', async (c) => {
    const m = engines().minds;
    const agents = db.listAgents();
    return c.json({
      available: !!m?.available, reason: m?.available ? null : m?.reason ?? 'the minds CLI was not found',
      minds: (m?.minds ?? []).map((x) => ({ ...x, imported: agents.some((a) => a.engine === 'minds' && a.mindId === x.mindId) })),
    });
  });

  /** Each of your Minds' cognition balance (null when it couldn't be read), one JSON line `{ id, value }` per Mind as
   *  it lands, so the import tab fills in card by card. Separate from the list above because it takes one CLI call
   *  per Mind. Read in the tab's order (not yet added first, then by name), so the cards on top fill first. */
  app.get('/api/import/minds/cognition', (c) => {
    const m = engines().minds;
    c.header('content-type', 'application/x-ndjson');
    if (!m?.available) return c.body('');
    const added = new Set(db.listAgents().filter((a) => a.engine === 'minds').map((a) => a.mindId));
    const ids = [...m.minds]
      .sort((a, b) => Number(added.has(a.mindId)) - Number(added.has(b.mindId)) || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || a.mindId.localeCompare(b.mindId))
      .map((x) => x.mindId);
    return stream(c, async (s) => {
      const writes: Promise<unknown>[] = [];
      await cognitions(ids, (id, value) => { if (!s.aborted) writes.push(s.write(`${JSON.stringify({ id, value })}\n`)); });
      await Promise.all(writes);
    });
  });

  /** Adds each picked Mind as an agent with its DM. A Mind that already has an agent is skipped; a name in use gets a number. */
  app.post('/api/import/minds', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { mindIds?: unknown };
    const ids = Array.isArray(body.mindIds) ? body.mindIds.filter((f): f is string => typeof f === 'string') : [];
    if (!ids.length) return c.json({ error: 'pick at least one Mind' }, 400);
    for (const id of ids) { const bad = mindProblem(id); if (bad) return c.json({ error: bad }, 400); }
    const created: Agent[] = [];
    const skipped: string[] = [];
    for (const id of ids) {
      const mind = engines().minds!.minds.find((x) => x.mindId === id)!;
      if (db.listAgents().some((a) => a.engine === 'minds' && a.mindId === id)) { skipped.push(mind.name); continue; }
      const agent = db.createAgent({ name: nextFreeName(mind.name, db.listAgents().map((a) => a.name)), engine: 'minds', mindId: id, model: null, avatar: PORTRAIT_AVATAR, portrait: null });
      const dm = await db.createConversation({ kind: 'direct', title: agent.name });
      await db.addMember(dm.id, agent.id);
      created.push(agent);
    }
    if (created.length) bus.emit({ type: 'agents.changed' });
    return c.json({ created, skipped }, 201);
  });

  /** Moves the admin badge to this agent (stage 39): it joins every channel as orchestrator; the old admin leaves them. */
  app.post('/api/agents/:id/admin', async (c) => {
    try { return c.json(await setAdmin(db, bus, c.req.param('id'), (id) => turns.isAgentBusy(id) || switcher.has(id))); }
    catch (e) { return refused(c, e); }
  });

  /** What each agent can do now, and which templates would add what the team lacks (the Manager's list_agents). */
  app.get('/api/team-skills', (c) => c.json(teamSkills(db.listAgents(), skillContext)));
  app.get('/api/templates', async (c) => c.json({ templates: BUILT_IN_TEMPLATES }));

  const newChannelError = (b: { kind?: unknown; mode?: unknown }, allowDiscussion = false): { error: string } | null => {
    if (b.kind !== undefined && b.kind !== 'work' && !(allowDiscussion && b.kind === 'discuss')) return { error: 'Invalid channel kind' };
    if (b.mode !== undefined && !isMode(b.mode)) return { error: "mode must be 'work', 'discuss' or 'plan'" };
    return null;
  };


  /** A Minds agent's Mind: name, model, cognition balance, equipped skills and apps (read-only; changed on HelloMinds). */
  app.get('/api/agents/:id/mind', async (c) => {
    const agent = db.getAgent(c.req.param('id'));
    if (!agent) return c.json({ error: 'not found' }, 404);
    if (agent.engine !== 'minds' || !agent.mindId) return c.json({ error: 'this agent is not a Mind' }, 400);
    return c.json(await mindDetails(agent.mindId));
  });

  /** The usage stats over a period: across every workspace (Account settings), or one with `?workspace=` (Project settings). */
  app.get('/api/overview', async (c) => {
    const period = USAGE_PERIODS.find((p) => p.id === c.req.query('period'))?.id;
    if (!period) return c.json({ error: `period must be one of: ${USAGE_PERIODS.map((p) => p.id).join(', ')}` }, 400);
    const workspaceId = c.req.query('workspace') ?? null;
    if (workspaceId !== null && !(await db.getWorkspace(workspaceId))) return c.json({ error: 'workspace not found' }, 404);
    return c.json(await usageOverview(db.sql, period, new Date(), workspaceId));
  });
  /** Every project's tasks that aren't archived, done ones too: the Tasks page's one board (stage 47). */
  app.get('/api/tasks', async (c) => { await todos.syncAll(); return c.json(await tasks.listAll()); });

  app.get('/api/agents/:id/overview', async (c) => {
    const id = c.req.param('id');
    if (!db.getAgent(id)) return c.json({ error: 'not found' }, 404);
    return c.json((await agentOverview(db.sql, tasks, db.usage, id)));
  });

  // ---- memory: an index plus topic files, for an agent (MEMORY.md + memory/) and for a workspace team (TEAM.md + topics/)
  const memoryRoutes = (base: string, placeFor: (id: string) => MemoryPlace | null | Promise<MemoryPlace | null>) => {
    app.get(base, async (c) => {
      const p = await placeFor(c.req.param('id')!);
      if (!p) return c.json({ error: 'not found' }, 404);
      return c.json({ text: readIndex(p), status: memoryStatus(p) });
    });
    app.put(base, async (c) => {
      const p = await placeFor(c.req.param('id')!);
      if (!p) return c.json({ error: 'not found' }, 404);
      const body = (await c.req.json().catch(() => ({}))) as { text?: unknown; base?: unknown };
      if (typeof body.text !== 'string') return c.json({ error: 'text must be a string' }, 400);
      // `base` is the text the editor loaded: if the file changed since (the agent wrote to it), refuse instead of overwriting.
      const current = readIndex(p);
      if (typeof body.base === 'string' && body.base !== current) return c.json({ error: 'changed', text: current }, 409);
      writeIndex(p, body.text);
      return c.json({ text: body.text, status: memoryStatus(p) });
    });
    app.get(`${base}/topics/:name`, async (c) => {
      const p = await placeFor(c.req.param('id')!);
      if (!p) return c.json({ error: 'not found' }, 404);
      const text = readTopic(p, c.req.param('name'));
      return text === null ? c.json({ error: 'no such topic' }, 404) : c.json({ text });
    });
    app.put(`${base}/topics/:name`, async (c) => {
      const p = await placeFor(c.req.param('id')!);
      if (!p) return c.json({ error: 'not found' }, 404);
      const body = (await c.req.json().catch(() => ({}))) as { text?: unknown; base?: unknown };
      if (typeof body.text !== 'string') return c.json({ error: 'text must be a string' }, 400);
      if (!isTopicName(c.req.param('name'))) return c.json({ error: 'topic names are letters, digits, - _ . and end in .md' }, 400);
      const current = readTopic(p, c.req.param('name')) ?? '';
      if (typeof body.base === 'string' && body.base !== current) return c.json({ error: 'changed', text: current }, 409);
      writeTopic(p, c.req.param('name'), body.text);
      return c.json({ text: body.text, status: memoryStatus(p) });
    });
    app.delete(`${base}/topics/:name`, async (c) => {
      const p = await placeFor(c.req.param('id')!);
      if (!p) return c.json({ error: 'not found' }, 404);
      if (!deleteTopic(p, c.req.param('name'))) return c.json({ error: 'no such topic' }, 404);
      return c.json({ status: memoryStatus(p) });
    });
  };
  /** "Tidy memory": the agent reworks its notes in a turn in its DM. */
  app.post('/api/agents/:id/memory/tidy', async (c) => {
    if (!db.getAgent(c.req.param('id'))) return c.json({ error: 'not found' }, 404);
    try { (await orchestrator.tidyMemory(c.req.param('id'))); } catch (e) { return c.json({ error: e instanceof Error ? e.message : String(e) }, 400); }
    return c.body(null, 202);
  });
  memoryRoutes('/api/agents/:id/memory', (id) => (db.getAgent(id) ? agentMemory(turns.agentMemoryDir(id)) : null));
  memoryRoutes('/api/workspaces/:id/team', async (id) => ((await db.getWorkspace(id)) ? teamMemory(dataDir, id) : null));
  app.get('/api/conversations', async (c) => c.json((await db.listConversations())));

  /** A new work channel gets a card. The Manager joins; memberIds supplies the other agents. Every channel
   *  belongs to a project (stage 56), so `workspaceId: null` is refused. */
  app.post('/api/conversations', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { title?: unknown; memberIds?: unknown; workspaceId?: unknown; branch?: unknown; mode?: unknown; kind?: unknown };
    const invalid = newChannelError(body, true);
    if (invalid) return c.json(invalid, 400);
    const ids = Array.isArray(body.memberIds) ? body.memberIds.filter((x): x is string => typeof x === 'string') : [];
    try {
      const { conversation } = await createChannel(channelDeps, {
        kind: body.kind === 'discuss' ? 'discuss' : 'work', title: typeof body.title === 'string' ? body.title : '', workspaceId: body.workspaceId === null ? null : typeof body.workspaceId === 'string' ? body.workspaceId : '',
        branch: body.branch, memberIds: ids, mode: isMode(body.mode) ? body.mode : undefined,
      });
      return c.json(conversation, 201);
    } catch (e) { return refused(c, e); }
  });

  /** Channels with no project, from before stage 56, and the user's confirmed deletion of them (a backup comes first). */
  const hqDeps = { db, bus, dataDir, now: now && (() => new Date(now())), busy };
  app.get('/api/hq-channels', async (c) => c.json(await listHqChannels(hqDeps)));
  app.post('/api/hq-channels/delete', async (c) => {
    const { channels } = (await c.req.json().catch(() => ({}))) as { channels?: unknown };
    const ok = Array.isArray(channels) && channels.every((x): x is { id: string; messages: number } => typeof x?.id === 'string' && Number.isInteger(x?.messages));
    if (!ok) return c.json({ error: 'channels must be a list of { id, messages }' }, 400);
    try { return c.json(await removeHqChannels(hqDeps, channels)); } catch (e) { return refused(c, e); }
  });

  const promoting = new Set<string>();
  const scopeQuestionPending = (history: Message[], managerId: string | null) => {
    for (let i = history.length - 1; i >= 0; i--) {
      const message = history[i];
      if (message.sender === 'user' && !message.blocks.some((block) => block.type === 'team_decision')) break;
      if (message.sender !== 'agent' || message.agentId !== managerId || message.kind !== 'ask') continue;
      const question = questionOf(message);
      if (!question || question.status === 'open' || question.status === 'waiting') return true;
    }
    return false;
  };

  app.post('/api/conversations/:id/team-proposal', async (c) => {
    const main = await db.getConversation(c.req.param('id'));
    const manager = db.admin();
    if (!main || !isProjectPlanningChannel(main) || main.archivedAt || !manager) return c.json({ error: 'Suggest a team in a project planning channel.' }, 404);
    const input = await c.req.json().catch(() => ({})) as { sourceMessageId?: string; agents?: { id: string; reason: string }[] };
    if (!Array.isArray(input.agents) || !input.agents.length) return c.json({ error: 'Choose at least one available agent.' }, 400);
    const agents = new Map<string, TeamProposalAgent>();
    const everyone = db.listAgents();
    for (const entry of input.agents) {
      const ref = typeof entry?.id === 'string' ? entry.id : '';
      const reason = typeof entry?.reason === 'string' ? entry.reason.trim() : '';
      if (!reason || reason.length > 180) return c.json({ error: 'Give each agent a short reason.' }, 400);
      // "new:<template>": an expert the team lacks, or the one who has it after all.
      const staff = ref.startsWith('new:') ? resolveStaff(everyone, [ref], skillContext) : null;
      const add = staff?.adds[0];
      const agent = db.getAgent(staff ? staff.agentIds[0] ?? '' : ref);
      if (add && !add.agentId) { agents.set(`new:${add.templateId}`, { id: `new:${add.templateId}`, name: add.name, reason, add }); continue; }
      if (!agent || agent.admin || onVacation(agent)) {
        return c.json({ error: ref.startsWith('new:') ? `${ref} can't be added now: see list_agents.` : 'Choose existing, available agents, or new:<template id> for an expert the team lacks.' }, 400);
      }
      const skills = skillsNow(everyone, [agent.id], home)?.[agent.id];
      agents.set(agent.id, { id: agent.id, name: agent.name, reason, ...(add ? { add } : {}), ...(skills ? { skills } : {}) });
    }
    if (promoting.has(main.id)) return c.json({ error: 'A team or work channel is already being updated.' }, 409);
    promoting.add(main.id);
    try {
      const history = await db.listMessages(main.id);
      const source = history.find((message) => message.id === input.sourceMessageId && message.sender === 'user');
      if (!source) return c.json({ error: 'Suggest a team in response to a user message.' }, 409);
      const current = currentTeamProposal(history);
      if (current && !current.opened && current.proposal.sourceMessageId === source.id && !current.decision) {
        return c.json({ error: 'The team card for this message is already waiting for the user.' }, 409);
      }
      const revising = current && !current.opened && (!current.decision || current.decision.agentIds.length > 0);
      const sourceMessageId = revising ? current.proposal.sourceMessageId : source.id;
      const text = 'Suggested team';
      const message = await db.insertMessage({
        conversationId: main.id, sender: 'agent', agentId: manager.id, text,
        blocks: [{ type: 'team_proposal', sourceMessageId, agents: [...agents.values()] }],
      });
      bus.emit({ type: 'message.created', message });
      return c.json({ message }, 201);
    } finally {
      promoting.delete(main.id);
    }
  });

  app.put('/api/conversations/:id/team-proposal/:proposalId', async (c) => {
    const main = await db.getConversation(c.req.param('id'));
    if (!main || !isProjectPlanningChannel(main) || main.archivedAt) return c.json({ error: 'This team card is no longer available.' }, 404);
    const input = await c.req.json().catch(() => ({})) as { agentIds?: unknown };
    if (!Array.isArray(input.agentIds) || !input.agentIds.every((id): id is string => typeof id === 'string')) {
      return c.json({ error: 'Choose agents from the suggested team.' }, 400);
    }
    const ids = [...new Set(input.agentIds)];
    if (promoting.has(main.id)) return c.json({ error: 'A team or work channel is already being updated.' }, 409);
    promoting.add(main.id);
    try {
      const history = await db.listMessages(main.id);
      const current = currentTeamProposal(history);
      if (!current || current.id !== c.req.param('proposalId') || current.decision || current.opened) {
        return c.json({ error: 'This team card is no longer waiting for a response.' }, 409);
      }
      let chosen = current.proposal.agents.filter((agent) => ids.includes(agent.id));
      const joins = (a: TeamProposalAgent) => !!a.add && !a.add.agentId;
      if (chosen.length !== ids.length || chosen.some((a) => {
        const agent = joins(a) ? null : db.getAgent(a.id);
        return !joins(a) && (!agent || agent.admin || onVacation(agent));
      })) return c.json({ error: 'One of those agents is unavailable. Change the selection or ask for a revised team.' }, 409);
      const adds = chosen.flatMap((a) => a.add ?? []);
      const problem = staffProblem(db.listAgents(), { adds, skills: Object.fromEntries(chosen.flatMap((a) => (a.skills ? [[a.id, a.skills]] : []))) }, skillContext);
      if (problem) return c.json({ error: problem }, 409);
      if (adds.length) {
        // The user agreed to them on the card, which from now on names the agents they became.
        const added = await addToTeam({ db, bus }, adds, skillContext);
        const became = new Map(adds.map((add, i) => [add, db.getAgent(added[i])!]));
        const named = current.proposal.agents.map((a) => {
          const agent = a.add && became.get(a.add);
          return agent ? { id: agent.id, name: agent.name, reason: a.reason } : a;
        });
        const agreed = chosen.map((a) => current.proposal.agents.indexOf(a));
        chosen = agreed.map((i) => named[i]);
        const card = (await db.getMessage(current.id))!;
        const updated = await db.updateMessage(card.id, { text: card.text, blocks: card.blocks.map((b) => (b.type === 'team_proposal' ? { ...b, agents: named } : b)) });
        if (updated) bus.emit({ type: 'message.updated', message: updated });
      }
      const text = chosen.length
        ? 'Use the selected team for this work. Ask me about any scope that still needs a decision, then start when the work is clear.'
        : 'Skip this team suggestion.';
      const message = await db.insertMessage({
        conversationId: main.id, sender: 'user', text,
        blocks: [{ type: 'text', text }, { type: 'team_decision', proposalId: current.id, agentIds: [...new Set(chosen.map(({ id }) => id))] }],
      });
      bus.emit({ type: 'message.created', message });
      if (chosen.length && !scopeQuestionPending(history, main.orchestratorId)) orchestrator.handleUserMessage(main, message);
      return c.json({ message }, 201);
    } finally {
      promoting.delete(main.id);
    }
  });

  app.post('/api/conversations/:id/start-work', async (c) => {
    const main = await db.getConversation(c.req.param('id'));
    if (!main?.workspaceId || !isProjectPlanningChannel(main) || main.archivedAt) return c.json({ error: 'Open new work from a project planning channel.' }, 404);
    const input: { name?: unknown; title?: unknown; brief?: unknown; members?: unknown; proposed?: unknown; sourceMessageId?: unknown } = await c.req.json().catch(() => ({}));
    if (typeof input.name !== 'string' || typeof input.brief !== 'string' || !input.brief.trim()
      || input.name.length > 80 || input.brief.length > 4000 || !Array.isArray(input.members)) {
      return c.json({ error: 'Give the channel a name, members and a short brief.' }, 400);
    }
    if (promoting.has(main.id)) return c.json({ error: 'A channel is already being opened from this project.' }, 409);
    promoting.add(main.id);
    try {
      const history = await db.listMessages(main.id);
      const request = typeof input.sourceMessageId === 'string' ? await db.getMessage(input.sourceMessageId) : null;
      if (!request || request.conversationId !== main.id || request.sender !== 'user') {
        return c.json({ error: 'There is no user request to open a channel from.' }, 409);
      }
      const alreadyOpened = history.some((message) => message.blocks.some((block) => block.type === 'work_link' && block.sourceMessageId === request.id));
      if (alreadyOpened && input.proposed !== true) return c.json({ error: 'This request already has a work channel. Ask before splitting it.' }, 409);
      const current = currentTeamProposal(history);
      const active = current && !current.opened ? current : null;
      if (active && !active.decision) return c.json({ error: 'Wait for the user to choose or skip the suggested team.' }, 409);
      const approved = active?.decision?.agentIds.length ? active : null;
      if (approved && scopeQuestionPending(history, main.orchestratorId)) {
        return c.json({ error: 'Wait for the user to answer the scope question before starting.' }, 409);
      }
      const memberIds = approved?.decision?.agentIds ?? input.members.filter((member): member is string => typeof member === 'string');
      if (!memberIds.some((id) => id !== main.orchestratorId)) return c.json({ error: 'Choose a team to carry out the work.' }, 400);
      if (approved && memberIds.some((id) => {
        const agent = db.getAgent(id);
        return !agent || agent.admin || onVacation(agent);
      })) return c.json({ error: 'The agreed team is no longer available. Show a revised team card before starting.' }, 409);
      const { conversation, task } = await createChannel(channelDeps, {
        kind: 'work', title: input.name, taskTitle: typeof input.title === 'string' ? input.title.trim().slice(0, 80) : undefined, workspaceId: main.workspaceId,
        memberIds,
      });
      if (task) {
        const updated = await tasks.update(task.id, { description: input.brief });
        if (updated) bus.emit({ type: 'task.changed', task: updated });
      }
      const initialRequest = approved && history.find((message) => message.id === approved.proposal.sourceMessageId);
      const brief = `Request from [#${main.title}](#/c/${main.id}):\n\n${initialRequest ? initialRequest.text : request.text}\n\nWork brief:\n${input.brief}`;
      const kickoff = await db.insertMessage({ conversationId: conversation.id, sender: 'user', kind: 'task', text: brief, blocks: [{ type: 'text', text: brief }, { type: 'work_kickoff' }] });
      bus.emit({ type: 'message.created', message: kickoff });
      const text = `Started [#${conversation.title}](#/c/${conversation.id}).`;
      const link = await db.insertMessage({ conversationId: main.id, sender: 'system', text, blocks: [
        { type: 'text', text },
        { type: 'work_link', sourceMessageId: request.id, conversationId: conversation.id, title: conversation.title,
          firstForRequest: !alreadyOpened, ...(approved ? { teamProposalId: approved.id } : {}) },
      ] });
      bus.emit({ type: 'message.created', message: link });
      orchestrator.handleTaskBrief(conversation);
      await quietly(activity.workOpened(conversation, db.admin()?.id ?? null, conversation.members.filter((m) => !m.admin).map((m) => m.name)));
      return c.json(conversation, 201);
    } catch (error) {
      return refused(c, error);
    } finally {
      promoting.delete(main.id);
    }
  });

  /** Stage 49: the Manager's open_lanes tool. The channel is lane 1; lanes 2 and 3 get work channels of their own. */
  app.post('/api/conversations/:id/lanes', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { items?: unknown; lanes?: unknown; alone?: unknown; brief?: unknown };
    const numbers = (x: unknown) => Array.isArray(x) && x.every((n) => typeof n === 'number');
    if (!Array.isArray(body.items) || !body.items.every((t) => typeof t === 'string' && t.trim()) || !Array.isArray(body.lanes)
      || !body.lanes.every((l) => l && typeof l === 'object' && numbers((l as { items?: unknown }).items))
      || (body.alone !== undefined && !numbers(body.alone)) || (body.brief !== undefined && typeof body.brief !== 'string')) {
      return c.json({ error: 'Give the TODO items and the lanes (item numbers per lane).' }, 400);
    }
    const names = (x: unknown) => (Array.isArray(x) ? x.filter((n): n is string => typeof n === 'string') : undefined);
    const teams = (body.lanes as { items: number[]; builders?: unknown; reviewer?: unknown }[]).map((l) => ({ items: l.items, builders: names(l.builders), reviewer: typeof l.reviewer === 'string' ? l.reviewer : undefined }));
    try {
      const { lanes } = await todoRuns.openLanes(c.req.param('id'), teams, body.alone as number[] | undefined, (body.brief as string | undefined) ?? '')
        ?? await openLanes({ ...channelDeps, ...startsLanes }, c.req.param('id'), { items: body.items as string[], lanes: teams.map(({ items }) => ({ items })), alone: body.alone as number[] | undefined }, (body.brief as string | undefined) ?? '');
      return c.json({ lanes }, 201);
    } catch (e) { return refused(c, e); }
  });

  /** Stage 49: the Manager's finish_lane tool. The lane reports each of its items: done, or open with its issues. */
  app.post('/api/conversations/:id/lane-finish', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { items?: unknown; partial?: unknown };
    const ok = Array.isArray(body.items) && body.items.every((i) => i && typeof i === 'object'
      && typeof (i as { n?: unknown }).n === 'number' && typeof (i as { done?: unknown }).done === 'boolean'
      && ((i as { issues?: unknown }).issues === undefined || typeof (i as { issues?: unknown }).issues === 'string'));
    if (!ok || (body.partial !== undefined && typeof body.partial !== 'boolean')) return c.json({ error: 'Report each item: its number, done (true or false) and, when open, its issues.' }, 400);
    try { return c.json({ text: await laneRuns.finish(c.req.param('id'), body.items as { n: number; done: boolean; issues?: string }[], body.partial === true) }); }
    catch (e) { return refused(c, e); }
  });

  /** Adds an agent to a channel. It catches up on the history the next time it is mentioned or assigned. */
  app.post('/api/conversations/:id/members', async (c) => {
    const conv = (await db.getConversation(c.req.param('id')));
    if (!conv) return c.json({ error: 'not found' }, 404);
    if (conv.kind !== 'group') return c.json({ error: 'only channels have members you can change' }, 400);
    const { agentId, byAdmin } = (await c.req.json().catch(() => ({}))) as { agentId?: unknown; byAdmin?: unknown };
    if (typeof agentId !== 'string') return c.json({ error: 'agentId must be an existing agent' }, 400);
    // The admin's add_member tool says so: the note names the admin, not the user.
    const by = byAdmin === true ? db.admin()?.name ?? userName() : userName();
    try { return c.json(await addChannelMembers(db, bus, conv.id, [agentId], by, { strict: true }), 201); }
    catch (e) { return refused(c, e); }
  });

  /** Removes an agent from a channel unless it is the Manager or has a turn running here. */
  app.delete('/api/conversations/:id/members/:agentId', async (c) => {
    const conv = (await db.getConversation(c.req.param('id')));
    if (!conv) return c.json({ error: 'not found' }, 404);
    if (conv.kind !== 'group') return c.json({ error: 'only channels have members you can change' }, 400);
    const agent = conv.members.find((m) => m.id === c.req.param('agentId'));
    if (!agent) return c.json({ error: 'not a member of this channel' }, 404);
    if (agent.admin) return c.json({ error: `${agent.name} is the Manager: it is in every channel and orchestrates it` }, 400);
    if (conv.archivedAt) return c.json({ error: `#${conv.title} is archived: unarchive it first` }, 409);
    if (turns.isAgentBusyIn(conv.id, agent.id)) return c.json({ error: `${agent.name} is still working here; wait for it to finish or press Stop` }, 409);
    const { byAdmin } = (await c.req.json().catch(() => ({}))) as { byAdmin?: unknown };
    const by = byAdmin === true ? db.admin()?.name ?? userName() : userName();
    (await db.removeMember(conv.id, agent.id));
    return c.json(await memberChange(conv.id, `${by} removed @${agent.name} from the channel.`));
  });

  app.put('/api/conversations/:id', async (c) => {
    const conv = (await db.getConversation(c.req.param('id')));
    if (!conv) return c.json({ error: 'not found' }, 404);
    const body = (await c.req.json().catch(() => ({}))) as {
      maxAgentTurns?: unknown; maxCostUsd?: unknown; branch?: unknown; workspaceId?: unknown; mode?: unknown; discussRounds?: unknown; starred?: unknown; title?: unknown;
    };
    const patch: {
      maxAgentTurns?: number; maxCostUsd?: number | null; branch?: string | null;
      mode?: ConversationMode; discussRounds?: number; starred?: boolean;
    } = {};
    if (conv.archivedAt) return c.json({ error: `#${conv.title} is archived: unarchive it first`, archived: true }, 409);
    // A new name renames its card too (and keeps the branch).
    if (body.title !== undefined) {
      if (typeof body.title !== 'string') return c.json({ error: 'title must be a string' }, 400);
      try { await ops.rename(await ops.fromConversation(conv.id), body.title); } catch (e) { return refused(c, e); }
    }
    if (body.starred !== undefined) {
      if (typeof body.starred !== 'boolean') return c.json({ error: 'starred must be a boolean' }, 400);
      if (conv.isMain && body.starred) return c.json({ error: '#general already stays at the top of its project' }, 400);
      // Starred holds only channels with no project (stage 48): a project's channels are in the Work list.
      if (conv.kind === 'group' && conv.workspaceId && body.starred) return c.json({ error: "a project's channels are in the Work list; only a channel with no project can be starred" }, 400);
      patch.starred = body.starred;
    }
    // The mode applies from the next message: a discussion or work round already running finishes as it started.
    if (body.mode !== undefined) {
      if (!isMode(body.mode)) return c.json({ error: "mode must be 'work', 'discuss' or 'plan'" }, 400);
      if (conv.kind !== 'group' && body.mode === 'discuss') return c.json({ error: "a DM's mode is 'work' or 'plan'" }, 400);
      if (body.mode === 'work' && isProjectPlanningChannel(conv)) return c.json({ error: 'Agents build in a work channel. A planning channel is read-only: use Discuss or Plan.' }, 400);
      if (body.mode !== 'discuss' && !isProjectPlanningChannel(conv) && isDiscussionChannel(conv)) return c.json({ error: 'a discussion channel stays in Discuss mode: make it a task to put agents to work' }, 400);
      patch.mode = body.mode;
    }
    if (body.discussRounds !== undefined) {
      const n = body.discussRounds;
      if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > DISCUSS_ROUNDS_MAX) return c.json({ error: `discussRounds must be a whole number from 1 to ${DISCUSS_ROUNDS_MAX}` }, 400);
      patch.discussRounds = n;
    }
    if (typeof body.branch === 'string' && body.branch.trim() === conv.branch) delete body.branch; // unchanged: not re-checked
    if (conv.isMain && body.branch !== undefined) {
      if (body.branch !== null) return c.json({ error: '#general reads the project folder and has no branch' }, 400);
      delete body.branch;
    }
    if (body.branch !== undefined) {
      if (conv.kind !== 'group') return c.json({ error: 'only channels have a branch; a DM works on chat/<agent> in its project' }, 400);
      if (isDiscussionChannel(conv)) return c.json({ error: 'a discussion channel has no branch: make it a task first' }, 400);
      const ws = conv.workspaceId ? (await db.getWorkspace(conv.workspaceId)) : null;
      const branch = parseBranch(body.branch, ws?.path ?? null, join(dataDir, 'worktrees'));
      if ('error' in branch) return c.json({ error: branch.error }, 400);
      if (branch.value !== conv.branch && (turns.isBusy(conv.id) || orchestrator.isActive(conv.id))) return c.json({ error: 'agents are still replying' }, 409);
      patch.branch = branch.value;
    }
    // A DM's project (stage 47): checked here, moved last, with its note in the chat.
    if (body.workspaceId !== undefined) {
      if (conv.kind !== 'direct') return c.json({ error: 'a channel stays in its project' }, 400);
      if (body.workspaceId !== null && (typeof body.workspaceId !== 'string' || !(await db.getWorkspace(body.workspaceId)))) return c.json({ error: 'workspaceId must be an existing project or null' }, 400);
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
    // A new branch means a new cwd, and a Claude session can't be resumed from elsewhere: start fresh sessions.
    if (patch.branch !== undefined && patch.branch !== conv.branch) (await db.resetSessions(conv.id));
    (await db.updateConversation(conv.id, patch));
    if (body.workspaceId !== undefined) await moveDmProject(db, bus, conv, body.workspaceId as string | null);
    if (patch.mode && patch.mode !== conv.mode) {
      const note = (await db.insertMessage({ conversationId: conv.id, sender: 'system', text: `Switched to ${MODE_NAMES[patch.mode]} mode.` }));
      bus.emit({ type: 'message.created', message: note });
    }
    const updated = (await db.getConversation(conv.id))!;
    bus.emit({ type: 'conversation.changed', conversation: updated });
    return c.json(updated);
  });

  /** Drag-to-reorder in the sidebar (stage 37): `{ index }` within the conversation's section, counted without it. */
  app.post('/api/conversations/:id/move', async (c) => {
    const conv = await db.getConversation(c.req.param('id'));
    if (!conv) return c.json({ error: 'not found' }, 404);
    if (!sidebarColumn(conv)) return c.json({ error: conv.archivedAt ? 'an archived channel is not in the sidebar' : conv.kind === 'group' ? "a project's channels are ordered by activity; only starred channels move" : 'the Manager chat stays first' }, 400);
    const { index } = (await c.req.json().catch(() => ({}))) as { index?: unknown };
    if (typeof index !== 'number' || !Number.isInteger(index) || index < 0) return c.json({ error: 'index must be a whole number, 0 or more' }, 400);
    const changed = (await db.moveConversation(conv.id, index))!;
    for (const conversation of changed) bus.emit({ type: 'conversation.changed', conversation });
    return c.json(changed.find((x) => x.id === conv.id));
  });

  /** Where an agent would run right now (nothing is created). For a DM the first member's slug names the auto branch. */
  /** The rolling summary (null until the conversation first gets long). Editing it changes what the next fresh session starts from. */
  app.get('/api/conversations/:id/summary', async (c) => {
    const conv = (await db.getConversation(c.req.param('id')));
    if (!conv) return c.json({ error: 'not found' }, 404);
    return c.json({ summary: (await db.summaries.get(conv.id)) });
  });
  app.put('/api/conversations/:id/summary', async (c) => {
    const conv = (await db.getConversation(c.req.param('id')));
    if (!conv) return c.json({ error: 'not found' }, 404);
    const body = (await c.req.json().catch(() => ({}))) as { text?: unknown };
    if (typeof body.text !== 'string' || !body.text.trim()) return c.json({ error: 'text must be a non-empty string' }, 400);
    if (!(await db.summaries.get(conv.id))) return c.json({ error: 'this conversation has no summary yet' }, 404);
    return c.json({ summary: (await db.summaries.edit(conv.id, body.text)) });
  });

  /** What agents' old engines wrote for their new ones here, newest first. `read`: the agent has a session from it already. */
  app.get('/api/conversations/:id/handovers', async (c) => {
    const conv = (await db.getConversation(c.req.param('id')));
    if (!conv) return c.json({ error: 'not found' }, 404);
    const list = (await db.handovers.list(conv.id)).filter((h) => db.getAgent(h.agentId));
    return c.json(await Promise.all(list.map(async (h) => ({ ...h, read: (await db.liveSessions(h.agentId)).some((s) => s.conversationId === conv.id) }))));
  });
  app.put('/api/conversations/:id/handovers/:agentId', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { text?: unknown };
    if (typeof body.text !== 'string' || !body.text.trim()) return c.json({ error: 'text must be a non-empty string' }, 400);
    const h = await db.handovers.edit(c.req.param('id'), c.req.param('agentId'), body.text);
    return h ? c.json(h) : c.json({ error: 'there is no such summary any more' }, 404);
  });

  /** Tokens and cost so far: totals and per agent (with each agent's latest context size). */
  app.get('/api/conversations/:id/usage', async (c) => {
    const conv = (await db.getConversation(c.req.param('id')));
    if (!conv) return c.json({ error: 'not found' }, 404);
    const body: ConversationUsage = { totals: (await db.usage.conversationTotals(conv.id)), byAgent: (await db.usage.conversationByAgent(conv.id)), summaryThreshold: SUMMARY_THRESHOLD };
    return c.json(body);
  });

  app.get('/api/conversations/:id/target', async (c) => {
    const conv = (await db.getConversation(c.req.param('id')));
    if (!conv) return c.json({ error: 'not found' }, 404);
    return c.json((await turns.workspaces.targetFor(conv, conv.members[0]?.slug)));
  });

  /** Deletes a channel and its task card with it (one object). A direct chat is removed with its agent, unless the
   *  agent's file is already gone (then it is just clutter). */
  app.delete('/api/conversations/:id', async (c) => {
    try { await ops.remove(await ops.fromConversation(c.req.param('id'))); return c.body(null, 204); }
    catch (e) { return refused(c, e); }
  });

  // ---- archive (stage 39): a channel and its card together, from either side. `stop: true` stops agents first.
  const archiveRoute = (pair: (id: string) => ReturnType<ChannelOps['fromTask']>) => async (c: Context) => {
    const { stop } = (await c.req.json().catch(() => ({}))) as { stop?: unknown };
    try {
      const r = await ops.archive(await pair(c.req.param('id')!), { stop: stop === true });
      return c.json({ conversation: r.conv, task: r.task, keptWorktree: r.keptWorktree, warning: r.warning });
    } catch (e) { return refused(c, e); }
  };
  const unarchiveRoute = (pair: (id: string) => ReturnType<ChannelOps['fromTask']>) => async (c: Context) => {
    try { const r = await ops.unarchive(await pair(c.req.param('id')!)); return c.json({ conversation: r.conv, task: r.task }); }
    catch (e) { return refused(c, e); }
  };
  app.post('/api/conversations/:id/archive', archiveRoute((id) => ops.fromConversation(id)));
  app.post('/api/conversations/:id/unarchive', unarchiveRoute((id) => ops.fromConversation(id)));
  app.post('/api/tasks/:id/archive', archiveRoute((id) => ops.fromTask(id)));
  app.post('/api/tasks/:id/unarchive', unarchiveRoute((id) => ops.fromTask(id)));
  /** Whether archiving or deleting would leave unmerged work behind (for the confirm's warning). */
  app.get('/api/conversations/:id/archive-offer', async (c) => {
    const channel = await db.getConversation(c.req.param('id'));
    if (!channel || channel.isMain || channel.archivedAt || !channel.taskId || !channel.workspaceId) return c.json({ ready: false });
    const task = await tasks.forConversation(channel.id);
    const ws = await db.getWorkspace(channel.workspaceId);
    if (!task || !ws?.path) return c.json({ ready: false });
    const state = await ops.branchState(channel);
    if (!state.git) return c.json({ ready: task.status === 'done' });
    const local = state.merged && state.branch && (task.status === 'done' || await branchHasWork(ws.path, state.branch));
    const remote = !local && task.prUrl && await pullRequestMerged(task.prUrl, ws.path);
    return c.json({ ready: !!(local || remote) });
  });

  app.get('/api/conversations/:id/branch-state', async (c) => {
    try { return c.json(await ops.branchState((await ops.fromConversation(c.req.param('id'))).conv)); }
    catch (e) { return refused(c, e); }
  });
  /** "Make this a task": a discussion channel gets its card and a branch. */
  app.post('/api/conversations/:id/task', async (c) => {
    const { title } = (await c.req.json().catch(() => ({}))) as { title?: unknown };
    if (title !== undefined && typeof title !== 'string') return c.json({ error: 'title must be a string' }, 400);
    try {
      const { conv } = await ops.fromConversation(c.req.param('id'));
      const r = await ops.makeTask(conv!, title as string | undefined);
      return c.json({ conversation: r.conv, task: r.task }, 201);
    } catch (e) { return refused(c, e); }
  });
  /** The workspace's archived cards (archived channels are in the conversation list, marked). */
  app.get('/api/workspaces/:id/archived-tasks', async (c) => {
    const ws = await db.getWorkspace(c.req.param('id'));
    if (!ws) return c.json({ error: 'not found' }, 404);
    return c.json(await tasks.listArchived(ws.id));
  });

  // ---- the admin's cleanup reminder
  app.post('/api/cleanup/check', async (c) => c.json({ message: await cleanup.check() }));
  app.get('/api/cleanup/:id', async (c) => {
    try { return c.json(await cleanup.rows(c.req.param('id'))); } catch (e) { return refused(c, e); }
  });
  app.post('/api/cleanup/:id/all', async (c) => {
    const body = await c.req.json<{ channelIds?: unknown }>().catch(() => ({} as { channelIds?: unknown }));
    const ids = body.channelIds;
    if (ids !== undefined && (!Array.isArray(ids) || !ids.length || ids.some((id) => typeof id !== 'string'))) {
      return c.json({ error: 'channelIds must contain the channels confirmed for archive' }, 400);
    }
    try { return c.json(await cleanup.cleanAll(c.req.param('id'), ids)); } catch (e) { return refused(c, e); }
  });
  app.post('/api/cleanup/:id/undo', async (c) => {
    try { return c.json(await cleanup.undo(c.req.param('id'))); } catch (e) { return refused(c, e); }
  });

  /** The user is looking at the conversation: its replies and activity items count as read. */
  app.post('/api/conversations/:id/read', async (c) => {
    const conv = (await db.getConversation(c.req.param('id')));
    if (!conv) return c.json({ error: 'not found' }, 404);
    return c.json({ lastReadSeq: (await activity.markConversationRead(conv.id)) });
  });
  /** Mark unread: back to just before the latest reply. */
  app.post('/api/conversations/:id/unread', async (c) => {
    const conv = (await db.getConversation(c.req.param('id')));
    if (!conv) return c.json({ error: 'not found' }, 404);
    return c.json({ unread: (await activity.markConversationUnread(conv.id)) });
  });

  app.get('/api/conversations/:id/messages', async (c) => {
    const conv = (await db.getConversation(c.req.param('id')));
    if (!conv) return c.json({ error: 'not found' }, 404);
    // Opening a chat looks for Mind replies that came in later; they arrive as new messages over the event stream.
    for (const m of conv.members) if (m.engine === 'minds') void (await turns.checkMindReplies(conv.id, m.id));
    return c.json((await db.listMessages(conv.id)));
  });

  app.post('/api/conversations/:id/messages', async (c) => {
    let conv = (await db.getConversation(c.req.param('id')));
    if (!conv) return c.json({ error: 'not found' }, 404);
    const body = (await c.req.json().catch(() => ({}))) as { text?: unknown; images?: unknown; asAdmin?: unknown };
    const typed = typeof body.text === 'string' ? body.text.trim() : '';
    const words = body.asAdmin === true ? todos.hideIds(typed) : typed;
    if (conv.archivedAt) return c.json({ error: `#${conv.title} is archived: unarchive it to reply`, archived: true }, 409);
    // The admin's post_message tool: the message shows as from the admin and is handled like the user's.
    const admin = body.asAdmin === true ? db.admin() : null;
    if (body.asAdmin === true && conv.kind !== 'group') return c.json({ error: 'the Manager posts for you in channels only' }, 400);
    if (body.asAdmin === true && !admin) return c.json({ error: 'there is no Manager' }, 400);
    const images = Array.isArray(body.images) ? body.images : [];
    if (!words && !images.length) return c.json({ error: 'text is required' }, 400);
    if (images.length > 10) return c.json({ error: 'at most 10 images per message' }, 400);
    const manager = conv.kind === 'direct' && conv.members[0]?.admin ? conv.members[0] : null;
    if (manager && !images.length) {
      const introduction = await postFirstChatName(db, conv.id, manager.id, words);
      if (introduction) {
        if ('error' in introduction) return c.json({ error: introduction.error }, 400);
        await profile.load();
        bus.emit({ type: 'message.created', message: introduction.message });
        bus.emit({ type: 'message.created', message: introduction.reply, typingMs: FIRST_CHAT_REPLY_TYPING_MS });
        bus.emit({ type: 'profile.changed', profile: profile.get() });
        bus.emit({ type: 'setup.changed' });
        return c.json({ message: introduction.message }, 201);
      }
      const answered = await postFirstChatWork(db, bus, conv.id, manager, words) ?? await postFirstChatTeam(db, bus, conv.id, manager, words);
      if (answered) return c.json({ message: answered }, 201);
    }
    const paths: string[] = [];
    for (const img of images) {
      const saved = await saveUpload(uploadsDir, img);
      if ('error' in saved) return c.json({ error: saved.error }, 400);
      paths.push(saved.path);
    }
    const text = [words, ...paths.map(attachmentLine)].filter(Boolean).join('\n\n');

    // A new message passes over an unanswered "Move this chat to …?" card: the message it held runs where the chat is.
    if (conv.kind === 'direct') {
      for (const offer of await openProjectOffers(db, conv.id)) {
        const settled = await settleProjectOffer(db, bus, offer, 'skipped');
        const held = settled && await db.getMessage(projectOfferOf(settled)!.sourceMessageId);
        if (held) orchestrator.handleUserMessage(conv, held);
      }
    }
    // A `#project` in a DM moves it there for this message and after: settled before the turn, its note above the message.
    // Without one, a DM in No project that names a project in plain words or gives a path in one moves too; a folder in
    // no project, or a name that is a common word, asks first with a card, and the turn waits for the answer.
    const named = conv.kind === 'direct' && words ? mentionedProject(words, await db.listWorkspaces()) : null;
    const inferred = named ? null : await inferDmProject(db, conv, words, { home, dataDir });
    if (named) conv = await moveDmProject(db, bus, conv, named.id);
    else if (inferred && 'move' in inferred) conv = await moveDmProject(db, bus, conv, inferred.move.id);
    const message = (await db.insertMessage(admin ? { conversationId: conv.id, sender: 'agent', agentId: admin.id, kind: 'relay', text, blocks: [{ type: 'text', text }] } : { conversationId: conv.id, sender: 'user', text }));
    bus.emit({ type: 'message.created', message });
    if (inferred && 'ask' in inferred) await postProjectOffer(db, bus, conv.id, message, inferred.ask, home);
    else orchestrator.handleUserMessage(conv, message);
    return c.json({ message }, 201);
  });

  /** Answers a DM's "Add … as a project?" or "Move this chat to …?" card: `{ accept }`. Yes adds the folder as a project
   *  (or finds the one it already is) and moves the chat; either way the message it held then goes to the agent. */
  app.post('/api/messages/:id/project-offer', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { accept?: unknown };
    if (typeof body.accept !== 'boolean') return c.json({ error: 'accept must be true or false' }, 400);
    const cur = await db.getMessage(c.req.param('id'));
    const block = cur ? projectOfferOf(cur) : null;
    const conv = cur ? await db.getConversation(cur.conversationId) : null;
    if (!cur || !block || !conv) return c.json({ error: 'not found' }, 404);
    if (block.status !== 'open') return c.json({ error: 'already answered' }, 409);
    if (conv.archivedAt) return c.json({ error: `${conv.title} is archived: unarchive it to reply`, archived: true }, 409);
    let target: string | null = null;
    if (body.accept && block.workspaceId) {
      const ws = await db.getWorkspace(block.workspaceId);
      if (!ws) return c.json({ error: 'That project no longer exists.' }, 409);
      if (!ws.path || !isDir(ws.path)) return c.json({ error: `${ws.name}'s folder isn't set on this laptop. Fix its folder, then try again.` }, 409);
      target = ws.id;
    } else if (body.accept && block.path) {
      if (!isDir(block.path)) return c.json({ error: 'That folder no longer exists.' }, 409);
    }
    const settled = await settleProjectOffer(db, bus, cur, body.accept ? 'accepted' : 'declined');
    if (!settled) return c.json({ error: 'already answered' }, 409);
    if (body.accept && block.path) {
      const path = resolve(block.path);
      target = ((await db.listWorkspaces()).find((w) => w.path && resolve(w.path) === path) ?? await addProjectFolder(db, bus, path, block.name)).id;
    }
    let latest = (await db.getConversation(conv.id))!;
    if (target) latest = await moveDmProject(db, bus, latest, target);
    const held = await db.getMessage(block.sourceMessageId);
    if (held) orchestrator.handleUserMessage(latest, held);
    return c.json({ message: settled });
  });

  /** Starts a task an agent suggested (stage 52): `{ workspaceId }` when the chat has no project, `{ option }` for the
   *  Manager's option the user chose. Answers with
   *  the new work channel; the card links to it. */
  app.post('/api/messages/:id/task/start', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { workspaceId?: unknown; option?: unknown };
    if (body.workspaceId !== undefined && typeof body.workspaceId !== 'string') return c.json({ error: 'workspaceId must be a project id' }, 400);
    if (body.option !== undefined && !Number.isInteger(body.option)) return c.json({ error: 'option must be a number' }, 400);
    try {
      const started = await chatTasks.start(c.req.param('id'), body.workspaceId, body.option as number | undefined);
      // The card's tip has done its job.
      await markTipSeen('start_task');
      return c.json(started, 201);
    } catch (e) { return refused(c, e); }
  });
  /** "Add to TODO" on a suggested task (stage 53): `{ workspaceId }` when the chat has no project. */
  app.post('/api/messages/:id/task/todo', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { workspaceId?: unknown };
    if (body.workspaceId !== undefined && typeof body.workspaceId !== 'string') return c.json({ error: 'workspaceId must be a project id' }, 400);
    try {
      const message = await chatTasks.addToTodo(c.req.param('id'), body.workspaceId);
      await markTipSeen('add_todo');
      return c.json({ message }, 201);
    } catch (e) { return refused(c, e); }
  });
  /** "Keep chatting" on a suggested task: no choice yet. */
  app.post('/api/messages/:id/task/chat', async (c) => {
    try { return c.json({ message: await chatTasks.keepChatting(c.req.param('id')) }, 201); } catch (e) { return refused(c, e); }
  });
  /** "Do it here" on a suggested task: the agent does it in the DM. */
  app.post('/api/messages/:id/task/here', async (c) => {
    try { return c.json({ message: await chatTasks.doHere(c.req.param('id')) }, 201); } catch (e) { return refused(c, e); }
  });
  /** Whether a started task's channel waits for the user: a question, a plan or an approval. */
  app.get('/api/conversations/:id/waiting', async (c) => {
    const channel = await db.getConversation(c.req.param('id'));
    if (!channel) return c.json({ error: 'not found' }, 404);
    return c.json({ waiting: !channel.archivedAt && ((await approvals.pending(channel.id)).length > 0 || await chatTasks.waitsForUser(channel.id)) });
  });
  /** Where a started task's code stands, for the result card's buttons. */
  app.get('/api/conversations/:id/task-result', async (c) => {
    const channel = await db.getConversation(c.req.param('id'));
    if (!channel) return c.json({ error: 'not found' }, 404);
    const ws = channel.workspaceId ? await db.getWorkspace(channel.workspaceId) : null;
    const state = await ops.branchState(channel);
    if (!state.git || !state.branch || !ws?.path) return c.json({ code: 'none', uncommitted: false } satisfies TaskResultState);
    const prUrl = state.merged ? null : (await tasks.forConversation(channel.id))?.prUrl;
    const merged = state.merged ? await branchHasWork(ws.path, state.branch) : !!prUrl && await pullRequestMerged(prUrl, ws.path);
    return c.json({ code: merged ? 'merged' : state.merged ? 'empty' : 'changes', uncommitted: state.dirty } satisfies TaskResultState);
  });

  // ---- previews (stage 58): the Manager's show_preview, and the card's picture, state, Start again and Stop
  app.post('/api/conversations/:id/preview', async (c) => {
    const b = (await c.req.json().catch(() => ({}))) as { pages?: unknown; server?: unknown; showIn?: unknown };
    const pages = Array.isArray(b.pages) ? b.pages as { name?: unknown; page?: unknown }[] : [];
    if (!pages.length || pages.length > PREVIEW_PAGES_MAX || !pages.every((p) => p && typeof p.name === 'string' && (p.page === undefined || typeof p.page === 'string'))) return c.json({ error: `pages must be 1 to ${PREVIEW_PAGES_MAX} of { name, page? }` }, 400);
    const text = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
    if (!previews) return c.json({ error: 'previews are off' }, 404);
    try { return c.json(await previews.offer(c.req.param('id'), pages as { name: string; page?: string }[], { server: text(b.server), showIn: text(b.showIn) }), 201); }
    catch (e) { return e instanceof ChannelError ? refused(c, e) : c.json({ error: e instanceof Error ? e.message : String(e) }, 409); }
  });
  app.get('/api/previews/:id', async (c) => (previews ? c.json(previews.status(c.req.param('id'))) : c.json({ error: 'not found' }, 404)));
  app.get('/api/previews/:id/picture', async (c) => {
    const picture = previews?.picture(c.req.param('id'), c.req.query('page') ?? '/');
    if (!picture) return c.json({ error: 'not found' }, 404);
    return c.body(new Uint8Array(picture), 200, { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=86400' });
  });
  // allow and decline: the card's answer to a start command waiting for the user (preview safety).
  for (const action of ['start', 'stop', 'allow', 'decline'] as const) {
    app.post(`/api/messages/:id/preview/${action}`, async (c) => {
      if (!previews) return c.json({ error: 'not found' }, 404);
      const message = await db.getMessage(c.req.param('id'));
      const act = { start: previews.startFrom, stop: previews.stopFrom, allow: previews.allowFrom, decline: previews.declineFrom }[action];
      try { return c.json(await act.call(previews, message)); } catch (e) { return refused(c, e); }
    });
  }

  /** The user's 👍 or 💩 on a message: `{ reaction: 'like' | 'dislike' | null }`, null takes it off. */
  app.put('/api/messages/:id/reaction', async (c) => {
    const { reaction } = (await c.req.json().catch(() => ({}))) as { reaction?: Reaction | null };
    if (reaction === undefined || (reaction !== null && !REACTIONS.includes(reaction))) return c.json({ error: 'reaction must be like, dislike or null' }, 400);
    const asked = await db.getMessage(c.req.param('id'));
    const conv = asked ? await db.getConversation(asked.conversationId) : null;
    if (!conv) return c.json({ error: 'not found' }, 404);
    if (conv.archivedAt) return c.json({ error: `#${conv.title} is archived: unarchive it to react`, archived: true }, 409);
    const message = await db.setReaction(asked!.id, reaction);
    if (!message) return c.json({ error: 'not found' }, 404);
    bus.emit({ type: 'message.updated', message });
    return c.json(message);
  });

  app.get('/api/uploads/:file', async (c) => {
    const img = readUpload(uploadsDir, c.req.param('file'));
    if (!img) return c.json({ error: 'not found' }, 404);
    return c.body(new Uint8Array(img.bytes), 200, { 'content-type': img.type, 'cache-control': 'private, max-age=31536000, immutable' });
  });

  /** The folders a conversation's files may be served from: where its agents work, and the app's data folder. */
  const fileRoots = async (conv: ConversationWithMembers) => [(await turns.workspaces.targetFor(conv, conv.members?.[0]?.slug)).cwd, dataDir];

  /** An image an agent made or mentioned, shown in the chat. Only image files inside the conversation's working folder,
   *  the app's data folder, Codex's generated images, or the temp folder are served. */
  app.get('/api/local-image', async (c) => {
    const conv = (await db.getConversation(c.req.query('conv') ?? ''));
    const path = c.req.query('path') ?? '';
    const type = imageTypeOf(path);
    if (!conv || !type) return c.json({ error: 'not found' }, 404);
    const real = resolveInside(path, [...await fileRoots(conv), join(homedir(), '.codex', 'generated_images'), tmpdir(), '/tmp', '/private/tmp']);
    if (!real || !statSync(real).isFile() || statSync(real).size > MAX_FILE_BYTES) return c.json({ error: 'not found' }, 404);
    return c.body(new Uint8Array(readFileSync(real)), 200, { 'content-type': type, 'cache-control': 'private, max-age=3600' });
  });

  /** Any file an agent made, for the file viewer and Download: only inside the conversation's folder or the data folder.
   *  Everything is served with a sandbox CSP, so an HTML page opened in its own tab can't reach the app's API. */
  app.get('/api/local-file', async (c) => {
    const conv = (await db.getConversation(c.req.query('conv') ?? ''));
    const real = conv ? resolveInside(c.req.query('path') ?? '', await fileRoots(conv)) : null;
    if (!real || !statSync(real).isFile()) return c.json({ error: 'not found' }, 404);
    if (statSync(real).size > MAX_FILE_BYTES) return c.json({ error: `the file is over ${MAX_FILE_BYTES / 1024 / 1024} MB` }, 413);
    const type = contentTypeOf(real);
    const headers: Record<string, string> = { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };
    // Chrome's PDF viewer does not run in a sandboxed document; a PDF's own scripts stay inside the viewer anyway.
    if (type !== 'application/pdf') headers['content-security-policy'] = 'sandbox allow-scripts allow-forms allow-popups allow-modals';
    if (c.req.query('download')) headers['content-disposition'] = `attachment; filename="${basename(real).replace(/["\\\r\n]/g, '_')}"`;
    return c.body(new Uint8Array(readFileSync(real)), 200, headers);
  });

  /** Size and whether each file still exists, for the file cards under agent messages. */
  app.post('/api/conversations/:id/files', async (c) => {
    const conv = (await db.getConversation(c.req.param('id')));
    if (!conv) return c.json({ error: 'not found' }, 404);
    const body = (await c.req.json().catch(() => ({}))) as { paths?: unknown };
    if (!Array.isArray(body.paths) || !body.paths.every((p) => typeof p === 'string') || body.paths.length > 50) return c.json({ error: 'paths must be up to 50 strings' }, 400);
    return c.json(fileInfos(body.paths as string[], await fileRoots(conv), dataDir));
  });

  /** What waits behind the running work in each conversation (the "Next: …" strip). */
  app.get('/api/queues', async (c) => c.json(orchestrator.allQueued()));

  /** Stop: everything in the conversation, or with `{ agentId }` just that agent (see Orchestrator.stopAgent). */
  app.post('/api/conversations/:id/stop', async (c) => {
    const conv = (await db.getConversation(c.req.param('id')));
    if (!conv) return c.json({ error: 'not found' }, 404);
    const body = (await c.req.json().catch(() => ({}))) as { agentId?: unknown };
    if (body.agentId === undefined) { chatTasks.stopped(conv.id); orchestrator.stop(conv.id); }
    else if (typeof body.agentId !== 'string' || !db.getAgent(body.agentId)) return c.json({ error: 'agentId must be an agent id' }, 400);
    else (await orchestrator.stopAgent(conv.id, body.agentId));
    return c.body(null, 204);
  });

  app.delete('/api/conversations/:id/messages', async (c) => {
    const conv = (await db.getConversation(c.req.param('id')));
    if (!conv) return c.json({ error: 'not found' }, 404);
    if (turns.isBusy(conv.id) || orchestrator.isActive(conv.id)) return c.json({ error: 'a turn is already running' }, 409);
    (await db.deleteMessages(conv.id));
    (await db.resetSessions(conv.id));
    bus.emit({ type: 'conversation.cleared', conversationId: conv.id });
    (await activity.prune());
    return c.body(null, 204);
  });

  // ---- unread and activity
  app.get('/api/unread', async (c) => c.json((await activity.unreadCounts())));
  app.get('/api/activity', async (c) => c.json((await activity.list())));
  /** Marks items read: the given ids, or every unread item when none are given. */
  app.post('/api/activity/read', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { ids?: unknown };
    if (body.ids !== undefined && !(Array.isArray(body.ids) && body.ids.every((x) => typeof x === 'string'))) return c.json({ error: 'ids must be a string array' }, 400);
    return c.json({ ids: (await activity.markRead(body.ids as string[] | undefined)) });
  });
  app.post('/api/activity/unread', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { ids?: unknown };
    if (!(Array.isArray(body.ids) && body.ids.every((x) => typeof x === 'string'))) return c.json({ error: 'ids must be a string array' }, 400);
    return c.json({ ids: (await activity.markUnread(body.ids as string[])) });
  });

  app.get('/api/conversations/:id/approvals', async (c) => {
    const conv = (await db.getConversation(c.req.param('id')));
    if (!conv) return c.json({ error: 'not found' }, 404);
    return c.json((await approvals.pending(conv.id)));
  });

  app.post('/api/approvals/:id', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { decision?: unknown };
    const decision = body.decision;
    if (decision !== 'allow' && decision !== 'always' && decision !== 'deny') return c.json({ error: 'decision must be allow, always, or deny' }, 400);
    try {
      const approval = (await approvals.resolve(c.req.param('id'), decision));
      return approval ? c.json(approval) : c.json({ error: 'not found' }, 404);
    } catch (e) {
      if (e instanceof ApprovalResolvedError) return c.json({ error: 'already answered' }, 409);
      throw e;
    }
  });

  /** Answers an agent's question card: `{ answers: [{ selected, other }] }`, one per question, or `{ decide: true }`.
   *  A Claude turn paused on it gets the answers as the tool's result and carries on. Otherwise (Codex, Minds, the PM,
   *  or a turn that died with the server) the answer is posted as the user's message to that agent, like typing it. */
  app.post('/api/questions/:id', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { answers?: unknown; decide?: unknown };
    const reply = body.decide === true ? { decide: true as const } : Array.isArray(body.answers) ? { answers: body.answers as never[] } : null;
    if (!reply) return c.json({ error: 'answers or decide is required' }, 400);
    const asked = (await db.getMessage(c.req.param('id')));
    const conv = asked ? (await db.getConversation(asked.conversationId)) : null;
    if (!asked || !conv) return c.json({ error: 'not found' }, 404);
    const live = questions.isLive(asked.id);
    if (!live && conv.kind === 'direct' && busy(conv.id)) return c.json({ error: 'a turn is already running: answer when it finishes' }, 409);
    try {
      const { message, questions: qs } = (await questions.answer(asked.id, reply));
      if (!live) {
        // In a channel the answer goes to the agent that asked (the orchestrator gets unmentioned messages anyway).
        const agent = conv.members.find((m) => m.id === asked.agentId);
        const to = conv.kind === 'group' && agent && agent.id !== conv.orchestratorId ? `@${agent.name} ` : '';
        const posted = (await db.insertMessage({ conversationId: conv.id, sender: 'user', text: `${to}${answerMessageText(qs, reply)}` }));
        bus.emit({ type: 'message.created', message: posted });
        orchestrator.handleUserMessage(conv, posted);
      }
      return c.json({ message });
    } catch (e) {
      if (e instanceof QuestionError) return c.json({ error: e.message }, e.status);
      throw e;
    }
  });

  /** Answers an agent's plan (Plan mode, stage 40): `{ approve: true, edits: 'auto' | 'ask' }` or `{ approve: false,
   *  feedback }`. Approving switches the conversation to Build mode. A Claude turn paused on the plan gets the answer and
   *  carries on (in a channel the admin hands off, and the approval is posted for it to assign the work). Otherwise the
   *  answer is posted as the user's message, like typing it. The edits choice holds for the round that carries it out. */
  app.post('/api/plans/:id', async (c) => {
    const reply = (await c.req.json().catch(() => null)) as PlanReply | null;
    const bad = checkPlanReply(reply);
    if (bad) return c.json({ error: bad }, 400);
    const asked = await db.getMessage(c.req.param('id'));
    const conv = asked ? await db.getConversation(asked.conversationId) : null;
    if (!asked || !conv) return c.json({ error: 'not found' }, 404);
    const live = questions.isLive(asked.id);
    if (!live && conv.kind === 'direct' && busy(conv.id)) return c.json({ error: 'a turn is already running: answer when it finishes' }, 409);
    try {
      const { message } = await questions.answerPlan(asked.id, reply!);
      // A planning channel is read-only and never goes to Build: the Manager gets the approval and opens the work channel.
      const planning = isProjectPlanningChannel(conv);
      if (reply!.approve && conv.mode === 'plan') {
        const next = planning ? 'discuss' : 'work';
        await db.updateConversation(conv.id, { mode: next });
        const note = await db.insertMessage({ conversationId: conv.id, sender: 'system', text: `Plan approved. Switched to ${MODE_NAMES[next]} mode.` });
        bus.emit({ type: 'message.created', message: note });
        bus.emit({ type: 'conversation.changed', conversation: (await db.getConversation(conv.id))! });
      }
      // A paused DM turn carries on by itself. The channel admin hands off, so the approval is posted like a
      // non-live answer; that message starts the Build round.
      if (!live || (reply!.approve && conv.kind === 'group')) {
        const agent = conv.members.find((m) => m.id === asked.agentId);
        const to = conv.kind === 'group' && agent && agent.id !== conv.orchestratorId ? `@${agent.name} ` : '';
        const posted = await db.insertMessage({ conversationId: conv.id, sender: 'user', text: `${to}${planAnswerMessageText(reply!)}` });
        bus.emit({ type: 'message.created', message: posted });
        const fresh = (await db.getConversation(conv.id))!;
        if (planning && reply!.approve) orchestrator.handleTaskBrief(fresh);
        else orchestrator.handleUserMessage(fresh, posted);
        if (reply!.approve) orchestrator.setRoundEdits(conv.id, reply!.edits);
      }
      return c.json({ message });
    } catch (e) {
      if (e instanceof QuestionError) return c.json({ error: e.message }, e.status);
      throw e;
    }
  });

  // ---- workspaces
  const workspaceList = async () => ({
    workspaces: (await db.listWorkspaces()).map((w) => turns.workspaces.info(w)),
    legacyWorktrees: (await turns.workspaces.legacyWorktrees()),
  });
  app.get('/api/workspaces', async (c) => c.json(await workspaceList()));

  app.post('/api/workspaces', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { name?: unknown; path?: unknown; color?: unknown; newFolder?: unknown };
    if (body.newFolder !== undefined && typeof body.newFolder !== 'boolean') return c.json({ error: 'newFolder must be a boolean' }, 400);
    const nameFromRequest = typeof body.name === 'string' ? body.name.trim() : '';
    const useDefault = body.newFolder === true && body.path === undefined;
    if (useDefault && (!nameFromRequest || /[/\\\0]/.test(nameFromRequest) || nameFromRequest === '.' || nameFromRequest === '..')) {
      return c.json({ error: 'Enter a name that can be used for a folder.' }, 400);
    }
    const requestedPath = useDefault ? join((await projectLocation(db)).path, nameFromRequest) : body.path;
    if (typeof requestedPath !== 'string' || !isAbsolute(requestedPath)) return c.json({ error: 'path must be an absolute folder path' }, 400);
    const path = resolve(requestedPath);
    if (existsSync(path) && !isDir(path)) return c.json({ error: `not a folder: ${path}` }, 400);
    if ((await db.listWorkspaces()).some((w) => w.path === path)) return c.json({ error: 'that folder is already a project' }, 400);
    const name = nameFromRequest || basename(path) || path;
    if (body.color !== undefined && !isHexColor(body.color)) return c.json({ error: 'color must be a hex color like #1264A3' }, 400);
    if (body.newFolder === true) {
      try {
        if (useDefault) mkdirSync(dirname(path), { recursive: true });
        mkdirSync(path);
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'EEXIST') return c.json({ error: 'A folder with that name already exists. Choose another name.' }, 409);
        return c.json({ error: 'Could not create the project folder. Choose another location.' }, 400);
      }
    } else if (body.newFolder === false) {
      if (!isDir(path)) return c.json({ error: 'That folder no longer exists. Choose an existing project folder.' }, 400);
    } else {
      const dirError = ensureDir(path);
      if (dirError) return c.json({ error: dirError }, 400);
    }
    const { ws, main } = await db.sql.tx(async () => {
      const ws = await db.createWorkspace({ name, path, color: body.color as string | undefined });
      const main = await ensureMainChannel(db, ws);
      return { ws, main };
    }).catch((error: unknown) => {
      if (body.newFolder === true) {
        try { rmdirSync(path); } catch { /* The folder was removed or is no longer empty. */ }
      }
      throw error;
    });
    bus.emit({ type: 'conversation.created', conversation: main });
    bus.emit({ type: 'workspaces.changed' });
    return c.json(turns.workspaces.info(ws), 201);
  });

  /** Drag-to-reorder the sidebar's Projects (stage 47): `{ index }` among the other projects. */
  app.post('/api/workspaces/:id/move', async (c) => {
    const { index } = (await c.req.json().catch(() => ({}))) as { index?: unknown };
    if (typeof index !== 'number' || !Number.isInteger(index) || index < 0) return c.json({ error: 'index must be a whole number, 0 or more' }, 400);
    if (!(await db.moveWorkspace(c.req.param('id'), index))) return c.json({ error: 'not found' }, 404);
    bus.emit({ type: 'workspaces.changed' });
    return c.json(await workspaceList());
  });

  app.put('/api/workspaces/:id', async (c) => {
    const ws = (await db.getWorkspace(c.req.param('id')));
    if (!ws) return c.json({ error: 'not found' }, 404);
    const body = (await c.req.json().catch(() => ({}))) as { name?: unknown; color?: unknown };
    const patch: { name?: string; color?: string } = {};
    if (body.name !== undefined) {
      if (typeof body.name !== 'string' || !body.name.trim()) return c.json({ error: 'name is required' }, 400);
      patch.name = body.name.trim();
    }
    if (body.color !== undefined) {
      if (!isHexColor(body.color)) return c.json({ error: 'color must be a hex color like #1264A3' }, 400);
      patch.color = body.color;
    }
    const updated = (await db.updateWorkspace(ws.id, patch))!;
    bus.emit({ type: 'workspaces.changed' });
    return c.json(turns.workspaces.info(updated));
  });

  /** Sets where the workspace's folder is on this laptop (each laptop has its own; see "Where is X on this laptop?"). */
  app.put('/api/workspaces/:id/path', async (c) => {
    const ws = (await db.getWorkspace(c.req.param('id')));
    if (!ws) return c.json({ error: 'not found' }, 404);
    const body = (await c.req.json().catch(() => ({}))) as { path?: unknown };
    if (typeof body.path !== 'string' || !isAbsolute(body.path)) return c.json({ error: 'path must be an absolute folder path' }, 400);
    const path = resolve(body.path);
    if (!isDir(path)) return c.json({ error: `not a folder: ${path}` }, 400);
    if ((await db.listWorkspaces()).some((w) => w.id !== ws.id && w.path === path)) return c.json({ error: 'that folder is already another project' }, 400);
    if (path !== ws.path) {
      const working = (await db.conversationsInWorkspace(ws.id)).some((cv) => busy(cv.id)) || await dmBusyIn(ws.id);
      if (working) return c.json({ error: 'agents are still replying in this project' }, 409);
      (await db.setWorkspacePath(ws.id, path));
      bus.emit({ type: 'workspaces.changed' });
      // The folder is known now: a TODO.md that came from the other laptop gets its link there.
      await todos.sync(ws.id).catch((e: unknown) => console.error('TODO.md:', e));
    }
    return c.json(turns.workspaces.info((await db.getWorkspace(ws.id))!));
  });

  // A workspace's logo lives in <data>/workspace-logos/<id>/.
  const logoDir = (id: string) => join(dataDir, 'workspace-logos', id);
  app.put('/api/workspaces/:id/logo', async (c) => {
    const ws = (await db.getWorkspace(c.req.param('id')));
    if (!ws) return c.json({ error: 'not found' }, 404);
    const img = await decodeAvatar(((await c.req.json().catch(() => ({}))) as { dataUrl?: unknown }).dataUrl);
    if ('error' in img) return c.json({ error: img.error }, 400);
    mkdirSync(logoDir(ws.id), { recursive: true });
    writeAvatarFile(logoDir(ws.id), img);
    const updated = (await db.updateWorkspace(ws.id, { logo: String(Date.now()) }))!;
    bus.emit({ type: 'workspaces.changed' });
    return c.json(turns.workspaces.info(updated));
  });
  app.delete('/api/workspaces/:id/logo', async (c) => {
    const ws = (await db.getWorkspace(c.req.param('id')));
    if (!ws) return c.json({ error: 'not found' }, 404);
    removeAvatarFiles(logoDir(ws.id));
    const updated = (await db.updateWorkspace(ws.id, { logo: '' }))!;
    bus.emit({ type: 'workspaces.changed' });
    return c.json(turns.workspaces.info(updated));
  });
  app.get('/api/workspaces/:id/logo', async (c) => {
    const file = avatarFiles(logoDir(c.req.param('id')))[0];
    const img = file ? readAvatarFile(logoDir(c.req.param('id')), file) : null;
    if (!img) return c.json({ error: 'no logo' }, 404);
    return c.body(new Uint8Array(img.bytes), 200, { 'content-type': img.type, 'cache-control': 'private, max-age=31536000' });
  });

  /** Opens the workspace folder in Finder (or the system file manager). */
  app.post('/api/workspaces/:id/reveal', async (c) => {
    const ws = (await db.getWorkspace(c.req.param('id')));
    if (!ws) return c.json({ error: 'not found' }, 404);
    if (ws.path === null) return c.json({ error: needsPathMessage(ws), needsPath: true }, 409);
    if (!existsSync(ws.path)) return c.json({ error: folderMissingMessage(ws), folderMissing: true }, 409);
    try { await revealFolder(ws.path); } catch (e) { return c.json({ error: e instanceof Error ? e.message : String(e) }, 500); }
    return c.body(null, 204);
  });

  /** Deletes the workspace with its channels and worktrees (the folder itself and its branches are untouched). */
  app.delete('/api/workspaces/:id', async (c) => {
    const ws = (await db.getWorkspace(c.req.param('id')));
    if (!ws) return c.json({ error: 'not found' }, 404);
    const busy = (await db.conversationsInWorkspace(ws.id)).some((cv) => turns.isBusy(cv.id) || orchestrator.isActive(cv.id))
      || await dmBusyIn(ws.id);
    if (busy) return c.json({ error: 'agents are still replying in this project' }, 409);
    for (const cv of await db.conversationsInWorkspace(ws.id)) await previews?.forget(cv.id);
    previews?.forgetProject(ws.id);
    (await turns.workspaces.removeAllWorktrees(ws));
    (await db.deleteWorkspace(ws.id));
    removeAvatarFiles(logoDir(ws.id));
    (await tasks.deleteForWorkspace(ws.id));
    (await activity.prune());
    bus.emit({ type: 'workspaces.changed' });
    return c.body(null, 204);
  });

  // ---- task board (per workspace)
  app.get('/api/workspaces/:id/tasks', async (c) => {
    const ws = (await db.getWorkspace(c.req.param('id')));
    if (!ws) return c.json({ error: 'not found' }, 404);
    await todos.sync(ws.id).catch((e: unknown) => console.error('TODO.md:', e));
    return c.json((await tasks.list(ws.id)));
  });

  app.post('/api/workspaces/:id/tasks', async (c) => {
    const ws = (await db.getWorkspace(c.req.param('id')));
    if (!ws) return c.json({ error: 'not found' }, 404);
    const parsed = await parseTaskBody((await c.req.json().catch(() => ({}))) as TaskBody, false, db, ws.path, join(dataDir, 'worktrees'));
    if ('error' in parsed) return c.json({ error: parsed.error }, 400);
    const own = {
      assignee: parsed.patch.assignee ?? null, priority: parsed.patch.priority ?? 'medium', branch: parsed.patch.branch ?? null,
      conversationId: parsed.patch.conversationId ?? null,
    };
    // A project with a TODO.md gets the new card as a row there; what the file doesn't hold is saved on the card.
    const item = { title: parsed.patch.title!, status: parsed.patch.status ?? 'backlog' };
    const task = await todos.info(ws)
      ? (await tasks.update((await todos.addItem(ws.id, { ...item, details: parsed.patch.description })).id, own, parsed.index))!
      : (await tasks.create(ws.id, { ...item, description: parsed.patch.description ?? '', ...own }, parsed.index));
    bus.emit({ type: 'task.changed', task });
    (await activity.taskChanged(null, task));
    return c.json(task, 201);
  });

  /** Edits fields; `status` + `index` moves the card (index counts the target column without this card). */
  app.put('/api/tasks/:id', async (c) => {
    const cur = (await tasks.get(c.req.param('id')));
    const ws = cur && (await db.getWorkspace(cur.workspaceId));
    if (!cur || !ws) return c.json({ error: 'not found' }, 404);
    const body = (await c.req.json().catch(() => ({}))) as TaskBody;
    if (cur.archivedAt) return c.json({ error: 'this task is archived: unarchive it first', archived: true }, 409);
    // An unchanged branch is not re-checked: editing the title must not fail because the branch is checked out now.
    if (typeof body.branch === 'string' && body.branch.trim() === cur.branch) delete body.branch;
    const parsed = await parseTaskBody(body, true, db, ws.path, join(dataDir, 'worktrees'));
    if ('error' in parsed) return c.json({ error: parsed.error }, 400);
    // A new branch on a task with a channel moves the channel too, so its agents work where the task says.
    const channel = parsed.patch.branch && cur.conversationId ? (await db.getConversation(cur.conversationId)) : null;
    const moveChannel = channel && channel.branch !== parsed.patch.branch ? channel : null;
    if (moveChannel && busy(moveChannel.id)) return c.json({ error: 'agents are working in the task channel; wait or press Stop before changing the branch' }, 409);
    // A new title renames only the card: its channel keeps its name. A patch that includes `branch` can still move the branch (and the channel with it).
    const from = (body.base && typeof body.base === 'object' ? body.base : {}) as Record<string, unknown>;
    const base = Object.fromEntries((['title', 'description'] as const).filter((k) => typeof from[k] === 'string').map((k) => [k, from[k] as string]));
    let task = (await tasks.update(cur.id, parsed.patch, parsed.index, body.acrossProjects === true, base))!;
    bus.emit({ type: 'task.changed', task });
    if (moveChannel && task.branch) {
      (await db.updateConversation(moveChannel.id, { branch: task.branch }));
      const note = (await db.insertMessage({ conversationId: moveChannel.id, sender: 'system', text: `The task's branch changed: agents here now work on ${task.branch}.` }));
      bus.emit({ type: 'message.created', message: note });
      bus.emit({ type: 'conversation.changed', conversation: (await db.getConversation(moveChannel.id))! });
    }
    (await activity.taskChanged(cur, task));
    // Moving the card is how work is handed over: the flow may make the channel and start the PM.
    if (task.status !== cur.status) task = (await flow.onMove(cur, task));
    return c.json(task);
  });

  /** Runs the start step again (after a start error): staffing for In progress, a review for Review. */
  app.post('/api/tasks/:id/start', async (c) => {
    const task = (await tasks.get(c.req.param('id')));
    if (!task) return c.json({ error: 'not found' }, 404);
    const kind = task.status === 'in_progress' ? 'staff' : task.status === 'review' ? 'review' : null;
    if (!kind) return c.json({ error: 'only a task in In progress or Review can be started' }, 400);
    return c.json((await flow.start(task, kind)));
  });

  // ---- a channel's branch: changes, merge, pull request
  app.get('/api/conversations/:id/changes', async (c) => {
    const b = await branchOf(c.req.param('id'));
    if ('error' in b) return c.json({ error: b.error, needsPath: b.needsPath }, b.status);
    try {
      const changes = branchChanges({ repo: b.repo, worktree: b.worktree, base: b.base, branch: b.branch });
      return c.json({ ...changes, canPr: canOpenPr(b.repo, ghSignedIn) });
    } catch (e) {
      // Usually the branch doesn't exist yet: it is made on the first agent turn.
      return c.json({ error: `No changes to show for ${b.branch} yet (${e instanceof Error ? e.message : String(e)})` }, 400);
    }
  });

  app.post('/api/conversations/:id/merge', async (c) => {
    const b = await branchOf(c.req.param('id'));
    if ('error' in b) return c.json({ error: b.error, needsPath: b.needsPath }, b.status);
    if (busy(b.conv.id)) return c.json({ error: 'agents are still working in this channel; wait or press Stop' }, 409);
    const body = (await c.req.json().catch(() => ({}))) as { moveToDone?: unknown; removeWorktree?: unknown };
    const task = (await tasks.forConversation(b.conv.id));
    let commit: string;
    try {
      ({ commit } = mergeBranch({ repo: b.repo, worktree: b.worktree, base: b.base, branch: b.branch, message: `Merge ${b.branch}${task ? `: ${task.title}` : ''}` }));
    } catch (e) {
      if (e instanceof MergeRefused) return c.json({ error: e.message, conflicts: e.conflicts }, 400);
      throw e;
    }
    const note = (await db.insertMessage({ conversationId: b.conv.id, sender: 'system', text: `${profile.get().displayName} merged ${b.branch} into ${b.base} (${commit.slice(0, 7)}).` }));
    bus.emit({ type: 'message.created', message: note });
    await quietly(activity.branchMerged(b.conv.id, task, b.branch, b.base, commit));
    let worktreeError: string | null = null;
    if (body.removeWorktree === true && b.worktree) {
      try { (await turns.workspaces.removeWorktree(b.ws, b.branch)); }
      catch (e) { worktreeError = `Merged, but the worktree could not be removed: ${e instanceof Error ? e.message : String(e)}`; }
    }
    let after = task;
    if (task && body.moveToDone === true && task.status !== 'done') {
      // The merge is done: a TODO.md that can't be changed now must not make it look failed.
      const done = await tasks.update(task.id, { status: 'done' }).catch((e: unknown) => {
        if (!(e instanceof TodoError)) throw e;
        worktreeError = [worktreeError, `Merged, but the card could not move to Done: ${e.message}`].filter(Boolean).join(' ');
        return null;
      });
      if (done) {
        bus.emit({ type: 'task.changed', task: done });
        (await activity.taskChanged(task, done));
        after = (await flow.onMove(task, done));
      }
    }
    return c.json({ commit, task: after, worktreeError });
  });

  app.post('/api/conversations/:id/pr', async (c) => {
    const b = await branchOf(c.req.param('id'));
    if ('error' in b) return c.json({ error: b.error, needsPath: b.needsPath }, b.status);
    if (busy(b.conv.id)) return c.json({ error: 'agents are still working in this channel; wait or press Stop' }, 409);
    if (!canOpenPr(b.repo, ghSignedIn)) return c.json({ error: 'Open PR needs a GitHub remote named origin and a signed-in gh CLI' }, 400);
    const task = (await tasks.forConversation(b.conv.id));
    let url: string;
    try {
      url = openPr({
        repo: b.repo, base: b.base, branch: b.branch, title: task?.title ?? b.conv.title,
        body: [task?.description.trim(), `Made by agents in #${b.conv.title} (Agent Chat).`].filter(Boolean).join('\n\n'),
      });
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : String(e) }, 400);
    }
    const note = (await db.insertMessage({ conversationId: b.conv.id, sender: 'system', text: `${profile.get().displayName} opened a pull request: ${url}` }));
    bus.emit({ type: 'message.created', message: note });
    const after = task ? (await tasks.setMeta(task.id, { prUrl: url })) : null;
    if (after) bus.emit({ type: 'task.changed', task: after });
    await quietly(activity.prOpened(b.conv.id, after ?? task, url));
    return c.json({ url, task: after });
  });

  /** Deletes the card and its channel with it (one object). */
  app.delete('/api/tasks/:id', async (c) => {
    try { await ops.remove(await ops.fromTask(c.req.param('id'))); return c.body(null, 204); }
    catch (e) { return refused(c, e); }
  });

  app.get('/api/workspaces/:id/worktrees', async (c) => {
    const ws = (await db.getWorkspace(c.req.param('id')));
    if (!ws) return c.json({ error: 'not found' }, 404);
    return c.json((await turns.workspaces.listWorktrees(ws.id)));
  });

  app.delete('/api/workspaces/:id/worktrees', async (c) => {
    const ws = (await db.getWorkspace(c.req.param('id')));
    if (!ws) return c.json({ error: 'not found' }, 404);
    const branch = c.req.query('branch') ?? '';
    const known = await db.getWorktree(ws.id, branch);
    if (!known) return c.json({ error: 'no such worktree' }, 404);
    const inUse = (await db.conversationsInWorkspace(ws.id)).some((cv) => !cv.isMain && turns.isBusy(cv.id) && turns.workspaces.branchFor(cv) === branch)
      || await dmBusyIn(ws.id, (cv) => turns.workspaces.branchFor(cv, cv.members[0]?.slug) === branch);
    if (inUse) return c.json({ error: 'an agent is working in that worktree' }, 409);
    await previews?.closeFolder(known.path);
    try { (await turns.workspaces.removeWorktree(ws, branch)); }
    catch (e) { return c.json({ error: `could not remove the worktree: ${e instanceof Error ? e.message : String(e)}` }, 400); }
    return c.body(null, 204);
  });

  /** An old per-agent worktree from before workspaces (listed as legacyWorktrees). */
  app.delete('/api/legacy-worktrees', async (c) => {
    try { (await turns.workspaces.removeLegacyWorktree(c.req.query('path') ?? '')); }
    catch (e) { return c.json({ error: e instanceof Error ? e.message : String(e) }, 400); }
    bus.emit({ type: 'workspaces.changed' });
    return c.body(null, 204);
  });

  // ---- settings
  const tipsSeen = async (): Promise<TipKind[]> => {
    try { const v = JSON.parse((await db.getSetting('tips_seen')) ?? '[]'); return Array.isArray(v) ? v.filter((k): k is TipKind => TIP_KINDS.includes(k)) : []; }
    catch { return []; }
  };
  const markTipSeen = async (kind: TipKind) => {
    const seen = await tipsSeen();
    if (!seen.includes(kind)) await db.setSetting('tips_seen', JSON.stringify([...seen, kind]));
  };
  const settings = async () => ({ tipsSeen: await tipsSeen() });
  app.get('/api/settings', async (c) => c.json(await settings()));
  app.get('/api/settings/project-location', async (c) => c.json(await projectLocation(db)));
  app.put('/api/settings/project-location', async (c) => {
    const { path: value } = (await c.req.json().catch(() => ({}))) as { path?: unknown };
    const input = typeof value === 'string' ? value.trim() : value;
    const path = input === '~' ? homedir() : typeof input === 'string' && input.startsWith('~/') ? join(homedir(), input.slice(2)) : input;
    if (path !== null && (typeof path !== 'string' || !isAbsolute(path) || !isDir(path))) {
      return c.json({ error: 'Choose an existing folder for new projects.' }, 400);
    }
    await setProjectLocation(db, path === null ? null : resolve(path));
    return c.json(await projectLocation(db));
  });
  /** `tipSeen` marks one tip as shown; `tipsSeen: []` ("Show tips again") brings them all back. */
  app.put('/api/settings', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { tipSeen?: unknown; tipsSeen?: unknown };
    if (body.tipSeen !== undefined) {
      if (!TIP_KINDS.includes(body.tipSeen as TipKind)) return c.json({ error: `tipSeen must be one of ${TIP_KINDS.join(', ')}` }, 400);
      await markTipSeen(body.tipSeen as TipKind);
    }
    if (body.tipsSeen !== undefined) {
      if (!Array.isArray(body.tipsSeen) || !body.tipsSeen.every((k) => TIP_KINDS.includes(k as TipKind))) return c.json({ error: `tipsSeen must be a list of ${TIP_KINDS.join(', ')}` }, 400);
      await db.setSetting('tips_seen', body.tipsSeen.length ? JSON.stringify([...new Set(body.tipsSeen)]) : null);
    }
    return c.json(await settings());
  });

  // ---- the user's display name and avatar
  // ---- data sync between laptops
  app.get('/api/sync', (c) => c.json(sync?.get() ?? SYNC_OFF));
  /** Syncs now instead of waiting for the next round (e.g. before closing the laptop). */
  app.post('/api/sync/now', async (c) => {
    if (!sync) return c.json({ error: 'the data sync is not set up' }, 400);
    await sync.tick();
    return c.json(sync.get());
  });
  /** After both laptops changed data: keep this laptop's (`this`) or the other one's (`other`). */
  app.post('/api/sync/resolve', async (c) => {
    if (!sync) return c.json({ error: 'the data sync is not set up' }, 400);
    const keep = ((await c.req.json().catch(() => ({}))) as { keep?: unknown }).keep;
    if (keep !== 'this' && keep !== 'other') return c.json({ error: "keep must be 'this' or 'other'" }, 400);
    if (turns.anyBusy() || orchestrator.anyActive()) return c.json({ error: 'agents are still working; wait or press Stop first' }, 409);
    try { return c.json(await sync.resolve(keep)); }
    catch (e) { return c.json({ error: e instanceof Error ? e.message : String(e) }, 400); }
  });

  app.get('/api/profile', async (c) => c.json(profile.get()));
  app.put('/api/profile', async (c) => {
    const r = (await profile.update((await c.req.json().catch(() => ({}))) as { displayName?: unknown; avatar?: unknown }));
    if ('error' in r) return c.json({ error: r.error }, 400);
    bus.emit({ type: 'profile.changed', profile: r.profile });
    return c.json(r.profile);
  });
  app.put('/api/profile/avatar', async (c) => {
    const r = (await profile.saveImage(((await c.req.json().catch(() => ({}))) as { dataUrl?: unknown }).dataUrl));
    if ('error' in r) return c.json({ error: r.error }, 400);
    bus.emit({ type: 'profile.changed', profile: r.profile });
    return c.json(r.profile);
  });
  app.get('/api/profile/avatar', async (c) => {
    const img = profile.image();
    if (!img) return c.json({ error: 'no avatar image' }, 404);
    return c.body(new Uint8Array(img.bytes), 200, { 'content-type': img.type, 'cache-control': 'private, max-age=31536000' });
  });

  app.get('/api/engines', async (c) => c.json(engines()));
  addFirstRunRoutes(app, db, bus, {
    projectPath: setupProjectPath,
    isBusy: (id) => turns.isAgentBusy(id) || orchestrator.workingIn(id).length > 0 || switcher.has(id),
    repairProvider: async (agent, setup) => {
      // Another model may not take the old one's effort level, so it goes back to the Codex config's.
      const reasoningEffort = agent.model === setup.model ? agent.reasoningEffort : null;
      const settings = { engine: setup.engine, model: setup.model, reasoningEffort, mindId: null, sandbox: agent.sandbox, networkAccess: agent.networkAccess };
      if (agent.engine === setup.engine) db.updateAgent(agent.id, settings);
      else await switcher.switchIdle(agent, settings);
    },
  });

  // ---- generated portraits (portraitGen.ts): made by Codex, kept in <data>/portraits, picked like the built-ins
  app.get('/api/portraits', async (c) => c.json(listGenerated(dataDir).map((id) => ({ id, url: `/api/portraits/${encodeURIComponent(id)}` }))));
  app.get('/api/portraits/codex', async (c) => c.json(codex.setup()));
  app.post('/api/portraits/codex/install', async (c) => {
    const r = await codex.install();
    return c.json({ ...r, setup: codex.setup() });
  });
  app.post('/api/portraits/codex/login', async (c) => (codex.login() ? c.body(null, 204) : c.json({ error: 'The Codex CLI is not installed.' }, 409)));
  // A fresh random character's prompt (a man or a woman with ?gender=), shown for editing before Generate Image.
  app.get('/api/portraits/prompt', async (c) => {
    const g = c.req.query('gender');
    const traits = pickTraits(Math.random, g === 'man' || g === 'woman' ? g : undefined);
    return c.json({ prompt: portraitPrompt(traits), gender: traits.gender });
  });
  // 409 with what's missing when Codex can't run yet; the page offers to install it or sign in.
  app.post('/api/portraits/generate', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { prompt?: unknown };
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : undefined;
    if (prompt !== undefined && !prompt) return c.json({ error: 'The prompt is empty.' }, 400);
    if (prompt && prompt.length > 8000) return c.json({ error: 'The prompt is too long (8,000 characters at most).' }, 400);
    const setup = codex.setup();
    if (setup.needs) return c.json({ error: setup.reason, ...setup }, 409);
    return c.json(portraitJobs.start(prompt), 202);
  });
  app.get('/api/portraits/generate/:id', async (c) => {
    const job = portraitJobs.get(c.req.param('id'));
    return job ? c.json(job) : c.json({ error: 'no such job' }, 404);
  });
  app.delete('/api/portraits/generate/:id', async (c) => (portraitJobs.cancel(c.req.param('id')) ? c.body(null, 204) : c.json({ error: 'no running job with that id' }, 404)));
  app.get('/api/portraits/:file', async (c) => {
    const file = c.req.param('file');
    if (!GENERATED_FILE.test(file) || !existsSync(join(portraitsDir(dataDir), file))) return c.json({ error: 'not found' }, 404);
    return c.body(new Uint8Array(readFileSync(join(portraitsDir(dataDir), file))), 200, { 'content-type': imageTypeOf(file)!, 'cache-control': 'private, max-age=31536000, immutable' });
  });
  // What each picked skill folder holds, for the agent form.
  app.post('/api/skills/inspect', async (c) => {
    const b = await c.req.json().catch(() => ({})) as { paths?: unknown };
    const paths = strList(b.paths)?.map((p) => tildify(p.trim()));
    if (!paths || !paths.every(isSkillPath)) return c.json({ error: 'paths must be a list of folder paths' }, 400);
    return c.json(paths.map((p) => inspectSkillFolder(p)));
  });

  // ---- folder browser (local app: the user's own disk)
  app.get('/api/fs/dirs', async (c) => c.json(listDirs(c.req.query('path') || undefined)));
  app.post('/api/fs/pick', async (c) => {
    const b = await c.req.json<{ prompt?: string; showHidden?: boolean }>().catch(() => ({} as { prompt?: string; showHidden?: boolean }));
    try {
      const path = await pickFolder(typeof b.prompt === 'string' && b.prompt ? b.prompt : undefined, b.showHidden === true);
      return c.json({ path, info: path ? listDirs(path) : null });
    } catch (e) { return c.json({ error: e instanceof Error ? e.message : String(e) }, 501); }
  });

  app.get('/api/search', async (c) => {
    const titles = new Map((await db.listConversations()).map((cv) => [cv.id, cv.title]));
    return c.json((await db.searchMessages(c.req.query('q') ?? '')).map((message) => ({ message, conversationTitle: titles.get(message.conversationId) ?? '' })));
  });

  return app;
}
