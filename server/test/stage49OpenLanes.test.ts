import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { APP_TOOLS, type Agent, type ConversationWithMembers, type Message } from 'shared';
import { createApp } from '../src/app.ts';
import { ensureAdmin } from '../src/admin.ts';
import { createAppTools } from '../src/appTool.ts';
import { ensureMainChannels } from '../src/channels.ts';
import { openTestDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { Orchestrator } from '../src/orchestrator.ts';
import { ApprovalBroker } from '../src/permissions.ts';
import { ProfileStore } from '../src/profile.ts';
import { buildPersonaAppend } from '../src/prompt.ts';
import type { RunTurnInput } from '../src/runner.ts';
import { TurnCoordinator } from '../src/turns.ts';
import { addWorktree } from '../src/worktrees.ts';
import { tempRepo } from './helpers.ts';

// Stage 49: the Manager opens a work channel per lane, each on a branch from the original channel's branch.

const cleanups: Array<() => void | Promise<void>> = [];
afterEach(async () => { while (cleanups.length) await cleanups.pop()!(); });
function folder(path = mkdtempSync(join(tmpdir(), 'stage49-'))) {
  cleanups.push(() => rmSync(path, { recursive: true, force: true }));
  return path;
}
const git = (dir: string, ...args: string[]) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim();
const commit = (dir: string, file: string) => {
  writeFileSync(join(dir, file), file);
  git(dir, 'add', file);
  git(dir, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '-m', file);
  return git(dir, 'rev-parse', 'HEAD');
};

async function setup() {
  const dataDir = folder();
  const repo = folder(tempRepo());
  const db = await openTestDb(join(dataDir, 'agents'));
  cleanups.push(() => db.close());
  const chief = await ensureAdmin(db);
  const bus = new EventBus();
  const approvals = new ApprovalBroker({ db, bus });
  const runs: RunTurnInput[] = [];
  const turns = new TurnCoordinator({ db, bus, dataDir, approvals, run: async (input) => { runs.push(input); return { sessionId: null, costUsd: null, error: null, text: 'ok', blocks: [] }; } });
  const orchestrator = new Orchestrator({ db, bus, turns });
  const app = createApp({ db, bus, turns, orchestrator, approvals, dataDir, importDir: join(dataDir, 'none'), profile: new ProfileStore(db, dataDir) });
  const call = (method: string, path: string, body?: unknown) => app.request(path, {
    method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  const ws = await db.createWorkspace({ name: 'Shop', path: repo });
  await ensureMainChannels(db);
  const builder = db.createAgent({ name: 'Builder' });
  const reviewer = db.createAgent({ name: 'Reviewer' });
  const res = await call('POST', '/api/conversations', { title: 'todo-run', memberIds: [builder.id, reviewer.id], workspaceId: ws.id });
  const original = (await res.json()) as ConversationWithMembers;
  // Wait for the background turns a channel's brief starts, so nothing runs after the database closes.
  const settle = async (...ids: string[]) => { for (const id of ids) await orchestrator.whenIdle(id); };
  cleanups.push(async () => {
    for (const c of await db.listConversations()) await orchestrator.whenIdle(c.id);
    await new Promise((r) => setTimeout(r, 100)); // the task flow's idle listeners write after that
  });
  return { db, chief, call, turns, orchestrator, repo, ws, builder, reviewer, original, runs, settle, dataDir };
}

const items = ['Login copy', 'Login validation', 'Settings page', 'Upgrade React'];
const plan = { items, lanes: [{ items: [1, 2] }, { items: [3] }, { items: [4] }], alone: [4], brief: 'Check with npm test.' };

describe('addWorktree start point', () => {
  it('starts a new branch from the start point; without one, from HEAD as before; an existing branch is left as it is', () => {
    const repo = folder(tempRepo());
    const head = git(repo, 'rev-parse', 'HEAD');
    const wt = folder();
    addWorktree({ repoPath: repo, dir: join(wt, 'original'), branch: 'original' });
    expect(git(join(wt, 'original'), 'rev-parse', 'HEAD')).toBe(head);
    const ahead = commit(join(wt, 'original'), 'a.txt');
    addWorktree({ repoPath: repo, dir: join(wt, 'lane'), branch: 'original-2nd', startPoint: 'original' });
    expect(git(join(wt, 'lane'), 'rev-parse', 'HEAD')).toBe(ahead);
    addWorktree({ repoPath: repo, dir: join(wt, 'plain'), branch: 'plain' });
    expect(git(join(wt, 'plain'), 'rev-parse', 'HEAD')).toBe(head);
    git(repo, 'worktree', 'remove', '--force', join(wt, 'plain'));
    addWorktree({ repoPath: repo, dir: join(wt, 'plain2'), branch: 'plain', startPoint: 'original' });
    expect(git(join(wt, 'plain2'), 'rev-parse', 'HEAD')).toBe(head);
  });
});

describe('opening a work channel per lane', () => {
  it("opens lanes 2 and 3 from the original's branch, with its agents, a card and the lane's items as the brief", async () => {
    const s = await setup();
    await s.settle(s.original.id);
    // The original has a worktree and a commit of its own that the main folder doesn't have.
    const origDir = await s.turns.workspaces.ensureCwd(s.original);
    const tip = commit(origDir, 'lane1.txt');
    const res = await s.call('POST', `/api/conversations/${s.original.id}/lanes`, plan);
    expect(res.status).toBe(201);
    const { lanes } = (await res.json()) as { lanes: ConversationWithMembers[] };
    expect(lanes.map((l) => l.title)).toEqual(['todo-run-2nd', 'todo-run-3rd']);
    for (const lane of lanes) {
      expect(lane).toMatchObject({ laneOf: s.original.id, baseBranch: 'todo-run', branch: lane.title, workspaceId: s.ws.id, mode: 'work' });
      expect(lane.taskId).toBeTruthy();
      expect(lane.members.filter((m) => !m.admin).map((m) => m.name).sort()).toEqual(['Builder', 'Reviewer']);
      // Its branch was made now, from the original's tip, not from what the main folder has checked out.
      const dir = s.turns.workspaces.worktreePath(s.ws.id, lane.branch!);
      expect(existsSync(join(dir, 'lane1.txt'))).toBe(true);
      expect(git(dir, 'rev-parse', 'HEAD')).toBe(tip);
    }
    expect(git(s.repo, 'rev-parse', '--abbrev-ref', 'HEAD')).not.toBe('todo-run');
    await s.settle(...lanes.map((l) => l.id));
    const brief = (await s.db.listMessages(lanes[0].id)).find((m) => m.kind === 'task')!;
    expect(brief.text).toContain('Lane 2 of 3');
    expect(brief.text).toContain('3. Settings page');
    expect(brief.text).not.toContain('Login copy');
    expect(brief.text).toContain('Check with npm test.');
    expect(brief.text).toContain(`[#todo-run](#/c/${s.original.id})`);
    const third = (await s.db.listMessages(lanes[1].id)).find((m) => m.kind === 'task')!;
    expect(third.text).toContain('4. Upgrade React (runs alone)');
    const note = (await s.db.listMessages(s.original.id)).find((m: Message) => m.sender === 'system' && m.text.startsWith('Split into 3 lanes'))!;
    expect(note.text).toContain('lane 1 here (items 1, 2)');
    expect(note.text).toContain(`lane 2 in [#todo-run-2nd](#/c/${lanes[0].id}) (item 3)`);
    // Each lane started like a new work channel with a brief: the Manager read it.
    expect(s.runs.some((r) => r.conversationId === lanes[0].id && r.agent.admin)).toBe(true);
    const task = (await (await s.call('GET', `/api/workspaces/${s.ws.id}/tasks`)).json() as { id: string; description: string }[]).find((t) => t.id === lanes[0].taskId)!;
    expect(task.description).toContain('3. Settings page');
  });

  it('refuses more than 3 lanes, a plan that does not hold together, a second split, a lane, and #general', async () => {
    const s = await setup();
    await s.settle(s.original.id);
    const post = (id: string, body: unknown) => s.call('POST', `/api/conversations/${id}/lanes`, body);
    const four = await post(s.original.id, { items, lanes: [{ items: [1] }, { items: [2] }, { items: [3] }, { items: [4] }] });
    expect(four.status).toBe(400);
    expect(((await four.json()) as { error: string }).error).toContain('At most 3 lanes');
    const twice = await post(s.original.id, { items, lanes: [{ items: [1, 2] }, { items: [2, 3, 4] }] });
    expect(((await twice.json()) as { error: string }).error).toContain('Item 2 is in lanes 1 and 2');
    expect(await s.db.listLanes(s.original.id)).toEqual([]);

    const one = await post(s.original.id, { items, lanes: [{ items: [1, 2, 3, 4] }] });
    expect(((await one.json()) as { lanes: unknown[] }).lanes).toEqual([]);

    const ok = await post(s.original.id, { items, lanes: [{ items: [1, 2] }, { items: [3, 4] }] });
    const { lanes } = (await ok.json()) as { lanes: ConversationWithMembers[] };
    expect(lanes.map((l) => l.title)).toEqual(['todo-run-2nd']);
    const again = await post(s.original.id, plan);
    expect(again.status).toBe(409);
    expect(((await again.json()) as { error: string }).error).toContain('Lanes are already open from #todo-run: #todo-run-2nd');
    const fromLane = await post(lanes[0].id, plan);
    expect(fromLane.status).toBe(409);
    expect(((await fromLane.json()) as { error: string }).error).toContain('already a lane of #todo-run');
    const general = (await s.db.conversationsInWorkspace(s.ws.id)).find((c) => c.isMain)!;
    expect((await post(general.id, plan)).status).toBe(400);
    expect((await post(s.original.id, { items: 'x' })).status).toBe(400);
  });

  it("an ordinary channel's branch still starts from the main folder's HEAD", async () => {
    const s = await setup();
    await s.settle(s.original.id);
    const head = git(s.repo, 'rev-parse', 'HEAD');
    const dir = await s.turns.workspaces.ensureCwd(s.original);
    expect(git(dir, 'rev-parse', 'HEAD')).toBe(head);
    expect(s.original.laneOf).toBeUndefined();
    expect(s.original.baseBranch).toBeUndefined();
  });

  it('gives every agent in a lane channel, linked or not, the no-worktrees, no-subagents rule', async () => {
    const s = await setup();
    await s.settle(s.original.id);
    const before = await s.turns.laneFor(s.original);
    expect(before).toBeNull();
    const { lanes } = (await (await s.call('POST', `/api/conversations/${s.original.id}/lanes`, plan)).json()) as { lanes: ConversationWithMembers[] };
    await s.settle(...lanes.map((l) => l.id));
    expect(await s.turns.laneFor((await s.db.getConversation(s.original.id))!)).toEqual({ n: 1, of: 3, original: 'todo-run' });
    expect(await s.turns.laneFor(lanes[1])).toEqual({ n: 3, of: 3, original: 'todo-run' });
    // A builder's turn in lane 2: the rule is in its instructions although it isn't a linked agent.
    s.runs.length = 0;
    await s.call('POST', `/api/conversations/${lanes[0].id}/messages`, { text: `@Builder go` });
    await s.settle(lanes[0].id);
    const run = s.runs.find((r) => r.agent.id === s.builder.id)!;
    expect(run.agent.source).toBeFalsy();
    const prompt = buildPersonaAppend(run.agent, join(s.dataDir, 'm', 'MEMORY.md'), 'Derek');
    expect(prompt).toContain('# Working in a lane');
    expect(prompt).toContain('This channel is lane 2 of 3');
    expect(prompt).toContain("don't make worktrees");
    expect(prompt).toContain("Don't start subagents");
    // Outside lanes, no such section.
    const plain = buildPersonaAppend({ ...run.agent, lane: undefined } as Agent, join(s.dataDir, 'm', 'MEMORY.md'), 'Derek');
    expect(plain).not.toContain('# Working in a lane');
  });
});

describe('the open_lanes tool', () => {
  it('is a Manager channel tool that opens lanes from the channel it is used in', async () => {
    expect(APP_TOOLS.find((t) => t.name === 'open_lanes')).toMatchObject({ channel: true, ask: false });
    const s = await setup();
    await s.settle(s.original.id);
    const fetch = (url: string, init: RequestInit) => s.call(init.method ?? 'GET', url, init.body ? JSON.parse(String(init.body)) : undefined);
    const tools = createAppTools({ fetch, channelId: s.original.id });
    const open = tools.definitions.find((d) => d.name === 'open_lanes')!;
    expect(open).toBeTruthy();
    const out = await open.handler({ items, lanes: [{ items: [1, 2] }, { items: [3, 4] }] }, {});
    const text = (out as { content: { text: string }[] }).content[0].text;
    expect(text).toContain('lane 2 [#todo-run-2nd]');
    expect(text).toContain('assign its items (1, 2) here');
    const refused = await open.handler({ items, lanes: [{ items: [1] }, { items: [2] }, { items: [3] }, { items: [4] }] }, {});
    expect((refused as { isError?: boolean }).isError).toBe(true);
    await s.settle(...(await s.db.listLanes(s.original.id)).map((l) => l.id));
  });
});
