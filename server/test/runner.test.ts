import { describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runTurn, type QueryFn, type RunnerEvent } from '../src/runner.ts';
import type { Agent } from 'shared';

const agent: Agent = {
  id: 'a1', name: 'Bot', slug: 'bot', avatar: '🤖', description: '', persona: 'Be brief.', language: null, replyLength: 'medium', tone: null, engine: 'claude', model: null, sandbox: 'workspace-write', networkAccess: false, mindId: null,
  disallowedTools: ['WebSearch'], askPatterns: [], alwaysAllow: [], maxBudgetUsd: 2,
  createdAt: '', updatedAt: '',
};

// Builds a fake SDK query() that records the options it was called with and yields the given messages.
function fakeQuery(messages: unknown[]) {
  const calls: { prompt: unknown; options: any }[] = [];
  const query = (({ prompt, options }: any) => {
    calls.push({ prompt, options });
    async function* gen() { for (const m of messages) yield m; }
    return gen();
  }) as unknown as QueryFn;
  return { query, calls };
}

const textDelta = (text: string) => ({
  type: 'stream_event', parent_tool_use_id: null, session_id: 's1',
  event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } },
});
const assistant = (content: unknown[]) => ({
  type: 'assistant', parent_tool_use_id: null, session_id: 's1', message: { role: 'assistant', content },
});
const toolResultUser = (content: unknown) => ({
  type: 'user', parent_tool_use_id: null, session_id: 's1',
  message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content, is_error: false }] },
});
const result = (extra: object = {}) => ({
  type: 'result', subtype: 'success', is_error: false, session_id: 's1', total_cost_usd: 0.12, num_turns: 1, result: 'ok', ...extra,
});

function memDir(contents?: string) {
  const dir = mkdtempSync(join(tmpdir(), 'mem-'));
  if (contents !== undefined) writeFileSync(join(dir, 'MEMORY.md'), contents);
  return dir;
}

describe('runTurn', () => {
  it('streams deltas, collects blocks, and returns text + session + cost', async () => {
    const { query } = fakeQuery([
      textDelta('Hel'), textDelta('lo'),
      assistant([{ type: 'text', text: 'Hello' }, { type: 'tool_use', id: 't1', name: 'Read', input: { file_path: '/x' } }]),
      toolResultUser('file contents'),
      assistant([{ type: 'text', text: 'Done.' }]),
      result(),
    ]);
    const events: RunnerEvent[] = [];
    const r = await runTurn({ agent, cwd: '/tmp/w', prompt: 'hi', sessionId: null, userName: 'Derek', memoryDir: memDir(), onEvent: (e) => events.push(e) }, { query });
    expect(events.filter((e) => e.type === 'delta').map((e: any) => e.text)).toEqual(['Hel', 'lo']);
    expect(r.blocks).toEqual([
      { type: 'text', text: 'Hello' },
      { type: 'tool_use', id: 't1', name: 'Read', input: { file_path: '/x' } },
      { type: 'tool_result', toolUseId: 't1', content: 'file contents', isError: false },
      { type: 'text', text: 'Done.' },
    ]);
    expect(r.text).toBe('Hello\n\nDone.');
    expect(r.sessionId).toBe('s1');
    expect(r.costUsd).toBeCloseTo(0.12);
    expect(r.error).toBeNull();
  });

  it('passes resume when a session id exists and does not inject memory', async () => {
    const { query, calls } = fakeQuery([result()]);
    await runTurn({ agent, cwd: '/tmp/w', prompt: 'again', sessionId: 'prev', userName: 'Derek', memoryDir: memDir('- remember me'), onEvent: () => {} }, { query });
    expect(calls[0].options.resume).toBe('prev');
    expect(calls[0].prompt).toBe('again');
  });

  it('injects MEMORY.md into the first turn of a new session and sets core options', async () => {
    const { query, calls } = fakeQuery([result()]);
    const dir = memDir('- remember me');
    await runTurn({ agent, cwd: '/tmp/w', prompt: 'first', sessionId: null, userName: 'Derek', memoryDir: dir, onEvent: () => {} }, { query });
    const o = calls[0].options;
    expect(calls[0].prompt).toContain('- remember me');
    expect(o.resume).toBeUndefined();
    expect(o.cwd).toBe('/tmp/w');
    expect(o.additionalDirectories).toEqual([dir]);
    expect(o.systemPrompt).toMatchObject({ type: 'preset', preset: 'claude_code' });
    expect(o.systemPrompt.append).toContain('Be brief.');
    expect(o.includePartialMessages).toBe(true);
    expect(o.permissionMode).toBe('default');
    expect(o.disallowedTools).toEqual(['WebSearch']);
    expect(o.maxBudgetUsd).toBe(2);
    await expect(o.canUseTool('Bash', {}, {})).resolves.toEqual({ behavior: 'allow' });
    expect(o.hooks.PreToolUse).toHaveLength(1);
    // The disallowed tool is blocked by the policy hook even though canUseTool itself would allow it.
    await expect(o.hooks.PreToolUse[0].hooks[0]({ hook_event_name: 'PreToolUse', tool_name: 'WebSearch', tool_input: {} }, 't', {}))
      .resolves.toMatchObject({ hookSpecificOutput: { permissionDecision: 'deny' } });
  });

  it('flattens array tool results to text', async () => {
    const { query } = fakeQuery([
      assistant([{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'ls' } }]),
      toolResultUser([{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }]),
      result(),
    ]);
    const r = await runTurn({ agent, cwd: '/tmp/w', prompt: 'x', sessionId: null, userName: 'Derek', memoryDir: memDir(), onEvent: () => {} }, { query });
    expect(r.blocks[1]).toEqual({ type: 'tool_result', toolUseId: 't1', content: 'a\nb', isError: false });
  });

  it('reports error result subtypes but still returns session and blocks', async () => {
    const { query } = fakeQuery([
      assistant([{ type: 'text', text: 'partial' }]),
      { type: 'result', subtype: 'error_max_turns', is_error: true, session_id: 's9', total_cost_usd: 0.5, num_turns: 3, errors: ['max turns'] },
    ]);
    const r = await runTurn({ agent, cwd: '/tmp/w', prompt: 'x', sessionId: null, userName: 'Derek', memoryDir: memDir(), onEvent: () => {} }, { query });
    expect(r.sessionId).toBe('s9');
    expect(r.text).toBe('partial');
    expect(r.error).toContain('error_max_turns');
  });

  it('keeps partial output and the init session id when the SDK throws mid-stream', async () => {
    const query = ((() => {
      async function* gen() {
        yield { type: 'system', subtype: 'init', session_id: 's-init' };
        yield assistant([{ type: 'text', text: 'partial' }]);
        throw new Error('Claude Code process exited with code 1');
      }
      return gen();
    }) as unknown) as QueryFn;
    const r = await runTurn({ agent, cwd: '/tmp/w', prompt: 'x', sessionId: null, userName: 'Derek', memoryDir: memDir(), onEvent: () => {} }, { query });
    expect(r.blocks).toEqual([{ type: 'text', text: 'partial' }]);
    expect(r.sessionId).toBe('s-init');
    expect(r.error).toContain('exited with code 1');
  });

  it('ignores an exception thrown after the result message', async () => {
    const query = ((() => {
      async function* gen() {
        yield assistant([{ type: 'text', text: 'ok' }]);
        yield result();
        throw new Error('exited with code 1');
      }
      return gen();
    }) as unknown) as QueryFn;
    const r = await runTurn({ agent, cwd: '/tmp/w', prompt: 'x', sessionId: null, userName: 'Derek', memoryDir: memDir(), onEvent: () => {} }, { query });
    expect(r.error).toBeNull();
    expect(r.sessionId).toBe('s1');
    expect(r.text).toBe('ok');
  });

  it('ignores subagent frames (parent_tool_use_id set)', async () => {
    const { query } = fakeQuery([
      { ...textDelta('secret'), parent_tool_use_id: 'sub1' },
      { ...assistant([{ type: 'text', text: 'inner' }]), parent_tool_use_id: 'sub1' },
      assistant([{ type: 'text', text: 'outer' }]),
      result(),
    ]);
    const events: RunnerEvent[] = [];
    const r = await runTurn({ agent, cwd: '/tmp/w', prompt: 'x', sessionId: null, userName: 'Derek', memoryDir: memDir(), onEvent: (e) => events.push(e) }, { query });
    expect(events).toHaveLength(1);
    expect(r.text).toBe('outer');
  });
});
