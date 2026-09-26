import { describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BUILT_IN_TEMPLATES, nextFreeName, TEAM_PACKS, type Agent, type AgentTemplate, type ConversationWithMembers } from 'shared';
import { openTestDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { TurnCoordinator } from '../src/turns.ts';
import { Orchestrator } from '../src/orchestrator.ts';
import { ApprovalBroker } from '../src/permissions.ts';
import { createApp } from '../src/app.ts';
import { ProfileStore } from '../src/profile.ts';
import { ensurePm } from '../src/seed.ts';

async function setup(codex = true) {
  const db = (await openTestDb());
  const bus = new EventBus();
  (await ensurePm(db));
  const dataDir = mkdtempSync(join(tmpdir(), 'data-'));
  mkdirSync(join(dataDir, 'workspace'));
  const ws = (await db.createWorkspace({ name: 'Default', path: join(dataDir, 'workspace') }));
  const approvals = new ApprovalBroker({ db, bus });
  const run = async () => ({ text: 'hi', blocks: [], sessionId: 's', costUsd: 0, error: null });
  const turns = new TurnCoordinator({ db, bus, run, dataDir, approvals });
  const orchestrator = new Orchestrator({ db, bus, turns, userName: 'Derek' });
  const engines = () => ({ codex: { available: codex, version: null, authMode: null, models: [], reason: codex ? null : 'not installed' } });
  const app = createApp({ db, bus, turns, orchestrator, approvals, dataDir, importDir: join(dataDir, 'none'), profile: new ProfileStore(db, dataDir, () => 'derek'), engines });
  const call = (method: string, url: string, body?: unknown) =>
    app.request(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { db, ws, dataDir, call };
}

type Pack = { conversation: ConversationWithMembers; created: Agent[]; reused: Agent[] };

describe('stage 24: templates', () => {
  it('ships 15 built-in templates in named groups with unique ids and names, and packs that point at them', async () => {
    expect(BUILT_IN_TEMPLATES).toHaveLength(15);
    expect(new Set(BUILT_IN_TEMPLATES.map((t) => t.id)).size).toBe(15);
    expect(new Set(BUILT_IN_TEMPLATES.map((t) => t.name.toLowerCase())).size).toBe(15);
    for (const p of TEAM_PACKS) for (const id of p.templateIds) expect(BUILT_IN_TEMPLATES.some((t) => t.id === id)).toBe(true);
    expect(BUILT_IN_TEMPLATES.filter((t) => t.engine === 'codex').map((t) => t.id)).toEqual(['image-artist']);
  });

  it('numbers a clashing name, ignoring case and punctuation', async () => {
    expect(nextFreeName('QA Tester', ['PM'])).toBe('QA Tester');
    expect(nextFreeName('QA Tester', ['qa tester'])).toBe('QA Tester 2');
    expect(nextFreeName('Code Reviewer', ['code-reviewer', 'Code Reviewer 2'])).toBe('Code Reviewer 3');
  });

  it('lists built-in templates then yours from data/templates, and saves an agent as a template', async () => {
    const { db, dataDir, call } = (await setup());
    mkdirSync(join(dataDir, 'templates', 'bard'), { recursive: true });
    writeFileSync(join(dataDir, 'templates', 'bard', 'AGENT.md'), '---\nname: Bard\ndescription: sings\nmodel: haiku\n---\nSing.\n');
    mkdirSync(join(dataDir, 'templates', 'broken'));
    writeFileSync(join(dataDir, 'templates', 'broken', 'AGENT.md'), 'no frontmatter');

    const list = (await (await call('GET', '/api/templates')).json()) as { templates: AgentTemplate[]; packs: unknown[] };
    expect(list.templates.slice(0, 15).every((t) => t.builtIn)).toBe(true);
    expect(list.templates.slice(15)).toEqual([expect.objectContaining({ id: 'user:bard', builtIn: false, group: 'Yours', name: 'Bard', persona: 'Sing.', model: 'haiku' })]);
    expect(list.packs).toHaveLength(4);

    const agent = db.createAgent({ name: 'Scout', avatar: 'file:avatar.png', persona: 'Look around.', alwaysAllow: ['Bash(ls)'] });
    const res = await call('POST', '/api/templates', { agentId: agent.id });
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ id: 'user:scout', name: 'Scout', avatar: '', persona: 'Look around.' });
    // A second save of the same name gets its own folder.
    expect(await (await call('POST', '/api/templates', { agentId: agent.id })).json()).toMatchObject({ id: 'user:scout-2' });
    const again = (await (await call('GET', '/api/templates')).json()) as { templates: AgentTemplate[] };
    expect(again.templates.filter((t) => !t.builtIn).map((t) => t.id)).toEqual(['user:bard', 'user:scout', 'user:scout-2']);
    expect((await call('POST', '/api/templates', { agentId: 'nope' })).status).toBe(400);
  });
});

describe('stage 24: team packs', () => {
  it('creates the agents with DMs and a channel with the PM as orchestrator, members', async () => {
    const { db, ws, call } = (await setup());
    const res = await call('POST', '/api/packs/web-app', { title: 'shop', workspaceId: ws.id, mode: 'discuss' });
    expect(res.status).toBe(201);
    const out = (await res.json()) as Pack;
    expect(out.created.map((a) => a.name)).toEqual(['UI/UX Designer', 'Frontend Engineer', 'Backend Engineer', 'Code Reviewer', 'QA Tester']);
    expect(out.reused).toEqual([]);
    expect(out.conversation).toMatchObject({ title: 'shop', kind: 'group', orchestratorId: 'pm', mode: 'discuss', workspaceId: ws.id });
    expect(out.conversation.members.map((m) => m.name).sort()).toEqual(['Backend Engineer', 'Code Reviewer', 'Frontend Engineer', 'PM', 'QA Tester', 'UI/UX Designer']);
    const reviewer = out.created.find((a) => a.name === 'Code Reviewer')!;
    expect(reviewer).toMatchObject({ model: 'opus', disallowedTools: ['Edit', 'Write', 'MultiEdit', 'NotebookEdit'], avatar: '🦉' });
    for (const a of out.created) expect((await db.conversationsForAgent(a.id)).some((c) => c.kind === 'direct')).toBe(true);
  });

  it('reuses an agent with the same name (any case) instead of copying it', async () => {
    const { db, ws, call } = (await setup());
    const mine = db.createAgent({ name: 'code reviewer', persona: 'mine' });
    const out = (await (await call('POST', '/api/packs/solo', { title: 'build', workspaceId: ws.id })).json()) as Pack;
    expect(out.created.map((a) => a.name)).toEqual(['Full-stack Builder']);
    expect(out.reused.map((a) => a.id)).toEqual([mine.id]);
    expect(out.conversation.members.map((m) => m.id)).toContain(mine.id);
    expect(db.listAgents().filter((a) => a.name.toLowerCase() === 'code reviewer')).toHaveLength(1);
  });

  it('runs the Codex template on Claude when Codex is not available', async () => {
    const off = (await setup(false));
    const out = (await (await off.call('POST', '/api/packs/landing', { title: 'lp', workspaceId: off.ws.id })).json()) as Pack;
    expect(out.created.find((a) => a.name === 'Image artist')).toMatchObject({ engine: 'claude', model: null });
    const on = (await setup(true));
    const out2 = (await (await on.call('POST', '/api/packs/landing', { title: 'lp', workspaceId: on.ws.id })).json()) as Pack;
    expect(out2.created.find((a) => a.name === 'Image artist')).toMatchObject({ engine: 'codex' });
  });

  it('checks the request before creating anything', async () => {
    const { db, ws, call } = (await setup());
    const before = db.listAgents().length;
    expect((await call('POST', '/api/packs/nope', { title: 'x', workspaceId: ws.id })).status).toBe(404);
    expect((await call('POST', '/api/packs/solo', { title: ' ', workspaceId: ws.id })).status).toBe(400);
    expect((await call('POST', '/api/packs/solo', { title: 'x', workspaceId: 'nope' })).status).toBe(400);
    expect((await call('POST', '/api/packs/solo', { title: 'x', workspaceId: ws.id, mode: 'chat' })).status).toBe(400);
    expect(db.listAgents()).toHaveLength(before);
  });
});
