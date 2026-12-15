import { describe, expect, it } from 'vitest';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { attachmentLine, type Agent } from 'shared';
import type { CliRun } from '../src/cliProcess.ts';
import { geminiAuth, probeGemini } from '../src/engines.ts';
import { geminiArgs, geminiPrompt, runGeminiTurn, type SpawnGemini } from '../src/geminiRunner.ts';
import type { RunnerEvent, RunTurnInput } from '../src/runner.ts';

const FIXTURES = join(import.meta.dirname, 'fixtures', 'gemini');
const fixture = (name: string) => readFileSync(join(FIXTURES, name), 'utf8');
const lines = (name: string) => fixture(name).split('\n').filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>);

const agent: Agent = {
  id: 'm1', name: 'Gem', slug: 'gem', avatar: '', description: '', persona: 'Write tidy code.', language: null, replyLength: 'medium', tone: null,
  engine: 'gemini', model: null, sandbox: 'workspace-write', networkAccess: false, mindId: null,
  disallowedTools: [], askPatterns: [], alwaysAllow: [], maxBudgetUsd: null, createdAt: '', updatedAt: '',
};

function fakeGemini(events: Record<string, unknown>[], exit: { code: number | null; stderr: string; prompt?: string } = { code: 0, stderr: '' }, during?: (i: number) => void) {
  const calls: { args?: string[]; env?: NodeJS.ProcessEnv } = {};
  const spawn: SpawnGemini = (_bin, args, opts): CliRun => {
    calls.args = args; calls.env = opts.env;
    async function* gen() { for (const [i, e] of events.entries()) { during?.(i); yield e; } }
    return { lines: gen(), exit: Promise.resolve(exit) };
  };
  return { spawn, calls };
}

function setup(extra: Partial<RunTurnInput> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'gemini-'));
  const cwd = join(root, 'work'); mkdirSync(cwd);
  const memoryDir = join(root, 'agents', agent.id); mkdirSync(memoryDir, { recursive: true });
  const seen: RunnerEvent[] = [];
  const input: RunTurnInput = { agent, cwd, prompt: 'Fix the bug', sessionId: null, userName: 'derek', memoryDir, onEvent: (e) => seen.push(e), ...extra };
  return { root, cwd, memoryDir, seen, input };
}

const deps = (spawn: SpawnGemini) => ({ spawn, bin: '/fake/gemini' });

describe('runGeminiTurn', () => {
  it('streams text, and reports the session and tokens (text fixture)', async () => {
    const { input, seen, memoryDir } = setup();
    writeFileSync(join(memoryDir, 'MEMORY.md'), 'Prefers tabs.');
    const { spawn, calls } = fakeGemini(lines('text.jsonl'));
    const r = await runGeminiTurn(input, deps(spawn));
    expect(r).toMatchObject({ text: 'hi', error: null, costUsd: null, sessionId: 'gemini:5b0c3f1e-8d2a-4c61-9e77-2f4a1b6c9d10' });
    expect(r.usage).toEqual({ inputTokens: 9120 - 4096, cacheReadTokens: 4096, cacheWriteTokens: 0, outputTokens: 2, contextTokens: 9122 });
    expect(seen.some((e) => e.type === 'delta')).toBe(true);
    // A new session opens with the persona and the notes; it never runs where a terminal prompt could hold it.
    const prompt = calls.args![calls.args!.indexOf('-p') + 1];
    expect(prompt).toContain('Write tidy code.');
    expect(prompt).toContain('Prefers tabs.');
    expect(calls.args).toEqual(expect.arrayContaining(['--output-format', 'stream-json', '--skip-trust', '--approval-mode', 'yolo', '--sandbox']));
    expect(calls.args![calls.args!.indexOf('--include-directories') + 1]).toContain(memoryDir);
    expect(calls.env).toMatchObject({ GEMINI_CLI_TRUST_WORKSPACE: 'true', NO_BROWSER: 'true' });
  });

  it('maps tools to the chat blocks, with a failed command (tools fixture)', async () => {
    const { input, cwd } = setup();
    const r = await runGeminiTurn(input, deps(fakeGemini(lines('tools.jsonl')).spawn));
    const uses = r.blocks.filter((b) => b.type === 'tool_use') as Extract<(typeof r.blocks)[number], { type: 'tool_use' }>[];
    expect(uses.map((u) => u.name)).toEqual(['Edit', 'Bash', 'Bash']);
    expect(uses[0].input).toMatchObject({ file_path: join(cwd, 'a.txt'), old_string: 'hello', new_string: 'goodbye' });
    const results = r.blocks.filter((b) => b.type === 'tool_result') as Extract<(typeof r.blocks)[number], { type: 'tool_result' }>[];
    expect(results.map((b) => b.isError)).toEqual([false, false, true]);
    expect(results[2].content).toMatch(/No such file or directory/);
    expect(r.blocks[0]).toEqual({ type: 'text', text: "I'll make the change and run both commands." });
    expect(r.text).toMatch(/goodbye; the directory does not exist\.$/);
  });

  it('resumes by session id, sending only the new message', async () => {
    const { input } = setup({ sessionId: 'gemini:5b0c3f1e-8d2a-4c61-9e77-2f4a1b6c9d10', prompt: 'And now?' });
    const { spawn, calls } = fakeGemini(lines('text.jsonl'));
    await runGeminiTurn(input, deps(spawn));
    expect(calls.args).toEqual(expect.arrayContaining(['--resume', '5b0c3f1e-8d2a-4c61-9e77-2f4a1b6c9d10', '-p', 'And now?']));
  });

  it('asks for a fresh session when the stored one is gone', async () => {
    const { input } = setup({ sessionId: 'gemini:11111111-2222-3333-4444-555555555555' });
    const r = await runGeminiTurn(input, deps(fakeGemini([], { code: 1, stderr: fixture('missing-session.stderr.txt') }).spawn));
    expect(r.sessionNotFound).toBe(true);
    expect(r.error).toMatch(/Invalid session identifier/);
  });

  it('a Google account without a Code Assist licence says so (no-license fixture)', async () => {
    const r = await runGeminiTurn(setup().input, deps(fakeGemini([], { code: 1, stderr: fixture('no-license.stderr.txt') }).spawn));
    expect(r.error).toMatch(/^Gemini could not sign in: You do not have a valid license of this product/);
  });

  it('reports a failed result, ignoring warnings (error-result fixture)', async () => {
    const r = await runGeminiTurn(setup().input, deps(fakeGemini(lines('error-result.jsonl'), { code: 1, stderr: '' }).spawn));
    expect(r.error).toMatch(/Model gemini-nope/);
    expect(r.sessionNotFound).toBe(false);
  });

  it('Stop keeps the partial reply and ends as stopped', async () => {
    const abort = new AbortController();
    const events = lines('tools.jsonl').slice(0, 5);
    const r = await runGeminiTurn(setup({ signal: abort.signal }).input, deps(fakeGemini(events, { code: null, stderr: '' }, (i) => { if (i === events.length - 1) abort.abort(); }).spawn));
    expect(r.error).toBe('stopped');
    expect(r.text).toBe("I'll make the change and run both commands.");
  });

  it('a real process that stops at the sign-in prompt is killed, and says why (sign-in-prompt fixture)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'gembin-'));
    const bin = join(dir, 'gemini');
    writeFileSync(join(dir, 'prompt.txt'), fixture('sign-in-prompt.stdout.txt'));
    writeFileSync(bin, `#!/bin/sh\ncat "${join(dir, 'prompt.txt')}"\nsleep 60\n`);
    chmodSync(bin, 0o755);
    const started = Date.now();
    const r = await runGeminiTurn(setup().input, { bin });
    expect(Date.now() - started).toBeLessThan(10_000);
    expect(r.error).toMatch(/stopped to ask in the terminal \("Opening authentication page/);
  });

  it('images the user attached are named as @path; read-only is plan mode', () => {
    const { input, root } = setup();
    const png = join(root, 'my shot.png');
    writeFileSync(png, 'x');
    const prompt = geminiPrompt({ ...input, prompt: `Look\n${attachmentLine(png)}` }, true);
    expect(prompt).toBe(`Look\n${attachmentLine(png)}\n\n@${png.replace(/ /g, '\\ ')}`);
    const args = geminiArgs({ ...input, agent: { ...agent, sandbox: 'read-only', model: 'flash' } }, 'hi', null, []);
    expect(args).toEqual(expect.arrayContaining(['--approval-mode', 'plan', '-m', 'flash']));
    expect(args).not.toContain('--sandbox');
    expect(geminiArgs({ ...input, agent: { ...agent, sandbox: 'danger-full-access' } }, 'hi', null, [])).not.toContain('--sandbox');
  });
});

describe('probeGemini', () => {
  const home = (settings: unknown, files: Record<string, string> = {}) => {
    const dir = mkdtempSync(join(tmpdir(), 'gemhome-'));
    if (settings) writeFileSync(join(dir, 'settings.json'), JSON.stringify(settings));
    for (const [f, t] of Object.entries(files)) writeFileSync(join(dir, f), t);
    return dir;
  };
  const fakeBin = () => {
    const dir = mkdtempSync(join(tmpdir(), 'gembin-'));
    const bin = join(dir, 'gemini');
    writeFileSync(bin, '#!/bin/sh\necho 0.61.0\n');
    chmodSync(bin, 0o755);
    return bin;
  };

  it('signed in with a Google login, an API key, or signed out', () => {
    const google = home({ security: { auth: { selectedType: 'oauth-personal' } } }, { 'oauth_creds.json': '{}' });
    expect(probeGemini(fakeBin(), google, {})).toMatchObject({ available: true, version: '0.61.0', authMode: 'oauth-personal', models: expect.arrayContaining([{ id: 'auto', label: expect.any(String) }]) });
    expect(geminiAuth(home({ security: { auth: { selectedType: 'oauth-personal' } } }), {})).toBeNull(); // the login was cleared
    expect(geminiAuth(home(null), { GEMINI_API_KEY: 'k' })).toBe('api-key');
    expect(geminiAuth(home(null, { '.env': 'GEMINI_API_KEY="k"\n' }), {})).toBe('api-key');
    expect(probeGemini(fakeBin(), home(null), {})).toMatchObject({ available: false, reason: expect.stringMatching(/not signed in/) });
    const vertex = home(null, { '.env': 'GOOGLE_GENAI_USE_VERTEXAI=true\nGOOGLE_CLOUD_PROJECT=p\n' });
    expect(probeGemini(fakeBin(), vertex, { GOOGLE_APPLICATION_CREDENTIALS: '/nonexistent/adc.json' })).toMatchObject({ available: false, reason: expect.stringMatching(/gcloud auth application-default login/) });
    expect(geminiAuth(vertex, { GOOGLE_APPLICATION_CREDENTIALS: join(vertex, '.env') })).toBe('vertex-ai');
  });

  it('missing or broken', () => {
    expect(probeGemini(undefined)).toMatchObject({ available: false, reason: expect.stringMatching(/antigravity\.google\/cli\/install\.sh/) });
    expect(probeGemini('/nonexistent/gemini')).toMatchObject({ available: false, reason: expect.stringMatching(/could not run/) });
  });
});
