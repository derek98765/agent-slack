import { describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BUILT_IN_TEMPLATES, TEAM_PACKS, TEMPLATE_CATEGORIES, type AgentTemplate } from 'shared';
import { openTestDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { TurnCoordinator } from '../src/turns.ts';
import { Orchestrator } from '../src/orchestrator.ts';
import { ApprovalBroker } from '../src/permissions.ts';
import { createApp } from '../src/app.ts';
import { ProfileStore } from '../src/profile.ts';
import { ensurePm } from '../src/seed.ts';

async function setup() {
  const db = await openTestDb();
  const bus = new EventBus();
  await ensurePm(db);
  const dataDir = mkdtempSync(join(tmpdir(), 'data-'));
  const approvals = new ApprovalBroker({ db, bus });
  const run = async () => ({ text: 'hi', blocks: [], sessionId: 's', costUsd: 0, error: null });
  const turns = new TurnCoordinator({ db, bus, run, dataDir, approvals });
  const orchestrator = new Orchestrator({ db, bus, turns, userName: 'Derek' });
  const engines = () => ({ codex: { available: true, version: null, authMode: null, models: [], reason: null } });
  const app = createApp({ db, bus, turns, orchestrator, approvals, dataDir, importDir: join(dataDir, 'none'), profile: new ProfileStore(db, dataDir, () => 'derek'), engines });
  const call = (method: string, url: string, body?: unknown) =>
    app.request(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { db, dataDir, call };
}

describe('stage 30: templates and teams', () => {
  it('ships 12 built-in templates, each in a category, with unique ids and names', () => {
    expect(BUILT_IN_TEMPLATES).toHaveLength(12);
    expect(new Set(BUILT_IN_TEMPLATES.map((t) => t.id)).size).toBe(12);
    expect(new Set(BUILT_IN_TEMPLATES.map((t) => t.name.toLowerCase())).size).toBe(12);
    for (const t of BUILT_IN_TEMPLATES) expect(TEMPLATE_CATEGORIES).toContain(t.category);
    for (const c of TEMPLATE_CATEGORIES) expect(BUILT_IN_TEMPLATES.some((t) => t.category === c)).toBe(true);
    expect(BUILT_IN_TEMPLATES.filter((t) => t.engine === 'codex').map((t) => t.id)).toEqual(['image-artist']);
    expect(BUILT_IN_TEMPLATES.find((t) => t.id === 'reviewer')?.disallowedTools).toContain('Edit');
  });

  it("builds every team from real template ids", () => {
    expect(TEAM_PACKS.map((p) => p.id)).toEqual(['web-app', 'landing', 'discovery', 'content']);
    for (const p of TEAM_PACKS) {
      expect(p.templateIds.length).toBeGreaterThan(1);
      for (const id of p.templateIds) expect(BUILT_IN_TEMPLATES.some((t) => t.id === id)).toBe(true);
    }
  });

  it('lists only the built-in templates, even with old files in data/templates', async () => {
    const { dataDir, call } = await setup();
    mkdirSync(join(dataDir, 'templates', 'bard'), { recursive: true });
    writeFileSync(join(dataDir, 'templates', 'bard', 'AGENT.md'), '---\nname: Bard\ndescription: sings\n---\nSing.\n');
    const list = (await (await call('GET', '/api/templates')).json()) as { templates: AgentTemplate[]; packs: unknown[] };
    expect(list.templates.map((t) => t.id)).toEqual(BUILT_IN_TEMPLATES.map((t) => t.id));
    expect(list.packs).toHaveLength(4);
    expect((await call('POST', '/api/templates', { agentId: 'pm' })).status).toBe(404);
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
