import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { Codex, type CodexOptions, type Input, type ThreadEvent, type ThreadItem, type ThreadOptions, type TurnOptions } from '@openai/codex-sdk';
import { APP_SERVER, splitAttachments, type MessageBlock, type TokenUsage } from 'shared';
import { parse as parseToml } from 'smol-toml';
import { cliBinary, clipOutput, guardAgentFile } from './cliProcess.ts';
import { memoryPath, readMemory } from './memory.ts';
import { readTeamIndex } from './memoryIndex.ts';
import { buildFirstTurnPrompt, buildPersonaAppend } from './prompt.ts';
import type { RunTurnInput, RunTurnResult } from './runner.ts';
import { CHANNEL_NOTES_FILE, openCodexAppTools } from './codexAppTools.ts';
import { TURN_MCP_TOKEN_ENV, TURN_MCP_TOOL_TIMEOUT_SEC } from './turnMcp.ts';

/** Codex thread ids are stored as `codex:<id>` so a Claude session is never handed to Codex, or the other way round. */
export const CODEX_PREFIX = 'codex:';

/** The slice of the SDK the runner uses, so tests can feed it a scripted event stream. */
export interface CodexThreadLike {
  runStreamed(input: Input, options?: TurnOptions): Promise<{ events: AsyncGenerator<ThreadEvent> }>;
}
export interface CodexLike {
  startThread(options?: ThreadOptions): CodexThreadLike;
  resumeThread(id: string, options?: ThreadOptions): CodexThreadLike;
}
export type CreateCodex = (options: CodexOptions) => CodexLike;

/** The codex binary to run: $CODEX_BIN, else the user's own install on PATH, else the SDK's bundled copy (undefined).
 *  npm puts node_modules/.bin first on PATH, which holds the bundled copy, so those entries are skipped. */
export const codexBinary = (): string | undefined => cliBinary('codex', 'CODEX_BIN');

// Standard USD per million uncached input, cached input, and output tokens.
// https://help.openai.com/en/articles/20001415-chatgpt-rate-card-enterprise-token-based-pricing
const modelRates = new Map<string, readonly [number, number, number]>([
  ['gpt-6.2-astra', [8, 0.4, 40]],
  ['gpt-6.2-sol', [2, 0.1, 10]],
  ['gpt-6.1-sol', [2, 0.1, 10]],
  ['gpt-6.1-terra', [1, 0.05, 5]],
  ['gpt-6-astra', [10, 1, 50]],
  ['gpt-6-sol', [2, 0.2, 10]],
  ['gpt-6-luna', [0.1, 0.01, 0.5]],
  ['gpt-5.6-sol', [5, 0.5, 30]],
  ['gpt-5.6-terra', [2, 0.2, 12]],
  ['gpt-5.6-luna', [0.2, 0.02, 1.2]],
  // Legacy model rates from https://developers.openai.com/api/docs/pricing
  ['gpt-5.5', [5, 0.5, 30]],
  ['gpt-5.4', [2.5, 0.25, 15]],
  ['gpt-5.4-mini', [0.75, 0.075, 4.5]],
  ['gpt-5.3-codex', [1.75, 0.175, 14]],
  ['gpt-5.2', [1.75, 0.175, 14]],
]);

function configuredModel(): string | undefined {
  try {
    const { model } = parseToml(readFileSync(resolve(process.env.CODEX_HOME || resolve(homedir(), '.codex'), 'config.toml'), 'utf8'));
    return typeof model === 'string' ? model : undefined;
  } catch {
    return undefined;
  }
}

function estimateCost(usage: TokenUsage, model: string | undefined): number | undefined {
  const rates = model ? modelRates.get(model) : undefined;
  if (!rates) return undefined;
  const [input, cached, output] = rates;
  const cost = (usage.inputTokens * input + usage.cacheReadTokens * cached + usage.outputTokens * output) / 1_000_000;
  return Number.isFinite(cost) && cost >= 0 ? cost : undefined;
}

/** A worktree's git data lives in the main repo's .git, outside the working folder: the sandbox must allow it for commits.
 *  Only for a folder that is the root of its working tree: a DM's scratch folder inside some other repo (the app's data
 *  folder may sit in one) must not open that repo's .git to the agent. */
export function gitCommonDir(cwd: string): string | null {
  return gitDirs(cwd)?.common ?? null;
}

function gitDirs(cwd: string): { common: string; own: string } | null {
  try {
    const [top, common, own] = execFileSync('git', ['-C', cwd, 'rev-parse', '--show-toplevel', '--git-common-dir', '--absolute-git-dir'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim().split('\n');
    if (!top || !common || !own || realpathSync(top) !== realpathSync(cwd)) return null;
    return { common: isAbsolute(common) ? common : resolve(cwd, common), own };
  } catch { return null; }
}

/** What Codex's sandbox needs to commit: the shared .git, and in a worktree also its own folder under it
 *  (.git/worktrees/<name>, holding index and HEAD), which Codex blocks even when the shared .git is writable. */
export function gitWritableDirs(cwd: string): string[] {
  const dirs = gitDirs(cwd);
  if (!dirs) return [];
  return realpathSync(dirs.own) === realpathSync(dirs.common) ? [dirs.common] : [dirs.common, dirs.own];
}

/** Codex runs commands as `/bin/zsh -lc '<cmd>'`; show the command itself. */
export function cleanCommand(command: string): string {
  const m = /^\/bin\/(?:ba|z)?sh -lc ([\s\S]*)$/.exec(command);
  if (!m) return command;
  const inner = m[1].trim();
  if (/^'[\s\S]*'$/.test(inner)) return inner.slice(1, -1).replace(/'\\''/g, "'");
  if (/^"[\s\S]*"$/.test(inner)) return inner.slice(1, -1).replace(/\\(["\\$`])/g, '$1');
  return inner;
}

const clip = clipOutput;

function mcpResultText(item: Extract<ThreadItem, { type: 'mcp_tool_call' }>): string {
  if (item.error) return item.error.message;
  const parts = item.result?.content ?? [];
  return parts.map((c) => ('text' in c && typeof c.text === 'string' ? c.text : `[${c.type}]`)).join('\n');
}

/** Resuming a thread whose rollout file is gone fails with one of these; the coordinator then starts over. */
const MISSING_THREAD = /no (?:rollout|session|thread|conversation) found|(?:thread|session|rollout).{0,40}not found|could not find (?:the )?(?:thread|session|rollout)/i;

export async function runCodexTurn(input: RunTurnInput, deps: { createCodex: CreateCodex } = { createCodex: (o) => new Codex(o) }): Promise<RunTurnResult> {
  const { agent } = input;
  const pricingModel = agent.model || configuredModel();
  const resumeId = input.sessionId?.startsWith(CODEX_PREFIX) ? input.sessionId.slice(CODEX_PREFIX.length) : null;
  const text = resumeId ? input.prompt : buildFirstTurnPrompt(readMemory(input.memoryDir) || null, input.prompt, readTeamIndex(input.team));
  // Attachment lines stay in the text (they say which message an image belongs to); the images also go in as images.
  const images = splitAttachments(text).images.filter((p) => existsSync(p));
  const inputs: Input = [{ type: 'text', text }, ...images.map((path) => ({ type: 'local_image' as const, path }))];

  const sandbox = agent.admin && agent.inChannel ? 'read-only' : agent.sandbox;
  const writable = sandbox === 'workspace-write';
  const git = writable ? gitWritableDirs(input.cwd) : [];
  const threadOptions: ThreadOptions = {
    workingDirectory: input.cwd,
    skipGitRepoCheck: true,
    sandboxMode: sandbox,
    approvalPolicy: 'never',
    additionalDirectories: [input.memoryDir, ...(input.team ? [input.team.dir] : []), ...git],
    ...(writable ? { networkAccessEnabled: agent.networkAccess } : {}),
    ...(agent.model ? { model: agent.model } : {}),
    // Unset: nothing is passed, so the user's Codex config decides.
    ...(agent.reasoningEffort ? { modelReasoningEffort: agent.reasoningEffort } : {}),
  };
  const restoreAgentFile = guardAgentFile(input.agentDir ?? input.memoryDir, `${agent.name} (Codex)`);

  const blocks: MessageBlock[] = [];
  const opened = new Set<string>(); // item ids whose tool_use is already out
  const push = (block: MessageBlock) => { blocks.push(block); input.onEvent({ type: 'block', block }); };
  const open = (id: string, name: string, toolInput: unknown) => {
    if (opened.has(id)) return;
    opened.add(id);
    push({ type: 'tool_use', id, name, input: toolInput });
  };
  const close = (id: string, content: string, isError: boolean) => push({ type: 'tool_result', toolUseId: id, content: clip(content), isError });

  let sessionId: string | null = resumeId ? `${CODEX_PREFIX}${resumeId}` : null;
  let usage: RunTurnResult['usage'];
  let error: string | null = null;

  const onItem = (phase: 'started' | 'completed', item: ThreadItem) => {
    switch (item.type) {
      case 'agent_message':
        if (phase === 'completed' && item.text.trim()) push({ type: 'text', text: item.text });
        break;
      case 'command_execution':
        open(item.id, 'Bash', { command: cleanCommand(item.command) });
        if (phase === 'completed') close(item.id, item.aggregated_output, item.status === 'failed' || (item.exit_code ?? 0) !== 0);
        break;
      case 'file_change':
        if (phase !== 'completed') break;
        open(item.id, 'Edit', { file_path: item.changes[0]?.path ?? '', changes: item.changes });
        close(item.id, item.changes.map((c) => `${c.kind} ${c.path}`).join('\n'), item.status === 'failed');
        break;
      case 'mcp_tool_call':
        open(item.id, `mcp__${item.server}__${item.tool}`, item.arguments);
        if (phase === 'completed') close(item.id, mcpResultText(item), item.status === 'failed' || !!item.error || Boolean((item.result as { isError?: boolean } | null | undefined)?.isError));
        break;
      case 'web_search':
        open(item.id, 'WebSearch', { query: item.query });
        if (phase === 'completed') close(item.id, '', false);
        break;
      case 'todo_list':
        if (phase !== 'completed') break;
        open(item.id, 'TodoWrite', { todos: item.items });
        close(item.id, item.items.map((t) => `${t.completed ? '[x]' : '[ ]'} ${t.text}`).join('\n'), false);
        break;
      default:
        break; // reasoning and non-fatal error items are not shown
    }
  };

  let appMcp: Awaited<ReturnType<typeof openCodexAppTools>> = null;
  try {
    appMcp = await openCodexAppTools(input);
    const instructions = buildPersonaAppend(agent, memoryPath(input.memoryDir), input.userName, input.team, input.agentDir, input.projectFiles);
    const extraInstructions = appMcp && agent.inChannel && !input.plan
      ? `

You can save short, durable notes in your own memory with mcp__app__remember_note. Read those notes at ${join(input.memoryDir, 'memory', CHANNEL_NOTES_FILE)} when relevant. Never put secrets in them.`
      : '';
    const env = appMcp
      ? { ...Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => typeof entry[1] === 'string')), [TURN_MCP_TOKEN_ENV]: appMcp.token }
      : undefined;
    const codex = deps.createCodex({
      codexPathOverride: codexBinary(),
      config: {
        developer_instructions: instructions + extraInstructions,
        ...(agent.admin ? { features: { multi_agent: false } } : {}),
        ...(appMcp ? { mcp_servers: { [APP_SERVER]: {
          url: appMcp.url, bearer_token_env_var: TURN_MCP_TOKEN_ENV, required: true, tool_timeout_sec: TURN_MCP_TOOL_TIMEOUT_SEC,
          // The private app server owns approval for these calls. Codex keeps its normal policy for all other tools.
          default_tools_approval_mode: 'approve',
        } } } : {}),
      },
      env,
    });
    const thread = resumeId ? codex.resumeThread(resumeId, threadOptions) : codex.startThread(threadOptions);
    const { events } = await thread.runStreamed(inputs, { signal: input.signal });
    for await (const e of events) {
      if (e.type === 'thread.started') sessionId = `${CODEX_PREFIX}${e.thread_id}`;
      else if (e.type === 'item.started') onItem('started', e.item);
      else if (e.type === 'item.completed') onItem('completed', e.item);
      // Codex counts cached tokens inside input_tokens; its per-turn total stands in for the context size (an upper bound).
      else if (e.type === 'turn.completed') {
        usage = {
          inputTokens: Math.max(0, e.usage.input_tokens - e.usage.cached_input_tokens), cacheReadTokens: e.usage.cached_input_tokens,
          cacheWriteTokens: e.usage.cache_write_input_tokens ?? 0, outputTokens: e.usage.output_tokens,
          contextTokens: e.usage.input_tokens + e.usage.output_tokens,
        };
      }
      else if (e.type === 'turn.failed') error = e.error.message;
      else if (e.type === 'error') error = error ?? e.message;
    }
  } catch (err) {
    error = input.signal?.aborted ? 'stopped' : err instanceof Error ? err.message : String(err);
  } finally {
    await appMcp?.close().catch(() => {});
    restoreAgentFile();
  }

  const reply = blocks.filter((b): b is Extract<MessageBlock, { type: 'text' }> => b.type === 'text').map((b) => b.text).join('\n\n');
  const sessionNotFound = !!resumeId && !blocks.length && MISSING_THREAD.test(error ?? '');
  const estimatedCostUsd = usage && estimateCost(usage, pricingModel);
  return { text: reply, blocks, sessionId, costUsd: null, estimatedCostUsd, usage, error, sessionNotFound };
}
