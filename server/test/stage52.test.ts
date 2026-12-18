import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { currentTeamProposal, taskOfferOf, taskReportOf, type AgentEngine, type ConversationWithMembers, type Message, type MessageBlock } from 'shared';
import { createApp } from '../src/app.ts';
import { openTestDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { Orchestrator } from '../src/orchestrator.ts';
import { ApprovalBroker } from '../src/permissions.ts';
import { ProfileStore } from '../src/profile.ts';
import { ensureAdmin } from '../src/admin.ts';
import { buildPersonaAppend, planModeNote, taskReminder } from '../src/prompt.ts';
import type { RunTurnInput, RunTurnResult } from '../src/runner.ts';
import { dumpDb, loadDb, writeDump } from '../src/sync.ts';
import { finalText, parseTaskBlock, shortResult, taskNews, taskOfferMessage } from '../src/taskOffers.ts';
import { TurnCoordinator } from '../src/turns.ts';
import { tempRepo } from './helpers.ts';

const git = (dir: string, ...args: string[]) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim();
const SUGGESTION = 'This touches a few files, so I suggest a task.\n\nTASK: Add dark mode\nGoal: a dark theme.\n- Tell @PM when done';

describe('the TASK block', () => {
  it('takes the title, the brief under it and the prose before it', () => {
    expect(parseTaskBlock(SUGGESTION)).toEqual({ prose: 'This touches a few files, so I suggest a task.', title: 'Add dark mode', brief: 'Goal: a dark theme.\n- Tell @PM when done', options: [], pick: null });
    for (const line of ['**TASK: Add dark mode**', '**TASK:** Add dark mode', '## TASK: Add dark mode', 'TASK: **Add dark mode**']) {
      expect(parseTaskBlock(`${line}\n\nbrief`)).toMatchObject({ prose: '', title: 'Add dark mode', brief: 'brief' });
    }
  });
  it('is not a title without a brief, an ordinary "Task:" line, or an example in a code block', () => {
    expect(parseTaskBlock('TASK: Add dark mode')).toBeNull();
    expect(parseTaskBlock('TASK:\nno title')).toBeNull();
    expect(parseTaskBlock('Task: look at this\nit works')).toBeNull();
    expect(parseTaskBlock('Agents write:\n```\nsay why\nTASK: Title\nbrief\n```\nand the app shows a card.')).toBeNull();
    expect(parseTaskBlock('Agents write:\n```\nTASK: Title\nbrief\n```\nand the app shows a card.')).toBeNull();
  });
  it('is read when the whole suggestion is wrapped in a code block, and keeps code blocks in the brief', () => {
    expect(parseTaskBlock('Here:\n```\nTASK: Title\nbrief\n```\n')).toEqual({ prose: 'Here:', title: 'Title', brief: 'brief', options: [], pick: null });
    expect(parseTaskBlock('TASK: Title\nRun:\n```\nnpm test\n```')?.brief).toBe('Run:\n```\nnpm test\n```');
  });
  it('becomes a card at the end of the reply, with the tool calls and earlier text kept', () => {
    const blocks: MessageBlock[] = [
      { type: 'text', text: 'Looking.' }, { type: 'tool_use', id: '1', name: 'Read', input: {} }, { type: 'text', text: SUGGESTION, at: '2026-12-15T00:00:00.000Z' },
    ];
    const m = taskOfferMessage(blocks, `Looking.\n\n${SUGGESTION}`)!;
    expect(m.blocks.map((b) => b.type)).toEqual(['text', 'tool_use', 'text', 'task_offer']);
    expect(m.blocks[2]).toEqual({ type: 'text', text: 'This touches a few files, so I suggest a task.', at: '2026-12-15T00:00:00.000Z' });
    expect(m.text).toContain('Suggested task: Add dark mode\nGoal: a dark theme.');
    expect(m.text).not.toContain('TASK:');
    expect(taskOfferMessage([{ type: 'text', text: 'Just an answer.' }], 'Just an answer.')).toBeNull();
  });
});

describe('the result text', () => {
  it('is what the agent said last, short, without its greeting', () => {
    const blocks: MessageBlock[] = [{ type: 'text', text: 'On it.' }, { type: 'tool_use', id: '1', name: 'Edit', input: {} }, { type: 'tool_result', toolUseId: '1', content: 'ok', isError: false }, { type: 'text', text: 'All done.' }];
    expect(finalText({ text: 'On it.\n\nAll done.', blocks })).toBe('All done.');
    expect(shortResult('@Derek, all done.', 'Derek')).toBe('All done.');
    const long = shortResult(`First line.\n\`\`\`\n${'x\n'.repeat(400)}\`\`\``, 'Derek');
    expect(long).toBe('First line.\n\n…');
    expect(shortResult('word '.repeat(300), 'Derek').length).toBeLessThan(510);
  });
});

type Reply = string | ((i: RunTurnInput, n: number) => string | Promise<string>);

/** An app with a git project, a project without git, the Manager (PM), and the DMs of the PM and Dana. */
async function setup(replies: Record<string, Reply> = {}, engine: AgentEngine = 'claude') {
  const db = await openTestDb();
  const bus = new EventBus();
  const dataDir = mkdtempSync(join(tmpdir(), 'data-'));
  const repo = tempRepo();
  git(repo, 'config', 'user.email', 't@t'); git(repo, 'config', 'user.name', 't');
  const shop = await db.createWorkspace({ name: 'Shop', path: repo });
  const notes = await db.createWorkspace({ name: 'Notes', path: mkdtempSync(join(tmpdir(), 'notes-')) });
  await ensureAdmin(db);
  const dana = db.createAgent({ name: 'Dana', description: 'Frontend', engine });
  const directChat = async (title: string, id: string, workspaceId: string | null) => {
    const c = await db.createConversation({ kind: 'direct', title, workspaceId });
    await db.addMember(c.id, id);
    return c.id;
  };
  const dm = await directChat('Dana', dana.id, shop.id);
  const pmDm = await directChat('PM', 'pm', null);
  const calls: RunTurnInput[] = [];
  const counts: Record<string, number> = {};
  const run = async (i: RunTurnInput): Promise<RunTurnResult> => {
    calls.push(i);
    const n = counts[i.agent.name] = (counts[i.agent.name] ?? 0) + 1;
    const r = replies[i.agent.name] ?? 'Done.';
    const text = typeof r === 'function' ? await r(i, n) : r;
    // What runner.ts returns for a Claude API error: the error is the reply's text, and `error` stays null.
    if (text.startsWith('API ERROR ')) return { text: text.slice(10), blocks: [{ type: 'text', text: text.slice(10) }], sessionId: 's-x', costUsd: 0, error: null, apiError: text.slice(10) };
    if (text.startsWith('ERROR ')) return { text: '', blocks: [], sessionId: null, costUsd: null, error: text.slice(6) };
    return { text, blocks: [{ type: 'text', text }], sessionId: i.sessionId ?? `${i.agent.engine === 'claude' ? '' : `${i.agent.engine}:`}s-${n}`, costUsd: 0, error: null };
  };
  const approvals = new ApprovalBroker({ db, bus });
  const turns = new TurnCoordinator({ db, bus, run, dataDir, approvals });
  const orchestrator = new Orchestrator({ db, bus, turns, userName: 'Derek' });
  const importDir = join(dataDir, 'claude-agents');
  mkdirSync(importDir);
  const makeApp = () => createApp({ db, bus, turns, orchestrator, approvals, dataDir, importDir, profile: new ProfileStore(db, dataDir, () => 'Derek'), ghSignedIn: () => false });
  const app = makeApp();
  const call = async (method: string, url: string, body?: unknown) => {
    const res = await app.request(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: res.status === 204 ? null : await res.json() };
  };
  const settle = () => new Promise((r) => setTimeout(r, 40));
  const idle = async (id: string) => { await settle(); await orchestrator.whenIdle(id); await settle(); };
  const say = async (id: string, text: string) => { await call('POST', `/api/conversations/${id}/messages`, { text }); await idle(id); };
  /** The last suggested task in a chat, with its message id. */
  const offer = async (id: string) => {
    const m = (await db.listMessages(id)).filter((x) => taskOfferOf(x)).at(-1);
    return m ? { id: m.id, ...taskOfferOf(m)! } : null;
  };
  const reports = async (id: string) => (await db.listMessages(id)).flatMap((m) => taskReportOf(m) ?? []);
  const start = async (id: string, body: object = {}) => {
    const r = await call('POST', `/api/messages/${(await offer(id))!.id}/task/start`, body);
    const channel = r.body.conversation as ConversationWithMembers | undefined;
    if (channel) await idle(channel.id);
    return { ...r, channel: channel! };
  };
  return { db, bus, repo, shop, notes, dana, dm, pmDm, calls, call, say, idle, offer, reports, start, orchestrator, makeApp, settle };
}

const suggests = (then: Reply = 'Added the dark theme.'): Reply => async (i, n) => (n === 1 ? SUGGESTION : typeof then === 'function' ? then(i, n) : then);
const commit = (i: RunTurnInput) => {
  writeFileSync(join(i.cwd, 'dark.css'), 'body {}\n');
  git(i.cwd, 'add', '.');
  git(i.cwd, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '-m', 'dark mode');
  return 'Added the dark theme.';
};

describe('the shared rule', () => {
  const persona = (i: RunTurnInput) => buildPersonaAppend(i.agent, '/m/MEMORY.md', 'Derek');
  it('reaches DM turns of every agent and the Manager, and no channel turn', async () => {
    const s = await setup({ PM: 'Hi.' });
    await s.say(s.dm, 'hello');
    await s.say(s.pmDm, 'hello');
    expect(persona(s.calls[0])).toContain('# Suggesting a task');
    expect(persona(s.calls[0])).toContain('Only when the user says to do it here');
    expect(persona(s.calls[1])).toContain('you, the Manager, pick the team there');
    expect(persona(s.calls[1])).not.toContain('Only when the user says to do it here');
    const channel = (await s.call('POST', '/api/conversations', { title: 'work', memberIds: [s.dana.id], workspaceId: s.shop.id })).body.id as string;
    await s.say(channel, '@Dana hello');
    expect(persona(s.calls.at(-1)!)).not.toContain('# Suggesting a task');
  });
  it('leaves Minds out: no rule and no card', async () => {
    const s = await setup({ Dana: SUGGESTION }, 'minds');
    await s.say(s.dm, 'add dark mode');
    expect(s.calls[0].agent).not.toHaveProperty('suggestsTasks');
    expect(await s.offer(s.dm)).toBeNull();
  });
  it('is repeated in short before each message, but not when the user asked for it here', async () => {
    const s = await setup({ Dana: SUGGESTION });
    await s.say(s.dm, 'add dark mode');
    expect(s.calls[0].prompt).toContain('"TASK: <short title>"');
    await s.call('POST', `/api/messages/${(await s.offer(s.dm))!.id}/task/here`);
    await s.idle(s.dm);
    expect(s.calls[1].prompt).not.toContain('TASK:');
  });
  it('gives way to Plan mode and to an approved plan', async () => {
    expect(planModeNote('block', false)).toContain("don't suggest a task");
    expect(planModeNote('block', true)).not.toContain('TASK');
    const s = await setup({ Dana: (_i, n) => (n === 1 ? 'PLAN:\n1. Do it' : SUGGESTION) }, 'codex');
    await s.call('PUT', `/api/conversations/${s.dm}`, { mode: 'plan' });
    await s.say(s.dm, 'add dark mode');
    const plan = (await s.db.listMessages(s.dm)).at(-1)!;
    expect((await s.call('POST', `/api/plans/${plan.id}`, { approve: true, edits: 'auto' })).status).toBe(200);
    await s.idle(s.dm);
    expect(await s.offer(s.dm)).toBeNull();
  });
});

describe('Start as task', () => {
  it("opens a work channel in the chat's project with the agent, posts the brief and starts it", async () => {
    const s = await setup({ Dana: suggests(commit) });
    await s.say(s.dm, 'add dark mode');
    expect(await s.offer(s.dm)).toMatchObject({ title: 'Add dark mode', status: 'open' });
    expect((await s.call('GET', '/api/settings')).body.tipsSeen).not.toContain('start_task');
    const r = await s.start(s.dm);
    expect(r.status).toBe(201);
    expect(r.channel).toMatchObject({ kind: 'group', title: 'add-dark-mode', branch: 'add-dark-mode', workspaceId: s.shop.id });
    expect(r.channel.members.map((m) => m.name).sort()).toEqual(['Dana', 'PM']);
    const task = (await s.call('GET', '/api/tasks')).body[0];
    expect(task).toMatchObject({ title: 'Add dark mode', status: 'in_progress', conversationId: r.channel.id });
    expect(task.description).toContain('a dark theme');
    const [kickoff] = await s.db.listMessages(r.channel.id);
    expect(kickoff).toMatchObject({ sender: 'user', kind: 'task' });
    expect(kickoff.text).toMatch(/^Add dark mode\n/);
    expect(kickoff.text).toContain('@Dana, this is yours to do:');
    // Dana was asked directly: the Manager took no turn, though the brief mentions it.
    expect(s.calls.map((c) => c.agent.name)).toEqual(['Dana', 'Dana']);
    expect(await s.offer(s.dm)).toMatchObject({ status: 'started', conversationId: r.channel.id, channel: 'add-dark-mode' });
    expect((await s.call('GET', '/api/settings')).body.tipsSeen).toContain('start_task');
  });
  it('a double click opens one channel', async () => {
    const s = await setup({ Dana: suggests() });
    await s.say(s.dm, 'add dark mode');
    const url = `/api/messages/${(await s.offer(s.dm))!.id}/task/start`;
    const both = await Promise.all([s.call('POST', url, {}), s.call('POST', url, {})]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    expect((await s.call('POST', url, {})).body.error).toBe('This task was already started.');
    expect((await s.db.conversationsInWorkspace(s.shop.id)).filter((c) => !c.isMain)).toHaveLength(1);
    await s.idle(both.find((r) => r.status === 201)!.body.conversation.id);
  });
  it('asks for a project in No project, and stays open when it cannot start', async () => {
    const s = await setup({ Dana: suggests() });
    await s.say(s.dm, 'add dark mode');
    await s.call('PUT', `/api/conversations/${s.dm}`, { workspaceId: null });
    expect(await s.start(s.dm)).toMatchObject({ status: 400, body: { error: 'Pick a project for this task first.' } });
    rmSync(s.repo, { recursive: true });
    expect((await s.start(s.dm, { workspaceId: s.shop.id })).body.error).toContain("Shop's folder isn't on this laptop");
    expect(await s.offer(s.dm)).toMatchObject({ status: 'open' });
    const r = await s.start(s.dm, { workspaceId: s.notes.id });
    expect(r.channel).toMatchObject({ workspaceId: s.notes.id, branch: null });
  });
  it("from the Manager's DM, the Manager picks the team in the new channel", async () => {
    const s = await setup({ PM: (_i, n) => (n === 1 ? SUGGESTION : n === 2 ? '@Dana: add the dark theme' : 'SAY: Dana added the dark theme.'), Dana: commit });
    await s.say(s.pmDm, 'add dark mode to the shop');
    const r = await s.start(s.pmDm, { workspaceId: s.shop.id });
    expect(r.channel.members.map((m) => m.name)).toEqual(['PM']);
    expect(s.calls.map((c) => c.agent.name)).toEqual(['PM', 'PM', 'Dana', 'PM']);
    expect(await s.reports(s.pmDm)).toEqual([expect.objectContaining({ outcome: 'done', result: 'Dana added the dark theme.', channel: 'add-dark-mode' })]);
  });
  it('an agent that cannot edit files gets a team from the Manager', async () => {
    const s = await setup({ Dana: SUGGESTION, PM: 'SAY: ok' });
    s.db.updateAgent(s.dana.id, { disallowedTools: ['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'Bash'] });
    await s.say(s.dm, 'add dark mode');
    await s.start(s.dm);
    expect(s.calls[1].agent.name).toBe('PM');
  });
  it('the same task suggested again replaces the older card; another task does not', async () => {
    const s = await setup({ Dana: (_i, n) => (n === 2 ? 'TASK: Fix the cart\nbrief' : SUGGESTION) });
    for (const text of ['dark mode', 'the cart', 'dark mode, with a switch']) await s.say(s.dm, text);
    expect((await s.db.listMessages(s.dm)).flatMap((m) => taskOfferOf(m)?.status ?? [])).toEqual(['replaced', 'open', 'open']);
  });
});

describe('Do it here', () => {
  it('asks the agent in the chat, and that reply suggests no task', async () => {
    const s = await setup({ Dana: SUGGESTION });
    await s.say(s.dm, 'add dark mode');
    const { id } = (await s.offer(s.dm))!;
    expect((await s.call('POST', `/api/messages/${id}/task/here`)).status).toBe(201);
    await s.idle(s.dm);
    const messages = await s.db.listMessages(s.dm);
    expect(messages.at(-2)).toMatchObject({ sender: 'user', text: expect.stringContaining("Don't suggest a task for it again.") });
    expect(taskOfferOf(messages.at(-1)!)).toBeNull();
    expect(await s.offer(s.dm)).toMatchObject({ id, status: 'here' });
    expect((await s.call('POST', `/api/messages/${id}/task/start`, {})).status).toBe(409);
  });
  it("is refused in the Manager's DM", async () => {
    const s = await setup({ PM: SUGGESTION });
    await s.say(s.pmDm, 'add dark mode');
    expect((await s.call('POST', `/api/messages/${(await s.offer(s.pmDm))!.id}/task/here`)).status).toBe(400);
    expect(await s.offer(s.pmDm)).toMatchObject({ status: 'open' });
  });
});

describe('Add to TODO (stage 53)', () => {
  it('adds one Open row with the whole brief, once, and then the card cannot start', async () => {
    const s = await setup({ Dana: (_i, n) => (n === 1 ? 'TASK: Add dark mode\nGoal: light | dark.\n\n- Use `a | b`\n- Tell @PM' : 'ok') });
    await s.say(s.dm, 'add dark mode');
    const url = `/api/messages/${(await s.offer(s.dm))!.id}/task`;
    const both = await Promise.all([s.call('POST', `${url}/todo`, {}), s.call('POST', `${url}/todo`, {})]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await s.offer(s.dm)).toMatchObject({ status: 'todo', workspaceId: s.shop.id });
    const rows = readFileSync(join(s.repo, 'TODO.md'), 'utf8').split('\n').filter((l) => l.startsWith('| Open |'));
    expect(rows).toEqual([expect.stringContaining('**Add dark mode.** Goal: light \\| dark.<br><br>- Use `a \\| b`<br>- Tell @PM <!-- id:')]);
    expect((await s.call('GET', '/api/tasks')).body).toEqual([expect.objectContaining({ title: 'Add dark mode', status: 'backlog', workspaceId: s.shop.id, description: 'Goal: light | dark.\n\n- Use `a | b`\n- Tell @PM' })]);
    for (const what of ['todo', 'start', 'here']) expect(await s.call('POST', `${url}/${what}`, {})).toMatchObject({ status: 409, body: { error: 'This task is already in the TODO.' } });
    expect((await s.call('GET', '/api/settings')).body.tipsSeen).toEqual(['add_todo']);
    // Nobody was started, and the agent hears of it with the next message.
    expect(s.calls).toHaveLength(1);
    await s.say(s.dm, 'thanks');
    expect(s.calls[1].prompt).toContain(`"Add dark mode" was added to the project's TODO.md, to be built later.`);
  });
  it('asks for a project in No project, and a refusal leaves the card open', async () => {
    const s = await setup({ PM: (_i, n) => (n === 1 ? SUGGESTION : 'TASK: Fix the cart\nbrief') });
    await s.say(s.pmDm, 'add dark mode');
    const add = async (body: object) => s.call('POST', `/api/messages/${(await s.offer(s.pmDm))!.id}/task/todo`, body);
    expect(await add({})).toMatchObject({ status: 400, body: { error: 'Pick a project for this task first.' } });
    expect((await add({ workspaceId: s.shop.id })).status).toBe(201);
    await s.say(s.pmDm, 'fix the cart');
    rmSync(realpathSync(join(s.repo, 'TODO.md')));
    expect(await add({ workspaceId: s.shop.id })).toMatchObject({ status: 409, body: { error: "Shop's TODO.md can't be found on this laptop, so nothing was saved." } });
    expect(await s.offer(s.pmDm)).toMatchObject({ title: 'Fix the cart', status: 'open' });
    expect((await s.start(s.pmDm, { workspaceId: s.notes.id })).status).toBe(201);
  });
});

describe('the report back', () => {
  it('is posted once when the run finishes; later messages in the channel stay there', async () => {
    const s = await setup({ Dana: suggests() });
    await s.say(s.dm, 'add dark mode');
    const { channel } = await s.start(s.dm);
    expect(await s.reports(s.dm)).toEqual([{ type: 'task_report', conversationId: channel.id, channel: 'add-dark-mode', title: 'Add dark mode', outcome: 'done', result: 'Added the dark theme.' }]);
    expect((await s.db.listMessages(s.dm)).at(-1)).toMatchObject({ sender: 'system', text: expect.stringContaining(`[#add-dark-mode](#/c/${channel.id})`) });
    await s.say(channel.id, '@Dana what time is it?');
    expect(await s.reports(s.dm)).toHaveLength(1);
    // The agent's chat session never read that channel: its next turn here is told.
    await s.say(s.dm, 'how did it go?');
    expect(s.calls.at(-1)!.prompt).toContain('"Add dark mode" finished in #add-dark-mode: Added the dark theme.');
    await s.say(s.dm, 'thanks');
    expect(s.calls.at(-1)!.prompt).toBe(`${taskReminder(false)}\n\nthanks`);
  });
  it('says so when the run failed', async () => {
    const s = await setup({ Dana: suggests('ERROR usage limit reached') });
    await s.say(s.dm, 'add dark mode');
    await s.start(s.dm);
    expect(await s.reports(s.dm)).toEqual([expect.objectContaining({ outcome: 'failed', result: 'usage limit reached' })]);
  });
  it('says so when Claude answered with an API error, also when the Manager wrapped it up after', async () => {
    const s = await setup({ Dana: suggests("API ERROR There's an issue with the selected model."), PM: (_i, n) => (n === 1 ? SUGGESTION : n === 2 ? '@Dana: add the dark theme' : 'SAY: Dana could not start.') });
    await s.say(s.dm, 'add dark mode');
    await s.start(s.dm);
    expect(await s.reports(s.dm)).toEqual([expect.objectContaining({ outcome: 'failed', result: "There's an issue with the selected model." })]);
    await s.say(s.pmDm, 'add dark mode to the shop');
    await s.start(s.pmDm, { workspaceId: s.shop.id });
    expect(await s.reports(s.pmDm)).toEqual([expect.objectContaining({ outcome: 'failed', result: 'Dana could not start.' })]);
  });
  it('still says it failed when the Manager asked how to go on and the user let it go, and is done once someone finishes it', async () => {
    for (const [answer, outcome] of [['SAY: Fine, we leave it.', 'failed'], ['@Quinn: add it', 'done']]) {
      const s = await setup({
        Dana: 'API ERROR usage limit reached', Quinn: 'Added it.',
        PM: (_i, n) => [SUGGESTION, '@Dana: add the dark theme', 'ASK: Dana hit a limit. Shall Quinn do it?', answer, 'SAY: Quinn added it.'][n - 1],
      });
      s.db.createAgent({ name: 'Quinn', description: 'Frontend' });
      await s.say(s.pmDm, 'add dark mode to the shop');
      const { channel } = await s.start(s.pmDm, { workspaceId: s.shop.id });
      expect(await s.reports(s.pmDm)).toEqual([]);
      await s.say(channel.id, 'your call');
      expect((await s.reports(s.pmDm)).map((r) => r.outcome)).toEqual([outcome]);
    }
  });
  it('is done when the Manager gave the failed work to someone who finished it, and stopped when the user stopped a part', async () => {
    const s = await setup({
      Dana: 'ERROR usage limit reached', Quinn: 'Added the dark theme.',
      PM: (_i, n) => [SUGGESTION, '@Dana: add the dark theme', '@Quinn: add the dark theme', 'SAY: Dana hit a limit.\nSAY: Quinn added it instead.'][n - 1],
    });
    s.db.createAgent({ name: 'Quinn', description: 'Frontend' });
    await s.say(s.pmDm, 'add dark mode to the shop');
    await s.start(s.pmDm, { workspaceId: s.shop.id });
    expect(s.calls[3].prompt).toContain('not finished: Dana: usage limit reached');
    expect(await s.reports(s.pmDm)).toEqual([expect.objectContaining({ outcome: 'done', result: 'Dana hit a limit.\n\nQuinn added it instead.' })]);

    const t = await setup({
      Dana: (i) => new Promise((resolve) => i.signal!.addEventListener('abort', () => resolve('half'), { once: true })),
      PM: (_i, n) => [SUGGESTION, '@Dana: add the dark theme', 'SAY: You stopped Dana, so the dark theme is not there yet.'][n - 1],
    });
    await t.say(t.pmDm, 'add dark mode to the shop');
    const r = await t.call('POST', `/api/messages/${(await t.offer(t.pmDm))!.id}/task/start`, { workspaceId: t.shop.id });
    await new Promise((done) => setTimeout(done, 300));
    await t.call('POST', `/api/conversations/${r.body.conversation.id}/stop`, { agentId: t.dana.id });
    await t.idle(r.body.conversation.id);
    expect(await t.reports(t.pmDm)).toEqual([expect.objectContaining({ outcome: 'stopped', result: 'You stopped Dana, so the dark theme is not there yet.' })]);
  });
  it('says so when the user stopped it', async () => {
    const s = await setup({ Dana: suggests((i) => new Promise((resolve) => i.signal!.addEventListener('abort', () => resolve('half'), { once: true }))) });
    await s.say(s.dm, 'add dark mode');
    const r = await s.call('POST', `/api/messages/${(await s.offer(s.dm))!.id}/task/start`, {});
    await new Promise((done) => setTimeout(done, 300));
    await s.call('POST', `/api/conversations/${r.body.conversation.id}/stop`);
    await s.idle(r.body.conversation.id);
    expect(await s.reports(s.dm)).toEqual([expect.objectContaining({ outcome: 'stopped' })]);
  });
  it('waits while the agents ask the user something, then reports', async () => {
    const s = await setup({ Dana: suggests((_i, n) => (n === 2 ? 'QUESTION: Which blue?\n- Navy: dark\n- Sky: light' : 'Used navy.')) }, 'codex');
    await s.say(s.dm, 'add dark mode');
    const { channel } = await s.start(s.dm);
    expect(await s.reports(s.dm)).toEqual([]);
    const waiting = async () => (await s.call('GET', `/api/conversations/${channel.id}/waiting`)).body.waiting;
    expect(await waiting()).toBe(true);
    await s.say(channel.id, '@Dana navy');
    expect(await waiting()).toBe(false);
    expect(await s.reports(s.dm)).toEqual([expect.objectContaining({ outcome: 'done', result: 'Used navy.' })]);
  });
  it('a channel also waits for the user on a paused question, whatever was posted after it, and on an approval', async () => {
    const s = await setup();
    const c = (await s.call('POST', '/api/conversations', { title: 'work', memberIds: [s.dana.id], workspaceId: s.shop.id })).body.id as string;
    const waiting = async () => (await s.call('GET', `/api/conversations/${c}/waiting`)).body.waiting;
    const ask = (status: 'waiting' | 'answered') => [{ type: 'question' as const, questions: [], status, reply: null }];
    const m = await s.db.insertMessage({ conversationId: c, sender: 'agent', agentId: s.dana.id, kind: 'ask', text: 'Which blue?', blocks: ask('waiting') });
    await s.db.insertMessage({ conversationId: c, sender: 'agent', agentId: 'pm', text: 'Meanwhile' });
    expect(await waiting()).toBe(true);
    await s.db.updateMessage(m.id, { text: m.text, blocks: ask('answered') });
    expect(await waiting()).toBe(false);
    const a = await s.db.insertApproval({ conversationId: c, agentId: s.dana.id, toolName: 'Bash', input: {} });
    expect(await waiting()).toBe(true);
    await s.db.resolveApproval(a.id, 'allowed');
    expect(await waiting()).toBe(false);
  });
  it('a task cut off by a restart is reported once as failed', async () => {
    const s = await setup({ Dana: suggests() });
    await s.say(s.dm, 'add dark mode');
    const { channel } = await s.start(s.dm);
    const origin = (await s.db.getTaskOrigin(channel.id))!;
    await s.db.setTaskOrigin(channel.id, { ...origin, reported: false });
    s.makeApp();
    await s.settle();
    s.makeApp();
    await s.settle();
    expect((await s.reports(s.dm)).map((r) => r.outcome)).toEqual(['done', 'failed']);
  });
});

describe('in a planning channel', () => {
  const planning = async (s: Awaited<ReturnType<typeof setup>>) =>
    (await s.call('POST', '/api/conversations', { title: 'ideas', memberIds: [], workspaceId: s.shop.id, kind: 'discuss' })).body.id as string;
  const CARD = 'SAY: You get a dark theme.\nSAY: Start it when you like.\n\nTASK: Add dark mode\nGoal: a dark theme.\n@Dana: build it';

  it('the Manager shows the card and opens nothing; Start as task lets it pick the team, and the result comes back', async () => {
    const s = await setup({ PM: (_i, n) => (n === 1 ? CARD : n === 2 ? '@Dana: add the dark theme' : 'SAY: Dana added it.'), Dana: commit });
    const ideas = await planning(s);
    await s.say(ideas, 'add dark mode');
    expect(s.calls.map((c) => c.agent.name)).toEqual(['PM']); // the brief's "@Dana:" line starts nobody
    expect(s.calls[0].prompt).toContain('suggest it as a task');
    expect((await s.db.conversationsInWorkspace(s.shop.id)).filter((c) => c.branch)).toEqual([]);
    const card = (await s.db.listMessages(ideas)).at(-1)!;
    expect(card.blocks[0]).toMatchObject({ type: 'text', text: 'You get a dark theme.\n\nStart it when you like.' });
    const r = await s.start(ideas);
    expect(r.channel).toMatchObject({ title: 'add-dark-mode', branch: 'add-dark-mode' });
    expect((await s.db.listMessages(r.channel.id))[0].text).toContain(`Started from [#ideas](#/c/${ideas}). Pick the agents for this`);
    expect(s.calls.map((c) => c.agent.name)).toEqual(['PM', 'PM', 'Dana', 'PM']);
    expect(await s.reports(ideas)).toEqual([expect.objectContaining({ outcome: 'done', result: 'Dana added it.' })]);
    await s.say(ideas, 'how did it go?');
    expect(s.calls.at(-1)!.prompt).toContain('"Add dark mode" finished in #add-dark-mode: Dana added it.');
  });
  it('starts with the team accepted on the team card, and has no Do it here', async () => {
    const s = await setup({ PM: (_i, n) => (n === 1 ? CARD : 'SAY: ok') });
    const ideas = await planning(s);
    await s.say(ideas, 'add dark mode');
    const { id } = (await s.offer(ideas))!;
    expect((await s.call('POST', `/api/messages/${id}/task/here`)).status).toBe(400);
    const source = (await s.db.listMessages(ideas)).find((m) => m.sender === 'user')!;
    const team = await s.call('POST', `/api/conversations/${ideas}/team-proposal`, { sourceMessageId: source.id, agents: [{ id: s.dana.id, reason: 'Builds it.' }] });
    await s.call('PUT', `/api/conversations/${ideas}/team-proposal/${team.body.message.id}`, { agentIds: [s.dana.id] });
    await s.idle(ideas);
    const { channel } = await s.start(ideas);
    expect(channel.members.map((m) => m.name).sort()).toEqual(['Dana', 'PM']);
    expect(s.calls.at(-1)!.prompt).toContain('Use the current members only.');
    // The team went with that task: the next one isn't staffed with it.
    expect(currentTeamProposal(await s.db.listMessages(ideas))?.opened).toBe(true);
  });
});

describe('the result card', () => {
  const state = async (s: Awaited<ReturnType<typeof setup>>, id: string) => (await s.call('GET', `/api/conversations/${id}/task-result`)).body;
  it('goes from changes to merged', async () => {
    const s = await setup({ Dana: suggests(commit) });
    await s.say(s.dm, 'add dark mode');
    const { channel } = await s.start(s.dm);
    expect(await state(s, channel.id)).toEqual({ code: 'changes', uncommitted: false });
    expect((await s.call('POST', `/api/conversations/${channel.id}/merge`, { moveToDone: true, removeWorktree: true })).status).toBe(200);
    expect(await state(s, channel.id)).toEqual({ code: 'merged', uncommitted: false });
  });
  it('says when nothing was committed, and when the project has no git', async () => {
    const s = await setup({ Dana: suggests((i) => { writeFileSync(join(i.cwd, 'draft.css'), 'x'); return 'Wrote a draft.'; }) });
    await s.say(s.dm, 'add dark mode');
    expect(await state(s, (await s.start(s.dm)).channel.id)).toEqual({ code: 'empty', uncommitted: true });
    const plain = await setup({ Dana: suggests() });
    await plain.say(plain.dm, 'add dark mode');
    expect(await state(plain, (await plain.start(plain.dm, { workspaceId: plain.notes.id })).channel.id)).toEqual({ code: 'none', uncommitted: false });
  });
});

describe('stored data', () => {
  it('migration 018 is safe to run again, and the sync carries where a task came from', async () => {
    const db = await openTestDb();
    const c = await db.createConversation({ kind: 'group', title: 'x' });
    const origin = { conversationId: 'dm', messageId: 'm', title: 'T', machineId: db.machineId, reported: false };
    await db.setTaskOrigin(c.id, origin);
    await db.sql.exec(readFileSync(join(import.meta.dirname, '..', 'migrations', '018_task_origin.sql'), 'utf8'));
    const dir = mkdtempSync(join(tmpdir(), 'sync-'));
    writeDump(dir, await dumpDb(db.sql));
    await loadDb(db.sql, dir);
    expect(await db.getTaskOrigin(c.id)).toEqual(origin);
    expect(await db.unreportedTasks()).toEqual([c.id]);
  });
  it('taskNews says nothing without a session that read the chat', () => {
    expect(taskNews([] as Message[], null)).toBe('');
  });
});
