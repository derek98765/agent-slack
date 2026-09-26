import { AsyncLocalStorage } from 'node:async_hooks';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite, types } from '@electric-sql/pglite';
import postgres from 'postgres';

/** One SQL value. `undefined` is sent as NULL. */
export type Param = string | number | boolean | null | undefined;

/** The app's view of Postgres, the same over PGlite (local) and postgres.js (Supabase). Placeholders are `$1, $2…`.
 *  Inside `tx()`, every call on this object joins the transaction, so helpers can call each other freely. */
export interface Sql {
  many<T>(text: string, params?: Param[]): Promise<T[]>;
  one<T>(text: string, params?: Param[]): Promise<T | undefined>;
  /** Runs a statement; returns the number of rows it changed. */
  run(text: string, params?: Param[]): Promise<number>;
  /** Several statements at once, no parameters (migrations). */
  exec(text: string): Promise<void>;
  tx<R>(fn: () => Promise<R>): Promise<R>;
  /** Calls `fn` after every statement that may change data (the data sync uses it to skip exports when nothing changed). */
  onWrite(fn: () => void): () => void;
  close(): Promise<void>;
}

/** A statement that may change data. Loose on purpose: a false "yes" only costs an extra export. */
const WRITES = /\b(insert|update|delete|truncate|alter|create|drop|setval)\b/i;

interface Driver {
  query(text: string, params: Param[]): Promise<{ rows: unknown[]; count: number }>;
  exec(text: string): Promise<void>;
  begin<R>(fn: (d: Driver) => Promise<R>): Promise<R>;
  close(): Promise<void>;
}

const clean = (params: Param[] = []) => params.map((p) => (p === undefined ? null : p));

/** Counts and sums come back as int8/numeric; the app treats them as plain numbers. */
const asNumber = (v: string) => Number(v);

class DriverSql implements Sql {
  private readonly current = new AsyncLocalStorage<Driver>();
  private readonly writeListeners = new Set<() => void>();
  constructor(private readonly root: Driver) {}
  private get d(): Driver { return this.current.getStore() ?? this.root; }
  private async q(text: string, params?: Param[]) {
    const r = await this.d.query(text, clean(params));
    if (this.writeListeners.size && WRITES.test(text)) for (const fn of this.writeListeners) fn();
    return r;
  }
  async many<T>(text: string, params?: Param[]) { return (await this.q(text, params)).rows as T[]; }
  async one<T>(text: string, params?: Param[]) { return (await this.q(text, params)).rows[0] as T | undefined; }
  async run(text: string, params?: Param[]) { return (await this.q(text, params)).count; }
  async exec(text: string) {
    await this.d.exec(text);
    if (WRITES.test(text)) for (const fn of this.writeListeners) fn();
  }
  onWrite(fn: () => void) { this.writeListeners.add(fn); return () => { this.writeListeners.delete(fn); }; }
  tx<R>(fn: () => Promise<R>): Promise<R> {
    if (this.current.getStore()) return fn(); // already in one: nested calls share it
    return this.root.begin((d) => this.current.run(d, fn));
  }
  close() { return this.root.close(); }
}

function pgliteDriver(pg: Pick<PGlite, 'query' | 'exec' | 'transaction' | 'close'>): Driver {
  const wrap = (q: Pick<PGlite, 'query' | 'exec'>): Omit<Driver, 'begin' | 'close'> => ({
    async query(text, params) {
      const r = await q.query(text, params);
      return { rows: r.rows, count: r.affectedRows ?? r.rows.length };
    },
    async exec(text) { await q.exec(text); },
  });
  return {
    ...wrap(pg),
    // DriverSql never begins inside a transaction, so the inner driver's begin/close are never called.
    begin: (fn) => pg.transaction((tx) => fn({ ...wrap(tx), begin: () => { throw new Error('nested begin'); }, close: async () => {} })),
    close: () => pg.close(),
  };
}

function postgresDriver(sql: postgres.Sql | postgres.TransactionSql): Driver {
  return {
    async query(text, params) {
      const r = await sql.unsafe(text, params as postgres.ParameterOrJSON<never>[]);
      return { rows: [...r], count: r.count ?? r.length };
    },
    async exec(text) { await sql.unsafe(text).simple(); },
    begin: (fn) => (sql as postgres.Sql).begin((tx) => fn(postgresDriver(tx))) as never,
    close: async () => { if ('end' in sql) await sql.end(); },
  };
}

const PGLITE_PARSERS = { [types.INT8]: asNumber, [types.NUMERIC]: asNumber };

/** Local Postgres in a folder (`data/pg`), or in memory when `dataDir` is omitted. */
export async function openPglite(dataDir?: string): Promise<Sql> {
  const pg = await PGlite.create(dataDir, { parsers: PGLITE_PARSERS });
  return new DriverSql(pgliteDriver(pg));
}

/** A hosted Postgres (Supabase) from a connection string. */
export function openPostgres(url: string, opts: { connectTimeoutSec?: number } = {}): Sql {
  const sql = postgres(url, {
    prepare: false, // works through Supabase's pooler in either mode
    connect_timeout: opts.connectTimeoutSec ?? 15,
    onnotice: () => {},
    types: { int8: { to: 20, from: [20, 1700], serialize: String, parse: asNumber } },
  });
  return new DriverSql(postgresDriver(sql));
}

export class DatabaseUnreachable extends Error {}

/** `DATABASE_URL` → hosted Postgres; otherwise PGlite in `localDir`. A hosted database that can't be reached throws
 *  DatabaseUnreachable (the free Supabase plan pauses a project after a week unused). There is no fallback to local data. */
export async function openSql(localDir?: string): Promise<Sql> {
  const url = process.env.DATABASE_URL;
  if (!url) return openPglite(localDir);
  const sql = openPostgres(url);
  try {
    await sql.one('SELECT 1');
  } catch (e) {
    await sql.close().catch(() => {});
    const host = (() => { try { return new URL(url).host; } catch { return 'the database'; } })();
    throw new DatabaseUnreachable(`Can't reach ${host} (${e instanceof Error ? e.message : String(e)}). If it's Supabase, the project may be paused: `
      + 'restore it in the Supabase dashboard (supabase.com/dashboard), then start the server again. Local data is not used while DATABASE_URL is set.');
  }
  return sql;
}

// ---- migrations

const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');

/** Applies every `migrations/NNN_*.sql` not yet recorded in `schema_migrations`, in name order, each in a transaction. */
export async function migrate(sql: Sql, dir = MIGRATIONS_DIR): Promise<string[]> {
  await sql.exec('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
  const done = new Set((await sql.many<{ name: string }>('SELECT name FROM schema_migrations')).map((r) => r.name));
  const applied: string[] = [];
  for (const name of readdirSync(dir).filter((f) => /^\d+_.*\.sql$/.test(f)).sort()) {
    if (done.has(name)) continue;
    await sql.tx(async () => {
      await sql.exec(readFileSync(join(dir, name), 'utf8'));
      await sql.run('INSERT INTO schema_migrations (name, applied_at) VALUES ($1, $2)', [name, new Date().toISOString()]);
    });
    applied.push(name);
  }
  return applied;
}

// ---- tests

let template: Promise<PGlite> | null = null;

/** A fresh, migrated in-memory database. The first call migrates a template; later calls clone it (much faster). */
export async function openTestSql(): Promise<Sql> {
  template ??= (async () => {
    const pg = await PGlite.create({ parsers: PGLITE_PARSERS });
    await migrate(new DriverSql(pgliteDriver(pg)));
    return pg;
  })();
  const pg = (await (await template).clone()) as PGlite;
  return new DriverSql(pgliteDriver(pg));
}
