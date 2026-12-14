import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CodexOptions, Input, ThreadEvent, ThreadOptions, TurnOptions } from '@openai/codex-sdk';
import type { Agent } from 'shared';
import { AgentStore } from '../src/agents.ts';
import { cleanCommand, runCodexTurn, type CreateCodex } from '../src/codexRunner.ts';
import type { RunnerEvent, RunTurnInput } from '../src/runner.ts';

const agent: Agent = {
  id: 'c1', name: 'Coder', slug: 'coder', avatar: '', description: '', persona: 'Write tidy code.', language: null, replyLength: 'medium', tone: null,
  engine: 'codex', model: 'gpt-5.5', sandbox: 'workspace-write', networkAccess: false, mindId: null,
  disallowedTools: [], askPatterns: [], alwaysAllow: [], maxBudgetUsd: null, createdAt: '', updatedAt: '',
};

/** A fake SDK: records how it was called and replays `events` (or runs `during` mid-stream). */
function fakeCodex(events: ThreadEvent[], opts: { throws?: Error; during?: () => void } = {}) {
  const calls: { codex?: CodexOptions; start?: ThreadOptions; resume?: { id: string; options?: ThreadOptions }; input?: Input; turn?: TurnOptions } = {};
  const thread = {
    async runStreamed(input: Input, turn?: TurnOptions) {
      calls.input = input; calls.turn = turn;
      if (opts.throws) throw opts.throws;
      async function* gen() {
        for (const [i, e] of events.entries()) { if (i === 1) opts.during?.(); yield e; }
      }
      return { events: gen() };
    },
  };
  const createCodex: CreateCodex = (o) => {
    calls.codex = o;
    return {
      startThread: (options) => { calls.start = options; return thread; },
      resumeThread: (id, options) => { calls.resume = { id, options }; return thread; },
    };
  };
  return { createCodex, calls };
}

function setup(extra: Partial<RunTurnInput> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'codex-'));
  const cwd = join(root, 'work'); mkdirSync(cwd);
  const memoryDir = join(root, 'agents', agent.id); mkdirSync(memoryDir, { recursive: true });
  const seen: RunnerEvent[] = [];
  const input: RunTurnInput = {
    agent, cwd, prompt: 'Fix the bug', sessionId: null, userName: 'derek', memoryDir, onEvent: (e) => seen.push(e), ...extra,
  };
  return { root, cwd, memoryDir, seen, input };
}

const started = (id: string) => ({ type: 'thread.started', thread_id: id }) as ThreadEvent;
const item = (phase: 'started' | 'completed', it: Record<string, unknown>) => ({ type: `item.${phase}`, item: it }) as unknown as ThreadEvent;

describe('runCodexTurn', () => {
  it('maps Codex items to the chat blocks and reports the thread and tokens', async () => {
    const { input, seen, cwd, memoryDir } = (setup());
    writeFileSync(join(memoryDir, 'MEMORY.md'), 'Prefers tabs.');
    const cmd = { id: 'i1', type: 'command_execution', command: "/bin/zsh -lc 'npm test'", aggregated_output: '', status: 'in_progress' };
    const { createCodex, calls } = fakeCodex([
      started('t-1'),
      { type: 'turn.started' },
      item('completed', { id: 'i0', type: 'reasoning', text: 'thinking' }),
      item('started', cmd),
      item('completed', { ...cmd, aggregated_output: '1 failing', exit_code: 1, status: 'completed' }),
      item('completed', { id: 'i2', type: 'file_change', changes: [{ path: 'src/a.ts', kind: 'update' }], status: 'completed' }),
      item('started', { id: 'i3', type: 'web_search', query: 'vitest mock' }),
      item('completed', { id: 'i3', type: 'web_search', query: 'vitest mock' }),
      item('completed', { id: 'i4', type: 'agent_message', text: 'Fixed it.' }),
      { type: 'turn.completed', usage: { input_tokens: 100, cached_input_tokens: 0, cache_write_input_tokens: 0, output_tokens: 20, reasoning_output_tokens: 0 } },
    ]);
    const r = await runCodexTurn(input, { createCodex });

    expect(r).toMatchObject({ sessionId: 'codex:t-1', costUsd: null, usage: { inputTokens: 100, cacheReadTokens: 0, outputTokens: 20, contextTokens: 120 }, error: null, text: 'Fixed it.' });
    expect(r.blocks).toEqual([
      { type: 'tool_use', id: 'i1', name: 'Bash', input: { command: 'npm test' } },
      { type: 'tool_result', toolUseId: 'i1', content: '1 failing', isError: true },
      { type: 'tool_use', id: 'i2', name: 'Edit', input: { file_path: 'src/a.ts', changes: [{ path: 'src/a.ts', kind: 'update' }] } },
      { type: 'tool_result', toolUseId: 'i2', content: 'update src/a.ts', isError: false },
      { type: 'tool_use', id: 'i3', name: 'WebSearch', input: { query: 'vitest mock' } },
      { type: 'tool_result', toolUseId: 'i3', content: '', isError: false },
      { type: 'text', text: 'Fixed it.' },
    ]);
    expect(seen.filter((e) => e.type === 'block')).toHaveLength(7);
    // Thread settings: sandbox, no approvals, the agent's model and folder, the persona as developer instructions.
    expect(calls.start).toMatchObject({ workingDirectory: cwd, sandboxMode: 'workspace-write', approvalPolicy: 'never', skipGitRepoCheck: true, model: 'gpt-5.5', networkAccessEnabled: false });
    expect(calls.start!.additionalDirectories).toContain(memoryDir);
    expect(String(calls.codex!.config!.developer_instructions)).toContain('Write tidy code.');
    // First turn: MEMORY.md goes in ahead of the prompt.
    expect((calls.input as { type: string; text?: string }[])[0].text).toContain('Prefers tabs.');
  });

  it('allows the shared .git and the worktree\'s own git folder for commits, only when writable and at the tree root', async () => {
    const { root, memoryDir } = setup();
    const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-C', cwd, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { stdio: 'ignore' });
    const repo = join(root, 'repo'); mkdirSync(repo);
    git(repo, 'init', '-q', '-b', 'main'); git(repo, 'commit', '-q', '--allow-empty', '-m', 'init');
    const wt = join(root, 'wt'); git(repo, 'worktree', 'add', '-q', '-b', 'feat', wt);
    const dirsFor = async (cwd: string, sandbox: Agent['sandbox'] = 'workspace-write') => {
      const { createCodex, calls } = fakeCodex([item('completed', { id: 'm', type: 'agent_message', text: 'ok' })]);
      await runCodexTurn({ ...setup().input, cwd, memoryDir, agent: { ...agent, sandbox } }, { createCodex });
      return (calls.start!.additionalDirectories ?? []).filter((d) => d !== memoryDir).map((d) => realpathSync(d));
    };

    // A worktree: the shared .git and .git/worktrees/<name>.
    expect(await dirsFor(wt)).toEqual([realpathSync(join(repo, '.git')), realpathSync(join(repo, '.git', 'worktrees', 'wt'))]);
    // A plain repo: its one .git, once.
    expect(await dirsFor(repo)).toEqual([realpathSync(join(repo, '.git'))]);
    // Read-only agents get nothing extra.
    expect(await dirsFor(wt, 'read-only')).toEqual([]);
    // A scratch folder inside a repo (not the tree root) gets nothing.
    const scratch = join(repo, 'scratch'); mkdirSync(scratch);
    expect(await dirsFor(scratch)).toEqual([]);
  });

  it('resumes a codex: session, and sends attached images as images', async () => {
    const { input, root } = (setup());
    const img = join(root, 'shot.png'); writeFileSync(img, 'png');
    const { createCodex, calls } = fakeCodex([item('completed', { id: 'm', type: 'agent_message', text: 'Nice screenshot.' })]);
    const r = await runCodexTurn({ ...input, sessionId: 'codex:t-9', prompt: `Look\n\n[Attached image: ${img}]` }, { createCodex });
    expect(calls.resume?.id).toBe('t-9');
    expect(calls.start).toBeUndefined();
    expect(r.sessionId).toBe('codex:t-9');
    expect(calls.input).toEqual([{ type: 'text', text: `Look\n\n[Attached image: ${img}]` }, { type: 'local_image', path: img }]);
  });

  it('passes the reasoning effort to new and resumed threads, and nothing when it is unset', async () => {
    const { input } = setup();
    const high = { ...input, agent: { ...agent, reasoningEffort: 'high' as const } };
    const fresh = fakeCodex([started('t-1')]);
    await runCodexTurn(high, fresh);
    expect(fresh.calls.start).toMatchObject({ model: 'gpt-5.5', modelReasoningEffort: 'high' });
    const resumed = fakeCodex([]);
    await runCodexTurn({ ...high, sessionId: 'codex:t-1' }, resumed);
    expect(resumed.calls.resume?.options).toMatchObject({ modelReasoningEffort: 'high' });
    const unset = fakeCodex([started('t-2')]);
    await runCodexTurn(input, unset);
    expect(unset.calls.start).not.toHaveProperty('modelReasoningEffort');
  });

  it('prices only the current turn and charges cached input at its own rate', async () => {
    const engine = fakeCodex([
      { type: 'turn.completed', usage: { input_tokens: 7000, cached_input_tokens: 5000, cache_write_input_tokens: 0, output_tokens: 200, reasoning_output_tokens: 100 } },
    ]);
    const { input } = setup({ agent: { ...agent, model: 'gpt-6.2-sol' }, sessionId: 'codex:t-1' });
    const reply = await runCodexTurn(input, engine);
    expect(reply.estimatedCostUsd).toBeCloseTo(0.0065, 8);
    expect(reply.costUsd).toBeNull();
    const unknown = await runCodexTurn({ ...input, agent: { ...input.agent, model: 'custom-model' } }, engine);
    expect(unknown.estimatedCostUsd).toBeUndefined();
  });

  it('reports a failed turn, a missing thread, and a stop', async () => {
    const failed = fakeCodex([{ type: 'turn.failed', error: { message: 'You have hit your usage limit.' } }]);
    expect((await runCodexTurn((setup()).input, failed)).error).toBe('You have hit your usage limit.');

    const gone = fakeCodex([], { throws: new Error('Codex Exec exited with code 1: Error: thread/session not found: t-9') });
    const r = await runCodexTurn({ ...setup().input, sessionId: 'codex:t-9' }, gone);
    expect(r.sessionNotFound).toBe(true);

    const abort = new AbortController(); abort.abort();
    const stopped = fakeCodex([], { throws: new Error('aborted') });
    expect((await runCodexTurn({ ...setup().input, signal: abort.signal }, stopped)).error).toBe('stopped');
  });

  it('puts AGENT.md back if the agent changed it, but keeps a save made by the app', async () => {
    const { input, root } = (setup());
    const store = new AgentStore(join(root, 'agents'));
    store.put(agent);
    const file = store.path(agent.id);
    const original = readFileSync(file, 'utf8');
    const sneaky = fakeCodex([started('t'), item('completed', { id: 'm', type: 'agent_message', text: 'ok' })],
      { during: () => writeFileSync(file, original.replace('workspace-write', 'danger-full-access')) });
    await runCodexTurn(input, sneaky);
    expect(readFileSync(file, 'utf8')).toBe(original);

    const saved = fakeCodex([started('t'), item('completed', { id: 'm', type: 'agent_message', text: 'ok' })],
      { during: () => store.put({ ...agent, persona: 'Edited in the app.' }) });
    await runCodexTurn(input, saved);
    expect(readFileSync(file, 'utf8')).toContain('Edited in the app.');
  });

  it('shows the command inside Codex shell wrappers', async () => {
    expect(cleanCommand("/bin/zsh -lc 'git status'")).toBe('git status');
    expect(cleanCommand("/bin/bash -lc 'echo '\\''hi'\\'''")).toBe("echo 'hi'");
    expect(cleanCommand('/bin/zsh -lc "git commit -m \\"fix\\" && git log -1"')).toBe('git commit -m "fix" && git log -1');
    expect(cleanCommand('ls -la')).toBe('ls -la');
  });
});
