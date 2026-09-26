// Sets up the data sync between two laptops (a `data` branch of a private repo of your own; see src/sync.ts).
// Stop the server first. The repo must not be this app's own repo: make an empty private one for your data.
// Usage: npm run sync -- init <repo>   on the first laptop: its data becomes the data branch
//        npm run sync -- join <repo>   on the second: takes the data branch (its current data is saved to data/sync-backup-*)
//        npm run sync -- status        what the sync folder holds
// <repo> is any git remote, e.g. git@github.com:you/agent-slack-data.git
import '../src/env.ts';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { openDb } from '../src/db.ts';
import { loadMachine } from '../src/machine.ts';
import { checkSyncRemote, initSync, isSyncSetUp, joinSync, SYNC_BRANCH, syncDir } from '../src/sync.ts';

const [cmd, remote] = process.argv.slice(2);
const DATA_DIR = resolve(process.env.DATA_DIR ?? join(import.meta.dirname, '..', '..', 'data'));
const PORT = Number(process.env.PORT ?? 3001);
const usage = () => {
  console.error('usage: npm run sync -- init <repo> | join <repo> | status\n  <repo>: a private git repo for your data, e.g. git@github.com:you/agent-slack-data.git');
  process.exit(1);
};

if (cmd === 'status') {
  if (!isSyncSetUp(DATA_DIR)) console.log('The data sync is not set up on this laptop.');
  else {
    const dir = syncDir(DATA_DIR);
    console.log(`remote: ${execFileSync('git', ['-C', dir, 'remote', 'get-url', 'origin'], { encoding: 'utf8' }).trim()} (branch ${SYNC_BRANCH})`);
    console.log(execFileSync('git', ['-C', dir, 'log', '-5', '--format=%h %ci %s'], { encoding: 'utf8' }));
  }
  process.exit(0);
}
if ((cmd !== 'init' && cmd !== 'join') || !remote) usage();
if (process.env.DATABASE_URL) {
  console.error('DATABASE_URL is set: the data is in a hosted database, so there is nothing to sync.');
  process.exit(1);
}
try {
  await checkSyncRemote(remote);
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
}
// PGlite is one process at a time: a running server would be corrupted.
const serverUp = await fetch(`http://127.0.0.1:${PORT}/api/sync`).then(() => true, () => false);
if (serverUp) {
  console.error(`The app's server is running on port ${PORT}. Stop it first, then run this again.`);
  process.exit(1);
}
const machine = loadMachine(DATA_DIR);
const db = await openDb(join(DATA_DIR, 'pg'), join(DATA_DIR, 'agents'), machine.id);
try {
  if (cmd === 'init') {
    await initSync(db.sql, DATA_DIR, machine, remote);
    console.log(`Done: this laptop's data is on the ${SYNC_BRANCH} branch of ${remote}. On the other laptop, stop the server and run \`npm run sync -- join ${remote}\`.`);
  } else {
    const backup = await joinSync(db.sql, DATA_DIR, remote);
    console.log(`Done: this laptop now has the data from the ${SYNC_BRANCH} branch. What it had before is saved in ${backup}.`);
    console.log('To add an old app.db from this laptop: npx tsx server/scripts/import-sqlite.ts <app.db> --merge');
  }
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
} finally {
  await db.close();
}
