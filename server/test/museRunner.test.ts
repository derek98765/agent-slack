import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { runMuseTurn } from '../src/museRunner.ts';
import type { RunTurnInput } from '../src/runner.ts';

it('passes the selected model to Muse, streams its reply and resumes the session read-only', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'muse-runner-test-'));
  const onEvent = vi.fn();
  const input: RunTurnInput = {
    agent: {
      id: 'muse', name: 'Muse', slug: 'muse', avatar: '', description: '', persona: 'Review this project.',
      language: null, replyLength: 'medium', tone: null, engine: 'muse', model: 'muse-spark-1.3', sandbox: 'read-only',
      networkAccess: false, mindId: null, disallowedTools: [], askPatterns: [], alwaysAllow: [],
      maxBudgetUsd: null, createdAt: '', updatedAt: '',
    },
    cwd, memoryDir: cwd, prompt: 'Summarize the project', sessionId: null, userName: 'Sam', onEvent,
  };
  const event = (payload_type: string, payload: Record<string, unknown>) => ({ stream: { kind: 'session', id: 'session-id' }, payload_type, payload });
  const spawn = vi.fn((_bin: string, args: string[]) => {
    expect(args).toEqual(expect.arrayContaining(['--model', 'muse-spark-1.3', '--disable-write', '--disable-shell']));
    expect(args).not.toContain('--disable-sandbox');
    const prompt = readFileSync(args[args.indexOf('--prompt-file') + 1], 'utf8');
    if (args.includes('--session-id')) expect(prompt).toBe('Continue');
    else expect(prompt).toContain(input.agent.persona);
    async function* lines() {
      yield event('session.run.linked', {});
      yield event('run.output.delta', { text: 'Hello' });
      yield event('run.terminal.completed', { terminal: 'completed', text: 'Hello.' });
    }
    return { lines: lines(), exit: Promise.resolve({ code: 0, stderr: '' }) };
  });
  try {
    const first = await runMuseTurn(input, spawn, '/fixture/muse');
    expect(first).toMatchObject({ text: 'Hello.', sessionId: 'muse:session-id', error: null });
    expect(onEvent).toHaveBeenCalledWith({ type: 'delta', text: 'Hello' });
    expect(onEvent).toHaveBeenCalledWith({ type: 'block', block: { type: 'text', text: 'Hello.' } });
    const second = await runMuseTurn({ ...input, prompt: 'Continue', sessionId: first.sessionId }, spawn, '/fixture/muse');
    expect(second.sessionId).toBe(first.sessionId);
    expect(spawn.mock.calls[1][1]).toEqual(expect.arrayContaining(['--session-id', 'session-id']));
  } finally { rmSync(cwd, { recursive: true, force: true }); }
});
