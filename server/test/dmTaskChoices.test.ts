import { describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { taskOfferOf, type Agent, type MessageBlock } from 'shared';
import { createApp } from '../src/app.ts';
import { KEEP_CHATTING_REPLY } from '../src/chatTasks.ts';
import { openTestDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { Orchestrator } from '../src/orchestrator.ts';
import { ApprovalBroker } from '../src/permissions.ts';
import { ProfileStore } from '../src/profile.ts';
import { ensureAdmin } from '../src/admin.ts';
import type { RunTurnInput, RunTurnResult } from '../src/runner.ts';
import { parseTaskBlock, replaceOlderOffers, resolveOptions, rosterProblem, settleTaskOffer, taskNews, taskOfferMessage } from '../src/taskOffers.ts';
import { TurnCoordinator } from '../src/turns.ts';

describe('OPTION and PICK lines', () => {
  it('reads OPTION lines out of the brief', () => {
    expect(parseTaskBlock('TASK: Fix rounding\nOPTION: Quick fix | bug-fixer | One agent.\nOPTION: With review | Bug-Fixer, qa-reviewer\nGoal: totals round right.')).toEqual({
      prose: '', title: 'Fix rounding', brief: 'Goal: totals round right.',
      options: [{ label: 'Quick fix', names: ['bug-fixer'], reason: 'One agent.' }, { label: 'With review', names: ['Bug-Fixer', 'qa-reviewer'] }],
      pick: null,
    });
  });
  it('reads bold keywords and OPTION lines after the goal', () => {
    const p = parseTaskBlock('TASK: T\n**OPTION:** A | x\nGoal: g\nOPTION: B | y');
    expect(p?.options).toEqual([{ label: 'A', names: ['x'] }, { label: 'B', names: ['y'] }]);
    expect(p?.brief).toBe('Goal: g');
  });
  it('keeps three OPTION lines and drops malformed ones', () => {
    const four = parseTaskBlock('TASK: T\nOPTION: A | a\nOPTION: B | b\nOPTION: C | c\nOPTION: D | d\nbrief');
    expect(four?.options.map((o) => o.label)).toEqual(['A', 'B', 'C']);
    expect(four?.brief).toBe('brief');
    const bad = parseTaskBlock('TASK: T\nOPTION: no pipe\nOPTION: | x\nOPTION: Label |\nbrief');
    expect(bad).toMatchObject({ options: [], brief: 'brief' });
  });
  it('reads PICK, and ignores a value that is not here or channel', () => {
    expect(parseTaskBlock('TASK: T\nPICK: here\nbrief')).toMatchObject({ pick: 'here', brief: 'brief' });
    expect(parseTaskBlock('TASK: T\nbrief\nPICK: Channel')).toMatchObject({ pick: 'channel', brief: 'brief' });
    expect(parseTaskBlock('TASK: T\nPICK: soon\nbrief')).toMatchObject({ pick: null, brief: 'brief' });
  });
  it('leaves OPTION lines in a code block in the brief', () => {
    const p = parseTaskBlock('TASK: T\nExample:\n```\nOPTION: A | x\n```');
    expect(p?.options).toEqual([]);
    expect(p?.brief).toBe('Example:\n```\nOPTION: A | x\n```');
  });
  it('puts what extras gives on the card, and nothing without extras', () => {
    const text = 'TASK: T\nOPTION: A | x\nbrief';
    const blocks: MessageBlock[] = [{ type: 'text', text }];
    const withExtras = taskOfferMessage(blocks, text, undefined, () => ({ options: [{ label: 'A', agentIds: ['x'] }], pick: 'here' }));
    expect(withExtras?.blocks.at(-1)).toMatchObject({ type: 'task_offer', options: [{ label: 'A', agentIds: ['x'] }], pick: 'here' });
    const plain = taskOfferMessage(blocks, text)?.blocks.at(-1) as object;
    expect(plain).not.toHaveProperty('options');
    expect(plain).not.toHaveProperty('pick');
  });
});

const agent = (over: Partial<Agent>): Agent => ({ id: over.name ?? 'a', name: 'A', slug: 'a', engine: 'claude', status: 'active', disallowedTools: [], sandbox: 'workspace-write', ...over } as Agent);
const dana = agent({ id: 'd', name: 'Dana', slug: 'dana' });
const lee = agent({ id: 'l', name: 'Lee', slug: 'lee-dev' });
const roster = [dana, lee, agent({ id: 'pm', name: 'PM', slug: 'pm', admin: true }), agent({ id: 'm', name: 'Mia', slug: 'mia', engine: 'minds' }),
  agent({ id: 'v', name: 'Vic', slug: 'vic', status: 'vacation' }), agent({ id: 'r', name: 'Ro', slug: 'ro', disallowedTools: ['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'Bash'] })];

describe('resolveOptions', () => {
  it('matches a name or a slug, in any case', () => {
    expect(resolveOptions(roster, [{ label: 'A', names: ['dana', 'LEE-DEV'] }])).toEqual([{ label: 'A', agentIds: ['d', 'l'] }]);
  });
  it('drops the Manager, Minds, agents on vacation and unknown names, and keeps the reason', () => {
    expect(resolveOptions(roster, [{ label: 'A', names: ['Dana', 'PM', 'Mia', 'Vic', 'Nobody'], reason: 'Why.' }])).toEqual([{ label: 'A', agentIds: ['d'], reason: 'Why.' }]);
  });
  it('drops repeated ids and an option left empty', () => {
    expect(resolveOptions(roster, [{ label: 'A', names: ['Dana', 'dana'] }, { label: 'B', names: ['Nobody'] }])).toEqual([{ label: 'A', agentIds: ['d'] }]);
  });
  it('drops a lone agent who cannot write, but keeps one inside a pair', () => {
    expect(resolveOptions(roster, [{ label: 'A', names: ['Ro'] }, { label: 'B', names: ['Ro', 'Dana'] }])).toEqual([{ label: 'B', agentIds: ['r', 'd'] }]);
  });
});

describe('rosterProblem', () => {
  it('is null for a valid roster', () => {
    expect(rosterProblem(roster, ['d', 'l'])).toBeNull();
  });
  it('names the agent who went on vacation or became read-only', () => {
    const away = 'Dana is no longer available. Ask the Manager for another option.';
    expect(rosterProblem([{ ...dana, status: 'vacation' }, lee], ['d', 'l'])).toBe(away);
    expect(rosterProblem([{ ...dana, disallowedTools: ['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'Bash'] }], ['d'])).toBe(away);
  });
  it('says "An agent" for an unknown id', () => {
    expect(rosterProblem(roster, ['gone'])).toBe('An agent is no longer available. Ask the Manager for another option.');
  });
});

async function setup(replies: Record<string, string>) {
  const db = await openTestDb();
  const bus = new EventBus();
  const dataDir = mkdtempSync(join(tmpdir(), 'data-'));
  const shop = await db.createWorkspace({ name: 'Shop', path: mkdtempSync(join(tmpdir(), 'shop-')) });
  await ensureAdmin(db);
  const dana = db.createAgent({ name: 'Dana', description: 'Frontend', engine: 'claude' });
  const directChat = async (title: string, id: string) => {
    const c = await db.createConversation({ kind: 'direct', title, workspaceId: null });
    await db.addMember(c.id, id);
    return c.id;
  };
  const dm = await directChat('Dana', dana.id);
  const pmDm = await directChat('PM', 'pm');
  const calls: RunTurnInput[] = [];
  const run = async (i: RunTurnInput): Promise<RunTurnResult> => {
    calls.push(i);
    const text = replies[i.agent.name] ?? 'Done.';
    return { text, blocks: [{ type: 'text', text }], sessionId: i.sessionId ?? 's-1', costUsd: 0, error: null };
  };
  const approvals = new ApprovalBroker({ db, bus });
  const turns = new TurnCoordinator({ db, bus, run, dataDir, approvals });
  const orchestrator = new Orchestrator({ db, bus, turns, userName: 'Derek' });
  const importDir = join(dataDir, 'claude-agents');
  mkdirSync(importDir);
  const app = createApp({ db, bus, turns, orchestrator, approvals, dataDir, importDir, profile: new ProfileStore(db, dataDir, () => 'Derek'), ghSignedIn: () => false });
  const call = async (method: string, url: string, body?: unknown) => {
    const res = await app.request(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: res.status === 204 ? null : await res.json() };
  };
  const settle = () => new Promise((r) => setTimeout(r, 40));
  const say = async (id: string, text: string) => { await call('POST', `/api/conversations/${id}/messages`, { text }); await settle(); await orchestrator.whenIdle(id); await settle(); };
  const offer = async (id: string) => (await db.listMessages(id)).filter((x) => taskOfferOf(x)).at(-1);
  return { db, bus, shop, dana, dm, pmDm, call, say, offer, calls, settle, idle: async (id: string) => { await settle(); await orchestrator.whenIdle(id); await settle(); } };
}

describe('the card a reply makes', () => {
  it("holds the Manager's options as agents", async () => {
    const s = await setup({ PM: 'TASK: Add dark mode\nOPTION: Quick fix | dana\nOPTION: Team | Dana, PM, Nobody\nGoal: a dark theme.' });
    await s.say(s.pmDm, 'add dark mode');
    const card = taskOfferOf((await s.offer(s.pmDm))!)!;
    expect(card.options).toEqual([{ label: 'Quick fix', agentIds: [s.dana.id] }, { label: 'Team', agentIds: [s.dana.id] }]);
    expect(card).not.toHaveProperty('pick');
  });
  it("keeps an agent's PICK, and ignores its OPTION lines", async () => {
    const s = await setup({ Dana: 'TASK: Add dark mode\nPICK: here\nGoal: a dark theme.' });
    await s.say(s.dm, 'add dark mode');
    const card = taskOfferOf((await s.offer(s.dm))!)!;
    expect(card.pick).toBe('here');
    expect(card).not.toHaveProperty('options');
    const t = await setup({ Dana: 'TASK: Add dark mode\nOPTION: A | dana\nGoal: a dark theme.' });
    await t.say(t.dm, 'add dark mode');
    const plain = taskOfferOf((await t.offer(t.dm))!)!;
    expect(plain).not.toHaveProperty('options');
    expect(plain.pick).toBe('channel');
  });
  it('has neither in a channel, and no OPTION line in its brief', async () => {
    const s = await setup({ Dana: 'TASK: Add dark mode\nOPTION: A | dana\nPICK: here\nGoal: a dark theme.' });
    const channel = (await s.call('POST', '/api/conversations', { title: 'work', memberIds: [s.dana.id], workspaceId: s.shop.id })).body.id as string;
    await s.say(channel, '@Dana add dark mode');
    const m = (await s.offer(channel))!;
    const card = taskOfferOf(m)!;
    expect(card).not.toHaveProperty('options');
    expect(card).not.toHaveProperty('pick');
    expect(card.brief).not.toContain('OPTION');
  });
});

describe('replaceOlderOffers', () => {
  it('replaces a card being chatted about, not only an open one', async () => {
    const s = await setup({ Dana: 'TASK: Add dark mode\nGoal: a dark theme.' });
    await s.say(s.dm, 'add dark mode');
    const first = (await s.offer(s.dm))!;
    await settleTaskOffer(s.db, s.bus, first.id, { status: 'chatting' });
    await s.say(s.dm, 'also the sidebar');
    expect(taskOfferOf((await s.db.getMessage(first.id))!)!.status).toBe('replaced');
  });
});

describe('starting an option, and keeping chatting', () => {
  const CARD = 'TASK: Add dark mode\nOPTION: Quick fix | Dana\nOPTION: Team | Dana, Ann\nGoal: a dark theme.';
  const withCard = async (reply = CARD) => {
    const s = await setup({ PM: reply });
    const ann = s.db.createAgent({ name: 'Ann', description: 'Backend', engine: 'claude' });
    await s.say(s.pmDm, 'add dark mode');
    const id = (await s.offer(s.pmDm))!.id;
    const status = async () => taskOfferOf((await s.db.getMessage(id))!)!;
    const start = (body: object) => s.call('POST', `/api/messages/${id}/task/start`, { workspaceId: s.shop.id, ...body });
    s.calls.length = 0;
    return { s, ann, id, status, start };
  };

  it('starts a one-agent option with that agent alone', async () => {
    const { s, status, start } = await withCard();
    const r = await start({ option: 0 });
    expect(r.status).toBe(201);
    const chan = r.body.conversation.id as string;
    await s.idle(chan);
    expect(r.body.conversation.members.map((m: { name: string }) => m.name).sort()).toEqual(['Dana', 'PM']);
    expect((await s.db.listMessages(chan))[0].text).toContain('@Dana, this is yours to do:');
    expect(s.calls.map((c) => c.agent.name)).toEqual(['Dana']);
    expect(await status()).toMatchObject({ status: 'started', chosen: 0 });
  });
  it('starts a team option with the Manager assigning the work', async () => {
    const { s, status, start } = await withCard();
    const r = await start({ option: 1 });
    expect(r.status).toBe(201);
    const chan = r.body.conversation.id as string;
    await s.idle(chan);
    expect(r.body.conversation.members.map((m: { name: string }) => m.name).sort()).toEqual(['Ann', 'Dana', 'PM']);
    const [kickoff] = await s.db.listMessages(chan);
    expect(kickoff.text).toContain('The agents for this are in the channel. Assign the work:');
    expect(kickoff.blocks.some((b) => b.type === 'work_kickoff')).toBe(true);
    expect(s.calls[0].agent.name).toBe('PM');
    expect(await status()).toMatchObject({ status: 'started', chosen: 1 });
  });
  it('refuses an option whose agent went on vacation or became read-only, and leaves the card open', async () => {
    const away = 'Dana is no longer available. Ask the Manager for another option.';
    const a = await withCard();
    a.s.db.updateAgent(a.s.dana.id, { status: 'vacation' });
    const r = await a.start({ option: 0 });
    expect(r).toMatchObject({ status: 409, body: { error: away } });
    expect((await a.status()).status).toBe('open');
    const b = await withCard();
    b.s.db.updateAgent(b.s.dana.id, { disallowedTools: ['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'Bash'] });
    expect(await b.start({ option: 0 })).toMatchObject({ status: 409, body: { error: away } });
    expect((await b.status()).status).toBe('open');
  });
  it('checks the option number', async () => {
    const { start, status } = await withCard();
    expect(await start({ option: 'x' })).toMatchObject({ status: 400, body: { error: 'option must be a number' } });
    expect(await start({ option: 1.5 })).toMatchObject({ status: 400, body: { error: 'option must be a number' } });
    expect(await start({ option: 5 })).toMatchObject({ status: 400, body: { error: 'That option no longer exists.' } });
    expect(await start({ option: -1 })).toMatchObject({ status: 400, body: { error: 'That option no longer exists.' } });
    expect((await status()).status).toBe('open');
  });
  it('two options at once open one channel', async () => {
    const { s, id } = await withCard();
    const url = `/api/messages/${id}/task/start`;
    const both = await Promise.all([s.call('POST', url, { workspaceId: s.shop.id, option: 0 }), s.call('POST', url, { workspaceId: s.shop.id, option: 1 })]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    expect((await s.db.conversationsInWorkspace(s.shop.id)).filter((c) => !c.isMain)).toHaveLength(1);
    await s.idle(both.find((r) => r.status === 201)!.body.conversation.id);
  });
  it('an old-style Manager card still starts with the Manager picking the team', async () => {
    const { s, start, status } = await withCard('TASK: Add dark mode\nGoal: a dark theme.');
    const r = await start({});
    expect(r.status).toBe(201);
    expect(r.body.conversation.members.map((m: { name: string }) => m.name)).toEqual(['PM']);
    expect((await status()).chosen).toBeUndefined();
    await s.idle(r.body.conversation.id);
  });
  it('keeps chatting, then starts, and cannot keep chatting on a started card', async () => {
    const { s, id, status, start } = await withCard();
    const chat = await s.call('POST', `/api/messages/${id}/task/chat`);
    expect(chat.status).toBe(201);
    expect((await status()).status).toBe('chatting');
    expect((await s.call('POST', `/api/messages/${id}/task/chat`)).status).toBe(409);
    const r = await start({ option: 0 });
    expect(r.status).toBe(201);
    await s.idle(r.body.conversation.id);
    expect((await s.call('POST', `/api/messages/${id}/task/chat`)).status).toBe(409);
  });
  it('refuses Keep chatting outside a DM', async () => {
    const s = await setup({ PM: 'SAY: ok\n\nTASK: Add dark mode\nGoal: a dark theme.' });
    const ideas = (await s.call('POST', '/api/conversations', { title: 'ideas', memberIds: [], workspaceId: s.shop.id, kind: 'discuss' })).body.id as string;
    await s.say(ideas, 'add dark mode');
    const { id } = (await s.offer(ideas))!;
    expect(await s.call('POST', `/api/messages/${id}/task/chat`)).toMatchObject({ status: 400, body: { error: 'Keep chatting is only for a direct chat.' } });
    expect(taskOfferOf((await s.offer(ideas))!)!.status).toBe('open');
  });
  it('lets a chatting card go to the TODO, or be done here', async () => {
    const a = await withCard();
    await a.s.call('POST', `/api/messages/${a.id}/task/chat`);
    expect((await a.s.call('POST', `/api/messages/${a.id}/task/todo`, { workspaceId: a.s.shop.id })).status).toBe(201);
    expect((await a.status()).status).toBe('todo');
    const s = await setup({ Dana: 'TASK: Add dark mode\nPICK: here\nGoal: a dark theme.' });
    await s.say(s.dm, 'add dark mode');
    const m = (await s.offer(s.dm))!;
    await s.call('POST', `/api/messages/${m.id}/task/chat`);
    expect((await s.call('POST', `/api/messages/${m.id}/task/here`)).status).toBe(201);
    expect(taskOfferOf((await s.db.getMessage(m.id))!)!.status).toBe('here');
    await s.settle();
  });
  it('tells the Manager the user wants to keep talking', async () => {
    const { s, id } = await withCard();
    await s.call('POST', `/api/messages/${id}/task/chat`);
    expect(taskNews(await s.db.listMessages(s.pmDm), null)).toContain('"Add dark mode": the user wants to keep talking about it before choosing. Once they seem ready, suggest it again with the same title.');
  });
  it('answers Keep chatting with a short reply from the agent', async () => {
    const { s, id } = await withCard();
    await s.call('POST', `/api/messages/${id}/task/chat`);
    const last = (await s.db.listMessages(s.pmDm)).at(-1)!;
    expect(last).toMatchObject({ sender: 'agent', text: KEEP_CHATTING_REPLY });
  });
});
