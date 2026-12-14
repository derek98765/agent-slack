import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Agent, AgentEngine, MessageBlock } from 'shared';
import { openTestDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { Orchestrator } from '../src/orchestrator.ts';
import { buildMindsIntro, buildPersonaAppend, progressLines } from '../src/prompt.ts';
import { buildOrchestratorPrompt, parseRoutingReply, shapeReply } from '../src/routing.ts';
import type { RunTurnInput, RunTurnResult } from '../src/runner.ts';
import { TurnCoordinator } from '../src/turns.ts';
import { didWork, unfinishedPart } from '../src/wrapUp.ts';
import { makeAdmin } from './helpers.ts';

type Reply = string | Partial<RunTurnResult>;
const EDIT: MessageBlock = { type: 'tool_use', id: 'e', name: 'Edit', input: { file_path: 'index.html' } };
const READ: MessageBlock = { type: 'tool_use', id: 'r', name: 'Read', input: { file_path: 'index.html' } };
const edited = (text: string): Reply => ({ text, blocks: [EDIT, { type: 'text', text }] });

/** A work channel with the Manager (PM), Dana and Cody. `replies` are each agent's turns in order; the last one repeats. */
async function setup(replies: Record<string, Reply[]>) {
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
    const list = replies[name] ?? ['ok'];
    const r = list[Math.min(n, list.length) - 1];
    const own = typeof r === 'string' ? { text: r } : r;
    const text = own.text ?? '';
    return { text, blocks: text ? [{ type: 'text', text }] : [], sessionId: `s-${i.agent.id}`, costUsd: 0, error: null, ...own };
  };
  const turns = new TurnCoordinator({ db, bus, run, dataDir: mkdtempSync(join(tmpdir(), 'd-')) });
  const orch = new Orchestrator({ db, bus, turns, userName: 'Derek' });
  const say = async (text: string) => {
    const message = await db.insertMessage({ conversationId: conv.id, sender: 'user', text });
    orch.handleUserMessage((await db.getConversation(conv.id))!, message);
    await orch.whenIdle(conv.id);
  };
  const who = () => calls.map((c) => c.agent).join(' ');
  return { db, conv, orch, calls, say, who, dana };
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
  it('is asked when agents worked on after its last turn and the app paused them', async () => {
    const s = await setup({ PM: ['@Dana: do it', 'SAY: Dana did it.', 'SAY: They went back and forth, so it is not finished.'], Dana: [edited('Did it. @Cody have a look')], Cody: ['@Dana change this'] });
    await s.db.updateConversation(s.conv.id, { maxAgentTurns: 3 });
    await s.say('do it');
    expect(s.calls.at(-1)).toMatchObject({ agent: 'PM', prompt: expect.stringContaining(ASKED) });
    expect(s.calls.filter((c) => c.prompt.includes(ASKED))).toHaveLength(1);
    expect(s.orch.unfinished(s.conv.id)).toMatchObject({ outcome: 'stopped' });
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
