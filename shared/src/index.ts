// Domain models. These mirror the SQLite rows in server/src/db.ts.
import { ENGINES, type AgentEngine } from './engines.ts';
import type { QuestionBlock } from './questions.ts';
import type { PlanBlock } from './plans.ts';
import type { SessionReviewBlock } from './sessionReview.ts';
import type { TaskOfferBlock, TaskReportBlock } from './taskOffers.ts';
import type { TeamProposalAgent } from './teamProposal.ts';
import type { PreviewBlock, PreviewStatus } from './previews.ts';
export * from './sessionReview.ts';

/** A local folder, usually a git repo. Channels belong to one; agents work in it on non-main branches (see Conversation). */
export interface Workspace {
  id: string;
  name: string;
  /** The folder on this laptop (absolute), or null when it hasn't been set here yet: the web asks "Where is <name> on
   *  this laptop?" and agents can't run in it until then. Each laptop keeps its own. */
  path: string | null;
  color: string; // hex, for the avatar placeholder
  /** '' for the colored initial, else a version (changes on every upload) of the image served at /api/workspaces/:id/logo. */
  logo: string;
  /** Order in the sidebar's Projects (stage 47); fractional, like a task's. */
  position: number;
  createdAt: string;
}

/** A workspace plus what git says about the user's own checkout of it. */
export interface WorkspaceInfo extends Workspace {
  isGit: boolean;
  branch: string | null; // the user's current branch (null when not a repo or detached)
  missing: boolean; // a folder is saved for this laptop but it was moved or deleted
}

/** A registered worktree: <data>/worktrees/<workspace-id>/<branch-slug>, shared by every agent working on that branch. */
export interface Worktree {
  workspaceId: string;
  branch: string;
  path: string;
  createdAt: string;
  exists: boolean; // false when the folder was removed by hand; it is recreated on the next turn
}

/** Where an agent runs for a conversation, as resolved right now (nothing is created until a turn starts). */
export interface RunTarget {
  cwd: string;
  /** worktree: a separate branch checkout. dir: the project folder itself. scratch: a DM in No project, in its own empty
   *  folder in the app's data. fallback: a channel with no project at all. */
  mode: 'worktree' | 'dir' | 'scratch' | 'fallback';
  workspaceId: string | null;
  branch: string | null; // the branch agents work on (worktree mode)
  /** Set when the target would be refused at turn start (branch is main). */
  warning: string | null;
  /** The workspace's folder isn't set on this laptop: agents can't run until it is. */
  needsPath?: boolean;
}

export type ReplyLength = 'concise' | 'medium' | 'long';
export const REPLY_LENGTHS: readonly ReplyLength[] = ['concise', 'medium', 'long'];

/** Tone presets stored by id; any other `tone` value is custom text. */
export const TONE_PRESETS: ReadonlyArray<{ id: string; label: string; prompt: string }> = [
  { id: 'friendly', label: 'Friendly', prompt: 'warm and friendly, like a helpful colleague' },
  { id: 'professional', label: 'Professional', prompt: 'professional and precise; no small talk' },
  { id: 'blunt', label: 'Blunt', prompt: 'blunt and direct; say what is wrong plainly, skip softening' },
  { id: 'playful', label: 'Playful', prompt: 'playful and light, with a bit of humor, while still being useful' },
  { id: 'mentor', label: 'Mentor', prompt: 'like a patient mentor: explain the why and point the user to learn, not just the answer' },
];

/** Offered in the agent form; `language` also accepts any other text. */
export const LANGUAGE_PRESETS: readonly string[] = [
  'English', 'Cantonese', 'Chinese (Traditional)', 'Chinese (Simplified)', 'Japanese', 'Korean', 'Spanish', 'French', 'German',
];

export * from './engines.ts';

/** The coding CLIs' sandbox (Codex, Gemini, Grok); they never pause for approval, so this is their guardrail. */
export type CodexSandbox = 'read-only' | 'workspace-write' | 'danger-full-access';
export const CODEX_SANDBOXES: ReadonlyArray<{ id: CodexSandbox; label: string; hint: string }> = [
  { id: 'read-only', label: 'Read-only', hint: 'Reads files and runs read-only commands; changes nothing.' },
  { id: 'workspace-write', label: 'Workspace write', hint: 'Edits files and commits inside its working folder only.' },
  { id: 'danger-full-access', label: 'Full access', hint: 'No sandbox: can change anything on this Mac.' },
];

/** Codex's reasoning effort, in the levels its CLI lists for today's models (the SDK's type also has `minimal` and
 *  `persistent`, which is left out on purpose, though models_cache.json lists it for gpt-6.3-astra). A model may take
 *  fewer: see effortOptions. */
export type CodexEffort = 'low' | 'medium' | 'high' | 'xhigh' | 'max' | 'ultra';
export const CODEX_EFFORTS: ReadonlyArray<{ id: CodexEffort; label: string; hint: string }> = [
  { id: 'low', label: 'Low', hint: 'Fast replies with lighter reasoning.' },
  { id: 'medium', label: 'Medium', hint: 'Balances speed and depth for everyday work.' },
  { id: 'high', label: 'High', hint: 'Deeper reasoning for complex problems.' },
  { id: 'xhigh', label: 'Extra high', hint: 'Extra deep reasoning for complex problems; slower.' },
  { id: 'max', label: 'Max', hint: 'The deepest reasoning, for the hardest problems; slowest.' },
  { id: 'ultra', label: 'Ultra', hint: 'The deepest reasoning, and Codex may split the work between helpers.' },
];
export const isCodexEffort = (v: unknown): v is CodexEffort => CODEX_EFFORTS.some((x) => x.id === v);

/** Agent.avatar value: show a head crop of the agent's portrait. */
export const PORTRAIT_AVATAR = 'portrait';

export interface Agent {
  id: string;
  name: string;
  slug: string;
  /** `portrait` for a head crop of the agent's portrait (PORTRAIT_AVATAR), `file:avatar.<ext>` for an uploaded image
   *  (served at /api/agents/:id/avatar), '' for the placeholder (the initial on a colour picked from the name), or an
   *  emoji or short text (older agents). */
  avatar: string;
  /** A full-body portrait's file name from web/src/assets/portraits, shown in the agent form; missing = none. */
  portrait?: string | null;
  description: string; // one line on what this agent is for; the orchestrator routes by it
  /** The agent's job title for its card ("Project manager"). Required in the create form; older agents may lack it. */
  role?: string;
  persona: string; // system prompt append
  language: string | null; // null = reply in the user's language
  replyLength: ReplyLength;
  tone: string | null; // a TONE_PRESETS id, custom text, or null = no instruction
  engine: AgentEngine;
  model: string | null; // null = the engine's default (a Claude model, or the CLI's own default)
  /** Codex only (ENGINES[engine].effort): how hard the model thinks. Missing or null = whatever the Codex config says. */
  reasoningEffort?: CodexEffort | null;
  sandbox: CodexSandbox; // the coding CLIs only (ENGINES[engine].sandbox)
  networkAccess: boolean; // Codex only: network inside the workspace-write sandbox
  mindId: string | null; // Minds only: which of the user's Minds this agent is
  /** Skill folders the agent is equipped with (`~/…` or absolute): a folder with a SKILL.md, or a folder of them.
   *  Every engine but Minds; on top of any skills the engine loads itself. */
  skills?: string[];
  /** The built-in template it was made from (AgentTemplate.id), whatever it is called now. Missing: from scratch, imported,
   *  or made before this was kept. */
  templateId?: string;
  /** Stage 41: the agent file this agent is linked to (`~/Projects/opstack/agents/bug-fixer.md`). Its description and
   *  instructions are read live from there; AGENT.md keeps only the app's settings. Missing = made in the app. */
  source?: string;
  /** Worked out from `source` when read, never stored: the file's own skills and tool limits, on top of the ones here. */
  linked?: LinkedAgent;
  /** May use the user's real Chrome, through its Claude extension (ENGINES[engine].chrome). Missing = no. */
  useChrome?: boolean;
  disallowedTools: string[];
  askPatterns: string[];
  alwaysAllow: string[];
  maxBudgetUsd: number | null;
  /** 'vacation' pauses the agent: it takes no turns anywhere until it is back at work. Missing = at work. */
  status?: AgentStatus;
  /** Worked out when read, not stored in AGENT.md: this agent holds the admin badge (stage 39). Exactly one agent does:
   *  it sets up the app from its DM, and is in every channel as its orchestrator. */
  admin?: boolean;
  /** Worked out when read, not stored in AGENT.md: a switch to another engine that hasn't happened yet. */
  switching?: EngineSwitch;
  createdAt: string;
  updatedAt: string;
}

/** The settings that change with the engine: they wait together when a switch waits. */
export const ENGINE_FIELDS = ['engine', 'model', 'reasoningEffort', 'sandbox', 'networkAccess', 'mindId'] as const;
export type EngineSettings = Pick<Agent, (typeof ENGINE_FIELDS)[number]>;

/** An agent's switch to another engine while it waits: first for the replies it is writing ('replying'), then for the old
 *  engine's summary of each ('summary'). Until it's done the agent takes no new turns. */
export interface EngineSwitch {
  to: EngineSettings;
  phase: 'replying' | 'summary';
  /** The chats it was replying in: each gets its own summary. */
  conversationIds: string[];
}

/** When to switch an agent that is replying: after the replies it is writing, or now, which stops them. */
export type SwitchWhen = 'done' | 'now';

/** Whether moving from one to the other starts fresh sessions: another engine, or another Mind. */
export const leavesEngine = (from: Pick<Agent, 'engine' | 'mindId'>, to: Pick<Agent, 'engine' | 'mindId'>): boolean =>
  from.engine !== to.engine || (from.engine === 'minds' && from.mindId !== to.mindId);

/** "from Claude to Codex", or "to another Mind". */
export const switchLabel = (from: AgentEngine, to: AgentEngine): string =>
  (from === to ? 'to another Mind' : `from ${ENGINES[from].short} to ${ENGINES[to].short}`);

export interface LinkedAgent {
  skills: string[];
  disallowedTools: string[];
  /** The only tools the file allows (besides the app's own), or null for no limit. */
  tools: string[] | null;
  /** Why the source file can't be used now (missing, broken), or null. */
  error: string | null;
}
/** The agent's skill folders: its linked file's first, then the ones picked in the app. */
export const allSkills = (a: Pick<Agent, 'skills' | 'linked'>): string[] => [...new Set([...(a.linked?.skills ?? []), ...(a.skills ?? [])])];
/** The tools the agent never gets: its linked file's and the app's. */
export const allDisallowed = (a: Pick<Agent, 'disallowedTools' | 'linked'>): string[] => [...new Set([...(a.linked?.disallowedTools ?? []), ...a.disallowedTools])];

export type AgentStatus = 'working' | 'vacation';
export const AGENT_STATUSES: ReadonlyArray<{ id: AgentStatus; label: string; emoji: string; hint: string }> = [
  { id: 'working', label: 'At work', emoji: '', hint: 'Replies to messages and takes on work as usual.' },
  { id: 'vacation', label: 'Vacationing', emoji: '🌴', hint: "Paused: won't reply or work until set back to At work." },
];
export const onVacation = (a: Pick<Agent, 'status'> | null | undefined): boolean => a?.status === 'vacation';

export type ConversationKind = 'direct' | 'group';

/** How a channel answers a message. 'work', shown as Build since stage 56: the PM assigns tasks, agents run together or in steps, @mentions in
 *  replies chain. 'discuss': agents take turns on the topic, one at a time, for a few rounds; the PM sums up.
 *  'plan' (stage 40, channels and DMs): the agent (in a channel, the admin) only reads, asks what's unclear and shows a
 *  plan; approving it switches to 'work'. A DM is 'work' or 'plan'. */
export type ConversationMode = 'work' | 'discuss' | 'plan';
export const DISCUSS_ROUNDS_MAX = 5;
/** Automatic agent replies per user message before a conversation pauses. */
export const DEFAULT_AGENT_TURNS = 4;
/** How many times a builder may fix what a review found before the admin stops and asks the user (stage 41). */
export const MAX_FIX_ROUNDS = 3;
/** The same cap in a channel with a task: the admin's turn after the first build and review, then a fix, a review and the
 *  admin's turn for each fix round. */
export const TASK_AGENT_TURNS = 1 + MAX_FIX_ROUNDS * 3;

/** The built-in project manager. A fresh install makes it the admin; otherwise it is an agent like any other. */
export const PM_ID = 'pm';
/** The personal assistant from stage 31. Since stage 39 it is an ordinary agent: the admin badge has its old job. */
export const ASSISTANT_ID = 'assistant';

/** The admin badge's holder among these agents (a conversation's members, say), if it is there. */
export const adminOf = <T extends Pick<Agent, 'admin'>>(agents: T[]): T | undefined => agents.find((a) => a.admin);
/** Why this agent can't hold the admin badge, or null when it can. The admin needs a provider that can run the app tools. */
export function adminBlocker(a: Pick<Agent, 'engine' | 'status'>): string | null {
  if (!ENGINES[a.engine].assistant) return 'The admin can run on Claude or Codex. This provider does not support the app tools.';
  if (a.status === 'vacation') return 'This agent is on vacation: set it back to At work first.';
  return null;
}
/** Tools the admin never gets in a channel: there it reads and coordinates, never does hands-on work. */
export const WRITE_TOOLS: readonly string[] = ['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'Bash'];
/** True when the agent can normally edit files or run commands (so making it admin deserves a warning). */
export const canWrite = (a: Pick<Agent, 'engine' | 'sandbox' | 'disallowedTools' | 'linked'>): boolean =>
  ENGINES[a.engine].sandbox ? a.sandbox !== 'read-only'
    : !WRITE_TOOLS.every((t) => allDisallowed(a).includes(t) || (!!a.linked?.tools && !a.linked.tools.some((x) => x.split('(')[0] === t)));

/** Where a lane of a run stands (stage 49): waiting (runs alone, after the others), running, finished, then merged into
 *  the original's branch or skipped. The original (lane 1) stays finished. */
export type LaneStatus = 'waiting' | 'running' | 'finished' | 'merged' | 'skipped';

export interface Conversation {
  id: string;
  kind: ConversationKind;
  title: string;
  maxAgentTurns: number;
  maxCostUsd: number | null;
  mode: ConversationMode; // channels only; DMs are always 'work'
  discussRounds: number; // how many times each agent speaks in Discuss mode (1 to DISCUSS_ROUNDS_MAX)
  orchestratorId: string | null; // a member that routes mention-less messages (groups only)
  /** A channel's project. A DM's sticky project: the one it last moved to (null: No project, a scratch folder). */
  workspaceId: string | null;
  branch: string | null; // work branches only; #general always reads directly from the project folder
  /** A project's permanent #general channel, reading directly from the project folder. */
  isMain?: boolean;
  /** A lane channel (stage 49): the work channel it was opened from (lane 1). Missing on every other conversation. */
  laneOf?: string;
  /** The branch this channel's own branch starts from when it is first made (a lane: the original's branch). Missing =
   *  what the project's main folder has checked out, as for every other channel. */
  baseBranch?: string;
  /** Part of a lane run (stage 49): lane `n` of `of` (the original is lane 1) and where it stands. Missing otherwise. */
  lane?: { n: number; of: number; status: LaneStatus };
  starred: boolean; // shown in the sidebar's Starred section; only a channel with no project (stage 48)
  position: number; // order within its sidebar section (see sidebarColumn); fractional, like a task's
  /** ISO when archived (stage 39): read-only, out of the sidebar, in the Archived list. Its task is archived with it. */
  archivedAt: string | null;
  createdAt: string;
}

export interface ConversationWithMembers extends Conversation {
  members: Agent[];
  /** The task this channel was made for (stage 16), worked out from the tasks table; null for other conversations. */
  taskId: string | null;
  /** ISO of its newest message, or null when it has none: orders the channels inside a project (stage 47). */
  lastMessageAt: string | null;
}

/** The sidebar section a conversation is dragged within (stages 37, 47 and 48): Starred (channels with no project only)
 *  and the DMs. null for what doesn't drag: the Manager's DM (always first), an archived channel (not in the sidebar),
 *  and a project's channels, which are in the Work list, ordered by activity. Client and server use this so a drop index means
 *  the same list on both sides. */
export function sidebarColumn(c: ConversationWithMembers): string | null {
  if (c.kind === 'direct') return c.members[0]?.admin ? null : 'dm';
  if (c.archivedAt) return null;
  return c.starred && !c.workspaceId ? 'starred' : null;
}

/** A channel with no project, from before stage 56: no new ones are made, and the user can delete the old ones. */
export interface HqChannel { id: string; title: string; messages: number; starred: boolean; archived: boolean }
/** Every one there is, and the folder their backup goes to when they are deleted. */
export interface HqChannels { channels: HqChannel[]; backupDir: string }
export const isHqChannel = (c: Pick<Conversation, 'kind' | 'workspaceId'>): boolean => c.kind === 'group' && !c.workspaceId;

export const MAIN_CHANNEL_TITLE = 'general';

/** The old discussion channels keep their behavior and may still be made into tasks. */
export const isDiscussionChannel = (c: Pick<ConversationWithMembers, 'kind' | 'taskId' | 'isMain'>): boolean => c.kind === 'group' && !c.taskId && !c.isMain;

/** Project conversations where the Manager scopes work before opening a branch channel: #general, and any channel made
 *  with "Create a channel" (a project channel with no branch and no task card, in Discuss or Plan). Plan counts as
 *  planning too, so switching to it can't turn the channel into one where agents edit. A Build channel with no stored
 *  branch is an older work channel (its branch falls back to chat/<slug>), never a planning one; a created planning
 *  channel can't be set to Build. */
export function isProjectPlanningChannel(c: Pick<Conversation, 'kind' | 'workspaceId' | 'isMain' | 'branch' | 'mode'> & { taskId?: string | null }): boolean {
  return c.kind === 'group' && !!c.workspaceId && (!!c.isMain || (!c.branch && !c.taskId && c.mode !== 'work'));
}

/** The mode a conversation runs and shows. A planning channel stored as Build (#general, before this rule) counts as
 *  Discuss, with no data change; everything else is as stored. */
export function effectiveMode(c: Pick<Conversation, 'kind' | 'workspaceId' | 'isMain' | 'branch' | 'mode'> & { taskId?: string | null }): ConversationMode {
  return c.mode === 'work' && isProjectPlanningChannel(c) ? 'discuss' : c.mode;
}

/** The conversations in the same sidebar section as `c`, in order (`c` itself left out when `without` is its id). */
export function sidebarColumnOf<T extends ConversationWithMembers>(all: T[], key: string, without?: string): T[] {
  return all.filter((x) => x.id !== without && sidebarColumn(x) === key).sort((a, b) => a.position - b.position);
}

export type Sender = 'user' | 'agent' | 'system';

export type FileChangesBlock = {
  type: 'file_changes';
  files: Array<{ path: string; patch: string }>;
  truncated: boolean;
  omitted: boolean;
};

/** `at` (ISO): when the block arrived during the turn (stamped by the server, turns.ts). The chat uses it to split a
 *  reply around a message the user sent while it was being written (format.ts groupMessages). */
export type MessageBlock = { at?: string } & (
  | { type: 'text'; text: string }
  | { type: 'tool_use'; id: string; name: string; input: unknown }
  /** `images`: absolute paths of images the tool returned (a browser screenshot), saved under the data folder. */
  | { type: 'tool_result'; toolUseId: string; content: string; isError: boolean; images?: string[] }
  | FileChangesBlock
  | SessionReviewBlock
  /** A progress update from the post_update tool (stage 38): the plan, or one step done. Always shown; see format.ts. */
  | { type: 'update'; kind: UpdateKind; text: string }
  /** The task picked by the channel's coordinator, kept with a finished trace. */
  | { type: 'assignment'; task: string }
  | { type: 'work_link'; sourceMessageId: string; conversationId: string; title?: string; firstForRequest?: boolean; teamProposalId?: string }
  | { type: 'team_proposal'; sourceMessageId: string; agents: TeamProposalAgent[] }
  | { type: 'team_decision'; proposalId: string; agentIds: string[] }
  | { type: 'work_kickoff' }
  /** A question for the user with options (stage 32); see questions.ts. */
  | QuestionBlock
  /** A plan for the user to approve (stage 40); see plans.ts. */
  | PlanBlock
  /** The admin's cleanup reminder (stage 39): the Done channels nobody posted in for CLEANUP_DAYS, or, once cleaned
   *  up, the ones archived (`cleaned`) and the ones among them that kept their worktree for unmerged work (`kept`). */
  | { type: 'cleanup'; channelIds: string[]; cleaned?: string[]; kept?: string[] }
  /** On a DM's "Moved to …" note (stage 47): the project it moved to, null for No project. */
  | { type: 'moved'; workspaceId: string | null }
  /** On a DM reply: the project its turn ran in (null: No project), which a move during the turn doesn't change. */
  | { type: 'ran_in'; workspaceId: string | null }
  /** A DM in No project that gave a folder outside every project, or a project name that is a common word: the system
   *  asks before moving it. The message waits for the answer; see ProjectOfferBlock. */
  | ProjectOfferBlock
  /** A task an agent suggests in its DM, and that task's result once it has run (stage 52); see taskOffers.ts. */
  | TaskOfferBlock
  | TaskReportBlock
  /** On the user's message when they picked "Do it here" on a suggested task: that reply doesn't suggest one again. */
  | { type: 'task_here'; sourceMessageId: string }
  /** On what the Manager answered while the agents were still working: never the result of their work (stage 52). */
  | { type: 'beside' }
  /** The channel's work, to open in the browser (stage 58); see previews.ts. */
  | PreviewBlock
);

/** open: waiting, the source message not handed to the agent yet. accepted: moved (a folder became a project first).
 *  declined: stayed in No project. skipped: the user sent another message instead, so the first one ran where it was. */
export type ProjectOfferStatus = 'open' | 'accepted' | 'declined' | 'skipped';

/** Exactly one of `workspaceId` (move to this project) and `path` (add this folder as a project, then move). `name` is the
 *  project's name, or the new one's (the folder's name). */
export interface ProjectOfferBlock {
  type: 'project_offer';
  sourceMessageId: string;
  workspaceId: string | null;
  path: string | null;
  name: string;
  status: ProjectOfferStatus;
  /** Asked because the project's folder is missing or not set on this laptop (not because its name is a common word):
   *  the card says so, and yes asks for the folder first. */
  noFolder?: boolean;
}

export const projectOfferOf = (m: Pick<Message, 'blocks'>): ProjectOfferBlock | null =>
  (m.blocks.find((b) => b.type === 'project_offer') as ProjectOfferBlock | undefined) ?? null;

/** `~/Projects/foo` for a path in the home folder. */
export const tildePath = (path: string, home: string) => (home && (path === home || path.startsWith(`${home}/`)) ? `~${path.slice(home.length)}` : path);

/** The card's question, which is also the message's text. `shownPath`: the path with `~` for the home folder. */
export const projectOfferQuestion = (b: Pick<ProjectOfferBlock, 'path' | 'name'>, shownPath: string | null) =>
  b.path ? `Add ${shownPath ?? b.path} as a project and move this chat there?` : `Move this chat to ${b.name}?`;

/** What became of the offer, for the answered card and the message's text. */
export function projectOfferOutcome(b: Pick<ProjectOfferBlock, 'status' | 'path' | 'name'>): string {
  if (b.status === 'accepted') return b.path ? `Added ${b.name} and moved` : `Moved to ${b.name}`;
  if (b.status === 'declined') return 'Stayed in No project';
  if (b.status === 'skipped') return 'Skipped: you sent another message';
  return 'Waiting for you';
}

/** The project a DM reply's turn ran in: a workspace id, null for No project, undefined when it wasn't recorded. */
export function ranIn(m: Pick<Message, 'blocks'>): string | null | undefined {
  const b = m.blocks.find((x) => x.type === 'ran_in') as { workspaceId: string | null } | undefined;
  return b ? b.workspaceId : undefined;
}

/** Code, link targets and URLs: a `#name` or `@name` in them is not a mention. */
const MENTION_PROTECTED = /```[\s\S]*?(?:```|$)|`[^`\n]*`|\]\([^)]*\)|<[a-z]+:[^>\s]*>|\b[a-z][a-z0-9+.-]*:\/\/\S+/gi;
const mentionSlug = (s: string) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

/** The project a DM message names with `#` (`#opstack`, `#Hello Minds` or `#hello-minds`), case-insensitive, the longest
 *  name first; with several, the last one written. Not after a word character or `&` (an HTML entity), and not inside
 *  code or a link. The server moves the DM there; the web checks its folder first. */
export function mentionedProject<W extends Pick<Workspace, 'id' | 'name'>>(text: string, workspaces: W[]): W | null {
  const keys = workspaces.flatMap((w) => [...new Set([w.name.trim().toLowerCase(), mentionSlug(w.name)])].filter(Boolean).map((k) => ({ k, w })))
    .sort((a, b) => b.k.length - a.k.length);
  if (!keys.length) return null;
  const plain = text.replace(MENTION_PROTECTED, (m) => ' '.repeat(m.length));
  let found: W | null = null;
  const re = /(^|[^\w&])#/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(plain))) {
    const rest = plain.slice(m.index + m[1].length + 1).toLowerCase();
    const hit = keys.find(({ k }) => rest.startsWith(k) && !/[\w-]/.test(rest.charAt(k.length)));
    if (hit) found = hit.w;
  }
  return found;
}

/** The project a DM's "Moved to …" note moved it to: a workspace id, null for No project, undefined for any other message. */
export function movedTo(m: Pick<Message, 'sender' | 'blocks'>): string | null | undefined {
  if (m.sender !== 'system') return undefined;
  const b = m.blocks.find((x) => x.type === 'moved') as { workspaceId: string | null } | undefined;
  return b ? b.workspaceId : undefined;
}

/** A Done task's channel with no post for this many days goes in the admin's cleanup reminder. Fixed, no setting. */
export const CLEANUP_DAYS = 30;
export type CleanupBlock = Extract<MessageBlock, { type: 'cleanup' }>;
export const cleanupOf = (m: Pick<Message, 'blocks'>): CleanupBlock | null => (m.blocks.find((b) => b.type === 'cleanup') as CleanupBlock | undefined) ?? null;

/** One row of the cleanup reminder's Take a look list. */
export interface CleanupRow { id: string; title: string; lastActivityAt: string; merged: boolean | null; archived: boolean }

export type UpdateKind = 'plan' | 'done';
/** The MCP server with post_update: its one tool reaches the agent as mcp__updates__post_update. */
export const UPDATES_SERVER = 'updates';
export const POST_UPDATE_TOOL = `mcp__${UPDATES_SERVER}__post_update`;

// 'routing' = an orchestrator's assignment lines ("@QA: test it"), rendered compactly.
// 'ask' = a question for the user: the PM's "ASK: ..." (free text), or any agent's question with options (a `question`
//   block: Claude's AskUserQuestion, or a QUESTION block in a reply). It lands in Activity.
// 'task' = a brief the app writes for the user when a task card moves; shown as a task card, sent to the admin like any user message.
// 'relay' = a message the admin posted in a channel for the user (post_message, from its DM): agents read it as the user's.
// 'cleanup' = the admin's cleanup reminder in its DM (a `cleanup` block).
/** `summary` is the "summarized up to here" divider the app posts when it summarizes a long conversation. `handover` is
 *  the note that an agent switched engines and left a summary for the new one (the chat links to it). */
export type MessageKind = 'chat' | 'routing' | 'ask' | 'task' | 'summary' | 'relay' | 'cleanup' | 'handover';

/** The user's 👍 (`like`) or 💩 (`dislike`) on a message: one or the other. It has no effect yet and agents never see it. */
export const REACTIONS = ['like', 'dislike'] as const;
export type Reaction = (typeof REACTIONS)[number];

export interface Message {
  id: string;
  conversationId: string;
  sender: Sender;
  agentId: string | null;
  kind: MessageKind;
  text: string; // final visible text (markdown)
  blocks: MessageBlock[]; // full ordered trace
  costUsd: number | null;
  estimatedCostUsd?: number;
  createdAt: string;
  reaction?: Reaction | null;
}

/** Tokens one turn used. `contextTokens` is how big the session's context was at the end of the turn (the last model
 *  call's input plus its reply): the rolling summary starts when it passes a threshold. */
export interface TokenUsage {
  inputTokens: number; // not from the cache
  cacheReadTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
  contextTokens: number;
}

/** Usage summed over turns, with the cost and the number of turns. */
export interface UsageTotals extends Omit<TokenUsage, 'contextTokens'> { costUsd: number; turns: number }

/** A conversation's usage: totals, per agent (with the context size of its latest turn), and the summary if any. */
export interface ConversationUsage {
  totals: UsageTotals;
  byAgent: (UsageTotals & { agentId: string; lastContextTokens: number })[];
  summaryThreshold: number;
}

/** An agent's (or a workspace team's) memory: the index that goes into every new session, the topic files next to it,
 *  and what is over the caps (then the UI suggests tidying). */
export interface MemoryStatus {
  indexChars: number;
  indexLines: number;
  topics: { name: string; chars: number }[];
  totalChars: number;
  problems: string[];
  limits: { indexLines: number; indexChars: number; totalChars: number };
}

/** The rolling summary of a long conversation: fresh sessions start from it instead of the whole transcript. */
export interface ConversationSummary {
  conversationId: string;
  text: string;
  /** The last message the summary covers. */
  upToMessageId: string | null;
  /** The agent that wrote it (from its own session). */
  agentId: string | null;
  createdAt: string;
  updatedAt: string;
}

/** What an agent's old engine wrote for the new one when it switched: that agent's first session on the new engine starts
 *  from it. One per agent in a conversation; other agents keep using the conversation's own summary. */
export interface AgentHandover {
  conversationId: string;
  agentId: string;
  text: string;
  fromEngine: AgentEngine;
  toEngine: AgentEngine;
  /** The last message its old session had read. */
  upToMessageId: string | null;
  createdAt: string;
  updatedAt: string;
  /** The agent already has a session that started from it: an edit only counts if it starts fresh again. */
  read?: boolean;
}

/** One Claude session per (conversation, agent, workspace): resuming from another cwd is not guaranteed, so a DM keeps
 *  one transcript but a separate session per workspace (`workspaceId` is the workspace id, or a DM's override folder). */
export interface AgentSession {
  conversationId: string;
  agentId: string;
  workspaceId: string;
  claudeSessionId: string | null;
  lastSeenMessageId: string | null;
  costUsd: number;
  updatedAt: string;
}

/** The person using the app. `avatar` is `tpl:<template id>` (see AVATAR_TEMPLATES) or `img:<version>` for an
 *  uploaded image served at /api/profile/avatar (the version busts the browser cache after a new upload). */
export interface UserProfile {
  displayName: string;
  avatar: string;
}

/** Built-in avatars the user can pick instead of uploading an image. `initials` draws the first letter of the name. */
export const AVATAR_TEMPLATES: ReadonlyArray<{ id: string; emoji: string; color: string }> = [
  { id: 'initials', emoji: '', color: '#1264A3' },
  { id: 'coder', emoji: '🧑‍💻', color: '#E8F0FB' },
  { id: 'fox', emoji: '🦊', color: '#FDE7D2' },
  { id: 'panda', emoji: '🐼', color: '#E9ECEF' },
  { id: 'octopus', emoji: '🐙', color: '#FBE0EA' },
  { id: 'owl', emoji: '🦉', color: '#EFE6D8' },
  { id: 'frog', emoji: '🐸', color: '#DDF3DE' },
  { id: 'cat', emoji: '🐱', color: '#FFF1C9' },
  { id: 'rocket', emoji: '🚀', color: '#E3E1FA' },
  { id: 'cactus', emoji: '🌵', color: '#DDF0E6' },
  { id: 'coffee', emoji: '☕', color: '#EEE2D6' },
  { id: 'headphones', emoji: '🎧', color: '#DCEFFA' },
  { id: 'alien', emoji: '👾', color: '#EADDF7' },
  { id: 'sun', emoji: '🌞', color: '#FFF4CC' },
  { id: 'rainbow', emoji: '🌈', color: '#E4F4FF' },
  { id: 'wave', emoji: '🌊', color: '#D9EEF7' },
];

export interface SearchHit { message: Message; conversationTitle: string }

export type TaskStatus = 'backlog' | 'in_progress' | 'review' | 'done';
export const TASK_STATUSES: ReadonlyArray<{ id: TaskStatus; label: string }> = [
  { id: 'backlog', label: 'To-do' },
  { id: 'in_progress', label: 'In progress' },
  { id: 'review', label: 'Blocked' },
  { id: 'done', label: 'Done' },
];

export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';
export const TASK_PRIORITIES: ReadonlyArray<{ id: TaskPriority; label: string }> = [
  { id: 'urgent', label: 'Urgent' },
  { id: 'high', label: 'High' },
  { id: 'medium', label: 'Medium' },
  { id: 'low', label: 'Low' },
];

/** A card on a workspace's board. `branch` null means work starts from main on a fresh branch. A card and its channel
 *  are one object (stage 39): archiving, unarchiving or deleting one does the same to the other. Each keeps its own name. */
export interface Task {
  id: string;
  workspaceId: string;
  title: string;
  description: string; // markdown
  status: TaskStatus;
  /** 'user' = waiting on you. Agent ids are from before stage 39: the channel's members are who works on it now. */
  assignee: string | null;
  priority: TaskPriority;
  branch: string | null;
  conversationId: string | null; // the task channel, made the first time the card moves to In progress
  position: number; // order within its column, ascending
  prUrl: string | null; // set after "Open PR"
  lastReport: string | null; // the first line of the PM's latest SAY: in the task channel
  startError: string | null; // why the last start failed (e.g. the branch is checked out elsewhere); cleared on the next start
  archivedAt: string | null; // ISO when archived with its channel; off the board, in the Archived list
  /** Worked out when read, not stored: the linked channel's members and spend so far. */
  channel: TaskChannelInfo | null;
  /** The fixed id of its row in the project's TODO.md (stage 53): title, description and status are that row's. Null or
   *  missing for a card that isn't in the file. */
  todoId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TaskChannelInfo { memberIds: string[]; costUsd: number }

/** Whether Claude Code and Codex may write where the moved TODO.md files are. `unused`: not set up on this laptop. */
export interface TodoAccess {
  /** Ask to allow the folder: this laptop has a synced TODO.md that one of the two can't edit, and it wasn't turned down here. */
  suggest?: boolean;
  folder: string;
  claude: 'allowed' | 'missing' | 'unused'; codex: 'allowed' | 'missing' | 'unused';
  claudeFile: string; codexFile: string;
}

/** A project's TODO.md (stage 53). Projects without one aren't listed. */
export interface TodoInfo {
  workspaceId: string;
  /** `project`: in the project's folder. `app`: in the app's data (with a link in the project's folder). `both`: in the
   *  app's data, while this laptop's project folder has a different one. `missing`: the board has its cards, but the
   *  file isn't here (`file` is where it should be). `elsewhere`: the file is on another laptop and never was on this one. */
  place: 'project' | 'app' | 'both' | 'missing' | 'elsewhere';
  /** For `missing`: its cards can be kept without it, since no other laptop still has it. */
  canDetach?: boolean;
  /** For `elsewhere`: it is in the app's data there, so the sync brings it. Otherwise it stays in that project folder. */
  moved?: boolean;
  /** For `elsewhere`: this laptop's project folder has a TODO.md of its own, with other items. */
  ownFile?: boolean;
  /** For `elsewhere`: its notice was dismissed on this laptop. */
  hidden?: boolean;
  file: string;
  /** Committed to the project's git. */
  tracked: boolean;
  /** Reached through a link the user made: the app never moves it. */
  foreign: boolean;
  open: number;
  total: number;
  /** Offer to move (or merge) it: not asked yet, or not turned down. */
  suggestMove: boolean;
  /** More than 10 open items, and the clean-up wasn't run or turned down since the TODO was last started. */
  suggestCleanup: boolean;
  /** Why it can't be read; its cards can't be changed until it can. */
  error: string | null;
}

/** What the TODO bar shows for one project (stage 54). */
export interface TodoBarInfo {
  workspaceId: string;
  /** Open items, approved by the next Start. While a run is on: the ones added since, which wait for the next one. */
  open: number;
  /** Why Start can't run, in plain words; null when it can. */
  problem: string | null;
  /** The most parts that can run at once: 1 for a project without git. */
  maxLanes: number;
  /** More than 10 open items: the Manager cleans up first. */
  cleanFirst: boolean;
  /** The cost limit Start suggests. */
  suggestedLimitUsd: number;
  run: {
    channelId: string; title: string;
    /** `preparing`: no lanes yet. `interrupted`: the app was restarted. `elsewhere`: started on the other laptop. */
    state: 'preparing' | 'building' | 'merging' | 'stopping' | 'interrupted' | 'elsewhere';
    /** Items that passed review, of the approved ones; `working`: lanes building an item now. */
    done: number; total: number; working: number;
    spentUsd: number; limitUsd: number;
    /** A channel of the run that waits for the user's answer. */
    needsYou: { id: string; title: string } | null;
  } | null;
}

/** What TODO.md says about one card beyond the card itself. */
export interface TodoDetail {
  section: string | null; solution: string; notes: { heading: string; text: string }[];
  /** The whole row as written, to tell whether anything in it changed. */
  row: string;
}

/** A position that sorts between two neighbours (either may be missing at the ends of a column). */
export function positionBetween(before: number | undefined, after: number | undefined): number {
  if (before === undefined && after === undefined) return 1;
  if (before === undefined) return after! - 1;
  if (after === undefined) return before + 1;
  return (before + after) / 2;
}

/** The position for dropping a task at `index` in a column's tasks sorted by position (the moving task left out). */
export function positionAt(column: ReadonlyArray<{ position: number }>, index: number): number {
  const i = Math.max(0, Math.min(index, column.length));
  return positionBetween(column[i - 1]?.position, column[i]?.position);
}

export type ActivityKind = 'mention' | 'ask' | 'plan' | 'reply' | 'approval' | 'task_assigned' | 'task_review' | 'task_ready' | 'cleanup'
  // What agents did without messaging you: a reply or start that went wrong, work delivered (a PR, a merge, agents
  // finishing in a channel), non-code files an agent made, and the Manager opening a work channel.
  | 'problem' | 'pr_opened' | 'branch_merged' | 'work_done' | 'files' | 'staff_action';

/** The kinds that count towards the rail's badge (with DMs and @mentions). A file, a PR or a Manager action is
 *  news, never a to-do. */
export const NEEDS_YOU_KINDS: ReadonlySet<ActivityKind> = new Set<ActivityKind>([
  'mention', 'reply', 'ask', 'plan', 'approval', 'problem', 'task_assigned', 'task_review', 'task_ready', 'cleanup',
]);
export const needsYou = (kind: ActivityKind): boolean => NEEDS_YOU_KINDS.has(kind);

/** Something that needs the user's attention. The ids say where it points; `text` is a snippet captured when the item
 *  was made (the message, the tool call, or the task title), so the feed needs no joins. */
export interface ActivityItem {
  id: string;
  kind: ActivityKind;
  conversationId: string | null;
  messageId: string | null;
  approvalId: string | null;
  taskId: string | null;
  workspaceId: string | null;
  agentId: string | null; // who did it; null for task changes
  text: string;
  read: boolean;
  createdAt: string;
}

/** Per conversation id: replies (agent and system messages) after the user's read position. Absent = 0. */
export type UnreadCounts = Record<string, number>;

// A tool call waiting for (or answered by) the user. 'always' also saved a rule into the agent's alwaysAllow.
export type ApprovalStatus = 'pending' | 'allowed' | 'always' | 'denied';

export interface Approval {
  id: string;
  conversationId: string;
  agentId: string;
  toolName: string;
  input: unknown;
  status: ApprovalStatus;
  createdAt: string;
  resolvedAt: string | null;
}

/** An in-progress turn. Only finalized blocks and the current unfinalized text are needed to resume its trace. */
export interface LiveTurn {
  turnId: string;
  conversationId: string;
  agentId: string;
  blocks: MessageBlock[];
  liveText: string;
  startedAt?: string;
  task?: string;
}

/** Who handed a job to whom, and what happened to the job in this round. */
export interface TeamRoundJob {
  id: string;
  fromAgentId: string | null;
  agentId: string;
  task?: string;
  waitingFor: string[];
  phase: 'queued' | 'working' | 'done' | 'stopped' | 'failed' | 'skipped';
  turnId?: string;
  handedAt?: string;
  returnedAt?: string;
  messageId?: string;
}

export interface TeamRound {
  id: number;
  conversationId: string;
  coordinatorId: string | null;
  jobs: TeamRoundJob[];
}

// Events sent from server to UI over WebSocket.
export type ServerEvent =
  | { type: 'message.created'; message: Message; typingMs?: number } // Show typing briefly before displaying a scripted reply.
  /** A message changed in place: a question was answered, cancelled, or orphaned. */
  | { type: 'message.updated'; message: Message }
  /** First frame on each connection, followed by live events on the same socket. */
  | { type: 'turn.snapshot'; turns: LiveTurn[]; teamRounds?: TeamRound[] }
  | { type: 'team.round'; round: TeamRound }
  | { type: 'turn.started'; turnId: string; conversationId: string; agentId: string; startedAt?: string; task?: string } // startedAt: ISO, placed and timed by it in the live view
  | { type: 'turn.delta'; turnId: string; text: string }
  | { type: 'turn.block'; turnId: string; block: MessageBlock }
  /** `apiError`: the reply is an API error Claude wrote out (a usage limit, an unknown model), not the agent's words. */
  | { type: 'turn.done'; turnId: string; message: Message; outcome?: 'stopped' | 'failed'; apiError?: string }
  | { type: 'turn.silent'; turnId: string; conversationId: string } // finished with nothing to show (e.g. the PM said DONE)
  | { type: 'turn.error'; turnId: string; conversationId: string; error: string }
  | { type: 'cost.capped'; conversationId: string; capUsd: number; spentUsd: number }
  | { type: 'conversation.cleared'; conversationId: string }
  | { type: 'approval.requested'; approval: Approval }
  | { type: 'approval.resolved'; approval: Approval }
  | { type: 'profile.changed'; profile: UserProfile }
  | { type: 'setup.changed' }
  | { type: 'task.changed'; task: Task }
  | { type: 'task.deleted'; taskId: string; workspaceId: string }
  /** A project's TODO.md changed (or moved): the board reloads its cards. */
  | { type: 'todo.changed'; workspaceId: string }
  | { type: 'activity.created'; item: ActivityItem }
  | { type: 'activity.read'; ids: string[] }
  | { type: 'activity.deleted'; ids: string[] }
  | { type: 'activity.unread'; ids: string[] }
  | { type: 'conversation.read'; conversationId: string; lastReadSeq: number }
  | { type: 'conversation.unread'; conversationId: string; lastReadSeq: number; unread: number }
  | { type: 'conversation.created'; conversation: ConversationWithMembers }
  | { type: 'conversation.changed'; conversation: ConversationWithMembers }
  | { type: 'conversation.deleted'; conversationId: string }
  /** The waves waiting behind the running one, each as the agent ids that will run together, in order. */
  | { type: 'queue.changed'; conversationId: string; waves: string[][] }
  /** An agent was created, edited, deleted or imported: other tabs reload the conversation list (members carry the agents). */
  | { type: 'agents.changed' }
  /** A workspace was added, edited or removed, or another one was selected: other tabs reload the workspace list. */
  | { type: 'workspaces.changed' }
  /** The data sync's state changed (see SyncStatus). */
  | { type: 'sync.changed'; sync: SyncStatus }
  | { type: 'preview.changed'; preview: PreviewStatus }
  /** Data from the other laptop replaced what this server had: open tabs reload. */
  | { type: 'data.reloaded' };

/** Keep the live trace the same on the server and in every tab. A snapshot replaces the previous connection's state. */
export function reduceLiveTurns(turns: Record<string, LiveTurn>, event: ServerEvent): Record<string, LiveTurn> {
  switch (event.type) {
    case 'turn.snapshot':
      return Object.fromEntries(event.turns.map((turn) => [turn.turnId, turn]));
    case 'turn.started': {
      const { turnId, conversationId, agentId, startedAt, task } = event;
      return { ...turns, [turnId]: { turnId, conversationId, agentId, blocks: [], liveText: '', startedAt: startedAt ?? new Date().toISOString(), ...(task ? { task } : {}) } };
    }
    case 'turn.delta': {
      const turn = turns[event.turnId];
      if (!turn) return turns;
      return { ...turns, [event.turnId]: { ...turn, liveText: turn.liveText + event.text } };
    }
    case 'turn.block': {
      const turn = turns[event.turnId];
      if (!turn) return turns;
      const liveText = event.block.type === 'text' ? '' : turn.liveText;
      return { ...turns, [event.turnId]: { ...turn, blocks: [...turn.blocks, event.block], liveText } };
    }
    case 'turn.done':
    case 'turn.silent':
    case 'turn.error': {
      if (!turns[event.turnId]) return turns;
      const { [event.turnId]: _finished, ...rest } = turns;
      return rest;
    }
    case 'conversation.cleared':
    case 'conversation.deleted':
      return Object.fromEntries(Object.entries(turns).filter(([, turn]) => turn.conversationId !== event.conversationId));
    default:
      return turns;
  }
}

/** The data sync between laptops (a `data` branch in the app's git repo, until Supabase). `off`: not set up, or using a
 *  hosted database. `ok`: in step. `offline`: the remote can't be reached; it keeps retrying. `conflict`: both laptops
 *  changed data since they last synced, so the user picks one. `update`: the other laptop runs a newer app version. */
export interface SyncStatus {
  state: 'off' | 'ok' | 'offline' | 'conflict' | 'update';
  message: string | null;
  lastSyncAt: string | null;
  /** The laptop whose data is on the remote, when known. */
  otherMachine: string | null;
}

/** Images the user pastes are saved under data/uploads and referenced in the message text by one line each, so every
 *  agent (direct or catching up in a group) sees the path and can open it with Read. The UI shows them as thumbnails. */
export const ATTACHMENT_LINE = /^\[Attached image: (\/[^\]\n]+)\]$/;

export function attachmentLine(path: string): string {
  return `[Attached image: ${path}]`;
}

/** Splits a message's text into the words and the attached image paths. */
export function splitAttachments(text: string): { text: string; images: string[] } {
  const images: string[] = [];
  const kept = text.split('\n').filter((l) => {
    const m = ATTACHMENT_LINE.exec(l.trim());
    if (m) images.push(m[1]);
    return !m;
  });
  return { text: kept.join('\n').trim(), images };
}

/** The periods the Usage sections can cover, counted back from now; `days` null is everything. */
export const USAGE_PERIODS = [
  { id: 'week', label: 'Weekly', covers: 'Last 7 days', days: 7 },
  { id: 'month', label: 'Monthly', covers: 'Last 30 days', days: 30 },
  { id: 'all', label: 'All time', covers: 'Since the start', days: null },
] as const;
export type UsagePeriod = (typeof USAGE_PERIODS)[number]['id'];

/** The usage over a period, across every workspace or for one: what the agents' replies cost, how many there were, and how many
 *  tasks were finished. Replies on a plan (the coding CLIs) or Minds count as replies with no $ figure. What was deleted
 *  (a workspace, a channel, a cleared history) isn't counted: its messages are gone. */
export interface UsageOverview {
  period: UsagePeriod;
  usd: number;
  replies: number;
  /** Tasks in Done (archived ones too) that last got there in the period. */
  finishedTasks: number;
  /** The channels with replies in the period, the costliest first. */
  channels: { conversationId: string; title: string; workspaceId: string | null; usd: number; replies: number; archived: boolean }[];
  /** Every DM together: they aren't in a workspace. For one workspace: the DM replies that ran in it. */
  direct: { usd: number; replies: number };
}


/** What an agent's detail page shows: what it has cost, what it said recently, and its tasks. */
export interface AgentOverview {
  /** Token totals over every turn the agent ran (recorded since stage 19). */
  usage: UsageTotals;
  cost: {
    totalUsd: number;
    last7dUsd: number;
    replies: number; // messages the agent posted (each reply is one turn)
    byConversation: { conversationId: string; title: string; kind: ConversationKind; usd: number; replies: number }[];
  };
  recent: { messageId: string; conversationId: string; title: string; kind: ConversationKind; text: string; costUsd: number | null; createdAt: string }[];
  tasks: { open: Task[]; done: Task[] };
}

/** What the app knows about the engines installed on this machine (GET /api/engines). */
/** A skill: a folder with a SKILL.md. `name` is the folder's name, `path` the absolute folder. */
export interface SkillInfo { name: string; description: string; path: string }
/** A folder picked in the agent form, and the skills in it (itself, or its subfolders). */
export interface SkillFolder {
  path: string; skills: SkillInfo[]; error: string | null;
  /** `~/.claude/skills/<name>` that this Mac doesn't have, so the copy that comes with Agent Slack is used (stage 51). */
  bundled?: boolean;
}

/** A model a CLI offers. `efforts`: the reasoning effort levels it takes, when the CLI says (Codex). */
export interface CliModel { id: string; label: string; efforts?: CodexEffort[] }
export interface CliEngineInfo { available: boolean; version: string | null; authMode: string | null; models: CliModel[]; reason: string | null }
export interface EnginesInfo {
  codex: CliEngineInfo;
  /** Absent = not probed (treated as unavailable). */
  gemini?: CliEngineInfo;
  grok?: CliEngineInfo;
  muse?: CliEngineInfo;
  /** Absent = not probed (treated as unavailable). */
  minds?: { available: boolean; version: string | null; minds: MindSummary[]; reason: string | null };
}

/** One of the user's Minds on HelloMinds (from `minds list`). */
export interface MindSummary { mindId: string; name: string; model: string | null; isEnabled: boolean }

/** What the agent page shows for a Minds agent (GET /api/agents/:id/mind). Each part is null when it couldn't be read. */
export interface MindDetails {
  mind: MindSummary | null;
  cognition: number | null;
  skills: string[] | null;
  apps: string[] | null;
  error: string | null;
}

/** A branch's work compared with the base branch (GET /api/conversations/:id/changes). */
export interface BranchChanges {
  base: string;
  branch: string;
  repoPath: string;
  worktreePath: string | null; // null when the branch has no worktree right now
  commits: { hash: string; subject: string; author: string; date: string }[];
  files: { path: string; added: number; removed: number }[]; // added/removed are -1 for binary files
  patch: string;
  truncated: boolean; // the patch was cut at the size limit
  uncommitted: string[]; // `git status --porcelain` lines in the worktree
  ahead: number; // commits on the branch not on base
  behind: number; // commits on base not on the branch
  merged: boolean; // the branch has nothing base doesn't have
  canPr: boolean; // origin is GitHub and `gh` is signed in
}

/** A file an agent made or mentioned, as the chat's file card sees it (POST /api/conversations/:id/files). */
export interface AgentFileInfo {
  path: string;
  exists: boolean; // false: moved or deleted since
  size: number | null;
  modifiedAt: string | null;
}

export * from './templates.ts';
export * from './opstackTemplates.ts';
export * from './firstChat.ts';
export * from './teamProposal.ts';
export * from './questions.ts';
export * from './projectHint.ts';
export * from './plans.ts';
export * from './taskOffers.ts';
export * from './previews.ts';

/** The one-time tips shown above the message box: in a first channel, a first DM with an agent, a first approval card.
 *  `start_task` is the line on a suggested task's card; it counts as seen once the user has started a task from one.
 *  `add_todo` is the next one there, until the user has added a task to a TODO from a card or started a TODO. */
export type TipKind = 'channel' | 'dm' | 'approval' | 'tasks' | 'skills' | 'memory' | 'start_task' | 'add_todo';
export const TIP_KINDS: readonly TipKind[] = ['channel', 'dm', 'approval', 'tasks', 'skills', 'memory', 'start_task', 'add_todo'];

export * from './appTools.ts';

/** Local provider checks used by the first-run setup. Ready still needs a real reply before setup is saved. */
export interface ProviderSetup {
  state: 'ready' | 'sign-in-needed' | 'not-installed';
  models: { id: string; label: string }[];
  recommended: string | null;
  /** The provider's setup commands for the server's machine. */
  install: string;
  signIn: string;
  shell: 'Terminal' | 'PowerShell';
  /** Whether the app can open an interactive terminal and run the setup commands. */
  automatic?: boolean;
  /** Something to install first, when the install command needs a tool this machine doesn't have (npm without Node.js). */
  prerequisite?: { name: string; url: string } | null;
}

export type SetupProviders = Record<AgentEngine, ProviderSetup>;

export interface SetupDraft {
  engine: 'claude' | 'codex';
  model: string;
  name: string;
  description: string;
  avatar: string;
  portrait: string | null;
  repair?: boolean;
}

export type SetupState =
  | { page: 'welcome' | 'provider' }
  | { page: 'app'; guidedStep: 'name' | 'work' | 'team' | null; conversationId: string | null; chiefEngine: AgentEngine | null; starterWorkspaceId?: string };
