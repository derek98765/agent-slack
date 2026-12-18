import { CODEX_EFFORTS, CODEX_SANDBOXES, type CliEngineInfo, type CliModel, type CodexEffort, type CodexSandbox, type EnginesInfo } from './index.ts';

/** What runs an agent's turns: a Claude Code session, a coding CLI on this Mac (OpenAI Codex, Google's Gemini CLI,
 *  xAI's Grok CLI, Meta's Muse Code), or a HelloMinds Mind (through the minds CLI). */
export type AgentEngine = 'claude' | 'codex' | 'gemini' | 'grok' | 'muse' | 'minds';

export const MUSE_INSTALL = {
  unix: 'curl -fsSL https://dev.meta.ai/install.sh | bash',
  windows: 'irm https://dev.meta.ai/install.ps1 | iex',
};
export const MUSE_MODELS = [
  { id: 'muse-spark-1.3', label: 'Muse Spark 1.3' },
  { id: 'muse-spark-1.2', label: 'Muse Spark 1.2' },
  { id: 'muse-wonder-1.0', label: 'Muse Wonder' },
];

/** The facts about each engine that the server and the UI branch on. Add an engine here, not as `engine === '…'` checks. */
export interface EngineFacts {
  id: AgentEngine;
  /** The name on buttons and pills ("OpenAI Codex"). */
  label: string;
  /** The short name inside sentences ("Codex"). */
  short: string;
  /** Who makes the model, for the avatar badge's tooltip ("Google"). */
  provider: string;
  /** Stored before a session id (`codex:<id>`), so a session is never resumed by the wrong engine. '' for Claude. */
  sessionPrefix: string;
  /** Offered in the agent form's engine switch. A Mind is added from the import tab instead. */
  pickable: boolean;
  /** Not ready for use yet: setup shows "Coming soon" with no install button, and the agent form doesn't offer it. */
  comingSoon?: boolean;
  /** Sends regular tool approval callbacks to the app. Codex app-tool approvals are handled in their own server. */
  approvals: boolean;
  /** Asks the user with a tool and waits in the same turn. The others end the reply with QUESTION blocks. */
  askTool: boolean;
  /** Posts progress updates with the post_update tool (stage 38). The others only get the prompt rule. */
  updateTool: boolean;
  /** Can be a channel's orchestrator (the PM). */
  orchestrate: boolean;
  /** Can be the Assistant. */
  assistant: boolean;
  /** Gets the app's browser and dev-server tools. */
  browserTools: boolean;
  /** Can use the user's real Chrome from here (agent.useChrome). Codex can't: only the ChatGPT app can open its Chrome link. */
  chrome: boolean;
  /** Reports a $ cost per turn. The others bill the user's own plan or key: tokens only. */
  costUsd: boolean;
  /** Has a sandbox setting (agent.sandbox), its guardrail since it never stops to ask. */
  sandbox: boolean;
  /** Has the "network inside the sandbox" switch (agent.networkAccess). */
  networkToggle: boolean;
  /** Has a reasoning effort setting (agent.reasoningEffort). */
  effort: boolean;
  /** Who pays when there is no $ figure ("your ChatGPT plan"), or null when it reports $ (or is a Mind). */
  billing: string | null;
  /** Works in a folder on this Mac (the worktree). A Mind runs on HelloMinds and never touches files here. */
  localFiles: boolean;
  /** How to install it, for the tooltip when it's missing. */
  install: string | null;
  /** Where its model list comes from, for the model field's placeholder. */
  defaultModel: string;
}

export const ENGINES: Record<AgentEngine, EngineFacts> = {
  claude: {
    id: 'claude', label: 'Claude Code', short: 'Claude', provider: 'Anthropic', sessionPrefix: '', pickable: true,
    approvals: true, askTool: true, updateTool: true, orchestrate: true, assistant: true, browserTools: true, chrome: true, costUsd: true, sandbox: false,
    networkToggle: false, effort: false, billing: null, localFiles: true, install: null, defaultModel: 'Default (Claude Code\'s model)',
  },
  codex: {
    id: 'codex', label: 'OpenAI Codex', short: 'Codex', provider: 'OpenAI', sessionPrefix: 'codex:', pickable: true,
    approvals: false, askTool: false, updateTool: false, orchestrate: true, assistant: true, browserTools: false, chrome: false, costUsd: false, sandbox: true,
    networkToggle: true, effort: true, billing: 'your ChatGPT plan', localFiles: true, install: 'brew install codex', defaultModel: 'Default (from ~/.codex/config.toml)',
  },
  gemini: {
    id: 'gemini', label: 'Antigravity', short: 'Antigravity', provider: 'Google', sessionPrefix: 'gemini:', pickable: true,
    approvals: false, askTool: false, updateTool: false, orchestrate: false, assistant: false, browserTools: false, chrome: false, costUsd: false, sandbox: true,
    networkToggle: false, effort: false, billing: 'your Google plan or API key', localFiles: true, install: 'curl -fsSL https://antigravity.google/cli/install.sh | bash', defaultModel: 'Default (auto)',
  },
  grok: {
    id: 'grok', label: 'Grok', short: 'Grok', provider: 'xAI', sessionPrefix: 'grok:', pickable: true,
    approvals: false, askTool: false, updateTool: false, orchestrate: false, assistant: false, browserTools: false, chrome: false, costUsd: false, sandbox: true,
    networkToggle: false, effort: false, billing: 'your xAI plan or API key', localFiles: true, install: 'npm install -g @xai-official/grok', defaultModel: 'Default (from ~/.grok/config.toml)',
  },
  muse: {
    id: 'muse', label: 'Muse Code', short: 'Muse Code', provider: 'Meta', sessionPrefix: 'muse:', pickable: false, comingSoon: true,
    approvals: false, askTool: false, updateTool: false, orchestrate: false, assistant: false, browserTools: false, chrome: false, costUsd: false, sandbox: true,
    networkToggle: false, effort: false, billing: 'your Muse Code plan or Meta API key', localFiles: true, install: MUSE_INSTALL.unix, defaultModel: 'Default (from Muse Code)',
  },
  minds: {
    id: 'minds', label: 'Minds', short: 'Minds', provider: 'HelloMinds', sessionPrefix: 'minds:', pickable: false,
    approvals: false, askTool: false, updateTool: false, orchestrate: false, assistant: false, browserTools: false, chrome: false, costUsd: false, sandbox: false,
    networkToggle: false, effort: false, billing: null, localFiles: false, install: null, defaultModel: 'The Mind\'s own model',
  },
};

/** The Claude models the agent form offers, by alias (the SDK resolves each to the newest of its family). '' = Auto. */
export const CLAUDE_MODELS: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'fable', label: 'Fable' },
  { id: 'opus', label: 'Opus' },
  { id: 'sonnet', label: 'Sonnet' },
  { id: 'haiku', label: 'Haiku' },
];

export const AGENT_ENGINES: readonly AgentEngine[] = Object.keys(ENGINES) as AgentEngine[];

/** The coding CLIs that run on this Mac with a sandbox. */
export const CLI_ENGINES: readonly AgentEngine[] = AGENT_ENGINES.filter((e) => ENGINES[e].sandbox);

/** The facts for an engine name; an unknown name (a hand-edited file) is treated as Claude. */
export const engineFacts = (engine: string | null | undefined): EngineFacts => ENGINES[engine as AgentEngine] ?? ENGINES.claude;

/** Which engine a stored session id belongs to, by its prefix. */
export function sessionEngine(id: string): AgentEngine {
  return AGENT_ENGINES.find((e) => ENGINES[e].sessionPrefix && id.startsWith(ENGINES[e].sessionPrefix)) ?? 'claude';
}

/** Whether this Mac can run an engine now, and why not. Claude always can; Minds and the CLIs as probed (absent = no). */
export function engineStatus(info: EnginesInfo | null | undefined, engine: AgentEngine): { available: boolean; reason: string | null; version: string | null } {
  if (engine === 'claude') return { available: true, reason: null, version: null };
  if (!info) return { available: false, reason: null, version: null };
  const e: Pick<CliEngineInfo, 'available' | 'reason' | 'version'> | undefined = engine === 'minds' ? info.minds : info[engine];
  return e ? { available: e.available, reason: e.reason, version: e.version } : { available: false, reason: `${ENGINES[engine].short} was not checked.`, version: null };
}

/** A coding CLI set to its read-only sandbox: it can't write files, its notes included. */
export const runsReadOnly = (a: { engine: AgentEngine; sandbox: string }): boolean => engineFacts(a.engine).sandbox && a.sandbox === 'read-only';

/** Whether the agent can update its own notes in this app (Tidy memory, remember_note). A Mind keeps its memory on
 *  HelloMinds; a read-only CLI can't write. */
export const keepsNotes = (a: { engine: AgentEngine; sandbox: string }): boolean => engineFacts(a.engine).localFiles && !runsReadOnly(a);

/** The engine a template runs on here: its own when this Mac has it, else Claude (with Claude's default model). */
export function templateEngine(t: { engine: AgentEngine; model: string | null }, info: EnginesInfo | null | undefined): { engine: AgentEngine; model: string | null } {
  return engineStatus(info, t.engine).available ? { engine: t.engine, model: t.model } : { engine: 'claude', model: null };
}

export const CODEX_MODEL_FAMILIES = [
  { id: 'latest-sol', label: 'Latest Sol', family: 'sol' },
  { id: 'latest-astra', label: 'Latest Astra', family: 'astra' },
  { id: 'latest-luna', label: 'Latest Luna', family: 'luna' },
] as const;

/** Resolve a family to the newest stable model in the signed-in Codex catalog. */
export function latestCodexModel(models: readonly CliModel[], alias: string | null): CliModel | undefined {
  const family = CODEX_MODEL_FAMILIES.find((choice) => choice.id === alias)?.family;
  if (!family) return undefined;

  let latest: { model: CliModel; major: number; minor: number } | undefined;
  for (const model of models) {
    const version = /^gpt-(\d+)(?:\.(\d+))?-(sol|astra|luna)$/.exec(model.id);
    if (version?.[3] !== family) continue;
    const major = Number(version[1]);
    const minor = Number(version[2] ?? 0);
    if (!latest || major > latest.major || (major === latest.major && minor > latest.minor)) {
      latest = { model, major, minor };
    }
  }
  return latest?.model;
}

/** The effort levels to offer for a Codex model ('' or null = Auto). A listed model has its own; with Auto, or a model the
 *  CLI doesn't list, the ones every listed model takes; with no list at all, the three that every reasoning model has. */
export function effortOptions(models: readonly CliModel[], model: string | null): typeof CODEX_EFFORTS {
  const lists = models.flatMap((m) => (m.efforts ? [m.efforts] : []));
  const own = (latestCodexModel(models, model) ?? models.find((m) => m.id === model))?.efforts;
  const ok = (id: CodexEffort) => (own ? own.includes(id) : lists.length ? lists.every((l) => l.includes(id)) : ['low', 'medium', 'high'].includes(id));
  return CODEX_EFFORTS.filter((x) => ok(x.id));
}

/** The sandbox choices for a coding CLI, in its own words. Every CLI takes the same three levels (agent.sandbox). */
export function sandboxOptions(engine: AgentEngine): ReadonlyArray<{ id: CodexSandbox; label: string; hint: string }> {
  const hints: Partial<Record<AgentEngine, Record<CodexSandbox, string>>> = {
    gemini: {
      'read-only': 'Plan mode: reads files and answers; changes nothing.',
      'workspace-write': 'Runs any tool, inside the macOS sandbox: it can only write to its working folder, its notes and the repo.',
      'danger-full-access': 'No sandbox and no approvals: can change anything on this Mac.',
    },
    grok: {
      'read-only': 'Reads everything, writes nothing but temp files (Grok\'s read-only sandbox).',
      'workspace-write': 'Runs any tool, inside the macOS sandbox: it can only write to its working folder, its notes and the repo.',
      'danger-full-access': 'No sandbox and no approvals: can change anything on this Mac.',
    },
    muse: {
      'read-only': 'Reads project files without editing them or running shell commands.',
      'workspace-write': 'Writes inside the project using the Muse Code sandbox.',
      'danger-full-access': 'No sandbox or approvals. Muse Code can read and write outside the project.',
    },
  };
  const own = hints[engine];
  return CODEX_SANDBOXES.map((x) => (own ? { ...x, hint: own[x.id] } : x));
}
