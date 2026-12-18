import { describe, expect, it } from 'vitest';
import { buildFirstTurnPrompt, buildPersonaAppend, buildStyleSection, taskLines, taskReminder } from '../src/prompt.ts';
import type { Agent } from 'shared';

const agent: Agent = {
  id: 'a1', name: 'Reviewer', slug: 'reviewer', avatar: '🧐', description: '', persona: 'You review code harshly.',
  language: null, replyLength: 'medium', tone: null, engine: 'claude', model: null, sandbox: 'workspace-write', networkAccess: false, mindId: null,
  disallowedTools: [], askPatterns: [], alwaysAllow: [], maxBudgetUsd: null,
  createdAt: '', updatedAt: '',
};

describe('buildStyleSection', () => {
  it('defaults to the user\'s language, medium length and no tone line', () => {
    const s = buildStyleSection(agent);
    expect(s).toMatch(/^# Style/);
    expect(s).toContain('the language the user writes in');
    expect(s).toContain('moderate length');
    expect(s).not.toContain('Tone:');
  });
  it('turns presets into instructions and passes custom text through', async () => {
    expect(buildStyleSection({ language: 'Cantonese', replyLength: 'concise', tone: 'blunt' })).toMatch(/reply in Cantonese[\s\S]*short[\s\S]*Tone: blunt and direct/);
    expect(buildStyleSection({ language: null, replyLength: 'long', tone: 'Talk like a pirate' })).toMatch(/thorough[\s\S]*Tone: Talk like a pirate\./);
  });
  it('keeps the app\'s fixed formats out of the style', () => {
    const s = buildStyleSection({ language: 'French', replyLength: 'medium', tone: null });
    expect(s).toContain('"@Name: task"');
    expect(s).toMatch(/SAY:, ASK:, THEN and DONE stay in English/);
  });
});

describe('buildPersonaAppend', () => {
  it('includes the style section', async () => {
    expect(buildPersonaAppend({ ...agent, language: 'German' }, '/m/MEMORY.md', 'Derek')).toMatch(/# Style\n- Language: reply in German\./);
  });
  it('includes name, persona and memory path', async () => {
    const s = buildPersonaAppend(agent, '/data/agents/a1/MEMORY.md', 'Derek');
    expect(s).toContain('Reviewer');
    expect(s).toContain('You review code harshly.');
    expect(s).toContain('/data/agents/a1/MEMORY.md');
  });
  it('names the user and asks for @Name when talking to them', async () => {
    const s = buildPersonaAppend(agent, '/data/agents/a1/MEMORY.md', 'Derek Fung');
    expect(s).toMatch(/# The user\nThe user's name is Derek Fung\./);
    expect(s).toContain('@Derek Fung');
    expect(s).toContain('"[Derek Fung]: ..."');
  });
  it('points the agent at its AGENT.md next to the memory file and says edits need approval', async () => {
    const s = buildPersonaAppend(agent, '/data/agents/a1/MEMORY.md', 'Derek');
    expect(s).toContain('/data/agents/a1/AGENT.md');
    expect(s).toMatch(/approval/i);
    expect(s).toMatch(/frontmatter/i);
  });
});

describe('buildFirstTurnPrompt', () => {
  it('prefixes memory when present', async () => {
    const s = buildFirstTurnPrompt('- lesson one', 'hello');
    expect(s.indexOf('- lesson one')).toBeLessThan(s.indexOf('hello'));
    expect(s).toContain('MEMORY.md');
  });
  it('returns the user prompt untouched when memory is empty', async () => {
    expect(buildFirstTurnPrompt(null, 'hello')).toBe('hello');
    expect(buildFirstTurnPrompt('   ', 'hello')).toBe('hello');
  });
});

describe('DM task choices', () => {
  const NEVER = 'Never ask a question and write a TASK block in the same reply.';
  it('teaches the Manager OPTION lines and not PICK', () => {
    const t = taskLines(true).join('\n');
    for (const s of ['OPTION: Quick fix | ', 'list_agents', 'one question at a time', 'Never yourself', NEVER]) expect(t).toContain(s);
    expect(t).not.toContain('PICK:');
  });
  it('teaches other agents PICK lines and not OPTION', () => {
    const t = taskLines(false).join('\n');
    for (const s of ['PICK: here', 'PICK: channel', 'one question at a time', NEVER]) expect(t).toContain(s);
    expect(t).not.toContain('OPTION:');
  });
  it('asks for one question per card, for both roles', () => {
    for (const m of [true, false]) expect(taskLines(m).join('\n')).toContain('one question per card');
  });
  it('reminds both to ask one question at a time', () => {
    expect(taskReminder(true)).toContain('one question at a time');
    expect(taskReminder(false)).toContain('one question at a time');
  });
});
