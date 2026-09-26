import { serve } from '@hono/node-server';
import { mkdirSync } from 'node:fs';
import type { Server } from 'node:http';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { createApp } from './app.ts';
import { openDb } from './db.ts';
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

const db = openDb(join(DATA_DIR, 'app.db'), join(DATA_DIR, 'agents'));
const migrated = db.migrateLegacyAgents();
if (migrated) console.log(`moved ${migrated} agent(s) from the database into ${join(DATA_DIR, 'agents')}`);
ensureSeed(db);
ensurePm(db);
const splitMemories = prepareMemories(db, DATA_DIR);
if (splitMemories) console.log(`split ${splitMemories} agent MEMORY.md file(s) into an index and topic files (originals kept as MEMORY.backup.md)`);
const defaultWs = db.ensureDefaultWorkspace(join(DATA_DIR, 'workspace'));
if (defaultWs) console.log(`created the Default workspace at ${defaultWs.path}`);
const bus = new EventBus();
const approvals = new ApprovalBroker({ db, bus });
approvals.denyStale();
const profile = new ProfileStore(db, DATA_DIR);
const devServers = new DevServers();
const turns = new TurnCoordinator({
  db, bus, dataDir: DATA_DIR, approvals, userName: () => profile.get().displayName,
  tools: (cwd) => createAgentTools({ cwd, devServers }),
});
turns.recoverOrphanedTurns();
const orchestrator = new Orchestrator({ db, bus, turns, route: routeMessage });
const IMPORT_DIR = resolve(process.env.CLAUDE_AGENTS_DIR ?? join(homedir(), '.claude', 'agents'));
const app = createApp({ db, bus, turns, orchestrator, approvals, dataDir: DATA_DIR, importDir: IMPORT_DIR, profile });

const server = serve({ fetch: app.fetch, port: PORT, hostname: '127.0.0.1' }, (info) => {
  console.log(`server listening on http://localhost:${info.port}  (data: ${DATA_DIR})`);
}) as unknown as Server;
attachWebSocket(server, bus);
// A hand edit to an AGENT.md (or an agent editing its own) shows in every open tab without a reload.
const stopWatchingAgents = db.agents.watch(() => bus.emit({ type: 'agents.changed' }));

const shutdown = () => { stopWatchingAgents(); turns.stopAll(); devServers.stopAll(); void closeBrowser(); db.close(); process.exit(0); };
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
