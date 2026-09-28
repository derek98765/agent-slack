import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { POST_UPDATE_TOOL, UPDATES_SERVER, type Agent } from 'shared';
import { buildPersonaAppend } from '../src/prompt.ts';
import { runTurn, type QueryFn } from '../src/runner.ts';

const agent: Agent = {
  id: 'a1', name: 'Bot', slug: 'bot', avatar: '🤖', description: '', persona: 'Be brief.', language: null, replyLength: 'medium', tone: null, engine: 'claude', model: null, sandbox: 'workspace-write', networkAccess: false, mindId: null,
  disallowedTools: [], askPatterns: [], alwaysAllow: [], maxBudgetUsd: null, createdAt: '', updatedAt: '',
};

describe('the Progress updates prompt section', () => {
  it('is there for every engine, with post_update only for Claude', () => {
    for (const engine of ['claude', 'codex', 'gemini', 'grok'] as Agent['engine'][]) {
      const s = buildPersonaAppend({ ...agent, engine }, '/m/MEMORY.md', 'Derek');
      expect(s).toContain('# Progress updates');
      expect(s).toContain('@Derek should check');
      expect(s).toContain("Don't narrate between tool calls");
      expect(s.includes('post_update')).toBe(engine === 'claude');
    }
  });
});

const msg = (type: string, content: unknown[]) => ({ type, parent_tool_use_id: null, session_id: 's1', message: { role: type, content } });

describe('post_update in a Claude turn', () => {
  it('becomes an update block, its result is dropped, and its text counts as the message text', async () => {
    const calls: any[] = [];
    const query = ((args: any) => {
      calls.push(args);
      return (async function* () {
        yield msg('assistant', [{ type: 'tool_use', id: 'u1', name: POST_UPDATE_TOOL, input: { kind: 'plan', text: 'On it:\n1. Read\n2. Fix' } }]);
        yield msg('user', [{ type: 'tool_result', tool_use_id: 'u1', content: 'Posted.', is_error: false }]);
        yield msg('assistant', [{ type: 'text', text: 'Now let me look.' }, { type: 'tool_use', id: 'r1', name: 'Read', input: { file_path: '/x' } }]);
        yield msg('user', [{ type: 'tool_result', tool_use_id: 'r1', content: 'x', is_error: false }]);
        yield msg('assistant', [{ type: 'tool_use', id: 'u2', name: POST_UPDATE_TOOL, input: { kind: 'done', text: 'Read it.' } }]);
        yield msg('assistant', [{ type: 'text', text: 'All fixed.' }]);
        yield { type: 'result', subtype: 'success', is_error: false, session_id: 's1', total_cost_usd: 0.1, num_turns: 1, result: 'ok' };
      })();
    }) as unknown as QueryFn;
    const r = await runTurn({ agent, cwd: '/tmp/w', prompt: 'fix it', sessionId: null, userName: 'Derek', memoryDir: mkdtempSync(join(tmpdir(), 'mem-')), onEvent: () => {} }, { query });
    expect(Object.keys(calls[0].options.mcpServers)).toContain(UPDATES_SERVER);
    expect(r.blocks).toEqual([
      { type: 'update', kind: 'plan', text: 'On it:\n1. Read\n2. Fix' },
      { type: 'text', text: 'Now let me look.' },
      { type: 'tool_use', id: 'r1', name: 'Read', input: { file_path: '/x' } },
      { type: 'tool_result', toolUseId: 'r1', content: 'x', isError: false },
      { type: 'update', kind: 'done', text: 'Read it.' },
      { type: 'text', text: 'All fixed.' },
    ]);
    expect(r.text).toBe('On it:\n1. Read\n2. Fix\n\nNow let me look.\n\nRead it.\n\nAll fixed.');
  });

  it('is left out of a turn with no tools', async () => {
    const calls: any[] = [];
    const query = ((args: any) => { calls.push(args); return (async function* () {})(); }) as unknown as QueryFn;
    await runTurn({ agent, cwd: '/tmp/w', prompt: 'sum up', sessionId: null, userName: 'Derek', memoryDir: mkdtempSync(join(tmpdir(), 'mem-')), noTools: true, onEvent: () => {} }, { query });
    expect(calls[0].options.mcpServers?.[UPDATES_SERVER]).toBeUndefined();
  });
});
