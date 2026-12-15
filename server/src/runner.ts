import { query as sdkQuery, type CanUseTool, type McpSdkServerConfigWithInstance, type SdkMcpToolDefinition, type Options, type SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import { randomUUID } from 'node:crypto';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP_SERVER, ENGINES, POST_UPDATE_TOOL, UPDATES_SERVER, type Agent, type MessageBlock, type TokenUsage } from 'shared';
import { memoryPath, readMemory } from './memory.ts';
import { skillReadDirs } from './skills.ts';
import { createNotesReleaseHook, createPolicyHook, createSkillShellUpdateHook, type NotesScope, type TurnPolicy } from './permissions.ts';
import { notesLock } from './notesLock.ts';
import { buildFirstTurnPrompt, buildPersonaAppend, type RunAgent, type TeamMemoryRef } from './prompt.ts';
import { readTeamIndex } from './memoryIndex.ts';
import { saveToolImage } from './images.ts';
import { BROWSER_SERVER, type AgentTools } from './browserTool.ts';
import { createUpdateServer, type ProgressUpdate } from './updateTool.ts';
import type { AuthorizeAppTool } from './codexAppTools.ts';

export { memoryPath };

export type QueryFn = typeof sdkQuery;

const APP_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
/** This app's own instructions. Worktrees sit inside the app's data folder, and Claude Code reads the CLAUDE.md of every
 *  folder above the one it runs in, so agents on other projects would follow these too. */
export const APP_INSTRUCTIONS = ['CLAUDE.md', 'CLAUDE.local.md', join('.claude', 'CLAUDE.md'), join('.claude', 'rules', '**')].map((f) => join(APP_ROOT, f));
/** True in the app's data folder (worktrees, the fallback workspace); not when the agent works on the app's own checkout. */
const isAppFolder = (cwd: string) => resolve(cwd).startsWith(join(APP_ROOT, 'data') + sep);

export type RunnerEvent = { type: 'delta'; text: string } | { type: 'block'; block: MessageBlock };

export interface RunTurnInput {
  agent: RunAgent;
  /** The conversation the turn is for (Minds agents name their Minds conversation after it). */
  conversationId?: string;
  /** Where the agent runs: a workspace worktree, a plain folder, or a DM's override folder (see workspaces.ts). */
  cwd: string;
  prompt: string;
  sessionId: string | null;
  /** The user's display name: agents are told it and asked to address them as @Name. */
  userName: string;
  memoryDir: string;
  /** The agent's own folder, with its AGENT.md. Omitted = memoryDir; they differ for a linked agent (stage 41). */
  agentDir?: string;
  /** Project instructions that only the repo's main folder has (missingProjectFiles): the agent is told to read them. */
  projectFiles?: string[];
  /** The workspace's shared team notes, when the turn runs in a workspace. */
  team?: TeamMemoryRef | null;
  /** Where pasted images are saved; the agent may read them. */
  uploadsDir?: string;
  /** Where images from tool results (browser screenshots) are saved so the chat can show them. */
  toolImagesDir?: string;
  /** The in-app browser and dev server tools (Claude only). Omitted in tests and the smoke script. */
  tools?: AgentTools;
  /** The app tools (appTool.ts): the admin only. */
  appServer?: McpSdkServerConfigWithInstance;
  /** The same app tools and server-side policy, restricted to this Codex admin turn. */
  appToolDefinitions?: SdkMcpToolDefinition<any>[];
  authorizeAppTool?: AuthorizeAppTool;
  signal?: AbortSignal;
  /** No tools this turn (a summary): the post_update tool is left out too. */
  noTools?: boolean;
  /** The permission policy for this turn. Omitted = allow everything (tests, smoke). */
  canUseTool?: CanUseTool;
  /** Plan mode (stage 40): Claude runs read-only in the SDK's plan mode and presents its plan with ExitPlanMode. The
   *  other engines get a read-only sandbox and write a PLAN block (see turns.ts). */
  plan?: boolean;
  /** The turn's extra rules (edits after a plan is approved, plan-file-only writes), shared with canUseTool. */
  policy?: TurnPolicy;
  onEvent: (e: RunnerEvent) => void;
}

export interface RunTurnResult {
  text: string;
  blocks: MessageBlock[];
  sessionId: string | null;
  /** Claude: the session's running total in USD. Codex (billed to a ChatGPT plan): null. */
  costUsd: number | null;
  /** Price estimate for this turn, used only in the chat display. */
  estimatedCostUsd?: number;
  /** Tokens used this turn, when the engine reports them. */
  usage?: TokenUsage;
  /** Set by the coordinator: what this turn alone cost (a resumed Claude session reports a running total). */
  turnCostUsd?: number | null;
  /** Set by the coordinator: the user stopped this turn (its partial reply is still stored). */
  stopped?: boolean;
  /** The stored session could not be resumed: the coordinator starts a fresh one and re-sends history. */
  sessionNotFound?: boolean;
  /** Claude ended the turn with an API error (the usage limit, say) that the CLI wrote out as the reply: `text` is that
   *  message, shown in the chat as it is, and not something the agent said. */
  apiError?: string;
  error: string | null;
}

/** A tool result's text, plus any images in it (a browser screenshot) saved under `imagesDir`. Without a folder the
 *  images are dropped, as before. */
export function readToolContent(content: unknown, imagesDir?: string): { text: string; images: string[] } {
  if (typeof content === 'string') return { text: content, images: [] };
  if (!Array.isArray(content)) return { text: content == null ? '' : JSON.stringify(content), images: [] };
  const texts: string[] = [];
  const images: string[] = [];
  for (const c of content as Array<Record<string, unknown>>) {
    if (!c || typeof c !== 'object') continue;
    if ('text' in c) { const t = String(c.text); if (t) texts.push(t); continue; }
    if (c.type !== 'image' || !imagesDir) continue;
    // The API's shape ({ source: { media_type, data } }) or MCP's ({ mimeType, data }).
    const src = (c.source ?? c) as Record<string, unknown>;
    const type = String(src.media_type ?? src.mimeType ?? '');
    const path = typeof src.data === 'string' ? saveToolImage(imagesDir, src.data, type) : null;
    if (path) images.push(path);
  }
  return { text: texts.join('\n'), images };
}

/** `turnKey`: this turn's holder prefix in the notes lock; runTurn releases whatever it still holds when the turn ends. */
export function buildOptions(input: RunTurnInput, postUpdate: (update: ProgressUpdate) => void = () => {}, turnKey: string = randomUUID()): Options {
  const { agent } = input;
  // One agent's turns in several channels (stage 49 lanes), and a project's turns, write their notes one at a time.
  const notes: NotesScope = { lock: notesLock, dirs: [input.memoryDir, ...(input.team ? [input.team.dir] : [])], turnKey, cwd: input.cwd };
  const updatesEnabled = ENGINES[agent.engine].updateTool && !input.noTools;
  let firstUpdatePosted = false;
  const hasFirstUpdate = () => firstUpdatePosted;
  const abortController = new AbortController();
  input.signal?.addEventListener('abort', () => abortController.abort(), { once: true });
  const options: Options = {
    cwd: input.cwd,
    // The skill folders too (the whole bundle for a bundled one), so reading a SKILL.md never stops for approval.
    additionalDirectories: [input.memoryDir, ...skillReadDirs(agent.skills ?? []), ...(input.team ? [input.team.dir] : []), ...(input.uploadsDir ? [input.uploadsDir] : [])],
    systemPrompt: { type: 'preset', preset: 'claude_code', append: buildPersonaAppend(agent, memoryPath(input.memoryDir), input.userName, input.team, input.agentDir, input.projectFiles) },
    includePartialMessages: true,
    permissionMode: input.plan ? 'plan' : 'default',
    disallowedTools: agent.disallowedTools,
    canUseTool: input.canUseTool ?? (async () => ({ behavior: 'allow' as const })),
    hooks: {
      PreToolUse: [createPolicyHook(agent, input.policy, updatesEnabled ? hasFirstUpdate : undefined, notes)],
      PostToolUse: [createNotesReleaseHook(notes)],
      PostToolUseFailure: [createNotesReleaseHook(notes)],
      ...(updatesEnabled || input.policy?.projectReadOnly
        ? { PreSkillShellCommand: [createSkillShellUpdateHook(hasFirstUpdate, !!input.policy?.projectReadOnly)] }
        : {}),
    },
    abortController,
    settings: {
      // What the user's own Claude Code sessions noted about the project is theirs: agents share team memory instead.
      autoMemoryEnabled: false,
      ...(isAppFolder(input.cwd) ? { claudeMdExcludes: APP_INSTRUCTIONS } : {}),
    },
  };
  // The user's real Chrome, through its Claude extension (the CLI's --chrome).
  if (agent.useChrome && ENGINES[agent.engine].chrome && !input.noTools) options.extraArgs = { chrome: null };
  // Rules the user answered "Always allow" to: the SDK skips the callback for these entirely.
  if (agent.alwaysAllow.length) options.allowedTools = agent.alwaysAllow;
  if (agent.model) options.model = agent.model;
  if (agent.maxBudgetUsd != null) options.maxBudgetUsd = agent.maxBudgetUsd;
  if (input.sessionId) options.resume = input.sessionId;
  if (input.tools) options.mcpServers = { [BROWSER_SERVER]: input.tools.server };
  if (input.appServer) options.mcpServers = { ...options.mcpServers, [APP_SERVER]: input.appServer };
  if (updatesEnabled) {
    const updates = createUpdateServer((update) => {
      if (!firstUpdatePosted && update.kind === 'done') return false;
      postUpdate(update);
      firstUpdatePosted = true;
      return true;
    }, agent.language);
    options.mcpServers = { ...options.mcpServers, [UPDATES_SERVER]: updates };
  }
  return options;
}

export async function runTurn(input: RunTurnInput, deps: { query: QueryFn } = { query: sdkQuery }): Promise<RunTurnResult> {
  const prompt = input.sessionId ? input.prompt : buildFirstTurnPrompt(readMemory(input.memoryDir) || null, input.prompt, readTeamIndex(input.team));
  const blocks: MessageBlock[] = [];
  let sessionId: string | null = input.sessionId;
  let costUsd = 0;
  let error: string | null = null;

  // The MCP handler publishes update blocks. Hide its tool call and result from the transcript.
  const updateIds = new Set<string>();
  const push = (block: MessageBlock) => {
    blocks.push(block);
    input.onEvent({ type: 'block', block });
  };
  const turnKey = randomUUID();
  const options = buildOptions(input, push, turnKey);

  let sawResult = false;
  let apiError: string | undefined;
  let usage: TokenUsage | undefined;
  // The context size: the last model call's input (fresh + cached) plus what it wrote back.
  let lastCall = { input: 0, output: 0 };
  // Text streamed since the last complete assistant message: if the user stops mid-reply, it is kept as a block.
  let streamed = '';
  try {
    for await (const msg of deps.query({ prompt, options }) as AsyncIterable<SDKMessage>) {
    if ('parent_tool_use_id' in msg && msg.parent_tool_use_id) continue; // subagent frames
    if ('session_id' in msg && typeof msg.session_id === 'string' && !sessionId) sessionId = msg.session_id;

    switch (msg.type) {
      case 'stream_event': {
        const ev = msg.event as { type: string; delta?: { type: string; text?: string }; message?: { usage?: Record<string, number | null> }; usage?: Record<string, number | null> };
        if (ev.type === 'message_start' && ev.message?.usage) {
          const u = ev.message.usage;
          lastCall = { input: (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0), output: u.output_tokens ?? 0 };
        } else if (ev.type === 'message_delta' && ev.usage?.output_tokens != null) {
          lastCall.output = ev.usage.output_tokens;
        }
        if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta' && ev.delta.text) {
          streamed += ev.delta.text;
          input.onEvent({ type: 'delta', text: ev.delta.text });
        }
        break;
      }
      case 'assistant': {
        streamed = '';
        for (const c of msg.message.content as unknown as Array<Record<string, unknown>>) {
          if (c.type === 'text' && typeof c.text === 'string' && c.text.length) push({ type: 'text', text: c.text });
          else if (c.type === 'tool_use') {
            if (c.name === POST_UPDATE_TOOL) updateIds.add(String(c.id));
            else push({ type: 'tool_use', id: String(c.id), name: String(c.name), input: c.input });
          }
        }
        break;
      }
      case 'user': {
        const content = msg.message.content;
        if (Array.isArray(content)) {
          for (const c of content as unknown as Array<Record<string, unknown>>) {
            if (c.type === 'tool_result' && !updateIds.has(String(c.tool_use_id))) {
              const { text, images } = readToolContent(c.content, input.toolImagesDir);
              push({ type: 'tool_result', toolUseId: String(c.tool_use_id), content: text, isError: Boolean(c.is_error), ...(images.length ? { images } : {}) });
            }
          }
        }
        break;
      }
      case 'result': {
        sawResult = true;
        sessionId = msg.session_id;
        costUsd = msg.total_cost_usd;
        // Main-loop usage for this query() call, i.e. this turn (modelUsage would be the session's running total).
        if (msg.usage) {
          const u = msg.usage;
          usage = {
            inputTokens: u.input_tokens ?? 0, cacheReadTokens: u.cache_read_input_tokens ?? 0,
            cacheWriteTokens: u.cache_creation_input_tokens ?? 0, outputTokens: u.output_tokens ?? 0,
            contextTokens: lastCall.input + lastCall.output,
          };
        }
        if (msg.subtype !== 'success') {
          const details = 'errors' in msg && Array.isArray(msg.errors) ? msg.errors.join('; ') : '';
          error = `${msg.subtype}${details ? `: ${details}` : ''}`;
        } else if (msg.is_error) apiError = msg.result || 'the API returned an error';
        break;
      }
      default:
        break;
    }
    }
  } catch (err) {
    // The SDK throws after the stream if the CLI exits non-zero. Keep what we got; only report it if no result arrived.
    if (!sawResult) error = err instanceof Error ? err.message : String(err);
  } finally {
    // A stopped turn may never report its last edit back.
    notesLock.releaseAll(turnKey);
  }

  if (input.signal?.aborted && streamed.trim()) push({ type: 'text', text: streamed.trimEnd() });
  // Updates count as the message's text too (search, @mentions, history), in the order they were written.
  const text = blocks.flatMap((b) => (b.type === 'text' || b.type === 'update' ? [b.text] : [])).join('\n\n');
  // Claude Code prunes old transcripts; a stored id that no longer resolves means "start over".
  const sessionNotFound = !!input.sessionId && !blocks.length && /no conversation found/i.test(error ?? '');
  return { text, blocks, sessionId, costUsd, usage, error, sessionNotFound, ...(apiError ? { apiError } : {}) };
}
