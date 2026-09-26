import { serve } from '@hono/node-server';
import { existsSync, mkdirSync } from 'node:fs';
import type { Server } from 'node:http';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { createApp } from './app.ts';
import { openDb } from './db.ts';
import { importSqlite, isEmpty, retireSqlite } from './importSqlite.ts';
import { EventBus } from './events.ts';
import { Orchestrator } from './orchestrator.ts';
import { routeMessage } from './router.ts';
import { ApprovalBroker } from './permissions.ts';
import { ProfileStore } from './profile.ts';
import { ensurePm, ensureSeed } from './seed.ts';
import { prepareMemories } from './memoryIndex.ts';
import { TurnCoordinator } from './turns.ts';
import { attachWebSocket } from './ws.ts';
import { closeBrowser, createAgentTools } from './browserTool.ts';
import { DevServers } from './devServers.ts';

const PORT = Number(process.env.PORT ?? 3001);
const DATA_DIR = resolve(process.env.DATA_DIR ?? join(import.meta.dirname, '..', '..', 'data'));
mkdirSync(DATA_DIR, { recursive: true });

const db = await openDb(join(DATA_DIR, 'pg'), join(DATA_DIR, 'agents'));
// First start on Postgres: bring over the SQLite database the app used before (stage 26), once.
const SQLITE_PATH = join(DATA_DIR, 'app.db');
if (existsSync(SQLITE_PATH) && await isEmpty(db.sql)) {
  const { tables, agentsMoved } = await importSqlite(db.sql, SQLITE_PATH, db.agents);
  console.log(`imported the old SQLite database: ${Object.entries(tables).map(([t, n]) => `${n} ${t}`).join(', ')}`);
  if (agentsMoved) console.log(`moved ${agentsMoved} agent(s) from the database into ${join(DATA_DIR, 'agents')}`);
  console.log(`the old file is kept as ${retireSqlite(SQLITE_PATH)}`);
}
await ensureSeed(db);
await ensurePm(db);
const splitMemories = prepareMemories(db, DATA_DIR);
if (splitMemories) console.log(`split ${splitMemories} agent MEMORY.md file(s) into an index and topic files (originals kept as MEMORY.backup.md)`);
const defaultWs = await db.ensureDefaultWorkspace(join(DATA_DIR, 'workspace'));
if (defaultWs) console.log(`created the Default workspace at ${defaultWs.path}`);
const bus = new EventBus();
const approvals = new ApprovalBroker({ db, bus });
await approvals.denyStale();
const profile = await new ProfileStore(db, DATA_DIR).load();
const devServers = new DevServers();
const turns = new TurnCoordinator({
  db, bus, dataDir: DATA_DIR, approvals, userName: () => profile.get().displayName,
  tools: (cwd) => createAgentTools({ cwd, devServers }),
});
await turns.recoverOrphanedTurns();
const orchestrator = new Orchestrator({ db, bus, turns, route: routeMessage });
const IMPORT_DIR = resolve(process.env.CLAUDE_AGENTS_DIR ?? join(homedir(), '.claude', 'agents'));
const app = createApp({ db, bus, turns, orchestrator, approvals, dataDir: DATA_DIR, importDir: IMPORT_DIR, profile });

const server = serve({ fetch: app.fetch, port: PORT, hostname: '127.0.0.1' }, (info) => {
  console.log(`server listening on http://localhost:${info.port}  (data: ${DATA_DIR})`);
}) as unknown as Server;
attachWebSocket(server, bus);
// A hand edit to an AGENT.md (or an agent editing its own) shows in every open tab without a reload.
const stopWatchingAgents = db.agents.watch(() => bus.emit({ type: 'agents.changed' }));

const shutdown = () => { stopWatchingAgents(); turns.stopAll(); devServers.stopAll(); void closeBrowser(); void db.close().finally(() => process.exit(0)); };
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
