import { APP_ENV } from './env.ts';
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
import { ApprovalBroker } from './permissions.ts';
import { QuestionBroker } from './questions.ts';
import { ProfileStore } from './profile.ts';
import { ensureSeed } from './seed.ts';
import { needsFirstRun } from './firstRun.ts';
import { ensureAdmin, ensureWorkCards } from './admin.ts';
import { ensureMainChannels } from './channels.ts';
import { keepDeleted } from './hqChannels.ts';
import { convertFolderOverrides } from './dmProject.ts';
import { prepareMemories } from './memoryIndex.ts';
import { TurnCoordinator } from './turns.ts';
import { attachWebSocket } from './ws.ts';
import { closeBrowser, createAgentTools } from './browserTool.ts';
import { createAppTools } from './appTool.ts';
import { DevServers } from './devServers.ts';
import { Previews } from './previews.ts';
import { loadMachine } from './machine.ts';
import { DatabaseUnreachable } from './pg.ts';
import { DataSync, isSyncSetUp } from './sync.ts';
import { EngineSwitcher } from './engineSwitch.ts';

const PORT = Number(process.env.PORT ?? 3001);
const DATA_DIR = resolve(process.env.DATA_DIR ?? join(import.meta.dirname, '..', '..', 'data'));
mkdirSync(DATA_DIR, { recursive: true });

const machine = loadMachine(DATA_DIR);
// Until the data is in Supabase, two laptops share it through a `data` git branch (sync.ts), when set up.
const sync = !process.env.DATABASE_URL && process.env.DATA_SYNC !== 'off' && isSyncSetUp(DATA_DIR) ? new DataSync({ dataDir: DATA_DIR, machine }) : null;
const db = await openDb(join(DATA_DIR, 'pg'), join(DATA_DIR, 'agents'), machine.id, async (sql) => {
  if (!sync) return;
  sync.attach(sql);
  await sync.commitLocal(); // what changed here since the last sync, at the schema it was made in
}).catch((e: unknown) => {
  if (!(e instanceof DatabaseUnreachable)) throw e;
  console.error(`\n${e.message}\n`);
  process.exit(1);
});
const bus = new EventBus();
const profile = new ProfileStore(db, DATA_DIR);
if (sync) {
  sync.configure({
    bus,
    isIdle: () => !turns.anyBusy() && !orchestrator.anyActive() && !db.switching.size,
    onLoaded: async () => {
      await profile.load(); await ensureAdmin(db); await ensureMainChannels(db); await convertFolderOverrides(db, bus);
      // Only channels the user already confirmed deleting on this laptop: the other one's data must not bring them back.
      const gone = await keepDeleted({ db, dataDir: DATA_DIR });
      if (gone.length) console.log(`kept ${gone.length} deleted channel(s) deleted: ${gone.join(', ')}`);
      bus.emit({ type: 'data.reloaded' });
    },
  });
  await sync.start();
  console.log(`data sync: ${sync.get().state}${sync.get().message ? ` (${sync.get().message})` : ''}`);
}
// First start on Postgres: bring over the SQLite database the app used before (stage 26), once.
const SQLITE_PATH = join(DATA_DIR, 'app.db');
const importsSqlite = existsSync(SQLITE_PATH) && await isEmpty(db.sql);
if (importsSqlite) {
  const { tables, agentsMoved } = await importSqlite(db.sql, SQLITE_PATH, db.agents, machine.id);
  console.log(`imported the old SQLite database: ${Object.entries(tables).map(([t, n]) => `${n} ${t}`).join(', ')}`);
  if (agentsMoved) console.log(`moved ${agentsMoved} agent(s) from the database into ${join(DATA_DIR, 'agents')}`);
  console.log(`the old file is kept as ${retireSqlite(SQLITE_PATH)}`);
}
// The seed first: it looks at whether this is a new install before the admin (the PM, on a new install) is made.
const firstRun = await needsFirstRun(db);
if (!firstRun) {
  await ensureSeed(db);
  await ensureAdmin(db);
  await ensureWorkCards(db);
}
const splitMemories = prepareMemories(db, DATA_DIR);
if (splitMemories) console.log(`split ${splitMemories} agent MEMORY.md file(s) into an index and topic files (originals kept as MEMORY.backup.md)`);
// Only data from before stage 9 lacks projects, and it only arrives in an old SQLite file. A channel with no
// project (stage 48; none are made since stage 56) must not be moved into a "Default" project.
const defaultWs = firstRun || !importsSqlite ? null : await db.ensureDefaultWorkspace(join(DATA_DIR, 'workspace'));
if (defaultWs) console.log(`created the Default workspace at ${defaultWs.path}`);
if (!firstRun) await ensureMainChannels(db);
const converted = await convertFolderOverrides(db, bus);
if (converted) console.log(`moved ${converted} DM folder override(s) into projects`);
const approvals = new ApprovalBroker({ db, bus });
await approvals.denyStale();
const questions = new QuestionBroker({ db, bus });
await questions.orphanStale();
await profile.load();
const devServers = new DevServers({ pidFile: join(DATA_DIR, 'previews', 'servers.json'), hide: APP_ENV });
const left = devServers.sweep();
if (left) console.log(`stopped ${left} preview server(s) left over from the last run`);
const turns = new TurnCoordinator({
  db, bus, dataDir: DATA_DIR, approvals, questions, userName: () => profile.get().displayName,
  tools: (cwd, backup) => createAgentTools({ cwd, devServers, backup }),
  // The admin's app tools call the app's own routes (the app is made below; tools are only built during a turn).
  appTools: (channelId, main, workSourceId) => createAppTools({ fetch: (url, init) => app.request(url, init), channelId, main, workSourceId }),
  cards: (conversationId) => previews.take(conversationId),
});
const previews: Previews = new Previews({ db, bus, workspaces: turns.workspaces, devServers, dataDir: DATA_DIR });
await turns.recoverOrphanedTurns();
const orchestrator = new Orchestrator({ db, bus, turns });
const switcher = new EngineSwitcher({ db, bus, turns, orchestrator });
const IMPORT_DIR = resolve(process.env.CLAUDE_AGENTS_DIR ?? join(homedir(), '.claude', 'agents'));
const app = createApp({ db, bus, turns, orchestrator, approvals, questions, dataDir: DATA_DIR, importDir: IMPORT_DIR, profile, sync, switcher, startCleanup: true, previews, machineName: machine.name });
// Engine switches that were waiting when the server stopped. Before it listens, so no message starts the agent first.
await switcher.resume();

const server = serve({ fetch: app.fetch, port: PORT, hostname: '127.0.0.1' }, (info) => {
  console.log(`server listening on http://localhost:${info.port}  (data: ${DATA_DIR})`);
}) as unknown as Server;
attachWebSocket(server, bus);
// A hand edit to an AGENT.md (or an agent editing its own) shows in every open tab without a reload.
const stopWatchingAgents = db.agents.watch(() => bus.emit({ type: 'agents.changed' }));

let stopping = false;
const shutdown = () => {
  if (stopping) return;
  stopping = true;
  stopWatchingAgents(); switcher.close(); turns.stopAll(); previews.stopAll(); void closeBrowser();
  // The sync commits this laptop's last changes (and pushes if it can do so quickly) before the database closes.
  void Promise.allSettled([sync?.stop(), devServers.stopAll()]).finally(() => db.close()).finally(() => process.exit(0));
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
// Also when it ends in another way (a crash): a preview's server never outlives the app. A kill -9 is left to the sweep above.
process.on('exit', () => devServers.killAll());
