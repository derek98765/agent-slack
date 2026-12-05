import { existsSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { ENGINES, splitAttachments, type MessageBlock, type TokenUsage } from 'shared';
import { cliBinary, clipOutput, guardAgentFile, runCli, type CliRun } from './cliProcess.ts';
import { gitCommonDir } from './codexRunner.ts';
import { memoryPath, readMemory } from './memory.ts';
import { readTeamIndex } from './memoryIndex.ts';
import { buildFirstTurnPrompt, buildPersonaAppend } from './prompt.ts';
import type { RunTurnInput, RunTurnResult } from './runner.ts';

const PREFIX = ENGINES.gemini.sessionPrefix;

export const geminiBinary = (): string | undefined => cliBinary('gemini', 'GEMINI_BIN');

/** Gemini's model aliases, then the full names its picker offers. */
export const GEMINI_MODELS: { id: string; label: string }[] = [
  { id: 'auto', label: 'auto (picks per request)' }, { id: 'pro', label: 'pro' }, { id: 'flash', label: 'flash' }, { id: 'flash-lite', label: 'flash-lite' },
  { id: 'gemini-3.1-pro', label: 'gemini-3.1-pro' }, { id: 'gemini-3.5-flash', label: 'gemini-3.5-flash' },
  { id: 'gemini-3.5-flash-lite', label: 'gemini-3.5-flash-lite' }, { id: 'gemini-2.5-pro', label: 'gemini-2.5-pro' },
];

/** Gemini's own tool names, shown as the names the chat already knows. */
const TOOL_NAMES: Record<string, string> = {
  run_shell_command: 'Bash', replace: 'Edit', write_file: 'Write', read_file: 'Read', read_many_files: 'Read', grep_search: 'Grep',
  glob: 'Glob', list_directory: 'LS', google_web_search: 'WebSearch', web_fetch: 'WebFetch', write_todos: 'TodoWrite', invoke_agent: 'Task',
};

/** The tool's input in the shape the chat's tool rows read (`file_path`, `path`). */
function toolInput(name: string, raw: Record<string, unknown>, cwd: string): Record<string, unknown> {
  const abs = (p: unknown) => (typeof p === 'string' && p && !isAbsolute(p) ? resolve(cwd, p) : p);
  if (name === 'Read' || name === 'Edit' || name === 'Write') return { ...raw, file_path: abs(raw.file_path ?? raw.absolute_path ?? raw.path) };
  if (name === 'LS') return { ...raw, path: abs(raw.dir_path ?? raw.path) };
  return raw;
}

/** Resuming a session Gemini no longer has (sessions are kept per project folder). */
const MISSING_SESSION = /invalid session identifier|no (?:previous )?sessions? found|session .{0,40}not found/i;

/** The command line for one turn. Exported for tests. */
export function geminiArgs(input: RunTurnInput, text: string, resumeId: string | null, includeDirs: string[]): string[] {
  const { agent } = input;
  // Read-only is Gemini's plan mode. Otherwise every tool runs without asking (headless can't ask), and "Workspace
  // write" adds the macOS sandbox, which only lets it write the working folder and the --include-directories.
  const mode = agent.sandbox === 'read-only' ? ['--approval-mode', 'plan', ...(input.policy?.projectReadOnly ? ['--sandbox'] : [])]
    : agent.sandbox === 'workspace-write' ? ['--approval-mode', 'yolo', '--sandbox'] : ['--approval-mode', 'yolo'];
  return [
    '-p', text, '--output-format', 'stream-json', '--skip-trust', ...mode,
    ...(includeDirs.length ? ['--include-directories', includeDirs.join(',')] : []),
    ...(agent.model ? ['-m', agent.model] : []),
    ...(resumeId ? ['--resume', resumeId] : []),
  ];
}

/** The first message of a session: Gemini has no flag for extra instructions (GEMINI_SYSTEM_MD would replace its whole
 *  system prompt, and a GEMINI.md would land in the user's repo), so the persona opens the conversation. Attached
 *  images are named as `@path`, which Gemini reads in as files. */
export function geminiPrompt(input: RunTurnInput, resumed: boolean): string {
  const body = resumed ? input.prompt : buildFirstTurnPrompt(readMemory(input.memoryDir) || null, input.prompt, readTeamIndex(input.team));
  const images = splitAttachments(input.prompt).images.filter((p) => existsSync(p)).map((p) => `@${p.replace(/ /g, '\\ ')}`);
  const withImages = images.length ? `${body}\n\n${images.join(' ')}` : body;
  if (resumed) return withImages;
  const persona = buildPersonaAppend(input.agent, memoryPath(input.memoryDir), input.userName, input.team, input.agentDir, input.projectFiles);
  return `<instructions from the app: follow them for the whole conversation>\n${persona}\n</instructions>\n\n${withImages}`;
}

export type SpawnGemini = (bin: string, args: string[], opts: { cwd: string; env?: NodeJS.ProcessEnv; signal?: AbortSignal; waitsOn?: RegExp }) => CliRun;

/** What Gemini prints when it would wait on the terminal: a sign-in page, an auth code, a yes/no. */
const TERMINAL_PROMPT = /Do you want to continue\?|\[Y\/n\]|Enter the authorization code|Waiting for auth|Please visit the following URL/i;

export async function runGeminiTurn(input: RunTurnInput, deps: { spawn?: SpawnGemini; bin?: string } = {}): Promise<RunTurnResult> {
  const { agent } = input;
  const resumeId = input.sessionId?.startsWith(PREFIX) ? input.sessionId.slice(PREFIX.length) : null;
  const bin = 'bin' in deps ? deps.bin : geminiBinary();
  if (!bin) return { text: '', blocks: [], sessionId: input.sessionId, costUsd: null, error: `The gemini CLI is not installed (${ENGINES.gemini.install}, or set GEMINI_BIN).` };
  // Its notes, the team notes, the repo's git folder (for commits from a worktree) and the pasted images. The sandbox
  // takes five extra folders at most.
  const git = agent.sandbox === 'workspace-write' ? gitCommonDir(input.cwd) : null;
  const includeDirs = [input.memoryDir, input.team?.dir, git, input.uploadsDir].filter((d): d is string => !!d && existsSync(d)).slice(0, 5);
  const args = geminiArgs(input, geminiPrompt(input, !!resumeId), resumeId, includeDirs);
  const restoreAgentFile = guardAgentFile(input.agentDir ?? input.memoryDir, `${agent.name} (Gemini)`);

  const blocks: MessageBlock[] = [];
  const push = (block: MessageBlock) => { blocks.push(block); input.onEvent({ type: 'block', block }); };
  let pending = '';
  const flush = () => { if (pending.trim()) push({ type: 'text', text: pending.trim() }); pending = ''; };
  const open = new Set<string>();

  let sessionId: string | null = resumeId ? `${PREFIX}${resumeId}` : null;
  let usage: TokenUsage | undefined;
  let error: string | null = null;
  let exit: { code: number | null; stderr: string; prompt?: string } = { code: 0, stderr: '' };

  try {
    const run = (deps.spawn ?? runCli)(bin, args, { cwd: input.cwd, env: { GEMINI_CLI_TRUST_WORKSPACE: 'true', NO_BROWSER: 'true' }, signal: input.signal, waitsOn: TERMINAL_PROMPT });
    for await (const e of run.lines) {
      switch (e.type) {
        case 'init':
          if (typeof e.session_id === 'string') sessionId = `${PREFIX}${e.session_id}`;
          break;
        case 'message':
          if (e.role === 'assistant' && typeof e.content === 'string' && e.content) { pending += e.content; input.onEvent({ type: 'delta', text: e.content }); }
          break;
        case 'tool_use': {
          flush();
          const id = String(e.tool_id);
          if (open.has(id)) break;
          open.add(id);
          const name = TOOL_NAMES[String(e.tool_name)] ?? String(e.tool_name ?? 'tool');
          push({ type: 'tool_use', id, name, input: toolInput(name, (e.parameters ?? {}) as Record<string, unknown>, input.cwd) });
          break;
        }
        case 'tool_result': {
          const failed = e.status === 'error';
          const err = (e.error ?? null) as { message?: string } | null;
          const out = typeof e.output === 'string' ? e.output : '';
          push({ type: 'tool_result', toolUseId: String(e.tool_id), content: clipOutput(failed && err?.message && !out ? err.message : out), isError: failed });
          break;
        }
        case 'error':
          // Warnings go on; an error-severity event is the turn's error unless the result says otherwise.
          if (e.severity !== 'warning') error = typeof e.message === 'string' ? e.message : 'Gemini failed';
          break;
        case 'result': {
          const s = (e.stats ?? null) as Record<string, number> | null;
          // input_tokens is the whole prompt; `cached` is the part read from the cache. The last call isn't reported
          // on its own, so the turn's total stands in for the context size (an upper bound, as for Codex).
          if (s) usage = { inputTokens: Math.max(0, (s.input_tokens ?? 0) - (s.cached ?? 0)), cacheReadTokens: s.cached ?? 0, cacheWriteTokens: 0, outputTokens: s.output_tokens ?? 0, contextTokens: (s.input_tokens ?? 0) + (s.output_tokens ?? 0) };
          if (e.status === 'error') error = ((e.error ?? {}) as { message?: string }).message ?? error ?? 'Gemini failed';
          break;
        }
        default:
          break; // the echoed user message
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
  else if (exit.prompt) error = `Gemini stopped to ask in the terminal ("${exit.prompt}"), which an agent can't answer. Run \`gemini\` in a terminal once and finish signing in.`;
  else if (!error && exit.code !== 0) {
    const lines = exit.stderr.split('\n').map((l) => l.trim()).filter(Boolean);
    error = (lines.find((l) => /error/i.test(l) && !/^at /.test(l)) ?? lines.pop() ?? `gemini exited with code ${exit.code}`).replace(/^Error authenticating: \w*Error: /, 'Gemini could not sign in: ');
  }
  // A Workspace or enterprise Google login needs its Cloud project, or Gemini treats it as the retired free tier.
  if (error && /IneligibleTier|no longer supported for Gemini Code Assist/i.test(error) && !process.env.GOOGLE_CLOUD_PROJECT) {
    error += ' Set GOOGLE_CLOUD_PROJECT to your Gemini Code Assist project (in the app\'s .env or your shell), or use GEMINI_API_KEY.';
  }
  const reply = blocks.filter((b): b is Extract<MessageBlock, { type: 'text' }> => b.type === 'text').map((b) => b.text).join('\n\n');
  const sessionNotFound = !!resumeId && !blocks.length && MISSING_SESSION.test(`${error ?? ''}\n${exit.stderr}`);
  return { text: reply, blocks, sessionId, costUsd: null, usage, error, sessionNotFound };
}
