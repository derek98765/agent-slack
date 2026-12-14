import { describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { questionOf, type Agent, type Message, type QuestionItem, type ServerEvent } from 'shared';
import { openTestDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { TurnCoordinator } from '../src/turns.ts';
import { Orchestrator } from '../src/orchestrator.ts';
import { ApprovalBroker } from '../src/permissions.ts';
import { createApp } from '../src/app.ts';
import { ProfileStore } from '../src/profile.ts';
import { parseQuestionBlocks, QuestionBroker, questionsFromTool, toolAnswers } from '../src/questions.ts';
import { parseRoutingReply, shapeReply } from '../src/routing.ts';
import { buildMindsIntro, buildPersonaAppend, taskReminder } from '../src/prompt.ts';
import type { RunTurnInput, RunTurnResult } from '../src/runner.ts';
import { makeAdmin } from './helpers.ts';

const Q1 = {
  question: 'Which date library should we use?', header: 'Library', multiSelect: false,
  options: [{ label: 'date-fns (Recommended)', description: 'Small' }, { label: 'Moment', description: 'Big' }],
};
const Q2 = {
  question: 'Which pages need dark mode?', header: 'Dark mode', multiSelect: true,
  options: [{ label: 'Settings', description: '' }, { label: 'Chat', description: '' }, { label: 'Board', description: '' }],
};
const flush = () => new Promise((r) => setTimeout(r, 15));

/** An app with a Claude agent ("Asker") that calls AskUserQuestion, a Codex agent and a Mind that end their replies with
 *  a QUESTION block, and a PM. Each agent has a DM; `channel` has all of them with the PM as orchestrator. */
async function setup(opts: { replies?: Record<string, string> } = {}) {
  const db = await openTestDb();
  const bus = new EventBus();
  const events: ServerEvent[] = [];
  bus.subscribe((e) => events.push(e));
  const dataDir = mkdtempSync(join(tmpdir(), 'data-'));
  mkdirSync(join(dataDir, 'workspace'));
  const ws = await db.createWorkspace({ name: 'Default', path: join(dataDir, 'workspace') });
  await db.setSetting('selected_workspace_id', ws.id);
  const asker = db.createAgent({ name: 'Asker' });
  const codex = db.createAgent({ name: 'Codex', engine: 'codex' });
  const mind = db.createAgent({ name: 'Luna', engine: 'minds', mindId: 'm1' });
  const pm = db.createAgent({ name: 'PM' });
  const dms: Record<string, string> = {};
  for (const a of [asker, codex, mind, pm]) {
    const c = await db.createConversation({ kind: 'direct', title: a.name });
    await db.addMember(c.id, a.id);
    dms[a.name] = c.id;
  }
  const channel = await db.createConversation({ kind: 'group', title: 'build', workspaceId: ws.id });
  for (const a of [asker, codex, pm]) await db.addMember(channel.id, a.id);
  await makeAdmin(db, pm.id);

  const prompts: Record<string, string[]> = {};
  const toolResults: unknown[] = [];
  const run = async (i: RunTurnInput): Promise<RunTurnResult> => {
    (prompts[i.agent.name] ??= []).push(i.prompt);
    if (i.agent.name === 'Asker' && i.prompt.includes('ask me')) {
      const r = await i.canUseTool!('AskUserQuestion', { questions: [Q1, Q2] }, { signal: i.signal!, suggestions: [], toolUseID: 't1' } as never);
      toolResults.push(r);
      const text = r?.behavior === 'allow' ? `Going with ${JSON.stringify(r.updatedInput?.answers)}` : 'stopped';
      return { text, blocks: [{ type: 'tool_use', id: 't1', name: 'AskUserQuestion', input: {} }, { type: 'text', text }], sessionId: `s-${i.agent.id}`, costUsd: 0, error: null };
    }
    const text = opts.replies?.[i.agent.name] ?? `${i.agent.name} done`;
    return { text, blocks: [{ type: 'text', text }], sessionId: `${i.agent.engine === 'codex' ? 'codex:' : i.agent.engine === 'minds' ? 'minds:' : ''}s-${i.agent.id}`, costUsd: 0, error: null };
  };
  const approvals = new ApprovalBroker({ db, bus });
  const questions = new QuestionBroker({ db, bus });
  const profile = await new ProfileStore(db, dataDir, () => 'derek').load();
  const turns = new TurnCoordinator({ db, bus, run, dataDir, approvals, questions, userName: () => profile.get().displayName, lateMinds: async () => null, mindsRecheckMs: [] });
  const orchestrator = new Orchestrator({ db, bus, turns });
  const app = createApp({ db, bus, turns, orchestrator, approvals, questions, dataDir, importDir: join(dataDir, 'none'), profile });
  const call = (method: string, url: string, body?: unknown) =>
    app.request(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const send = (convId: string, text: string) => call('POST', `/api/conversations/${convId}/messages`, { text });
  /** Waits until the conversation has a question message, and returns it. */
  const questionIn = async (convId: string): Promise<Message> => {
    for (let n = 0; n < 100; n++) {
      const m = (await db.listMessages(convId)).find((x) => questionOf(x));
      if (m) return m;
      await flush();
    }
    throw new Error('no question');
  };
  return { db, bus, events, app, call, send, turns, orchestrator, questions, asker, codex, mind, pm, dms, channel, prompts, toolResults, questionIn, dataDir };
}

describe("stage 32: the tool's answer", () => {
  it('reads AskUserQuestion input and refuses a malformed one', () => {
    expect(questionsFromTool({ questions: [Q1] })).toEqual([Q1]);
    expect(questionsFromTool({ questions: [{ ...Q1, options: [Q1.options[0]] }] })).toBeNull(); // one option
    expect(questionsFromTool({ questions: [Q1, Q1, Q1, Q1, Q1] })).toBeNull(); // five questions
    expect(questionsFromTool({})).toBeNull();
  });

  it('round-trips single, multi, Other, several questions and "let the agent decide"', () => {
    const qs = [Q1, Q2] as QuestionItem[];
    expect(toolAnswers(qs, { answers: [{ selected: ['Moment'], other: null }, { selected: ['Settings', 'Board'], other: 'the login page' }] })).toEqual({
      answers: { [Q1.question]: 'Moment', [Q2.question]: 'Settings, Board, the login page' },
    });
    expect(toolAnswers(qs, { answers: [{ selected: [], other: 'Luxon' }, { selected: ['Chat'], other: null }] }).answers[Q1.question]).toBe('Luxon');
    const decided = toolAnswers(qs, { decide: true }).answers;
    expect(Object.keys(decided)).toEqual([Q1.question, Q2.question]);
    expect(decided[Q1.question]).toMatch(/best judgment/);
  });
});

describe('stage 32: Claude agents pause on the question', () => {
  it('posts the card, waits, and carries on in the same turn with the answers; the item is read once answered', async () => {
    const s = await setup();
    expect((await s.send(s.dms.Asker, 'ask me something')).status).toBe(201);
    const asked = await s.questionIn(s.dms.Asker);
    expect(asked.kind).toBe('ask');
    expect(asked.sender).toBe('agent');
    expect(questionOf(asked)?.status).toBe('waiting');
    expect(s.turns.isBusy(s.dms.Asker)).toBe(true); // paused mid-turn
    await flush();
    const items = await (await s.call('GET', '/api/activity')).json();
    expect(items.find((i: { messageId: string }) => i.messageId === asked.id)?.kind).toBe('ask');

    // Only one answer for a single-choice question, and every question needs one.
    expect((await s.call('POST', `/api/questions/${asked.id}`, { answers: [{ selected: ['Moment', 'date-fns (Recommended)'], other: null }, { selected: ['Chat'], other: null }] })).status).toBe(400);
    expect((await s.call('POST', `/api/questions/${asked.id}`, { answers: [{ selected: ['Moment'], other: null }] })).status).toBe(400);

    const res = await s.call('POST', `/api/questions/${asked.id}`, { answers: [{ selected: ['Moment'], other: null }, { selected: ['Settings'], other: 'the login page' }] });
    expect(res.status).toBe(200);
    await s.orchestrator.whenIdle(s.dms.Asker);
    await flush();
    expect(s.toolResults[0]).toMatchObject({ behavior: 'allow', updatedInput: { answers: { [Q1.question]: 'Moment', [Q2.question]: 'Settings, the login page' } } });
    const msgs = await s.db.listMessages(s.dms.Asker);
    const after = msgs.find((m) => m.id === asked.id)!;
    expect(questionOf(after)?.status).toBe('answered');
    // The collapsed summary is what the text says too, so the agents and the summaries read the same thing.
    expect(after.text).toContain('Library: Moment');
    expect(after.text).toContain('Dark mode: Settings, the login page');
    expect(msgs.filter((m) => m.sender === 'user')).toHaveLength(1); // the answer went to the tool, not as a message
    expect(msgs.at(-1)?.text).toMatch(/^Going with/);
    expect(s.events.some((e) => e.type === 'message.updated' && e.message.id === asked.id)).toBe(true);
    const read = (await (await s.call('GET', '/api/activity')).json()).find((i: { messageId: string }) => i.messageId === asked.id);
    expect(read.read).toBe(true);
    // Answering twice is refused.
    expect((await s.call('POST', `/api/questions/${asked.id}`, { decide: true })).status).toBe(409);
  });

  it('"let the agent decide" answers every question', async () => {
    const s = await setup();
    await s.send(s.dms.Asker, 'ask me something');
    const asked = await s.questionIn(s.dms.Asker);
    expect((await s.call('POST', `/api/questions/${asked.id}`, { decide: true })).status).toBe(200);
    await s.orchestrator.whenIdle(s.dms.Asker);
    const answers = (s.toolResults[0] as { updatedInput: { answers: Record<string, string> } }).updatedInput.answers;
    expect(answers[Q1.question]).toMatch(/best judgment/);
    expect((await s.db.getMessage(asked.id))!.text).toContain('Library: Let the agent decide');
  });

  it('Stop cancels the question along with the turn', async () => {
    const s = await setup();
    await s.send(s.dms.Asker, 'ask me something');
    const asked = await s.questionIn(s.dms.Asker);
    expect((await s.call('POST', `/api/conversations/${s.dms.Asker}/stop`)).status).toBe(204);
    await s.orchestrator.whenIdle(s.dms.Asker);
    await flush();
    expect(questionOf((await s.db.getMessage(asked.id))!)?.status).toBe('cancelled');
    expect(s.toolResults[0]).toMatchObject({ behavior: 'deny' });
    expect((await s.db.listMessages(s.dms.Asker)).map((m) => m.text)).toContain('Asker was stopped.');
    expect((await s.call('POST', `/api/questions/${asked.id}`, { decide: true })).status).toBe(409);
  });

  it('a question left by a restart is "no longer waiting", and answering it sends a normal message', async () => {
    const s = await setup();
    const asked = await s.db.insertMessage({
      conversationId: s.dms.Asker, sender: 'agent', agentId: s.asker.id, kind: 'ask', text: 'q',
      blocks: [{ type: 'question', questions: [Q1], status: 'waiting', reply: null }],
    });
    // The next process's broker (index.ts calls this on boot).
    expect(await new QuestionBroker({ db: s.db, bus: s.bus }).orphanStale()).toBe(1);
    expect(questionOf((await s.db.getMessage(asked.id))!)?.status).toBe('orphaned');
    const res = await s.call('POST', `/api/questions/${asked.id}`, { answers: [{ selected: ['date-fns (Recommended)'], other: null }] });
    expect(res.status).toBe(200);
    await s.orchestrator.whenIdle(s.dms.Asker);
    const texts = (await s.db.listMessages(s.dms.Asker)).map((m) => `${m.sender}: ${m.text}`);
    expect(texts).toContain('user: My answer:\n- Library: date-fns');
    expect(s.prompts.Asker?.at(-1)).toContain('- Library: date-fns');
  });
});

describe('stage 32: QUESTION blocks for Codex, Minds and the PM', () => {
  const BLOCK = [
    'I can start once you pick.',
    '',
    'QUESTION: Which date library should we use?',
    'HEADER: Library',
    '- date-fns (Recommended): Small',
    '- Moment: Big',
    '',
    'QUESTION: Which pages need dark mode?',
    'HEADER: Dark mode',
    'MULTI',
    '- Settings',
    '- Chat',
  ].join('\n');

  it('parses blocks, keeps the prose, and falls back to plain text for bad blocks', () => {
    const p = parseQuestionBlocks(BLOCK)!;
    expect(p.prose).toBe('I can start once you pick.');
    expect(p.questions).toEqual([
      { question: 'Which date library should we use?', header: 'Library', multiSelect: false, options: [{ label: 'date-fns (Recommended)', description: 'Small' }, { label: 'Moment', description: 'Big' }] },
      { question: 'Which pages need dark mode?', header: 'Dark mode', multiSelect: true, options: [{ label: 'Settings', description: '' }, { label: 'Chat', description: '' }] },
    ]);
    expect(parseQuestionBlocks('**QUESTION:** Tabs or spaces?\n1. Tabs\n2. Spaces')?.questions[0]).toMatchObject({ question: 'Tabs or spaces?', options: [{ label: 'Tabs' }, { label: 'Spaces' }] });
    expect(parseQuestionBlocks('Just a normal reply.\n- one\n- two')).toBeNull();
    expect(parseQuestionBlocks('QUESTION: Only one?\n- yes')).toBeNull(); // one option
    expect(parseQuestionBlocks('QUESTION: Too many?\n- a\n- b\n- c\n- d\n- e')).toBeNull();
    expect(parseQuestionBlocks(Array.from({ length: 5 }, (_, i) => `QUESTION: Q${i}?\n- a\n- b`).join('\n'))).toBeNull(); // five questions
  });

  it("the PM's ASK carries options the same way; without options it stays the free-text question", () => {
    const pm = { id: 'pm', name: 'PM', slug: 'pm' } as Agent;
    const withOptions = 'ASK: Which database?\n- Postgres (Recommended): Hosted later\n- SQLite: Simple';
    const shaped = shapeReply(parseRoutingReply(withOptions, [], pm), withOptions);
    expect(shaped).toMatchObject({ kind: 'ask', questions: { questions: [{ question: 'Which database?', options: [{ label: 'Postgres (Recommended)' }, { label: 'SQLite' }] }] } });
    const plain = 'ASK: What should the app be called?';
    expect(shapeReply(parseRoutingReply(plain, [], pm), plain)).toEqual({ kind: 'ask', text: 'What should the app be called?' });
  });

  it('a Codex reply with a QUESTION block becomes an open card; the answer goes back as a message', async () => {
    const s = await setup({ replies: { Codex: BLOCK } });
    await s.send(s.dms.Codex, 'set up dates');
    await s.orchestrator.whenIdle(s.dms.Codex);
    const asked = await s.questionIn(s.dms.Codex);
    const block = questionOf(asked)!;
    expect(asked.kind).toBe('ask');
    expect(block.status).toBe('open');
    expect(block.questions).toHaveLength(2);
    expect(asked.blocks.find((b) => b.type === 'text')).toEqual({ type: 'text', text: 'I can start once you pick.' });
    const res = await s.call('POST', `/api/questions/${asked.id}`, { answers: [{ selected: ['Moment'], other: null }, { selected: ['Settings', 'Chat'], other: null }] });
    expect(res.status).toBe(200);
    await s.orchestrator.whenIdle(s.dms.Codex);
    expect(s.prompts.Codex.at(-1)).toBe(`${taskReminder(false)}\n\nMy answers:\n- Library: Moment\n- Dark mode: Settings, Chat`);
    expect(questionOf((await s.db.getMessage(asked.id))!)?.status).toBe('answered');
  });

  it('a Mind asks the same way', async () => {
    const s = await setup({ replies: { Luna: 'QUESTION: Formal or casual?\n- Formal\n- Casual' } });
    await s.send(s.dms.Luna, 'write the intro');
    await s.orchestrator.whenIdle(s.dms.Luna);
    expect(questionOf(await s.questionIn(s.dms.Luna))?.questions[0].question).toBe('Formal or casual?');
  });

  it('a bad block stays a plain reply', async () => {
    const s = await setup({ replies: { Codex: 'QUESTION: Only one?\n- yes' } });
    await s.send(s.dms.Codex, 'go');
    await s.orchestrator.whenIdle(s.dms.Codex);
    const last = (await s.db.listMessages(s.dms.Codex)).at(-1)!;
    expect(last.kind).toBe('chat');
    expect(questionOf(last)).toBeNull();
  });

  it('in a channel the answer is addressed to the agent that asked', async () => {
    const s = await setup({ replies: { Codex: BLOCK, PM: 'DONE' } });
    await s.send(s.channel.id, '@Codex set up dates');
    await s.orchestrator.whenIdle(s.channel.id);
    const asked = await s.questionIn(s.channel.id);
    expect((await s.call('POST', `/api/questions/${asked.id}`, { decide: true })).status).toBe(200);
    await s.orchestrator.whenIdle(s.channel.id);
    const users = (await s.db.listMessages(s.channel.id)).filter((m) => m.sender === 'user').map((m) => m.text);
    expect(users.at(-1)).toMatch(/^@Codex About your questions: let the agent decide/);
    expect(s.prompts.Codex.at(-1)).toContain('let the agent decide');
  });
});

describe('stage 32: prompts', () => {
  it('tells agents when to ask, and how for their engine', () => {
    const base = { persona: '', language: null, replyLength: 'concise', tone: null, sandbox: 'workspace-write', description: '' } as unknown as Agent;
    const claude = buildPersonaAppend({ ...base, name: 'A', engine: 'claude' }, '/m/MEMORY.md', 'Derek');
    expect(claude).toContain('AskUserQuestion');
    expect(claude).toContain('(Recommended)');
    expect(claude).not.toContain('QUESTION:');
    const codex = buildPersonaAppend({ ...base, name: 'C', engine: 'codex' }, '/m/MEMORY.md', 'Derek');
    expect(codex).toContain('QUESTION:');
    expect(codex).toContain('only when you are truly unsure');
    expect(buildMindsIntro({ ...base, name: 'L', engine: 'minds' }, 'Derek')).toContain('QUESTION:');
  });
});
