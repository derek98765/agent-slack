import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { ConversationWithMembers } from 'shared';
import { createApp } from '../src/app.ts';
import { ensureAdmin } from '../src/admin.ts';
import { ensureMainChannels } from '../src/channels.ts';
import { openTestDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { buildCommand } from '../src/laneMerge.ts';
import type { LaneRunPlan } from '../src/lanes.ts';
import { Orchestrator } from '../src/orchestrator.ts';
import { ApprovalBroker } from '../src/permissions.ts';
import { ProfileStore } from '../src/profile.ts';
import type { RunTurnInput } from '../src/runner.ts';
import { TurnCoordinator } from '../src/turns.ts';
import { tempRepo } from './helpers.ts';

// Stage 49: when every lane has finished, the verified lanes merge into the original's branch, in its own worktree.

const cleanups: Array<() => void | Promise<void>> = [];
afterEach(async () => { while (cleanups.length) await cleanups.pop()!(); });
function folder(path = mkdtempSync(join(tmpdir(), 'stage49-merge-'))) {
  cleanups.push(() => rmSync(path, { recursive: true, force: true }));
  return path;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitFor<T>(fn: () => Promise<T | null | undefined | false>, ms = 15000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('timed out waiting');
    await sleep(25);
  }
}
const git = (dir: string, ...args: string[]) => execFileSync('git', ['-C', dir, '-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const commit = (dir: string, file: string, text = file) => {
  writeFileSync(join(dir, file), text);
  git(dir, 'add', file);
  git(dir, 'commit', '-q', '-m', `edit ${file}`);
  return git(dir, 'rev-parse', 'HEAD');
};

const items = ['Login copy', 'Settings page', 'Footer links'];

/** Lanes' Managers wait on the user (ASK) so the test reports for them; the original's builder runs `builderDoes`
 *  when it is handed a merge conflict. */
async function setup(opts: { builderDoes?: (dir: string, prompt: string) => void } = {}) {
  const dataDir = folder();
  const repo = folder(tempRepo());
  const db = await openTestDb(join(dataDir, 'agents'));
  cleanups.push(() => db.close());
  await ensureAdmin(db);
  const bus = new EventBus();
  const changed: ConversationWithMembers[] = [];
  bus.subscribe((e) => { if (e.type === 'conversation.changed') changed.push(e.conversation); });
  const approvals = new ApprovalBroker({ db, bus });
  const builderTurns: string[] = [];
  const run = async (input: RunTurnInput) => {
    await sleep(5);
    if (input.agent.admin) return { sessionId: null, costUsd: null, error: null, text: 'ASK: Anything else?', blocks: [] };
    if (input.prompt.includes('conflicts in')) { builderTurns.push(input.prompt); opts.builderDoes?.(input.cwd, input.prompt); }
    return { sessionId: null, costUsd: null, error: null, text: 'ok', blocks: [] };
  };
  const turns = new TurnCoordinator({ db, bus, dataDir, approvals, run });
  const orchestrator = new Orchestrator({ db, bus, turns });
  const app = createApp({ db, bus, turns, orchestrator, approvals, dataDir, importDir: join(dataDir, 'none'), profile: new ProfileStore(db, dataDir) });
  const call = (method: string, path: string, body?: unknown) => Promise.resolve(app.request(path, {
    method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body),
  }));
  const ws = await db.createWorkspace({ name: 'Shop', path: repo });
  await ensureMainChannels(db);
  const builder = db.createAgent({ name: 'Builder' });
  const reviewer = db.createAgent({ name: 'Reviewer' });
  const original = (await (await call('POST', '/api/conversations', { title: 'todo-run', memberIds: [builder.id, reviewer.id], workspaceId: ws.id })).json()) as ConversationWithMembers;
  cleanups.push(async () => {
    for (let i = 0; i < 4; i++) {
      await sleep(80);
      for (const c of await db.listConversations()) await orchestrator.whenIdle(c.id);
    }
  });
  const dirOf = (branch: string) => turns.workspaces.worktreePath(ws.id, branch);
  const origDir = await turns.workspaces.ensureCwd(original);
  const open = async (lanes: number[][], alone?: number[]) => {
    const res = await call('POST', `/api/conversations/${original.id}/lanes`, { items, lanes: lanes.map((l) => ({ items: l })), alone });
    return ((await res.json()) as { lanes: ConversationWithMembers[] }).lanes;
  };
  const finish = async (id: string, report: { n: number; done: boolean; issues?: string }[]) => {
    const res = await call('POST', `/api/conversations/${id}/lane-finish`, { items: report });
    expect(res.status).toBe(200);
  };
  const plan = async () => (await db.getLaneData(original.id)).plan as LaneRunPlan;
  const reported = () => waitFor(async () => { const p = await plan(); return p.phase === 'reported' ? p : null; });
  const notes = async () => (await db.listMessages(original.id)).filter((m) => m.sender === 'system').map((m) => m.text);
  return { db, repo, original, origDir, dirOf, open, finish, plan, reported, notes, builderTurns, builder, changed };
}

describe('merging the lanes', () => {
  it('merges each verified lane into the original branch in its own worktree, one at a time; the main folder is untouched', async () => {
    const s = await setup();
    const mainBranch = git(s.repo, 'rev-parse', '--abbrev-ref', 'HEAD');
    const mainHead = git(s.repo, 'rev-parse', 'HEAD');
    const [second, third] = await s.open([[1], [2], [3]]);
    commit(s.origDir, 'login.txt');
    commit(s.dirOf(second.branch!), 'settings.txt');
    commit(s.dirOf(third.branch!), 'footer.txt');
    await s.finish(second.id, [{ n: 2, done: true }]);
    await s.finish(third.id, [{ n: 3, done: true }]);
    expect((await s.plan()).phase).toBe('running'); // lane 1 hasn't finished yet
    await s.finish(s.original.id, [{ n: 1, done: true }]);
    const p = await s.reported();
    expect(p.merges.map((m) => [m.laneId, m.result])).toEqual([[second.id, 'merged'], [third.id, 'merged']]);
    expect(p.merges[0].note).toContain('no build command found');
    for (const f of ['login.txt', 'settings.txt', 'footer.txt']) expect(existsSync(join(s.origDir, f))).toBe(true);
    expect(git(s.origDir, 'log', '--format=%s', '-2').split('\n')).toEqual(['Merge lane 3 (todo-run-3rd) into todo-run', 'Merge lane 2 (todo-run-2nd) into todo-run']);
    // The user's main folder and its branch didn't move.
    expect(git(s.repo, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe(mainBranch);
    expect(git(s.repo, 'rev-parse', 'HEAD')).toBe(mainHead);
    expect(git(s.repo, 'rev-parse', mainBranch)).toBe(mainHead);
    expect((await s.notes()).some((t) => t.startsWith('Merged lane 2 ([#todo-run-2nd]'))).toBe(true);
    // The lane tag's data rides on the conversation (stage 49 UI).
    expect((await s.db.getConversation(s.original.id))!.lane).toEqual({ n: 1, of: 3, status: 'finished' });
    expect((await s.db.getConversation(second.id))!.lane).toEqual({ n: 2, of: 3, status: 'merged' });
  });

  it('a lane tag says waiting, running, finished, merged or skipped as the run goes, and every change reaches open tabs', async () => {
    const s = await setup();
    const [second, third] = await s.open([[1], [2], [3]], [3]);
    const lane = async (id: string) => (await s.db.getConversation(id))!.lane;
    expect(await lane(s.original.id)).toEqual({ n: 1, of: 3, status: 'running' });
    expect(await lane(second.id)).toEqual({ n: 2, of: 3, status: 'running' });
    expect(await lane(third.id)).toEqual({ n: 3, of: 3, status: 'waiting' });
    expect((await s.db.getConversation((await s.db.conversationsInWorkspace(s.original.workspaceId!)).find((c) => c.isMain)!.id))!.lane).toBeUndefined();
    commit(s.dirOf(second.branch!), 'settings.txt');
    await s.finish(second.id, [{ n: 2, done: false, issues: 'broken' }]);
    expect(await lane(second.id)).toEqual({ n: 2, of: 3, status: 'finished' });
    await s.finish(s.original.id, [{ n: 1, done: true }]);
    await waitFor(async () => (await lane(third.id))?.status === 'running');
    await s.finish(third.id, [{ n: 3, done: true }]);
    await s.reported();
    expect(await lane(second.id)).toEqual({ n: 2, of: 3, status: 'skipped' });
    expect(await lane(third.id)).toEqual({ n: 3, of: 3, status: 'merged' });
    const seen = (id: string) => s.changed.filter((c) => c.id === id).map((c) => c.lane?.status);
    expect(seen(third.id)).toEqual(expect.arrayContaining(['waiting', 'running', 'finished', 'merged']));
    expect(seen(second.id)).toEqual(expect.arrayContaining(['running', 'finished', 'skipped']));
  });

  it('skips a lane with open items and still merges the verified one', async () => {
    const s = await setup();
    const [second, third] = await s.open([[1], [2], [3]]);
    commit(s.dirOf(second.branch!), 'settings.txt');
    commit(s.dirOf(third.branch!), 'footer.txt');
    await s.finish(second.id, [{ n: 2, done: false, issues: 'the toggle does not save' }]);
    await s.finish(third.id, [{ n: 3, done: true }]);
    await s.finish(s.original.id, [{ n: 1, done: true }]);
    const p = await s.reported();
    expect(p.merges.find((m) => m.laneId === second.id)).toMatchObject({ result: 'skipped' });
    expect(p.merges.find((m) => m.laneId === second.id)!.note).toContain('item 2 is open (the toggle does not save)');
    expect(p.merges.find((m) => m.laneId === third.id)).toMatchObject({ result: 'merged' });
    expect(existsSync(join(s.origDir, 'settings.txt'))).toBe(false);
    expect(existsSync(join(s.origDir, 'footer.txt'))).toBe(true);
  });

  it('builds after each merge, and undoes a merge whose build fails', async () => {
    const s = await setup();
    // The project's build fails when broken.txt exists; node_modules is there, as if an agent had installed.
    writeFileSync(join(s.origDir, 'package.json'), JSON.stringify({ name: 'shop', scripts: { build: "node -e \"process.exit(require('fs').existsSync('broken.txt') ? 1 : 0)\"" } }));
    git(s.origDir, 'add', 'package.json');
    git(s.origDir, 'commit', '-q', '-m', 'build script');
    const [second, third] = await s.open([[1], [2], [3]]);
    mkdirSync(join(s.origDir, 'node_modules'));
    commit(s.dirOf(second.branch!), 'settings.txt');
    commit(s.dirOf(third.branch!), 'broken.txt');
    const before = git(s.origDir, 'rev-parse', 'HEAD');
    await s.finish(second.id, [{ n: 2, done: true }]);
    await s.finish(third.id, [{ n: 3, done: true }]);
    await s.finish(s.original.id, [{ n: 1, done: true }]);
    const p = await s.reported();
    expect(p.merges[0]).toMatchObject({ result: 'merged', note: 'built with `npm run build`' });
    expect(p.merges[1].result).toBe('skipped');
    expect(p.merges[1].note).toContain('the build failed after the merge (`npm run build`), so the merge was undone');
    // Back at lane 2's merge, clean.
    expect(git(s.origDir, 'rev-parse', 'HEAD^2')).toBe(git(s.dirOf(second.branch!), 'rev-parse', 'HEAD'));
    expect(git(s.origDir, 'rev-parse', 'HEAD^1')).toBe(before);
    expect(existsSync(join(s.origDir, 'broken.txt'))).toBe(false);
    expect(git(s.origDir, 'status', '--porcelain', '--untracked-files=no')).toBe('');
  });

  it("a conflict goes to the original's builder, who resolves it, and the merge carries on", async () => {
    const s = await setup({
      builderDoes: (dir, prompt) => {
        const branch = /git merge ([\w./-]+)`/.exec(prompt)![1];
        try { git(dir, 'merge', branch); } catch { /* conflicts: resolved below */ }
        writeFileSync(join(dir, 'shared.txt'), 'both\n');
        git(dir, 'add', 'shared.txt');
        git(dir, 'commit', '-q', '--no-edit');
      },
    });
    const [second] = await s.open([[1, 3], [2]]);
    commit(s.origDir, 'shared.txt', 'lane 1\n');
    commit(s.dirOf(second.branch!), 'shared.txt', 'lane 2\n');
    await s.finish(second.id, [{ n: 2, done: true }]);
    await s.finish(s.original.id, [{ n: 1, done: true }, { n: 3, done: true }]);
    const p = await s.reported();
    expect(p.merges[0]).toMatchObject({ result: 'merged', conflictRounds: 1 });
    expect(s.builderTurns).toHaveLength(1);
    expect(s.builderTurns[0]).toContain('conflicts in `shared.txt`. Round 1 of 3.');
    expect(readFileSync(join(s.origDir, 'shared.txt'), 'utf8')).toBe('both\n');
    const handed = (await s.db.listMessages(s.original.id)).find((m) => m.kind === 'task' && m.text.includes('conflicts in'))!;
    expect(handed.text).toContain('@Builder Merge `todo-run-2nd` into this branch here');
  });

  it('a conflict still unresolved after 3 rounds skips the lane, with the merge aborted cleanly', async () => {
    const s = await setup({ builderDoes: () => { /* does nothing */ } });
    const [second] = await s.open([[1, 3], [2]]);
    const before = commit(s.origDir, 'shared.txt', 'lane 1\n');
    commit(s.dirOf(second.branch!), 'shared.txt', 'lane 2\n');
    await s.finish(second.id, [{ n: 2, done: true }]);
    await s.finish(s.original.id, [{ n: 1, done: true }, { n: 3, done: true }]);
    const p = await s.reported();
    expect(p.merges[0]).toMatchObject({ result: 'skipped', conflictRounds: 3 });
    expect(p.merges[0].note).toContain('still conflicts after 3 rounds (shared.txt)');
    expect(s.builderTurns).toHaveLength(3);
    expect(git(s.origDir, 'rev-parse', 'HEAD')).toBe(before);
    expect(git(s.origDir, 'status', '--porcelain')).toBe('');
    expect(existsSync(join(git(s.origDir, 'rev-parse', '--absolute-git-dir'), 'MERGE_HEAD'))).toBe(false);
  });

  it("doesn't merge into a folder with uncommitted changes", async () => {
    const s = await setup();
    const [second] = await s.open([[1, 3], [2]]);
    commit(s.origDir, 'login.txt');
    commit(s.dirOf(second.branch!), 'settings.txt');
    writeFileSync(join(s.origDir, 'login.txt'), 'half done');
    await s.finish(second.id, [{ n: 2, done: true }]);
    await s.finish(s.original.id, [{ n: 1, done: true }, { n: 3, done: true }]);
    const p = await s.reported();
    expect(p.merges[0].result).toBe('skipped');
    expect(p.merges[0].note).toContain('has uncommitted changes');
    expect(readFileSync(join(s.origDir, 'login.txt'), 'utf8')).toBe('half done');
  });
});

describe('the build command', () => {
  it("uses package.json's build script with the lockfile's package manager, needs node_modules, else a Makefile", () => {
    const dir = folder();
    expect(buildCommand(dir)).toMatchObject({ skip: expect.stringContaining('no build command found') });
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ scripts: { build: 'tsc' } }));
    expect(buildCommand(dir)).toMatchObject({ skip: expect.stringContaining('no node_modules') });
    mkdirSync(join(dir, 'node_modules'));
    expect(buildCommand(dir)).toEqual({ cmd: ['npm', 'run', 'build'] });
    writeFileSync(join(dir, 'pnpm-lock.yaml'), '');
    expect(buildCommand(dir)).toEqual({ cmd: ['pnpm', 'run', 'build'] });
    const make = folder();
    writeFileSync(join(make, 'Makefile'), 'build:\n\techo ok\n');
    expect(buildCommand(make)).toEqual({ cmd: ['make', 'build'] });
  });
});

describe('the report', () => {
  it('the Manager posts one report in the original: done and open items, merged and skipped lanes, and the cost of all lanes', async () => {
    const s = await setup();
    const [second, third] = await s.open([[1], [2], [3]]);
    commit(s.dirOf(second.branch!), 'settings.txt');
    commit(s.dirOf(third.branch!), 'footer.txt');
    const usage = { inputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 5, contextTokens: 15 };
    for (const [id, cost] of [[s.original.id, 0.12], [second.id, 0.2], [third.id, 0.05], [third.id, 0.03]] as const) {
      await s.db.usage.record({ conversationId: id, agentId: s.builder.id, usage, costUsd: cost });
    }
    await s.finish(second.id, [{ n: 2, done: true }]);
    await s.finish(third.id, [{ n: 3, done: false, issues: 'links 404 on mobile' }]);
    await s.finish(s.original.id, [{ n: 1, done: true }]);
    await s.reported();
    const report = await waitFor(async () => (await s.db.listMessages(s.original.id)).find((m) => m.text.includes('lanes of #todo-run have finished')));
    expect(report.sender).toBe('agent');
    expect(report.agentId).toBe(s.db.admin()!.id);
    const t = report.text;
    expect(t).toMatch(/^@\S+ The 3 lanes of #todo-run have finished\./);
    expect(t).toContain('**Done (2 of 3)**\n- 1. Login copy (lane 1)\n- 2. Settings page (lane 2)');
    expect(t).toContain('**Open (1)**\n- 3. Footer links (lane 3, #todo-run-3rd): links 404 on mobile');
    expect(t).toContain('Merged into `todo-run`:\n- lane 2 (#todo-run-2nd, `todo-run-2nd`): no build command found');
    expect(t).toContain('Skipped:\n- lane 3 (#todo-run-3rd, `todo-run-3rd`): not fully verified: item 3 is open (links 404 on mobile)');
    expect(t).toContain('**Cost**: $0.40 for all 3 lanes together (lane 1 $0.12, lane 2 $0.20, lane 3 $0.08)');
    expect(t).toContain('Nothing was pushed.');
    // Exactly one report.
    await sleep(200);
    expect((await s.db.listMessages(s.original.id)).filter((m) => m.text.includes('have finished.') && m.sender === 'agent')).toHaveLength(1);
  });
});
