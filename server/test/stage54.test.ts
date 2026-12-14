import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import type { ConversationWithMembers, TodoBarInfo } from 'shared';
import { createApp } from '../src/app.ts';
import { ensureAdmin } from '../src/admin.ts';
import { ensureMainChannels } from '../src/channels.ts';
import { openTestDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { Orchestrator } from '../src/orchestrator.ts';
import { ApprovalBroker } from '../src/permissions.ts';
import { ProfileStore } from '../src/profile.ts';
import type { RunTurnInput } from '../src/runner.ts';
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
async function setup() {
  const dataDir = folder();
  const repo = folder(tempRepo());
  writeFileSync(join(repo, 'TODO.md'), '# TODO\n\n| Status | Task | Solution |\n| --- | --- | --- |\n| Open | **Header.** Bigger title. | |\n| Open | **Footer.** Add a link. | |\n| Done | **Old.** | |\n');
  const db = await openTestDb(join(dataDir, 'agents'));
  cleanups.push(() => db.close());
  await ensureAdmin(db);
  const bus = new EventBus();
  const approvals = new ApprovalBroker({ db, bus });
  const does: { agent?: (input: RunTurnInput) => string | Promise<string>; estimate?: number } = {};
  const runs: { conversationId: string; admin: boolean; prompt: string }[] = [];
  const run = async (input: RunTurnInput) => {
    runs.push({ conversationId: input.conversationId!, admin: !!input.agent.admin, prompt: input.prompt });
    const text = input.agent.admin ? 'ASK: Which one?' : await does.agent?.(input) ?? 'ok';
    return { sessionId: null, costUsd: null, error: null, text, blocks: [], ...(does.estimate && !input.agent.admin ? { estimatedCostUsd: does.estimate } : {}) };
  };
  const turns = new TurnCoordinator({ db, bus, dataDir, approvals, run });
  const make = () => {
    const orchestrator = new Orchestrator({ db, bus, turns });
    return { orchestrator, app: createApp({ db, bus, turns, orchestrator, approvals, dataDir, importDir: join(dataDir, 'none'), profile: new ProfileStore(db, dataDir) }) };
  };
  const { orchestrator, app } = make();
  const caller = (a: typeof app) => async (method: string, path: string, body?: unknown) => {
    const res = await a.request(path, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: res.status === 204 ? null : await res.json() as never };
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
  return { db, call, caller, make, does, runs, repo, base, bar, start, lanes, say, report, agents, todo: () => readFileSync(join(repo, 'TODO.md'), 'utf8') };
}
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
  expect(s.todo()).toMatch(/\| Open \| \*\*Header/);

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
  const said = (await s.db.listMessages(channelId)).filter((m) => m.sender === 'agent' && m.text.includes('all 2 items are built'));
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
