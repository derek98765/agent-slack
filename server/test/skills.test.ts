import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Agent } from 'shared';
import { parseAgentFile, serializeAgent } from '../src/agents.ts';
import { buildPersonaAppend } from '../src/prompt.ts';
import { buildOptions } from '../src/runner.ts';
import { agentSkills, expandHome, inspectSkillFolder, tildify } from '../src/skills.ts';

const tmp = (p: string) => mkdtempSync(join(tmpdir(), p));
const skill = (dir: string, name: string, front: string) => {
  mkdirSync(join(dir, name), { recursive: true });
  writeFileSync(join(dir, name, 'SKILL.md'), `---\n${front}\n---\nBody`);
  return join(dir, name);
};
const agent: Agent = {
  id: 'a1', name: 'Bot', slug: 'bot', avatar: '', description: '', persona: '', language: null, replyLength: 'medium', tone: null, engine: 'claude', model: null, sandbox: 'workspace-write', networkAccess: false, mindId: null,
  disallowedTools: [], askPatterns: [], alwaysAllow: [], maxBudgetUsd: null, createdAt: '', updatedAt: '',
};

describe('skill folders', () => {
  it('reads one skill, or each skill in a folder of them, and says when a folder holds none', () => {
    const root = tmp('skills-');
    const pdf = skill(root, 'pdf', 'name: pdf\ndescription: Read PDFs');
    skill(root, 'deploy', 'description: >\n  Ship it\n  now');
    mkdirSync(join(root, 'not-a-skill'));
    expect(inspectSkillFolder(pdf).skills.map((s) => s.name)).toEqual(['pdf']);
    expect(inspectSkillFolder(root).skills.map((s) => [s.name, s.description])).toEqual([['deploy', 'Ship it now'], ['pdf', 'Read PDFs']]);
    expect(inspectSkillFolder(join(root, 'not-a-skill')).error).toMatch(/No SKILL.md/);
    expect(inspectSkillFolder(join(root, 'gone')).error).toMatch(/Not found/);
    // A skill in two picked folders counts once.
    expect(agentSkills([root, pdf]).map((s) => s.name)).toEqual(['deploy', 'pdf']);
  });

  it('stores paths under home as ~/…, so both laptops read them', () => {
    expect(tildify('/Users/d/.codex/skills', '/Users/d')).toBe('~/.codex/skills');
    expect(expandHome('~/.codex/skills', '/Users/d')).toBe('/Users/d/.codex/skills');
    expect(tildify('/opt/skills', '/Users/d')).toBe('/opt/skills');
  });
});

describe('an agent\'s skills', () => {
  it('round-trip through AGENT.md, and are left out of the file when there are none', () => {
    expect(serializeAgent({ ...agent, skills: [] })).not.toContain('skills');
    expect(parseAgentFile('a1', serializeAgent({ ...agent, skills: ['~/.codex/skills'] })).skills).toEqual(['~/.codex/skills']);
  });

  it('are listed in the prompt of every engine that works on this Mac, not a Mind\'s', () => {
    const root = tmp('skills-');
    skill(root, 'pdf', 'description: Read PDFs');
    for (const engine of ['claude', 'codex', 'gemini', 'grok'] as Agent['engine'][]) {
      const s = buildPersonaAppend({ ...agent, engine, skills: [root] }, '/m/MEMORY.md', 'D');
      expect(s).toContain('# Skills');
      expect(s).toContain(`- pdf: Read PDFs (${join(root, 'pdf', 'SKILL.md')})`);
    }
    expect(buildPersonaAppend({ ...agent, skills: [root] }, '/m/MEMORY.md', 'D').indexOf('# Skills')).toBeGreaterThan(0);
    expect(buildPersonaAppend(agent, '/m/MEMORY.md', 'D')).not.toContain('# Skills');
  });

  it('are readable by Claude without an approval', () => {
    const base = { agent: { ...agent, skills: ['/opt/skills'] }, cwd: tmpdir(), prompt: 'x', sessionId: null, userName: 'D', memoryDir: tmp('m-'), onEvent: () => {} };
    expect(buildOptions(base).additionalDirectories).toContain('/opt/skills');
  });
});
