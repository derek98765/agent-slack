import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Agent } from 'shared';
import { ensureMemoryDir } from '../src/linked.ts';
import { teamRef } from '../src/memoryIndex.ts';
import { NotesLock, notesFolderOf } from '../src/notesLock.ts';
import { createNotesReleaseHook, createPolicyHook, type NotesScope } from '../src/permissions.ts';

// Stage 49: one agent works in several channels at once (lanes), and each lane's turn writes the same notes folder.

const agent = (over: Partial<Agent> = {}): Agent => ({
  id: 'a1', name: 'Bot', slug: 'bot', avatar: '', description: '', persona: '', language: null, replyLength: 'medium', tone: null, engine: 'claude', model: null, sandbox: 'workspace-write', networkAccess: false, mindId: null,
  disallowedTools: [], askPatterns: [], alwaysAllow: [], maxBudgetUsd: null, createdAt: '', updatedAt: '', ...over,
});
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const temp = () => realpathSync(mkdtempSync(join(tmpdir(), 'stage49-notes-')));
const read = (f: string) => (existsSync(f) ? readFileSync(f, 'utf8') : null);

/** Claude Code's Edit/Write, as far as the race goes: it refuses a file that changed since its Read ("modified since
 *  read"), or one it never read that exists now ("not read yet"), but that check and the write are separate steps, so
 *  another process can write in between (`gap`). */
async function claudeWrite(file: string, seen: string | null, next: string, gap: () => Promise<void>): Promise<boolean> {
  if (read(file) !== seen) return false;
  await gap();
  writeFileSync(file, next);
  return true;
}

type Hook = (input: Record<string, unknown>) => Promise<unknown>;
const run = (h: ReturnType<typeof createPolicyHook>): Hook => (input) => h.hooks[0](input as never, String(input.tool_use_id), { signal: new AbortController().signal });

/** One lane's turn adding its line to the index the way an agent does: read, think, write; on a refusal read again.
 *  With hooks, each write goes through the app's PreToolUse hook and reports back like the SDK does. */
async function lane(n: number, file: string, hooks?: { pre: Hook; post: Hook; failure: Hook }): Promise<void> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const seen = read(file);
    await sleep(5); // the model writes its edit
    const id = `edit-${n}-${attempt}`;
    const input = { tool_name: 'Edit', tool_input: { file_path: file }, tool_use_id: id, cwd: '/' };
    await hooks?.pre({ ...input, hook_event_name: 'PreToolUse' });
    const ok = await claudeWrite(file, seen, `${seen ?? ''}- lane ${n}\n`, async () => { await sleep(5); });
    if (ok) await hooks?.post({ ...input, hook_event_name: 'PostToolUse' });
    else await hooks?.failure({ ...input, hook_event_name: 'PostToolUseFailure' });
    if (ok) return;
  }
  throw new Error(`lane ${n} gave up`);
}

const lines = (f: string) => (read(f) ?? '').split('\n').filter(Boolean).sort();

describe('agent notes with lanes writing at once', () => {
  it('a notes folder is made with an empty MEMORY.md, and an existing one is left alone', () => {
    const agents = temp();
    const dir = ensureMemoryDir(agents, { id: 'x' });
    expect(readFileSync(join(dir, 'MEMORY.md'), 'utf8')).toBe('');
    writeFileSync(join(dir, 'MEMORY.md'), '- [A](memory/a.md) — kept\n');
    ensureMemoryDir(agents, { id: 'x' });
    expect(readFileSync(join(dir, 'MEMORY.md'), 'utf8')).toBe('- [A](memory/a.md) — kept\n');
  });

  it("a project's team notes get an empty TEAM.md the same way", () => {
    const data = temp();
    const ref = teamRef(data, { id: 'w1', name: 'Shop' });
    expect(readFileSync(ref.indexPath, 'utf8')).toBe('');
    expect(existsSync(ref.topicsDir)).toBe(true);
    writeFileSync(ref.indexPath, '- [Build](topics/build.md) — npm test\n');
    teamRef(data, { id: 'w1', name: 'Shop' });
    expect(readFileSync(ref.indexPath, 'utf8')).toBe('- [Build](topics/build.md) — npm test\n');
  });

  it('without the lock, 3 simultaneous first writes lose a line (the race this guards against)', async () => {
    const dir = ensureMemoryDir(temp(), { id: 'x' });
    const file = join(dir, 'MEMORY.md');
    await Promise.all([1, 2, 3].map((n) => lane(n, file)));
    expect(lines(file).length).toBeLessThan(3);
  });

  it('3 simultaneous first writes through the notes lock keep every line', async () => {
    const dir = ensureMemoryDir(temp(), { id: 'x' });
    const file = join(dir, 'MEMORY.md');
    const lock = new NotesLock();
    // Three turns of the same agent in three lane channels: their own turn keys, one shared lock and notes folder.
    await Promise.all([1, 2, 3].map((n) => {
      const notes: NotesScope = { lock, dirs: [dir], turnKey: `turn-${n}`, cwd: `/work/lane-${n}` };
      const release = run(createNotesReleaseHook(notes));
      return lane(n, file, { pre: run(createPolicyHook(agent(), null, undefined, notes)), post: release, failure: release });
    }));
    expect(lines(file)).toEqual(['- lane 1', '- lane 2', '- lane 3']);
    await sleep(0);
    expect(lock.busy(dir)).toBe(false);
  });

  it('a first write to a missing topic file is kept too: the second writer is refused and reads again', async () => {
    const dir = ensureMemoryDir(temp(), { id: 'x' });
    mkdirSync(join(dir, 'memory'));
    const file = join(dir, 'memory', 'lessons.md');
    const lock = new NotesLock();
    await Promise.all([1, 2, 3].map((n) => {
      const notes: NotesScope = { lock, dirs: [dir], turnKey: `turn-${n}`, cwd: '/' };
      const release = run(createNotesReleaseHook(notes));
      return lane(n, file, { pre: run(createPolicyHook(agent(), null, undefined, notes)), post: release, failure: release });
    }));
    expect(lines(file)).toEqual(['- lane 1', '- lane 2', '- lane 3']);
  });
});

describe('the notes lock', () => {
  it('only locks edits inside a notes folder, links resolved', () => {
    const dir = temp();
    expect(notesFolderOf(join(dir, 'MEMORY.md'), [dir])).not.toBeNull();
    expect(notesFolderOf('memory/a.md', [dir], dir)).not.toBeNull();
    expect(notesFolderOf(join(dir, '..', 'elsewhere.md'), [dir])).toBeNull();
    expect(notesFolderOf('/tmp/project/src/app.ts', [dir])).toBeNull();
  });

  it('a write elsewhere never waits, and a disallowed write never takes the lock', async () => {
    const dir = temp();
    const lock = new NotesLock();
    await lock.acquire(dir, 'other:1');
    const notes: NotesScope = { lock, dirs: [dir], turnKey: 't', cwd: '/' };
    const pre = run(createPolicyHook(agent(), null, undefined, notes));
    await expect(pre({ hook_event_name: 'PreToolUse', tool_name: 'Write', tool_input: { file_path: '/tmp/x/app.ts' }, tool_use_id: 'u1' })).resolves.toEqual({});
    const denied = run(createPolicyHook(agent({ disallowedTools: ['Write'] }), null, undefined, notes));
    await expect(denied({ hook_event_name: 'PreToolUse', tool_name: 'Write', tool_input: { file_path: join(dir, 'MEMORY.md') }, tool_use_id: 'u2' }))
      .resolves.toMatchObject({ hookSpecificOutput: { permissionDecision: 'deny' } });
    lock.release('other:1');
    await sleep(0);
    expect(lock.busy(dir)).toBe(false);
  });

  it('holders go in order; releaseAll frees a stopped turn, queued or holding; a hold times out', async () => {
    const lock = new NotesLock(30);
    const order: string[] = [];
    await lock.acquire('k', 'a:1');
    const b = lock.acquire('k', 'b:1').then(() => order.push('b'));
    const c = lock.acquire('k', 'c:1').then(() => order.push('c'));
    lock.releaseAll('b'); // b's turn stopped while it waited: c still waits for a
    await sleep(5);
    expect(order).toEqual([]);
    lock.release('a:1');
    await Promise.all([b, c]);
    expect(order.sort()).toEqual(['b', 'c']);
    // c holds now; nobody releases it, so the hold ends on its own.
    const d = lock.acquire('k', 'd:1').then(() => order.push('d'));
    await d;
    expect(order.at(-1)).toBe('d');
    lock.release('d:1');
    await sleep(0);
    expect(lock.busy('k')).toBe(false);
  });
});

describe('the first-update rule and the lane tools', () => {
  it('finish_lane and open_lanes run before a first update; other app tools and edits still wait for one', async () => {
    const hook = run(createPolicyHook(agent(), null, () => false));
    const call = (tool: string) => hook({ hook_event_name: 'PreToolUse', tool_name: tool, tool_input: {}, tool_use_id: tool });
    await expect(call('mcp__app__finish_lane')).resolves.toEqual({});
    await expect(call('mcp__app__open_lanes')).resolves.toEqual({});
    await expect(call('mcp__app__list_agents')).resolves.toEqual({});
    for (const tool of ['mcp__app__add_member', 'mcp__app__create_task', 'Write', 'Bash']) {
      await expect(call(tool)).resolves.toMatchObject({ hookSpecificOutput: { permissionDecision: 'deny' } });
    }
  });
});
