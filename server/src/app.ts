import { Hono } from 'hono';
import { existsSync, mkdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, isAbsolute, join, relative, resolve } from 'node:path';
import {
  AGENT_ENGINES, AGENT_STATUSES, attachmentLine, onVacation, BUILT_IN_TEMPLATES, nextFreeName, CODEX_SANDBOXES, DISCUSS_ROUNDS_MAX, REPLY_LENGTHS, sameAgentName, TEAM_PACKS,
  type Agent, type AgentEngine, type ConversationMode, type ConversationUsage, type EnginesInfo, type MindDetails, type ReplyLength,
  type ConversationWithMembers, type OnboardingState, type Workspace, TIP_KINDS, type TipKind,
  ENGINES, CLI_ENGINES, PORTRAIT_AVATAR, engineFacts, templateEngine, sidebarColumn,
} from 'shared';
import { ActivityStore } from './activity.ts';
import { agentOverview } from './agentStats.ts';
import { MAX_LANGUAGE, MAX_TONE, isPortraitName, slugify, tidyLines } from './agents.ts';
import { enginesInfo } from './engines.ts';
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
import { ASSISTANT_ID, PM_ID } from './seed.ts';
import type { ProfileStore } from './profile.ts';
import { isTaskPriority, isTaskStatus, TaskStore, type TaskFields } from './tasks.ts';
import { avatarFiles, decodeAvatar, imageTypeOf, readAvatarFile, readUpload, removeAvatarFiles, saveUpload, writeAvatarFile } from './images.ts';
import { checkedOutAt, defaultBranch, isGitRepo, isProtectedBranch, isValidBranchName } from './worktrees.ts';
import { needsPathMessage } from './workspaces.ts';
import { branchChanges, canOpenPr, MergeRefused, mergeBranch, openPr } from './branchChanges.ts';
import { TaskFlow } from './taskFlow.ts';
import { SUMMARY_THRESHOLD } from './usage.ts';
import { contentTypeOf, fileInfos, MAX_FILE_BYTES, resolveInside } from './files.ts';
import { SYNC_OFF, type DataSync } from './sync.ts';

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
  /** Whether the gh CLI is signed in (tests pass a fixed answer). Default: `gh auth status`. */
  ghSignedIn?: () => boolean;
  /** A Mind's name, cognition, skills and apps for the agent page (tests pass a fake). Default: the minds CLI. */
  mindDetails?: (mindId: string) => Promise<MindDetails>;
  /** Cognition balances for the import list (tests pass a fake). Default: one minds CLI call per Mind, cached. */
  cognitions?: (mindIds: string[]) => Promise<Record<string, number | null>>;
  /** The data sync between laptops, when set up (sync.ts). */
  sync?: DataSync | null;
  /** Portrait generation with Codex (tests pass one with a fake draw). Default: runs the codex CLI. */
  portraitJobs?: PortraitJobs;
  /** Whether Codex is installed and signed in, and installing / signing in (tests pass fakes). */
  codex?: { setup: () => CodexSetup; install: () => Promise<{ ok: boolean; output: string }>; login: () => boolean };
}

type AgentBody = {
  name?: unknown; avatar?: unknown; portrait?: unknown; description?: unknown; persona?: unknown; model?: unknown;
  language?: unknown; replyLength?: unknown; tone?: unknown;
  askPatterns?: unknown; disallowedTools?: unknown; maxBudgetUsd?: unknown;
  engine?: unknown; sandbox?: unknown; networkAccess?: unknown; mindId?: unknown; skills?: unknown; status?: unknown;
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
  if (b.persona !== undefined) {
    if (typeof b.persona !== 'string') return { error: 'persona must be a string' };
    patch.persona = b.persona;
  }
  if (b.model !== undefined) {
    if (b.model !== null && typeof b.model !== 'string') return { error: 'model must be a string or null' };
    patch.model = b.model || null;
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
  if (b.mindId !== undefined) {
    if (b.mindId !== null && (typeof b.mindId !== 'string' || !b.mindId.trim())) return { error: 'mindId must be a string or null' };
    patch.mindId = b.mindId ? b.mindId.trim() : null;
  }
  if (b.skills !== undefined) {
    const l = b.skills === null ? [] : strList(b.skills)?.map((x) => tildify(x.trim()));
    if (!l || !l.every(isSkillPath)) return { error: 'skills must be a list of folder paths (absolute or ~/…)' };
    patch.skills = [...new Set(l)];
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

/** A channel's branch: blank = auto (chat/<slug>); otherwise a valid name that is not the repo's main branch and is not
 *  checked out somewhere other than the app's own worktrees (`appWorktrees`), since git allows one checkout per branch. */
function parseBranch(v: unknown, repoPath: string | null, appWorktrees: string): { error: string } | { value: string | null } {
  if (v === undefined || v === null || v === '') return { value: null };
  if (typeof v !== 'string') return { error: 'branch must be a string' };
  const b = v.trim();
  if (!b) return { value: null };
  if (!isValidBranchName(b)) return { error: 'branch must be a valid git branch name' };
  if (repoPath && isGitRepo(repoPath)) {
    if (isProtectedBranch(repoPath, b)) return { error: `agents never work on ${b}; pick another branch` };
    const at = checkedOutAt(repoPath, b);
    if (at && !isInside(at, appWorktrees)) {
      return { error: `${b} is checked out in ${at}, and git allows only one checkout per branch. Switch that folder to another branch first, or pick another name.` };
    }
  }
  return { value: b };
}
const isInside = (path: string, dir: string) => {
  const real = (p: string) => { try { return realpathSync(p); } catch { return resolve(p); } };
  const rel = relative(real(dir), real(path));
  return !!rel && !rel.startsWith('..') && !isAbsolute(rel);
};

type TaskBody = {
  title?: unknown; description?: unknown; status?: unknown; assignee?: unknown; priority?: unknown;
  branch?: unknown; conversationId?: unknown; index?: unknown;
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
    if (id !== null && (typeof id !== 'string' || !(await db.getConversation(id)))) return { error: 'conversationId must be an existing conversation or null' };
    patch.conversationId = id;
  }
  if (b.index !== undefined) {
    if (typeof b.index !== 'number' || !Number.isInteger(b.index) || b.index < 0) return { error: 'index must be a whole number from 0' };
    return { patch, index: b.index };
  }
  return { patch };
}

const isDir = (p: string) => { try { return statSync(p).isDirectory(); } catch { return false; } };
const isMode = (v: unknown): v is ConversationMode => v === 'work' || v === 'discuss';
const isHexColor = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v);

export function createApp({ db, bus, turns, orchestrator, approvals, questions = new QuestionBroker({ db, bus }), dataDir, importDir, codexImportDir = join(homedir(), '.codex', 'agents'), geminiImportDir = join(homedir(), '.gemini', 'agents'), grokImportDir = join(homedir(), '.grok', 'agents'), profile, engines = () => enginesInfo(), ghSignedIn, mindDetails = (id) => readMindDetails(id), cognitions = (ids) => mindCognitions(ids), sync = null, portraitJobs = new PortraitJobs({ dataDir }), codex = { setup: codexSetup, install: installCodex, login: startCodexLogin } }: AppDeps): Hono {
  const app = new Hono();
  const tasks = new TaskStore(db.sql);
  const activity = new ActivityStore(db, bus, () => profile.get().displayName);
  // Mentions and questions from before the feed kept them (or that reached the app another way) get their items.
  void activity.backfill().catch((err: unknown) => console.error('activity backfill:', err));
  const flow = new TaskFlow({ db, bus, tasks, activity, orchestrator, workspaces: turns.workspaces, userName: () => profile.get().displayName });
  const busy = (conversationId: string) => turns.isBusy(conversationId) || orchestrator.isActive(conversationId);

  /** A channel's branch in its git workspace: where Changes, Merge and Open PR act. */
  const branchOf = async (id: string): Promise<{ error: string; status: 400 | 404 | 409; needsPath?: boolean } | { conv: ConversationWithMembers; ws: Workspace; repo: string; branch: string; base: string; worktree: string | null }> => {
    const conv = (await db.getConversation(id));
    if (!conv) return { error: 'not found', status: 404 };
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
    const e = engines()[engine as 'codex'];
    return e?.available ? null : `${ENGINES[engine].label} is not available on this Mac`;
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

  app.put('/api/agents/:id', async (c) => {
    const cur = db.getAgent(c.req.param('id'));
    if (!cur) return c.json({ error: 'not found' }, 404);
    const body = (await c.req.json().catch(() => ({}))) as AgentBody;
    const parsed = parseAgentBody(body, cur);
    if ('error' in parsed) return c.json({ error: parsed.error }, 400);
    const taken = typeof parsed.patch.name === 'string' ? nameTaken(parsed.patch.name, cur.id) : null;
    if (taken) return c.json({ error: `There is already an agent called ${taken.name}. @mentions need names to be unique: pick another.` }, 409);
    const nextEngine = (parsed.patch.engine as AgentEngine | undefined) ?? cur.engine;
    // The app tools are Claude tools: the Assistant stays on an engine that can be the Assistant.
    if (cur.id === ASSISTANT_ID && !ENGINES[nextEngine].assistant) return c.json({ error: 'The Assistant runs on Claude: its app tools need it.' }, 400);
    if (!ENGINES[nextEngine].orchestrate && ENGINES[cur.engine].orchestrate) {
      // Orchestrators route by Claude's text format and are "the main layer": they stay on Claude.
      if (cur.id === PM_ID || (await db.listConversations()).some((cv) => cv.orchestratorId === cur.id)) {
        return c.json({ error: `${cur.name} orchestrates a channel, and orchestrators run on Claude. Pick another orchestrator first.` }, 400);
      }
    }
    const unavailable = nextEngine !== cur.engine ? engineMissing(nextEngine) : null;
    if (unavailable) return c.json({ error: unavailable }, 400);
    const nextMind = parsed.patch.mindId !== undefined ? (parsed.patch.mindId as string | null) : cur.mindId;
    if (nextEngine === 'minds' && (cur.engine !== 'minds' || nextMind !== cur.mindId)) {
      const bad = mindProblem(nextMind);
      if (bad) return c.json({ error: bad }, 400);
    }
    const agent = db.updateAgent(cur.id, parsed.patch)!;
    // A session belongs to one engine (and a Minds session to one Mind): after a switch the agent starts fresh and
    // re-reads each conversation's history.
    if (agent.engine !== cur.engine || (agent.engine === 'minds' && agent.mindId !== cur.mindId)) (await db.resetAgentSessions(agent.id));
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
    if (id === PM_ID) return c.json({ error: 'the PM agent cannot be deleted; edit it instead' }, 400);
    if (id === ASSISTANT_ID) return c.json({ error: 'the Assistant cannot be deleted; edit it instead' }, 400);
    // Running, or queued to run: a queued turn would otherwise start for an agent that no longer exists.
    if (turns.isAgentBusy(id) || (await db.conversationsForAgent(id)).some((cv) => orchestrator.isActive(cv.id))) {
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

  /** Each of your Minds' cognition balance (null when it couldn't be read). Separate from the list above because it
   *  takes one CLI call per Mind; the import tab shows the list first and fills these in. */
  app.get('/api/import/minds/cognition', async (c) => {
    const m = engines().minds;
    if (!m?.available) return c.json({});
    return c.json(await cognitions(m.minds.map((x) => x.mindId)));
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

  app.get('/api/templates', async (c) => c.json({ templates: BUILT_IN_TEMPLATES, packs: TEAM_PACKS }));

  /** A team pack: makes the pack's agents that don't exist yet (an agent with the same name is reused), each with its
   *  DM, then a channel with them and the PM as orchestrator. Everything is checked before anything is created. */
  app.post('/api/packs/:id', async (c) => {
    const pack = TEAM_PACKS.find((p) => p.id === c.req.param('id'));
    if (!pack) return c.json({ error: 'no such team pack' }, 404);
    const body = (await c.req.json().catch(() => ({}))) as { title?: unknown; workspaceId?: unknown; branch?: unknown; mode?: unknown };
    if (body.mode !== undefined && !isMode(body.mode)) return c.json({ error: "mode must be 'work' or 'discuss'" }, 400);
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    if (!title) return c.json({ error: 'title is required' }, 400);
    const ws = typeof body.workspaceId === 'string' ? (await db.getWorkspace(body.workspaceId)) : null;
    if (!ws) return c.json({ error: 'workspaceId must be an existing workspace' }, 400);
    const branch = parseBranch(body.branch, ws.path, join(dataDir, 'worktrees'));
    if ('error' in branch) return c.json({ error: branch.error }, 400);

    const info = engines();
    const created: Agent[] = [];
    const reused: Agent[] = [];
    for (const templateId of pack.templateIds) {
      const t = BUILT_IN_TEMPLATES.find((x) => x.id === templateId)!;
      const have = db.listAgents().find((a) => sameAgentName(a.name, t.name));
      if (have) { reused.push(have); continue; }
      // A template whose engine this Mac lacks runs on Claude, with Claude's default model.
      const { engine, model } = templateEngine(t, info);
      const agent = db.createAgent({
        name: t.name, avatar: t.avatar, description: t.description, persona: t.persona, language: t.language, replyLength: t.replyLength,
        tone: t.tone, engine, model, sandbox: t.sandbox, networkAccess: t.networkAccess,
        askPatterns: t.askPatterns, disallowedTools: t.disallowedTools, maxBudgetUsd: t.maxBudgetUsd,
      });
      const dm = (await db.createConversation({ kind: 'direct', title: agent.name }));
      (await db.addMember(dm.id, agent.id));
      created.push(agent);
    }
    const pm = db.getAgent(PM_ID);
    const members = [...(pm ? [pm] : []), ...pack.templateIds.map((id) => [...created, ...reused].find((a) => sameAgentName(a.name, BUILT_IN_TEMPLATES.find((x) => x.id === id)!.name))!)];
    const conv = (await db.createConversation({ kind: 'group', title, workspaceId: ws.id, branch: branch.value, mode: body.mode }));
    for (const a of members) (await db.addMember(conv.id, a.id));
    if (pm && ENGINES[pm.engine].orchestrate) (await db.updateConversation(conv.id, { orchestratorId: pm.id }));
    if (created.length) bus.emit({ type: 'agents.changed' });
    const conversation = (await db.getConversation(conv.id))!;
    bus.emit({ type: 'conversation.created', conversation });
    return c.json({ conversation, created, reused }, 201);
  });

  /** A Minds agent's Mind: name, model, cognition balance, equipped skills and apps (read-only; changed on HelloMinds). */
  app.get('/api/agents/:id/mind', async (c) => {
    const agent = db.getAgent(c.req.param('id'));
    if (!agent) return c.json({ error: 'not found' }, 404);
    if (agent.engine !== 'minds' || !agent.mindId) return c.json({ error: 'this agent is not a Mind' }, 400);
    return c.json(await mindDetails(agent.mindId));
  });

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
  /** The latest message of each conversation that has one, newest first: the home page's recent conversations. */
  app.get('/api/conversations-recent', async (c) => {
    const last = [...(await db.lastMessages()).values()]
      .sort((x, y) => y.createdAt.localeCompare(x.createdAt)).slice(0, 8);
    return c.json(last);
  });

  app.post('/api/conversations', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { title?: unknown; memberIds?: unknown; orchestratorId?: unknown; workspaceId?: unknown; branch?: unknown; mode?: unknown };
    if (body.mode !== undefined && !isMode(body.mode)) return c.json({ error: "mode must be 'work' or 'discuss'" }, 400);
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    if (!title) return c.json({ error: 'title is required' }, 400);
    const ws = typeof body.workspaceId === 'string' ? (await db.getWorkspace(body.workspaceId)) : null;
    if (!ws) return c.json({ error: 'workspaceId must be an existing workspace' }, 400);
    const branch = parseBranch(body.branch, ws.path, join(dataDir, 'worktrees'));
    if ('error' in branch) return c.json({ error: branch.error }, 400);
    const ids = Array.isArray(body.memberIds) ? [...new Set(body.memberIds.filter((x): x is string => typeof x === 'string'))] : [];
    if (ids.length < 2) return c.json({ error: 'a channel needs at least 2 agents' }, 400);
    if (ids.some((id) => !db.getAgent(id))) return c.json({ error: 'unknown agent id' }, 400);
    if (ids.includes(ASSISTANT_ID)) return c.json({ error: 'the Assistant is not a channel member; it can post in a channel for you instead' }, 400);
    const orchestratorId = body.orchestratorId == null ? null : body.orchestratorId;
    if (orchestratorId !== null && (typeof orchestratorId !== 'string' || !ids.includes(orchestratorId))) return c.json({ error: 'orchestratorId must be one of the members' }, 400);
    if (orchestratorId && !engineFacts(db.getAgent(orchestratorId)?.engine).orchestrate) return c.json({ error: 'The orchestrator must be a Claude agent' }, 400);
    const conv = (await db.createConversation({ kind: 'group', title, workspaceId: ws.id, branch: branch.value, mode: body.mode }));
    for (const id of ids) (await db.addMember(conv.id, id));
    if (orchestratorId) (await db.updateConversation(conv.id, { orchestratorId }));
    const created = (await db.getConversation(conv.id))!;
    bus.emit({ type: 'conversation.created', conversation: created });
    return c.json(created, 201);
  });

  /** Adds an agent to a channel. It catches up on the history the next time it is mentioned or assigned. */
  app.post('/api/conversations/:id/members', async (c) => {
    const conv = (await db.getConversation(c.req.param('id')));
    if (!conv) return c.json({ error: 'not found' }, 404);
    if (conv.kind !== 'group') return c.json({ error: 'only channels have members you can change' }, 400);
    const { agentId } = (await c.req.json().catch(() => ({}))) as { agentId?: unknown };
    const agent = typeof agentId === 'string' ? db.getAgent(agentId) : null;
    if (!agent) return c.json({ error: 'agentId must be an existing agent' }, 400);
    if (agent.id === ASSISTANT_ID) return c.json({ error: 'the Assistant is not a channel member; it can post in a channel for you instead' }, 400);
    if (conv.members.some((m) => m.id === agent.id)) return c.json({ error: `${agent.name} is already in the channel` }, 400);
    (await db.addMember(conv.id, agent.id));
    return c.json(await memberChange(conv.id, `${profile.get().displayName} added ${agent.name} to the channel.`), 201);
  });

  /** Removes an agent from a channel. Not while it has a turn running here. Removing the orchestrator needs
   *  `orchestratorId`: another Claude member to take over, or null to turn orchestration off. */
  app.delete('/api/conversations/:id/members/:agentId', async (c) => {
    const conv = (await db.getConversation(c.req.param('id')));
    if (!conv) return c.json({ error: 'not found' }, 404);
    if (conv.kind !== 'group') return c.json({ error: 'only channels have members you can change' }, 400);
    const agent = conv.members.find((m) => m.id === c.req.param('agentId'));
    if (!agent) return c.json({ error: 'not a member of this channel' }, 404);
    if (conv.members.length === 1) return c.json({ error: 'a channel needs at least one agent; delete the channel instead' }, 400);
    if (turns.isAgentBusyIn(conv.id, agent.id)) return c.json({ error: `${agent.name} is still working here; wait for it to finish or press Stop` }, 409);
    const patch: { orchestratorId?: string | null } = {};
    let note = `${profile.get().displayName} removed ${agent.name} from the channel.`;
    if (conv.orchestratorId === agent.id) {
      const { orchestratorId: next } = (await c.req.json().catch(() => ({}))) as { orchestratorId?: unknown };
      if (next === undefined) return c.json({ error: `${agent.name} is the orchestrator: pick a new one or turn orchestration off` }, 400);
      const heir = typeof next === 'string' ? conv.members.find((m) => m.id === next && m.id !== agent.id) : null;
      if (next !== null && !heir) return c.json({ error: 'orchestratorId must be another member or null' }, 400);
      if (heir && !ENGINES[heir.engine].orchestrate) return c.json({ error: 'The orchestrator must be a Claude agent' }, 400);
      patch.orchestratorId = heir?.id ?? null;
      note += heir ? ` ${heir.name} is the orchestrator now.` : ' Orchestration is off: mention an agent with @ to get a reply.';
    }
    (await db.removeMember(conv.id, agent.id));
    if (patch.orchestratorId !== undefined) (await db.updateConversation(conv.id, patch));
    return c.json(await memberChange(conv.id, note));
  });

  app.put('/api/conversations/:id', async (c) => {
    const conv = (await db.getConversation(c.req.param('id')));
    if (!conv) return c.json({ error: 'not found' }, 404);
    const body = (await c.req.json().catch(() => ({}))) as {
      maxAgentTurns?: unknown; maxCostUsd?: unknown; orchestratorId?: unknown; branch?: unknown; cwdOverride?: unknown; mode?: unknown; discussRounds?: unknown; starred?: unknown;
    };
    const patch: {
      maxAgentTurns?: number; maxCostUsd?: number | null; orchestratorId?: string | null; branch?: string | null; cwdOverride?: string | null;
      mode?: ConversationMode; discussRounds?: number; starred?: boolean;
    } = {};
    if (body.starred !== undefined) {
      if (typeof body.starred !== 'boolean') return c.json({ error: 'starred must be a boolean' }, 400);
      patch.starred = body.starred;
    }
    // The mode applies from the next message: a discussion or work round already running finishes as it started.
    if (body.mode !== undefined) {
      if (!isMode(body.mode)) return c.json({ error: "mode must be 'work' or 'discuss'" }, 400);
      if (conv.kind !== 'group') return c.json({ error: 'only channels have a mode' }, 400);
      patch.mode = body.mode;
    }
    if (body.discussRounds !== undefined) {
      const n = body.discussRounds;
      if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > DISCUSS_ROUNDS_MAX) return c.json({ error: `discussRounds must be a whole number from 1 to ${DISCUSS_ROUNDS_MAX}` }, 400);
      patch.discussRounds = n;
    }
    if (typeof body.branch === 'string' && body.branch.trim() === conv.branch) delete body.branch; // unchanged: not re-checked
    if (body.branch !== undefined) {
      if (conv.kind !== 'group') return c.json({ error: 'only channels have a branch; a DM follows the selected workspace' }, 400);
      const ws = conv.workspaceId ? (await db.getWorkspace(conv.workspaceId)) : null;
      const branch = parseBranch(body.branch, ws?.path ?? null, join(dataDir, 'worktrees'));
      if ('error' in branch) return c.json({ error: branch.error }, 400);
      if (branch.value !== conv.branch && (turns.isBusy(conv.id) || orchestrator.isActive(conv.id))) return c.json({ error: 'agents are still replying' }, 409);
      patch.branch = branch.value;
    }
    if (body.cwdOverride !== undefined) {
      if (conv.kind !== 'direct') return c.json({ error: 'only DMs have a folder override' }, 400);
      const o = body.cwdOverride;
      if (o !== null) {
        if (typeof o !== 'string' || !isAbsolute(o)) return c.json({ error: 'cwdOverride must be an absolute path or null' }, 400);
        if (!isDir(o)) return c.json({ error: `not a folder: ${o}` }, 400);
      }
      if (turns.isBusy(conv.id)) return c.json({ error: 'a turn is already running' }, 409);
      patch.cwdOverride = o === null ? null : resolve(o);
    }
    if (body.orchestratorId !== undefined) {
      const o = body.orchestratorId;
      if (o !== null && (typeof o !== 'string' || !conv.members.some((m) => m.id === o))) return c.json({ error: 'orchestratorId must be a member or null' }, 400);
      if (o && !engineFacts(conv.members.find((m) => m.id === o)?.engine).orchestrate) return c.json({ error: 'The orchestrator must be a Claude agent' }, 400);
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
    // A new branch means a new cwd, and a Claude session can't be resumed from elsewhere: start fresh sessions.
    if (patch.branch !== undefined && patch.branch !== conv.branch) (await db.resetSessions(conv.id));
    (await db.updateConversation(conv.id, patch));
    if (patch.mode && patch.mode !== conv.mode) {
      const note = (await db.insertMessage({ conversationId: conv.id, sender: 'system', text: `Switched to ${patch.mode === 'discuss' ? 'Discuss' : 'Work'} mode.` }));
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
    if (!sidebarColumn(conv)) return c.json({ error: "the Assistant's DM stays first" }, 400);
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

  app.delete('/api/conversations/:id', async (c) => {
    const conv = (await db.getConversation(c.req.param('id')));
    if (!conv) return c.json({ error: 'not found' }, 404);
    // A direct chat is removed with its agent, unless the agent's file is already gone (then it is just clutter).
    if (conv.kind !== 'group' && conv.members.length) return c.json({ error: 'delete the agent to remove a direct chat' }, 400);
    if (turns.isBusy(conv.id) || orchestrator.isActive(conv.id)) return c.json({ error: 'agents are still replying' }, 409);
    (await db.deleteConversation(conv.id));
    for (const task of (await tasks.unlinkConversation(conv.id))) bus.emit({ type: 'task.changed', task });
    (await activity.prune());
    bus.emit({ type: 'conversation.deleted', conversationId: conv.id });
    return c.body(null, 204);
  });

  /** The user is looking at the conversation: its replies and activity items count as read. */
  app.post('/api/conversations/:id/read', async (c) => {
    const conv = (await db.getConversation(c.req.param('id')));
    if (!conv) return c.json({ error: 'not found' }, 404);
    return c.json({ lastReadSeq: (await activity.markConversationRead(conv.id)) });
  });
  /** Mark unread: from a message (`messageId`), or from the latest reply. */
  app.post('/api/conversations/:id/unread', async (c) => {
    const conv = (await db.getConversation(c.req.param('id')));
    if (!conv) return c.json({ error: 'not found' }, 404);
    const body = (await c.req.json().catch(() => ({}))) as { messageId?: unknown };
    if (body.messageId !== undefined && typeof body.messageId !== 'string') return c.json({ error: 'messageId must be a string' }, 400);
    return c.json({ unread: (await activity.markConversationUnread(conv.id, body.messageId as string | undefined)) });
  });

  app.get('/api/conversations/:id/messages', async (c) => {
    const conv = (await db.getConversation(c.req.param('id')));
    if (!conv) return c.json({ error: 'not found' }, 404);
    // Opening a chat looks for Mind replies that came in later; they arrive as new messages over the event stream.
    for (const m of conv.members) if (m.engine === 'minds') void (await turns.checkMindReplies(conv.id, m.id));
    return c.json((await db.listMessages(conv.id)));
  });

  app.post('/api/conversations/:id/messages', async (c) => {
    const conv = (await db.getConversation(c.req.param('id')));
    if (!conv) return c.json({ error: 'not found' }, 404);
    const body = (await c.req.json().catch(() => ({}))) as { text?: unknown; images?: unknown; asAssistant?: unknown };
    const words = typeof body.text === 'string' ? body.text.trim() : '';
    // The Assistant's post_message tool: the message shows as from the Assistant and is handled like the user's.
    const asAssistant = body.asAssistant === true;
    if (asAssistant && conv.kind !== 'group') return c.json({ error: 'the Assistant posts in channels only' }, 400);
    if (asAssistant && !db.getAgent(ASSISTANT_ID)) return c.json({ error: 'there is no Assistant' }, 400);
    const images = Array.isArray(body.images) ? body.images : [];
    if (!words && !images.length) return c.json({ error: 'text is required' }, 400);
    if (images.length > 10) return c.json({ error: 'at most 10 images per message' }, 400);
    const paths: string[] = [];
    for (const img of images) {
      const saved = await saveUpload(uploadsDir, img);
      if ('error' in saved) return c.json({ error: saved.error }, 400);
      paths.push(saved.path);
    }
    const text = [words, ...paths.map(attachmentLine)].filter(Boolean).join('\n\n');

    const message = (await db.insertMessage(asAssistant ? { conversationId: conv.id, sender: 'agent', agentId: ASSISTANT_ID, text, blocks: [{ type: 'text', text }] } : { conversationId: conv.id, sender: 'user', text }));
    bus.emit({ type: 'message.created', message });
    orchestrator.handleUserMessage(conv, message);
    return c.json({ message }, 201);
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
    if (body.agentId === undefined) orchestrator.stop(conv.id);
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

  // ---- workspaces
  const workspaceList = async () => ({
    workspaces: (await db.listWorkspaces()).map((w) => turns.workspaces.info(w)),
    selectedId: (await turns.workspaces.selected())?.id ?? null,
    legacyWorktrees: (await turns.workspaces.legacyWorktrees()),
  });
  app.get('/api/workspaces', async (c) => c.json(await workspaceList()));

  app.post('/api/workspaces', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { name?: unknown; path?: unknown; color?: unknown };
    if (typeof body.path !== 'string' || !isAbsolute(body.path)) return c.json({ error: 'path must be an absolute folder path' }, 400);
    const path = resolve(body.path);
    if (existsSync(path) && !isDir(path)) return c.json({ error: `not a folder: ${path}` }, 400);
    const dirError = ensureDir(path);
    if (dirError) return c.json({ error: dirError }, 400);
    if ((await db.listWorkspaces()).some((w) => w.path === path)) return c.json({ error: 'that folder is already a workspace' }, 400);
    const name = (typeof body.name === 'string' && body.name.trim()) || basename(path) || path;
    if (body.color !== undefined && !isHexColor(body.color)) return c.json({ error: 'color must be a hex color like #1264A3' }, 400);
    const ws = (await db.createWorkspace({ name, path, color: body.color as string | undefined }));
    if (!(await db.getSetting('selected_workspace_id'))) (await db.setSetting('selected_workspace_id', ws.id));
    bus.emit({ type: 'workspaces.changed' });
    return c.json(turns.workspaces.info(ws), 201);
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
    if ((await db.listWorkspaces()).some((w) => w.id !== ws.id && w.path === path)) return c.json({ error: 'that folder is already another workspace' }, 400);
    if (path !== ws.path) {
      const working = (await db.conversationsInWorkspace(ws.id)).some((cv) => busy(cv.id)) || await dmBusyIn(ws.id);
      if (working) return c.json({ error: 'agents are still replying in this workspace' }, 409);
      (await db.setWorkspacePath(ws.id, path));
      bus.emit({ type: 'workspaces.changed' });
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
    try { await revealFolder(ws.path); } catch (e) { return c.json({ error: e instanceof Error ? e.message : String(e) }, 500); }
    return c.body(null, 204);
  });

  /** Deletes the workspace with its channels and worktrees (the folder itself and its branches are untouched). */
  app.delete('/api/workspaces/:id', async (c) => {
    const ws = (await db.getWorkspace(c.req.param('id')));
    if (!ws) return c.json({ error: 'not found' }, 404);
    const busy = (await db.conversationsInWorkspace(ws.id)).some((cv) => turns.isBusy(cv.id) || orchestrator.isActive(cv.id))
      || await dmBusyIn(ws.id);
    if (busy) return c.json({ error: 'agents are still replying in this workspace' }, 409);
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
    return c.json((await tasks.list(ws.id)));
  });

  app.post('/api/workspaces/:id/tasks', async (c) => {
    const ws = (await db.getWorkspace(c.req.param('id')));
    if (!ws) return c.json({ error: 'not found' }, 404);
    const parsed = await parseTaskBody((await c.req.json().catch(() => ({}))) as TaskBody, false, db, ws.path, join(dataDir, 'worktrees'));
    if ('error' in parsed) return c.json({ error: parsed.error }, 400);
    const task = (await tasks.create(ws.id, {
      title: parsed.patch.title!, description: parsed.patch.description ?? '', status: parsed.patch.status ?? 'backlog',
      assignee: parsed.patch.assignee ?? null, priority: parsed.patch.priority ?? 'medium', branch: parsed.patch.branch ?? null,
      conversationId: parsed.patch.conversationId ?? null,
    }, parsed.index));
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
    // An unchanged branch is not re-checked: editing the title must not fail because the branch is checked out now.
    if (typeof body.branch === 'string' && body.branch.trim() === cur.branch) delete body.branch;
    const parsed = await parseTaskBody(body, true, db, ws.path, join(dataDir, 'worktrees'));
    if ('error' in parsed) return c.json({ error: parsed.error }, 400);
    // A new branch on a task with a channel moves the channel too, so its agents work where the task says.
    const channel = parsed.patch.branch && cur.conversationId ? (await db.getConversation(cur.conversationId)) : null;
    const moveChannel = channel && channel.branch !== parsed.patch.branch ? channel : null;
    if (moveChannel && busy(moveChannel.id)) return c.json({ error: 'agents are working in the task channel; wait or press Stop before changing the branch' }, 409);
    let task = (await tasks.update(cur.id, parsed.patch, parsed.index))!;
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
    let worktreeError: string | null = null;
    if (body.removeWorktree === true && b.worktree) {
      try { (await turns.workspaces.removeWorktree(b.ws, b.branch)); }
      catch (e) { worktreeError = `Merged, but the worktree could not be removed: ${e instanceof Error ? e.message : String(e)}`; }
    }
    let after = task;
    if (task && body.moveToDone === true && task.status !== 'done') {
      after = (await tasks.update(task.id, { status: 'done' }))!;
      bus.emit({ type: 'task.changed', task: after });
      (await activity.taskChanged(task, after));
      after = (await flow.onMove(task, after));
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
    return c.json({ url, task: after });
  });

  app.delete('/api/tasks/:id', async (c) => {
    const task = (await tasks.get(c.req.param('id')));
    if (!task) return c.json({ error: 'not found' }, 404);
    (await tasks.delete(task.id));
    bus.emit({ type: 'task.deleted', taskId: task.id, workspaceId: task.workspaceId });
    (await activity.prune());
    return c.body(null, 204);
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
    if (!(await db.getWorktree(ws.id, branch))) return c.json({ error: 'no such worktree' }, 404);
    const inUse = (await db.conversationsInWorkspace(ws.id)).some((cv) => turns.isBusy(cv.id) && turns.workspaces.branchFor(cv) === branch)
      || await dmBusyIn(ws.id, (cv) => turns.workspaces.branchFor(cv, cv.members[0]?.slug) === branch);
    if (inUse) return c.json({ error: 'an agent is working in that worktree' }, 409);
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
  const settings = async () => ({ selectedWorkspaceId: (await turns.workspaces.selected())?.id ?? null, tipsSeen: await tipsSeen() });
  app.get('/api/settings', async (c) => c.json(await settings()));
  /** `tipSeen` marks one tip as shown; `tipsSeen: []` ("Show tips again") brings them all back. */
  app.put('/api/settings', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { selectedWorkspaceId?: unknown; tipSeen?: unknown; tipsSeen?: unknown };
    if (body.tipSeen !== undefined) {
      if (!TIP_KINDS.includes(body.tipSeen as TipKind)) return c.json({ error: `tipSeen must be one of ${TIP_KINDS.join(', ')}` }, 400);
      const seen = await tipsSeen();
      if (!seen.includes(body.tipSeen as TipKind)) await db.setSetting('tips_seen', JSON.stringify([...seen, body.tipSeen]));
    }
    if (body.tipsSeen !== undefined) {
      if (!Array.isArray(body.tipsSeen) || !body.tipsSeen.every((k) => TIP_KINDS.includes(k as TipKind))) return c.json({ error: `tipsSeen must be a list of ${TIP_KINDS.join(', ')}` }, 400);
      await db.setSetting('tips_seen', body.tipsSeen.length ? JSON.stringify([...new Set(body.tipsSeen)]) : null);
    }
    if (body.selectedWorkspaceId !== undefined) {
      const id = body.selectedWorkspaceId;
      if (id !== null && (typeof id !== 'string' || !(await db.getWorkspace(id)))) return c.json({ error: 'selectedWorkspaceId must be an existing workspace or null' }, 400);
      if (id !== (await db.getSetting('selected_workspace_id'))) {
        (await db.setSetting('selected_workspace_id', id as string | null));
        bus.emit({ type: 'workspaces.changed' });
      }
    }
    return c.json(await settings());
  });

  // ---- the welcome page's Getting started checklist: each step from real data, whichever way it was done
  const onboarding = async (): Promise<OnboardingState> => {
    const has = async (q: string, params: string[] = []) => !!(await db.sql.one(q, params));
    const inChannels = "FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.kind = 'group'";
    return {
      steps: {
        workspace: (await db.listWorkspaces()).length > 0,
        agents: !!(await db.getSetting('agents_page_seen')) || await has("SELECT 1 FROM messages WHERE sender = 'user' LIMIT 1"),
        channel: await has("SELECT 1 FROM conversations WHERE kind = 'group' LIMIT 1"),
        // The Assistant posting for you (post_message) counts too.
        request: await has(`SELECT 1 ${inChannels} AND (m.sender = 'user' OR (m.sender = 'agent' AND m.agent_id = $1)) LIMIT 1`, [ASSISTANT_ID]),
      },
      dismissed: !!(await db.getSetting('onboarding_dismissed')),
    };
  };
  app.get('/api/onboarding', async (c) => c.json(await onboarding()));
  /** `dismissed`: the user closed the checklist (false brings it back). `agentsPageSeen`: the Agents page was opened. */
  app.put('/api/onboarding', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { dismissed?: unknown; agentsPageSeen?: unknown };
    if (body.dismissed !== undefined && typeof body.dismissed !== 'boolean') return c.json({ error: 'dismissed must be true or false' }, 400);
    if (body.agentsPageSeen !== undefined && body.agentsPageSeen !== true) return c.json({ error: 'agentsPageSeen can only be true' }, 400);
    if (body.dismissed !== undefined) await db.setSetting('onboarding_dismissed', body.dismissed ? '1' : null);
    if (body.agentsPageSeen && !(await db.getSetting('agents_page_seen'))) await db.setSetting('agents_page_seen', '1');
    return c.json(await onboarding());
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
