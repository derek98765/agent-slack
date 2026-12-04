import { createSdkMcpServer, tool, type SdkMcpToolDefinition } from '@anthropic-ai/claude-agent-sdk';
import { appendFileSync, closeSync, constants, fstatSync, mkdirSync, openSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { APP_SERVER, APP_TOOLS, appToolName } from 'shared';
import { z } from 'zod';
import { agentMemory, TOTAL_MAX_CHARS } from './memoryIndex.ts';
import type { RunTurnInput } from './runner.ts';
import { openTurnMcp, TURN_MCP_APPROVAL_TIMEOUT_MS } from './turnMcp.ts';

export const CHANNEL_NOTES_FILE = 'channel-notes.md';
export type AuthorizeAppTool = (name: string, args: Record<string, unknown>, signal: AbortSignal) => Promise<string | null>;

const fail = (text: string) => ({ isError: true, content: [{ type: 'text' as const, text }] });
const isReadTool = (name: string) => name.startsWith('list_');

/** The channel sandbox is read-only. Save notes through a named topic in the agent's own memory, without accepting a path. */
function rememberNote(input: string, memoryDir: string): boolean {
  const place = agentMemory(realpathSync(memoryDir));
  const topics = join(place.dir, place.topics);
  mkdirSync(topics, { recursive: true });
  if (realpathSync(topics) !== topics) throw new Error('The notes directory must be inside the agent memory directory.');
  const file = openSync(join(topics, CHANNEL_NOTES_FILE), constants.O_RDWR | constants.O_NOFOLLOW | constants.O_APPEND | constants.O_CREAT | constants.O_NONBLOCK, 0o600);
  try {
    const stat = fstatSync(file);
    if (!stat.isFile() || stat.nlink !== 1) throw new Error('The notes topic must be a regular file in the agent memory directory.');
    if (stat.size > TOTAL_MAX_CHARS) throw new Error('The notes topic is full.');
    const existing = readFileSync(file, 'utf8');
    const line = `- ${input}`;
    if (existing.split('\n').includes(line)) return false;
    const entry = existing ? `${existing.endsWith('\n') ? '' : '\n'}${line}\n` : `# Channel notes\n\n${line}\n`;
    if (Buffer.byteLength(entry) + stat.size > TOTAL_MAX_CHARS) throw new Error('The notes topic is full.');
    appendFileSync(file, entry);
    return true;
  } finally {
    closeSync(file);
  }
}

export async function openCodexAppTools(input: RunTurnInput) {
  const scoped = input.appToolDefinitions;
  if (!input.agent.admin || input.noTools || !scoped || !input.authorizeAppTool) return null;
  const lifetime = new AbortController();
  const active = input.signal ? AbortSignal.any([input.signal, lifetime.signal]) : lifetime.signal;
  const authorize = input.authorizeAppTool;
  const available = new Set(APP_TOOLS.filter((tool) => !input.agent.inChannel || tool.channel || tool.main).map((tool) => tool.name));
  const definitions = scoped.filter(({ name }) => available.has(name) && (!input.plan || isReadTool(name)));
  if (input.agent.inChannel && !input.plan) {
    definitions.push(tool('remember_note', 'Add one short, durable note to your own channel notes. Write a preference or a lesson, without secrets or conversation logs.', {
      text: z.string().trim().min(1).max(500).refine((text) => !/[\r\n]/.test(text), 'Write one line.'),
    }, async ({ text }) => {
      const added = rememberNote(text, input.memoryDir);
      return { content: [{ type: 'text' as const, text: added ? 'Saved to your channel notes.' : 'This note is already saved.' }] };
    }));
  }

  const tools = definitions.map((definition): SdkMcpToolDefinition<any> => ({
    ...definition,
    handler: async (args, extra) => {
      // The client can cancel an individual tool call. Stop, MCP timeout and turn exit also release a pending approval.
      const requestSignal = (extra as { signal?: AbortSignal } | undefined)?.signal;
      const deadline = AbortSignal.timeout(TURN_MCP_APPROVAL_TIMEOUT_MS);
      const signal = AbortSignal.any([active, deadline, ...(requestSignal ? [requestSignal] : [])]);
      try {
        signal.throwIfAborted();
        const denied = await authorize(appToolName(definition.name), args, signal);
        signal.throwIfAborted();
        if (denied) return fail(denied);
        return await definition.handler(args, extra);
      } catch (error) {
        return fail(signal.aborted ? 'This tool call was cancelled or its approval expired.' : (error instanceof Error ? error.message : String(error)));
      }
    },
  }));
  const mcp = createSdkMcpServer({ name: APP_SERVER, version: '1.0.0', tools });
  const bridge = await openTurnMcp(mcp.instance, active);
  return {
    ...bridge,
    close: async () => {
      const closing = bridge.close();
      lifetime.abort();
      await closing;
    },
  };
}
