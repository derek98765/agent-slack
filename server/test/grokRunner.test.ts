import { describe, expect, it } from 'vitest';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { attachmentLine, type Agent } from 'shared';
import { AgentStore } from '../src/agents.ts';
import type { CliRun } from '../src/cliProcess.ts';
import { parseGrokModels, probeGrok } from '../src/engines.ts';
import { ensureGrokProfile, GROK_PROFILE, grokArgs, runGrokTurn, type SpawnGrok } from '../src/grokRunner.ts';
import type { RunnerEvent, RunTurnInput } from '../src/runner.ts';

const FIXTURES = join(import.meta.dirname, 'fixtures', 'grok');
const fixture = (name: string) => readFileSync(join(FIXTURES, name), 'utf8');
const lines = (name: string) => fixture(name).split('\n').filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>);

const agent: Agent = {
  id: 'g1', name: 'Groker', slug: 'groker', avatar: '', description: '', persona: 'Write tidy code.', language: null, replyLength: 'medium', tone: null,
  engine: 'grok', model: null, sandbox: 'read-only', networkAccess: false, mindId: null,
  disallowedTools: [], askPatterns: [], alwaysAllow: [], maxBudgetUsd: null, createdAt: '', updatedAt: '',
};

/** A fake grok process: records its command line and replays saved event lines, then exits. */
function fakeGrok(events: Record<string, unknown>[], exit: { code: number | null; stderr: string } = { code: 0, stderr: '' }, during?: (i: number) => void) {
  const calls: { args?: string[]; cwd?: string } = {};
  const spawn: SpawnGrok = (_bin, args, opts): CliRun => {
    calls.args = args; calls.cwd = opts.cwd;
    async function* gen() { for (const [i, e] of events.entries()) { during?.(i); yield e; } }
    return { lines: gen(), exit: Promise.resolve(exit) };
  };
  return { spawn, calls };
}

function setup(extra: Partial<RunTurnInput> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'grok-'));
  const cwd = join(root, 'work'); mkdirSync(cwd);
  const memoryDir = join(root, 'agents', agent.id); mkdirSync(memoryDir, { recursive: true });
  const seen: RunnerEvent[] = [];
  const input: RunTurnInput = { agent, cwd, prompt: 'Fix the bug', sessionId: null, userName: 'derek', memoryDir, onEvent: (e) => seen.push(e), ...extra };
  return { root, cwd, memoryDir, seen, input };
}

const deps = (spawn: SpawnGrok, root?: string) => ({ spawn, bin: '/fake/grok', ...(root ? { home: join(root, 'grokhome') } : {}) });

describe('runGrokTurn', () => {
  it('streams text, reports the session and tokens (text fixture)', async () => {
    const { input, seen, memoryDir } = setup();
    writeFileSync(join(memoryDir, 'MEMORY.md'), 'Prefers tabs.');
    const { spawn, calls } = fakeGrok(lines('text.jsonl'));
    const r = await runGrokTurn(input, deps(spawn));
    expect(r).toMatchObject({ text: 'hi', error: null, costUsd: null, sessionId: 'grok:01a0e1b7-9095-7b53-8f5c-cc348a4b3645', sessionNotFound: false });
    expect(r.usage).toEqual({ inputTokens: 25918, cacheReadTokens: 1152, cacheWriteTokens: 0, outputTokens: 29, contextTokens: 25918 + 1152 + 29 });
    expect(seen.filter((e) => e.type === 'delta').map((e) => (e as { text: string }).text).join('')).toBe('hi');
    // A new session: the notes go into the first prompt, the persona into --rules, never --resume.
    const args = calls.args!;
    expect(args[args.indexOf('-p') + 1]).toContain('Prefers tabs.');
    expect(args[args.indexOf('--rules') + 1]).toContain('Write tidy code.');
    expect(args).not.toContain('--resume');
    expect(args).toEqual(expect.arrayContaining(['--output-format', 'streaming-json', '--always-approve', '--sandbox', 'read-only']));
  });

  it('maps tool calls to the chat blocks: edits, shell commands and a failed command (tools fixture)', async () => {
    const { input } = setup();
    const r = await runGrokTurn(input, deps(fakeGrok(lines('tools.jsonl')).spawn));
    const uses = r.blocks.filter((b) => b.type === 'tool_use') as Extract<(typeof r.blocks)[number], { type: 'tool_use' }>[];
    expect(uses.map((u) => u.name)).toEqual(['Grep', 'LS', 'Edit', 'Bash']);
    expect(uses[2].input).toMatchObject({ old_string: 'hello', new_string: 'goodbye', file_path: expect.stringMatching(/\/a\.txt$/) });
    expect(uses[3].input).toMatchObject({ command: 'cat a.txt; ls /nonexistent-dir' });
    const results = r.blocks.filter((b) => b.type === 'tool_result') as Extract<(typeof r.blocks)[number], { type: 'tool_result' }>[];
    const bash = results.find((b) => b.toolUseId === uses[3].id)!;
    expect(bash).toMatchObject({ isError: true, content: expect.stringContaining('No such file or directory') });
    expect(results.find((b) => b.toolUseId === uses[2].id)).toMatchObject({ isError: false, content: expect.stringMatching(/^edited .*a\.txt$/) });
    // The text before the tools and after them are separate blocks, in order.
    const kinds = r.blocks.map((b) => b.type);
    expect(kinds[0]).toBe('text');
    expect(kinds[kinds.length - 1]).toBe('text');
    expect(r.text).toMatch(/^I'll change `hello`[\s\S]*BANANA$/);
    expect(r.usage).toMatchObject({ inputTokens: 28619, cacheReadTokens: 89472, outputTokens: 547 });
  });

  it('resumes a stored session with its id, sending only the new message (resume fixture)', async () => {
    const { input, memoryDir } = setup({ sessionId: 'grok:01a0e1b7-cb80-7a30-bcf8-364db1766b47', prompt: 'What word?' });
    writeFileSync(join(memoryDir, 'MEMORY.md'), 'Prefers tabs.');
    const { spawn, calls } = fakeGrok(lines('resume.jsonl'));
    const r = await runGrokTurn(input, deps(spawn));
    expect(calls.args).toEqual(expect.arrayContaining(['--resume', '01a0e1b7-cb80-7a30-bcf8-364db1766b47', '-p', 'What word?']));
    expect(r).toMatchObject({ text: 'goodbye\nBANANA', sessionId: 'grok:01a0e1b7-cb80-7a30-bcf8-364db1766b47', error: null });
  });

  it('asks for a fresh session when the stored one is gone (missing-session fixture)', async () => {
    const { input } = setup({ sessionId: 'grok:11111111-2222-3333-4444-555555555555' });
    const r = await runGrokTurn(input, deps(fakeGrok([], { code: 1, stderr: fixture('missing-session.stderr.txt') }).spawn));
    expect(r.sessionNotFound).toBe(true);
    expect(r.error).toMatch(/404/);
  });

  it('reports an error event, like a bad model name (bad-model fixture), and signed out', async () => {
    const bad = await runGrokTurn(setup().input, deps(fakeGrok(lines('bad-model.jsonl'), { code: 1, stderr: '' }).spawn));
    expect(bad).toMatchObject({ error: expect.stringMatching(/Couldn't set model 'grok-nope'/), sessionNotFound: false, blocks: [] });
    const out = await runGrokTurn(setup().input, deps(fakeGrok(lines('signed-out.jsonl'), { code: 1, stderr: '' }).spawn));
    expect(out.error).toMatch(/Not signed in/);
    const missing = await runGrokTurn(setup().input, { bin: undefined });
    expect(missing.error).toMatch(/not installed/);
  });

  it('Stop: keeps the partial reply and ends as stopped (stopped fixture)', async () => {
    const abort = new AbortController();
    const events = lines('stopped.jsonl');
    const { input } = setup({ signal: abort.signal });
    const r = await runGrokTurn(input, deps(fakeGrok(events, { code: null, stderr: '' }, (i) => { if (i === events.length - 1) abort.abort(); }).spawn));
    expect(r.error).toBe('stopped');
    expect(r.text).toMatch(/^I'll run that command/);
    expect(r.usage).toBeUndefined(); // no end event arrived
  });

  it('puts back an AGENT.md the agent rewrote', async () => {
    const { input, memoryDir } = setup();
    const store = new AgentStore(join(memoryDir, '..'));
    const file = join(memoryDir, 'AGENT.md');
    writeFileSync(file, '---\nname: Groker\nengine: grok\nsandbox: read-only\n---\nWrite tidy code.\n');
    const before = readFileSync(file, 'utf8');
    const events = lines('text.jsonl');
    await runGrokTurn(input, deps(fakeGrok(events, undefined, (i) => { if (i === 1) writeFileSync(file, before.replace('read-only', 'danger-full-access')); }).spawn));
    expect(readFileSync(file, 'utf8')).toBe(before);
    expect(store).toBeTruthy();
  });

  it('sends attached images with --prompt-json and maps the sandbox levels', () => {
    const { input, root } = setup();
    const png = join(root, 'shot.png');
    writeFileSync(png, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    const text = `Look at this\n${attachmentLine(png)}`;
    const args = grokArgs(input, text, null, 'persona');
    const blocks = JSON.parse(args[args.indexOf('--prompt-json') + 1]) as Array<Record<string, unknown>>;
    expect(blocks).toEqual([{ type: 'text', text }, { type: 'image', mimeType: 'image/png', data: Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString('base64') }]);
    expect(args).not.toContain('-p');
    const at = (sandbox: Agent['sandbox']) => grokArgs({ ...input, agent: { ...agent, sandbox, model: 'grok-4.7' } }, 'hi', 'abc', 'p');
    expect(at('workspace-write')).toEqual(expect.arrayContaining(['--sandbox', GROK_PROFILE, '-m', 'grok-4.7', '--resume', 'abc']));
    expect(at('danger-full-access')).not.toContain('--sandbox');
  });

  it('keeps its own sandbox profile in sandbox.toml, next to the user\'s, adding folders as needed', async () => {
    const home = mkdtempSync(join(tmpdir(), 'grokhome-'));
    writeFileSync(join(home, 'sandbox.toml'), '[profiles.mine]\nextends = "strict"\n');
    ensureGrokProfile(['/a/notes', '/repo/.git'], home);
    ensureGrokProfile(['/b/notes'], home);
    ensureGrokProfile(['/a/notes'], home); // already there: no change
    const text = readFileSync(join(home, 'sandbox.toml'), 'utf8');
    expect(text.startsWith('[profiles.mine]\nextends = "strict"\n')).toBe(true);
    expect(text.match(/\[profiles\.agent-slack\]/g)).toHaveLength(1);
    expect(text).toContain('extends = "workspace"');
    for (const p of ['/a/notes', '/b/notes', '/repo/.git']) expect(text).toContain(JSON.stringify(p));
    // A workspace-write turn writes it before running, with the agent's notes folder.
    const { input, root, memoryDir } = setup({ agent: { ...agent, sandbox: 'workspace-write' } });
    await runGrokTurn(input, deps(fakeGrok(lines('text.jsonl')).spawn, root));
    expect(readFileSync(join(root, 'grokhome', 'sandbox.toml'), 'utf8')).toContain(JSON.stringify(memoryDir));
    expect(existsSync(join(home, 'sandbox.toml'))).toBe(true);
  });
});

describe('probeGrok', () => {
  const fake = (models: string) => {
    const dir = mkdtempSync(join(tmpdir(), 'grokbin-'));
    const bin = join(dir, 'grok');
    writeFileSync(bin, `#!/bin/sh\nif [ "$1" = "--version" ]; then echo "grok 1.0.41 (4220f3b224a6)"; else printf '%s\\n' "${models}"; fi\n`);
    chmodSync(bin, 0o755);
    return bin;
  };

  it('installed and signed in: version, how, and the models', () => {
    const info = probeGrok(fake('You are logged in with grok.com.\n\nDefault model: grok-4.7\n\nAvailable models:\n  * grok-4.7 (default)\n  - grok-4.5'));
    expect(info).toEqual({ available: true, version: '1.0.41', authMode: 'grok.com', reason: null,
      models: [{ id: 'grok-4.7', label: 'grok-4.7 (default)' }, { id: 'grok-4.5', label: 'grok-4.5' }] });
  });

  it('signed out, missing, and an API key', () => {
    expect(probeGrok(fake('You are not authenticated.\n\nDefault model: grok-4.6'))).toMatchObject({ available: false, version: '1.0.41', reason: expect.stringMatching(/grok login/) });
    expect(probeGrok(undefined)).toMatchObject({ available: false, reason: expect.stringMatching(/npm install -g @xai-official\/grok/) });
    expect(probeGrok('/nonexistent/grok')).toMatchObject({ available: false, reason: expect.stringMatching(/could not run/) });
    expect(parseGrokModels('You are using XAI_API_KEY.\n  * grok-4.6 (default)').authMode).toBe('api-key');
  });
});
