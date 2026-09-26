// Copies an old SQLite app.db into the app's Postgres database (DATABASE_URL, else PGlite in <DATA_DIR>/pg).
// The server does this by itself on its first start after stage 26; run this by hand to bring in another machine's data.
// Usage: npx tsx scripts/import-sqlite.ts <path/to/app.db> [--merge]
//   --merge  the database already has data: add the rows it doesn't have (ids already there are skipped).
// Folders and sessions in the file count as this laptop's, so run it on the laptop the app.db came from, with the
// server stopped.
import '../src/env.ts';
import { join, resolve } from 'node:path';
import { openDb } from '../src/db.ts';
import { loadMachine } from '../src/machine.ts';
import { importSqlite, isEmpty } from '../src/importSqlite.ts';

const file = process.argv[2];
const merge = process.argv.includes('--merge');
if (!file) { console.error('usage: npx tsx scripts/import-sqlite.ts <path/to/app.db> [--merge]'); process.exit(1); }
const DATA_DIR = resolve(process.env.DATA_DIR ?? join(import.meta.dirname, '..', '..', 'data'));
const machine = loadMachine(DATA_DIR);
const db = await openDb(join(DATA_DIR, 'pg'), join(DATA_DIR, 'agents'), machine.id);
try {
  if (!merge && !await isEmpty(db.sql)) {
    console.error('The database already has data. Pass --merge to add the rows it is missing.');
    process.exitCode = 1;
  } else {
    const { tables, agentsMoved } = await importSqlite(db.sql, resolve(file), db.agents, machine.id, { merge });
    for (const [t, n] of Object.entries(tables)) console.log(`${t}: ${n}`);
    if (agentsMoved) console.log(`agents moved into files: ${agentsMoved}`);
  }
} finally {
  await db.close();
}
