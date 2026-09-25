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

import { existsSync, mkdtempSync as mkd, readFileSync, writeFileSync } from 'node:fs';
import { agentMemory, buildIndex, deleteTopic, INDEX_MAX_CHARS, listTopics, memoryStatus, readIndex, readTopic, splitNotes, upgradeMemory, writeTopic } from '../src/memoryIndex.ts';

describe('memory index', () => {
  it('splits notes at headings, drops a lone title, keeps text before the first heading', () => {
    const t = splitNotes('# Notes\n\nintro line\n\n## Deploy\n- Tuesdays\n\n## Deploy\n- twice\n\n## Empty\n\n### Code style\n- tabs');
    expect(t.map((x) => [x.title, x.file])).toEqual([['General', 'general.md'], ['Deploy', 'deploy.md'], ['Deploy', 'deploy-2.md'], ['Code style', 'code-style.md']]);
    expect(splitNotes('- a\n- b').map((x) => [x.title, x.file, x.body])).toEqual([['Notes', 'notes.md', '- a\n- b']]);
    expect(buildIndex(t.slice(1, 2), 'memory', 'Memory index')).toBe('# Memory index\n\n- [Deploy](memory/deploy.md) — Tuesdays\n');
  });

  it('upgrades a big flat MEMORY.md once, keeps a backup, and leaves a small one alone', () => {
    const small = agentMemory(mkd(join(tmpdir(), 'mem-')));
    writeFileSync(join(small.dir, 'MEMORY.md'), '- one note');
    expect(upgradeMemory(small)).toBe(false);
    expect(readIndex(small)).toBe('- one note');

    const big = agentMemory(mkd(join(tmpdir(), 'mem-')));
    const flat = `## A\n${'- a note that is long enough\n'.repeat(160)}\n## B\n- the b fact\n`;
    writeFileSync(join(big.dir, 'MEMORY.md'), flat);
    expect(flat.length).toBeGreaterThan(INDEX_MAX_CHARS);
    expect(upgradeMemory(big)).toBe(true);
    expect(readFileSync(join(big.dir, 'MEMORY.backup.md'), 'utf8')).toBe(flat);
    expect(readIndex(big)).toContain('- [B](memory/b.md) — the b fact');
    expect(readTopic(big, 'b.md')).toBe('# B\n\n- the b fact\n');
    expect(upgradeMemory(big)).toBe(false); // once
  });

  it('reports sizes and what is over the caps; topic names are checked', () => {
    const p = agentMemory(mkd(join(tmpdir(), 'mem-')));
    writeTopic(p, 'a.md', 'x'.repeat(41_000));
    expect(() => writeTopic(p, '../evil.md', 'x')).toThrow();
    expect(() => writeTopic(p, 'noext', 'x')).toThrow();
    const st = memoryStatus(p);
    expect(st.topics).toEqual([{ name: 'a.md', chars: 41_000 }]);
    expect(st.problems.join()).toMatch(/41k characters/);
    expect(deleteTopic(p, 'a.md')).toBe(true);
    expect(listTopics(p)).toEqual([]);
    expect(existsSync(join(p.dir, 'memory'))).toBe(true);
  });
});
