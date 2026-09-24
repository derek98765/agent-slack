import { describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../src/db.ts';
import { ImportError, importAgents, listCandidates, mapSubagent } from '../src/importer.ts';

const REALISTIC = `---
name: audit-reporter
description: Professional UX/UI audit agent. Runs a full audit and deploys the report.
model: claude-sonnet-4-6
tools: Bash, Read, Write, Edit, Glob, Grep, WebFetch
skills:
  - ux-audit
  - generate-audit-report
---

You are a senior UX/UI designer with 10+ years of experience.

## Workflow
1. Audit.
`;

describe('mapSubagent', () => {
  it('maps name, description, model and body; drops tools and skills', () => {
    const m = mapSubagent(REALISTIC, 'fallback');
    expect(m).toMatchObject({ name: 'audit-reporter', description: 'Professional UX/UI audit agent. Runs a full audit and deploys the report.', model: 'claude-sonnet-4-6', disallowedTools: [], askPatterns: ['Bash(rm *)', 'Bash(git push *)'] });
    expect(m.persona.startsWith('You are a senior UX/UI designer')).toBe(true);
    expect(m.persona).toContain('## Workflow');
    expect(m).not.toHaveProperty('tools');
  });

  it('treats inherit as no model, accepts comma-string disallowedTools, and falls back to description or filename', () => {
    expect(mapSubagent('---\nname: x\nmodel: inherit\ndisallowedTools: WebSearch, WebFetch\ndescription: does x\n---\n', 'f'))
      .toMatchObject({ model: null, disallowedTools: ['WebSearch', 'WebFetch'], persona: 'does x' });
    expect(mapSubagent('just a persona, no frontmatter', 'my-agent')).toMatchObject({ name: 'my-agent', persona: 'just a persona, no frontmatter', model: null });
  });
});

function folder() {
  const dir = mkdtempSync(join(tmpdir(), 'claude-agents-'));
  writeFileSync(join(dir, 'audit-reporter.md'), REALISTIC);
  writeFileSync(join(dir, 'planner.md'), '---\nname: Planner\ndescription: plans\n---\nPlan things.\n');
  writeFileSync(join(dir, 'notes.txt'), 'not an agent');
  return dir;
}

describe('listCandidates / importAgents', () => {
  it('lists .md files sorted, flags names that already exist, and imports the rest with direct chats', () => {
    const dir = folder();
    const db = openDb(':memory:');
    db.createAgent({ name: 'planner', workingDir: '/tmp/p' });
    const list = listCandidates(dir, db.listAgents());
    expect(list.map((c) => [c.file, c.name, c.imported])).toEqual([['audit-reporter.md', 'audit-reporter', false], ['planner.md', 'Planner', true]]);
    expect(list[0].description).toMatch(/audit/);

    const r = importAgents(db, dir, ['audit-reporter.md', 'planner.md', 'missing.md'], '/tmp/work');
    expect(r.created.map((a) => a.name)).toEqual(['audit-reporter']);
    expect(r.skipped).toEqual(['planner.md', 'missing.md']);
    expect(r.created[0]).toMatchObject({ workingDir: '/tmp/work', model: 'claude-sonnet-4-6', isolation: 'dir', description: 'Professional UX/UI audit agent. Runs a full audit and deploys the report.' });
    expect(db.listConversations().map((c) => c.title)).toEqual(['audit-reporter']);
    expect(listCandidates(dir, db.listAgents()).every((c) => c.imported)).toBe(true);
    expect(listCandidates('/nonexistent/dir', [])).toEqual([]);
  });

  it('refuses paths outside the folder', () => {
    const dir = folder();
    const db = openDb(':memory:');
    expect(() => importAgents(db, dir, ['../../etc/passwd'], '/tmp')).toThrow(ImportError);
    expect(() => importAgents(db, dir, ['notes.txt'], '/tmp')).toThrow(ImportError);
    expect(db.listAgents()).toEqual([]);
  });
});
