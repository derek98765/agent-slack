import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { extname, isAbsolute, join, resolve } from 'node:path';
import { ENGINES, splitAttachments, type MessageBlock, type TokenUsage } from 'shared';
import { cliBinary, clipOutput, guardAgentFile, runCli, type CliRun } from './cliProcess.ts';
import { gitCommonDir } from './codexRunner.ts';
import { memoryPath, readMemory } from './memory.ts';
import { readTeamIndex } from './memoryIndex.ts';
import { buildFirstTurnPrompt, buildPersonaAppend } from './prompt.ts';
import type { RunTurnInput, RunTurnResult } from './runner.ts';

const PREFIX = ENGINES.grok.sessionPrefix;

export const grokBinary = (): string | undefined => cliBinary('grok', 'GROK_BIN');
/** Where Grok keeps its login, sessions and settings. */
export const grokHome = () => process.env.GROK_HOME ?? join(homedir(), '.grok');

/** The sandbox profile the app keeps in Grok's sandbox.toml for "Workspace write". Grok's own `workspace` profile only
 *  lets the agent write its working folder, so commits (the repo's .git is outside a worktree) and notes would fail. */
export const GROK_PROFILE = 'agent-slack';
const BEGIN = '# agent-slack: begin (written by the Agent Chat app; edit agents in the app)';
const END = '# agent-slack: end';

/** Makes sure the app's profile in `<home>/sandbox.toml` lets the agent write these folders too (added to what is
 *  there, so turns in other workspaces keep theirs). Only the app's own marked block is touched. */
export function ensureGrokProfile(paths: string[], home = grokHome()): void {
  const file = join(home, 'sandbox.toml');
  const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const start = text.indexOf(BEGIN);
  const stop = start >= 0 ? text.indexOf(END, start) : -1;
  const block = start >= 0 && stop > start ? text.slice(start, stop) : '';
  const have = [...block.matchAll(/^\s*"((?:[^"\\]|\\.)*)",?$/gm)].map((m) => JSON.parse(`"${m[1]}"`) as string);
  const all = [...new Set([...have, ...paths.map((p) => resolve(p))])].sort();
  if (block && paths.every((p) => have.includes(resolve(p)))) return;
  const next = [BEGIN, `[profiles.${GROK_PROFILE}]`, `extends = "workspace"`, `read_write = [`, ...all.map((p) => `  ${JSON.stringify(p)},`), `]`, END].join('\n');
  const out = block ? `${text.slice(0, start)}${next}${text.slice(stop + END.length)}` : `${text}${text && !text.endsWith('\n') ? '\n' : ''}${text ? '\n' : ''}${next}\n`;
  mkdirSync(home, { recursive: true });
  writeFileSync(file, out);
}

/** Grok's own tool names, shown as the names the chat already knows. */
const TOOL_NAMES: Record<string, string> = {
  run_terminal_command: 'Bash', search_replace: 'Edit', write: 'Write', read_file: 'Read', grep: 'Grep', list_dir: 'LS',
  web_search: 'WebSearch', web_fetch: 'WebFetch', todo_write: 'TodoWrite', spawn_subagent: 'Task',
};

/** The tool's input in the shape the chat's tool rows read (`file_path`, `command`, `path`). */
function toolInput(name: string, raw: Record<string, unknown>, cwd: string): Record<string, unknown> {
  const abs = (p: unknown) => (typeof p === 'string' && p && !isAbsolute(p) ? resolve(cwd, p) : p);
  if (name === 'Read') return { ...raw, file_path: abs(raw.target_file ?? raw.file_path ?? raw.path) };
  if (name === 'Edit' || name === 'Write') return { ...raw, file_path: abs(raw.file_path ?? raw.target_file ?? raw.path) };
  if (name === 'LS') return { ...raw, path: abs(raw.target_directory ?? raw.path) };
  return raw;
}

type Content = Array<{ type?: string; content?: { type?: string; text?: string }; path?: string }>;

/** A tool call's output: its text content, a note per edited file, or what the raw output holds. */
function toolOutput(content: Content, raw: Record<string, unknown> | null): string {
  const parts = content.map((c) => (c.type === 'diff' ? `edited ${c.path ?? ''}` : c.content?.text ?? '')).filter(Boolean);
  if (parts.length) return parts.join('\n');
  const inner = raw?.Content as { content?: unknown } | undefined;
  if (typeof inner?.content === 'string') return inner.content;
  return typeof raw?.output_for_prompt === 'string' ? raw.output_for_prompt : '';
}

/** Terminal colour codes (from `ls`, test runners) would show as junk in the chat. */
// eslint-disable-next-line no-control-regex
const stripAnsi = (s: string) => s.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, '');

/** Resuming a session Grok no longer has: it looks locally, then on xAI's side, and fails with a 404. */
const MISSING_SESSION = /not found locally|failed to restore session|session get failed: 404|no session (?:found|with)/i;

const MIME: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };
/** Images go in the command line (`--prompt-json`); past this many base64 bytes the rest stay as file paths it can read. */
const IMAGE_BUDGET = 600_000;

/** The command line for one turn. Exported for tests. */
export function grokArgs(input: RunTurnInput, text: string, resumeId: string | null, persona: string): string[] {
  const { agent } = input;
  const images: { type: 'image'; mimeType: string; data: string }[] = [];
  let budget = IMAGE_BUDGET;
  for (const path of splitAttachments(text).images) {
    const mimeType = MIME[extname(path).toLowerCase()];
    if (!mimeType || !existsSync(path)) continue;
    const data = readFileSync(path).toString('base64');
    if (data.length > budget) continue;
    budget -= data.length;
    images.push({ type: 'image', mimeType, data });
  }
  const sandbox = agent.sandbox === 'read-only' ? ['--sandbox', 'read-only']
    : agent.sandbox === 'workspace-write' ? ['--sandbox', GROK_PROFILE] : [];
  return [
    // Attachment lines stay in the text (they say which message an image belongs to); the images also go in as images.
    ...(images.length ? ['--prompt-json', JSON.stringify([{ type: 'text', text }, ...images])] : ['-p', text]),
    '--output-format', 'streaming-json', '--cwd', input.cwd, '--no-auto-update',
    // Hands-off: the sandbox is the guardrail. Its own question tool and plan mode would wait for a terminal.
    '--always-approve', '--disallowed-tools', 'ask_user_question,enter_plan_mode,exit_plan_mode',
    ...sandbox,
    '--rules', persona,
    ...(agent.model ? ['-m', agent.model] : []),
    ...(resumeId ? ['--resume', resumeId] : []),
  ];
}

export type SpawnGrok = (bin: string, args: string[], opts: { cwd: string; signal?: AbortSignal }) => CliRun;

export async function runGrokTurn(input: RunTurnInput, deps: { spawn?: SpawnGrok; bin?: string; home?: string } = {}): Promise<RunTurnResult> {
  const { agent } = input;
  const resumeId = input.sessionId?.startsWith(PREFIX) ? input.sessionId.slice(PREFIX.length) : null;
  const text = resumeId ? input.prompt : buildFirstTurnPrompt(readMemory(input.memoryDir) || null, input.prompt, readTeamIndex(input.team));
  const bin = 'bin' in deps ? deps.bin : grokBinary();
  if (!bin) return { text: '', blocks: [], sessionId: input.sessionId, costUsd: null, error: `The grok CLI is not installed (${ENGINES.grok.install}, or set GROK_BIN).` };
  if (agent.sandbox === 'workspace-write') {
    const git = gitCommonDir(input.cwd);
    ensureGrokProfile([input.memoryDir, ...(input.team ? [input.team.dir] : []), ...(git ? [git] : [])], deps.home);
  }
  const persona = buildPersonaAppend(agent, memoryPath(input.memoryDir), input.userName, input.team, input.agentDir, input.projectFiles);
  const args = grokArgs(input, text, resumeId, persona);
  const restoreAgentFile = guardAgentFile(input.agentDir ?? input.memoryDir, `${agent.name} (Grok)`);

  const blocks: MessageBlock[] = [];
  const push = (block: MessageBlock) => { blocks.push(block); input.onEvent({ type: 'block', block }); };
  // Text arrives in small pieces: streamed live, and kept as one block once something else (a tool call) starts.
  let pending = '';
  const flush = () => { if (pending.trim()) push({ type: 'text', text: pending.trim() }); pending = ''; };
  const calls = new Map<string, { name: string; content: Content; raw: Record<string, unknown> | null; closed: boolean }>();

  let sessionId: string | null = resumeId ? `${PREFIX}${resumeId}` : null;
  let usage: TokenUsage | undefined;
  let lastCall = 0; // the last model response's full prompt plus its output: the context size
  let error: string | null = null;
  let exit: { code: number | null; stderr: string } = { code: 0, stderr: '' };

  try {
    const run = (deps.spawn ?? runCli)(bin, args, { cwd: input.cwd, signal: input.signal });
    for await (const e of run.lines) {
      switch (e.type) {
        case 'text':
          if (typeof e.data === 'string' && e.data) { pending += e.data; input.onEvent({ type: 'delta', text: e.data }); }
          break;
        case 'tool_call': {
          flush();
          const id = String(e.toolCallId);
          const name = TOOL_NAMES[String(e.toolName)] ?? String(e.toolName ?? e.title ?? 'tool');
          if (calls.has(id)) break;
          calls.set(id, { name, content: [], raw: null, closed: false });
          push({ type: 'tool_use', id, name, input: toolInput(name, (e.rawInput ?? {}) as Record<string, unknown>, input.cwd) });
          break;
        }
        case 'tool_call_update': {
          const call = calls.get(String(e.toolCallId));
          if (!call || call.closed) break;
          if (Array.isArray(e.content) && e.content.length) call.content = e.content as Content;
          if (e.rawOutput && typeof e.rawOutput === 'object') call.raw = e.rawOutput as Record<string, unknown>;
          if (e.status !== 'completed' && e.status !== 'failed') break;
          call.closed = true;
          const exitCode = typeof call.raw?.exit_code === 'number' ? call.raw.exit_code : 0;
          push({ type: 'tool_result', toolUseId: String(e.toolCallId), content: clipOutput(stripAnsi(toolOutput(call.content, call.raw))), isError: e.status === 'failed' || exitCode !== 0 });
          break;
        }
        case 'usage': {
          const u = (e.usage ?? {}) as Record<string, number>;
          lastCall = (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.output_tokens ?? 0);
          break;
        }
        case 'end': {
          if (typeof e.sessionId === 'string') sessionId = `${PREFIX}${e.sessionId}`;
          const u = (e.usage ?? null) as Record<string, number> | null;
          // Grok's headless figures: input_tokens is the uncached part only.
          if (u) usage = { inputTokens: u.input_tokens ?? 0, cacheReadTokens: u.cache_read_input_tokens ?? 0, cacheWriteTokens: u.cache_creation_input_tokens ?? 0, outputTokens: u.output_tokens ?? 0, contextTokens: lastCall };
          if (e.stopReason && e.stopReason !== 'end_turn' && e.stopReason !== 'cancelled') error = `Grok stopped: ${String(e.stopReason)}`;
          break;
        }
        case 'error':
          error = typeof e.message === 'string' ? e.message : 'Grok failed';
          break;
        default:
          break; // thoughts, plans, command lists
      }
    }
    exit = await run.exit;
  } catch (err) {
    error = err instanceof Error ? err.message : String(err);
  } finally {
    restoreAgentFile();
  }
  flush();

  if (input.signal?.aborted) error = 'stopped';
  else if (!error && exit.code !== 0) error = exit.stderr.split('\n').filter((l) => /error/i.test(l)).pop()?.replace(/^Error:\s*/, '') || exit.stderr || `grok exited with code ${exit.code}`;
  const reply = blocks.filter((b): b is Extract<MessageBlock, { type: 'text' }> => b.type === 'text').map((b) => b.text).join('\n\n');
  const sessionNotFound = !!resumeId && !blocks.length && MISSING_SESSION.test(`${error ?? ''}\n${exit.stderr}`);
  return { text: reply, blocks, sessionId, costUsd: null, usage, error, sessionNotFound };
}
