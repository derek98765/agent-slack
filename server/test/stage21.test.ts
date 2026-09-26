import { describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tempRepo } from './helpers.ts';
import { WorkspaceService } from '../src/workspaces.ts';
import { checkedOutAt } from '../src/worktrees.ts';
import { TaskStore } from '../src/tasks.ts';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AgentStore, parseAgentFile } from '../src/agents.ts';
import { openTestDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { TurnCoordinator } from '../src/turns.ts';
import { Orchestrator } from '../src/orchestrator.ts';
import { runTurn, type QueryFn, type RunTurnInput } from '../src/runner.ts';

describe('stage 21: turns', () => {
  it('a setup failure before the turn runs never leaves the conversation busy', async () => {
    const db = (await openTestDb());
    const dataDir = mkdtempSync(join(tmpdir(), 'd-'));
    writeFileSync(join(dataDir, 'agents'), 'a file where the agents folder should be');
    const turns = new TurnCoordinator({ db, bus: new EventBus(), dataDir, run: async () => { throw new Error('not reached'); } });
    const a = db.createAgent({ name: 'A' });
    const c = (await db.createConversation({ kind: 'direct', title: 'A' }));
    expect(() => turns.startTurn(c.id, a.id, 'hi')).toThrow();
    expect(turns.isBusy(c.id)).toBe(false);
  });
});

describe('stage 21: search', () => {
  it('matches every word in any order, not an exact phrase', async () => {
    const db = (await openTestDb());
    const c = (await db.createConversation({ kind: 'direct', title: 'x' }));
    (await db.insertMessage({ conversationId: c.id, sender: 'user', text: 'the quick brown fox' }));
    (await db.insertMessage({ conversationId: c.id, sender: 'user', text: 'a brown dog' }));
    expect((await db.searchMessages('fox brown')).map((m) => m.text)).toEqual(['the quick brown fox']);
    expect((await db.searchMessages('brown')).length).toBe(2);
    expect((await db.searchMessages('  " * '))).toEqual([]);
  });
});

describe('stage 21: hand-edited AGENT.md', () => {
  it('reads a list or map as blank and cuts an over-long language or tone', async () => {
    const a = parseAgentFile('x', `---\nname: X\navatar: [1, 2]\nlanguage: ${'L'.repeat(100)}\ntone: ${'t'.repeat(400)}\n---\nhi`);
    expect(a.avatar).toBe('');
    expect(a.language).toHaveLength(60);
    expect(a.tone).toHaveLength(300);
  });
});

describe('stage 21: a lost session in a channel', () => {
  it('starts the fresh session with the channel header and the whole history, not just the new lines', async () => {
    const db = (await openTestDb());
    const bus = new EventBus();
    const a = db.createAgent({ name: 'Planner' });
    const conv = (await db.createConversation({ kind: 'group', title: 'launch' }));
    (await db.addMember(conv.id, a.id));
    const prompts: { session: string | null; prompt: string }[] = [];
    const run = async (i: RunTurnInput) => {
      prompts.push({ session: i.sessionId, prompt: i.prompt });
      if (i.sessionId === 'gone') return { text: '', blocks: [], sessionId: 'gone', costUsd: 0, error: 'No conversation found', sessionNotFound: true };
      return { text: 'ok', blocks: [{ type: 'text' as const, text: 'ok' }], sessionId: 'new', costUsd: 0, error: null };
    };
    const turns = new TurnCoordinator({ db, bus, run, dataDir: mkdtempSync(join(tmpdir(), 'd-')) });
    const orch = new Orchestrator({ db, bus, turns, userName: 'Derek' });
    const first = (await db.insertMessage({ conversationId: conv.id, sender: 'user', text: 'the plan is A' }));
    (await db.upsertSession({ conversationId: conv.id, agentId: a.id, claudeSessionId: 'gone', costUsd: 0, lastSeenMessageId: first.id }));
    const msg = (await db.insertMessage({ conversationId: conv.id, sender: 'user', text: '@Planner go' }));
    orch.handleUserMessage((await db.getConversation(conv.id))!, msg);
    await orch.whenIdle(conv.id);
    expect(prompts[0].prompt).not.toContain('the plan is A');
    expect(prompts[1].session).toBeNull();
    expect(prompts[1].prompt).toContain('#launch');
    expect(prompts[1].prompt).toContain('the plan is A');
    expect(prompts[1].prompt).toContain('@Planner go');
  });
});

describe('stage 21: Stop mid-reply', () => {
  it('keeps the text streamed so far as a block', async () => {
    const abort = new AbortController();
    const ev = (event: object) => ({ type: 'stream_event', parent_tool_use_id: null, session_id: 's1', event });
    const query = (() => (async function* () {
      yield { type: 'assistant', parent_tool_use_id: null, session_id: 's1', message: { content: [{ type: 'text', text: 'First.' }] } };
      yield ev({ type: 'content_block_delta', delta: { type: 'text_delta', text: 'Half a sen' } });
      yield ev({ type: 'content_block_delta', delta: { type: 'text_delta', text: 'tence' } });
      abort.abort();
      throw new Error('aborted');
    })()) as unknown as QueryFn;
    const agent = { ...parseAgentFile('a1', '---\nname: Bot\n---\n') };
    const r = await runTurn({ agent, cwd: tmpdir(), prompt: 'x', sessionId: null, userName: 'D', memoryDir: mkdtempSync(join(tmpdir(), 'm-')), signal: abort.signal, onEvent: () => {} }, { query });
    expect(r.blocks).toEqual([{ type: 'text', text: 'First.' }, { type: 'text', text: 'Half a sentence' }]);
  });
});

describe('stage 21: agent files', () => {
  it('reuses a parsed file until it changes on disk', async () => {
    const store = new AgentStore(mkdtempSync(join(tmpdir(), 'ag-')));
    const a = store.create({ name: 'Bot' });
    const first = store.get(a.id)!;
    first.name = 'mutated';
    expect(store.get(a.id)!.name).toBe('Bot'); // callers get a copy
    writeFileSync(store.path(a.id), readFileSync(store.path(a.id), 'utf8').replace('name: Bot', 'name: Robot'));
    expect(store.get(a.id)!.name).toBe('Robot');
  });

  it('reports a hand edit, not the app\'s own save', async () => {
    const store = new AgentStore(mkdtempSync(join(tmpdir(), 'ag-')));
    const a = store.create({ name: 'Bot' });
    let calls = 0;
    const stop = store.watch(() => { calls += 1; }, 20);
    await new Promise((r) => setTimeout(r, 100));
    store.update(a.id, { description: 'from the app' });
    await new Promise((r) => setTimeout(r, 200));
    expect(calls).toBe(0);
    writeFileSync(store.path(a.id), readFileSync(store.path(a.id), 'utf8').replace('name: Bot', 'name: Hand'));
    // File events can lag under load: wait up to 3s for the one call.
    for (let n = 0; n < 60 && calls === 0; n++) await new Promise((r) => setTimeout(r, 50));
    stop();
    expect(calls).toBe(1);
  });
});

describe('stage 21: worktrees', () => {
  it('finds where a branch is checked out', async () => {
    const repo = tempRepo();
    execFileSync('git', ['-C', repo, 'checkout', '-q', '-b', 'mine']);
    expect(checkedOutAt(repo, 'mine')).toBe(execFileSync('git', ['-C', repo, 'rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim());
    expect(checkedOutAt(repo, 'other')).toBeNull();
  });

  it('removes an old per-agent worktree folder and nothing else', async () => {
    const repo = tempRepo();
    const dataDir = mkdtempSync(join(tmpdir(), 'd-'));
    const db = (await openTestDb());
    (await db.createWorkspace({ name: 'R', path: repo }));
    const old = join(dataDir, 'worktrees', 'agent-1');
    mkdirSync(join(dataDir, 'worktrees'), { recursive: true });
    execFileSync('git', ['-C', repo, 'worktree', 'add', '-q', '-b', 'agent/old', old]);
    const svc = new WorkspaceService(db, dataDir);
    expect((await svc.legacyWorktrees())).toEqual([old]);
    await expect(svc.removeLegacyWorktree(repo)).rejects.toThrow();
    (await svc.removeLegacyWorktree(old));
    expect(existsSync(old)).toBe(false);
    expect(execFileSync('git', ['-C', repo, 'worktree', 'list'], { encoding: 'utf8' })).not.toContain('agent-1');
    expect(execFileSync('git', ['-C', repo, 'branch'], { encoding: 'utf8' })).toContain('agent/old');
  });
});

describe('stage 21: task order', () => {
  it('keeps order when cards are dropped between the same two neighbours many times', async () => {
    const db = (await openTestDb());
    const tasks = new TaskStore(db.sql);
    const f = (title: string) => ({ title, description: '', status: 'backlog' as const, assignee: null, priority: 'low' as const, branch: null, conversationId: null });
    (await tasks.create('w', f('first')));
    (await tasks.create('w', f('last')));
    for (let n = 0; n < 80; n++) (await tasks.create('w', f(`mid${n}`), 1));
    const titles = (await tasks.list('w')).map((t) => t.title);
    expect(titles[0]).toBe('first');
    expect(titles.at(-1)).toBe('last');
    expect(titles.slice(1, 4)).toEqual(['mid79', 'mid78', 'mid77']);
    expect(new Set((await tasks.list('w')).map((t) => t.position)).size).toBe(82);
  });
});
