import { describe, expect, it } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BUILT_IN_TEMPLATES, currentTeamProposal, taskOfferOf, type EnginesInfo } from 'shared';
import { ensureAdmin } from '../src/admin.ts';
import { createApp } from '../src/app.ts';
import { createAppTools } from '../src/appTool.ts';
import { ensureMainChannel } from '../src/channels.ts';
import { openTestDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { Orchestrator } from '../src/orchestrator.ts';
import { ApprovalBroker } from '../src/permissions.ts';
import { ProfileStore } from '../src/profile.ts';
import type { RunTurnInput, RunTurnResult } from '../src/runner.ts';
import { resolveOptions } from '../src/taskOffers.ts';
import { TurnCoordinator } from '../src/turns.ts';

const folder = () => mkdtempSync(join(tmpdir(), 'team-skills-'));

const ppt = BUILT_IN_TEMPLATES.find((t) => t.id === 'ppt-designer')!;
const SLIDES = ['standard-ppt-slides', 'editorial-ppt-slides'];
const noCodex: EnginesInfo = { codex: { available: false, version: null, authMode: null, models: [], reason: 'not installed' } } as unknown as EnginesInfo;
const withCodex = { codex: { ...noCodex.codex, available: true } } as EnginesInfo;
const CARD = 'Sounds good.\nTASK: Sharing deck\nOPTION: Slide designer | new:ppt-designer | Has the slide skills.\nOPTION: Writer + slide designer | Wren, new:ppt-designer\nOPTION: Your team | Kim | No slide skills.\nGoal: a short deck.';

async function setup(reply = CARD, engines = noCodex) {
  const dataDir = folder();
  // An empty home folder: only the skills that come with the app are there.
  const ctx = { engines: () => engines, home: folder() };
  const db = await openTestDb(join(dataDir, 'agents'));
  const bus = new EventBus();
  await ensureAdmin(db);
  const shop = await db.createWorkspace({ name: 'Shop', path: folder() });
  const kim = db.createAgent({ name: 'Kim', description: 'Visual designer', skills: ['~/.claude/skills/polish-ui'] });
  const wren = db.createAgent({ name: 'Wren', description: 'Marketing' });
  const dm = await db.createConversation({ kind: 'direct', title: 'PM', workspaceId: null });
  await db.addMember(dm.id, 'pm');
  const calls: RunTurnInput[] = [];
  const run = async (i: RunTurnInput): Promise<RunTurnResult> => {
    calls.push(i);
    const text = i.agent.admin && i.conversationId === dm.id ? reply : 'Done.';
    return { text, blocks: [{ type: 'text', text }], sessionId: 's', costUsd: 0, error: null };
  };
  const approvals = new ApprovalBroker({ db, bus });
  const turns = new TurnCoordinator({ db, bus, run, dataDir, approvals, skills: ctx });
  const orchestrator = new Orchestrator({ db, bus, turns, userName: 'Derek' });
  const app = createApp({ db, bus, turns, orchestrator, approvals, dataDir, importDir: join(dataDir, 'none'), profile: new ProfileStore(db, dataDir, () => 'Derek'), ghSignedIn: () => false, ...ctx });
  const call = async (method: string, url: string, body?: unknown) => {
    const res = await app.request(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: res.status === 204 ? null : await res.json() };
  };
  const idle = async (id: string) => { await new Promise((r) => setTimeout(r, 40)); await orchestrator.whenIdle(id); await new Promise((r) => setTimeout(r, 40)); };
  const suggest = async () => {
    await call('POST', `/api/conversations/${dm.id}/messages`, { text: 'make slides' });
    await idle(dm.id);
    return (await db.listMessages(dm.id)).filter((m) => taskOfferOf(m)).at(-1)!;
  };
  const start = (id: string, option: number) => call('POST', `/api/messages/${id}/task/start`, { workspaceId: shop.id, option });
  const listAgents = async (channelId: string | null = null, main = false) => {
    const tool = createAppTools({ fetch: (url, init) => app.request(url, init), channelId, main }).definitions.find((t) => t.name === 'list_agents')!;
    return ((await tool.handler({}, {} as never)).content[0] as { text: string }).text;
  };
  const names = () => db.listAgents().map((a) => a.name);
  const resolve = (...who: string[]) => resolveOptions(db.listAgents(), [{ label: 'A', names: who }], ctx).filter((o) => o.label === 'A')[0];
  return { db, bus, ctx, shop, kim, wren, dm, calls, call, idle, suggest, start, listAgents, names, resolve, app };
}

describe('who the Manager can suggest', () => {
  it('uses the agent who has the skills, whatever it is called', async () => {
    const s = await setup();
    const vera = s.db.createAgent({ name: 'Vera', skills: ppt.skills });
    expect(s.resolve('new:ppt-designer')).toEqual({ label: 'A', agentIds: [vera.id], skills: { [vera.id]: SLIDES } });
    expect(await s.listAgents()).not.toContain('new:ppt-designer');
    expect(await s.listAgents()).toMatch(/Vera .*\n {2}Skills: standard-ppt-slides, editorial-ppt-slides/);
  });

  it('offers the template when nobody has them, with or without "new:"', async () => {
    const s = await setup();
    const fresh = { label: 'A', agentIds: [], adds: [{ templateId: 'ppt-designer', name: 'Ppt Designer' }] };
    for (const ref of ['new:ppt-designer', 'NEW: Ppt Designer', 'ppt-designer']) expect(s.resolve(ref)).toEqual(fresh);
    expect(await s.listAgents()).toContain('- new:ppt-designer (Ppt Designer, not made yet)');
  });

  it.each([
    ['renamed, made from the template', { name: 'Vera', templateId: 'ppt-designer', skills: [] as string[] }, ppt.skills],
    ['an older one, by its name', { name: 'ppt designer', skills: [] as string[] }, ppt.skills],
    ['an older one, by the skill it kept', { name: 'Vera', skills: [ppt.skills[0]] }, [ppt.skills[1]]],
  ])('gives the same agent its lost skills back: %s', async (_name, input, lost) => {
    const s = await setup();
    const a = s.db.createAgent(input);
    expect(s.resolve('new:ppt-designer')).toMatchObject({ agentIds: [a.id], adds: [{ templateId: 'ppt-designer', name: a.name, agentId: a.id, skills: lost }] });
    expect(await s.listAgents()).toContain(`${a.name} was made as the Ppt Designer but no longer has`);
  });

  it("doesn't suggest a copy of someone on vacation, or the rest of their team without them", async () => {
    const s = await setup();
    s.db.updateAgent(s.db.createAgent({ name: 'Vera', skills: ppt.skills }).id, { status: 'vacation' });
    expect(s.resolve('Wren', 'new:ppt-designer')).toBeUndefined();
    expect(await s.listAgents()).toContain('Vera is this expert but is on vacation');
  });

  it('only offers a template whose AI is connected here', async () => {
    const s = await setup();
    expect(s.resolve('new:2d-artist')).toBeUndefined();
    expect(await s.listAgents()).toContain("2D Artist: can't be added, because it needs Codex");
    expect((await setup(CARD, withCodex)).resolve('new:2d-artist')).toMatchObject({ adds: [{ templateId: '2d-artist' }] });
  });

  it("doesn't take a designer who shares some skills for another template's agent", async () => {
    const s = await setup();
    s.db.createAgent({ name: 'Vanc', skills: BUILT_IN_TEMPLATES.find((t) => t.id === 'design-engineer')!.skills });
    s.db.deleteAgent(s.kim.id);
    expect(s.resolve('new:visual-designer')).toMatchObject({ agentIds: [], adds: [{ templateId: 'visual-designer' }] });
  });

  it('always leaves a choice that adds nobody', async () => {
    const s = await setup();
    const raw = ['A', 'B', 'C'].map((label) => ({ label, names: ['new:ppt-designer'] }));
    expect(resolveOptions(s.db.listAgents(), raw, s.ctx).map((o) => o.label)).toEqual(['A', 'B', 'Your current team']);
    expect(resolveOptions(s.db.listAgents(), raw.slice(0, 1), s.ctx).map((o) => o.label)).toEqual(['A', 'Your current team']);
  });

  it('lists the experts only where a card can offer them', async () => {
    const s = await setup();
    const work = (await s.call('POST', '/api/conversations', { title: 'work', memberIds: [s.kim.id], workspaceId: s.shop.id })).body.id as string;
    expect(await s.listAgents(work)).toContain('Skills: polish-ui');
    expect(await s.listAgents(work)).not.toContain('new:');
    expect(await s.listAgents(work, true)).toContain('new:ppt-designer');
  });
});

describe('starting a task with someone new', () => {
  it('adds nobody until Start, then makes the agent and gives it the work', async () => {
    const s = await setup();
    const card = await s.suggest();
    expect(taskOfferOf(card)!.options!.map((o) => [o.label, o.adds?.length ?? 0])).toEqual([['Slide designer', 1], ['Writer + slide designer', 1], ['Your team', 0]]);
    expect(s.names()).not.toContain('Ppt Designer');
    const r = await s.start(card.id, 0);
    expect(r.status).toBe(201);
    await s.idle(r.body.conversation.id);
    const made = s.db.listAgents().find((a) => a.name === 'Ppt Designer')!;
    expect(made).toMatchObject({ templateId: 'ppt-designer', skills: ppt.skills, engine: 'claude', portrait: ppt.portrait });
    expect((await s.db.conversationsForAgent(made.id)).some((c) => c.kind === 'direct')).toBe(true);
    expect(s.calls.at(-1)!.agent.name).toBe('Ppt Designer');
  });

  it('starts a mixed team, and uses the expert made since instead of a second one', async () => {
    const s = await setup();
    const members = async (id: string) => (await s.start(id, 1)).body.conversation.members.map((m: { name: string }) => m.name).sort();
    expect(await members((await s.suggest()).id)).toEqual(['PM', 'Ppt Designer', 'Wren']);
    const t = await setup();
    const card = await t.suggest();
    t.db.createAgent({ name: 'Slidy', skills: ppt.skills });
    const r = await t.start(card.id, 1);
    expect(r.body.conversation.members.map((m: { name: string }) => m.name).sort()).toEqual(['PM', 'Slidy', 'Wren']);
    expect(t.names()).not.toContain('Ppt Designer');
  });

  it('gives lost skills back only on Start, and keeps the others', async () => {
    const s = await setup();
    const vera = s.db.createAgent({ name: 'Vera', templateId: 'ppt-designer', skills: ['~/.claude/skills/polish-ui'] });
    const card = await s.suggest();
    expect(s.db.getAgent(vera.id)!.skills).toHaveLength(1);
    expect((await s.start(card.id, 0)).status).toBe(201);
    expect(s.db.getAgent(vera.id)!.skills).toEqual(['~/.claude/skills/polish-ui', ...ppt.skills]);
  });

  it('checks the skills again: says what changed, adds nobody and leaves the card open', async () => {
    const s = await setup();
    const card = await s.suggest();
    s.db.updateAgent(s.kim.id, { skills: [] });
    expect(await s.start(card.id, 2)).toMatchObject({ status: 409, body: { error: 'Kim no longer has the skill polish-ui. Ask the Manager for another option.' } });
    s.db.updateAgent(s.db.createAgent({ name: 'Vera', templateId: 'ppt-designer' }).id, { status: 'vacation' });
    expect(await s.start(card.id, 0)).toMatchObject({ status: 409, body: { error: expect.stringContaining('Vera already does this but is on vacation') } });
    expect(s.names()).not.toContain('Ppt Designer');
    expect(taskOfferOf((await s.db.getMessage(card.id))!)!.status).toBe('open');
  });

  it('lets the Manager pick from the current team', async () => {
    const s = await setup('TASK: Sharing deck\nOPTION: Slide designer | new:ppt-designer\nGoal: a short deck.');
    const card = await s.suggest();
    const r = await s.start(card.id, 1);
    expect(r.status).toBe(201);
    await s.idle(r.body.conversation.id);
    expect(r.body.conversation.members.map((m: { name: string }) => m.name)).toEqual(['PM']);
    expect(taskOfferOf((await s.db.getMessage(card.id))!)).toMatchObject({ status: 'started', chosen: 1 });
    expect(s.names()).not.toContain('Ppt Designer');
  });
});

describe('the team card in #general', () => {
  const withCard = async () => {
    const s = await setup();
    const { id } = await ensureMainChannel(s.db, s.shop);
    const source = await s.db.insertMessage({ conversationId: id, sender: 'user', text: 'Make a deck' });
    const tool = createAppTools({ fetch: (url, init) => s.app.request(url, init), channelId: id, main: true, workSourceId: source.id }).definitions.find((t) => t.name === 'suggest_team')!;
    const out = await tool.handler({ agents: [{ agent: 'new:ppt-designer', reason: 'Designs the deck.' }, { agent: 'Wren', reason: 'Writes the story.' }] }, {} as never);
    expect(out.isError).toBeFalsy();
    const team = async () => currentTeamProposal(await s.db.listMessages(id))!;
    const choose = async (agentIds: string[]) => s.call('PUT', `/api/conversations/${id}/team-proposal/${(await team()).id}`, { agentIds });
    return { s, team, choose };
  };

  it('adds the expert when the user chooses the team, and names them on the card', async () => {
    const { s, team, choose } = await withCard();
    expect((await team()).proposal.agents).toMatchObject([{ id: 'new:ppt-designer', name: 'Ppt Designer', add: { templateId: 'ppt-designer' } }, { id: s.wren.id }]);
    expect(s.names()).not.toContain('Ppt Designer');
    expect((await choose(['new:ppt-designer', s.wren.id])).status).toBe(201);
    const made = s.db.listAgents().find((a) => a.templateId === 'ppt-designer')!;
    expect((await team()).proposal.agents[0]).toEqual({ id: made.id, name: 'Ppt Designer', reason: 'Designs the deck.' });
    expect((await team()).decision!.agentIds).toEqual([made.id, s.wren.id]);
  });

  it('adds nobody when they are left out or the card is skipped', async () => {
    const a = await withCard();
    expect((await a.choose([a.s.wren.id])).status).toBe(201);
    const b = await withCard();
    expect((await b.choose([])).status).toBe(201);
    for (const { s } of [a, b]) expect(s.names()).not.toContain('Ppt Designer');
  });
});

it('keeps which template an agent came from, and refuses an unknown one', async () => {
  const s = await setup();
  const made = await s.call('POST', '/api/agents', { name: 'Slidy', templateId: 'ppt-designer' });
  await s.call('PUT', `/api/agents/${made.body.agent.id}`, { name: 'Vera' });
  expect(s.db.getAgent(made.body.agent.id)).toMatchObject({ name: 'Vera', templateId: 'ppt-designer' });
  expect((await s.call('POST', '/api/agents', { name: 'X', templateId: 'nope' })).status).toBe(400);
});
