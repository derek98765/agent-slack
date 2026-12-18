import { describe, expect, it } from 'vitest';
import { BUILT_IN_TEMPLATES } from 'shared';
import { agentIntro, agentModel, keepOrder, matchesSearch, modelLabel, roleOf, sortAgents } from '../src/agentsPage.ts';

const agents = [
  { id: 'a', name: 'bravo', createdAt: '2026-09-01T00:00:00Z' },
  { id: 'b', name: 'Alpha', createdAt: '2026-09-03T00:00:00Z' },
  { id: 'c', name: 'charlie', createdAt: '2026-09-02T00:00:00Z' },
  { id: 'd', name: 'Delta', createdAt: '2026-09-04T00:00:00Z' },
];
const names = (list: { name: string }[]) => list.map((a) => a.name);

describe('Agents page: sort', () => {
  it('sorts A–Z and Z–A ignoring case', () => {
    expect(names(sortAgents(agents, 'az', {}))).toEqual(['Alpha', 'bravo', 'charlie', 'Delta']);
    expect(names(sortAgents(agents, 'za', {}))).toEqual(['Delta', 'charlie', 'bravo', 'Alpha']);
  });

  it('sorts by last created, newest first', () => {
    expect(names(sortAgents(agents, 'created', {}))).toEqual(['Delta', 'Alpha', 'charlie', 'bravo']);
  });

  it('sorts by last used, then agents that never replied by newest', () => {
    const used = { c: '2026-09-20T10:00:00Z', a: '2026-09-25T10:00:00Z' };
    expect(names(sortAgents(agents, 'used', used))).toEqual(['bravo', 'charlie', 'Delta', 'Alpha']);
  });

  it('does not change the list it was given', () => {
    const copy = [...agents];
    sortAgents(agents, 'za', {});
    expect(agents).toEqual(copy);
  });
});

describe('Agents page: template search', () => {
  it('matches words in the name or the description, any case, all words', () => {
    const t = { name: 'Code Reviewer', description: 'Reviewer: reviews diffs for bugs, security holes' };
    expect(matchesSearch(t, '')).toBe(true);
    expect(matchesSearch(t, 'code')).toBe(true);
    expect(matchesSearch(t, 'SECURITY')).toBe(true);
    expect(matchesSearch(t, 'reviewer bugs')).toBe(true);
    expect(matchesSearch(t, 'reviewer images')).toBe(false);
  });

  it("sums up a DM's agent in one plain line, never its whole persona", () => {
    const de = BUILT_IN_TEMPLATES.find((t) => t.id === 'design-engineer')!;
    expect(agentIntro(de)).toBe(de.description);
    expect(agentIntro({ description: '', persona: de.persona })).toBe('You are design-engineer.');
    expect(agentIntro({ description: '  ', persona: '## Role\n- **Build** the [app](x.md) fast. Then test.' })).toBe('Role Build the app fast.');
    expect(agentIntro({ description: '', persona: 'No full stop here' })).toBe('No full stop here');
    expect(agentIntro({ description: '', persona: '' })).toBe('');
  });

  it('finds built-in templates by what they do', () => {
    const hits = (q: string) => BUILT_IN_TEMPLATES.filter((t) => matchesSearch(t, q)).map((t) => t.id);
    expect(hits('verdict')).toEqual(['qa-reviewer']);
    expect(hits('storyboard')).toEqual(['video-animator']);
    expect(hits('design')).toEqual(['design-engineer', 'visual-designer', 'ppt-designer']);
  });

  it('labels the model, and Codex when this Mac has none', () => {
    const noCodex = { codex: { available: false, version: null, authMode: null, models: [], reason: null } };
    expect(modelLabel({ engine: 'claude', model: 'opus' }, noCodex)).toBe('opus');
    expect(modelLabel({ engine: 'claude', model: null }, noCodex)).toBe('default');
    expect(modelLabel({ engine: 'codex', model: null }, noCodex)).toBe('Codex (not available)');
    expect(modelLabel({ engine: 'codex', model: null }, null)).toBe('Codex');
    expect(modelLabel({ engine: 'grok', model: null }, noCodex)).toBe('Grok (not available)');
  });
});

describe('Agents page: cards keep their place', () => {
  it('takes the sorted order when nothing is on screen yet', () => {
    expect(keepOrder(null, ['cos', 'a', 'b'])).toEqual(['cos', 'a', 'b']);
  });

  it('keeps the order on screen when a reply re-sorts "Last used"', () => {
    expect(keepOrder(['cos', 'a', 'b', 'c'], ['cos', 'c', 'a', 'b'])).toEqual(['cos', 'a', 'b', 'c']);
  });

  it('drops a deleted agent and puts a new one at its sorted place', () => {
    expect(keepOrder(['cos', 'a', 'b', 'c'], ['cos', 'new', 'a', 'c'])).toEqual(['cos', 'new', 'a', 'c']);
    expect(keepOrder(['cos', 'a'], ['cos', 'a', 'z'])).toEqual(['cos', 'a', 'z']);
  });
});

describe('Agents page: card text', () => {
  it('reads the role at the front of the description', () => {
    expect(roleOf('Project manager: routes work to the right agent.')).toBe('Project manager');
    expect(roleOf('reviewer: critiques plans')).toBe('Reviewer');
    expect(roleOf('Senior UX/UI designer')).toBeNull();
    expect(roleOf('')).toBeNull();
  });

  it('shows the model, else the engine', () => {
    expect(agentModel({ engine: 'claude', model: 'sonnet' })).toBe('sonnet');
    expect(agentModel({ engine: 'claude', model: null })).toBe('Claude');
    expect(agentModel({ engine: 'minds', model: null })).toBe('Minds');
  });
});

describe('admin first', () => {
  it('sortAgents keeps the admin on top in every sort', () => {
    const list = [
      { id: 'a', name: 'Alpha', createdAt: '2026-01-03' },
      { id: 'z', name: 'Zed', createdAt: '2026-01-01', admin: true },
      { id: 'b', name: 'Bravo', createdAt: '2026-01-02' },
    ];
    for (const s of ['az', 'za', 'created', 'used'] as const) expect(sortAgents(list, s, {})[0].id).toBe('z');
  });
});
