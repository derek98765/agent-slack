import { describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BUILT_IN_TEMPLATES, OPSTACK_TEMPLATES, TEMPLATE_CATEGORIES, type AgentTemplate } from 'shared';
import { openTestDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { TurnCoordinator } from '../src/turns.ts';
import { Orchestrator } from '../src/orchestrator.ts';
import { ApprovalBroker } from '../src/permissions.ts';
import { createApp } from '../src/app.ts';
import { ProfileStore } from '../src/profile.ts';
import { ensureAdmin } from '../src/admin.ts';

async function setup(opts: { codex?: boolean; codexDir?: string } = {}) {
  const db = await openTestDb();
  const bus = new EventBus();
  await ensureAdmin(db);
  const dataDir = mkdtempSync(join(tmpdir(), 'data-'));
  const approvals = new ApprovalBroker({ db, bus });
  const run = async () => ({ text: 'hi', blocks: [], sessionId: 's', costUsd: 0, error: null });
  const turns = new TurnCoordinator({ db, bus, run, dataDir, approvals });
  const orchestrator = new Orchestrator({ db, bus, turns, userName: 'Derek' });
  const codex = opts.codex ?? true;
  const engines = () => ({
    codex: { available: codex, version: null, authMode: null, models: [], reason: codex ? null : 'not installed' },
    minds: { available: true, version: '1', reason: null, minds: [
      { mindId: 'm1', name: 'Luna', model: 'gpt', isEnabled: true },
      { mindId: 'm2', name: 'Scout', model: null, isEnabled: false },
    ] },
  });
  const app = createApp({ db, bus, turns, orchestrator, approvals, dataDir, importDir: join(dataDir, 'none'), codexImportDir: opts.codexDir ?? join(dataDir, 'none'),
    profile: new ProfileStore(db, dataDir, () => 'derek'), engines });
  const call = (method: string, url: string, body?: unknown) =>
    app.request(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { db, dataDir, call };
}

describe('stage 30: templates and teams', () => {
  it('ships the eight templates, each in a category, with unique ids and names', () => {
    expect(BUILT_IN_TEMPLATES.map((t) => t.id)).toEqual(['design-engineer', 'qa-reviewer', 'visual-designer', 'bug-fixer', '2d-artist', '3d-artist', 'video-animator', 'ppt-designer']);
    expect(new Set(BUILT_IN_TEMPLATES.map((t) => t.name.toLowerCase())).size).toBe(8);
    expect(TEMPLATE_CATEGORIES).toEqual(['Build', 'Design', 'Creative', 'QA']);
    for (const t of BUILT_IN_TEMPLATES) expect(TEMPLATE_CATEGORIES).toContain(t.category);
    for (const c of TEMPLATE_CATEGORIES) expect(BUILT_IN_TEMPLATES.some((t) => t.category === c)).toBe(true);
    expect(BUILT_IN_TEMPLATES.filter((t) => t.engine === 'codex').map((t) => t.id)).toEqual(['2d-artist']);
    expect(Object.fromEntries(BUILT_IN_TEMPLATES.map((t) => [t.id, t.portrait]))).toEqual({
      'design-engineer': 'derek-fung.webp', 'qa-reviewer': 'tung-gor.webp', 'visual-designer': 'keung-mak.webp',
      'bug-fixer': 'chris-wong.webp', '2d-artist': 'venus-lau-1.webp', '3d-artist': 'neville-yiu.webp', 'video-animator': 'felix-wong.webp',
      'ppt-designer': 'van-chow.webp',
    });
    const byId = (id: string) => BUILT_IN_TEMPLATES.find((t) => t.id === id)!;
    expect(byId('3d-artist').portrait).toBe('neville-yiu.webp');
    expect(byId('ppt-designer')).toMatchObject({ name: 'Ppt Designer', category: 'Creative', portrait: 'van-chow.webp', skills: ['~/.claude/skills/standard-ppt-slides', '~/.claude/skills/editorial-ppt-slides'] });
    expect(byId('bug-fixer')).toMatchObject({ name: 'Bug Fixer', category: 'Build', portrait: 'chris-wong.webp', model: 'sonnet' });
    expect(byId('bug-fixer').skills.length).toBeGreaterThan(0);
    expect(BUILT_IN_TEMPLATES.filter((t) => t.needsEngine).map((t) => [t.id, t.needsEngine])).toEqual([['2d-artist', 'codex']]);
  });

  it("takes the opstack templates' instructions, skills and limits from opstack, as portable references", () => {
    const byId = (id: string) => BUILT_IN_TEMPLATES.find((t) => t.id === id)!;
    for (const id of ['design-engineer', 'qa-reviewer', 'visual-designer']) {
      const t = byId(id);
      expect(t.persona).toBe(OPSTACK_TEMPLATES[id as keyof typeof OPSTACK_TEMPLATES].persona);
      expect(t.skills.length).toBeGreaterThan(0);
      // Stored so they work on both laptops: the global skill's name, never a machine's own path.
      for (const s of t.skills) expect(s).toMatch(/^~\/\.claude\/skills\/[\w.-]+$/);
      expect(t.useChrome).toBe(true);
      // opstack's shared-memory section stays there: the app keeps each agent's notes itself.
      expect(t.persona).not.toMatch(/agent-memory|~\/Projects|\/Users\//);
    }
    expect(byId('qa-reviewer').disallowedTools).toEqual(['Edit', 'NotebookEdit']);
    for (const id of ['2d-artist', '3d-artist']) expect(byId(id)).toMatchObject({ skills: [], useChrome: false });
    expect(byId('video-animator')).toMatchObject({
      skills: ['~/.claude/skills/direct-motion-video', '~/.claude/skills/hyperframes', '~/.claude/skills/hyperframes-cli'],
      useChrome: false,
    });
  });

  it('lists only the built-in templates, even with old files in data/templates', async () => {
    const { dataDir, call } = await setup();
    mkdirSync(join(dataDir, 'templates', 'bard'), { recursive: true });
    writeFileSync(join(dataDir, 'templates', 'bard', 'AGENT.md'), '---\nname: Bard\ndescription: sings\n---\nSing.\n');
    const list = (await (await call('GET', '/api/templates')).json()) as { templates: AgentTemplate[]; packs?: unknown };
    expect(list.templates.map((t) => t.id)).toEqual(BUILT_IN_TEMPLATES.map((t) => t.id));
    expect(list.packs).toBeUndefined();
    expect((await call('POST', '/api/templates', { agentId: 'pm' })).status).toBe(404);
    // Team packs are gone (stage 51).
    expect((await call('POST', '/api/packs/web-app', { title: 'x', workspaceId: 'w' })).status).toBe(404);
  });

  it("reports each agent's latest reply in any conversation", async () => {
    const { db, call } = await setup();
    const a = db.createAgent({ name: 'Scout', persona: '' });
    db.createAgent({ name: 'Idle', persona: '' });
    const dm = await db.createConversation({ kind: 'direct', title: 'Scout' });
    const ch = await db.createConversation({ kind: 'group', title: 'room' });
    await db.addMember(dm.id, a.id);
    await db.addMember(ch.id, a.id);
    await db.insertMessage({ conversationId: dm.id, sender: 'agent', agentId: a.id, text: 'one' });
    await new Promise((r) => setTimeout(r, 5));
    const last = await db.insertMessage({ conversationId: ch.id, sender: 'agent', agentId: a.id, text: 'two' });
    await db.insertMessage({ conversationId: ch.id, sender: 'user', text: "later, but from the user" });
    const out = (await (await call('GET', '/api/agents-last-used')).json()) as Record<string, string>;
    expect(out).toEqual({ [a.id]: last.createdAt });
  });
});

describe('stage 30: import from Codex and Minds', () => {
  const codexDir = () => {
    const dir = mkdtempSync(join(tmpdir(), 'codex-agents-'));
    writeFileSync(join(dir, 'explorer.toml'), 'name = "explorer"\ndescription = "Read-only exploration"\nmodel = "gpt-6"\nmodel_reasoning_effort = "high"\nsandbox_mode = "read-only"\ndeveloper_instructions = """\nFind evidence.\n"""\n');
    writeFileSync(join(dir, 'plain.toml'), 'description = "No name"\n');
    writeFileSync(join(dir, 'broken.toml'), 'name = ');
    writeFileSync(join(dir, 'notes.md'), '# not an agent');
    return dir;
  };

  it('lists and imports Codex custom agents as Codex agents', async () => {
    const dir = codexDir();
    const { db, call } = await setup({ codexDir: dir });
    const list = (await (await call('GET', '/api/import/agents?source=codex')).json()) as { file: string; name: string; model: string | null }[];
    expect(list.map((c) => [c.file, c.name, c.model])).toEqual([['explorer.toml', 'explorer', 'gpt-6'], ['plain.toml', 'plain', null]]);
    const res = await call('POST', '/api/import/agents', { source: 'codex', files: ['explorer.toml'] });
    expect(res.status).toBe(201);
    const agent = db.listAgents().find((a) => a.name === 'explorer')!;
    expect(agent).toMatchObject({ engine: 'codex', model: 'gpt-6', reasoningEffort: 'high', sandbox: 'read-only', persona: 'Find evidence.', description: 'Read-only exploration' });
    expect((await call('POST', '/api/import/agents', { source: 'codex', files: ['broken.toml'] })).status).toBe(400);
    expect((await call('POST', '/api/import/agents', { source: 'codex', files: ['../x.toml'] })).status).toBe(400);
  });

  it('refuses a Codex import when Codex is not on this Mac', async () => {
    const { call } = await setup({ codex: false, codexDir: codexDir() });
    expect((await call('POST', '/api/import/agents', { source: 'codex', files: ['explorer.toml'] })).status).toBe(400);
  });

  it('adds Minds as agents with a DM, once each, numbering a name in use', async () => {
    const { db, call } = await setup();
    db.createAgent({ name: 'Luna', persona: '' });
    const before = (await (await call('GET', '/api/import/minds')).json()) as { available: boolean; minds: { mindId: string; imported: boolean }[] };
    expect(before.available).toBe(true);
    expect(before.minds.map((m) => m.imported)).toEqual([false, false]);
    const out = (await (await call('POST', '/api/import/minds', { mindIds: ['m1'] })).json()) as { created: { id: string; name: string; engine: string; mindId: string }[] };
    expect(out.created).toEqual([expect.objectContaining({ name: 'Luna 2', engine: 'minds', mindId: 'm1' })]);
    expect((await db.conversationsForAgent(out.created[0].id)).some((c) => c.kind === 'direct')).toBe(true);
    const again = (await (await call('POST', '/api/import/minds', { mindIds: ['m1'] })).json()) as { created: unknown[]; skipped: string[] };
    expect(again).toEqual({ created: [], skipped: ['Luna'] });
    const after = (await (await call('GET', '/api/import/minds')).json()) as { minds: { imported: boolean }[] };
    expect(after.minds.map((m) => m.imported)).toEqual([true, false]);
    expect((await call('POST', '/api/import/minds', { mindIds: ['nope'] })).status).toBe(400);
    expect((await call('POST', '/api/import/minds', { mindIds: [] })).status).toBe(400);
  });
});
