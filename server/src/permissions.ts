import { homedir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import type { CanUseTool, HookCallbackMatcher, PermissionUpdate } from '@anthropic-ai/claude-agent-sdk';
import { APP_ASK_TOOLS, APP_SERVER, POST_UPDATE_TOOL, UPDATES_SERVER, WRITE_TOOLS, allDisallowed, keepPlanningText, type Agent, type Approval, type ApprovalStatus, type EditsMode } from 'shared';
import type { Db } from './db.ts';
import type { EventBus } from './events.ts';
import { isRepoGuidance } from './linked.ts';
import { notesFolderOf, type NotesLock } from './notesLock.ts';
import { expandHome } from './paths.ts';
import { questionsFromTool, toolAnswers, type QuestionBroker } from './questions.ts';

export type Decision = 'deny' | 'ask' | 'allow';
type Resolved = Exclude<ApprovalStatus, 'pending'>;

/** Splits a Claude Code style rule: "Bash(git push *)" → Bash + "git push *"; "Bash" → Bash + null. */
export function parseRule(rule: string): { toolName: string; pattern: string | null } {
  const m = /^\s*([^\s(]+)\s*(?:\((.*)\))?\s*$/s.exec(rule);
  if (!m) return { toolName: rule.trim(), pattern: null };
  return { toolName: m[1], pattern: m[2] === undefined ? null : m[2] };
}

const PRIMARY_KEY: Record<string, string> = {
  Bash: 'command', Read: 'file_path', Edit: 'file_path', Write: 'file_path', MultiEdit: 'file_path',
  NotebookEdit: 'notebook_path', Glob: 'pattern', Grep: 'pattern', WebFetch: 'url', WebSearch: 'query',
};

/** The one string a rule pattern is matched against: the command for Bash, the path for file tools, and so on. */
export function primaryInput(toolName: string, input: Record<string, unknown>): string {
  const v = PRIMARY_KEY[toolName] ? input[PRIMARY_KEY[toolName]] : undefined;
  return typeof v === 'string' ? v : JSON.stringify(input ?? {});
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const globToRe = (glob: string) => new RegExp('^' + glob.split('*').map(escapeRe).join('[\\s\\S]*') + '$');

/** `*` is a wildcard. A trailing ` *` or `:*` (the CLI's prefix form) also matches the bare prefix, so "git push" fits "Bash(git push *)". */
export function ruleMatches(rule: string, toolName: string, input: Record<string, unknown>): boolean {
  const { toolName: t, pattern } = parseRule(rule);
  if (t !== toolName) return false;
  if (pattern === null) return true;
  const glob = pattern.endsWith(':*') ? pattern.slice(0, -2) + ' *' : pattern;
  const subject = primaryInput(toolName, input);
  if (globToRe(glob).test(subject)) return true;
  return glob.endsWith(' *') && globToRe(glob.slice(0, -2)).test(subject);
}

const FILE_EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);

/** One plain read (cat, grep, …) with no pipe, chain, redirect or substitution: safe to run on an AGENT.md. */
const READ_ONLY_BASH = /^\s*(cat|head|tail|less|more|grep|rg|wc|ls|stat|file|diff)\s[^|;&<>`$\n]*$/;

/** An agent rewriting any AGENT.md (its own definition, permissions included) always goes through the user.
 *  In Bash that is any command naming an AGENT.md other than a plain read. */
export function editsAgentFile(toolName: string, input: Record<string, unknown>): boolean {
  if (FILE_EDIT_TOOLS.has(toolName)) return /(^|[\\/])AGENT\.md$/.test(primaryInput(toolName, input));
  if (toolName !== 'Bash') return false;
  const command = primaryInput(toolName, input);
  return /AGENT\.md/.test(command) && !READ_ONLY_BASH.test(command);
}

/** Something in a shell command that can change a file: a redirect (not to /dev/null or another stream), or a command
 *  that writes, moves or deletes. Reading skill files with cat, pipes and all, is everyday work and never asks. */
const WRITING_BASH = />(?!&|>?\s*\/dev\/null)|\btee\b|\b(sed|perl)\b[^|;&]*\s-\w*i|\b(mv|cp|rm|ln|truncate|patch|python3?|node)\b|\bgit\b[^|;&]*\s(checkout|restore|apply|mv|rm|reset)\b/;

/** A linked agent changing its repo's agent or skill markdown (its own instructions among them) goes through the user,
 *  like an AGENT.md edit. In Bash that is a command that writes and names one of those files. */
export function editsRepoGuidance(agent: Pick<Agent, 'source'>, toolName: string, input: Record<string, unknown>): boolean {
  if (!agent.source) return false;
  if (FILE_EDIT_TOOLS.has(toolName)) return isRepoGuidance(agent.source, primaryInput(toolName, input));
  if (toolName !== 'Bash') return false;
  const command = primaryInput(toolName, input);
  if (!WRITING_BASH.test(command)) return false;
  const home = (p: string) => p.replace(/^["']?\$HOME\//, '~/');
  // A relative path counts from where the command moved to (`cd ~/Projects/opstack && sed -i … agents/x.md`).
  const cd = /(?:^|[;&|]\s*)cd\s+["']?([^\s"';&|]+)/.exec(command)?.[1];
  const cwd = cd ? expandHome(home(cd)) : undefined;
  return (command.match(/[^\s'"`;|&<>()=]+\.md\b/g) ?? []).some((p) => isRepoGuidance(agent.source!, home(p), cwd));
}

const TODO_WRITER = 'Only the Manager changes TODO.md, with its TODO tools. Say what should change in your reply instead.';

/** A direct change to a project's own TODO.md (stage 53). Only the Manager changes it, with its app tools, which keep the
 *  rest of the file and the board in step. Reading it is fine, and so is any other file of that name. `own` tells which is
 *  which (ownTodoFiles in todoFiles.ts). */
export function editsTodoFile(toolName: string, input: Record<string, unknown>, own?: TurnPolicy['ownTodo'], cwd?: string): boolean {
  if (!own) return false;
  if (FILE_EDIT_TOOLS.has(toolName)) return own(primaryInput(toolName, input), cwd);
  if (toolName !== 'Bash') return false;
  const command = primaryInput(toolName, input);
  if (!WRITING_BASH.test(command)) return false;
  const home = (p: string) => p.replace(/^\$\{?HOME\}?\//, '~/');
  // A relative path counts from where the command moved to (`cd docs && echo … >> TODO.md`).
  const cd = /(?:^|[;&|]\s*)cd\s+["']?([^\s"';&|]+)/.exec(command)?.[1];
  const from = cd ? resolve(cwd ?? '/', expandHome(home(cd))) : cwd;
  return (command.match(/[^\s'"`;|&<>()=]+\.md\b/gi) ?? []).some((p) => {
    const path = home(p);
    // A folder in a variable can't be known here: a file called TODO.md there counts as the project's.
    return path.includes('$') ? /(^|\/)TODO\.md$/i.test(path) : own(path, from);
  });
}

/** The app's own tools, and the ones that only talk to the user or load tools: a linked file's `tools` list was written
 *  for Claude Code and can't name them. */
const ALWAYS_LISTED = new Set(['AskUserQuestion', 'ExitPlanMode', 'ToolSearch', 'TodoWrite']);
const APP_MCP = [APP_SERVER, UPDATES_SERVER, 'browser'].map((s) => `mcp__${s}__`);
function offList(agent: Pick<Agent, 'linked' | 'useChrome'>, toolName: string, input: Record<string, unknown>): boolean {
  const tools = agent.linked?.tools;
  if (!tools || ALWAYS_LISTED.has(toolName) || APP_MCP.some((p) => toolName.startsWith(p))) return false;
  if (agent.useChrome && toolName.startsWith('mcp__claude-in-chrome__')) return false;
  return !tools.some((rule) => ruleMatches(rule, toolName, input));
}

/** Where Claude Code writes a plan in plan mode (checked with a real turn: ~/.claude/plans/<name>.md). */
export const PLANS_DIR = join(homedir(), '.claude', 'plans');

/** A file tool writing a plan file: allowed in Plan mode without asking. */
export function writesPlanFile(toolName: string, input: Record<string, unknown>, plansDir = PLANS_DIR): boolean {
  if (!FILE_EDIT_TOOLS.has(toolName)) return false;
  const path = primaryInput(toolName, input);
  return resolve(path).startsWith(resolve(plansDir) + sep);
}

/** One turn's extra rules (stage 40). `edits`: after a plan is approved, file edits skip ask patterns ('auto') or
 *  always ask ('ask'). `planning`: a Plan mode turn, which may write its plan file even when the agent can't normally
 *  write. `plansOnly`: no other file edits. `readOnly`: the agent can't normally edit files, so plansOnly stays on after
 *  approval. Mutable: approving a plan mid-turn changes it for the rest of that turn (see createCanUseTool). */
export interface TurnPolicy { edits: EditsMode | null; planning?: boolean; plansOnly?: boolean; readOnly?: boolean; plansDir?: string; projectReadOnly?: boolean;
  /** Whether a path is a project's own TODO.md, which only the Manager's tools change. `cwd`: the turn's folder unless given. */
  ownTodo?: (path: string, cwd?: string) => boolean }

const MAIN_CHANNEL_TOOLS = new Set(['Read', 'Glob', 'Grep', 'LS', 'WebFetch', 'WebSearch', ...ALWAYS_LISTED, POST_UPDATE_TOOL]);

/** disallowed → deny; always-allow → allow; ask pattern (or an AGENT.md edit, or an ask-first app tool) → ask;
 *  anything else is hands-off. A plan file is always allowed; the turn's policy decides other file edits first. */
export function decide(agent: Agent, toolName: string, input: Record<string, unknown>, policy?: TurnPolicy | null, cwd?: string): Decision {
  if (policy?.projectReadOnly && !MAIN_CHANNEL_TOOLS.has(toolName) && !toolName.startsWith(`mcp__${APP_SERVER}__`)) return 'deny';
  const hit = (rules: string[]) => rules.some((r) => ruleMatches(r, toolName, input));
  if (policy?.planning && writesPlanFile(toolName, input, policy.plansDir)) return 'allow';
  if (hit(allDisallowed(agent)) || offList(agent, toolName, input) || editsTodoFile(toolName, input, policy?.ownTodo, cwd)) return 'deny';
  if (policy?.plansOnly && FILE_EDIT_TOOLS.has(toolName)) return 'deny';
  if (editsAgentFile(toolName, input) || editsRepoGuidance(agent, toolName, input)) return 'ask';
  if (policy?.edits && FILE_EDIT_TOOLS.has(toolName)) return policy.edits === 'auto' ? 'allow' : 'ask';
  if (hit(agent.alwaysAllow)) return 'allow';
  if (hit(agent.askPatterns) || APP_ASK_TOOLS.has(toolName)) return 'ask';
  return 'allow';
}

const APP_TOOL_PREFIX = `mcp__${APP_SERVER}__`;
const STARTS_WORK = new Set([...WRITE_TOOLS, 'PowerShell', 'Agent', 'Task', 'mcp__browser__dev_server']);
const FIRST_UPDATE_REQUIRED = `Post a short first update with ${POST_UPDATE_TOOL} (kind "plan"), then retry. Post it before starting commands or making changes.`;

/** App tools that coordinate rather than start work (stage 49): a lane's report and the split itself. */
const COORDINATES = new Set(['finish_lane', 'open_lanes'].map((name) => `${APP_TOOL_PREFIX}${name}`));

function startsWork(toolName: string): boolean {
  if (COORDINATES.has(toolName)) return false;
  return STARTS_WORK.has(toolName) || (toolName.startsWith(APP_TOOL_PREFIX) && !toolName.startsWith(`${APP_TOOL_PREFIX}list_`));
}

/** A skill can run inline shell commands without a Bash tool call. Leave commands explicitly invoked by the user alone. */
export function createSkillShellUpdateHook(firstUpdatePosted: () => boolean, projectReadOnly = false): HookCallbackMatcher {
  return {
    hooks: [async (input) => {
      if (input.hook_event_name !== 'PreSkillShellCommand') return {};
      if (projectReadOnly) {
        return { hookSpecificOutput: { hookEventName: 'PreSkillShellCommand', permissionDecision: 'deny', permissionDecisionReason: 'Project planning channels cannot run shell commands.' } };
      }
      if (input.invoked_by === 'user' || firstUpdatePosted()) return {};
      return { hookSpecificOutput: { hookEventName: 'PreSkillShellCommand', permissionDecision: 'deny', permissionDecisionReason: FIRST_UPDATE_REQUIRED } };
    }],
  };
}

/** A turn's share of the notes lock (notesLock.ts): the notes folders it writes to (the agent's own, the project's team
 *  notes) and its holder prefix. Each allowed file edit in one of them holds the folder's lock until the edit reports
 *  back (createNotesReleaseHook), so one agent's turns in several channels write their notes one after another. */
export interface NotesScope { lock: NotesLock; dirs: string[]; turnKey: string; cwd: string }

const holderFor = (notes: NotesScope, toolUseId: string) => `${notes.turnKey}:${toolUseId}`;

/** PreToolUse hook carrying the agent's policy. The CLI applies its own allow rules (including the user's ~/.claude
 *  settings, often `Bash(*)`) before it would ever call canUseTool, which would silently skip ask patterns. A hook
 *  decision runs ahead of those rules: "ask" routes the call to canUseTool, "deny" blocks it, no decision = hands-off.
 *  With `notes`, an allowed edit under a notes folder waits for that folder's lock first. An edit that asks first is
 *  left out, so a pending approval card never blocks the agent's other turns. */
export function createPolicyHook(agent: Agent, policy?: TurnPolicy | null, firstUpdatePosted?: () => boolean, notes?: NotesScope): HookCallbackMatcher {
  return {
    hooks: [async (input) => {
      if (input.hook_event_name !== 'PreToolUse') return {};
      const toolInput = (input.tool_input && typeof input.tool_input === 'object' ? input.tool_input : {}) as Record<string, unknown>;
      const verdict = decide(agent, input.tool_name, toolInput, policy, input.cwd || undefined);
      // Existing denials are final. Otherwise ask for the update before showing any tool approval card.
      if (verdict !== 'deny' && firstUpdatePosted && !firstUpdatePosted() && startsWork(input.tool_name)) {
        return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: FIRST_UPDATE_REQUIRED } };
      }
      if (verdict === 'allow' && notes && FILE_EDIT_TOOLS.has(input.tool_name)) {
        const folder = notesFolderOf(primaryInput(input.tool_name, toolInput), notes.dirs, input.cwd || notes.cwd);
        if (folder) await notes.lock.acquire(folder, holderFor(notes, input.tool_use_id));
      }
      if (verdict === 'allow') return {};
      return {
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: verdict,
          permissionDecisionReason: verdict === 'deny' ? (editsTodoFile(input.tool_name, toolInput, policy?.ownTodo, input.cwd || undefined) ? TODO_WRITER : `${input.tool_name} is disallowed for ${agent.name}.`) : 'Matches an ask pattern; approve it in Agent Chat.',
        },
      };
    }],
  };
}

/** PostToolUse and PostToolUseFailure hook: the edit has finished (or failed), so its notes lock is released. */
export function createNotesReleaseHook(notes: NotesScope): HookCallbackMatcher {
  return {
    hooks: [async (input) => {
      if (input.hook_event_name === 'PostToolUse' || input.hook_event_name === 'PostToolUseFailure') notes.lock.release(holderFor(notes, input.tool_use_id));
      return {};
    }],
  };
}

/** The rule to remember when the SDK offers no suggestion: exactly this call. */
export function ruleFor(toolName: string, input: Record<string, unknown>): string {
  return `${toolName}(${primaryInput(toolName, input)})`;
}

/** Rule strings from the SDK's "don't ask again" suggestions (only allow rules count). */
export function rulesFromSuggestions(suggestions: PermissionUpdate[]): string[] {
  const out: string[] = [];
  for (const s of suggestions) {
    if ((s.type === 'addRules' || s.type === 'replaceRules') && s.behavior === 'allow') {
      for (const r of s.rules) out.push(r.ruleContent ? `${r.toolName}(${r.ruleContent})` : r.toolName);
    }
  }
  return out;
}

export class ApprovalResolvedError extends Error {
  constructor(id: string) { super(`approval ${id} was already answered`); }
}

/** Persists approval requests, tells the UI, and holds the requesting tool until someone answers. */
export class ApprovalBroker {
  private waiting = new Map<string, (status: Resolved) => void>();

  constructor(private readonly deps: { db: Db; bus: EventBus }) {}

  async request(a: { conversationId: string; agentId: string; toolName: string; input: Record<string, unknown>; signal?: AbortSignal }): Promise<Resolved> {
    const approval = await this.deps.db.insertApproval(a);
    return new Promise((resolve) => {
      const deny = () => { this.settle(approval.id, 'denied').catch((err) => console.error('approval:', err)); };
      this.waiting.set(approval.id, (status) => {
        a.signal?.removeEventListener('abort', deny);
        resolve(status);
      });
      this.deps.bus.emit({ type: 'approval.requested', approval });
      // The turn may have been stopped while the request was being saved.
      if (a.signal?.aborted) deny();
      else a.signal?.addEventListener('abort', deny, { once: true });
    });
  }

  /** Answers a pending approval. Returns null for an unknown id; throws ApprovalResolvedError if it was already answered. */
  async resolve(id: string, decision: 'allow' | 'always' | 'deny'): Promise<Approval | null> {
    const cur = await this.deps.db.getApproval(id);
    if (!cur) return null;
    if (cur.status !== 'pending') throw new ApprovalResolvedError(id);
    return this.settle(id, decision === 'allow' ? 'allowed' : decision === 'always' ? 'always' : 'denied');
  }

  /** Denies the conversation's pending approvals, or only one agent's. */
  async denyAll(conversationId: string, agentId?: string): Promise<void> {
    for (const a of await this.deps.db.listApprovals('pending', conversationId)) {
      if (!agentId || a.agentId === agentId) await this.settle(a.id, 'denied');
    }
  }

  pending(conversationId: string): Promise<Approval[]> {
    return this.deps.db.listApprovals('pending', conversationId);
  }

  /** On boot: a pending row belongs to a turn that died with the previous process. */
  async denyStale(): Promise<void> {
    for (const a of await this.deps.db.listApprovals('pending')) await this.deps.db.resolveApproval(a.id, 'denied');
  }

  private async settle(id: string, status: Resolved): Promise<Approval | null> {
    const approval = await this.deps.db.resolveApproval(id, status);
    if (!approval) return null;
    this.deps.bus.emit({ type: 'approval.resolved', approval });
    const wake = this.waiting.get(id);
    this.waiting.delete(id);
    wake?.(status);
    return approval;
  }
}

/** What the admin is told when you approve its plan in a channel: the team carries it out, not the admin. */
export const HAND_OFF_TEXT = 'The user approved the plan. Do not carry it out yourself: reply with one short line saying the plan is approved, then end your turn. You will assign the agents next.';

/** The SDK callback for one turn. Re-reads the agent each call so an "always allow" earlier in the turn already counts.
 *  `handOff`: the admin in a channel, which plans but never carries a plan out itself. */
export function createCanUseTool(a: { agent: Agent; conversationId: string; broker: ApprovalBroker; db: Db; questions?: QuestionBroker; policy?: TurnPolicy; handOff?: boolean }): CanUseTool {
  return async (toolName, input, options) => {
    const agent = a.db.getAgent(a.agent.id) ?? a.agent;
    const verdict = decide(agent, toolName, input, a.policy);
    if (verdict === 'deny') return { behavior: 'deny', message: `${toolName} is disallowed for ${agent.name}.` };
    // AskUserQuestion: the app shows the question card and the turn waits here; the answers go back as the tool's input.
    if (toolName === 'AskUserQuestion' && a.questions) {
      const questions = questionsFromTool(input);
      if (!questions) return { behavior: 'deny', message: 'Ask 1 to 4 questions, each with 2 to 4 options that have a label.' };
      const reply = await a.questions.ask({ conversationId: a.conversationId, agentId: agent.id, questions, signal: options.signal });
      if (!reply) return { behavior: 'deny', message: 'The user stopped this turn before answering.', interrupt: true };
      return { behavior: 'allow', updatedInput: { ...input, ...toolAnswers(questions, reply) } };
    }
    // ExitPlanMode (Plan mode): the app shows the plan card and the turn waits here. Approving carries on in the same
    // turn with edits auto-accepted or asked; sending it back returns the note and the agent keeps planning.
    if (toolName === 'ExitPlanMode' && a.questions) {
      const plan = typeof input.plan === 'string' ? input.plan.trim() : '';
      if (!plan) return { behavior: 'deny', message: 'Write the plan first, then present it again.' };
      const reply = await a.questions.askPlan({ conversationId: a.conversationId, agentId: agent.id, plan, signal: options.signal });
      if (!reply) return { behavior: 'deny', message: 'The user stopped this turn before answering.', interrupt: true };
      if (!reply.approve) return { behavior: 'deny', message: keepPlanningText(reply.feedback) };
      if (a.handOff) return { behavior: 'deny', message: HAND_OFF_TEXT };
      if (a.policy) Object.assign(a.policy, { edits: reply.edits, planning: false, plansOnly: !!a.policy.readOnly });
      return {
        behavior: 'allow', updatedInput: input,
        updatedPermissions: [{ type: 'setMode', mode: reply.edits === 'auto' ? 'acceptEdits' : 'default', destination: 'session' }],
      };
    }
    if (verdict === 'allow') return { behavior: 'allow' };

    const status = await a.broker.request({ conversationId: a.conversationId, agentId: agent.id, toolName, input, signal: options.signal });
    if (options.signal.aborted) return { behavior: 'deny', message: 'This approval expired or the turn was stopped.' };
    if (status === 'denied') return { behavior: 'deny', message: 'The user denied this action.' };
    if (status === 'allowed') return { behavior: 'allow' };

    // "Always allow": remember the SDK's suggested rules (or this exact call) on the agent, and tell the running
    // session too. Destinations are forced to 'session' so nothing is written into the user's real Claude settings.
    const suggestions = options.suggestions ?? [];
    const rules = rulesFromSuggestions(suggestions);
    if (!rules.length) rules.push(ruleFor(toolName, input));
    a.db.updateAgent(agent.id, { alwaysAllow: [...new Set([...agent.alwaysAllow, ...rules])] });
    const updatedPermissions: PermissionUpdate[] = suggestions.length
      ? suggestions.map((s) => ({ ...s, destination: 'session' as const }))
      : [{ type: 'addRules', behavior: 'allow', destination: 'session', rules: rules.map((r) => { const p = parseRule(r); return p.pattern === null ? { toolName: p.toolName } : { toolName: p.toolName, ruleContent: p.pattern }; }) }];
    return { behavior: 'allow', updatedPermissions };
  };
}
