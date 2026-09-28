import { createSdkMcpServer, tool, type McpSdkServerConfigWithInstance } from '@anthropic-ai/claude-agent-sdk';
import { POST_UPDATE_TOOL, UPDATES_SERVER, type MessageBlock, type UpdateKind } from 'shared';
import { z } from 'zod';

/** post_update (stage 38): a Claude agent's progress line. The tool does nothing itself: the runner turns each call into
 *  an `update` block, so the app knows which text is an update and which is thinking aloud (folded away, format.ts). */
export function createUpdateServer(): McpSdkServerConfigWithInstance {
  const postUpdate = tool(
    'post_update',
    'Post a short progress update in the chat. kind "plan": your one-line confirmation and the steps you will take (a numbered list for more than one). kind "done": one line saying what a step did. The final summary is your normal reply text, not an update.',
    { text: z.string().min(1).describe('The update, in markdown. One line for "done".'), kind: z.enum(['plan', 'done']) },
    async () => ({ content: [{ type: 'text' as const, text: 'Posted.' }] }),
    // Never deferred behind tool search (the user's own MCP servers turn it on): the prompt asks for it every turn.
    { alwaysLoad: true },
  );
  return createSdkMcpServer({ name: UPDATES_SERVER, version: '1.0.0', tools: [postUpdate] });
}

/** A post_update call as the block the chat shows, or null when it isn't one (or its input is unusable). */
export function updateBlock(name: string, input: unknown): Extract<MessageBlock, { type: 'update' }> | null {
  if (name !== POST_UPDATE_TOOL || !input || typeof input !== 'object') return null;
  const { text, kind } = input as { text?: unknown; kind?: unknown };
  if (typeof text !== 'string' || !text.trim()) return null;
  return { type: 'update', kind: (kind === 'plan' ? 'plan' : 'done') as UpdateKind, text: text.trim() };
}
