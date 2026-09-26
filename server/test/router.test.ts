import { describe, expect, it } from 'vitest';
import type { Agent } from 'shared';
import { buildRouterPrompt, parseRouterReply, routeMessage, routerOptions } from '../src/router.ts';
import type { QueryFn } from '../src/runner.ts';

const mk = (name: string, description = ''): Agent => ({
  id: name, name, slug: name.toLowerCase(), avatar: '', description, persona: '', language: null, replyLength: 'medium', tone: null, engine: 'claude', model: null, sandbox: 'workspace-write', networkAccess: false, mindId: null,
  disallowedTools: [], askPatterns: [], alwaysAllow: [], maxBudgetUsd: null, createdAt: '', updatedAt: '',
});
const members = [mk('Builder', 'Writes the code\nand more'), mk('Designer', 'Designs screens'), mk('QA')];

/** A fake SDK query that yields one result message and records its arguments. */
const fakeQuery = (result: Record<string, unknown>) => {
  const seen: Parameters<QueryFn>[0][] = [];
  const query = ((args: Parameters<QueryFn>[0]) => {
    seen.push(args);
    return (async function* () { yield { type: 'result', ...result }; })();
  }) as unknown as QueryFn;
  return { query, seen };
};

describe('router', () => {
  it('prompt lists each agent with the first line of its description, recent messages and the new message', async () => {
    const p = buildRouterPrompt({ title: 'app', userName: 'Derek', members, recent: ['[Derek]: hi'], message: 'fix the login button' });
    expect(p).toContain('- @Builder: Writes the code');
    expect(p).not.toContain('and more');
    expect(p).toContain('- @QA: no description');
    expect(p).toContain('[Derek]: hi');
    expect(p).toContain('New message from Derek:\nfix the login button');
  });

  it('parses @names, ignores unknown ones, and NONE means nobody', async () => {
    expect(parseRouterReply('@Designer\n@Builder\n@Nobody', members).map((a) => a.name)).toEqual(['Designer', 'Builder']);
    expect(parseRouterReply('NONE', members)).toEqual([]);
    expect(parseRouterReply('none.', members)).toEqual([]);
  });

  it('runs one lean call on Sonnet: no tools, settings, skills, MCP or saved session', async () => {
    const o = routerOptions();
    expect(o.model).toBe('sonnet');
    expect(o).toMatchObject({ tools: [], settingSources: [], skills: [], mcpServers: {}, strictMcpConfig: true, maxTurns: 1, persistSession: false });
    expect(typeof o.systemPrompt).toBe('string');
  });

  it('returns the picks and the cost; an error picks nobody', async () => {
    const ok = fakeQuery({ subtype: 'success', result: '@QA', total_cost_usd: 0.003 });
    const r = await routeMessage({ title: 'app', userName: 'Derek', members, recent: [], message: 'run the tests' }, { query: ok.query });
    expect(r).toEqual({ agents: [members[2]], costUsd: 0.003, error: null });
    expect(ok.seen[0].prompt).toContain('run the tests');

    const bad = fakeQuery({ subtype: 'error_during_execution', total_cost_usd: 0 });
    const e = await routeMessage({ title: 'app', userName: 'Derek', members, recent: [], message: 'x' }, { query: bad.query });
    expect(e.agents).toEqual([]);
    expect(e.error).toBe('error_during_execution');
  });
});
