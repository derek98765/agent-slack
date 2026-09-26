import { describe, expect, it } from 'vitest';
import { openTestDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { ApprovalBroker, ApprovalResolvedError, createCanUseTool, createPolicyHook, decide, parseRule, ruleFor, ruleMatches } from '../src/permissions.ts';
import type { Agent, ServerEvent } from 'shared';

const agent = (over: Partial<Agent> = {}): Agent => ({
  id: 'a1', name: 'Bot', slug: 'bot', avatar: '', description: '', persona: '', language: null, replyLength: 'medium', tone: null, engine: 'claude', model: null, sandbox: 'workspace-write', networkAccess: false, mindId: null,
  disallowedTools: [], askPatterns: [], alwaysAllow: [], maxBudgetUsd: null, createdAt: '', updatedAt: '', ...over,
});

describe('rules', () => {
  it('parses Tool and Tool(pattern)', async () => {
    expect(parseRule('Bash')).toEqual({ toolName: 'Bash', pattern: null });
    expect(parseRule('Bash(git push *)')).toEqual({ toolName: 'Bash', pattern: 'git push *' });
    expect(parseRule(' Read(/etc/*) ')).toEqual({ toolName: 'Read', pattern: '/etc/*' });
  });

  it('matches the primary input with * wildcards; a trailing " *" or ":*" also matches the bare prefix', async () => {
    expect(ruleMatches('Bash(git push *)', 'Bash', { command: 'git push origin main' })).toBe(true);
    expect(ruleMatches('Bash(git push *)', 'Bash', { command: 'git push' })).toBe(true);
    expect(ruleMatches('Bash(git push:*)', 'Bash', { command: 'git push --force' })).toBe(true);
    expect(ruleMatches('Bash(git push *)', 'Bash', { command: 'git pushx' })).toBe(false);
    expect(ruleMatches('Bash(git push *)', 'Bash', { command: 'echo git push' })).toBe(false);
    expect(ruleMatches('Bash', 'Bash', { command: 'anything' })).toBe(true);
    expect(ruleMatches('Bash(rm *)', 'Read', { file_path: 'rm x' })).toBe(false);
    expect(ruleMatches('Read(/etc/*)', 'Read', { file_path: '/etc/hosts' })).toBe(true);
    expect(ruleMatches('Read(/etc/*)', 'Read', { file_path: '/home/x' })).toBe(false);
    expect(ruleMatches('Bash(*rm*)', 'Bash', { command: 'sudo rm -rf /' })).toBe(true);
    expect(ruleMatches('mcp__x__y', 'mcp__x__y', { a: 1 })).toBe(true);
  });

  it('decides deny > always-allow > ask > allow', async () => {
    const a = agent({ disallowedTools: ['WebSearch'], alwaysAllow: ['Bash(git push origin *)'], askPatterns: ['Bash(git push *)', 'Bash(rm *)'] });
    expect(decide(a, 'WebSearch', { query: 'x' })).toBe('deny');
    expect(decide(a, 'Bash', { command: 'git push origin main' })).toBe('allow');
    expect(decide(a, 'Bash', { command: 'git push upstream main' })).toBe('ask');
    expect(decide(a, 'Bash', { command: 'rm -rf build' })).toBe('ask');
    expect(decide(a, 'Bash', { command: 'ls' })).toBe('allow');
    expect(decide(a, 'Read', { file_path: '/x' })).toBe('allow');
    expect(decide(agent({ disallowedTools: ['Bash'], alwaysAllow: ['Bash'] }), 'Bash', { command: 'ls' })).toBe('deny');
  });

  it('always asks before an agent edits any AGENT.md, even with no rules and even if always-allowed', async () => {
    const a = agent({ askPatterns: [], alwaysAllow: ['Edit', 'Write'] });
    expect(decide(a, 'Edit', { file_path: '/x/data/agents/abc/AGENT.md', old_string: 'a', new_string: 'b' })).toBe('ask');
    expect(decide(a, 'Write', { file_path: 'AGENT.md', content: '' })).toBe('ask');
    expect(decide(a, 'Read', { file_path: '/x/data/agents/abc/AGENT.md' })).toBe('allow');
    expect(decide(a, 'Edit', { file_path: '/x/data/agents/abc/MEMORY.md' })).toBe('allow');
    expect(decide(a, 'Edit', { file_path: '/x/NOT_AGENT.md' })).toBe('allow');
    expect(decide(agent({ disallowedTools: ['Edit'] }), 'Edit', { file_path: '/x/AGENT.md' })).toBe('deny');
  });

  it('asks before a Bash command that could rewrite an AGENT.md; plain reads run', async () => {
    const a = agent({ askPatterns: [], alwaysAllow: ['Bash'] });
    expect(decide(a, 'Bash', { command: "sed -i '' 's/a/b/' /x/AGENT.md" })).toBe('ask');
    expect(decide(a, 'Bash', { command: 'echo hi > AGENT.md' })).toBe('ask');
    expect(decide(a, 'Bash', { command: 'cat AGENT.md | tee /x/AGENT.md' })).toBe('ask');
    expect(decide(a, 'Bash', { command: 'python3 -c "open(\'AGENT.md\',\'w\')"' })).toBe('ask');
    expect(decide(a, 'Bash', { command: 'cat /x/data/agents/abc/AGENT.md' })).toBe('allow');
    expect(decide(a, 'Bash', { command: 'grep -n tone AGENT.md' })).toBe('allow');
    expect(decide(a, 'Bash', { command: 'git status' })).toBe('allow');
  });

  it('ruleFor names exactly this call', async () => {
    expect(ruleFor('Bash', { command: 'rm -rf x' })).toBe('Bash(rm -rf x)');
    expect(ruleFor('Edit', { file_path: '/a.ts', old_string: 'x' })).toBe('Edit(/a.ts)');
  });
});

async function setup() {
  const db = (await openTestDb());
  const bus = new EventBus();
  const events: ServerEvent[] = [];
  bus.subscribe((e) => events.push(e));
  const a = db.createAgent({ name: 'Bot', askPatterns: ['Bash(git push *)'] });
  const conv = (await db.createConversation({ kind: 'direct', title: 'Bot' }));
  (await db.addMember(conv.id, a.id));
  const broker = new ApprovalBroker({ db, bus });
  return { db, bus, events, a, conv, broker };
}

describe('createPolicyHook', () => {
  const call = (a: Agent, tool_name: string, tool_input: unknown) =>
    createPolicyHook(a).hooks[0](
      { hook_event_name: 'PreToolUse', tool_name, tool_input, tool_use_id: 't', session_id: 's', transcript_path: '', cwd: '/' },
      't', { signal: new AbortController().signal },
    );
  it('asks for ask patterns, denies disallowed tools, and stays silent otherwise (so user settings still auto-allow)', async () => {
    const a = agent({ disallowedTools: ['WebSearch'], askPatterns: ['Bash(rm *)'], alwaysAllow: ['Bash(rm -rf build)'] });
    await expect(call(a, 'Bash', { command: 'rm x' })).resolves.toMatchObject({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask' } });
    await expect(call(a, 'WebSearch', { query: 'x' })).resolves.toMatchObject({ hookSpecificOutput: { permissionDecision: 'deny' } });
    await expect(call(a, 'Bash', { command: 'ls' })).resolves.toEqual({});
    await expect(call(a, 'Bash', { command: 'rm -rf build' })).resolves.toEqual({});
    await expect(call(a, 'Bash', 'not an object')).resolves.toEqual({});
  });
});

describe('ApprovalBroker', () => {
  it('persists a pending request, emits, and resolves the waiter with the decision', async () => {
    const { db, events, a, conv, broker } = (await setup());
    const p = broker.request({ conversationId: conv.id, agentId: a.id, toolName: 'Bash', input: { command: 'git push' } });
    const pending = (await broker.pending(conv.id));
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({ toolName: 'Bash', input: { command: 'git push' }, status: 'pending' });
    expect(events.at(-1)).toMatchObject({ type: 'approval.requested', approval: { id: pending[0].id } });
    const resolved = await broker.resolve(pending[0].id, 'always');
    expect(resolved?.status).toBe('always');
    expect(resolved?.resolvedAt).toBeTruthy();
    await expect(p).resolves.toBe('always');
    expect(events.at(-1)).toMatchObject({ type: 'approval.resolved', approval: { status: 'always' } });
    await expect(broker.resolve(pending[0].id, 'deny')).rejects.toThrow(ApprovalResolvedError);
    expect(await broker.resolve('nope', 'deny')).toBeNull();
    expect((await db.getApproval(pending[0].id))?.status).toBe('always');
  });

  it('denyAll answers every pending request in the conversation; an aborted signal denies too', async () => {
    const { db, a, conv, broker } = (await setup());
    const other = (await db.createConversation({ kind: 'direct', title: 'x' }));
    const p1 = broker.request({ conversationId: conv.id, agentId: a.id, toolName: 'Bash', input: { command: 'a' } });
    const p2 = broker.request({ conversationId: conv.id, agentId: a.id, toolName: 'Bash', input: { command: 'b' } });
    const keep = broker.request({ conversationId: other.id, agentId: a.id, toolName: 'Bash', input: { command: 'c' } });
    (await broker.denyAll(conv.id));
    await expect(p1).resolves.toBe('denied');
    await expect(p2).resolves.toBe('denied');
    expect((await broker.pending(other.id))).toHaveLength(1);
    const ac = new AbortController();
    const p3 = broker.request({ conversationId: conv.id, agentId: a.id, toolName: 'Bash', input: { command: 'd' }, signal: ac.signal });
    ac.abort();
    await expect(p3).resolves.toBe('denied');
    expect((await broker.pending(conv.id))).toEqual([]);
    // Boot-time cleanup marks leftovers denied without waking anyone (there is no one to wake after a restart).
    (await broker.denyStale());
    expect((await db.listApprovals('pending'))).toEqual([]);
    expect((await db.listApprovals('denied', other.id))).toHaveLength(1);
    void keep;
  });
});

describe('createCanUseTool', () => {
  const opts = (suggestions?: Parameters<ReturnType<typeof createCanUseTool>>[2]['suggestions']) => ({ signal: new AbortController().signal, suggestions, toolUseID: 't1', requestId: 'r1' });

  it('allows non-matching tools without asking and denies disallowed ones', async () => {
    const { db, a, conv, broker } = (await setup());
    db.updateAgent(a.id, { disallowedTools: ['WebSearch'] });
    const can = createCanUseTool({ agent: db.getAgent(a.id)!, conversationId: conv.id, broker, db });
    await expect(can('Bash', { command: 'ls' }, opts())).resolves.toEqual({ behavior: 'allow' });
    await expect(can('WebSearch', { query: 'x' }, opts())).resolves.toMatchObject({ behavior: 'deny' });
    expect((await broker.pending(conv.id))).toEqual([]);
  });

  it('asks for matching tools; deny returns a message, allow returns plain allow', async () => {
    const { a, conv, broker } = (await setup());
    const can = createCanUseTool({ agent: a, conversationId: conv.id, broker, db: (await setup()).db });
    const p = can('Bash', { command: 'git push' }, opts());
    broker.resolve((await broker.pending(conv.id))[0].id, 'deny');
    await expect(p).resolves.toEqual({ behavior: 'deny', message: expect.stringMatching(/denied/) });
    const p2 = can('Bash', { command: 'git push' }, opts());
    broker.resolve((await broker.pending(conv.id))[0].id, 'allow');
    await expect(p2).resolves.toEqual({ behavior: 'allow' });
  });

  it('"always" saves the suggested rules on the agent (session-scoped for the SDK) and stops asking', async () => {
    const { db, a, conv, broker } = (await setup());
    const can = createCanUseTool({ agent: a, conversationId: conv.id, broker, db });
    const suggestions = [{ type: 'addRules' as const, behavior: 'allow' as const, destination: 'userSettings' as const, rules: [{ toolName: 'Bash', ruleContent: 'git push:*' }] }];
    const p = can('Bash', { command: 'git push origin main' }, opts(suggestions));
    broker.resolve((await broker.pending(conv.id))[0].id, 'always');
    const r = await p;
    expect(r).toMatchObject({ behavior: 'allow', updatedPermissions: [{ type: 'addRules', destination: 'session', rules: [{ toolName: 'Bash', ruleContent: 'git push:*' }] }] });
    expect(db.getAgent(a.id)?.alwaysAllow).toEqual(['Bash(git push:*)']);
    // The same callback no longer asks, because it re-reads the agent.
    await expect(can('Bash', { command: 'git push --tags' }, opts())).resolves.toEqual({ behavior: 'allow' });
    expect((await broker.pending(conv.id))).toEqual([]);
  });

  it('"always" without suggestions remembers exactly this call', async () => {
    const { db, a, conv, broker } = (await setup());
    const can = createCanUseTool({ agent: a, conversationId: conv.id, broker, db });
    const p = can('Bash', { command: 'git push' }, opts([]));
    broker.resolve((await broker.pending(conv.id))[0].id, 'always');
    expect(await p).toMatchObject({ behavior: 'allow', updatedPermissions: [{ type: 'addRules', destination: 'session', rules: [{ toolName: 'Bash', ruleContent: 'git push' }] }] });
    expect(db.getAgent(a.id)?.alwaysAllow).toEqual(['Bash(git push)']);
  });
});
