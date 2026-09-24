import { describe, expect, it } from 'vitest';
import { buildFirstTurnPrompt, buildPersonaAppend } from '../src/prompt.ts';
import type { Agent } from 'shared';

const agent: Agent = {
  id: 'a1', name: 'Reviewer', slug: 'reviewer', avatar: '🧐', description: '', persona: 'You review code harshly.',
  model: null, workingDir: '/tmp/w', isolation: 'dir', repoPath: null, branch: null,
  disallowedTools: [], askPatterns: [], alwaysAllow: [], maxBudgetUsd: null,
  createdAt: '', updatedAt: '',
};

describe('buildPersonaAppend', () => {
  it('includes name, persona and memory path', () => {
    const s = buildPersonaAppend(agent, '/data/agents/a1/MEMORY.md');
    expect(s).toContain('Reviewer');
    expect(s).toContain('You review code harshly.');
    expect(s).toContain('/data/agents/a1/MEMORY.md');
  });
  it('points the agent at its AGENT.md next to the memory file and says edits need approval', () => {
    const s = buildPersonaAppend(agent, '/data/agents/a1/MEMORY.md');
    expect(s).toContain('/data/agents/a1/AGENT.md');
    expect(s).toMatch(/approval/i);
    expect(s).toMatch(/frontmatter/i);
  });
});

describe('buildFirstTurnPrompt', () => {
  it('prefixes memory when present', () => {
    const s = buildFirstTurnPrompt('- lesson one', 'hello');
    expect(s.indexOf('- lesson one')).toBeLessThan(s.indexOf('hello'));
    expect(s).toContain('MEMORY.md');
  });
  it('returns the user prompt untouched when memory is empty', () => {
    expect(buildFirstTurnPrompt(null, 'hello')).toBe('hello');
    expect(buildFirstTurnPrompt('   ', 'hello')).toBe('hello');
  });
});
