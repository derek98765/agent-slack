// Measures tokens and cost for a fixed DM scenario with real turns (your login), in a scratch data folder.
// Usage: npx tsx scripts/measure.ts [model]   (default model: haiku). Set SUMMARY_THRESHOLD_TOKENS=40000 to see a summary.
// The agent starts with a ~12 KB MEMORY.md, then gets three messages; the last one needs a fact from its notes.
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { Orchestrator } from '../src/orchestrator.ts';
import { TurnCoordinator } from '../src/turns.ts';
import { prepareMemories } from '../src/memoryIndex.ts';

const model = process.argv[2] ?? 'haiku';
const dataDir = mkdtempSync(join(tmpdir(), 'measure-'));
const db = openDb(join(dataDir, 'app.db'), join(dataDir, 'agents'));
const folder = join(dataDir, 'workspace');
mkdirSync(folder);
const ws = db.createWorkspace({ name: 'Scratch', path: folder });
db.setSetting('selected_workspace_id', ws.id);

const agent = db.createAgent({ name: 'Measure', persona: 'You are a helpful project assistant. Answer briefly.', model } as Parameters<typeof db.createAgent>[0]);
const topics = ['Deploy process', 'Code style', 'Testing', 'People', 'Architecture', 'Open questions', 'Tooling', 'Past incidents'];
const memory = topics.map((t, i) => [
  `## ${t}`,
  ...Array.from({ length: 14 }, (_, n) => `- ${t} note ${n + 1}: ${'detail '.repeat(12).trim()} (${i}.${n}).`),
  ...(t === 'Deploy process' ? ['- Deploys go out on Tuesdays only, after the smoke test passes on staging.'] : []),
].join('\n')).join('\n\n');
writeFileSync(join(dataDir, 'agents', agent.id, 'MEMORY.md'), `# Notes\n\n${memory}\n`);
prepareMemories(db, dataDir);

const dm = db.createConversation({ kind: 'direct', title: agent.name });
db.addMember(dm.id, agent.id);
const bus = new EventBus();
const turns = new TurnCoordinator({ db, bus, dataDir, userName: () => 'Derek' });
const orchestrator = new Orchestrator({ db, bus, turns, userName: 'Derek' });

const say = async (text: string) => {
  const message = db.insertMessage({ conversationId: dm.id, sender: 'user', text });
  orchestrator.handleUserMessage(db.getConversation(dm.id)!, message);
  await orchestrator.whenIdle(dm.id);
  const reply = db.listMessages(dm.id).at(-1);
  console.log(`> ${text}\n< ${reply?.text.replace(/\s+/g, ' ').slice(0, 160)}`);
};

await say('Reply with just: OK');
await say('Reply with just: OK again');
await say('On which weekday do deploys go out? One sentence.');
// With a low SUMMARY_THRESHOLD_TOKENS the last turn crosses it: the agent writes a summary and the next turn starts fresh.
if (process.env.SUMMARY_THRESHOLD_TOKENS) {
  await say('And what has to pass before a deploy? One sentence.');
  console.log('summary:\n' + (db.summaries.get(dm.id)?.text ?? '(none)'));
}

const rows = db.sql.prepare('SELECT kind, input_tokens, cache_read_tokens, cache_write_tokens, output_tokens, context_tokens, cost_usd FROM turn_usage WHERE conversation_id = ? ORDER BY created_at').all(dm.id);
console.table(rows);
const t = db.usage.conversationTotals(dm.id);
const allIn = t.inputTokens + t.cacheReadTokens + t.cacheWriteTokens;
console.log(JSON.stringify({ model, ...t, cacheShare: allIn ? +(t.cacheReadTokens / allIn).toFixed(3) : null }));
console.log(`data: ${dataDir}`);
