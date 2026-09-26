// Sets up the data sync between two laptops (a `data` branch of this repo; see src/sync.ts). Stop the server first.
// Usage: npm run sync -- init     on the first laptop: its data becomes the data branch
//        npm run sync -- join     on the second: takes the data branch (its current data is saved to data/sync-backup-*)
//        npm run sync -- status   what the sync folder and remote look like
import '../src/env.ts';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { openDb } from '../src/db.ts';
import { loadMachine } from '../src/machine.ts';
import { initSync, isSyncSetUp, joinSync, SYNC_BRANCH, syncDir, syncRemote } from '../src/sync.ts';

const cmd = process.argv[2];
const DATA_DIR = resolve(process.env.DATA_DIR ?? join(import.meta.dirname, '..', '..', 'data'));
const PORT = Number(process.env.PORT ?? 3001);

if (cmd !== 'init' && cmd !== 'join' && cmd !== 'status') {
  console.error('usage: npm run sync -- init | join | status');
  process.exit(1);
}
if (process.env.DATABASE_URL) {
  console.error('DATABASE_URL is set: the data is in a hosted database, so there is nothing to sync.');
  process.exit(1);
}
const remote = await syncRemote();
if (cmd === 'status') {
  if (!isSyncSetUp(DATA_DIR)) console.log(`not set up (remote would be ${remote}, branch ${SYNC_BRANCH})`);
  else console.log(execFileSync('git', ['-C', syncDir(DATA_DIR), 'log', '-5', '--format=%h %ci %s'], { encoding: 'utf8' }));
  process.exit(0);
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
    console.log(`Done: this laptop's data is on the ${SYNC_BRANCH} branch of ${remote}. On the other laptop, pull main and run \`npm run sync -- join\`.`);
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
