import { describe, expect, it } from 'vitest';
import { buildOrchestratorPrompt, describeMember, parseRoutingReply, shapeReply } from '../src/routing.ts';
import type { Agent } from 'shared';

const mk = (name: string, description = '', persona = ''): Agent => ({
  id: name.toLowerCase(), name, slug: name.toLowerCase().replace(/\s+/g, '-'), avatar: '', description, persona, language: null, replyLength: 'medium', tone: null, engine: 'claude', model: null, sandbox: 'workspace-write', networkAccess: false, mindId: null, disallowedTools: [], askPatterns: [], alwaysAllow: [], maxBudgetUsd: null, createdAt: '', updatedAt: '',
});
const pm = mk('PM', 'Project manager');
const qa = mk('QA', 'QA: tests features, finds bugs');
const designer = mk('UI Designer', '', 'Builds screens.\nLikes grids.');
const members = [pm, qa, designer];

describe('parseRoutingReply', () => {
  it('reads assignments in order, ASK, SAY and DONE', async () => {
    const p = parseRoutingReply('@UI Designer: build the signup screen\n@QA: test the signup flow\nASK: ship to staging first?\nSAY: two steps, then review\nDONE', members, pm);
    expect(p.assignments.map((a) => [a.agent.name, a.task])).toEqual([['UI Designer', 'build the signup screen'], ['QA', 'test the signup flow']]);
    expect(p.ask).toBe('ship to staging first?');
    expect(p.say).toBe('two steps, then review');
    expect(p.done).toBe(true);
    expect(p.other).toEqual([]);
  });

  it('tolerates bullets, bold and case; keeps unknown names, self-assignments and plain mentions as text', async () => {
    const p = parseRoutingReply('Sure, here is the plan:\n- **@qa:** run the suite\n1. @ui-designer: polish\n@Nobody: nothing\n@PM: I do it myself\n@QA please also check mobile', members, pm);
    expect(p.assignments.map((a) => [a.agent.id, a.task])).toEqual([['qa', 'run the suite'], ['ui designer', 'polish']]);
    expect(p.other).toEqual(['Sure, here is the plan:', '@Nobody: nothing', '@PM: I do it myself', '@QA please also check mobile']);
  });

  it('THEN splits assignments into ordered steps; no THEN means one step', async () => {
    const p = parseRoutingReply('@QA: test it\n@UI Designer: polish\nTHEN\n@QA: retest\n**Then**\n@UI Designer: ship', members, pm);
    expect(p.steps.map((g) => g.map((a) => a.agent.name))).toEqual([['QA', 'UI Designer'], ['QA'], ['UI Designer']]);
    expect(p.assignments.map((a) => a.task)).toEqual(['test it', 'polish', 'retest', 'ship']);
    expect(p.other).toEqual([]);
    expect(parseRoutingReply('@QA: a\n@UI Designer: b', members, pm).steps).toHaveLength(1);
    expect(parseRoutingReply('THEN\n@QA: a\nTHEN', members, pm).steps).toEqual([[expect.objectContaining({ task: 'a' })]]);
    expect(shapeReply(parseRoutingReply('THEN', members, pm), 'THEN')).toEqual({ kind: 'chat', text: '' });
  });

  it('de-duplicates an agent assigned twice (first task wins)', async () => {
    const p = parseRoutingReply('@QA: a\n@QA: b', members, pm);
    expect(p.assignments).toHaveLength(1);
    expect(p.assignments[0].task).toBe('a');
  });
});

describe('shapeReply', () => {
  it('stores routing verbatim, drops a bare DONE, and strips prefixes from plain messages', async () => {
    const text = 'Plan:\n@QA: test it\nDONE';
    expect(shapeReply(parseRoutingReply(text, members, pm), text)).toEqual({ kind: 'routing', text });
    expect(shapeReply(parseRoutingReply('DONE', members, pm), 'DONE')).toBe('drop');
    expect(shapeReply(parseRoutingReply('done.', members, pm), 'done.')).toBe('drop');
    expect(shapeReply(parseRoutingReply('SAY: all good\nDONE', members, pm), 'SAY: all good\nDONE')).toEqual({ kind: 'chat', text: 'all good' });
    expect(shapeReply(parseRoutingReply('ASK: which env?', members, pm), 'ASK: which env?')).toEqual({ kind: 'ask', text: 'which env?' });
    expect(shapeReply(parseRoutingReply('@Nobody: x', members, pm), '@Nobody: x')).toEqual({ kind: 'chat', text: '@Nobody: x' });
  });
});

describe('buildOrchestratorPrompt', () => {
  it('lists the other members with descriptions (persona first line as fallback), the format, and the bundle', async () => {
    expect(describeMember(designer)).toBe('Builds screens.');
    expect(describeMember(mk('Blank'))).toBe('(no description)');
    const s = buildOrchestratorPrompt({ title: 'launch', members, self: pm, userName: 'Derek', bundle: '[Derek]: fix login' });
    expect(s).toContain('#launch');
    expect(s).toContain('- QA: QA: tests features, finds bugs');
    expect(s).toContain('- UI Designer: Builds screens.');
    expect(s).not.toContain('- PM:');
    expect(s).toMatch(/"@Name: what to do"/);
    expect(s).toContain('AT THE SAME TIME');
    expect(s).toContain('"THEN"');
    expect(s).toMatch(/identical task/);
    expect(s).toContain('ask Derek');
    expect(s.endsWith('[Derek]: fix login')).toBe(true);
  });
});
