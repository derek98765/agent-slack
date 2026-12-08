import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { ENGINES, splitAttachments, type MessageBlock } from 'shared';
import { cliBinary, guardAgentFile, runCli } from './cliProcess.ts';
import { memoryPath, readMemory } from './memory.ts';
import { readTeamIndex } from './memoryIndex.ts';
import { buildFirstTurnPrompt, buildPersonaAppend } from './prompt.ts';
import type { RunTurnInput, RunTurnResult } from './runner.ts';

const PREFIX = ENGINES.muse.sessionPrefix;

export function museBinary(): string | undefined {
  const bin = cliBinary('muse', 'MUSE_BIN');
  if (bin || process.platform === 'win32') return bin;
  // The official installer may have updated the shell's PATH after the app was started.
  const installed = join(homedir(), '.local', 'bin', 'muse');
  return existsSync(installed) ? installed : undefined;
}

export function museArgs(input: RunTurnInput, promptFile: string, resumeId: string | null): string[] {
  const { agent } = input;
  const readOnly = input.noTools || input.policy?.readOnly || input.policy?.projectReadOnly || agent.sandbox === 'read-only';
  const permissions = readOnly ? ['--disable-write', '--disable-shell', '--disable-web-tools', '--approval-mode', 'untrusted', '--approval-judge', 'off']
    : agent.sandbox === 'danger-full-access' ? ['--disable-sandbox', '--disable-approval']
    : ['--disable-approval', '--sandbox-network', 'restricted'];
  return [
    'exec', '--json', '--provider', 'meta', '--worktree', 'off', '--contributor-mode', 'off', '--disable-request-user-input', ...permissions,
    ...(input.noTools ? ['--preset', 'empty'] : []),
    ...(agent.model ? ['--model', agent.model] : []),
    ...(resumeId ? ['--session-id', resumeId] : []),
    ...splitAttachments(input.prompt).images.filter((path) => existsSync(path)).flatMap((path) => ['--image', path]),
    '--prompt-file', promptFile,
  ];
}

export async function runMuseTurn(input: RunTurnInput, spawn = runCli, bin = museBinary()): Promise<RunTurnResult> {
  const { agent } = input;
  const resumeId = input.sessionId?.startsWith(PREFIX) ? input.sessionId.slice(PREFIX.length) : null;
  if (!bin) return { text: '', blocks: [], sessionId: input.sessionId, costUsd: null, error: 'Muse Code is not installed. Install it from https://dev.meta.ai/docs/muse-code or set MUSE_BIN.' };

  const parts = splitAttachments(input.prompt);
  let prompt = parts.text;
  if (!resumeId) {
    const body = buildFirstTurnPrompt(readMemory(input.memoryDir) || null, prompt, readTeamIndex(input.team));
    const persona = buildPersonaAppend(agent, memoryPath(input.memoryDir), input.userName, input.team, input.agentDir, input.projectFiles);
    prompt = `<instructions from the app>\n${persona}\n</instructions>\n\n${body}`;
  }
  const restoreAgentFile = guardAgentFile(input.agentDir ?? input.memoryDir, `${agent.name} (Muse)`);
  const folder = mkdtempSync(join(tmpdir(), 'agent-slack-muse-turn-'));
  let session = resumeId;
  let streamed = '';
  let finalText: string | undefined;
  let error: string | null = null;

  try {
    const promptFile = join(folder, 'prompt.txt');
    writeFileSync(promptFile, prompt, { mode: 0o600 });
    const run = spawn(bin, museArgs(input, promptFile, resumeId), { cwd: input.cwd, env: { MUSE_NO_AUTO_UPDATE: '1' }, signal: input.signal });
    for await (const event of run.lines) {
      const stream = event.stream as { kind?: string; id?: string } | undefined;
      if (stream?.kind !== 'session' || typeof stream.id !== 'string') continue;
      if (event.payload_type === 'session.run.linked') session ??= stream.id;
      if (stream.id !== session) continue;
      const data = event.payload as { text?: string; reason?: string; terminal?: string } | undefined;
      if (event.payload_type === 'run.output.delta' && typeof data?.text === 'string') {
        streamed += data.text;
        input.onEvent({ type: 'delta', text: data.text });
      } else if (typeof event.payload_type === 'string' && event.payload_type.startsWith('run.terminal.')) {
        finalText = typeof data?.text === 'string' ? data.text : undefined;
        if (data?.terminal !== 'completed') error = data?.reason || 'Muse Code did not complete the reply.';
      }
    }
    const exit = await run.exit;
    if (exit.code !== 0 && !error) {
      const details = exit.stderr.split('\n').map((line) => line.trim()).filter(Boolean);
      error = details.find((line) => /missing meta credentials|session.*(?:not found|does not exist)|workspace mismatch/i.test(line))
        ?? details.at(-1) ?? `Muse Code exited with code ${exit.code}.`;
    }
  } catch (err) {
    error = err instanceof Error ? err.message : String(err);
  } finally {
    rmSync(folder, { recursive: true, force: true });
    restoreAgentFile();
  }

  if (input.signal?.aborted) error = 'stopped';
  else if (!error && finalText === undefined && !streamed.trim()) error = 'Muse Code returned no reply.';
  const text = (finalText || streamed).trim();
  const blocks: MessageBlock[] = text ? [{ type: 'text', text }] : [];
  for (const block of blocks) input.onEvent({ type: 'block', block });
  const sessionNotFound = !!resumeId && !text && /(?:session|transcript).*(?:not found|does not exist)|no (?:such )?session|workspace mismatch/i.test(error ?? '');
  return { text, blocks, sessionId: session ? `${PREFIX}${session}` : null, costUsd: null, error, sessionNotFound };
}
