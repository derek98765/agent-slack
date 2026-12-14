import { createSdkMcpServer, tool, type McpSdkServerConfigWithInstance } from '@anthropic-ai/claude-agent-sdk';
import { UPDATES_SERVER, type MessageBlock } from 'shared';
import { z } from 'zod';

export type ProgressUpdate = Extract<MessageBlock, { type: 'update' }>;

/** Publish through the chat when the MCP tool accepts the update. A proposed tool call never counts as a post. */
export function createUpdateServer(post: (update: ProgressUpdate) => boolean): McpSdkServerConfigWithInstance {
  const postUpdate = tool(
    'post_update',
    'Post a short progress update in the chat, in the words of a colleague. kind "plan": your first reply, two or three full sentences with a blank line between them (what the user wants, how you will do it, what you start with), with numbered steps after them only for a big job. kind "done": one line saying what is done now. The final summary is your normal reply text, not an update.',
    { text: z.string().trim().min(1).describe('The update, in markdown. One line for "done".'), kind: z.enum(['plan', 'done']) },
    async ({ kind, text }) => {
      const accepted = post({ type: 'update', kind, text });
      return {
        ...(accepted ? {} : { isError: true }),
        content: [{ type: 'text' as const, text: accepted ? 'Posted.' : 'Post a first update with kind "plan" before reporting a finished step.' }],
      };
    },
    // Never deferred behind tool search (the user's own MCP servers turn it on): the prompt asks for it every turn.
    { alwaysLoad: true },
  );
  return createSdkMcpServer({ name: UPDATES_SERVER, version: '1.0.0', tools: [postUpdate] });
}
