// Runs two real turns (the second resumed) using your local login. Usage: npm run smoke  (Claude)  or  npm run smoke -- codex
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runCodexTurn } from '../src/codexRunner.ts';
import { runTurn } from '../src/runner.ts';
import type { Agent } from 'shared';

const engine = process.argv.includes('codex') ? 'codex' : 'claude';
const run = engine === 'codex' ? runCodexTurn : runTurn;
const dir = mkdtempSync(join(tmpdir(), 'smoke-'));
const base: Agent = {
  id: 'smoke', name: 'Smoke', slug: 'smoke', avatar: '🧪', description: '', persona: 'Answer in one short sentence.',
  language: null, replyLength: 'medium', tone: null, engine: 'claude', model: null, sandbox: 'workspace-write', networkAccess: false, mindId: null,
  disallowedTools: [], askPatterns: [], alwaysAllow: [], maxBudgetUsd: 0.5, createdAt: '', updatedAt: '',
};
const agent: Agent = { ...base, engine };
// Codex sends whole messages (no deltas), so print blocks as they land.
const show = (e: Parameters<Parameters<typeof runTurn>[0]['onEvent']>[0]) => {
  if (e.type === 'delta') process.stdout.write(e.text);
  else if (engine === 'codex' && e.block.type === 'text') process.stdout.write(e.block.text);
};

const r1 = await run({
  agent, cwd: dir, prompt: 'Say hello and remember the codeword "pineapple".', sessionId: null, userName: 'you', memoryDir: dir,
  onEvent: show,
});
console.log('\n--- turn 1', { sessionId: r1.sessionId, cost: r1.costUsd, error: r1.error });

const r2 = await run({
  agent, cwd: dir, prompt: 'What was the codeword?', sessionId: r1.sessionId, userName: 'you', memoryDir: dir,
  onEvent: show,
});
console.log('\n--- turn 2 (resumed)', { sessionId: r2.sessionId, cost: r2.costUsd, error: r2.error });
if (!/pineapple/i.test(r2.text)) { console.error('FAIL: resumed session did not recall the codeword'); process.exit(1); }
console.log('OK: resume works');
