// Runs one real turn against the Agent SDK using your local claude login. Usage: npm run smoke
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runTurn } from '../src/runner.ts';
import type { Agent } from 'shared';

const dir = mkdtempSync(join(tmpdir(), 'smoke-'));
const agent: Agent = {
  id: 'smoke', name: 'Smoke', slug: 'smoke', avatar: '🧪', description: '', persona: 'Answer in one short sentence.',
  language: null, replyLength: 'medium', tone: null, model: null,
  disallowedTools: [], askPatterns: [], alwaysAllow: [], maxBudgetUsd: 0.5, createdAt: '', updatedAt: '',
};

const r1 = await runTurn({
  agent, cwd: dir, prompt: 'Say hello and remember the codeword "pineapple".', sessionId: null, userName: 'you', memoryDir: dir,
  onEvent: (e) => { if (e.type === 'delta') process.stdout.write(e.text); },
});
console.log('\n--- turn 1', { sessionId: r1.sessionId, cost: r1.costUsd, error: r1.error });

const r2 = await runTurn({
  agent, cwd: dir, prompt: 'What was the codeword?', sessionId: r1.sessionId, userName: 'you', memoryDir: dir,
  onEvent: (e) => { if (e.type === 'delta') process.stdout.write(e.text); },
});
console.log('\n--- turn 2 (resumed)', { sessionId: r2.sessionId, cost: r2.costUsd, error: r2.error });
if (!/pineapple/i.test(r2.text)) { console.error('FAIL: resumed session did not recall the codeword'); process.exit(1); }
console.log('OK: resume works');
