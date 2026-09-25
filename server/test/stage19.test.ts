import { describe, expect, it } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Agent } from 'shared';
import { openDb } from '../src/db.ts';
import { runTurn, type QueryFn } from '../src/runner.ts';
import { cacheReadShare } from '../src/usage.ts';

const agent: Agent = {
  id: 'a1', name: 'Bot', slug: 'bot', avatar: '', description: '', persona: '', language: null, replyLength: 'medium', tone: null, engine: 'claude', model: null, sandbox: 'workspace-write', networkAccess: false,
  disallowedTools: [], askPatterns: [], alwaysAllow: [], maxBudgetUsd: null, createdAt: '', updatedAt: '',
};

const fakeQuery = (messages: unknown[]) => (() => (async function* () { for (const m of messages) yield m; })()) as unknown as QueryFn;
const ev = (event: object) => ({ type: 'stream_event', parent_tool_use_id: null, session_id: 's1', event });

describe('token usage', () => {
  it('reads the turn usage from the result and the context size from the last model call', async () => {
    const query = fakeQuery([
      ev({ type: 'message_start', message: { usage: { input_tokens: 10, cache_read_input_tokens: 5000, cache_creation_input_tokens: 200, output_tokens: 1 } } }),
      ev({ type: 'message_delta', usage: { output_tokens: 40 } }),
      ev({ type: 'message_start', message: { usage: { input_tokens: 3, cache_read_input_tokens: 5250, cache_creation_input_tokens: 0, output_tokens: 1 } } }),
      ev({ type: 'message_delta', usage: { output_tokens: 90 } }),
      { type: 'assistant', parent_tool_use_id: null, session_id: 's1', message: { content: [{ type: 'text', text: 'hi' }] } },
      { type: 'result', subtype: 'success', session_id: 's1', total_cost_usd: 0.01,
        usage: { input_tokens: 13, cache_read_input_tokens: 10250, cache_creation_input_tokens: 200, output_tokens: 130 } },
    ]);
    const r = await runTurn({ agent, cwd: tmpdir(), prompt: 'x', sessionId: null, userName: 'D', memoryDir: mkdtempSync(join(tmpdir(), 'm-')), onEvent: () => {} }, { query });
    expect(r.usage).toEqual({ inputTokens: 13, cacheReadTokens: 10250, cacheWriteTokens: 200, outputTokens: 130, contextTokens: 3 + 5250 + 90 });
  });

  it('sums per conversation and per agent, and the cache-read share', () => {
    const db = openDb(':memory:');
    const u = (n: number) => ({ inputTokens: n, cacheReadTokens: 3 * n, cacheWriteTokens: 0, outputTokens: 1, contextTokens: 100 * n });
    db.usage.record({ conversationId: 'c', agentId: 'a', usage: u(10), costUsd: 0.5 });
    db.usage.record({ conversationId: 'c', agentId: 'a', usage: u(20), costUsd: 0.25 });
    db.usage.record({ conversationId: 'c', agentId: 'b', usage: u(1), costUsd: null });
    db.usage.record({ conversationId: 'c', agentId: 'a', kind: 'summary', usage: u(5), costUsd: 0.01 });
    const t = db.usage.conversationTotals('c');
    expect(t).toMatchObject({ inputTokens: 36, cacheReadTokens: 108, outputTokens: 4, turns: 4 });
    expect(t.costUsd).toBeCloseTo(0.76);
    const a = db.usage.conversationByAgent('c').find((x) => x.agentId === 'a')!;
    expect(a.lastContextTokens).toBe(2000); // the summary row does not count as the agent's context
    expect(cacheReadShare(t)).toBeCloseTo(0.75);
    expect(db.usage.agentTotals('b').turns).toBe(1);
  });
});
