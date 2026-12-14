import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { ConversationWithMembers } from 'shared';
import { createApp } from '../src/app.ts';
import { ensureAdmin } from '../src/admin.ts';
import { ensureMainChannels } from '../src/channels.ts';
import { openTestDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { MAX_LANE_NUDGES } from '../src/laneRun.ts';
import type { LaneState } from '../src/lanes.ts';
import { Orchestrator } from '../src/orchestrator.ts';
import { ApprovalBroker } from '../src/permissions.ts';
import { ProfileStore } from '../src/profile.ts';
import type { RunTurnInput } from '../src/runner.ts';
import { TurnCoordinator } from '../src/turns.ts';
import { tempRepo } from './helpers.ts';

// Stage 49: each lane runs its own loop and knows when it has finished; a lane that runs alone waits for the others.

const cleanups: Array<() => void | Promise<void>> = [];
afterEach(async () => { while (cleanups.length) await cleanups.pop()!(); });
function folder(path = mkdtempSync(join(tmpdir(), 'stage49-run-'))) {
  cleanups.push(() => rmSync(path, { recursive: true, force: true }));
  return path;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitFor<T>(fn: () => Promise<T | null | undefined | false>, ms = 8000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('timed out waiting');
    await sleep(20);
  }
}

type Report = { n: number; done: boolean; issues?: string }[];

async function setup() {
  const dataDir = folder();
  const repo = folder(tempRepo());
  const db = await openTestDb(join(dataDir, 'agents'));
  cleanups.push(() => db.close());
  await ensureAdmin(db);
  const bus = new EventBus();
  const approvals = new ApprovalBroker({ db, bus });
  const runs: { conversationId: string; admin: boolean; prompt: string; at: number }[] = [];
  /** What each lane's Manager does on its turn: report with finish_lane, ask the user, or nothing. */
  const script = new Map<string, Report | 'ask'>();
  let call: (method: string, path: string, body?: unknown) => Promise<Response> = async () => { throw new Error('not ready'); };
  const run = async (input: RunTurnInput) => {
    const id = input.conversationId!;
    runs.push({ conversationId: id, admin: !!input.agent.admin, prompt: input.prompt, at: Date.now() });
    await sleep(5);
    const plan = input.agent.admin ? script.get(id) : undefined;
    if (plan === 'ask') return { sessionId: null, costUsd: null, error: null, text: 'ASK: Which colour?', blocks: [] };
    if (plan) {
      script.delete(id);
      const res = await call('POST', `/api/conversations/${id}/lane-finish`, { items: plan });
      if (!res.ok) throw new Error(`finish_lane refused: ${await res.text()}`);
      return { sessionId: null, costUsd: null, error: null, text: 'DONE', blocks: [] };
    }
    return { sessionId: null, costUsd: null, error: null, text: input.agent.admin ? 'DONE' : 'ok', blocks: [] };
  };
  const turns = new TurnCoordinator({ db, bus, dataDir, approvals, run });
  const orchestrator = new Orchestrator({ db, bus, turns });
  const app = createApp({ db, bus, turns, orchestrator, approvals, dataDir, importDir: join(dataDir, 'none'), profile: new ProfileStore(db, dataDir) });
  call = (method, path, body) => Promise.resolve(app.request(path, {
    method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body),
  }));
  const ws = await db.createWorkspace({ name: 'Shop', path: repo });
  await ensureMainChannels(db);
  const builder = db.createAgent({ name: 'Builder' });
  const reviewer = db.createAgent({ name: 'Reviewer' });
  const original = (await (await call('POST', '/api/conversations', { title: 'todo-run', memberIds: [builder.id, reviewer.id], workspaceId: ws.id })).json()) as ConversationWithMembers;
  cleanups.push(async () => {
    // A lane's idle step can start one more turn: wait until a few quiet rounds in a row.
    for (let i = 0; i < 4; i++) {
      await sleep(80);
      for (const c of await db.listConversations()) await orchestrator.whenIdle(c.id);
    }
  });
  const state = async (id: string) => (await db.getLaneData(id)).state as LaneState | null;
  const open = async (body: unknown) => {
    const res = await call('POST', `/api/conversations/${original.id}/lanes`, body);
    const data = (await res.json()) as { lanes?: ConversationWithMembers[]; error?: string };
    return { status: res.status, ...data };
  };
  return { db, call, orchestrator, original, runs, script, state, open, builder };
}

const items = ['Login copy', 'Login validation', 'Settings page', 'Upgrade React'];

describe('each lane runs its own loop', () => {
  it("a lane is a task channel: its Manager gets the build-review loop and the lane's own items and finish_lane", async () => {
    const s = await setup();
    s.script.set('never', 'ask');
    const { lanes } = await s.open({ items, lanes: [{ items: [1, 2] }, { items: [3, 4] }] });
    const lane = lanes![0];
    s.script.set(lane.id, [{ n: 3, done: true }, { n: 4, done: true }]);
    // The lane started by itself: its Manager read the brief.
    const pm = await waitFor(async () => s.runs.find((r) => r.conversationId === lane.id && r.admin));
    expect(pm.prompt).toContain('This channel is lane 2 of 2');
    expect(pm.prompt).toContain('3. Settings page');
    expect(pm.prompt).not.toContain('1. Login copy');
    expect(pm.prompt).toContain('assign the builder, THEN the reviewer');
    expect(pm.prompt).toContain('at most 3 fix rounds');
    expect(pm.prompt).toContain('call finish_lane once');
    await waitFor(async () => (await s.state(lane.id))?.status === 'finished');
    expect((await s.state(lane.id))!.items).toEqual([{ n: 3, done: true, issues: '' }, { n: 4, done: true, issues: '' }]);
    const note = (await s.db.listMessages(lane.id)).find((m) => m.sender === 'system' && m.text.startsWith('Lane 2 finished'));
    expect(note?.text).toContain('3. Settings page: done');
  });

  it('finish_lane takes every item of the lane once, with the issues of an open one', async () => {
    const s = await setup();
    const { lanes } = await s.open({ items, lanes: [{ items: [1, 2] }, { items: [3] }, { items: [4] }], alone: [4] });
    const finish = async (id: string, report: Report) => {
      const res = await s.call('POST', `/api/conversations/${id}/lane-finish`, { items: report });
      return { status: res.status, ...((await res.json()) as { text?: string; error?: string }) };
    };
    expect((await finish(s.original.id, [{ n: 1, done: true }])).error).toContain('2 is missing');
    expect((await finish(s.original.id, [{ n: 1, done: true }, { n: 2, done: true }, { n: 3, done: true }])).error).toContain('Item 3 is not in lane 1');
    expect((await finish(s.original.id, [{ n: 1, done: true }, { n: 2, done: false }])).error).toContain('Say what is still wrong with open item 2');
    expect((await finish(lanes![1].id, [{ n: 4, done: true }])).error).toContain("runs alone and hasn't started yet");
    const ok = await finish(s.original.id, [{ n: 1, done: true }, { n: 2, done: false, issues: 'the form still accepts an empty email' }]);
    expect(ok.text).toContain('Lane 1 finished. Waiting for lane 2 (#todo-run-2nd), lane 3 (#todo-run-3rd), which runs alone after the others.');
    expect((await s.state(s.original.id))!.items[1]).toEqual({ n: 2, done: false, issues: 'the form still accepts an empty email' });
    expect((await finish(s.original.id, [{ n: 1, done: true }, { n: 2, done: true }])).status).toBe(409);
    const general = (await s.db.conversationsInWorkspace((await s.db.getConversation(s.original.id))!.workspaceId!)).find((c) => c.isMain)!;
    expect((await finish(general.id, [{ n: 1, done: true }])).status).toBe(409);
  });

  it('a lane that stops without reporting is asked, then finished with its items open', async () => {
    const s = await setup();
    const { lanes } = await s.open({ items, lanes: [{ items: [1, 2] }, { items: [3, 4] }] });
    const lane = lanes![0];
    const done = await waitFor(async () => { const st = await s.state(lane.id); return st?.status === 'finished' ? st : null; });
    expect(done.nudges).toBe(MAX_LANE_NUDGES);
    expect(done.items.map((i) => i.done)).toEqual([false, false]);
    expect(done.items[0].issues).toContain('stopped working on this lane before this item was reported');
    const asked = (await s.db.listMessages(lane.id)).filter((m) => m.text.startsWith('(From the app: lane 2 has stopped without reporting'));
    expect(asked).toHaveLength(MAX_LANE_NUDGES);
  });

  it("a lane waiting on the user's answer isn't nudged", async () => {
    const s = await setup();
    const { lanes } = await s.open({ items, lanes: [{ items: [1, 2] }, { items: [3, 4] }] });
    const lane = lanes![0];
    s.script.set(lane.id, 'ask');
    await waitFor(async () => s.runs.find((r) => r.conversationId === lane.id && r.admin));
    await s.orchestrator.whenIdle(lane.id);
    await sleep(150);
    expect((await s.state(lane.id))!.status).toBe('running');
    expect((await s.db.listMessages(lane.id)).some((m) => m.text.startsWith('(From the app'))).toBe(false);
  });
});

describe('a lane that runs alone', () => {
  it('lane 1 cannot be the alone lane: it starts right away', async () => {
    const s = await setup();
    const r = await s.open({ items, lanes: [{ items: [4] }, { items: [1, 2, 3] }], alone: [4] });
    expect(r.status).toBe(400);
    expect(r.error).toContain("can't be the lane that runs alone: put item 4 in the last lane");
  });

  it('waits until every other lane has finished, and alone lanes run one at a time with nothing beside them', async () => {
    const s = await setup();
    const { lanes } = await s.open({ items, lanes: [{ items: [1, 2] }, { items: [3] }, { items: [4] }], alone: [4] });
    // Plan: lane 1 (items 1, 2) and lane 2 (item 3) run together; lane 3 (item 4) runs alone after them.
    const [second, third] = lanes!;
    expect((await s.state(third.id))!.status).toBe('waiting');
    expect((await s.db.listMessages(third.id)).find((m) => m.kind === 'task')!.text).toContain('This lane runs alone: it starts when the other lanes');
    expect((await s.db.listMessages(s.original.id)).find((m) => m.text.startsWith('Split into 3 lanes'))!.text).toContain('item 4, runs alone after the others');

    s.script.set(second.id, [{ n: 3, done: true }]);
    await waitFor(async () => (await s.state(second.id))?.status === 'finished');
    await sleep(100);
    // Lane 1 is still running, so the alone lane hasn't started: no turn ran there.
    expect((await s.state(third.id))!.status).toBe('waiting');
    expect(s.runs.some((r) => r.conversationId === third.id)).toBe(false);

    s.script.set(third.id, [{ n: 4, done: true }]);
    const finishedAt = Date.now();
    const res = await s.call('POST', `/api/conversations/${s.original.id}/lane-finish`, { items: [{ n: 1, done: true }, { n: 2, done: true }] });
    expect(res.status).toBe(200);
    await waitFor(async () => (await s.state(third.id))?.status === 'finished');
    const first = s.runs.find((r) => r.conversationId === third.id)!;
    expect(first.at).toBeGreaterThanOrEqual(finishedAt);
    // Nothing ran in the other lanes once the alone lane had started.
    expect(s.runs.filter((r) => r.conversationId !== third.id && r.at >= first.at)).toEqual([]);
    expect(first.prompt).toContain('runs alone now');
    expect((await s.db.listMessages(s.original.id)).some((m) => m.text.startsWith('Lane 3 ([#todo-run-3rd]') && m.text.endsWith('runs alone now.'))).toBe(true);
  });

  it('two alone lanes run one after the other', async () => {
    const s = await setup();
    const { lanes } = await s.open({ items, lanes: [{ items: [1, 2] }, { items: [3] }, { items: [4] }], alone: [3, 4] });
    const [second, third] = lanes!;
    expect((await s.state(second.id))!.status).toBe('waiting');
    expect((await s.state(third.id))!.status).toBe('waiting');
    s.script.set(second.id, [{ n: 3, done: true }]);
    s.script.set(third.id, [{ n: 4, done: true }]);
    await s.call('POST', `/api/conversations/${s.original.id}/lane-finish`, { items: [{ n: 1, done: true }, { n: 2, done: true }] });
    await waitFor(async () => (await s.state(third.id))?.status === 'finished');
    const startSecond = s.runs.find((r) => r.conversationId === second.id)!.at;
    const lastSecond = Math.max(...s.runs.filter((r) => r.conversationId === second.id).map((r) => r.at));
    const startThird = s.runs.find((r) => r.conversationId === third.id)!.at;
    expect(startThird).toBeGreaterThan(lastSecond);
    expect(startSecond).toBeLessThan(startThird);
  });
});

describe("a lane's pauses and partial results (QA round 1)", () => {
  it("a lane's turn cap fits its items, never below the original's, at most 100", async () => {
    const { laneTurnCap } = await import('../src/lanes.ts');
    expect(laneTurnCap(1, 10)).toBe(10);
    expect(laneTurnCap(4, 10)).toBe(46); // 12 x 4 - 2
    expect(laneTurnCap(2, 10)).toBe(22);
    expect(laneTurnCap(2, 50)).toBe(50);
    expect(laneTurnCap(20, 10)).toBe(100);
    const s = await setup();
    const { lanes } = await s.open({ items, lanes: [{ items: [1] }, { items: [2, 3, 4] }] });
    expect((await s.db.getConversation(lanes![0].id))!.maxAgentTurns).toBe(34);
    expect((await s.db.getConversation(s.original.id))!.maxAgentTurns).toBe(10);
    const t = await setup();
    await t.open({ items, lanes: [{ items: [1, 2] }, { items: [3, 4] }] });
    expect((await t.db.getConversation(t.original.id))!.maxAgentTurns).toBe(22);
  });

  it('a lane paused by its cost cap waits for the user, and carries on once the cap is raised', async () => {
    const s = await setup();
    const { lanes } = await s.open({ items, lanes: [{ items: [1, 2] }, { items: [3, 4] }] });
    const lane = lanes![0];
    s.script.set(lane.id, 'ask');
    await waitFor(async () => s.runs.find((r) => r.conversationId === lane.id && r.admin));
    await s.orchestrator.whenIdle(lane.id);
    await s.call('PUT', `/api/conversations/${lane.id}`, { maxCostUsd: 0.01 });
    await s.db.insertMessage({ conversationId: lane.id, sender: 'agent', agentId: s.builder.id, text: 'spent', costUsd: 0.02 });
    s.script.delete(lane.id);
    const before = s.runs.length;
    await s.call('POST', `/api/conversations/${lane.id}/messages`, { text: 'carry on' });
    await waitFor(async () => (await s.db.listMessages(lane.id)).some((m) => m.text.startsWith('Cost cap of $0.01 reached')));
    await s.orchestrator.whenIdle(lane.id);
    await sleep(300);
    expect((await s.state(lane.id))!.status).toBe('running');
    expect((await s.state(lane.id))!.nudges ?? 0).toBe(0);
    expect((await s.db.listMessages(lane.id)).some((m) => m.text.startsWith('(From the app'))).toBe(false);
    expect(s.runs.length).toBe(before); // no turn ran while capped
    // The user raises the cap and says go on: the lane runs and reports.
    s.script.set(lane.id, [{ n: 3, done: true }, { n: 4, done: true }]);
    await s.call('PUT', `/api/conversations/${lane.id}`, { maxCostUsd: null });
    await s.call('POST', `/api/conversations/${lane.id}/messages`, { text: 'cap raised, go on' });
    await waitFor(async () => (await s.state(lane.id))?.status === 'finished');
    expect((await s.state(lane.id))!.items.every((i) => i.done)).toBe(true);
  });

  it('records items as they pass; a forced finish keeps them and marks only the rest open', async () => {
    const s = await setup();
    const { lanes } = await s.open({ items, lanes: [{ items: [1] }, { items: [2, 3, 4] }] });
    const lane = lanes![0];
    s.script.set(lane.id, 'ask');
    await waitFor(async () => s.runs.find((r) => r.conversationId === lane.id && r.admin));
    const partial = async (report: Report) => s.call('POST', `/api/conversations/${lane.id}/lane-finish`, { items: report, partial: true });
    const bad = await partial([{ n: 1, done: true }]);
    expect(((await bad.json()) as { error: string }).error).toContain('Item 1 is not in lane 2');
    const ok = await partial([{ n: 2, done: true }]);
    expect(((await ok.json()) as { text: string }).text).toContain('Recorded item 2 as done. Lane 2 keeps running: items 3, 4 still to go');
    await partial([{ n: 3, done: true }]);
    expect((await s.state(lane.id))).toMatchObject({ status: 'running', items: [{ n: 2, done: true }, { n: 3, done: true }] });
    // The lane stops without a final report (its Manager only says DONE): asked twice, then finished.
    s.script.delete(lane.id);
    await s.call('POST', `/api/conversations/${lane.id}/messages`, { text: 'go on' });
    const done = await waitFor(async () => { const st = await s.state(lane.id); return st?.status === 'finished' ? st : null; });
    expect(done.items.map((i) => [i.n, i.done])).toEqual([[2, true], [3, true], [4, false]]);
    expect(done.items[2].issues).toContain('stopped working on this lane before this item was reported');
  });

  it('a final report may leave out the items recorded earlier, and may replace their result', async () => {
    const s = await setup();
    const { lanes } = await s.open({ items, lanes: [{ items: [1] }, { items: [2, 3, 4] }] });
    const lane = lanes![0];
    s.script.set(lane.id, 'ask');
    await waitFor(async () => s.runs.find((r) => r.conversationId === lane.id && r.admin));
    const post = (report: Report, partial?: boolean) => s.call('POST', `/api/conversations/${lane.id}/lane-finish`, { items: report, ...(partial ? { partial } : {}) });
    await post([{ n: 2, done: true }, { n: 3, done: false, issues: 'first try' }], true);
    const missing = await post([{ n: 3, done: true }]);
    expect(((await missing.json()) as { error: string }).error).toContain('4 is missing');
    expect((await post([{ n: 3, done: true }, { n: 4, done: false, issues: 'still broken' }])).status).toBe(200);
    expect((await s.state(lane.id))!.items).toEqual([{ n: 2, done: true, issues: '' }, { n: 3, done: true, issues: '' }, { n: 4, done: false, issues: 'still broken' }]);
  });
});
