import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { describe, expect, it } from 'vitest';
import type { Agent, AgentEngine, MessageBlock } from 'shared';
import { openTestDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { Orchestrator } from '../src/orchestrator.ts';
import { buildMindsIntro, buildPersonaAppend, progressLines } from '../src/prompt.ts';
import { buildOrchestratorPrompt, parseRoutingReply, shapeReply } from '../src/routing.ts';
import type { RunTurnInput, RunTurnResult } from '../src/runner.ts';
import { TurnCoordinator } from '../src/turns.ts';
import { createUpdateServer } from '../src/updateTool.ts';
import { didWork, unfinishedPart } from '../src/wrapUp.ts';
import { makeAdmin } from './helpers.ts';

type Reply = string | Partial<RunTurnResult>;
const EDIT: MessageBlock = { type: 'tool_use', id: 'e', name: 'Edit', input: { file_path: 'index.html' } };
const READ: MessageBlock = { type: 'tool_use', id: 'r', name: 'Read', input: { file_path: 'index.html' } };
const edited = (text: string): Reply => ({ text, blocks: [EDIT, { type: 'text', text }] });

/** A work channel with the Manager (PM), Dana and Cody. `replies` are each agent's turns in order; the last one repeats.
 *  `during` runs inside a turn, before it answers. */
async function setup(replies: Record<string, Reply[]>, during?: (name: string, n: number) => Promise<void>) {
  const db = await openTestDb();
  const bus = new EventBus();
  const dana = db.createAgent({ name: 'Dana' });
  const cody = db.createAgent({ name: 'Cody' });
  const pm = db.createAgent({ name: 'PM' });
  const conv = await db.createConversation({ kind: 'group', title: 'shop', maxAgentTurns: 10 });
  for (const a of [dana, cody, pm]) await db.addMember(conv.id, a.id);
  await makeAdmin(db, pm.id);
  const calls: { agent: string; prompt: string }[] = [];
  const counts: Record<string, number> = {};
  const run = async (i: RunTurnInput): Promise<RunTurnResult> => {
    const name = i.agent.name;
    calls.push({ agent: name, prompt: i.prompt });
    const n = counts[name] = (counts[name] ?? 0) + 1;
    await during?.(name, n);
    const list = replies[name] ?? ['ok'];
    const r = list[Math.min(n, list.length) - 1];
    const own = typeof r === 'string' ? { text: r } : r;
    const text = own.text ?? '';
    return { text, blocks: text ? [{ type: 'text', text }] : [], sessionId: `s-${i.agent.id}`, costUsd: 0, error: null, ...own };
  };
  const turns = new TurnCoordinator({ db, bus, run, dataDir: mkdtempSync(join(tmpdir(), 'd-')) });
  const orch = new Orchestrator({ db, bus, turns, userName: 'Derek' });
  const post = async (text: string) => {
    const message = await db.insertMessage({ conversationId: conv.id, sender: 'user', text });
    orch.handleUserMessage((await db.getConversation(conv.id))!, message);
  };
  const say = async (text: string) => { await post(text); await orch.whenIdle(conv.id); };
  const who = () => calls.map((c) => c.agent).join(' ');
  return { db, conv, orch, calls, post, say, who, dana };
}
const ASKED = "hasn't heard how it went";

describe('the Manager always wraps up (stage 57)', () => {
  it('is asked once when it stays silent after real work, and the answer is several short messages', async () => {
    const s = await setup({ PM: ['SAY: Dana will rename it.\n@Dana: rename it', 'DONE', 'SAY: The new name is live.\nSAY: Nothing else changed.'], Dana: [edited('Renamed it.')] });
    await s.say('call it Coffee mug');
    expect(s.who()).toBe('PM Dana PM PM');
    expect(s.calls[3].prompt).toContain(ASKED);
    expect((await s.db.listMessages(s.conv.id)).at(-1)?.text).toBe('The new name is live.\n\nNothing else changed.');
  });
  it('is not asked when it wrapped up, asked the user, or only said DONE twice', async () => {
    for (const last of ['SAY: It is live.', 'ASK: Which blue?', 'It is live.']) {
      const s = await setup({ PM: ['@Dana: do it', last], Dana: [edited('Did it.')] });
      await s.say('do it');
      expect(s.who(), last).toBe('PM Dana PM');
    }
    const silent = await setup({ PM: ['@Dana: do it', 'DONE'], Dana: [edited('Did it.')] });
    await silent.say('do it');
    expect(silent.who()).toBe('PM Dana PM PM'); // asked once, never again
    await silent.say('@Dana do more');
    expect(silent.who()).toBe('PM Dana PM PM Dana'); // the user asked Dana directly: her own summary is the answer
  });
  it('is not asked after a quick question, whose answer only read files', async () => {
    const s = await setup({ PM: ['@Dana: answer this', 'DONE'], Dana: [{ text: 'It is blue.', blocks: [READ, { type: 'text', text: 'It is blue.' }] }] });
    await s.say('which colour is the button?');
    expect(s.who()).toBe('PM Dana PM');
  });
  it('hears which agent failed and why, also when nothing was posted or the error came as a reply', async () => {
    for (const failure of [{ text: '', blocks: [], error: 'usage limit reached' }, { text: 'usage limit reached', apiError: 'usage limit reached' }] as Reply[]) {
      const s = await setup({ PM: ['@Dana: do it\n@Cody: do that', 'DONE', 'SAY: Half of it is done.'], Dana: [failure], Cody: [edited('Did that.')] });
      await s.say('do both');
      expect(s.who()).toMatch(/^PM (Dana Cody|Cody Dana) PM PM$/);
      for (const call of s.calls.slice(-2)) expect(call.prompt).toContain('not finished: Dana: usage limit reached');
      expect(s.orch.unfinished(s.conv.id)).toMatchObject({ outcome: 'failed' });
    }
    const alone = await setup({ PM: ['@Dana: do it', 'SAY: Dana could not do it.'], Dana: [{ text: '', blocks: [], error: 'boom' }] });
    await alone.say('do it');
    expect(alone.who()).toBe('PM Dana PM'); // her error is the news
  });
  it('a failure is settled once someone else finished the work; a failed review is not', async () => {
    const s = await setup({ PM: ['@Dana: do it', '@Cody: do it instead', 'SAY: Cody did it.'], Dana: [{ text: '', blocks: [], error: 'boom' }], Cody: [edited('Did it.')] });
    await s.say('do it');
    expect(s.orch.unfinished(s.conv.id)).toBeNull();
    const review = await setup({ PM: ['@Dana: do it\nTHEN\n@Cody: review it', 'SAY: The review found a problem.'], Dana: [edited('Did it.')], Cody: ['**FAIL**: the link is broken.'] });
    await review.say('do it');
    expect(review.orch.unfinished(review.conv.id)).toMatchObject({ outcome: 'failed' });
  });
  it('is asked when the app paused the agents before its follow-up', async () => {
    const s = await setup({ PM: ['@Dana: do it', 'SAY: Dana did it, but Cody never got to check it.'], Dana: [edited('Did it. @Cody please check this')] });
    await s.db.updateConversation(s.conv.id, { maxAgentTurns: 0 });
    await s.say('do it');
    expect(s.who()).toBe('PM Dana PM');
    expect(s.calls.at(-1)!.prompt).toContain(ASKED);
    expect(s.orch.unfinished(s.conv.id)).toMatchObject({ outcome: 'stopped' });
  });
  it('tells the Manager, when it is asked to wrap up, that the reply limit cut the second look short', async () => {
    const s = await setup({ PM: ['@Dana: do it', 'SAY: Dana did it, but Cody never got to check it.'], Dana: [edited('Did it. @Cody please check this')] });
    await s.db.updateConversation(s.conv.id, { maxAgentTurns: 0 });
    await s.say('do it');
    const ask = s.calls.at(-1)!.prompt;
    expect(ask).toContain(ASKED);
    expect(ask).toContain('(From the app, not finished: Cody: The limit on agent replies was reached');
    expect(ask).toContain("Don't report this as done.");
    // A stop by the user keeps its own note in the chat and isn't repeated to the Manager.
    const stopped: Awaited<ReturnType<typeof setup>> = await setup({ PM: ['@Dana: do it', 'DONE', 'SAY: Dana was stopped.'], Dana: [edited('Did it.')] },
      async (name) => { if (name === 'Dana') await stopped.orch.stopAgent(stopped.conv.id, stopped.dana.id); });
    await stopped.say('do it');
    expect(stopped.orch.unfinished(stopped.conv.id)).toMatchObject({ outcome: 'stopped' });
    const report = stopped.calls.find((c) => c.prompt.includes(ASKED));
    expect(report).toBeDefined();
    expect(report!.prompt).not.toContain('not finished');
  });
  it('wraps up once when one agent did the work and another checked it, whoever they mention', async () => {
    for (const plan of ['@Dana: rename it\nTHEN\n@Cody: check it', '@Dana: rename it']) {
      const s = await setup({
        PM: [plan, 'SAY: The new name is everywhere.', 'SAY: A second wrap-up.'],
        Dana: [edited('Renamed it. @Cody please check this'), 'As I said, it is renamed.'], Cody: ['It looks right, @Dana did it all. @PM done.', 'Nothing new from me.'],
      });
      await s.say('We are renaming the shop');
      // Without the THEN step, Dana's mention is a real hand-over: Cody checks before the wrap-up, not after.
      expect(s.who(), plan).toBe('PM Dana Cody PM');
      expect(s.calls.at(-1)!.prompt).toContain('It looks right');
    }
  });
  it('a hand-over between agents that worked side by side still works, once', async () => {
    const s = await setup({ PM: ['@Dana: do it\n@Cody: do that', 'SAY: Both are done.'], Dana: [edited('Did it. @Cody please check this')], Cody: [edited('Did that.'), 'Checked, @Dana is right.'] });
    await s.say('do both');
    expect(s.who()).toMatch(/^PM (Dana Cody|Cody Dana) Cody PM$/);
  });
  it('tells the Manager when a mention started nobody, so the second look is assigned and wrapped up once', async () => {
    const s = await setup({
      PM: ['@Cody: review it\nTHEN\n@Dana: fix it', '@Cody: take a second look', 'SAY: Cody checked the fix, all good.'],
      Cody: [{ text: 'Found a typo.' }, edited('Second look done, all good.')], Dana: [edited('Fixed it. @Cody: it is ready for your second look.')],
    });
    await s.say('review and fix the page');
    // Cody already had a turn, so the app did not start him from Dana's mention: the Manager is told and sends him.
    expect(s.who()).toBe('PM Cody Dana PM Cody PM');
    const note = 'Dana mentioned Cody, and the app did not start Cody. If Dana asked Cody for something that is still needed, assign Cody; don\'t say it is under way.';
    expect(s.calls[3].prompt).toContain(note);
    expect(s.calls[5].prompt).not.toContain('did not start');
    expect(s.calls.filter((c) => c.prompt.includes(ASKED))).toHaveLength(0);
    expect((await s.db.listMessages(s.conv.id)).filter((m) => m.text === 'Cody checked the fix, all good.')).toHaveLength(1);
  });
  it('tells it once per mention, and in a fix round that goes back and forth too', async () => {
    const s = await setup({
      PM: ['@Cody: review it\nTHEN\n@Dana: fix it', '@Cody: take a second look\nTHEN\n@Dana: fix what he finds', '@Cody: check again', 'SAY: Done.'],
      Cody: [{ text: 'Found a typo.' }, edited('Still one typo.'), edited('All good.')],
      Dana: [edited('Fixed it. @Cody: ready for a second look.'), edited('Fixed again. @Cody: ready for a second look.')],
    });
    await s.say('review and fix the page');
    expect(s.who()).toBe('PM Cody Dana PM Cody Dana PM Cody PM');
    const withNote = s.calls.map((c, i) => [i, c.prompt.split('Dana mentioned Cody').length - 1] as const).filter(([, n]) => n).map(([i, n]) => `${i}:${n}`);
    expect(withNote).toEqual(['3:1', '6:1']);
  });
  it('adds no note when nobody was skipped', async () => {
    const s = await setup({ PM: ['@Dana: do it', 'SAY: Done.'], Dana: [edited('Did it.')] });
    await s.say('do it');
    expect(s.calls.every((c) => !c.prompt.includes('did not start'))).toBe(true);
  });
  it('is asked again only for new work after its wrap-up, never for talk', async () => {
    for (const [reply, asked] of [['Nothing new from me.', 0], [edited('Changed one more thing.'), 1]] as [Reply, number][]) {
      // The user writes to Dana while the PM is wrapping up, so she has another turn in the same round after it.
      const s = await setup({ PM: ['@Dana: do it', 'SAY: Dana did it.', 'SAY: One more thing changed.'], Dana: [edited('Did it.'), reply] },
        async (name, n) => { if (name === 'PM' && n === 2) await s.post('@Dana anything else?'); });
      await s.say('do it');
      expect(s.who()).toBe(`PM Dana PM Dana${asked ? ' PM' : ''}`);
      expect(s.calls.filter((c) => c.prompt.includes(ASKED))).toHaveLength(asked);
    }
  });
  it("the wrap-up never asks for branches or commits, and the first reply isn't always the same", async () => {
    const s = await setup({ PM: ['@Dana: do it', 'DONE', 'SAY: Done.'], Dana: [edited('Did it.')] });
    await s.say('do it');
    const rule = "Don't name branches, commits or hashes unless Derek brought them up";
    expect(s.calls[0].prompt).toContain(rule);
    expect(s.calls[0].prompt).not.toContain('no file names, branches');
    expect(s.calls.find((c) => c.prompt.includes(ASKED))!.prompt).toContain(rule);
    expect(buildOrchestratorPrompt({ title: 't', members: [], self: { name: 'PM' } as Agent, userName: 'Derek', bundle: '', anyAgent: true })).not.toContain('the branch is ready');
    expect(progressLines('text', 'Derek').join('\n')).toContain('Say it back differently from one first reply to the next');
  });
  it('stays out of a lane run, which has its own report, and hears no wrap-up rule there', async () => {
    const s = await setup({ PM: ['@Dana: do it', 'DONE'], Dana: [edited('Did it.')] });
    await s.db.setLanePlan(s.conv.id, { phase: 'running' } as never);
    await s.say('do it');
    expect(s.who()).toBe('PM Dana PM');
    expect(s.calls[0].prompt).not.toContain("don't reply DONE");
    const after = await setup({ PM: ['@Dana: do it', 'DONE'], Dana: [edited('Did it.')] });
    await after.db.setLanePlan(after.conv.id, { phase: 'reported' } as never);
    await after.say('one more thing');
    expect(after.who()).toBe('PM Dana PM PM');
  });
});

describe('what counts as work', () => {
  it('is a changed file or a commit, not reading', () => {
    expect(didWork([EDIT])).toBe(true);
    expect(didWork([{ type: 'tool_use', id: 'c', name: 'Bash', input: { command: 'git add a && git commit -m x' } }])).toBe(true);
    expect(didWork([READ, { type: 'tool_use', id: 'l', name: 'Bash', input: { command: 'git log' } }, { type: 'text', text: 'I read it' }])).toBe(false);
  });
  it('a reply is unfinished on an error or a failed review only', () => {
    const r = (text: string): RunTurnResult => ({ text, blocks: [{ type: 'text', text }], sessionId: null, costUsd: 0, error: null });
    expect(unfinishedPart(null)).toMatchObject({ outcome: 'failed' });
    expect(unfinishedPart(r('@PM: FAIL\n- the link'))).toMatchObject({ outcome: 'failed' });
    expect(unfinishedPart(r('PASS. No failures.'))).toBeNull();
    expect(unfinishedPart(r('Fails no more.'))).toBeNull();
  });
});

describe('the tone rules (stage 57)', () => {
  const agent = { id: 'a', name: 'Dana', slug: 'dana', avatar: '', description: 'Designer', persona: '', language: null, replyLength: 'concise', tone: 'direct', engine: 'claude', model: null, disallowedTools: [], askPatterns: [], alwaysAllow: [], createdAt: '', updatedAt: '' } as unknown as Agent;
  it('reach every engine, with a short version for Minds, next to the agent’s own style', () => {
    for (const engine of ['claude', 'codex', 'gemini', 'grok', 'muse'] as AgentEngine[]) {
      const s = buildPersonaAppend({ ...agent, engine }, '/m/MEMORY.md', 'Derek');
      expect(s).toContain('two or three full sentences in the first person');
      expect(s).toContain('write like a person in a chat');
      expect(s).toContain('- Length: Keep replies short');
    }
    const minds = buildMindsIntro({ ...agent, engine: 'minds' }, 'Derek');
    expect(minds).toContain('two or three sentences in the first person');
    expect(minds).toContain('write like a person in a chat');
  });
  it('give a good and a bad example for a small fix, a big job and an unclear request, and no longer ban "Got it"', () => {
    const s = progressLines('text', 'Derek').join('\n');
    for (const kind of ['Small fix', 'Big job', 'Unclear']) expect(s).toContain(`- ${kind}`);
    expect(s.match(/Not: "/g)).toHaveLength(3);
    expect(s).not.toContain('never a stock opener');
  });
  it('name the agent’s language for every update, and say the style covers them', async () => {
    const chinese = buildPersonaAppend({ ...agent, language: 'Traditional Chinese' }, '/m/MEMORY.md', 'Derek');
    expect(chinese).toContain('Every update, the first included, follows your Style, so write it in Traditional Chinese.');
    expect(chinese).toContain('progress updates included');
    expect(buildPersonaAppend(agent, '/m/MEMORY.md', 'Derek')).toContain('follows your Style: language, length and tone.');
    const described = async (language: string | null) => {
      const server = createUpdateServer(() => true, language);
      const client = new Client({ name: 'test', version: '1' });
      const [a, b] = InMemoryTransport.createLinkedPair();
      await server.instance.connect(b);
      await client.connect(a);
      try { return (await client.listTools()).tools[0].description; } finally { await client.close(); }
    };
    expect(await described('Traditional Chinese')).toContain('written in Traditional Chinese');
    expect(await described(null)).toContain('follows your Style section: language, length and tone');
  });
  it('show the Manager two examples that change from turn to turn, with nobody’s real name', () => {
    const line = (bundle: string) => buildOrchestratorPrompt({ title: 'shop', members: [agent], self: { ...agent, id: 'pm' }, userName: 'Derek', bundle }).split('\n').find((l) => l.startsWith('Before the assignments'))!;
    const lines = Array.from({ length: 12 }, (_, i) => line(`[Derek]: request ${i}`));
    expect(new Set(lines).size).toBeGreaterThan(3);
    for (const l of lines) { expect(l.match(/"SAY: /g)).toHaveLength(2); expect(l).not.toMatch(/Dana|Quinn|Cody|You want/); }
    expect(line('same')).toBe(line('same'));
  });
  it('show an agent openings of its own per chat, the same all through it', () => {
    const rules = (chatId: string) => buildPersonaAppend({ ...agent, chatId } as Agent, '/m/MEMORY.md', 'Derek');
    expect(new Set(Array.from({ length: 12 }, (_, i) => /- Small fix: "(.*)/.exec(rules(`chat-${i}`))![1])).size).toBeGreaterThan(2);
    expect(rules('chat-1')).toBe(rules('chat-1'));
  });
  it('have the Manager say who does what before it assigns, in lines the app still parses', () => {
    const p = buildOrchestratorPrompt({ title: 'shop', members: [agent], self: { ...agent, id: 'pm' }, userName: 'Derek', bundle: '', wrapsUp: true });
    expect(p).toContain('tell Derek in one or two SAY lines who is doing what');
    expect(p).toContain("don't reply DONE");
    const text = 'SAY: You want it renamed.\nSAY: Dana will do it.\n@Dana: rename `Mug`';
    const parsed = parseRoutingReply(text, [agent], { ...agent, id: 'pm' });
    expect(parsed.assignments).toHaveLength(1);
    expect(shapeReply(parsed, text)).toEqual({ kind: 'routing', text });
  });
  it('keep each SAY line a message of its own, also above a question card', () => {
    const shape = (text: string) => shapeReply(parseRoutingReply(text, [agent], { ...agent, id: 'pm' }), text);
    expect(shape('SAY: One.\nSAY: Two.\nDONE')).toEqual({ kind: 'chat', text: 'One.\n\nTwo.' });
    expect(shape('SAY: One.\n\nSAY: Two.\nMore.')).toEqual({ kind: 'chat', text: 'One.\n\nTwo.\nMore.' });
    expect(shape('SAY: One.\nSAY: Two.\nASK: Which?\n- A: a\n- B: b')).toMatchObject({ kind: 'ask', text: 'One.\n\nTwo.' });
  });
});
