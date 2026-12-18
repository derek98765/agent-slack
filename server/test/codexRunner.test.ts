import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CodexOptions, Input, ThreadEvent, ThreadOptions, TurnOptions } from '@openai/codex-sdk';
import type { Agent } from 'shared';
import { AgentStore } from '../src/agents.ts';
import { cleanCommand, findThreadLog, readLoggedUsage, runCodexTurn, type CreateCodex } from '../src/codexRunner.ts';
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

// Codex's session logs live under CODEX_HOME: point it at an empty folder so no test reads or touches the real ~/.codex.
const codexHome = mkdtempSync(join(tmpdir(), 'codex-home-'));
process.env.CODEX_HOME = codexHome;

const c = (input: number, cached: number, output: number) => ({ input_tokens: input, cached_input_tokens: cached, cache_write_input_tokens: 0, output_tokens: output, reasoning_output_tokens: 0, total_tokens: input + output });
/** One log line like Codex writes: the thread's running total so far, and what the last model call alone used. */
const tokenLine = (total: ReturnType<typeof c>, last: ReturnType<typeof c>) =>
  JSON.stringify({ timestamp: 't', type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: total, last_token_usage: last, model_context_window: 475000 } } });
function writeLog(threadId: string, lines: string[]) {
  const dir = join(codexHome, 'sessions', '2026', '12', '15'); mkdirSync(dir, { recursive: true });
  const file = join(dir, `rollout-2026-12-15T00-00-00-${threadId}.jsonl`);
  writeFileSync(file, lines.join('\n') + '\n');
  return file;
}
const sdkUsage = (total: ReturnType<typeof c>) => ({ type: 'turn.completed', usage: { ...total } }) as ThreadEvent;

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

    // No session log here, so this turn's own tokens are known (new thread) but the context size is not: 0, never a guess.
    expect(r).toMatchObject({ sessionId: 'codex:t-1', costUsd: null, usage: { inputTokens: 100, cacheReadTokens: 0, outputTokens: 20, contextTokens: 0 }, error: null, text: 'Fixed it.' });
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

  it('resolves the latest model family again on resume and excludes hidden models', async () => {
    const file = join(codexHome, 'models_cache.json');
    const model = (slug: string, visibility = 'list') => ({ slug, visibility, supported_reasoning_levels: [{ effort: 'high' }] });
    const setCatalog = (...models: ReturnType<typeof model>[]) => writeFileSync(file, JSON.stringify({ models }));
    const familyAgent = { ...agent, model: 'latest-sol', reasoningEffort: 'ultra' as const };
    const { input } = setup({ agent: familyAgent });
    const deps = fakeCodex([started('t-family')]);
    setCatalog(model('gpt-6.10-sol'), model('gpt-6.2-sol'), model('gpt-7-sol', 'hide'), model('gpt-8-sol-healthcare'));
    await runCodexTurn(input, deps);
    expect(deps.calls.start?.model).toBe('gpt-6.10-sol');
    expect(deps.calls.start?.modelReasoningEffort).toBeUndefined();
    setCatalog(model('gpt-6.11-sol'), model('gpt-6.10-sol'));
    await runCodexTurn({ ...input, sessionId: 'codex:t-family' }, deps);
    expect(deps.calls.resume?.options?.model).toBe('gpt-6.11-sol');

    setCatalog(model('gpt-7-astra'));
    const unavailable = fakeCodex([]);
    expect(await runCodexTurn(input, unavailable)).toMatchObject({ error: expect.stringContaining('Latest Sol') });
    expect(unavailable.calls.codex).toBeUndefined();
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
    const { input } = setup({ agent: { ...agent, model: 'gpt-6.2-sol' } });
    const reply = await runCodexTurn(input, engine);
    expect(reply.estimatedCostUsd).toBeCloseTo(0.0065, 8);
    expect(reply.costUsd).toBeNull();
    const unknown = await runCodexTurn({ ...input, agent: { ...input.agent, model: 'custom-model' } }, engine);
    expect(unknown.estimatedCostUsd).toBeUndefined();
  });

  describe('token usage', () => {
    // Real shape: thread t-q had two turns. Turn 1 made one call; turn 2 made four. The SDK reports the running total.
    const turn1 = c(30183, 7296, 151);
    const turn2Calls = [c(32006, 30080, 126), c(33689, 31872, 54), c(33799, 33664, 66), c(33922, 33664, 88)];
    const sum = (list: ReturnType<typeof c>[]) => list.reduce((a, x) => c(a.input_tokens + x.input_tokens, a.cached_input_tokens + x.cached_input_tokens, a.output_tokens + x.output_tokens), c(0, 0, 0));
    const afterTurn2 = sum([turn1, ...turn2Calls]);

    it('a new thread: this turn is the total, the context is the last model call', async () => {
      const { input } = setup({ agent: { ...agent, model: 'gpt-6.2-sol' } });
      writeLog('t-new', ['{"type":"session_meta"}', tokenLine(c(20000, 5000, 100), c(10000, 5000, 60)), tokenLine(c(30000, 12000, 150), c(10000, 7000, 50))]);
      const r = await runCodexTurn(input, fakeCodex([started('t-new'), sdkUsage(c(30000, 12000, 150))]));
      expect(r.usage).toEqual({ inputTokens: 18000, cacheReadTokens: 12000, cacheWriteTokens: 0, outputTokens: 150, contextTokens: 10050 });
      expect(r.estimatedCostUsd).toBeCloseTo((18000 * 2 + 12000 * 0.1 + 150 * 10) / 1e6, 8);
    });

    it('a resumed thread: usage and cost are only this turn, the context only the last call', async () => {
      const { input } = setup({ agent: { ...agent, model: 'gpt-6.2-sol' }, sessionId: 'codex:t-q' });
      const lines = ['{"type":"session_meta"}', tokenLine(turn1, turn1), ...turn2Calls.map((l, i) => tokenLine(sum([turn1, ...turn2Calls.slice(0, i + 1)]), l))];
      writeLog('t-q', lines.slice(0, 2)); // the log as it was before turn 2...
      const { createCodex } = fakeCodex([sdkUsage(afterTurn2)], {});
      const withLog = (inner: typeof createCodex): typeof createCodex => (o) => {
        const codex = inner(o);
        return { ...codex, resumeThread: (id, opts) => { const t = codex.resumeThread(id, opts); return { runStreamed: async (i, t2) => { writeLog('t-q', lines); return t.runStreamed(i, t2); } }; } }; // ...and after it
      };
      const r = await runCodexTurn(input, { createCodex: withLog(createCodex), logWaitMs: 0 });
      const turn = sum(turn2Calls);
      expect(r.usage).toEqual({ inputTokens: turn.input_tokens - turn.cached_input_tokens, cacheReadTokens: turn.cached_input_tokens, cacheWriteTokens: 0, outputTokens: turn.output_tokens, contextTokens: 33922 + 88 });
      expect(r.usage!.contextTokens).toBeLessThan(100_000);
      expect(r.estimatedCostUsd).toBeCloseTo((r.usage!.inputTokens * 2 + r.usage!.cacheReadTokens * 0.1 + r.usage!.outputTokens * 10) / 1e6, 8);
    });

    it('reads a log Codex has compressed to .jsonl.zst (a week-old chat), and prefers a plain .jsonl of the same thread', async () => {
      const dir = join(codexHome, 'sessions', '2026', '12', '01'); mkdirSync(dir, { recursive: true });
      const name = 'rollout-2026-12-01T00-00-00-t-zst.jsonl.zst'; // made with the zstd command-line tool
      copyFileSync(join(import.meta.dirname, 'fixtures', name), join(dir, name));
      expect(findThreadLog('t-zst')).toBe(join(dir, name));
      expect(readLoggedUsage(join(dir, name))).toEqual({ total: { input: 30000, cached: 12000, cacheWrite: 0, output: 150 }, last: { input: 10000, cached: 7000, cacheWrite: 0, output: 50 } });
      // The first turn back: the log is found, so the context is known (it was 0 with no log).
      const { input } = setup({ agent: { ...agent, model: 'gpt-6.2-sol' }, sessionId: 'codex:t-zst' });
      const r = await runCodexTurn(input, { ...fakeCodex([sdkUsage(c(30000, 12000, 150))]), logWaitMs: 0 });
      expect(r.usage).toMatchObject({ inputTokens: 0, outputTokens: 0, contextTokens: 10050 });
      const plain = join(dir, 'rollout-2026-12-01T00-00-00-t-zst.jsonl'); writeFileSync(plain, '');
      expect(findThreadLog('t-zst')).toBe(plain);
    });

    it('a missing log: no crash, no cost on a resumed turn, and a context of 0 so no summary starts', async () => {
      const resumed = await runCodexTurn(setup({ agent: { ...agent, model: 'gpt-6.2-sol' }, sessionId: 'codex:t-gone' }).input, { ...fakeCodex([sdkUsage(afterTurn2)]), logWaitMs: 0 });
      expect(resumed.error).toBeNull();
      expect(resumed.usage).toEqual({ inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0, contextTokens: 0 });
      expect(resumed.estimatedCostUsd).toBeUndefined();
    });

    it('a log with no readable token_count, or a half-written last line, falls back the same way', async () => {
      writeLog('t-junk', ['{"type":"session_meta"}', '{"payload":{"type":"token_count","info":{"total_token_usage":{"input_tok']);
      const r = await runCodexTurn(setup({ sessionId: 'codex:t-junk' }).input, { ...fakeCodex([sdkUsage(afterTurn2)]), logWaitMs: 0 });
      expect(r.error).toBeNull();
      expect(r.usage).toMatchObject({ inputTokens: 0, contextTokens: 0 });
      // A half-written line after good ones: the good one counts.
      writeLog('t-half', [tokenLine(c(900, 0, 10), c(900, 0, 10)), '{"payload":{"type":"token_count","info":{"total_tok']);
      const fresh = await runCodexTurn(setup().input, { ...fakeCodex([started('t-half'), sdkUsage(c(900, 0, 10))]), logWaitMs: 0 });
      expect(fresh.usage).toMatchObject({ inputTokens: 900, outputTokens: 10, contextTokens: 910 });
    });

    it('a log that has not caught up with the SDK is not trusted', async () => {
      writeLog('t-late', [tokenLine(c(500, 0, 5), c(500, 0, 5))]);
      const r = await runCodexTurn(setup().input, { ...fakeCodex([started('t-late'), sdkUsage(c(900, 0, 10))]), logWaitMs: 0 });
      expect(r.usage).toMatchObject({ inputTokens: 900, outputTokens: 10, contextTokens: 0 });
    });

    it('reads only the end of a big log', async () => {
      const filler = JSON.stringify({ type: 'response_item', payload: { text: 'x'.repeat(1000) } });
      writeLog('t-big', [tokenLine(c(100, 0, 1), c(100, 0, 1)), ...Array.from({ length: 3000 }, () => filler), tokenLine(c(250, 0, 4), c(150, 0, 3)), ...Array.from({ length: 5 }, () => filler)]);
      const r = await runCodexTurn(setup().input, { ...fakeCodex([started('t-big'), sdkUsage(c(250, 0, 4))]), logWaitMs: 0 });
      expect(r.usage).toMatchObject({ contextTokens: 153 });
    });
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
