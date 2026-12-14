import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { taskOfferOf, taskReportOf, type Agent, type ConversationWithMembers } from 'shared';
import { ensureAdmin } from '../src/admin.ts';
import { createApp } from '../src/app.ts';
import { parseBeside } from '../src/beside.ts';
import { openTestDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { Orchestrator } from '../src/orchestrator.ts';
import { ApprovalBroker } from '../src/permissions.ts';
import { ProfileStore } from '../src/profile.ts';
import type { RunTurnInput, RunTurnResult } from '../src/runner.ts';
import { TurnCoordinator } from '../src/turns.ts';
import { tempRepo } from './helpers.ts';

/** Stage 52 in work channels: the Manager reads a new message beside the agents still working. */

type Reply = string | ((i: RunTurnInput) => string | Promise<string>);
const CARD = "SAY: That's better as its own task.\n\nTASK: Add a blog\nGoal: a blog.\n@Cody: write it";
const gate = () => { let open!: () => void; const wait = new Promise<void>((r) => { open = r; }); return { open, wait }; };
const isBeside = (i: RunTurnInput) => i.prompt.includes('still working, and Derek just sent');

/** A work channel of a git project with the Manager (PM), Dana and Cody. The PM's replies beside working agents are in
 *  `beside`; everyone's other replies run in order, the last one repeating. */
async function setup(replies: Record<string, Reply[]>, beside: Reply[] = []) {
  const db = await openTestDb();
  const bus = new EventBus();
  const dataDir = mkdtempSync(join(tmpdir(), 'data-'));
  const shop = await db.createWorkspace({ name: 'Shop', path: tempRepo() });
  await ensureAdmin(db);
  const dana = db.createAgent({ name: 'Dana', description: 'Frontend' });
  const cody = db.createAgent({ name: 'Cody', description: 'Backend' });
  const dm = await db.createConversation({ kind: 'direct', title: 'Dana', workspaceId: shop.id });
  await db.addMember(dm.id, dana.id);
  const calls: (RunTurnInput & { who: string })[] = [];
  const counts: Record<string, number> = {};
  let pmRunning = 0;
  let pmMost = 0;
  const run = async (i: RunTurnInput): Promise<RunTurnResult> => {
    const who = isBeside(i) ? 'beside' : i.agent.name;
    calls.push({ ...i, who });
    const n = counts[who] = (counts[who] ?? 0) + 1;
    const list = who === 'beside' ? beside : replies[who] ?? ['Done.'];
    const r = list[Math.min(n, list.length) - 1];
    if (i.agent.admin) pmMost = Math.max(pmMost, ++pmRunning);
    const text = typeof r === 'function' ? await r(i) : r;
    if (i.agent.admin) pmRunning -= 1;
    if (text.startsWith('ERROR ')) return { text: '', blocks: [], sessionId: null, costUsd: null, error: text.slice(6) };
    return { text, blocks: [{ type: 'text', text }], sessionId: `s-${i.agent.id}`, costUsd: 0, error: null };
  };
  const approvals = new ApprovalBroker({ db, bus });
  const turns = new TurnCoordinator({ db, bus, run, dataDir, approvals });
  const orch = new Orchestrator({ db, bus, turns, userName: 'Derek' });
  const importDir = join(dataDir, 'claude-agents');
  mkdirSync(importDir);
  const app = createApp({ db, bus, turns, orchestrator: orch, approvals, dataDir, importDir, profile: new ProfileStore(db, dataDir, () => 'Derek'), ghSignedIn: () => false });
  const call = async (method: string, url: string, body?: unknown) => {
    const res = await app.request(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: res.status === 204 ? null : await res.json() };
  };
  const id = (await call('POST', '/api/conversations', { title: 'checkout', memberIds: [dana.id, cody.id], workspaceId: shop.id })).body.id as string;
  const post = (text: string, to = id) => call('POST', `/api/conversations/${to}/messages`, { text });
  const until = async (done: () => boolean | Promise<boolean>) => { for (let i = 0; i < 400 && !await done(); i++) await new Promise((r) => setTimeout(r, 10)); expect(await done()).toBe(true); };
  const ran = (who: string, n = 1) => until(() => calls.filter((c) => c.who === who).length >= n);
  const texts = async (to = id) => (await db.listMessages(to)).map((m) => m.text);
  const said = (text: string) => until(async () => (await texts()).some((t) => t.includes(text)));
  const idle = async (to = id) => { await new Promise((r) => setTimeout(r, 40)); await orch.whenIdle(to); await new Promise((r) => setTimeout(r, 40)); };
  const who = () => calls.map((c) => c.who).join(' ');
  const offer = async (to = id) => (await db.listMessages(to)).filter((m) => taskOfferOf(m)).at(-1)!;
  return { db, bus, orch, call, id, dm: dm.id, dana, calls, post, until, ran, texts, said, idle, who, offer, pmMost: () => pmMost };
}

describe('a new message while agents work', () => {
  it('a related one is queued at once, done after the current work, once, and is in the one wrap-up', async () => {
    const work = gate();
    const s = await setup({
      PM: ['@Dana: build the checkout', '@Dana: add the footer', 'SAY: The checkout and the footer are in.'],
      Dana: [async () => { await work.wait; return 'Built it.'; }, 'Added the footer.'],
    }, ["QUEUE: Got it, that's part of this work. I've queued it."]);
    await s.post('build the checkout');
    await s.ran('Dana');
    await s.post('also add a footer');
    await s.said("Got it, that's part of this work. I've queued it.");
    // Answered beside Dana: she still runs, and nobody else started.
    expect(s.who()).toBe('PM Dana beside');
    expect(s.calls[2]).toMatchObject({ noTools: true });
    expect(s.calls[2].prompt).toContain('Dana is still working');
    expect(s.calls[1].signal!.aborted).toBe(false);
    expect((await s.texts()).join()).not.toContain('QUEUE');
    work.open();
    await s.idle();
    expect(s.who()).toBe('PM Dana beside PM Dana PM');
    expect(s.calls[3].prompt).toContain('was told it is queued: "also add a footer"');
    expect(s.calls[3].prompt).toContain('[Dana]: Built it.'); // her report is dated before the message she didn't see
    expect(s.calls[5].prompt).toContain('also asked for this while the agents worked: "also add a footer"');
    expect((await s.texts()).filter((t) => t.includes('are in.'))).toHaveLength(1);
    await s.post('thanks');
    await s.idle();
    expect(s.calls.at(-1)!.prompt).not.toContain('(From the app: Derek also asked');
  });
  it('is not lost when the follow-up only wraps up, when the reply assigned someone, or when that turn failed', async () => {
    for (const reply of ["QUEUE: I've queued it.", '@Cody: add a footer', 'ERROR overloaded', 'DONE']) {
      const work = gate();
      const s = await setup({
        PM: reply.startsWith('QUEUE') || reply.startsWith('@')
          ? ['@Dana: build it', 'SAY: The checkout is in.', '@Dana: add the footer', 'SAY: The footer is in too.'] : ['@Dana: build it', '@Dana: add the footer', 'SAY: Both are in.'],
        Dana: [async () => { await work.wait; return 'Built it.'; }, 'Added the footer.'],
      }, [reply]);
      await s.post('build it');
      await s.ran('Dana');
      await s.post('also add a footer');
      await s.ran('beside');
      await new Promise((r) => setTimeout(r, 60));
      work.open();
      await s.idle();
      expect(s.calls.filter((c) => c.who === 'Dana'), reply).toHaveLength(2);
      expect(s.calls.filter((c) => c.who === 'Cody'), reply).toHaveLength(0);
      expect(s.calls.some((c) => c.who === 'PM' && c.prompt.includes('also add a footer')), reply).toBe(true);
      if (reply.startsWith('@')) expect((await s.texts()).some((t) => t.startsWith("Got it. I've queued this"))).toBe(true);
    }
  });
  it('never runs two Manager turns at once, and answers several messages in order', async () => {
    const work = gate();
    const slow = gate();
    const s = await setup({
      PM: ['@Dana: build it', '@Dana: do the rest', 'SAY: All in.'], Dana: [async () => { await work.wait; return 'Built it.'; }, 'Did the rest.'],
    }, [async () => { await slow.wait; return 'QUEUE: First queued.'; }, 'QUEUE: Second queued.']);
    await s.post('build it');
    await s.ran('Dana');
    await s.post('add a footer');
    await s.ran('beside');
    await s.post('add a header');
    work.open(); // Dana is done while the Manager still answers the first message
    await new Promise((r) => setTimeout(r, 80));
    expect(s.who()).toBe('PM Dana beside');
    slow.open();
    await s.idle();
    // Nobody works any more when the second one comes up, so the follow-up reads it itself.
    expect(s.who()).toBe('PM Dana beside PM Dana PM');
    expect(s.pmMost()).toBe(1);
    expect(s.calls[3].prompt).toContain('was told it is queued: "add a footer"');
    expect(s.calls[3].prompt).toContain('[Derek]: add a header');
  });
  it('does not answer a queued message again when the next one comes', async () => {
    const work = gate();
    const s = await setup({ PM: ['@Dana: build it', '@Dana: do the rest', 'SAY: All in.'], Dana: [async () => { await work.wait; return 'Built it.'; }, 'Did the rest.'] }, ['QUEUE: First queued.', 'QUEUE: Second queued.']);
    await s.post('build it');
    await s.ran('Dana');
    await s.post('add a footer');
    await s.said('First queued.');
    await s.post('add a header');
    await s.said('Second queued.');
    expect(s.calls[3].prompt).not.toContain('add a footer');
    work.open();
    await s.idle();
    expect(s.who()).toBe('PM Dana beside beside PM Dana PM');
    for (const text of ['add a footer', 'add a header']) expect(s.calls[4].prompt).toContain(`was told it is queued: "${text}"`);
  });
  it('a question is answered once, with no turn for it afterwards', async () => {
    const work = gate();
    const s = await setup({ Dana: [async () => { await work.wait; return 'Built it.'; }] }, ['SAY: Dana is on the page now.']);
    await s.post('@Dana build it');
    await s.ran('Dana');
    await s.post('who is on this?');
    await s.said('Dana is on the page now.');
    work.open();
    await s.idle();
    expect(s.who()).toBe('Dana beside');
  });
  it('Stop drops what is queued and says so', async () => {
    const s = await setup({ PM: ['@Dana: build it', 'SAY: ok'], Dana: [(i) => new Promise((r) => i.signal!.addEventListener('abort', () => r('half'), { once: true }))] }, ["QUEUE: I've queued it."]);
    await s.post('build it');
    await s.ran('Dana');
    await s.post('also add a footer');
    await s.said("I've queued it.");
    await s.call('POST', `/api/conversations/${s.id}/stop`);
    await s.idle();
    expect(s.who()).toBe('PM Dana beside');
    expect(await s.texts()).toContain('Stopped before it was started: “also add a footer”. Send it again if you still want it.');
    await s.post('never mind');
    await s.idle();
    expect(s.calls.at(-1)!.prompt).not.toContain('told it is queued');
    expect(s.calls.at(-1)!.prompt).toContain('[System]: Stopped before it was started');
  });
  it('keeps the usual path when nobody works, and in a lane run', async () => {
    const work = gate();
    const s = await setup({ PM: ['SAY: Hi.', '@Dana: build it', 'SAY: In.'], Dana: [async () => { await work.wait; return 'Built it.'; }] }, ['QUEUE: no']);
    await s.post('hello');
    await s.idle();
    await s.db.setLanePlan(s.id, { phase: 'running' } as never);
    await s.post('build it');
    await s.ran('Dana');
    await s.post('also add a footer');
    await new Promise((r) => setTimeout(r, 60));
    work.open();
    await s.idle();
    expect(s.who()).toBe('PM PM Dana PM');
  });
});

describe('an unrelated request', () => {
  /** Dana works on the checkout, and the user asks for a blog. */
  const asked = async (pm: Reply[] = ['SAY: ok']) => {
    const work = gate();
    const s = await setup({ PM: pm, Dana: [async () => { await work.wait; return 'Built it.'; }] }, [CARD]);
    await s.post('@Dana build it');
    await s.ran('Dana');
    await s.post('we also need a blog');
    await s.until(async () => !!(await s.offer()));
    return { ...s, work, card: await s.offer() };
  };
  it('gets the card, and nothing here starts for it', async () => {
    const s = await asked();
    expect(taskOfferOf(s.card)).toMatchObject({ title: 'Add a blog', status: 'open' });
    expect(s.card.blocks[0]).toMatchObject({ text: "That's better as its own task." });
    s.work.open();
    await s.idle();
    expect(s.who()).toBe('Dana beside');
    const r = await s.call('POST', `/api/messages/${s.card.id}/task/start`, {});
    expect(r.status).toBe(201);
    const channel = r.body.conversation as ConversationWithMembers;
    expect(channel.members.map((m) => m.name)).toEqual(['PM']);
    await s.idle(channel.id);
    // The Manager here reads that it runs elsewhere, not the request itself.
    await s.post('how is the checkout?');
    await s.idle();
    expect(s.calls.at(-1)!.prompt).not.toContain('we also need a blog');
    expect(s.calls.at(-1)!.prompt).toContain('"Add a blog" finished in #add-a-blog');
  });
  it('Queue it here does it after the current work, once, without asking the Manager first', async () => {
    const s = await asked(['@Cody: write the blog', 'SAY: The blog is in.']);
    expect((await s.call('POST', `/api/messages/${s.card.id}/task/here`)).status).toBe(201);
    expect((await s.call('POST', `/api/messages/${s.card.id}/task/here`)).status).toBe(409);
    await new Promise((r) => setTimeout(r, 60));
    expect(s.who()).toBe('Dana beside');
    s.work.open();
    await s.idle();
    expect(s.who()).toBe('Dana beside PM Cody PM');
    expect(s.calls[2].prompt).toContain('was told it is queued: "Add a blog\nGoal: a blog.');
    expect((await s.texts()).filter((t) => t === 'The blog is in.')).toHaveLength(1);
  });
  it('an agent the user @mentions follows the same rule', async () => {
    const s = await setup({ Dana: [CARD, 'Wrote the blog.'] });
    await s.post('@Dana we need a blog');
    await s.idle();
    expect(s.calls[0].prompt).toContain("is Derek's latest message a question, or part of this channel's work");
    expect(s.who()).toBe('Dana'); // the brief names Cody, and nobody starts
    await s.call('POST', `/api/messages/${(await s.offer()).id}/task/here`);
    await s.idle();
    expect(s.who()).toBe('Dana Dana');
    expect(s.calls[1].prompt).not.toContain('TASK: <short title>');
  });
});

describe('a task that reports back', () => {
  it("reports the agent's result, not what the Manager said meanwhile, and its brief gets no card", async () => {
    const work = gate();
    const s = await setup({ Dana: [CARD, async () => { await work.wait; return 'The blog is ready.'; }] }, ['SAY: Dana is writing it.']);
    await s.post('we need a blog', s.dm);
    await s.idle(s.dm);
    const channel = (await s.call('POST', `/api/messages/${(await s.offer(s.dm)).id}/task/start`, {})).body.conversation as ConversationWithMembers;
    await s.ran('Dana', 2);
    expect(s.calls[1].prompt).not.toContain('TASK: <short title>');
    await s.post('who is on it?', channel.id);
    await s.ran('beside');
    await new Promise((r) => setTimeout(r, 60));
    work.open();
    await s.idle(channel.id);
    expect((await s.db.listMessages(s.dm)).flatMap((m) => taskReportOf(m) ?? [])).toEqual([expect.objectContaining({ outcome: 'done', result: 'The blog is ready.' })]);
  });
});

describe("the Manager's reply beside the agents", () => {
  const dana = { id: 'd', name: 'Dana', slug: 'dana' } as Agent;
  const pm = { id: 'pm', name: 'PM', slug: 'pm' } as Agent;
  const read = (text: string) => parseBeside(text, [dana, pm], pm);
  it('counts as queued when it is unclear', () => {
    expect(read('QUEUE: Got it.\nQUEUE: Next up.')).toEqual({ outcome: 'queued', text: 'Got it.\n\nNext up.' });
    expect(read("That's part of this, I've queued it.")).toMatchObject({ outcome: 'queued' });
    expect(read('SAY: Sure.\n@Dana: do it')).toEqual({ outcome: 'queued', text: 'Sure.' });
    expect(read('SAY: It is blue.')).toEqual({ outcome: 'answered', text: 'It is blue.' });
    expect(read(CARD)).toEqual({ outcome: 'offered', text: '' });
    expect(read('DONE')).toBeNull();
  });
});
