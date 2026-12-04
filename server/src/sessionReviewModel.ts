import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { query } from '@anthropic-ai/claude-agent-sdk';
import type { Agent } from 'shared';
import { codexBinary } from './codexRunner.ts';

const REVIEW_TIMEOUT_MS = 120_000;
const OUTPUT_LIMIT = 2_000_000;

async function reviewWithClaude(agent: Agent, prompt: string, cwd: string, abortController: AbortController): Promise<string> {
  for await (const message of query({
    prompt,
    options: {
      cwd, abortController, model: agent.model ?? 'sonnet', tools: [], settingSources: [], strictMcpConfig: true,
      persistSession: false, maxTurns: 2, permissionMode: 'plan',
      settings: { autoMemoryEnabled: false },
      canUseTool: async () => ({ behavior: 'deny', message: 'This review has no tools.' }),
    },
  })) {
    if (message.type !== 'result') continue;
    if (message.subtype === 'success' && !message.is_error) return message.result;
    throw new Error('Claude could not complete the session review.');
  }
  throw new Error('Claude did not return a session review.');
}

async function reviewWithCodex(agent: Agent, prompt: string, cwd: string, signal: AbortSignal): Promise<string> {
  const binary = codexBinary();
  if (!binary) throw new Error('Install Codex to review this session.');
  const child = spawn(binary, [
    'exec', '--sandbox', 'read-only', '--ignore-user-config', '--ignore-rules', '--ephemeral', '--skip-git-repo-check', '--json',
    '--disable', 'shell_tool', '--disable', 'unified_exec', '--disable', 'multi_agent', '--disable', 'multi_agent_v2',
    '-c', 'web_search="disabled"', '-c', 'approval_policy="never"',
    '--model', agent.model ?? 'gpt-6.2-sol', '--', '-',
  ], { cwd, signal, stdio: ['pipe', 'pipe', 'ignore'] });
  let stdout = '';
  return new Promise((resolve, reject) => {
    child.once('error', reject);
    child.stdin.on('error', reject);
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      stdout += chunk;
      if (stdout.length > OUTPUT_LIMIT) {
        child.kill();
        reject(new Error('Codex returned too much output for a session review.'));
      }
    });
    child.once('close', (code) => {
      if (code !== 0) { reject(new Error('Codex could not complete the session review.')); return; }
      let answer = '';
      for (const line of stdout.split('\n')) {
        try {
          const event = JSON.parse(line);
          if (event.type === 'item.completed' && event.item?.type === 'agent_message') answer = event.item.text;
        } catch { /* non-JSON lines are diagnostics */ }
      }
      if (typeof answer === 'string' && answer.trim()) resolve(answer);
      else reject(new Error('Codex did not return a session review.'));
    });
    child.stdin.end(prompt);
  });
}

/** Separate, tool-free provider request. The Chief's working conversations and cwd are untouched. */
export async function runSessionReviewModel(agent: Agent, prompt: string): Promise<string> {
  const cwd = mkdtempSync(join(tmpdir(), 'agent-slack-session-review-'));
  const abort = new AbortController();
  const timeout = setTimeout(() => abort.abort(), REVIEW_TIMEOUT_MS);
  timeout.unref();
  try {
    if (agent.engine === 'codex') return await reviewWithCodex(agent, prompt, cwd, abort.signal);
    if (agent.engine === 'claude') return await reviewWithClaude(agent, prompt, cwd, abort);
    throw new Error('This Chief of Staff provider cannot review sessions.');
  } finally {
    clearTimeout(timeout);
    rmSync(cwd, { recursive: true, force: true });
  }
}
