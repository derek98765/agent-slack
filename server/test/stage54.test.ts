import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import type { ConversationWithMembers, Task, TodoBarInfo } from 'shared';
import { createApp } from '../src/app.ts';
import { ensureAdmin } from '../src/admin.ts';
import { ensureMainChannels } from '../src/channels.ts';
import { openTestDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { Orchestrator } from '../src/orchestrator.ts';
import { ApprovalBroker } from '../src/permissions.ts';
import { ProfileStore } from '../src/profile.ts';
import type { RunTurnInput } from '../src/runner.ts';
import { verdictOf } from '../src/todoRun.ts';
import { TurnCoordinator } from '../src/turns.ts';
import { tempRepo } from './helpers.ts';

// Stage 54: what a TODO run must get right whatever the model does: the approved items, the limit, Stop, and Done.

const cleanups: Array<() => void | Promise<void>> = [];
afterEach(async () => { while (cleanups.length) await cleanups.pop()!(); });
const folder = (path = mkdtempSync(join(tmpdir(), 'stage54-'))) => { cleanups.push(() => rmSync(path, { recursive: true, force: true })); return path; };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitFor<T>(fn: () => Promise<T | null | undefined | false>, ms = 8000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('timed out waiting'); await sleep(20); }
}
const git = (dir: string, ...args: string[]) => execFileSync('git', ['-C', dir, '-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { encoding: 'utf8' }).trim();

/** The Manager waits (ASK) so the test reports for it; agents do what `does` says, or just answer. */
async function setup(build = false) {
  const dataDir = folder();
  const repo = folder(tempRepo());
  if (build) { // a project with a build that fails while page.txt says "broken"
    writeFileSync(join(repo, 'Makefile'), 'build:\n\t@! grep -q broken page.txt\n'); writeFileSync(join(repo, 'page.txt'), 'fine\n');
    git(repo, 'add', '.'); git(repo, 'commit', '-qm', 'page');
  }
  writeFileSync(join(repo, 'TODO.md'), '# TODO\n\n| Status | Task | Solution |\n| --- | --- | --- |\n| Open | **Header.** Bigger title. | |\n| Open | **Footer.** Add a link. | |\n| Done | **Old.** | |\n');
  const db = await openTestDb(join(dataDir, 'agents'));
  cleanups.push(() => db.close());
  await ensureAdmin(db);
  const bus = new EventBus();
  const approvals = new ApprovalBroker({ db, bus });
  const does: { agent?: (input: RunTurnInput) => string | Promise<string>; estimate?: number; admin?: string; adminEstimate?: number } = {};
  const runs: { conversationId: string; admin: boolean; prompt: string }[] = [];
  const run = async (input: RunTurnInput) => {
    runs.push({ conversationId: input.conversationId!, admin: !!input.agent.admin, prompt: input.prompt });
    const text = input.agent.admin ? does.admin ?? 'ASK: Which one?' : await does.agent?.(input) ?? 'ok';
    const estimate = input.agent.admin ? does.adminEstimate : does.estimate;
    return { sessionId: null, costUsd: null, error: null, text, blocks: [], ...(estimate ? { estimatedCostUsd: estimate } : {}) };
  };
  const turns = new TurnCoordinator({ db, bus, dataDir, approvals, run });
  const make = () => {
    const orchestrator = new Orchestrator({ db, bus, turns });
    return { orchestrator, app: createApp({ db, bus, turns, orchestrator, approvals, dataDir, importDir: join(dataDir, 'none'), profile: new ProfileStore(db, dataDir) }) };
  };
  const { orchestrator, app } = make();
  const caller = (a: typeof app) => async (method: string, path: string, body?: unknown) => {
    const res = await a.request(path, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: res.status === 204 ? null : await res.json() as any };
  };
  const call = caller(app);
  const ws = await db.createWorkspace({ name: 'Shop', path: repo });
  await ensureMainChannels(db);
  const agents = ['Designer', 'Fixer', 'Checker'].map((name) => db.createAgent({ name }));
  cleanups.push(async () => { for (let i = 0; i < 3; i++) { await sleep(80); for (const c of await db.listConversations()) await orchestrator.whenIdle(c.id); } });
  const base = `/api/workspaces/${ws.id}`;
  const bar = async (c = call) => (await c('GET', `${base}/todo-run`)).body as TodoBarInfo;
  const start = (limitUsd = 5, items = 2) => call('POST', `${base}/todo-run/start`, { limitUsd, items });
  const lanes = (id: string, body: unknown) => call('POST', `/api/conversations/${id}/lanes`, body) as Promise<{ status: number; body: { lanes: ConversationWithMembers[]; error: string } }>;
  const say = async (id: string, text: string) => { await call('POST', `/api/conversations/${id}/messages`, { text }); await orchestrator.whenIdle(id); };
  const report = (id: string, n: number) => call('POST', `/api/conversations/${id}/lane-finish`, { items: [{ n, done: true }] }) as Promise<{ status: number; body: { error: string } }>;
  const reportAll = (id: string, ns: number[]) => call('POST', `/api/conversations/${id}/lane-finish`, { items: ns.map((n) => ({ n, done: true })) }) as Promise<{ status: number; body: { error: string } }>;
  // The test speaks for the Manager, so no lane is given up on while it does.
  const calm = async (ids: string[]) => { for (const id of ids) await db.setLaneState(id, { ...(await db.getLaneData(id)).state as object, nudges: -20 }); };
  const dir = async (branch: string) => (await db.listWorktrees(ws.id)).find((w) => w.branch === branch)!.path;
  return { db, call, caller, make, does, runs, repo, base, bar, start, lanes, say, report, reportAll, calm, dir, agents, orchestrator, todo: () => readFileSync(join(repo, 'TODO.md'), 'utf8') };
}
/** What a builder does: writes and commits a file. */
const commit = (input: RunTurnInput, name: string) => { writeFileSync(join(input.cwd, name), 'work'); git(input.cwd, 'add', '.'); git(input.cwd, 'commit', '-qm', name); return 'built'; };
const twoLanes = { items: ['whatever', 'the Manager wrote'], lanes: [{ items: [1], builders: ['Designer'], reviewer: 'Checker' }, { items: [2], builders: ['Fixer'], reviewer: 'Checker' }] };

it('builds what was open at Start, with its own agents per lane, and marks a row Done only after its review and merge', async () => {
  const s = await setup();
  expect(await s.bar()).toMatchObject({ open: 2, problem: null, run: null });
  expect((await s.start(5, 3)).status).toBe(409); // not what the confirm showed
  const { channelId } = (await s.start()).body as { channelId: string };
  // Added while it runs: it waits for the next Start.
  await s.call('POST', `${s.base}/todo/items`, { title: 'Later item' });
  expect(await s.bar()).toMatchObject({ open: 1, run: { state: 'preparing', total: 2, done: 0 } });
  expect((await waitFor(async () => s.runs.find((r) => r.admin))).prompt).not.toContain('Later item');

  expect((await s.lanes(channelId, { ...twoLanes, lanes: [{ items: [1, 2] }] })).body.error).toContain('needs "builders"');
  expect((await s.lanes(channelId, { ...twoLanes, lanes: [{ items: [1, 2], builders: ['Fixer'], reviewer: 'Fixer' }] })).body.error).toContain('who builds nothing in it');
  const { body: { lanes: [second] } } = await s.lanes(channelId, twoLanes);
  // The test speaks for the Manager, so no lane is given up on while it does.
  for (const id of [channelId, second.id]) await s.db.setLaneState(id, { ...(await s.db.getLaneData(id)).state as object, nudges: -20 });
  const names = async (id: string) => (await s.db.getConversation(id))!.members.filter((m) => !m.admin).map((m) => m.name).sort();
  expect(await names(channelId)).toEqual(['Checker', 'Designer']);
  expect(await names(second.id)).toEqual(['Checker', 'Fixer']);
  expect((await s.db.listMessages(second.id)).find((m) => m.kind === 'task')!.text).toContain('Add a link.');
  expect(await s.bar()).toMatchObject({ run: { state: 'building', total: 2 } });

  // Not before anything was built, not before the review, not after a FAIL, and not with uncommitted work.
  expect((await s.report(channelId, 1)).body.error).toContain('Nothing was built');
  s.does.agent = (input) => {
    if (input.agent.name === 'Checker') return 'FAIL: too small';
    writeFileSync(join(input.cwd, `${input.agent.name}.txt`), 'work');
    return 'built';
  };
  await s.say(channelId, '@Designer build it');
  expect((await s.report(channelId, 1)).body.error).toContain("hasn't been reviewed");
  await s.say(channelId, '@Checker review it');
  expect((await s.report(channelId, 1)).body.error).toContain('says FAIL');
  s.does.agent = () => 'PASS';
  await s.say(channelId, '@Checker review it again');
  expect((await s.report(channelId, 1)).body.error).toContain("aren't committed");
  const dirs = new Map((await s.db.listWorktrees((await s.db.getConversation(channelId))!.workspaceId!)).map((w) => [w.branch, w.path]));
  git(dirs.get('todo-run')!, 'add', '.'); git(dirs.get('todo-run')!, 'commit', '-qm', 'header');
  expect((await s.report(channelId, 1)).body.error).toBeUndefined();
  expect((await s.bar()).run!.done).toBe(1);
  // The Manager can't tick it off itself.
  const id = /Header\..*<!-- id:([\w-]+) -->/.exec(s.todo())![1];
  expect((await s.call('PUT', `${s.base}/todo/items/${id}`, { status: 'Done' })).status).toBe(409);
  // Passed, but not merged yet: it isn't Done before the end.
  expect(s.todo()).toMatch(/\| Partial \| \*\*Header/);

  s.does.agent = (input) => {
    if (input.agent.name === 'Checker') return 'PASS';
    writeFileSync(join(input.cwd, 'footer.txt'), 'link'); git(input.cwd, 'add', '.'); git(input.cwd, 'commit', '-qm', 'footer');
    return 'built';
  };
  await s.say(second.id, '@Fixer build it');
  await s.say(second.id, '@Checker review it');
  expect((await s.report(second.id, 2)).status).toBe(200);
  await waitFor(async () => !(await s.bar()).run);
  expect(s.todo()).toMatch(/\| Done \| \*\*Header/);
  expect(s.todo()).toMatch(/\| Done \| \*\*Footer/);
  expect(s.todo()).toMatch(/\| Open \| .*Later item/);
  const said = (await s.db.listMessages(channelId)).filter((m) => m.sender === 'agent' && m.text.includes('both items are built'));
  expect(said).toHaveLength(1);
});

it('Stop ends every lane, leaves rows open and branches alone; after a restart a run is interrupted and can be stopped', async () => {
  const s = await setup();
  const { channelId } = (await s.start()).body as { channelId: string };
  const { body: { lanes: [second] } } = await s.lanes(channelId, twoLanes);
  let ended = 0;
  s.does.agent = (input) => new Promise((r) => input.signal!.addEventListener('abort', () => { ended += 1; r('cut off'); }));
  void s.say(channelId, '@Designer build it');
  void s.say(second.id, '@Fixer build it');
  await waitFor(async () => s.runs.filter((r) => !r.admin).length === 2);
  expect((await s.call('POST', `${s.base}/todo-run/stop`)).status).toBe(204);
  expect(ended).toBe(2);
  expect((await s.bar())).toMatchObject({ open: 2, run: null });
  expect(s.todo()).not.toMatch(/\| (Done|Partial) \| \*\*(Header|Footer)/);
  expect(git(s.repo, 'branch', '--list', 'todo-run*')).toContain('todo-run-2nd');
  const turns = s.runs.length;
  await sleep(400);
  expect(s.runs.length).toBe(turns);

  await s.start();
  const again = s.caller(s.make().app); // the app as after a restart: nothing in memory
  expect((await s.bar(again)).run!.state).toBe('interrupted');
  expect((await again('POST', `${s.base}/todo-run/stop`)).status).toBe(204);
  expect((await s.bar(again)).run).toBeNull();
});

it("moves each card to In progress when its lane gets to it, holds them there, and puts unfinished ones back in To-do", async () => {
  const s = await setup();
  const column = async (status: string) => ((await s.call('GET', '/api/tasks')).body as Task[]).filter((t) => t.todoId && t.status === status).map((t) => t.title).sort();
  const { channelId } = (await s.start()).body as { channelId: string };
  expect(await column('backlog')).toEqual(['Footer', 'Header']); // nobody builds before the lanes are open
  await s.lanes(channelId, { items: ['a', 'b'], lanes: [{ items: [1, 2], builders: ['Designer', 'Fixer'], reviewer: 'Checker' }] });
  await s.calm([channelId]);
  await waitFor(async () => (await column('in_progress')).length === 1);
  expect(await column('in_progress')).toEqual(['Header']);
  expect(await column('backlog')).toEqual(['Footer']); // its lane isn't there yet
  expect(await s.bar()).toMatchObject({ open: 0, run: { total: 2 } });

  // No card of the run can be moved while it goes, `stop` or not: neither the one being built, nor one that waits, nor the run's own.
  const all = (await s.call('GET', '/api/tasks')).body as Task[];
  const run = all.find((t) => t.conversationId === channelId)!;
  for (const t of [...all.filter((x) => ['Header', 'Footer'].includes(x.title)), run]) {
    const to = t.status === 'backlog' ? 'in_progress' : 'backlog';
    expect(await s.call('PUT', `/api/tasks/${t.id}`, { status: to, stop: true })).toMatchObject({ status: 409, body: { inRun: true, error: expect.stringContaining('press Stop on the TODO bar') } });
  }
  expect(await column('in_progress')).toEqual(['Header']);
  // Other cards still move.
  expect((await s.call('PUT', `/api/tasks/${all.find((t) => t.title === 'Old')!.id}`, { status: 'backlog' })).status).toBe(200);
  s.does.agent = (input) => (input.agent.name === 'Checker' ? 'PASS' : commit(input, `${input.agent.name}.txt`));
  await s.say(channelId, '@Designer build'); await s.say(channelId, '@Checker review');
  expect((await s.call('POST', `/api/conversations/${channelId}/lane-finish`, { items: [{ n: 1, done: true }], partial: true })).status).toBe(200);
  await waitFor(async () => (await column('in_progress')).length === 2);

  expect((await s.call('POST', `${s.base}/todo-run/stop`)).status).toBe(204);
  expect(await column('in_progress')).toEqual([]);
  expect(await column('backlog')).toEqual(['Footer', 'Old']);
  expect(await column('done')).toEqual(['Header']); // it had passed, and needs no merge
  const footer = ((await s.call('GET', '/api/tasks')).body as Task[]).find((t) => t.title === 'Footer')!;
  expect((await s.call('PUT', `/api/tasks/${footer.id}`, { status: 'review' })).status).toBe(200); // free again
  expect((await s.bar()).run).toBeNull();
});

it('Stop never resets a folder that held unsaved work, even when a lane counts as already merged and the build then fails', async () => {
  const s = await setup(true);
  const { channelId } = (await s.start()).body as { channelId: string };
  const { body: { lanes: [second] } } = await s.lanes(channelId, twoLanes);
  await s.calm([channelId, second.id]);
  s.does.agent = (input) => {
    if (input.agent.name === 'Checker') return 'PASS';
    if (input.agent.name === 'Designer') writeFileSync(join(input.cwd, 'page.txt'), 'broken, half of my work\n'); // lane 1's unfinished edit
    return 'It was already like that, nothing to change.'; // lane 2 has no commits: its branch is "already merged"
  };
  await s.say(second.id, '@Fixer build'); await s.say(second.id, '@Checker review');
  expect((await s.report(second.id, 2)).status).toBe(200);
  await s.say(channelId, '@Designer build');
  const folder1 = await s.dir('todo-run');
  expect(readFileSync(join(folder1, 'page.txt'), 'utf8')).toBe('broken, half of my work\n');
  expect((await s.call('POST', `${s.base}/todo-run/stop`)).status).toBe(204);
  expect(readFileSync(join(folder1, 'page.txt'), 'utf8')).toBe('broken, half of my work\n');
  const report = (await s.db.listMessages(channelId)).at(-1)!.text;
  expect(report).toContain('uncommitted changes');
  expect(report).not.toMatch(/\/private\/|finish_lane/);
  expect(s.todo()).toMatch(/\| Open \| \*\*Footer/); // not ticked: nothing checked that it builds
});

it('a run keeps its limit and Stop: its channel, and a lane, can neither be archived nor deleted while it goes, and a gone channel closes the gate', async () => {
  const s = await setup();
  const { channelId } = (await s.start(1)).body as { channelId: string };
  const { body: { lanes: [second] } } = await s.lanes(channelId, twoLanes);
  await s.calm([channelId, second.id]);
  for (const id of [channelId, second.id]) {
    const archived = await s.call('POST', `/api/conversations/${id}/archive`, {});
    expect(archived.status).toBe(409);
    expect(archived.body.error).toContain('Stop the TODO run first');
    const deleted = await s.call('DELETE', `/api/conversations/${id}`);
    expect(deleted.status).toBe(409);
    expect(deleted.body.error).toContain('Stop the TODO run first');
  }
  expect(await s.bar()).toMatchObject({ run: { state: 'building' } });
  expect((await s.db.getConversation(channelId))!.archivedAt).toBeFalsy();

  // Archived behind the app's back (another laptop's sync, say): lane 2 must not carry on unlimited.
  await s.db.updateConversation(channelId, { archivedAt: new Date().toISOString() });
  s.does.estimate = 0.6;
  const before = s.runs.filter((r) => !r.admin).length;
  for (let i = 0; i < 3; i++) await s.say(second.id, '@Fixer go on');
  await sleep(300);
  expect(s.runs.filter((r) => !r.admin).length).toBe(before);
  await s.db.updateConversation(channelId, { archivedAt: null });
  expect((await s.call('POST', `${s.base}/todo-run/stop`)).status).toBe(204);
});

it('an item is done only after its own builder replied and its reviewer then said PASS', async () => {
  const s = await setup();
  const { channelId } = (await s.start()).body as { channelId: string };
  await s.lanes(channelId, { items: ['a', 'b'], lanes: [{ items: [1, 2], builders: ['Designer', 'Fixer'], reviewer: 'Checker' }] });
  await s.calm([channelId]);
  let review = 'PASS: the header is bigger';
  const partial = (n: number) => s.call('POST', `/api/conversations/${channelId}/lane-finish`, { items: [{ n, done: true }], partial: true }) as Promise<{ status: number; body: { error: string } }>;
  s.does.agent = (input) => (input.agent.name === 'Checker' ? review : commit(input, `${input.agent.name}.txt`));
  await s.say(channelId, '@Designer build item 1');
  await s.say(channelId, '@Checker review item 1');
  // Item 2 was never built nor reviewed, only item 1 was.
  const both = await s.reportAll(channelId, [1, 2]);
  expect(both.status).toBe(409);
  expect(both.body.error).toContain('Nothing was built for item 2');
  expect((await s.bar()).run!.done).toBe(0);
  // A FAIL in other words, or none at all, is not a PASS.
  for (const [text, error] of [
    ['## QA Review: Header (round 1/3)\n\nVerdict: FAIL\n\n1. Too small', 'says FAIL'],
    ['Item 1: FAIL, the title is too small', 'says FAIL'],
    ['I checked it. FAIL.', 'says FAIL'],
    ['It looks fine to me.', "doesn't say PASS or FAIL"],
  ] as const) {
    review = text;
    await s.say(channelId, '@Checker review item 1 again');
    const refused = await partial(1);
    expect(refused.status).toBe(409);
    expect(refused.body.error).toContain(error);
  }
  expect((await s.bar()).run!.done).toBe(0);
  // Item 1 passes; item 2 then needs its own builder's reply and a review after that.
  review = 'PASS: the header is bigger';
  await s.say(channelId, '@Checker review item 1 once more');
  expect((await partial(1)).status).toBe(200);
  expect((await partial(2)).body.error).toContain('Nothing was built for item 2');
  await s.say(channelId, '@Fixer build item 2');
  expect((await partial(2)).body.error).toContain("hasn't been reviewed");
  await s.say(channelId, '@Checker review item 2');
  expect((await s.reportAll(channelId, [2])).status).toBe(200);
});

it("reads a reviewer's verdict: PASS or FAIL first, 'Verdict: X', or the capital word; nothing else counts", () => {
  expect(verdictOf('PASS: fine')).toBe('pass');
  expect(verdictOf('**FAIL** too small')).toBe('fail');
  expect(verdictOf('Verdict: fail')).toBe('fail');
  expect(verdictOf('Item 1: FAIL, too small')).toBe('fail');
  expect(verdictOf('I checked it. FAIL.')).toBe('fail');
  expect(verdictOf('PASS. The earlier FAIL is fixed.')).toBe('pass');
  expect(verdictOf('Looks fine, but the build may fail.')).toBeNull();
  expect(verdictOf('Passing the tests is not enough.')).toBeNull();
});

it('a row whose text changed during the run is left open, and the report says so', async () => {
  const s = await setup();
  const { channelId } = (await s.start()).body as { channelId: string };
  const { body: { lanes: [second] } } = await s.lanes(channelId, twoLanes);
  await s.calm([channelId, second.id]);
  s.does.agent = (input) => (input.agent.name === 'Checker' ? 'PASS' : commit(input, `${input.agent.name}.txt`));
  await s.say(channelId, '@Designer build'); await s.say(channelId, '@Checker review');
  await s.say(second.id, '@Fixer build'); await s.say(second.id, '@Checker review');
  const id = /<!-- id:[\w-]+ -->/.exec(s.todo().split('\n').find((l) => l.includes('**Header'))!)![0];
  writeFileSync(join(s.repo, 'TODO.md'), s.todo().replace(`**Header.** Bigger title. ${id}`, `**Header.** Bigger title, and make it blue. ${id}`));
  expect((await s.report(channelId, 1)).status).toBe(200);
  expect((await s.report(second.id, 2)).status).toBe(200);
  await waitFor(async () => !(await s.bar()).run);
  expect(s.todo()).toMatch(/\| Open \| \*\*Header[^\n]*make it blue/);
  expect(s.todo()).toMatch(/\| Done \| \*\*Footer/);
  const text = (await s.db.listMessages(channelId)).at(-1)!.text;
  expect(text).toMatch(/Header[^\n]*was changed while the team worked/);
});

it('every turn counts toward the limit once, also a Manager reply that is dropped', async () => {
  const s = await setup();
  const { channelId } = (await s.start(1)).body as { channelId: string };
  await s.lanes(channelId, { items: ['a', 'b'], lanes: [{ items: [1, 2], builders: ['Designer'], reviewer: 'Checker' }] });
  await s.calm([channelId]);
  await s.orchestrator.whenIdle(channelId);
  const before = s.runs.filter((r) => r.admin).length;
  const spent0 = (await s.db.spend([channelId])).estimatedUsd;
  s.does.admin = 'DONE'; s.does.adminEstimate = 0.6; // saves no message
  for (let i = 0; i < 4; i++) await s.say(channelId, 'go on');
  await waitFor(async () => !(await s.bar()).run);
  const turns = s.runs.filter((r) => r.admin).length - before;
  expect(turns).toBe(2);
  expect((await s.db.spend([channelId])).estimatedUsd - spent0).toBeCloseTo(1.2);
  expect((await s.db.listMessages(channelId)).at(-1)!.text).toContain('reached its $1.00 limit');
});

it('the run stops at its limit, Codex estimates included', async () => {
  const s = await setup();
  const { channelId } = (await s.start(1)).body as { channelId: string };
  const { body: { lanes: [second] } } = await s.lanes(channelId, twoLanes);
  s.does.estimate = 0.6;
  await s.say(channelId, '@Designer build it');
  expect((await s.bar()).run!.spentUsd).toBeCloseTo(0.6);
  await s.say(second.id, '@Fixer build it');
  await waitFor(async () => !(await s.bar()).run);
  const text = (await s.db.listMessages(channelId)).at(-1)!.text;
  expect(text).toContain('reached its $1.00 limit');
  expect(text).toContain('$1.20 of it is an estimate');
  expect(s.todo()).toMatch(/\| Open \| \*\*Header/);
});
