import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ActivityItem, ConversationWithMembers, Message, ServerEvent, Task } from 'shared';
import { createApp } from '../src/app.ts';
import { openTestDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { Orchestrator } from '../src/orchestrator.ts';
import { ApprovalBroker } from '../src/permissions.ts';
import { ProfileStore } from '../src/profile.ts';
import type { RunTurnInput } from '../src/runner.ts';
import { ensureAdmin } from '../src/admin.ts';
import { TaskStore } from '../src/tasks.ts';
import { startsWork, taskSlug } from '../src/taskFlow.ts';
import { TurnCoordinator } from '../src/turns.ts';
import { tempRepo } from './helpers.ts';

const git = (dir: string, ...args: string[]) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim();

type Reply = string | ((i: RunTurnInput, n: number) => string | Promise<string>);

/** An app on a git workspace with the PM, a Builder that commits a file, and a Reviewer. `replies` maps agent name → reply. */
async function setup(replies: Record<string, Reply>) {
  const db = (await openTestDb());
  const bus = new EventBus();
  const events: ServerEvent[] = [];
  bus.subscribe((e) => events.push(e));
  const dataDir = mkdtempSync(join(tmpdir(), 'data-'));
  const repo = tempRepo();
  git(repo, 'config', 'user.email', 't@t'); git(repo, 'config', 'user.name', 't');
  const base = git(repo, 'branch', '--show-current');
  const ws = (await db.createWorkspace({ name: 'Repo', path: repo }));
  (await ensureAdmin(db));
  const builder = db.createAgent({ name: 'Builder', description: 'Writes code' });
  const reviewer = db.createAgent({ name: 'Reviewer', description: 'Reviews changes' });
  const calls: { agent: string; prompt: string; cwd: string }[] = [];
  const counts: Record<string, number> = {};
  const run = async (i: RunTurnInput) => {
    calls.push({ agent: i.agent.name, prompt: i.prompt, cwd: i.cwd });
    counts[i.agent.name] = (counts[i.agent.name] ?? 0) + 1;
    const r = replies[i.agent.name];
    const text = typeof r === 'function' ? await r(i, counts[i.agent.name]) : (r ?? 'DONE');
    return { text, blocks: [{ type: 'text' as const, text }], sessionId: `s-${i.agent.id}`, costUsd: 0.01, error: null };
  };
  const approvals = new ApprovalBroker({ db, bus });
  const turns = new TurnCoordinator({ db, bus, run, dataDir, approvals });
  const orchestrator = new Orchestrator({ db, bus, turns, userName: 'Derek' });
  const importDir = join(dataDir, 'claude-agents');
  mkdirSync(importDir);
  const profile = new ProfileStore(db, dataDir, () => 'derek');
  const app = createApp({ db, bus, turns, orchestrator, approvals, dataDir, importDir, profile, ghSignedIn: () => false });
  const call = async (method: string, url: string, body?: unknown) => {
    const res = await app.request(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: res.status === 204 ? null : await res.json() };
  };
  const add = async (title: string, extra: Record<string, unknown> = {}) => (await call('POST', `/api/workspaces/${ws.id}/tasks`, { title, ...extra })).body as Task;
  const move = async (id: string, status: string) => (await call('PUT', `/api/tasks/${id}`, { status })).body as Task;
  const idle = async (id: string | null) => { await new Promise((r) => setTimeout(r, 5)); if (id) await orchestrator.whenIdle(id); await new Promise((r) => setTimeout(r, 5)); };
  const items = (kind: string) => events.filter((e): e is { type: 'activity.created'; item: ActivityItem } => e.type === 'activity.created' && e.item.kind === kind);
  const tasks = new TaskStore(db.sql);
  return { db, events, ws, repo, base, builder, reviewer, calls, call, add, move, idle, items, tasks, orchestrator, dataDir };
}

/** Builder's reply: commit a file in its worktree. */
const commitFile = (name: string) => (i: RunTurnInput) => {
  writeFileSync(join(i.cwd, name), 'hello\n');
  git(i.cwd, 'add', '.'); git(i.cwd, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '-m', `add ${name}`);
  return `Added ${name}.`;
};

describe('task flow helpers', () => {
  it('only a move into In progress starts agents, from any column', async () => {
    for (const from of ['backlog', 'review', 'done'] as const) expect(startsWork(from, 'in_progress')).toBe(true);
    expect(startsWork('in_progress', 'in_progress')).toBe(false);
    for (const to of ['backlog', 'review', 'done'] as const) expect(startsWork('in_progress', to)).toBe(false);
  });
  it('slugs titles, falling back to the id for non-Latin text', async () => {
    expect(taskSlug({ id: 'abcdef1234', title: 'Fix the Login page!' })).toBe('fix-the-login-page');
    expect(taskSlug({ id: 'abcdef1234', title: '修正登入' })).toBe('abcdef12');
  });
});

describe('moving a task card', () => {
  it('Backlog → In progress: makes the channel, the PM staffs it from all agents, the report and "ready" item arrive', async () => {
    const s = (await setup({
      PM: (_i, n) => (n === 1 ? '@Builder: build the login fix' : 'SAY: Builder added a.txt; ready for review.\nMore detail here.'),
      Builder: commitFile('a.txt'),
    }));
    const t = await s.add('Fix login', { description: 'The login button does nothing.', priority: 'high' });
    const moved = await s.move(t.id, 'in_progress');
    expect(moved.startError).toBeNull();
    const conv = (await s.db.getConversation(moved.conversationId!))!;
    expect(conv).toMatchObject({ title: 'fix-login', branch: 'fix-login', workspaceId: s.ws.id, orchestratorId: 'pm', taskId: t.id });
    expect(s.events.some((e) => e.type === 'conversation.created' && e.conversation.id === conv.id)).toBe(true);
    await s.idle(conv.id);

    expect(s.calls.map((c) => c.agent)).toEqual(['PM', 'Builder', 'PM']);
    expect(s.calls[0].prompt).toContain('Agents you can assign');
    expect(s.calls[0].prompt).toContain('Moved to In progress: Fix login');
    expect(s.calls[0].prompt).toContain('Priority: High');
    expect(s.calls[0].prompt).toContain('The login button does nothing.');
    expect(s.calls[0].prompt).toContain(`never merge or push to \`${s.base}\``);
    expect(s.calls[1].cwd).toContain('fix-login');
    const msgs = (await s.db.listMessages(conv.id));
    expect(msgs[0]).toMatchObject({ sender: 'user', kind: 'task' });
    expect(msgs.map((m: Message) => m.text)).toContain('@Builder joined the channel, invited by PM.');
    const after = (await s.tasks.get(t.id))!;
    expect(after.lastReport).toBe('Builder added a.txt; ready for review.');
    expect(after.channel?.memberIds.sort()).toEqual([s.builder.id, 'pm'].sort());
    expect(after.channel?.costUsd).toBeCloseTo(0.02); // PM 0.01 + Builder 0.01; the PM's resumed session adds 0
    expect(s.items('task_ready')).toHaveLength(1);

    // Back to Backlog only posts a note; moving it again reuses the channel, and an unread "ready" item isn't repeated.
    await s.move(t.id, 'backlog');
    expect((await s.db.listMessages(conv.id)).at(-1)?.text).toBe('derek moved this to To-do.');
    const again = await s.move(t.id, 'in_progress');
    expect(again.conversationId).toBe(conv.id);
    await s.idle(conv.id);
    expect(s.items('task_ready')).toHaveLength(1);
  });

  it('In progress → Blocked only posts a note; back to In progress goes on in the same channel', async () => {
    const s = (await setup({
      PM: (i) => (i.prompt.includes('Moved to In progress') && !i.prompt.includes('[Builder]') ? '@Builder: do it' : 'DONE'),
      Builder: (i, n) => commitFile(`b${n}.txt`)(i),
    }));
    const t = await s.add('Add b');
    const conv = (await s.move(t.id, 'in_progress')).conversationId!;
    await s.idle(conv);
    s.calls.length = 0;
    await s.move(t.id, 'review');
    await s.idle(conv);
    expect(s.calls).toEqual([]);
    expect((await s.db.listMessages(conv)).at(-1)).toMatchObject({ sender: 'system', text: 'derek moved this to Blocked.' });

    const again = await s.move(t.id, 'in_progress');
    expect(again).toMatchObject({ conversationId: conv, branch: 'add-b' });
    await s.idle(conv);
    expect(s.calls.map((c) => c.agent).slice(0, 2)).toEqual(['PM', 'Builder']);

    s.calls.length = 0;
    await s.move(t.id, 'done');
    await s.idle(conv);
    expect(s.calls).toEqual([]);
    expect((await s.db.listMessages(conv)).at(-1)).toMatchObject({ sender: 'system', text: 'derek moved this to Done.' });
  });

  it('a card at work is only moved when the user says to stop; then its agents stop, and it goes on later in the same channel', async () => {
    let begun = 0;
    let cut = 0;
    const s = (await setup({
      PM: (i) => (i.prompt.includes('Moved to In progress') ? '@Builder: build it' : 'DONE'),
      Builder: (i, n) => { begun += 1; return n > 1 ? 'Finished it.' : new Promise<string>((r) => i.signal!.addEventListener('abort', () => { cut += 1; r('cut off'); })); },
    }));
    const t = await s.add('Long job');
    const conv = (await s.move(t.id, 'in_progress')).conversationId!;
    for (let i = 0; i < 200 && !begun; i++) await new Promise((r) => setTimeout(r, 10));
    expect(begun).toBe(1);

    for (const status of ['backlog', 'review', 'done']) {
      expect(await s.call('PUT', `/api/tasks/${t.id}`, { status, index: 0 })).toMatchObject({ status: 409, body: { busy: true } });
    }
    expect((await s.tasks.get(t.id))!.status).toBe('in_progress');
    expect(cut).toBe(0);
    // Everything but its column can still be changed.
    expect((await s.call('PUT', `/api/tasks/${t.id}`, { priority: 'high', index: 0 })).status).toBe(200);

    const moved = await s.call('PUT', `/api/tasks/${t.id}`, { status: 'backlog', index: 0, stop: true });
    expect(moved).toMatchObject({ status: 200, body: { status: 'backlog', conversationId: conv } });
    expect(cut).toBe(1);
    expect(s.orchestrator.isActive(conv)).toBe(false);
    await s.idle(conv);
    expect(s.items('task_ready')).toHaveLength(0);
    expect((await s.db.listMessages(conv)).at(-1)!.text).toBe('derek moved this to To-do.');

    const again = await s.move(t.id, 'in_progress');
    expect(again).toMatchObject({ conversationId: conv, branch: 'long-job' });
    await s.idle(conv);
    expect(begun).toBe(2);
    // Nobody works on it now: it moves without a question.
    expect((await s.call('PUT', `/api/tasks/${t.id}`, { status: 'done' })).status).toBe(200);
  });

  it('a card whose agents are already answering in its channel gets no second brief when it moves to In progress', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const s = (await setup({ PM: async (_i, n) => { if (n === 2) await gate; return 'SAY: Hello.'; } }));
    const t = await s.add('Chatty');
    const conv = (await s.move(t.id, 'in_progress')).conversationId!;
    await s.idle(conv);
    await s.move(t.id, 'review');
    await s.call('POST', `/api/conversations/${conv}/messages`, { text: 'one more thing' });
    await s.move(t.id, 'in_progress');
    release();
    await s.idle(conv);
    expect((await s.db.listMessages(conv)).filter((m) => m.kind === 'task')).toHaveLength(1);
  });

  it('a new card added under In progress starts right away; one added anywhere else waits', async () => {
    const s = (await setup({ PM: (_i, n) => (n === 1 ? '@Builder: build it' : 'DONE'), Builder: commitFile('n.txt') }));
    for (const status of ['backlog', 'review', 'done']) expect((await s.add(`In ${status}`, { status })).conversationId).toBeNull();
    const t = await s.add('Straight in', { status: 'in_progress', description: 'Do this now.' });
    expect(t).toMatchObject({ status: 'in_progress', branch: 'straight-in', startError: null });
    await s.idle(t.conversationId);
    expect(s.calls.map((c) => c.agent).slice(0, 2)).toEqual(['PM', 'Builder']);
    expect(s.calls[0].prompt).toContain('Do this now.');
  });

  it('a round where the PM only says DONE makes no "ready" item; same titles get -2', async () => {
    const s = (await setup({ PM: 'DONE' }));
    const a = await s.move((await s.add('Same')).id, 'in_progress');
    const b = await s.move((await s.add('Same')).id, 'in_progress');
    await s.idle(a.conversationId); await s.idle(b.conversationId);
    expect((await s.db.getConversation(a.conversationId!))).toMatchObject({ title: 'same', branch: 'same' });
    expect((await s.db.getConversation(b.conversationId!))).toMatchObject({ title: 'same-2', branch: 'same-2' });
    expect(s.items('task_ready')).toHaveLength(0);
  });

  it('fills the Branch field with the channel\'s branch, and a new branch moves the channel', async () => {
    const s = (await setup({ PM: 'DONE' }));
    const t = await s.add('Login page');
    const moved = await s.move(t.id, 'in_progress');
    await s.idle(moved.conversationId);
    expect(moved.branch).toBe('login-page');
    const renamed = (await s.call('PUT', `/api/tasks/${t.id}`, { branch: 'feature/login' })).body as Task;
    expect(renamed.branch).toBe('feature/login');
    expect((await s.db.getConversation(moved.conversationId!))!.branch).toBe('feature/login');
    expect((await s.db.listMessages(moved.conversationId!)).at(-1)!.text).toContain('now work on feature/login');
  });

  it('a busy or protected branch sets startError and starts nothing; Retry works once fixed', async () => {
    const s = (await setup({ PM: 'DONE' }));
    const busyDir = join(mkdtempSync(join(tmpdir(), 'wt-')), 'busy');
    // The branch field refuses a branch checked out elsewhere; one checked out after the task was saved fails at start.
    const t = await s.add('Busy', { branch: 'task/busy' });
    git(s.repo, 'worktree', 'add', '-q', '-b', 'task/busy', busyDir);
    expect((await s.call('POST', `/api/workspaces/${s.ws.id}/tasks`, { title: 'Again', branch: 'task/busy' })).status).toBe(400);
    const moved = await s.move(t.id, 'in_progress');
    // The channel isn't made at all: the branch is checked out somewhere else.
    expect(moved.startError).toMatch(/checked out in/);
    expect(moved.conversationId).toBeNull();
    await s.idle(moved.conversationId);
    expect(s.calls).toEqual([]);

    git(s.repo, 'worktree', 'remove', busyDir);
    const retried = (await s.call('POST', `/api/tasks/${t.id}/start`)).body as Task;
    expect(retried.startError).toBeNull();
    await s.idle(retried.conversationId);
    expect(s.calls.map((c) => c.agent)).toEqual(['PM']);
    expect((await s.call('POST', `/api/tasks/${(await s.add('Idle')).id}/start`)).status).toBe(400);

    // main can't be set through the API, but a hand-edited task on main is refused at start too.
    const onMain = await s.tasks.create(s.ws.id, { title: 'Main', description: '', status: 'in_progress', assignee: null, priority: 'low', branch: s.base, conversationId: null });
    const r = (await s.call('POST', `/api/tasks/${onMain.id}/start`)).body as Task;
    expect(r.startError).toMatch(/never work on/);
    expect(r.conversationId).toBeNull();
  });
});

describe('changes, merge and PR routes', () => {
  async function built() {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    let gated = false;
    const s = (await setup({
      PM: (i, n) => (n === 1 ? '@Builder: build' : 'DONE'),
      Builder: async (i) => { const out = commitFile('c.txt')(i); if (gated) await gate; return out; },
    }));
    const t = await s.add('Add c');
    return { ...s, t, gate: () => { gated = true; }, release: () => release() };
  }

  it('shows the branch changes; 404 for a missing channel, 400 for a DM', async () => {
    const s = await built();
    const conv = (await s.move(s.t.id, 'in_progress')).conversationId!;
    await s.idle(conv);
    const ch = await s.call('GET', `/api/conversations/${conv}/changes`);
    expect(ch.status).toBe(200);
    expect(ch.body).toMatchObject({ base: s.base, branch: 'add-c', ahead: 1, merged: false, canPr: false, uncommitted: [] });
    expect(ch.body.files).toEqual([{ path: 'c.txt', added: 1, removed: 0 }]);
    expect((await s.call('GET', '/api/conversations/nope/changes')).status).toBe(404);
    const dm = (await s.db.listConversations()).find((c: ConversationWithMembers) => c.kind === 'direct')!;
    expect((await s.call('GET', `/api/conversations/${dm.id}/changes`)).status).toBe(400);
    expect((await s.call('POST', `/api/conversations/${conv}/pr`)).status).toBe(400);
  });

  it('409 while agents run; refuses a dirty checkout; merges, moves the task to Done and removes the worktree', async () => {
    const s = await built();
    s.gate();
    const conv = (await s.move(s.t.id, 'in_progress')).conversationId!;
    await new Promise((r) => setTimeout(r, 20));
    expect((await s.call('POST', `/api/conversations/${conv}/merge`, {})).status).toBe(409);
    s.release();
    await s.idle(conv);

    writeFileSync(join(s.repo, 'README'), 'x'); git(s.repo, 'add', '.'); git(s.repo, 'commit', '-q', '-m', 'readme');
    writeFileSync(join(s.repo, 'README'), 'dirty');
    const refused = await s.call('POST', `/api/conversations/${conv}/merge`, { moveToDone: true, removeWorktree: true });
    expect(refused.status).toBe(400);
    expect(refused.body.error).toMatch(/uncommitted changes/);
    git(s.repo, 'checkout', '--', 'README');

    const worktree = (await s.db.getWorktree(s.ws.id, 'add-c'))!.path;
    const ok = await s.call('POST', `/api/conversations/${conv}/merge`, { moveToDone: true, removeWorktree: true });
    expect(ok.status).toBe(200);
    expect(ok.body.task.status).toBe('done');
    expect(ok.body.worktreeError).toBeNull();
    expect(existsSync(join(s.repo, 'c.txt'))).toBe(true);
    expect(git(s.repo, 'log', '-1', '--format=%s')).toBe('Merge add-c: Add c');
    expect(existsSync(worktree)).toBe(false);
    expect((await s.db.getWorktree(s.ws.id, 'add-c'))).toBeNull();
    const texts = (await s.db.listMessages(conv)).map((m) => m.text);
    expect(texts.some((x) => /^derek merged add-c into /.test(x))).toBe(true);
    expect(texts.at(-1)).toBe('derek moved this to Done.');
  });
});
