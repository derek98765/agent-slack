import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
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
  it('requires a posted plan before commands or mutations, then keeps the usual policy in force', async () => {
    const events: string[] = [];
    const query = (({ options }: Parameters<QueryFn>[0]) => (async function* () {
      const updateServer = options!.mcpServers![UPDATES_SERVER];
      if (updateServer.type !== 'sdk') throw new Error('Expected the in-process updates server');
      const client = new Client({ name: 'progress-test', version: '1' });
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
      await updateServer.instance.connect(serverTransport);
      await client.connect(clientTransport);
      try {
        const hook = options!.hooks!.PreToolUse![0].hooks[0];
        const skillHook = options!.hooks!.PreSkillShellCommand![0].hooks[0];
        const context = { session_id: 's1', transcript_path: '', cwd: '/tmp/w', tool_use_id: 't1' };
        const signal = { signal: new AbortController().signal };
        const tryTool = (tool_name: string, tool_input: unknown = {}) => hook({ ...context, hook_event_name: 'PreToolUse', tool_name, tool_input }, 't1', signal);
        const trySkillShell = () => skillHook({ ...context, hook_event_name: 'PreSkillShellCommand', tool_name: 'Bash', tool_input: { command: 'ls' }, command_name: 'example', invoked_by: 'claude' }, 't1', signal);
        const blocked = { hookSpecificOutput: { permissionDecision: 'deny', permissionDecisionReason: expect.stringContaining(POST_UPDATE_TOOL) } };
        await expect(tryTool('Read')).resolves.toEqual({});
        await expect(tryTool('mcp__app__list_agents')).resolves.toEqual({});
        for (const name of ['Bash', 'Edit', 'Agent', 'mcp__app__create_task', 'mcp__browser__dev_server']) {
          await expect(tryTool(name)).resolves.toMatchObject(blocked);
        }
        await expect(trySkillShell()).resolves.toMatchObject(blocked);
        yield msg('assistant', [{ type: 'tool_use', id: 'u0', name: POST_UPDATE_TOOL, input: { kind: 'plan', text: 'Proposed but never posted.' } }]);
        await expect(tryTool('Bash')).resolves.toMatchObject(blocked);
        await expect(client.callTool({ name: 'post_update', arguments: { kind: 'plan', text: '   ' } })).resolves.toMatchObject({ isError: true });
        await expect(client.callTool({ name: 'post_update', arguments: { kind: 'done', text: 'Premature completion.' } })).resolves.toMatchObject({ isError: true });
        await expect(tryTool('Bash')).resolves.toMatchObject(blocked);

        const planned = { kind: 'plan', text: 'On it:\n1. Read\n2. Fix' };
        yield msg('assistant', [{ type: 'tool_use', id: 'u1', name: POST_UPDATE_TOOL, input: planned }]);
        await expect(client.callTool({ name: 'post_update', arguments: planned })).resolves.toMatchObject({ content: [{ text: 'Posted.' }] });
        yield msg('user', [{ type: 'tool_result', tool_use_id: 'u1', content: 'Posted.', is_error: false }]);
        expect(events).toEqual(['plan']);
        await expect(tryTool('Bash', { command: 'ls' })).resolves.toEqual({});
        await expect(trySkillShell()).resolves.toEqual({});
        await expect(tryTool('Edit')).resolves.toMatchObject({ hookSpecificOutput: { permissionDecision: 'ask' } });
        await expect(tryTool('Write')).resolves.toMatchObject({ hookSpecificOutput: { permissionDecision: 'deny', permissionDecisionReason: 'Write is disallowed for Bot.' } });
        yield msg('assistant', [{ type: 'text', text: 'Now let me look.' }, { type: 'tool_use', id: 'r1', name: 'Read', input: { file_path: '/x' } }]);
        yield msg('user', [{ type: 'tool_result', tool_use_id: 'r1', content: 'x', is_error: false }]);
        yield msg('assistant', [{ type: 'tool_use', id: 'u2', name: POST_UPDATE_TOOL, input: { kind: 'done', text: 'Read it.' } }]);
        await client.callTool({ name: 'post_update', arguments: { kind: 'done', text: 'Read it.' } });
        yield msg('user', [{ type: 'tool_result', tool_use_id: 'u2', content: 'Posted.', is_error: false }]);
        yield msg('assistant', [{ type: 'text', text: 'All fixed.' }]);
        yield { type: 'result', subtype: 'success', is_error: false, session_id: 's1', total_cost_usd: 0.1, num_turns: 1, result: 'ok' };
      } finally {
        await client.close();
      }
    })()) as unknown as QueryFn;
    const r = await runTurn({
      agent: { ...agent, alwaysAllow: ['Bash'], askPatterns: ['Edit'], disallowedTools: ['Write'] },
      cwd: '/tmp/w', prompt: 'fix it', sessionId: null, userName: 'Derek', memoryDir: mkdtempSync(join(tmpdir(), 'mem-')),
      onEvent: (event) => { if (event.type === 'block' && event.block.type === 'update') events.push(event.block.kind); },
    }, { query });
    expect(r.error).toBeNull();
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
