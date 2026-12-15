import { describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Agent, AgentHandover, Message, ServerEvent } from 'shared';
import { ensureAdmin } from '../src/admin.ts';
import { createApp } from '../src/app.ts';
import { openTestDb, type Db } from '../src/db.ts';
import { EngineSwitcher } from '../src/engineSwitch.ts';
import { EventBus } from '../src/events.ts';
import { Orchestrator } from '../src/orchestrator.ts';
import { taskReminder } from '../src/prompt.ts';
import { ApprovalBroker } from '../src/permissions.ts';
import { ProfileStore } from '../src/profile.ts';
import { runTurn, type QueryFn, type RunTurnInput, type RunTurnResult } from '../src/runner.ts';
import { TurnCoordinator } from '../src/turns.ts';
import { SUMMARY_THRESHOLD } from '../src/usage.ts';

const HANDOVER = /You are about to move to another AI engine/;
const until = async (what: string, ok: () => boolean | Promise<boolean>) => {
  for (let i = 0; i < 400; i += 1) { if (await ok()) return; await new Promise((r) => setTimeout(r, 5)); }
  throw new Error(`timed out: ${what}`);
};

/** An app with fake engines. A reply waits while `held` says so (until `finish(conversationId)` or a stop); a handover is
 *  `state.handover`. Each engine names its sessions its own way, like the real ones. */
async function setup(opts: { db?: Db; dataDir?: string; timeoutMs?: number } = {}) {
  const db = opts.db ?? await openTestDb();
  const bus = new EventBus();
  const events: ServerEvent[] = [];
  bus.subscribe((e) => events.push(e));
  const dataDir = opts.dataDir ?? mkdtempSync(join(tmpdir(), 'data-'));
  mkdirSync(join(dataDir, 'workspace'), { recursive: true });
  const ws = (await db.listWorkspaces())[0] ?? await db.createWorkspace({ name: 'Proj', path: join(dataDir, 'workspace') });
  await db.setSetting('selected_workspace_id', ws.id);
  const calls: RunTurnInput[] = [];
  const state = {
    hold: new Set<string>(), n: 0, context: 1000,
    handover: (async () => ({ text: '## In progress\n- the cause is in cache.ts, not said yet' })) as (i: RunTurnInput) => Promise<Partial<RunTurnResult>>,
  };
  const finishers = new Map<string, () => void>();
  const run = async (i: RunTurnInput): Promise<RunTurnResult> => {
    calls.push(i);
    const n = (state.n += 1);
    const prefix = i.agent.engine === 'claude' ? '' : `${i.agent.engine}:`;
    const base = { blocks: [], sessionId: i.sessionId ?? `${prefix}s${n}`, costUsd: i.agent.engine === 'claude' ? 0.01 * n : null, error: null };
    if (HANDOVER.test(i.prompt)) {
      i.onEvent({ type: 'delta', text: 'secret' });
      return { ...base, text: '', ...(await state.handover(i)) };
    }
    if (/Write that summary now/.test(i.prompt)) return { ...base, text: 'ROLLING' };
    if (state.hold.has(i.conversationId!)) {
      await new Promise<void>((r) => { finishers.set(i.conversationId!, r); i.signal!.addEventListener('abort', () => r(), { once: true }); });
      if (i.signal!.aborted) return { ...base, text: 'half a rep', blocks: [{ type: 'text', text: 'half a rep' }], error: 'stopped', costUsd: 0 };
    }
    const text = `${i.agent.engine} reply ${n}`;
    return { ...base, text, blocks: [{ type: 'text', text }], usage: { inputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 1, contextTokens: state.context } };
  };
  const approvals = new ApprovalBroker({ db, bus });
  const profile = await new ProfileStore(db, dataDir, () => 'Derek').load();
  const turns = new TurnCoordinator({ db, bus, run, dataDir, approvals, userName: () => 'Derek', lateMinds: async () => null, mindsRecheckMs: [] });
  const orchestrator = new Orchestrator({ db, bus, turns });
  const switcher = new EngineSwitcher({ db, bus, turns, orchestrator, timeoutMs: opts.timeoutMs ?? 5000, graceMs: 50 });
  const ok = { available: true, version: '1', authMode: null, models: [], reason: null };
  const app = createApp({ db, bus, turns, orchestrator, approvals, dataDir, importDir: dataDir, profile, switcher,
    engines: () => ({ codex: ok, grok: ok, minds: { available: true, version: '1', minds: [], reason: null } }) });
  const call = async (method: string, url: string, body?: unknown) => {
    const res = await app.request(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: res.status === 204 ? null : await res.json() };
  };
  let bot = db.listAgents().find((a) => a.name === 'Builder') as Agent;
  let dm = (await db.listConversations()).find((c) => c.kind === 'direct' && c.title === 'Builder')!;
  if (!bot) {
    bot = db.createAgent({ name: 'Builder', persona: 'You build.' });
    const made = await db.createConversation({ kind: 'direct', title: 'Builder', workspaceId: ws.id });
    await db.addMember(made.id, bot.id);
    dm = (await db.getConversation(made.id))!;
  }
  const channel = async (title: string, ...more: Agent[]) => {
    const c = await db.createConversation({ kind: 'group', title, workspaceId: ws.id });
    for (const a of [bot, ...more]) await db.addMember(c.id, a.id);
    return c.id;
  };
  const post = (id: string, text: string) => call('POST', `/api/conversations/${id}/messages`, { text });
  const say = async (id: string, text: string) => { await post(id, text); await orchestrator.whenIdle(id); };
  /** Sends a message and waits until its reply is being written. */
  const start = async (id: string, text: string) => {
    state.hold.add(id);
    const before = calls.length;
    await post(id, text);
    await until('the reply started', () => calls.length > before && turns.isAgentBusyIn(id, bot.id));
  };
  /** Ends the reply being written there; the next one waits too. */
  const step = (id: string) => finishers.get(id)?.();
  const finish = (id: string) => { state.hold.delete(id); finishers.get(id)?.(); };
  const put = (body: object) => call('PUT', `/api/agents/${bot.id}`, body);
  const notes = async (id: string) => (await db.listMessages(id)).filter((m) => m.sender === 'system');
  const agent = () => db.getAgent(bot.id)!;
  return { db, bus, events, dataDir, ws, calls, state, turns, orchestrator, switcher, bot, dm, call, channel, post, say, start, step, finish, put, notes, agent };
}

describe('the new engine always gets the history', () => {
  it('when a reply ends after the engine changed: the old session is not saved again, and the next turn reads the chat', async () => {
    const t = await setup();
    await t.start(t.dm.id, 'find the bug');
    // Straight to the file, like a hand edit: no waiting, no summary.
    t.db.updateAgent(t.bot.id, { engine: 'codex' });
    await t.db.resetAgentSessions(t.bot.id);
    t.finish(t.dm.id);
    await t.orchestrator.whenIdle(t.dm.id);
    expect((await t.db.getSession(t.dm.id, t.bot.id, t.ws.id))?.claudeSessionId).toBeNull();
    await t.say(t.dm.id, 'go on');
    const last = t.calls.at(-1)!;
    expect(last.agent.engine).toBe('codex');
    expect(last.sessionId).toBeNull();
    expect(last.prompt).toContain('[Derek]: find the bug');
    expect(last.prompt).toContain('[Builder]: claude reply 1');
    expect(last.prompt).toMatch(/\(Now:\)\ngo on$/);
  });

  it("an old engine's session that is still stored counts as none, in a DM and in a channel", async () => {
    const t = await setup();
    const ch = await t.channel('launch');
    await t.say(t.dm.id, 'dm question');
    await t.say(ch, '@Builder channel question');
    t.db.updateAgent(t.bot.id, { engine: 'codex' }); // the sessions stay, with the messages they had seen
    await t.say(t.dm.id, 'go on');
    expect(t.calls.at(-1)!.prompt).toContain('[Derek]: dm question');
    await t.say(ch, '@Builder go on');
    expect(t.calls.at(-1)!.prompt).toContain('[Derek]: @Builder channel question');
  });

  it('an agent that starts fresh in a channel reads its own earlier replies; a resumed one is not told them again', async () => {
    const t = await setup();
    const ch = await t.channel('launch');
    await t.say(ch, '@Builder first');
    await t.say(ch, '@Builder second');
    expect(t.calls.at(-1)!.prompt).not.toContain('claude reply 1');
    await t.put({ engine: 'codex' });
    await t.say(ch, '@Builder third');
    const p = t.calls.at(-1)!.prompt;
    expect(p).toContain('[Derek]: @Builder first\n[Builder (you)]: claude reply 1\n[Derek]: @Builder second\n[Builder (you)]: claude reply 2\n[Derek]: @Builder third');
  });

  it('a message that waited behind a reply is answered from the whole chat, each message once', async () => {
    const t = await setup();
    await t.start(t.dm.id, 'one');
    await t.post(t.dm.id, 'two');
    await t.post(t.dm.id, 'three');
    t.db.updateAgent(t.bot.id, { engine: 'codex' });
    t.finish(t.dm.id);
    await t.orchestrator.whenIdle(t.dm.id);
    const [, two, three] = t.calls;
    expect(two.prompt).toBe(`${taskReminder(false)}\n\n(Earlier in this conversation, before this session started:)\n[Derek]: one\n[Builder]: claude reply 1\n\n(Now:)\ntwo`);
    expect(three.prompt).toBe(`${taskReminder(false)}\n\nthree`);
  });
});

describe('switching an idle agent', () => {
  it('happens right away, with a note in the chats it was in and no summary', async () => {
    const t = await setup();
    const ch = await t.channel('launch');
    await t.channel('never-been-there');
    await t.say(t.dm.id, 'hi');
    await t.say(ch, '@Builder hi');
    const r = await t.put({ engine: 'codex', model: 'gpt-5.5', sandbox: 'read-only' });
    expect(r).toMatchObject({ status: 200, body: { engine: 'codex', model: 'gpt-5.5', sandbox: 'read-only' } });
    expect(r.body.switching).toBeUndefined();
    expect(t.calls.some((c) => HANDOVER.test(c.prompt))).toBe(false);
    for (const id of [t.dm.id, ch]) expect((await t.notes(id)).map((m) => [m.kind, m.text])).toEqual([['chat', 'Builder switched from Claude to Codex. Codex starts from the full chat history.']]);
    expect((await t.notes((await t.db.listConversations()).find((c) => c.title === 'never-been-there')!.id))).toEqual([]);
  });

  it('another model on the same engine switches nothing, even while it replies', async () => {
    const t = await setup();
    await t.start(t.dm.id, 'hi');
    expect((await t.put({ engine: 'claude', model: 'haiku' })).status).toBe(200);
    expect(t.agent()).toMatchObject({ model: 'haiku' });
    t.finish(t.dm.id);
    await t.orchestrator.whenIdle(t.dm.id);
    expect((await t.db.getSession(t.dm.id, t.bot.id, t.ws.id))?.claudeSessionId).toBe('s1');
    expect(await t.notes(t.dm.id)).toEqual([]);
  });
});

describe('switching an agent that is replying', () => {
  it('asks first: names every chat and saves nothing', async () => {
    const t = await setup();
    const ch = await t.channel('launch');
    await t.start(t.dm.id, 'a');
    await t.start(ch, '@Builder b');
    const r = await t.put({ engine: 'codex', description: 'new' });
    expect(r.status).toBe(409);
    expect(r.body.replying.map((c: { title: string }) => c.title).sort()).toEqual(['Builder', 'launch']);
    expect(t.agent()).toMatchObject({ engine: 'claude', description: '' });
    expect((await t.put({ engine: 'codex', handover: { when: 'later' } })).status).toBe(400);
    t.finish(t.dm.id); t.finish(ch);
  });

  it('when done: the reply finishes, Claude writes the summary in its session, then Codex starts from it', async () => {
    const t = await setup();
    await t.say(t.dm.id, 'earlier');
    await t.start(t.dm.id, 'find the bug');
    const r = await t.put({ name: 'Maker', engine: 'codex', model: 'gpt-5.5', sandbox: 'read-only', handover: { when: 'done', conversationIds: [t.dm.id] } });
    // The rest of the form is saved at once; the engine's settings wait.
    expect(r.body).toMatchObject({ name: 'Maker', engine: 'claude', model: null, switching: { phase: 'replying', conversationIds: [t.dm.id], to: { engine: 'codex', model: 'gpt-5.5', sandbox: 'read-only' } } });
    expect((await t.call('GET', '/api/agents')).body.find((a: Agent) => a.id === t.bot.id).switching.phase).toBe('replying');
    // Meant for the new engine: it waits, shown as queued.
    await t.post(t.dm.id, 'and then?');
    await until('queued', () => t.orchestrator.queued(t.dm.id).length === 1);
    expect(t.calls).toHaveLength(2);
    t.finish(t.dm.id);
    await t.orchestrator.whenIdle(t.dm.id);

    const [, reply, handover, next] = t.calls;
    expect(handover.sessionId).toBe('s1');
    expect(handover.agent.engine).toBe('claude');
    expect(handover.noTools).toBe(true);
    expect(await handover.canUseTool!('Bash', {}, { signal: new AbortController().signal } as never)).toMatchObject({ behavior: 'deny' });
    expect(reply.signal!.aborted).toBe(false);
    expect(next.agent).toMatchObject({ engine: 'codex', model: 'gpt-5.5', sandbox: 'read-only', name: 'Maker' });
    expect(next.sessionId).toBeNull();
    expect(next.prompt).toContain('the cause is in cache.ts, not said yet');
    expect(next.prompt).toContain('[Maker]: claude reply 2');
    expect(next.prompt).toMatch(/\(Now:\)\nand then\?$/);

    // The chat shows the reply, the note with its link and cost, and the new engine's reply: never the summary itself.
    const msgs = await t.db.listMessages(t.dm.id);
    expect(msgs.slice(2).map((m) => [m.sender, m.kind, m.text])).toEqual([
      ['user', 'chat', 'find the bug'], ['user', 'chat', 'and then?'], ['agent', 'chat', 'claude reply 2'],
      ['system', 'handover', 'Maker switched from Claude to Codex.'], ['agent', 'chat', 'codex reply 4']]);
    expect(msgs.find((m) => m.kind === 'handover')!.costUsd).toBeCloseTo(0.01);
    expect(t.events.some((e) => e.type === 'turn.delta' && e.text === 'secret')).toBe(false);
    expect(t.agent().switching).toBeUndefined();
    expect(await t.db.sql.many('SELECT * FROM engine_switches')).toEqual([]);
  });

  it("in the usage overview, the switch is no reply and nothing that needs you: its summary counts as the chat's usage only", async () => {
    const t = await setup();
    t.state.handover = async () => ({ text: 'NOTES', usage: { inputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 1, contextTokens: 1000 } });
    await t.start(t.dm.id, 'find the bug');
    await t.put({ engine: 'codex', handover: { when: 'done', conversationIds: [t.dm.id] } });
    t.finish(t.dm.id);
    await t.switcher.whenIdle();
    const [reply, note] = (await t.db.listMessages(t.dm.id)).slice(1);
    expect([note.kind, note.costUsd]).toEqual(['handover', expect.closeTo(0.01)]);
    const home = (await t.call('GET', '/api/overview?period=all')).body;
    expect(home).toMatchObject({ replies: 1, usd: expect.closeTo(0.01), direct: { replies: 1, usd: expect.closeTo(0.01) } });
    expect((await t.call('GET', `/api/conversations/${t.dm.id}/usage`)).body.totals).toMatchObject({ turns: 2, costUsd: expect.closeTo(0.02) });
    // "Last replied" is the reply's time, and Needs you has the reply and not the note.
    expect((await t.call('GET', '/api/agents-last-used')).body).toEqual({ [t.bot.id]: reply.createdAt });
    const items = async () => (await t.call('GET', '/api/activity')).body as { messageId: string }[];
    await until('the reply is in Activity', async () => (await items()).length > 0);
    expect((await items()).map((i) => i.messageId)).toEqual([reply.id]);
  });

  it('a like stays on its message, and neither the old engine nor the new one is told about it', async () => {
    const run = async (reaction: 'like' | 'dislike' | null) => {
      const t = await setup();
      await t.say(t.dm.id, 'earlier');
      const liked = (await t.db.listMessages(t.dm.id)).at(-1)!;
      if (reaction) expect((await t.call('PUT', `/api/messages/${liked.id}/reaction`, { reaction })).status).toBe(200);
      await t.start(t.dm.id, 'find the bug');
      await t.put({ engine: 'codex', handover: { when: 'done', conversationIds: [t.dm.id] } });
      t.finish(t.dm.id);
      await t.switcher.whenIdle();
      await t.say(t.dm.id, 'go on');
      expect((await t.db.getMessage(liked.id))!.reaction).toBe(reaction);
      expect((await t.notes(t.dm.id)).map((m) => [m.kind, m.reaction])).toEqual([['handover', null]]);
      expect(t.calls.map((c) => c.agent.engine)).toEqual(['claude', 'claude', 'claude', 'codex']);
      return t.calls.map((c) => c.prompt);
    };
    const plain = await run(null);
    expect(plain[2]).toMatch(HANDOVER);
    expect(plain[3]).toContain('[Builder]: claude reply 1'); // the liked reply is in what Codex reads
    expect(await run('like')).toEqual(plain);
    expect(await run('dislike')).toEqual(plain);
  });

  it('now: only this reply is stopped, the summary is written from that session, and queued messages stay for Codex', async () => {
    const t = await setup();
    const other = t.db.createAgent({ name: 'Other' });
    const ch = await t.channel('launch', other);
    t.state.hold.add(ch);
    await t.post(ch, '@Builder @Other work');
    await until('both run', () => t.calls.length === 2);
    await t.post(ch, '@Builder next');
    const r = await t.put({ engine: 'codex', handover: { when: 'now', conversationIds: [ch] } });
    expect(r.body.switching).toBeTruthy();
    await t.switcher.whenIdle();
    expect(t.agent().engine).toBe('codex');
    expect(t.turns.isAgentBusyIn(ch, other.id)).toBe(true); // the other agent carries on
    const handover = t.calls.find((c) => HANDOVER.test(c.prompt))!;
    expect(handover.prompt).toContain('#launch');
    t.finish(ch);
    t.turns.stopAgent(ch, other.id);
    await t.orchestrator.whenIdle(ch);
    expect((await t.notes(ch)).map((m) => m.text)).toContain('Builder was stopped.');
    const next = t.calls.filter((c) => c.agent.id === t.bot.id).at(-1)!;
    expect(next.agent.engine).toBe('codex');
    expect(next.prompt).toContain('not said yet');
    expect(next.prompt).toContain('[Builder (you)]: half a rep'); // and what it did say
    expect(next.prompt).toContain('[Derek]: @Builder next');
  });

  it('replying in two chats: each gets its own summary, and new work waits for both', async () => {
    const t = await setup();
    const ch = await t.channel('launch');
    t.state.handover = async (i) => ({ text: `notes for ${i.conversationId}` });
    await t.start(t.dm.id, 'a');
    await t.start(ch, '@Builder b');
    await t.put({ engine: 'codex', handover: { when: 'done', conversationIds: [t.dm.id, ch] } });
    t.finish(t.dm.id);
    await until('the DM reply ended', () => !t.turns.isAgentBusyIn(t.dm.id, t.bot.id));
    await t.post(t.dm.id, 'more');
    await new Promise((r) => setTimeout(r, 30));
    expect(t.calls).toHaveLength(2); // no summary and no new turn while the channel reply runs
    t.finish(ch);
    await t.orchestrator.whenIdle(t.dm.id);
    expect((await t.db.handovers.get(t.dm.id, t.bot.id))!.text).toBe(`notes for ${t.dm.id}`);
    expect((await t.db.handovers.get(ch, t.bot.id))!.text).toBe(`notes for ${ch}`);
    for (const id of [t.dm.id, ch]) expect((await t.notes(id)).map((m) => m.kind)).toEqual(['handover']);
    expect(t.calls.at(-1)!.prompt).toContain(`notes for ${t.dm.id}`);
  });

  it('a reply that ends while the user is deciding still gets its summary', async () => {
    const t = await setup();
    await t.start(t.dm.id, 'a');
    expect((await t.put({ engine: 'codex' })).status).toBe(409);
    t.finish(t.dm.id);
    await t.orchestrator.whenIdle(t.dm.id);
    await t.put({ engine: 'codex', handover: { when: 'now', conversationIds: [t.dm.id] } });
    await t.switcher.whenIdle();
    expect((await t.db.handovers.get(t.dm.id, t.bot.id))!.text).toContain('not said yet');
    expect((await t.notes(t.dm.id)).map((m) => m.text)).toEqual(['Builder switched from Claude to Codex.']); // nothing was stopped
  });

  it("leaves the channel's own summary, and the agents that rely on it, alone", async () => {
    const t = await setup();
    const helper = t.db.createAgent({ name: 'Helper' });
    const ch = await t.channel('launch', helper);
    await t.say(ch, '@Builder old stuff');
    await t.db.summaries.set(ch, 'SHARED SUMMARY', (await t.db.listMessages(ch)).at(-1)!.id, helper.id);
    await t.start(ch, '@Builder go');
    await t.put({ engine: 'codex', handover: { when: 'done', conversationIds: [ch] } });
    t.finish(ch);
    await t.switcher.whenIdle();
    expect((await t.db.summaries.get(ch))!.text).toBe('SHARED SUMMARY');
    await t.say(ch, '@Helper hello');
    expect(t.calls.at(-1)!.prompt).toContain('SHARED SUMMARY');
    expect(t.calls.at(-1)!.prompt).not.toContain('not said yet');
    await t.say(ch, '@Builder hello');
    expect(t.calls.at(-1)!.prompt).toContain('not said yet');
    // Someone writes a newer summary: a fresh session gets that one, and still its own notes.
    await t.db.summaries.set(ch, 'NEWER SUMMARY', (await t.db.listMessages(ch)).at(-1)!.id, helper.id);
    await t.db.resetSessions(ch);
    await t.say(ch, '@Builder again');
    const p = t.calls.at(-1)!.prompt;
    expect(p).toContain('NEWER SUMMARY');
    expect(p).toContain('not said yet');
  });

  it('a long conversation is not summarized twice: the handover takes the place of the rolling summary', async () => {
    const t = await setup();
    await t.say(t.dm.id, 'a');
    await t.start(t.dm.id, 'b');
    t.state.context = SUMMARY_THRESHOLD + 1;
    await t.put({ engine: 'codex', handover: { when: 'done', conversationIds: [t.dm.id] } });
    t.finish(t.dm.id);
    await t.switcher.whenIdle();
    expect(t.calls.filter((c) => /Write that summary now/.test(c.prompt))).toHaveLength(0);
    expect((await t.notes(t.dm.id)).map((m) => m.kind)).toEqual(['handover']);
    // Later the new session grows too: its rolling summary carries the handover on and replaces it.
    await t.say(t.dm.id, 'c');
    await t.say(t.dm.id, 'd');
    expect((await t.db.summaries.get(t.dm.id))!.text).toBe('ROLLING');
    expect(await t.db.handovers.get(t.dm.id, t.bot.id)).toBeNull();
  });
});

describe('the workspace a reply ran in', () => {
  const twoWorkspaces = async () => {
    const t = await setup();
    const other = await t.db.createWorkspace({ name: 'Other', path: mkdtempSync(join(tmpdir(), 'other-')) });
    // The DM moves between projects (stage 47; it used to follow the selected one).
    const select = (id: string) => t.db.updateConversation(t.dm.id, { workspaceId: id });
    await select(other.id);
    await t.say(t.dm.id, 'something else, in Other');
    await select(t.ws.id);
    await t.say(t.dm.id, 'first');
    const session = (id: string) => t.db.getSession(t.dm.id, t.bot.id, id).then((s) => s!.claudeSessionId);
    return { ...t, other, select, right: await session(t.ws.id), wrong: await session(other.id) };
  };
  const handovers = (calls: RunTurnInput[]) => calls.filter((c) => HANDOVER.test(c.prompt)).map((c) => [c.sessionId, c.cwd]);

  it('the summary comes from there, when another one is selected while the switch waits', async () => {
    const t = await twoWorkspaces();
    expect(t.right).not.toBe(t.wrong);
    await t.start(t.dm.id, 'find the bug');
    await t.put({ engine: 'codex', handover: { when: 'done', conversationIds: [t.dm.id] } });
    await t.select(t.other.id);
    t.finish(t.dm.id);
    await t.switcher.whenIdle();
    expect(handovers(t.calls)).toEqual([[t.right, t.ws.path]]);
    expect((await t.notes(t.dm.id)).map((m) => [m.kind, m.text])).toEqual([['handover', 'Builder switched from Claude to Codex.']]);
  });

  it('also when the reply ended, and the workspace changed, before the user answered', async () => {
    const t = await twoWorkspaces();
    await t.start(t.dm.id, 'find the bug');
    expect((await t.put({ engine: 'codex' })).status).toBe(409);
    t.finish(t.dm.id);
    await t.orchestrator.whenIdle(t.dm.id);
    await t.select(t.other.id);
    await t.put({ engine: 'codex', handover: { when: 'now', conversationIds: [t.dm.id] } });
    await t.switcher.whenIdle();
    expect(handovers(t.calls)).toEqual([[t.right, t.ws.path]]);
  });

  it('also after a restart', async () => {
    const t = await twoWorkspaces();
    await t.start(t.dm.id, 'cut off');
    await t.put({ engine: 'codex', handover: { when: 'done', conversationIds: [t.dm.id] } });
    t.switcher.close();
    t.turns.stopAll();
    await t.orchestrator.whenIdle(t.dm.id);
    t.db.switching.clear();
    // The killed reply never got to note its session: the other workspace's looks like the latest.
    await t.db.sql.run('UPDATE agent_sessions SET updated_at = $1 WHERE workspace_id = $2', ['2000', t.ws.id]);
    const again = await setup({ db: t.db, dataDir: t.dataDir });
    await t.select(t.other.id);
    await again.switcher.resume();
    await again.switcher.whenIdle();
    expect(handovers(again.calls)).toEqual([[t.right, t.ws.path]]);
  });
});

describe('what was already read', () => {
  /** Three messages; the second turn answers the last two, so the third one's turn has nothing left to do. */
  const readAhead = async (engine: 'claude' | 'minds') => {
    const t = await setup();
    if (engine === 'minds') t.db.updateAgent(t.bot.id, { engine, mindId: 'm-1' });
    else t.state.handover = async () => ({ apiError: 'usage limit reached', text: 'usage limit reached' });
    const ch = await t.channel('launch');
    await t.start(ch, '@Builder one');
    await t.post(ch, '@Builder two');
    await t.post(ch, '@Builder three');
    t.step(ch);
    await until('the second turn', () => t.calls.length === 2 && t.turns.isAgentBusyIn(ch, t.bot.id));
    expect(t.calls[1].prompt).toContain('@Builder three');
    await t.put({ engine: 'codex', handover: { when: 'done', conversationIds: [ch] } });
    t.finish(ch);
    await t.switcher.whenIdle();
    await t.orchestrator.whenIdle(ch);
    return { ...t, ch };
  };

  for (const [name, engine] of [['after the usage-limit backup', 'claude'], ['after leaving a Mind', 'minds']] as const) {
    it(`is not answered again ${name}, and the next turn still gets all of it`, async () => {
      const t = await readAhead(engine);
      expect(t.agent().engine).toBe('codex');
      expect(t.calls.filter((c) => c.agent.engine === 'codex')).toHaveLength(0);
      await t.say(t.ch, '@Builder four');
      const p = t.calls.at(-1)!.prompt;
      expect(t.calls.filter((c) => c.agent.engine === 'codex')).toHaveLength(1);
      for (const line of ['[Derek]: @Builder one', `[Builder (you)]: ${engine} reply 1`, '[Derek]: @Builder three', `[Builder (you)]: ${engine} reply 2`, '[Derek]: @Builder four']) expect(p).toContain(line);
    });
  }
});

describe('the last switch note in a chat is right', () => {
  it('when the agent switches back before it replied there, with and without a summary', async () => {
    const t = await setup();
    const ch = await t.channel('launch');
    const quiet = await t.channel('never-been-there');
    await t.say(ch, '@Builder hi');
    await t.start(t.dm.id, 'a');
    await t.put({ engine: 'codex', handover: { when: 'done', conversationIds: [t.dm.id] } });
    t.finish(t.dm.id);
    await t.switcher.whenIdle();
    await t.put({ engine: 'claude' });
    await t.put({ engine: 'grok' });
    const heads = async (id: string) => (await t.notes(id)).map((m) => m.text.split('. ')[0].replace(/\.$/, ''));
    const all = ['Builder switched from Claude to Codex', 'Builder switched from Codex to Claude', 'Builder switched from Claude to Grok'];
    expect(await heads(t.dm.id)).toEqual(all);
    expect(await heads(ch)).toEqual(all);
    expect(await heads(quiet)).toEqual([]);
    expect((await t.notes(t.dm.id)).at(-1)!.text).toBe('Builder switched from Claude to Grok. Grok starts from its earlier summary and the messages since.');
  });

  for (const kind of ['DM', 'channel'] as const) {
    it(`when the last reply in a ${kind} ended in a rolling summary, which leaves no session`, async () => {
      const t = await setup();
      const id = kind === 'DM' ? t.dm.id : await t.channel('launch');
      await t.say(id, '@Builder one');
      t.state.context = SUMMARY_THRESHOLD + 1;
      await t.say(id, '@Builder two');
      t.state.context = 1000;
      expect((await t.notes(id)).map((m) => m.kind)).toEqual(['summary']);
      expect(await t.db.liveSessions(t.bot.id)).toEqual([]);
      await t.put({ engine: 'codex' });
      expect((await t.notes(id)).slice(1).map((m) => m.text)).toEqual(["Builder switched from Claude to Codex. Codex starts from this chat's summary and the messages since."]);
      // The rest stays quiet: the chat it never wrote in.
      const other = kind === 'DM' ? await t.channel('never-been-there') : t.dm.id;
      expect(await t.notes(other)).toEqual([]);
    });
  }

  it('in a channel whose sessions a new branch ended, and not in one it was removed from or whose history was cleared', async () => {
    const t = await setup();
    const [moved, left] = [await t.channel('moved'), await t.channel('left')];
    for (const id of [moved, left, t.dm.id]) await t.say(id, '@Builder hi');
    await t.db.resetSessions(moved);
    await t.db.removeMember(left, t.bot.id);
    await t.call('DELETE', `/api/conversations/${t.dm.id}/messages`);
    await t.put({ engine: 'codex' });
    expect(await t.notes(moved)).toHaveLength(1);
    expect(await t.notes(left)).toEqual([]);
    expect(await t.notes(t.dm.id)).toEqual([]);
  });

  it('also after a rename, and in a channel archived meanwhile', async () => {
    const t = await setup();
    const ch = await t.channel('launch');
    await t.say(ch, '@Builder hi');
    await t.put({ engine: 'codex' });
    await t.db.updateConversation(ch, { archivedAt: new Date().toISOString() });
    await t.put({ name: 'Maker', engine: 'claude' });
    expect((await t.notes(ch)).at(-1)!.text).toMatch(/^Maker switched from Codex to Claude\./);
  });
});

describe('cancelling at the very moment it happens', () => {
  for (const what of ['cancel', 'another target'] as const) {
    it(`${what}: either it counts, or the answer says it was too late`, async () => {
      const t = await setup();
      await t.start(t.dm.id, 'a');
      await t.put({ engine: 'codex', handover: { when: 'done', conversationIds: [t.dm.id] } });
      // The first thing the move reads from the database: the request arrives while that is on its way.
      const real = t.db.workedIn.bind(t.db);
      let answer: ReturnType<typeof t.call> | undefined;
      t.db.workedIn = async (id) => {
        const r = await real(id);
        if (!answer) { answer = what === 'cancel' ? t.call('DELETE', `/api/agents/${t.bot.id}/switch`) : t.put({ engine: 'grok' }); await new Promise((x) => setTimeout(x, 10)); }
        return r;
      };
      t.finish(t.dm.id);
      await t.switcher.whenIdle();
      const r = await answer!;
      if (what === 'cancel') expect([r.status, t.agent().engine]).toEqual([409, 'codex']);
      else expect([r.status, t.agent().engine, t.agent().switching]).toEqual([200, 'grok', undefined]);
    });
  }
});

describe('the backup: no summary', () => {
  const backup = async (t: Awaited<ReturnType<typeof setup>>, why: string) => {
    await t.say(t.dm.id, 'first');
    await t.start(t.dm.id, 'second');
    await t.put({ engine: 'codex', handover: { when: 'done', conversationIds: [t.dm.id] } });
    t.finish(t.dm.id);
    await t.switcher.whenIdle();
    expect(t.agent().engine).toBe('codex');
    expect(await t.db.handovers.list(t.dm.id)).toEqual([]);
    expect((await t.notes(t.dm.id)).map((m) => [m.kind, m.text])).toEqual([
      ['chat', `Builder switched from Claude to Codex. Claude couldn't write a summary (${why}), so Codex starts from the full chat history.`]]);
    await t.say(t.dm.id, 'third');
    const p = t.calls.at(-1)!.prompt;
    for (const line of ['[Derek]: first', '[Builder]: claude reply 1', '[Derek]: second', '[Builder]: claude reply 2']) expect(p).toContain(line);
    expect(p).toMatch(/\(Now:\)\nthird$/);
  };

  it('the usage limit is reached (Claude writes that out as if it were the reply)', async () => {
    const t = await setup();
    const limit = "You've hit your session limit · resets 3am";
    t.state.handover = async () => ({ text: limit, blocks: [{ type: 'text', text: limit }], apiError: limit });
    await backup(t, limit);
  });

  it('the turn fails', async () => {
    const t = await setup();
    t.state.handover = async () => { throw new Error('spawn claude ENOENT\nstack'); };
    await backup(t, 'spawn claude ENOENT');
  });

  it('the session is gone: it is not asked again in a fresh one that knows nothing', async () => {
    const t = await setup();
    t.state.handover = async () => ({ sessionNotFound: true, error: 'No conversation found' });
    await backup(t, 'its session is gone');
    expect(t.calls.filter((c) => HANDOVER.test(c.prompt))).toHaveLength(1);
  });

  it('the turn hangs and ignores being stopped: the agent is free again, and what it returns later changes nothing', async () => {
    const t = await setup({ timeoutMs: 40 });
    let late: (r: Partial<RunTurnResult>) => void = () => {};
    t.state.handover = () => new Promise((r) => { late = r; });
    await backup(t, 'it took too long');
    late({ text: 'too late' });
    await new Promise((r) => setTimeout(r, 20));
    expect((await t.db.getSession(t.dm.id, t.bot.id, t.ws.id))?.claudeSessionId).toMatch(/^codex:/);
    expect(await t.db.handovers.list(t.dm.id)).toEqual([]);
  });

  it('runner: an API error reported as a successful result is marked as one', async () => {
    const query = (() => (async function* () {
      yield { type: 'assistant', parent_tool_use_id: null, session_id: 's', message: { content: [{ type: 'text', text: 'limit reached' }] } };
      yield { type: 'result', subtype: 'success', is_error: true, result: 'limit reached', session_id: 's', total_cost_usd: 0 };
    })()) as unknown as QueryFn;
    const agent = { ...(await setup()).bot };
    const r = await runTurn({ agent, cwd: tmpdir(), prompt: 'x', sessionId: 's', userName: 'D', memoryDir: mkdtempSync(join(tmpdir(), 'm-')), onEvent: () => {} }, { query });
    expect(r).toMatchObject({ apiError: 'limit reached', error: null, text: 'limit reached' });
  });
});

describe('while a switch waits', () => {
  it('cancel leaves the agent as it was, and its waiting messages go to the old engine', async () => {
    const t = await setup();
    await t.start(t.dm.id, 'a');
    await t.put({ engine: 'codex', handover: { when: 'done', conversationIds: [t.dm.id] } });
    await t.post(t.dm.id, 'b');
    expect((await t.call('DELETE', `/api/agents/${t.bot.id}/switch`)).body.switching).toBeUndefined();
    expect((await t.call('DELETE', `/api/agents/${t.bot.id}/switch`)).status).toBe(409);
    t.finish(t.dm.id);
    await t.orchestrator.whenIdle(t.dm.id);
    expect(t.calls.map((c) => [c.agent.engine, c.sessionId])).toEqual([['claude', null], ['claude', 's1']]);
    expect(t.calls[1].prompt).toBe(`${taskReminder(false)}\n\nb`);
    expect(await t.notes(t.dm.id)).toEqual([]);
    expect(await t.db.sql.many('SELECT * FROM engine_switches')).toEqual([]);
  });

  it('cancel while the summary is being written stops it', async () => {
    const t = await setup();
    let signal: AbortSignal | undefined;
    t.state.handover = (i) => new Promise((r) => { signal = i.signal; i.signal!.addEventListener('abort', () => r({ text: 'half', error: 'stopped' })); });
    await t.start(t.dm.id, 'a');
    await t.put({ engine: 'codex', handover: { when: 'now', conversationIds: [t.dm.id] } });
    await until('writing', () => !!signal);
    expect(t.agent().switching!.phase).toBe('summary');
    await t.call('DELETE', `/api/agents/${t.bot.id}/switch`);
    expect(signal!.aborted).toBe(true);
    expect(t.agent()).toMatchObject({ engine: 'claude' });
    expect(await t.db.handovers.list(t.dm.id)).toEqual([]);
    expect((await t.db.listMessages(t.dm.id)).map((m) => m.text)).toEqual(['a', 'half a rep', 'Builder was stopped.']);
  });

  it('another save: other fields land at once, another engine changes the target, the old engine cancels', async () => {
    const t = await setup();
    await t.start(t.dm.id, 'a');
    await t.put({ engine: 'codex', handover: { when: 'done', conversationIds: [t.dm.id] } });
    expect((await t.put({ description: 'builds' })).body).toMatchObject({ description: 'builds', engine: 'claude', switching: { to: { engine: 'codex' } } });
    const r = await t.put({ engine: 'grok', model: 'grok-5' });
    expect(r).toMatchObject({ status: 200, body: { engine: 'claude', model: null, switching: { to: { engine: 'grok', model: 'grok-5' } } } });
    const back = await t.put({ engine: 'claude', model: 'haiku' });
    expect(back.body).toMatchObject({ engine: 'claude', model: 'haiku', description: 'builds' });
    expect(back.body.switching).toBeUndefined();
    t.finish(t.dm.id);
    await t.orchestrator.whenIdle(t.dm.id);
    expect(t.calls.some((c) => HANDOVER.test(c.prompt))).toBe(false);
  });

  it('Stop ends the reply, so the switch goes on; Stop during the summary means no summary', async () => {
    const t = await setup();
    t.state.handover = (i) => new Promise((r) => { i.signal!.addEventListener('abort', () => r({ text: 'half', error: 'stopped' })); });
    await t.start(t.dm.id, 'a');
    await t.put({ engine: 'codex', handover: { when: 'done', conversationIds: [t.dm.id] } });
    await t.post(t.dm.id, 'queued');
    await t.call('POST', `/api/conversations/${t.dm.id}/stop`);
    await until('writing', () => t.calls.some((c) => HANDOVER.test(c.prompt)));
    await t.call('POST', `/api/conversations/${t.dm.id}/stop`);
    await t.switcher.whenIdle();
    await t.orchestrator.whenIdle(t.dm.id);
    expect(t.agent().engine).toBe('codex');
    expect((await t.notes(t.dm.id)).map((m) => m.text)).toEqual(['Builder was stopped.',
      "Builder switched from Claude to Codex. Claude couldn't write a summary (it was stopped), so Codex starts from the full chat history."]);
    expect(t.calls).toHaveLength(2); // Stop dropped the queued message, as always
  });

  it('a message that waits in another chat can be stopped there without waiting for the switch', async () => {
    const t = await setup();
    const ch = await t.channel('launch');
    await t.start(ch, '@Builder long');
    await t.put({ engine: 'codex', handover: { when: 'done', conversationIds: [ch] } });
    await t.post(t.dm.id, 'quick one');
    await until('queued', () => t.orchestrator.queued(t.dm.id).length === 1);
    await t.call('POST', `/api/conversations/${t.dm.id}/stop`);
    await t.orchestrator.whenIdle(t.dm.id); // the channel reply still runs
    expect(t.agent().switching).toBeTruthy();
    t.finish(ch);
    await t.switcher.whenIdle();
    expect(t.calls.some((c) => c.conversationId === t.dm.id)).toBe(false);
  });

  it('the agent can not be deleted or made admin', async () => {
    const t = await setup();
    await t.start(t.dm.id, 'a');
    await t.put({ engine: 'codex', handover: { when: 'done', conversationIds: [t.dm.id] } });
    expect((await t.call('DELETE', `/api/agents/${t.bot.id}`)).status).toBe(409);
    expect((await t.call('POST', `/api/agents/${t.bot.id}/admin`)).status).toBe(409);
    const admin = await ensureAdmin(t.db);
    expect((await t.call('PUT', `/api/agents/${admin.id}`, { engine: 'grok', handover: { when: 'now' } })).status).toBe(400);
    t.finish(t.dm.id);
  });

  it('a restart carries on: the summary comes from the session as it was left, then the switch happens', async () => {
    const t = await setup();
    await t.say(t.dm.id, 'before');
    await t.start(t.dm.id, 'cut off');
    await t.put({ engine: 'codex', model: 'gpt-5.5', handover: { when: 'done', conversationIds: [t.dm.id] } });
    t.switcher.close();
    t.turns.stopAll();
    await t.orchestrator.whenIdle(t.dm.id);
    expect(t.agent().engine).toBe('claude');
    expect(t.calls).toHaveLength(2); // nothing new started while shutting down
    t.db.switching.clear(); // a new process knows only what is in the database

    const again = await setup({ db: t.db, dataDir: t.dataDir });
    await again.switcher.resume();
    expect(again.agent().switching).toMatchObject({ phase: 'summary', to: { engine: 'codex', model: 'gpt-5.5' } });
    await again.say(t.dm.id, 'still there?');
    const [handover, next] = again.calls;
    expect(handover).toMatchObject({ sessionId: 's1', agent: { engine: 'claude' } });
    expect(next).toMatchObject({ sessionId: null, agent: { engine: 'codex', model: 'gpt-5.5' } });
    expect(next.prompt).toContain('not said yet');
    expect(await t.db.sql.many('SELECT * FROM engine_switches')).toEqual([]);
  });

  it("another laptop's waiting switch is left to that laptop", async () => {
    const t = await setup();
    await t.db.sql.run(`INSERT INTO engine_switches (agent_id, machine_id, from_engine, target, conversation_ids, created_at) VALUES ($1, 'other', 'claude', '{}', '[]', '')`, [t.bot.id]);
    await t.switcher.resume();
    expect(t.agent().switching).toBeUndefined();
    expect(await t.db.sql.many('SELECT * FROM engine_switches')).toHaveLength(1);
  });
});

describe('a Mind', () => {
  it('is never asked for a summary: everything it did is in the chat', async () => {
    const t = await setup();
    t.db.updateAgent(t.bot.id, { engine: 'minds', mindId: 'm-1' });
    await t.start(t.dm.id, 'think');
    expect((await t.put({ engine: 'claude' })).status).toBe(409);
    await t.put({ engine: 'claude', handover: { when: 'done', conversationIds: [t.dm.id] } });
    t.finish(t.dm.id);
    await t.switcher.whenIdle();
    expect(t.calls).toHaveLength(1);
    expect((await t.notes(t.dm.id)).map((m: Message) => m.text)).toEqual(['Builder switched from Minds to Claude. Claude starts from the full chat history.']);
  });
});

describe('reading and editing the summary', () => {
  it('lists it, says whether the new engine has read it, and an edit reaches a fresh session', async () => {
    const t = await setup();
    await t.start(t.dm.id, 'a');
    await t.put({ engine: 'codex', handover: { when: 'done', conversationIds: [t.dm.id] } });
    t.finish(t.dm.id);
    await t.switcher.whenIdle();
    const url = `/api/conversations/${t.dm.id}/handovers`;
    expect((await t.call('GET', url)).body).toMatchObject([{ agentId: t.bot.id, fromEngine: 'claude', toEngine: 'codex', read: false }] satisfies Partial<AgentHandover>[]);
    expect((await t.call('PUT', `${url}/${t.bot.id}`, { text: ' ' })).status).toBe(400);
    expect((await t.call('PUT', `${url}/nobody`, { text: 'x' })).status).toBe(404);
    expect((await t.call('PUT', `${url}/${t.bot.id}`, { text: 'EDITED' })).body.text).toBe('EDITED');
    await t.say(t.dm.id, 'go on');
    expect(t.calls.at(-1)!.prompt).toContain('EDITED');
    expect((await t.call('GET', url)).body[0].read).toBe(true);
    await t.call('DELETE', `/api/conversations/${t.dm.id}/messages`);
    expect((await t.call('GET', url)).body).toEqual([]);
  });
});
