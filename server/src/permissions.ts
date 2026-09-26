import type { CanUseTool, HookCallbackMatcher, PermissionUpdate } from '@anthropic-ai/claude-agent-sdk';
import { APP_ASK_TOOLS, type Agent, type Approval, type ApprovalStatus } from 'shared';
import type { Db } from './db.ts';
import type { EventBus } from './events.ts';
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

/** disallowed → deny; always-allow → allow; ask pattern (or an AGENT.md edit, or an ask-first app tool) → ask;
 *  anything else is hands-off. */
export function decide(agent: Agent, toolName: string, input: Record<string, unknown>): Decision {
  const hit = (rules: string[]) => rules.some((r) => ruleMatches(r, toolName, input));
  if (hit(agent.disallowedTools)) return 'deny';
  if (editsAgentFile(toolName, input)) return 'ask';
  if (hit(agent.alwaysAllow)) return 'allow';
  if (hit(agent.askPatterns) || APP_ASK_TOOLS.has(toolName)) return 'ask';
  return 'allow';
}

/** PreToolUse hook carrying the agent's policy. The CLI applies its own allow rules (including the user's ~/.claude
 *  settings, often `Bash(*)`) before it would ever call canUseTool, which would silently skip ask patterns. A hook
 *  decision runs ahead of those rules: "ask" routes the call to canUseTool, "deny" blocks it, no decision = hands-off. */
export function createPolicyHook(agent: Agent): HookCallbackMatcher {
  return {
    hooks: [async (input) => {
      if (input.hook_event_name !== 'PreToolUse') return {};
      const toolInput = (input.tool_input && typeof input.tool_input === 'object' ? input.tool_input : {}) as Record<string, unknown>;
      const verdict = decide(agent, input.tool_name, toolInput);
      if (verdict === 'allow') return {};
      return {
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: verdict,
          permissionDecisionReason: verdict === 'deny' ? `${input.tool_name} is disallowed for ${agent.name}.` : 'Matches an ask pattern; approve it in Agent Chat.',
        },
      };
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

/** Persists approval requests, tells the UI, and holds the SDK's permission callback until someone answers. */
export class ApprovalBroker {
  private waiting = new Map<string, (status: Resolved) => void>();

  constructor(private readonly deps: { db: Db; bus: EventBus }) {}

  async request(a: { conversationId: string; agentId: string; toolName: string; input: Record<string, unknown>; signal?: AbortSignal }): Promise<Resolved> {
    const approval = await this.deps.db.insertApproval(a);
    this.deps.bus.emit({ type: 'approval.requested', approval });
    return new Promise((resolve) => {
      this.waiting.set(approval.id, resolve);
      const deny = () => { this.settle(approval.id, 'denied').catch((err) => console.error('approval:', err)); };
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

/** The SDK callback for one turn. Re-reads the agent each call so an "always allow" earlier in the turn already counts. */
export function createCanUseTool(a: { agent: Agent; conversationId: string; broker: ApprovalBroker; db: Db; questions?: QuestionBroker }): CanUseTool {
  return async (toolName, input, options) => {
    const agent = a.db.getAgent(a.agent.id) ?? a.agent;
    const verdict = decide(agent, toolName, input);
    if (verdict === 'deny') return { behavior: 'deny', message: `${toolName} is disallowed for ${agent.name}.` };
    // AskUserQuestion: the app shows the question card and the turn waits here; the answers go back as the tool's input.
    if (toolName === 'AskUserQuestion' && a.questions) {
      const questions = questionsFromTool(input);
      if (!questions) return { behavior: 'deny', message: 'Ask 1 to 4 questions, each with 2 to 4 options that have a label.' };
      const reply = await a.questions.ask({ conversationId: a.conversationId, agentId: agent.id, questions, signal: options.signal });
      if (!reply) return { behavior: 'deny', message: 'The user stopped this turn before answering.', interrupt: true };
      return { behavior: 'allow', updatedInput: { ...input, ...toolAnswers(questions, reply) } };
    }
    if (verdict === 'allow') return { behavior: 'allow' };

    const status = await a.broker.request({ conversationId: a.conversationId, agentId: agent.id, toolName, input, signal: options.signal });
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
