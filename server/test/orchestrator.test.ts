import { describe, expect, it } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openTestDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { TurnCoordinator } from '../src/turns.ts';
import { Orchestrator, buildCatchUp, parseMentions } from '../src/orchestrator.ts';
import type { RunTurnInput, RunTurnResult } from '../src/runner.ts';
import { TaskStore } from '../src/tasks.ts';
import type { Agent, Message } from 'shared';
import type { RouteFn, RouteInput } from '../src/router.ts';

const mk = (name: string, id = name): Agent => ({
  id, name, slug: name.toLowerCase().replace(/\s+/g, '-'), avatar: '', description: '', persona: '', language: null, replyLength: 'medium', tone: null, engine: 'claude', model: null, sandbox: 'workspace-write', networkAccess: false, mindId: null,
  disallowedTools: [], askPatterns: [], alwaysAllow: [], maxBudgetUsd: null, createdAt: '', updatedAt: '',
});

describe('parseMentions', () => {
  const members = [mk('Code Reviewer', 'cr'), mk('Coder', 'c'), mk('Planner', 'p')];
  it('matches names and slugs case-insensitively, in order, de-duplicated, longest name wins', async () => {
    expect(parseMentions('@planner then @Code Reviewer and @coder again @Planner', members).map((a) => a.id)).toEqual(['p', 'cr', 'c']);
    expect(parseMentions('hey @code-reviewer', members).map((a) => a.id)).toEqual(['cr']);
    expect(parseMentions('@Code please', members).map((a) => a.id)).toEqual([]);
    expect(parseMentions('email me@example.com @Nobody', members)).toEqual([]);
  });
});

describe('buildCatchUp', () => {
  const me = mk('Reviewer', 'r'); const other = mk('Planner', 'p');
  const msg = (id: string, sender: Message['sender'], agentId: string | null, text: string): Message =>
    ({ id, conversationId: 'g', sender, agentId, kind: 'chat', text, blocks: [], costUsd: null, createdAt: '' });
  const all = [msg('m1', 'user', null, 'hi all'), msg('m2', 'agent', 'p', 'plan A'), msg('m3', 'system', null, 'restart'), msg('m4', 'agent', 'r', 'my own'), msg('m5', 'user', null, '@Reviewer thoughts?')];
  it('includes only unseen non-system messages from others, prefixed with names', async () => {
    const { bundle, upTo } = buildCatchUp(all, me, [me, other], null, 'Derek', false, 'launch');
    expect(bundle).toBe('[Derek]: hi all\n[Planner]: plan A\n[Derek]: @Reviewer thoughts?');
    expect(upTo).toBe('m5');
  });
  it('starts after last seen and can add a header', async () => {
    const { bundle } = buildCatchUp(all, me, [me, other], 'm2', 'Derek', true, 'launch');
    expect(bundle.split('\n')[0]).toMatch(/#launch.*Derek.*Planner.*Reviewer/);
    expect(bundle).toContain('[Derek]: @Reviewer thoughts?');
    expect(bundle).not.toContain('plan A');
  });
  it('returns an empty bundle when nothing is new', async () => {
    expect(buildCatchUp(all, me, [me, other], 'm5', 'Derek', false, 'x').bundle).toBe('');
  });
});

async function setup(run: (i: RunTurnInput) => Promise<RunTurnResult>, route?: RouteFn) {
  const db = (await openTestDb());
  const bus = new EventBus();
  const a = db.createAgent({ name: 'Planner' });
  const b = db.createAgent({ name: 'Reviewer' });
  const conv = (await db.createConversation({ kind: 'group', title: 'launch' }));
  (await db.addMember(conv.id, a.id)); (await db.addMember(conv.id, b.id));
  const turns = new TurnCoordinator({ db, bus, run, dataDir: mkdtempSync(join(tmpdir(), 'd-')) });
  const orch = new Orchestrator({ db, bus, turns, userName: 'Derek', route });
  const post = async (text: string) => {
    const message = (await db.insertMessage({ conversationId: conv.id, sender: 'user', text }));
    orch.handleUserMessage((await db.getConversation(conv.id))!, message);
  };
  return { db, a, b, conv, orch, post };
}

/** Like (await setup()), plus a PM member set as the channel's orchestrator. `replies` maps agent name → reply text (or a function). */
async function setupPm(replies: Record<string, string | ((prompt: string, n: number) => string)>, route?: RouteFn) {
  const calls: { agent: string; prompt: string }[] = [];
  const counts: Record<string, number> = {};
  const base = (await setup(async (i) => {
    calls.push({ agent: i.agent.name, prompt: i.prompt });
    counts[i.agent.name] = (counts[i.agent.name] ?? 0) + 1;
    const r = replies[i.agent.name];
    const text = typeof r === 'function' ? r(i.prompt, counts[i.agent.name]) : (r ?? 'ok');
    return { text, blocks: [{ type: 'text', text }], sessionId: 's-' + i.agent.id, costUsd: 0, error: null };
  }, route));
  const pm = base.db.createAgent({ name: 'PM', description: 'Project manager' });
  base.db.updateAgent(base.b.id, { description: 'Reviewer: reviews plans' });
  (await base.db.addMember(base.conv.id, pm.id));
  (await base.db.updateConversation(base.conv.id, { orchestratorId: pm.id }));
  return { ...base, pm, calls };
}

/** A run fn whose turns block until released, recording who started. `replies` gives each agent's text per call. */
function gated(replies: Record<string, (n: number) => string> = {}) {
  const started: string[] = [];
  const waiting: Record<string, (() => void)[]> = {};
  const counts: Record<string, number> = {};
  const run = async (i: RunTurnInput) => {
    started.push(i.agent.name);
    counts[i.agent.name] = (counts[i.agent.name] ?? 0) + 1;
    await new Promise<void>((r) => { (waiting[i.agent.name] ??= []).push(r); });
    const text = replies[i.agent.name]?.(counts[i.agent.name]) ?? `${i.agent.name} done`;
    return { text, blocks: [{ type: 'text' as const, text }], sessionId: 's-' + i.agent.id, costUsd: 0, error: null };
  };
  const release = (name: string) => { waiting[name]?.shift()?.(); };
  const tick = () => new Promise((r) => setTimeout(r, 10));
  return { run, started, release, tick };
}

describe('Orchestrator waves (parallel agents)', () => {
  it('two agents mentioned in one message start together', async () => {
    const g = gated();
    const { db, conv, orch, post } = (await setup(g.run));
    await post('@Planner and @Reviewer go');
    await g.tick();
    expect(g.started).toEqual(['Planner', 'Reviewer']); // both running before either finished
    g.release('Reviewer'); g.release('Planner');
    await orch.whenIdle(conv.id);
    expect((await db.listMessages(conv.id)).map((m) => m.text).sort()).toEqual(['@Planner and @Reviewer go', 'Planner done', 'Reviewer done'].sort());
  });

  it('mentions from a parallel wave form one de-duplicated next wave after both finish', async () => {
    const g = gated({ Planner: (n) => (n === 1 ? 'ping @Reviewer' : 'ok'), Reviewer: (n) => (n === 1 ? 'ping @Planner' : 'ok') });
    const { conv, orch, post } = (await setup(g.run));
    await post('@Planner @Reviewer');
    await g.tick();
    g.release('Planner');
    await g.tick();
    expect(g.started).toHaveLength(2); // Reviewer's turn still running: no new wave yet
    g.release('Reviewer');
    await g.tick();
    expect(g.started.slice(2).sort()).toEqual(['Planner', 'Reviewer']); // second wave, both at once
    g.release('Planner'); g.release('Reviewer');
    await orch.whenIdle(conv.id);
    expect(g.started).toHaveLength(4);
  });

  it('a PM round runs its assignments together, then one follow-up', async () => {
    const g = gated({ PM: (n) => (n === 1 ? '@Planner: a\n@Reviewer: b' : 'DONE') });
    const { db, conv, orch, post } = (await setup(g.run));
    const pm = db.createAgent({ name: 'PM' });
    (await db.addMember(conv.id, pm.id));
    (await db.updateConversation(conv.id, { orchestratorId: pm.id }));
    await post('do a and b');
    await g.tick();
    g.release('PM');
    await g.tick();
    expect(g.started).toEqual(['PM', 'Planner', 'Reviewer']);
    g.release('Planner'); g.release('Reviewer');
    await g.tick();
    expect(g.started).toEqual(['PM', 'Planner', 'Reviewer', 'PM']);
    g.release('PM');
    await orch.whenIdle(conv.id);
    expect((await db.listMessages(conv.id)).map((m) => m.kind)).toEqual(['chat', 'routing', 'chat', 'chat']);
  });

  it('THEN in a PM reply runs the steps in order, agents within a step together', async () => {
    const g = gated({ PM: (n) => (n === 1 ? '@Planner: draft\nTHEN\n@Reviewer: critique the draft' : 'DONE') });
    const { db, conv, orch, post } = (await setup(g.run));
    const pm = db.createAgent({ name: 'PM' });
    (await db.addMember(conv.id, pm.id));
    (await db.updateConversation(conv.id, { orchestratorId: pm.id }));
    await post('draft then critique');
    await g.tick();
    g.release('PM');
    await g.tick();
    expect(g.started).toEqual(['PM', 'Planner']); // Reviewer waits for the first step
    g.release('Planner');
    await g.tick();
    expect(g.started).toEqual(['PM', 'Planner', 'Reviewer']);
    g.release('Reviewer');
    await g.tick();
    g.release('PM');
    await orch.whenIdle(conv.id);
    expect(g.started).toEqual(['PM', 'Planner', 'Reviewer', 'PM']);
  });

  it('stop aborts every running turn in the wave and drops what follows', async () => {
    const started: string[] = [];
    const { db, conv, orch, post } = (await setup(async (i) => {
      started.push(i.agent.name);
      await new Promise<void>((r) => i.signal!.addEventListener('abort', () => r(), { once: true }));
      return { text: `half @${i.agent.name === 'Planner' ? 'Reviewer' : 'Planner'}`, blocks: [], sessionId: 's', costUsd: 0, error: 'aborted' };
    }));
    await post('@Planner @Reviewer');
    await new Promise((r) => setTimeout(r, 10));
    expect(started).toEqual(['Planner', 'Reviewer']);
    orch.stop(conv.id);
    await orch.whenIdle(conv.id);
    expect(started).toHaveLength(2);
    expect((await db.listMessages(conv.id)).filter((m) => /stopped/i.test(m.text))).toHaveLength(2);
  });
});

describe('Orchestrator with a PM', () => {
  it('routes a mention-less message through the PM, runs the assignment, then a quiet follow-up', async () => {
    const { db, conv, orch, post, calls } = (await setupPm({
      PM: (_p, n) => (n === 1 ? '@Reviewer: check the plan' : 'DONE'),
      Reviewer: 'Looks fine.',
    }));
    await post('please look at the plan');
    await orch.whenIdle(conv.id);
    expect(calls.map((c) => c.agent)).toEqual(['PM', 'Reviewer', 'PM']);
    expect(calls[0].prompt).toContain('- Reviewer: Reviewer: reviews plans');
    expect(calls[0].prompt).toContain('- Planner:');
    expect(calls[0].prompt).not.toContain('- PM:');
    expect(calls[0].prompt).toContain('[Derek]: please look at the plan');
    expect(calls[1].prompt).toContain('[PM]: @Reviewer: check the plan');
    expect(calls[2].prompt).toContain('[Reviewer]: Looks fine.');
    const msgs = (await db.listMessages(conv.id));
    expect(msgs.map((m) => [m.sender, m.kind, m.text])).toEqual([
      ['user', 'chat', 'please look at the plan'],
      ['agent', 'routing', '@Reviewer: check the plan'],
      ['agent', 'chat', 'Looks fine.'],
    ]);
  });

  it('keeps a preamble, misspelled names and SAY/ASK lines as text; no assignment means no follow-up', async () => {
    const { db, conv, orch, post, calls } = (await setupPm({ PM: (_p, n) => (n === 1 ? 'Sure:\n@Reviewer: check it' : 'SAY: all done, nice work') , Reviewer: 'fine' }));
    await post('go');
    await orch.whenIdle(conv.id);
    expect(calls.map((c) => c.agent)).toEqual(['PM', 'Reviewer', 'PM']);
    const msgs = (await db.listMessages(conv.id));
    expect(msgs[1]).toMatchObject({ kind: 'routing', text: 'Sure:\n@Reviewer: check it' });
    expect(msgs.at(-1)).toMatchObject({ kind: 'chat', text: 'all done, nice work' });

    const bad = (await setupPm({ PM: '@Reviewr: check it' }));
    await bad.post('go');
    await bad.orch.whenIdle(bad.conv.id);
    expect(bad.calls.map((c) => c.agent)).toEqual(['PM']);
    expect((await bad.db.listMessages(bad.conv.id)).at(-1)).toMatchObject({ kind: 'chat', text: '@Reviewr: check it' });
  });

  it('a mention bypasses the PM; mentioning the PM makes it orchestrate', async () => {
    const { conv, orch, post, calls } = (await setupPm({ PM: (_p, n) => (n === 1 ? '@Planner: do it' : 'DONE'), Reviewer: 'hi', Planner: 'did it' }));
    await post('@Reviewer hi');
    await orch.whenIdle(conv.id);
    expect(calls.map((c) => c.agent)).toEqual(['Reviewer']);
    await post('@PM put Planner on this');
    await orch.whenIdle(conv.id);
    expect(calls.map((c) => c.agent)).toEqual(['Reviewer', 'PM', 'Planner', 'PM']);
    expect(calls[1].prompt).toContain('Members you can assign');
  });

  it('follow-up rounds count against the loop cap; the first round is free', async () => {
    const { db, conv, orch, post, calls } = (await setupPm({
      PM: (_p, n) => (n === 1 ? '@Planner: step one' : '@Reviewer: step two'),
      Planner: 'one done', Reviewer: 'two done',
    }));
    (await db.updateConversation(conv.id, { maxAgentTurns: 1 }));
    await post('two steps please');
    await orch.whenIdle(conv.id);
    // PM (free) → Planner (free) → PM follow-up (1 chained) → Reviewer refused by the cap.
    expect(calls.map((c) => c.agent)).toEqual(['PM', 'Planner', 'PM']);
    expect((await db.listMessages(conv.id)).at(-1)?.text).toMatch(/agent-to-agent/i);
  });

  /** A router that picks the named members, recording what it was asked. */
  const router = (names: string[], extra: Partial<{ costUsd: number; error: string }> = {}) => {
    const asked: RouteInput[] = [];
    const route: RouteFn = async (i) => {
      asked.push(i);
      return { agents: i.members.filter((m) => names.includes(m.name)), costUsd: extra.costUsd ?? 0.002, error: extra.error ?? null };
    };
    return { route, asked };
  };

  it('without an orchestrator the router picks who a mention-less message is for; only they run, with a note', async () => {
    const r = router(['Planner', 'Reviewer']);
    const { db, conv, orch, post, calls } = (await setupPm({ Planner: 'I can plan that', Reviewer: 'PASS' }, r.route));
    (await db.updateConversation(conv.id, { orchestratorId: null }));
    (await db.insertMessage({ conversationId: conv.id, sender: 'user', text: 'earlier context' }));
    const idle: string[][] = [];
    orch.onIdle((_id, ran) => idle.push(ran));
    await post('anyone?');
    await orch.whenIdle(conv.id);
    expect(r.asked).toHaveLength(1);
    expect(r.asked[0].message).toBe('anyone?');
    expect(r.asked[0].recent).toEqual(['[Derek]: earlier context']);
    expect(r.asked[0].members.map((m) => m.name).sort()).toEqual(['PM', 'Planner', 'Reviewer']);
    expect(calls.map((c) => c.agent).sort()).toEqual(['Planner', 'Reviewer']);
    expect(calls.every((c) => c.prompt.includes('The app picked you') && c.prompt.includes('PASS'))).toBe(true);
    const msgs = (await db.listMessages(conv.id));
    expect(msgs.map((m) => m.text)).toEqual(['earlier context', 'anyone?', 'Routed to Planner and Reviewer.', 'I can plan that']);
    expect(msgs[2].sender).toBe('system');
    expect(msgs[2].costUsd).toBe(0.002); // the router's cost counts toward the channel's total and cap
    expect(idle.at(-1)).toEqual([db.listAgents().find((a) => a.name === 'Planner')!.id]); // a PASS isn't work done
  });

  it('when the router picks nobody, or fails, no agent runs and a note says so', async () => {
    const none = router([]);
    const a = (await setupPm({}, none.route));
    (await a.db.updateConversation(a.conv.id, { orchestratorId: null }));
    await a.post('just a note to self');
    await a.orch.whenIdle(a.conv.id);
    expect(a.calls).toEqual([]);
    expect((await a.db.listMessages(a.conv.id)).at(-1)?.text).toBe('No agent picked this up. Mention one with @.');

    const failing = router(['Planner'], { error: 'not logged in' });
    const b = (await setupPm({}, failing.route));
    (await b.db.updateConversation(b.conv.id, { orchestratorId: null }));
    await b.post('hello?');
    await b.orch.whenIdle(b.conv.id);
    expect(b.calls).toEqual([]);
    expect((await b.db.listMessages(b.conv.id)).at(-1)?.text).toMatch(/Couldn't pick an agent.*not logged in/);
  });

  it('a routed reply chains its @mentions as usual; the chained turn gets no routing note', async () => {
    const r = router(['Planner']);
    const { db, conv, orch, post, calls } = (await setupPm({ Planner: '@Reviewer check this plan', Reviewer: 'looks fine' }, r.route));
    (await db.updateConversation(conv.id, { orchestratorId: null }));
    await post('we need a plan');
    await orch.whenIdle(conv.id);
    expect(calls.map((c) => c.agent)).toEqual(['Planner', 'Reviewer']);
    expect(calls[1].prompt).not.toContain('The app picked you');
    expect((await db.listMessages(conv.id)).map((m) => m.text)).toEqual(['we need a plan', 'Routed to Planner.', '@Reviewer check this plan', 'looks fine']);
  });

  it('the router is skipped when the message mentions someone or the channel has an orchestrator', async () => {
    const r = router(['Reviewer']);
    const a = (await setupPm({ Planner: 'ok' }, r.route));
    (await a.db.updateConversation(a.conv.id, { orchestratorId: null }));
    await a.post('@Planner go');
    await a.orch.whenIdle(a.conv.id);
    expect(a.calls.map((c) => c.agent)).toEqual(['Planner']);
    expect(a.calls[0].prompt).not.toContain('The app picked you');

    const b = (await setupPm({ PM: 'DONE' }, r.route));
    await b.post('anything');
    await b.orch.whenIdle(b.conv.id);
    expect(b.calls.map((c) => c.agent)).toEqual(['PM']);
    expect(r.asked).toEqual([]);
  });

  it('stopping the channel while the router runs starts no one', async () => {
    let release!: () => void;
    const route: RouteFn = async (i) => { await new Promise<void>((res) => { release = res; }); return { agents: i.members, costUsd: 0, error: null }; };
    const { db, conv, orch, post, calls } = (await setupPm({}, route));
    (await db.updateConversation(conv.id, { orchestratorId: null }));
    await post('hi all');
    await new Promise((res) => setTimeout(res, 10));
    orch.stop(conv.id);
    release();
    await orch.whenIdle(conv.id);
    expect(calls).toEqual([]);
    expect((await db.listMessages(conv.id)).map((m) => m.text)).toEqual(['hi all']);
  });
});

describe('Orchestrator', () => {
  it('runs mentioned agents together; each sees the other reply on its next turn; last_seen advances', async () => {
    const prompts: { agent: string; prompt: string }[] = [];
    const { db, a, b, conv, orch, post } = (await setup(async (i) => {
      prompts.push({ agent: i.agent.name, prompt: i.prompt });
      const text = `${i.agent.name} reply`;
      return { text, blocks: [{ type: 'text', text }], sessionId: 's-' + i.agent.id, costUsd: 0, error: null };
    }));
    await post('@Planner and @Reviewer, go');
    await orch.whenIdle(conv.id);
    expect(prompts.map((p) => p.agent)).toEqual(['Planner', 'Reviewer']);
    expect(prompts[0].prompt).toContain('[Derek]: @Planner and @Reviewer, go');
    expect(prompts[0].prompt.split('\n')[0]).toContain('#launch');
    expect(prompts[1].prompt).not.toContain('Planner reply'); // same wave: built before Planner finished
    const msgs = (await db.listMessages(conv.id));
    expect(msgs.map((m) => m.sender)).toEqual(['user', 'agent', 'agent']);
    expect((await db.getSession(conv.id, a.id))?.lastSeenMessageId).toBe(msgs[0].id);
    expect((await db.getSession(conv.id, b.id))?.lastSeenMessageId).toBe(msgs[0].id);
    await post('@Reviewer thoughts?');
    await orch.whenIdle(conv.id);
    expect(prompts[2].prompt).toContain('[Planner]: Planner reply'); // caught up now
  });

  it('two posts before the agent starts are batched into one bundle', async () => {
    const prompts: string[] = [];
    const { conv, orch, post } = (await setup(async (i) => { prompts.push(i.prompt); return { text: 'ok', blocks: [{ type: 'text', text: 'ok' }], sessionId: 's', costUsd: 0, error: null }; }));
    await post('@Planner first'); await post('@Planner second');
    await orch.whenIdle(conv.id);
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain('[Derek]: @Planner first\n[Derek]: @Planner second');
  });

  it('a post that lands mid-turn runs the agent again with only the new message and no header', async () => {
    const prompts: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const { conv, orch, post } = (await setup(async (i) => {
      prompts.push(i.prompt);
      if (prompts.length === 1) await gate;
      return { text: 'ok', blocks: [{ type: 'text', text: 'ok' }], sessionId: 's', costUsd: 0, error: null };
    }));
    await post('@Planner first');
    await new Promise((r) => setTimeout(r, 5));
    await post('@Planner second');
    release();
    await orch.whenIdle(conv.id);
    expect(prompts).toHaveLength(2);
    expect(prompts[1]).toBe('[Derek]: @Planner second');
  });

  it('a failed turn still advances last_seen and the queue continues', async () => {
    const seen: string[] = [];
    const { db, a, b, conv, orch, post } = (await setup(async (i) => {
      seen.push(i.agent.name);
      if (i.agent.name === 'Planner') return { text: '', blocks: [], sessionId: 's', costUsd: 0, error: 'error_during_execution' };
      return { text: 'fine', blocks: [{ type: 'text', text: 'fine' }], sessionId: 's', costUsd: 0, error: null };
    }));
    await post('@Planner @Reviewer');
    await orch.whenIdle(conv.id);
    expect(seen).toEqual(['Planner', 'Reviewer']);
    expect((await db.getSession(conv.id, a.id))?.lastSeenMessageId).toBeTruthy();
    expect((await db.listMessages(conv.id)).at(-1)?.text).toBe('fine');
    void b;
  });

  it('no mentions means no turns; direct chats still get one turn', async () => {
    const seen: string[] = [];
    const { db, a, conv, orch, post } = (await setup(async (i) => { seen.push(i.agent.name); return { text: 'x', blocks: [{ type: 'text', text: 'x' }], sessionId: 's', costUsd: 0, error: null }; }));
    await post('hello everyone');
    await orch.whenIdle(conv.id);
    expect(seen).toEqual([]);
    const direct = (await db.createConversation({ kind: 'direct', title: 'Planner' })); (await db.addMember(direct.id, a.id));
    const m = (await db.insertMessage({ conversationId: direct.id, sender: 'user', text: 'hi' }));
    orch.handleUserMessage((await db.getConversation(direct.id))!, m);
    await orch.whenIdle(direct.id);
    expect(seen).toEqual(['Planner']);
  });

  it('agents reply to each other until the loop cap, then one system note', async () => {
    const seen: string[] = [];
    const { db, conv, orch, post } = (await setup(async (i) => {
      seen.push(i.agent.name);
      const text = i.agent.name === 'Planner' ? '@Reviewer your turn' : '@Planner back to you';
      return { text, blocks: [{ type: 'text', text }], sessionId: 's-' + i.agent.id, costUsd: 0, error: null };
    }));
    await post('@Planner go');
    await orch.whenIdle(conv.id);
    // 1 user-triggered turn + 4 chained (the default cap), then the 5th chained mention is refused.
    expect(seen).toEqual(['Planner', 'Reviewer', 'Planner', 'Reviewer', 'Planner']);
    const msgs = (await db.listMessages(conv.id));
    expect(msgs.at(-1)?.sender).toBe('system');
    expect(msgs.at(-1)?.text).toMatch(/agent-to-agent/i);
    expect(msgs.filter((m) => m.sender === 'system')).toHaveLength(1);
    (await db.updateConversation(conv.id, { maxAgentTurns: 1 }));
    await post('@Reviewer again');
    await orch.whenIdle(conv.id);
    expect(seen.slice(5)).toEqual(['Reviewer', 'Planner']);
    expect((await db.listMessages(conv.id)).filter((m) => m.sender === 'system')).toHaveLength(2);
  });

  it('a chained mention of an agent from the same wave runs it again with only what it missed', async () => {
    const prompts: { agent: string; prompt: string }[] = [];
    const { conv, orch, post } = (await setup(async (i) => {
      prompts.push({ agent: i.agent.name, prompt: i.prompt });
      const text = i.agent.name === 'Planner' ? '@Reviewer look at this' : 'looks good';
      return { text, blocks: [{ type: 'text', text }], sessionId: 's', costUsd: 0, error: null };
    }));
    await post('@Planner @Reviewer');
    await orch.whenIdle(conv.id);
    expect(prompts.map((p) => p.agent)).toEqual(['Planner', 'Reviewer', 'Reviewer']);
    expect(prompts[2].prompt).toBe('[Planner]: @Reviewer look at this');
  });

  it('ignores self mentions', async () => {
    const seen: string[] = [];
    const { conv, orch, post } = (await setup(async (i) => {
      seen.push(i.agent.name);
      const text = '@Planner note to self';
      return { text, blocks: [{ type: 'text', text }], sessionId: 's', costUsd: 0, error: null };
    }));
    await post('@Planner hi');
    await orch.whenIdle(conv.id);
    expect(seen).toEqual(['Planner']);
  });

  it('stop aborts the running turn, drops queued work, and ignores mentions in the partial reply', async () => {
    const seen: string[] = [];
    let started!: () => void;
    const startedP = new Promise<void>((r) => (started = r));
    const { db, conv, orch, post } = (await setup(async (i) => {
      seen.push(i.agent.name);
      if (seen.length === 1) {
        started();
        await new Promise<void>((r) => i.signal!.addEventListener('abort', () => r(), { once: true }));
        return { text: 'half @Reviewer', blocks: [{ type: 'text', text: 'half @Reviewer' }], sessionId: 's', costUsd: 0, error: 'This operation was aborted' };
      }
      return { text: 'ok', blocks: [{ type: 'text', text: 'ok' }], sessionId: 's', costUsd: 0, error: null };
    }));
    await post('@Planner');
    await startedP;
    orch.stop(conv.id);
    await orch.whenIdle(conv.id);
    expect(seen).toEqual(['Planner']);
    const msgs = (await db.listMessages(conv.id));
    expect(msgs.map((m) => m.sender)).toEqual(['user', 'agent', 'system']);
    expect(msgs[1].text).toBe('half @Reviewer');
    expect(msgs[2].text).toMatch(/stopped/i);
    await post('@Reviewer now');
    await orch.whenIdle(conv.id);
    expect(seen).toEqual(['Planner', 'Reviewer']);
  });

  it('cost cap skips dispatch with a note until the cap is raised, in groups and direct chats', async () => {
    const seen: string[] = [];
    const { db, a, conv, orch, post } = (await setup(async (i) => {
      seen.push(i.agent.name);
      return { text: 'ok', blocks: [{ type: 'text', text: 'ok' }], sessionId: 's', costUsd: 0.6, error: null };
    }));
    (await db.updateConversation(conv.id, { maxCostUsd: 0.5 }));
    await post('@Planner one'); await orch.whenIdle(conv.id);
    await post('@Planner two'); await orch.whenIdle(conv.id);
    expect(seen).toEqual(['Planner']);
    const msgs = (await db.listMessages(conv.id));
    expect(msgs.at(-1)?.sender).toBe('system');
    expect(msgs.at(-1)?.text).toMatch(/cost cap/i);
    (await db.updateConversation(conv.id, { maxCostUsd: 5 }));
    await post('@Planner three'); await orch.whenIdle(conv.id);
    expect(seen).toEqual(['Planner', 'Planner']);

    const direct = (await db.createConversation({ kind: 'direct', title: 'Planner' })); (await db.addMember(direct.id, a.id));
    (await db.updateConversation(direct.id, { maxCostUsd: 0 }));
    const m = (await db.insertMessage({ conversationId: direct.id, sender: 'user', text: 'hi' }));
    orch.handleUserMessage((await db.getConversation(direct.id))!, m);
    await orch.whenIdle(direct.id);
    expect(seen).toHaveLength(2);
    expect((await db.listMessages(direct.id)).at(-1)?.text).toMatch(/cost cap/i);
  });
});

describe('Orchestrator in a task channel (PM picks from all agents)', () => {
  /** A channel with only the PM, linked to a task; Planner and Reviewer exist but aren't members. */
  async function setupTask(replies: Record<string, string | ((prompt: string, n: number) => string)>) {
    const base = (await setupPm(replies));
    const { db, conv, pm } = base;
    const task = (await db.createConversation({ kind: 'group', title: 'task-fix' }));
    (await db.addMember(task.id, pm.id));
    (await db.updateConversation(task.id, { orchestratorId: pm.id }));
    await new TaskStore(db.sql).create('ws', { title: 'Fix', description: '', status: 'in_progress', assignee: null, priority: 'medium', branch: null, conversationId: task.id });
    void conv;
    const idle: { id: string; ran: string[] }[] = [];
    base.orch.onIdle((id, ran) => idle.push({ id, ran }));
    const brief = async (text: string) => {
      (await db.insertMessage({ conversationId: task.id, sender: 'user', kind: 'task', text }));
      base.orch.handleTaskBrief((await db.getConversation(task.id))!);
    };
    return { ...base, task, idle, brief };
  }

  it('lists every agent, adds the ones it assigns, runs them, and reports who ran when idle', async () => {
    const { db, task, orch, calls, idle, brief, b } = (await setupTask({ PM: (_p, n) => (n === 1 ? '@Reviewer: review it\n@Nobody: x' : 'SAY: done'), Reviewer: 'fine' }));
    await brief('Task: Fix. @Planner is mentioned but the PM still handles this.');
    await orch.whenIdle(task.id);
    expect(calls.map((c) => c.agent)).toEqual(['PM', 'Reviewer', 'PM']);
    expect(calls[0].prompt).toContain('Agents you can assign');
    expect(calls[0].prompt).toContain('- Planner:');
    expect(calls[0].prompt).toContain('- Reviewer:');
    expect((await db.getConversation(task.id))!.members.map((m) => m.name).sort()).toEqual(['PM', 'Reviewer']);
    expect((await db.getConversation(task.id))!.taskId).not.toBeNull();
    const texts = (await db.listMessages(task.id)).map((m) => m.text);
    expect(texts).toContain('PM added Reviewer to the channel.');
    expect(texts.at(-1)).toBe('done');
    expect(idle).toEqual([{ id: task.id, ran: [b.id] }]);
  });

  it('a normal channel keeps its members-only prompt; a PM that only says DONE ran nobody', async () => {
    const { conv, orch, post, calls } = (await setupPm({ PM: 'DONE' }));
    const idle: string[][] = [];
    orch.onIdle((_id, ran) => idle.push(ran));
    await post('anything?');
    await orch.whenIdle(conv.id);
    expect(calls[0].prompt).toContain('Members you can assign');
    expect(calls[0].prompt).not.toContain('Agents you can assign');
    expect(idle).toEqual([[]]);
  });
});
