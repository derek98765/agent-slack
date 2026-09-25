import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter, isAbsolute, join, resolve } from 'node:path';
import { Codex, type CodexOptions, type Input, type ThreadEvent, type ThreadItem, type ThreadOptions, type TurnOptions } from '@openai/codex-sdk';
import { splitAttachments, type MessageBlock } from 'shared';
import { AGENT_FILE, writtenByApp } from './agents.ts';
import { memoryPath, readMemory } from './memory.ts';
import { readTeamIndex } from './memoryIndex.ts';
import { buildFirstTurnPrompt, buildPersonaAppend } from './prompt.ts';
import type { RunTurnInput, RunTurnResult } from './runner.ts';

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
export function codexBinary(): string | undefined {
  if (process.env.CODEX_BIN) return process.env.CODEX_BIN;
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    if (!dir || dir.includes('node_modules')) continue;
    const p = join(dir, 'codex');
    if (existsSync(p)) return p;
  }
  return undefined;
}

/** A worktree's git data lives in the main repo's .git, outside the working folder: the sandbox must allow it for commits. */
function gitCommonDir(cwd: string): string | null {
  try {
    const out = execFileSync('git', ['-C', cwd, 'rev-parse', '--git-common-dir'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return out ? (isAbsolute(out) ? out : resolve(cwd, out)) : null;
  } catch { return null; }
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

const MAX_OUTPUT = 20_000;
const clip = (s: string) => (s.length > MAX_OUTPUT ? `${s.slice(0, MAX_OUTPUT)}\n… (${s.length - MAX_OUTPUT} more characters)` : s);

function mcpResultText(item: Extract<ThreadItem, { type: 'mcp_tool_call' }>): string {
  if (item.error) return item.error.message;
  const parts = item.result?.content ?? [];
  return parts.map((c) => ('text' in c && typeof c.text === 'string' ? c.text : `[${c.type}]`)).join('\n');
}

/** Resuming a thread whose rollout file is gone fails with one of these; the coordinator then starts over. */
const MISSING_THREAD = /no (?:rollout|session|thread|conversation) found|(?:thread|session|rollout).{0,40}not found|could not find (?:the )?(?:thread|session|rollout)/i;

export async function runCodexTurn(input: RunTurnInput, deps: { createCodex: CreateCodex } = { createCodex: (o) => new Codex(o) }): Promise<RunTurnResult> {
  const { agent } = input;
  const resumeId = input.sessionId?.startsWith(CODEX_PREFIX) ? input.sessionId.slice(CODEX_PREFIX.length) : null;
  const text = resumeId ? input.prompt : buildFirstTurnPrompt(readMemory(input.memoryDir) || null, input.prompt, readTeamIndex(input.team));
  // Attachment lines stay in the text (they say which message an image belongs to); the images also go in as images.
  const images = splitAttachments(text).images.filter((p) => existsSync(p));
  const inputs: Input = [{ type: 'text', text }, ...images.map((path) => ({ type: 'local_image' as const, path }))];

  const writable = agent.sandbox === 'workspace-write';
  const git = writable ? gitCommonDir(input.cwd) : null;
  const threadOptions: ThreadOptions = {
    workingDirectory: input.cwd,
    skipGitRepoCheck: true,
    sandboxMode: agent.sandbox,
    approvalPolicy: 'never',
    additionalDirectories: [input.memoryDir, ...(input.team ? [input.team.dir] : []), ...(git ? [git] : [])],
    ...(writable ? { networkAccessEnabled: agent.networkAccess } : {}),
    ...(agent.model ? { model: agent.model } : {}),
  };
  const codex = deps.createCodex({
    codexPathOverride: codexBinary(),
    config: { developer_instructions: buildPersonaAppend(agent, memoryPath(input.memoryDir), input.userName, input.team) },
  });
  const thread = resumeId ? codex.resumeThread(resumeId, threadOptions) : codex.startThread(threadOptions);

  // Codex has no approval step, so it could rewrite its own AGENT.md (say, to lift its sandbox). Put it back afterwards.
  const agentFile = join(input.memoryDir, AGENT_FILE);
  const before = existsSync(agentFile) ? readFileSync(agentFile, 'utf8') : null;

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
        if (phase === 'completed') close(item.id, mcpResultText(item), item.status === 'failed' || !!item.error);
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

  try {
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
    const after = before !== null && existsSync(agentFile) ? readFileSync(agentFile, 'utf8') : null;
    // A change the app made meanwhile (the user saving the agent) is kept; anything else came from the agent.
    if (before !== null && after !== null && after !== before && !writtenByApp(agentFile, after)) {
      writeFileSync(agentFile, before);
      console.warn(`${agent.name} (Codex) changed its AGENT.md; the change was reverted. Edit agents in the app.`);
    }
  }

  const reply = blocks.filter((b): b is Extract<MessageBlock, { type: 'text' }> => b.type === 'text').map((b) => b.text).join('\n\n');
  const sessionNotFound = !!resumeId && !blocks.length && MISSING_THREAD.test(error ?? '');
  return { text: reply, blocks, sessionId, costUsd: null, usage, error, sessionNotFound };
}
