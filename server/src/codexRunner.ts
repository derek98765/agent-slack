import { execFileSync } from 'node:child_process';
import { closeSync, existsSync, fstatSync, openSync, readdirSync, readFileSync, readSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { zstdDecompressSync } from 'node:zlib';
import { isAbsolute, join, resolve } from 'node:path';
import { Codex, type CodexOptions, type Input, type ThreadEvent, type ThreadItem, type ThreadOptions, type TurnOptions } from '@openai/codex-sdk';
import { APP_SERVER, CODEX_MODEL_FAMILIES, latestCodexModel, splitAttachments, type MessageBlock, type TokenUsage } from 'shared';
import { parse as parseToml } from 'smol-toml';
import { codexModels } from './codexModels.ts';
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

/** Token counts as Codex logs them. `input` includes the cached part. */
interface Counts { input: number; cached: number; cacheWrite: number; output: number }
/** The newest `token_count` in a thread's log: its running total, and what its last model call alone used. */
export interface LoggedUsage { total: Counts; last: Counts }

const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);
function counts(raw: unknown): Counts | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  return { input: count(r.input_tokens), cached: count(r.cached_input_tokens), cacheWrite: count(r.cache_write_input_tokens), output: count(r.output_tokens) };
}

/** Codex keeps one log per thread at <home>/sessions/YYYY/MM/DD/rollout-<time>-<thread id>.jsonl, and compresses old ones
 *  to .jsonl.zst. Newest day first; a plain .jsonl wins over a .zst of the same thread. */
export function findThreadLog(threadId: string): string | null {
  try {
    const root = resolve(process.env.CODEX_HOME || resolve(homedir(), '.codex'), 'sessions');
    const newestFirst = (dir: string) => readdirSync(dir).sort().reverse();
    for (const y of newestFirst(root)) for (const m of newestFirst(join(root, y))) for (const d of newestFirst(join(root, y, m))) {
      const files = newestFirst(join(root, y, m, d));
      const file = files.find((f) => f.endsWith(`-${threadId}.jsonl`)) ?? files.find((f) => f.endsWith(`-${threadId}.jsonl.zst`));
      if (file) return join(root, y, m, d, file);
    }
  } catch { /* no sessions folder */ }
  return null;
}

/** The last readable `token_count` in these log lines. A half-written line is skipped. */
function usageFromLines(lines: string[]): LoggedUsage | null {
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].includes('"token_count"')) continue;
    try {
      const info = (JSON.parse(lines[i]) as { payload?: { type?: string; info?: { total_token_usage?: unknown; last_token_usage?: unknown } } }).payload;
      const total = info?.type === 'token_count' ? counts(info.info?.total_token_usage) : null;
      const last = counts(info?.info?.last_token_usage);
      if (total && last) return { total, last };
    } catch { /* a half-written line */ }
  }
  return null;
}

/** The newest `token_count` event of a log, read from the end only (logs get big). A half-written last line is skipped. */
export function readLoggedUsage(file: string): LoggedUsage | null {
  try {
    // A compressed log can't be read from the end: unpack it whole (it no longer changes) and scan the text from the end.
    if (file.endsWith('.zst')) return usageFromLines(zstdDecompressSync(readFileSync(file)).toString('utf8').split('\n'));
    const fd = openSync(file, 'r');
    try {
      const size = fstatSync(fd).size;
      for (const chunk of [128 * 1024, 2 * 1024 * 1024, 16 * 1024 * 1024]) {
        const start = Math.max(0, size - chunk);
        const buf = Buffer.alloc(size - start);
        readSync(fd, buf, 0, buf.length, start);
        const lines = buf.toString('utf8').split('\n');
        if (start > 0) lines.shift(); // starts mid-line
        const found = usageFromLines(lines);
        if (found) return found;
        if (start === 0) break;
      }
    } finally { closeSync(fd); }
  } catch { /* missing or unreadable */ }
  return null;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** What this turn used. The SDK's `turn.completed` carries the thread's running total over every turn and model call, so a
 *  resumed turn is the log's total now minus its total before the turn, and the context is the last model call alone.
 *  Without a readable log nothing is known for a resumed turn (zeros, no cost) and the context is 0, so no summary starts. */
async function settleUsage(sdk: Counts, threadId: string | null, before: LoggedUsage | null | undefined, waitMs: number): Promise<{ usage: TokenUsage; known: boolean }> {
  const make = (c: Counts, context: number): TokenUsage => ({
    inputTokens: Math.max(0, c.input - c.cached), cacheReadTokens: c.cached, cacheWriteTokens: c.cacheWrite, outputTokens: c.output, contextTokens: context,
  });
  const fresh = before === undefined; // a new thread: its total is this turn
  const zero: Counts = { input: 0, cached: 0, cacheWrite: 0, output: 0 };
  const unknown = { usage: make(fresh ? sdk : zero, 0), known: fresh };
  try {
    const file = threadId ? findThreadLog(threadId) : null;
    if (!file) return unknown;
    const base = before ?? { total: zero, last: zero };
    for (let attempt = 0; attempt < 6; attempt++) {
      const now = readLoggedUsage(file);
      if (now) {
        const diff = (k: keyof Counts) => Math.max(0, now.total[k] - base.total[k]);
        const matches = (c: Counts) => c.input === sdk.input && c.output === sdk.output;
        // The log has caught up when the SDK's numbers are its total (or, in an SDK that reports per turn, this turn's share).
        if (matches(now.total) || matches({ input: diff('input'), cached: 0, cacheWrite: 0, output: diff('output') })) {
          // A resumed thread whose log could not be read before the turn: the context is known, this turn's own tokens are not.
          const turn: Counts = before === null ? zero : { input: diff('input'), cached: diff('cached'), cacheWrite: diff('cacheWrite'), output: diff('output') };
          return { usage: make(turn, now.last.input + now.last.output), known: before !== null };
        }
      }
      if (attempt < 5) await sleep(waitMs);
    }
  } catch { /* fall through */ }
  return unknown;
}

/** Resuming a thread whose rollout file is gone fails with one of these; the coordinator then starts over. */
const MISSING_THREAD = /no (?:rollout|session|thread|conversation) found|(?:thread|session|rollout).{0,40}not found|could not find (?:the )?(?:thread|session|rollout)/i;

export async function runCodexTurn(input: RunTurnInput, deps: { createCodex: CreateCodex; logWaitMs?: number } = { createCodex: (o) => new Codex(o) }): Promise<RunTurnResult> {
  const { agent } = input;
  const family = CODEX_MODEL_FAMILIES.find((choice) => choice.id === agent.model);
  const latest = family && latestCodexModel(codexModels(), family.id);
  if (family && !latest) {
    return {
      text: '', blocks: [], sessionId: input.sessionId, costUsd: null,
      error: `The Codex model list has no model for ${family.label}. Refresh the Codex model list or choose another model.`,
    };
  }
  const model = latest?.id ?? agent.model;
  const effort = agent.reasoningEffort;
  const pricingModel = model || configuredModel();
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
    ...(model ? { model } : {}),
    // Unset: nothing is passed, so the user's Codex config decides.
    ...(effort && (!latest?.efforts || latest.efforts.includes(effort)) ? { modelReasoningEffort: effort } : {}),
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
  let usageKnown = false;
  let sdkTotal: Counts | undefined;
  let before: LoggedUsage | null | undefined;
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
    // Where the thread's token total stood before this turn (undefined: a new thread, null: not readable).
    if (resumeId) { const file = findThreadLog(resumeId); before = (file && readLoggedUsage(file)) || null; }
    const thread = resumeId ? codex.resumeThread(resumeId, threadOptions) : codex.startThread(threadOptions);
    const { events } = await thread.runStreamed(inputs, { signal: input.signal });
    for await (const e of events) {
      if (e.type === 'thread.started') sessionId = `${CODEX_PREFIX}${e.thread_id}`;
      else if (e.type === 'item.started') onItem('started', e.item);
      else if (e.type === 'item.completed') onItem('completed', e.item);
      // Codex counts cached tokens inside input_tokens. These are the thread's running total, not this turn's: settled below.
      else if (e.type === 'turn.completed') {
        sdkTotal = { input: e.usage.input_tokens, cached: e.usage.cached_input_tokens, cacheWrite: e.usage.cache_write_input_tokens ?? 0, output: e.usage.output_tokens };
      }
      else if (e.type === 'turn.failed') error = e.error.message;
      else if (e.type === 'error') error = error ?? e.message;
    }
    if (sdkTotal) ({ usage, known: usageKnown } = await settleUsage(sdkTotal, sessionId?.slice(CODEX_PREFIX.length) ?? null, before, deps.logWaitMs ?? 150));
  } catch (err) {
    error = input.signal?.aborted ? 'stopped' : err instanceof Error ? err.message : String(err);
  } finally {
    await appMcp?.close().catch(() => {});
    restoreAgentFile();
  }

  const reply = blocks.filter((b): b is Extract<MessageBlock, { type: 'text' }> => b.type === 'text').map((b) => b.text).join('\n\n');
  const sessionNotFound = !!resumeId && !blocks.length && MISSING_THREAD.test(error ?? '');
  const estimatedCostUsd = usage && usageKnown ? estimateCost(usage, pricingModel) : undefined;
  return { text: reply, blocks, sessionId, costUsd: null, estimatedCostUsd, usage, error, sessionNotFound };
}
