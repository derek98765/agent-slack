import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BUILT_IN_TEMPLATES, type Agent } from 'shared';
import { parseAgentFile, serializeAgent } from '../src/agents.ts';
import { buildPersonaAppend } from '../src/prompt.ts';
import { buildOptions } from '../src/runner.ts';
import { agentSkills, BUNDLE_DIR, expandHome, inspectSkillFolder, resolveSkillDir, skillReadDirs, skillsSection, tildify } from '../src/skills.ts';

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

describe('bundled skills (stage 51)', () => {
  // A laptop with only `mine` in ~/.claude/skills, and a bundle with `mine` and `theirs`.
  const home = tmp('home-');
  const own = skill(join(home, '.claude', 'skills'), 'mine', 'description: My own copy');
  const bundle = tmp('bundle-');
  skill(join(bundle, 'skills'), 'mine', 'description: Bundled copy');
  const theirs = skill(join(bundle, 'skills'), 'theirs', 'description: Only bundled');
  writeFileSync(join(bundle, 'skills', 'conventions.md'), 'shared rules');

  it("use the user's own skill when the laptop has it, else the copy that comes with the app", () => {
    expect(resolveSkillDir('~/.claude/skills/mine', home, bundle)).toEqual({ dir: own, bundled: false });
    expect(resolveSkillDir('~/.claude/skills/theirs', home, bundle)).toEqual({ dir: theirs, bundled: true });
    // Not bundled either: the stored folder, which the form reports as missing.
    expect(resolveSkillDir('~/.claude/skills/nobody', home, bundle)).toEqual({ dir: join(home, '.claude', 'skills', 'nobody'), bundled: false });
    // Only the `~/.claude/skills/<name>` form falls back; any other folder is itself.
    expect(resolveSkillDir('/opt/theirs', home, bundle)).toEqual({ dir: '/opt/theirs', bundled: false });
    expect(inspectSkillFolder('~/.claude/skills/theirs', home, bundle)).toMatchObject({ path: '~/.claude/skills/theirs', bundled: true, error: null,
      skills: [{ name: 'theirs', description: 'Only bundled', path: theirs }] });
    expect(inspectSkillFolder('~/.claude/skills/nobody', home, bundle).error).toMatch(/Not found/);
    expect(agentSkills(['~/.claude/skills/mine', '~/.claude/skills/theirs'], home, bundle).map((s) => s.path)).toEqual([own, theirs]);
  });

  it('let the agent read the whole bundle, since bundled skills point to their siblings', () => {
    expect(skillReadDirs(['~/.claude/skills/mine', '~/.claude/skills/theirs', '/opt/x'], home, bundle)).toEqual([own, '/opt/x', bundle]);
    expect(skillReadDirs(['~/.claude/skills/mine'], home, bundle)).toEqual([own]);
  });

  it('tell the agent where <bundle> is, when a skill or its persona uses it', () => {
    const [bundled] = agentSkills(['~/.claude/skills/theirs'], home, bundle);
    const line = `\`<bundle>\` in your persona and in skill files means ${bundle}, the skills that come with this app.`;
    expect(skillsSection([bundled], '', bundle)).toContain(line);
    const personaOnly = skillsSection([], 'Read `<bundle>/skills/conventions.md`.', bundle);
    expect(personaOnly[0]).toBe('# Skills');
    expect(personaOnly).toContain(line);
    // The user's own copy comes first, in the persona-only case too.
    for (const s of [personaOnly, skillsSection([bundled], '', bundle)]) {
      expect(s.join('\n')).toMatch(/Your own copy comes first: for `<bundle>\/skills\/…` and `<bundle>\/references\/…`, read `~\/\.claude\/skills\/…`/);
    }
    expect(skillsSection(agentSkills(['~/.claude/skills/mine'], home, bundle), '', bundle).join('\n')).not.toContain('<bundle>');
  });

  it('ship in the repo for every skill the opstack templates name', () => {
    for (const t of BUILT_IN_TEMPLATES) for (const s of t.skills) {
      const name = s.replace('~/.claude/skills/', '');
      expect(existsSync(join(BUNDLE_DIR, 'skills', name, 'SKILL.md')), name).toBe(true);
    }
    // What they point to is bundled too, and the copies name no ~/.claude path.
    expect(existsSync(join(BUNDLE_DIR, 'skills', 'conventions.md'))).toBe(true);
    expect(readFileSync(join(BUNDLE_DIR, 'skills', 'qa-review', 'SKILL.md'), 'utf8')).toContain('<bundle>/skills/conventions.md');
    expect(readFileSync(join(BUNDLE_DIR, 'skills', 'qa-review', 'SKILL.md'), 'utf8')).not.toContain('~/.claude/');
  });
});
