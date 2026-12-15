import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { promisify } from 'node:util';
import type { SyncStatus } from 'shared';
import type { EventBus } from './events.ts';
import type { Machine } from './machine.ts';
import type { Param, Sql } from './pg.ts';

/** Moves the app's data between two laptops that are used one at a time, until it lives in Supabase. The data is kept
 *  as text on a `data` branch of a private git repo you name at setup (never the app's own repo, which may be shared),
 *  checked out on its own in `<data>/sync` (a clone of just that branch):
 *
 *    meta.json             the schema version (applied migrations)
 *    db/<table>.jsonl      one row per line, sorted by primary key; big tables are split into db/<table>/<key>.jsonl
 *    files/<dir>/…         agents, team notes, uploads, profile and workspace logos, generated portraits, TODO.md files
 *
 *  A few seconds after data changes (once no agent is working), every minute anyway, and on start and stop, the server
 *  writes its data there, commits what changed, fetches, then either pushes (only this laptop changed), loads the other
 *  laptop's data (only it changed), or stops and asks (both changed). Sending soon after each change matters: a laptop
 *  whose lid closes never gets to run a shutdown step. Set up with `npm run sync -- init <repo>` on the first laptop and
 *  `join <repo>` on the second.
 *  Off when DATABASE_URL is set or DATA_SYNC=off. */

const run = promisify(execFile);

/** Folders under <data> that travel with the database. Everything else there (pg, worktrees, the default workspace
 *  folder, machine.json) belongs to one laptop. */
export const SYNCED_DIRS = ['agents', 'team', 'uploads', 'profile', 'workspace-logos', 'portraits', 'todos'] as const;

/** Tables split into one file per key, so a new message rewrites one conversation's file instead of all of them. */
const PARTS: Record<string, string> = {
  messages: 'conversation_id',
  turn_usage: 'conversation_id',
  activity: 'substr(created_at, 1, 7)',
};

export const SYNC_BRANCH = 'data';
export const syncDir = (dataDir: string) => join(dataDir, 'sync');
export const isSyncSetUp = (dataDir: string) => existsSync(join(syncDir(dataDir), '.git'));

// ---- the database as text

interface Meta { migrations: string[] }

async function appliedMigrations(sql: Sql): Promise<string[]> {
  const has = await sql.one("SELECT 1 FROM information_schema.tables WHERE table_schema = current_schema() AND table_name = 'schema_migrations'");
  if (!has) return [];
  return (await sql.many<{ name: string }>('SELECT name FROM schema_migrations ORDER BY name')).map((r) => r.name);
}

async function appTables(sql: Sql): Promise<string[]> {
  return (await sql.many<{ table_name: string }>(`SELECT table_name FROM information_schema.tables
    WHERE table_schema = current_schema() AND table_type = 'BASE TABLE' AND table_name <> 'schema_migrations' ORDER BY table_name`))
    .map((r) => r.table_name);
}

async function columnsOf(sql: Sql, table: string): Promise<string[]> {
  return (await sql.many<{ column_name: string }>(`SELECT column_name FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = $1 AND is_generated = 'NEVER' ORDER BY ordinal_position`, [table]))
    .map((r) => r.column_name);
}

async function keyOf(sql: Sql, table: string): Promise<string[]> {
  return (await sql.many<{ attname: string }>(`SELECT a.attname FROM pg_index i
    JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey)
    WHERE i.indrelid = $1::regclass AND i.indisprimary ORDER BY array_position(i.indkey, a.attnum)`, [table])).map((r) => r.attname);
}

const safeName = (key: string) => key.replace(/[^\w.-]/g, '_') || '_';

/** Every table as text files: path (relative to the sync folder) → contents. Deterministic, so unchanged data gives
 *  unchanged files. */
export async function dumpDb(sql: Sql): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const meta: Meta = { migrations: await appliedMigrations(sql) };
  out.set('meta.json', `${JSON.stringify(meta, null, 2)}\n`);
  for (const table of await appTables(sql)) {
    const cols = await columnsOf(sql, table);
    const key = await keyOf(sql, table);
    const order = (key.length ? key : cols).join(', ');
    const part = PARTS[table];
    const rows = await sql.many<Record<string, Param> & { _part?: string }>(
      `SELECT ${cols.join(', ')}${part ? `, ${part} AS _part` : ''} FROM ${table} ORDER BY ${part ? '_part, ' : ''}${order}`);
    const header = JSON.stringify(cols);
    const files = new Map<string, string[]>();
    for (const r of rows) {
      const path = part ? `db/${table}/${safeName(String(r._part ?? ''))}.jsonl` : `db/${table}.jsonl`;
      if (!files.has(path)) files.set(path, [header]);
      files.get(path)!.push(JSON.stringify(cols.map((c) => r[c] ?? null)));
    }
    if (!part && !files.size) files.set(`db/${table}.jsonl`, [header]);
    for (const [path, lines] of files) out.set(path, `${lines.join('\n')}\n`);
  }
  return out;
}

/** Writes a dump into `dir`: changed files are rewritten, files of rows that are gone are removed. */
export function writeDump(dir: string, dump: Map<string, string>): void {
  for (const [rel, text] of dump) {
    const path = join(dir, rel);
    if (existsSync(path) && readFileSync(path, 'utf8') === text) continue;
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }
  for (const file of listFiles(join(dir, 'db'))) {
    if (!dump.has(relative(dir, file))) rmSync(file);
  }
}

function listFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name));
}

export function readMeta(dir: string): Meta | null {
  const file = join(dir, 'meta.json');
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) as Meta : null;
}

/** Replaces every table's rows with the dump in `dir`, in one transaction. The dump must be from the same schema. */
export async function loadDb(sql: Sql, dir: string): Promise<void> {
  await sql.tx(async () => {
    const tables = await appTables(sql);
    await sql.exec(`TRUNCATE ${tables.join(', ')}`);
    for (const table of tables) {
      const have = new Set(await columnsOf(sql, table));
      const files = [join(dir, 'db', `${table}.jsonl`), ...listFiles(join(dir, 'db', table))].filter(existsSync);
      for (const file of files) {
        const [head, ...lines] = readFileSync(file, 'utf8').split('\n').filter(Boolean);
        const cols = JSON.parse(head) as string[];
        const keep = cols.map((c, i) => (have.has(c) ? i : -1)).filter((i) => i >= 0);
        const names = keep.map((i) => cols[i]);
        const perInsert = Math.max(1, Math.floor(20_000 / Math.max(1, names.length)));
        for (let at = 0; at < lines.length; at += perInsert) {
          const chunk = lines.slice(at, at + perInsert).map((l) => JSON.parse(l) as Param[]);
          const params: Param[] = [];
          const values = chunk.map((row) => `(${keep.map((i) => { params.push(row[i]); return `$${params.length}`; }).join(', ')})`);
          await sql.run(`INSERT INTO ${table} (${names.join(', ')}) VALUES ${values.join(', ')}`, params);
        }
      }
    }
    // Identity columns (messages.seq) continue after the highest number loaded.
    for (const { table_name, column_name } of await sql.many<{ table_name: string; column_name: string }>(`SELECT table_name, column_name
      FROM information_schema.columns WHERE table_schema = current_schema() AND is_identity = 'YES'`)) {
      await sql.run(`SELECT setval(pg_get_serial_sequence($1, $2), GREATEST((SELECT MAX(${column_name}) FROM ${table_name}), 1))`, [table_name, column_name]);
    }
  });
}

// ---- files

const BY_CONTENT = new Set<string>(['agents', 'team', 'todos']);

/** Mirrors the synced folders from `from` into `to` (`<data>` ↔ `<sync>/files`). `keepExtra` leaves files that exist
 *  only in `to` alone (the first join, so a laptop's own agents aren't deleted). */
export async function copyFiles(from: string, to: string, opts: { keepExtra?: boolean } = {}): Promise<void> {
  for (const name of SYNCED_DIRS) {
    const src = join(from, name);
    const dst = join(to, name);
    if (!existsSync(src)) {
      if (!opts.keepExtra) rmSync(dst, { recursive: true, force: true });
      continue;
    }
    mkdirSync(dst, { recursive: true });
    // By content for text people and agents edit (TODO.md, agent files, team notes): rsync skips a file of the same size and
    // second, and "Open" is as long as "Done". It only reads files whose sizes match, so small files stay cheap.
    // Uploads and images stay by size and time.
    await run('rsync', ['-a', ...(BY_CONTENT.has(name) ? ['--checksum'] : []), ...(opts.keepExtra ? [] : ['--delete']), '--exclude', '.DS_Store', `${src}/`, `${dst}/`]);
  }
}

// ---- git

/** Never wait for a password prompt: a remote that needs one counts as unreachable. */
const gitEnv = () => ({ ...process.env, GIT_TERMINAL_PROMPT: '0' });

async function git(dir: string, args: string[], timeoutMs = 60_000): Promise<string> {
  const { stdout } = await run('git', ['-C', dir, ...args], { env: gitEnv(), timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024 });
  return stdout.trim();
}

/** `git@github.com:me/x.git`, `https://github.com/me/x` and a local path all become one comparable form. */
export function sameRepo(a: string, b: string): boolean {
  const norm = (u: string) => u.trim().toLowerCase()
    .replace(/^[a-z+]+:\/\/(?:[^@/]+@)?/, '') // scheme and user
    .replace(/^[^@/]+@([^:/]+):/, '$1/') // scp-style git@host:path
    .replace(/\/+$/, '').replace(/\.git$/, '');
  return norm(a) === norm(b);
}

/** The app's own repo, which people may clone or share: data must never be pushed there. */
async function codeRemotes(): Promise<string[]> {
  const root = join(import.meta.dirname, '..', '..');
  const out = await git(root, ['remote', '-v']).catch(() => '');
  return [...new Set(out.split('\n').map((l) => l.split(/\s+/)[1]).filter(Boolean))];
}

/** Checks a data remote given at setup: it must not be one of the app repo's own remotes. */
export async function checkSyncRemote(remote: string): Promise<void> {
  const clash = (await codeRemotes()).find((r) => sameRepo(r, remote));
  if (clash) throw new Error(`${remote} is this app's own repo, which others may clone. Use a separate private repo for your data (e.g. make one with \`gh repo create <you>/agent-slack-data --private\`).`);
}

const commitMessage = (m: Machine) => `Sync from ${m.name}\n\nMachine: ${m.id}`;
const machineOf = (subject: string) => subject.match(/^Sync from (.+)$/)?.[1] ?? null;

const README = `# App data

The agent-slack app's data (database as text, agent files, uploads), kept in step between laptops by the app's
server. Don't edit by hand while a server is running. See server/src/sync.ts in the main branch.
`;

// ---- setup (run with the server stopped: \`npm run sync -- init | join <repo>\`)

/** First laptop: creates the data branch from this laptop's data and pushes it. */
export async function initSync(sql: Sql, dataDir: string, machine: Machine, remote: string): Promise<void> {
  const dir = syncDir(dataDir);
  if (existsSync(dir)) throw new Error(`${dir} already exists`);
  const remoteHas = (await run('git', ['ls-remote', '--heads', remote, SYNC_BRANCH], { env: gitEnv() })).stdout.trim();
  if (remoteHas) throw new Error(`${remote} already has a ${SYNC_BRANCH} branch: use \`npm run sync -- join ${remote}\` on this laptop instead`);
  mkdirSync(dir, { recursive: true });
  try {
    await git(dir, ['init', '-q', '-b', SYNC_BRANCH]);
    await git(dir, ['remote', 'add', 'origin', remote]);
    writeFileSync(join(dir, 'README.md'), README);
    writeFileSync(join(dir, '.gitignore'), '.DS_Store\n');
    writeDump(dir, await dumpDb(sql));
    await copyFiles(dataDir, join(dir, 'files'));
    await git(dir, ['add', '-A']);
    await git(dir, ['commit', '-q', '-m', commitMessage(machine)]);
    await git(dir, ['push', '-q', '-u', 'origin', SYNC_BRANCH], 120_000);
  } catch (e) {
    rmSync(dir, { recursive: true, force: true });
    throw e;
  }
}

/** Second laptop: saves its current data to <data>/sync-backup-<time>, then takes the data branch's. Its own files
 *  (agents, uploads…) are kept alongside and go up on the next sync; its own database rows are only in the backup
 *  (bring an old app.db over with `import-sqlite.ts --merge`). Returns the backup folder. */
export async function joinSync(sql: Sql, dataDir: string, remote: string): Promise<string> {
  const dir = syncDir(dataDir);
  if (existsSync(dir)) throw new Error(`${dir} already exists`);
  await run('git', ['clone', '-q', '--branch', SYNC_BRANCH, '--single-branch', remote, dir], { env: gitEnv(), timeout: 300_000 });
  const meta = readMeta(dir);
  const local = await appliedMigrations(sql);
  if (meta && !sameList(meta.migrations, local)) {
    rmSync(dir, { recursive: true, force: true });
    throw new Error('this laptop and the data branch are on different app versions: update the app on both (git pull), start each once, then join');
  }
  const backup = join(dataDir, `sync-backup-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  writeDump(backup, await dumpDb(sql));
  await copyFiles(dataDir, join(backup, 'files'));
  await loadDb(sql, dir);
  await copyFiles(join(dir, 'files'), dataDir, { keepExtra: true });
  return backup;
}

const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

// ---- the running sync

export interface DataSyncDeps {
  dataDir: string;
  machine: Machine;
  bus?: EventBus;
  /** False while agents are working: the sync waits, so it never copies half a turn. */
  isIdle?: () => boolean;
  /** After the other laptop's data was loaded (reload caches, tell open tabs). */
  onLoaded?: () => Promise<void>;
  /** How often to fetch when nothing changed here (default a minute). */
  intervalMs?: number;
  /** How long data must stay unchanged before it is sent (default 3 s), so a burst of writes goes as one commit. */
  settleMs?: number;
}

export class DataSync {
  readonly dir: string;
  /** The other laptop's data is being put in place: its database rows and files don't match each other yet. */
  loading = false;
  private sql: Sql | null = null;
  private dirty = true;
  private lastWrite = 0;
  private lastTick = 0;
  private stopWrites: (() => void) | null = null;
  private timer: NodeJS.Timeout | null = null;
  private busy: Promise<void> | null = null;
  private status: SyncStatus = { state: 'ok', message: null, lastSyncAt: null, otherMachine: null };

  constructor(private readonly d: DataSyncDeps) {
    this.dir = syncDir(d.dataDir);
  }

  /** The parts that exist only once the server is built (the bus, the turn coordinator). */
  configure(more: Pick<DataSyncDeps, 'bus' | 'isIdle' | 'onLoaded'>): void {
    Object.assign(this.d, more);
  }

  get(): SyncStatus { return this.status; }

  /** Starts watching the database for changes. Called before migrations run. */
  attach(sql: Sql): void {
    this.sql = sql;
    this.stopWrites?.();
    this.stopWrites = sql.onWrite(() => { this.dirty = true; this.lastWrite = Date.now(); });
  }

  /** Commits what changed on this laptop since the last sync (database and files). True when there was something. */
  async commitLocal(): Promise<boolean> {
    if (this.dirty) {
      this.dirty = false;
      writeDump(this.dir, await dumpDb(this.sql!));
    }
    await copyFiles(this.d.dataDir, join(this.dir, 'files'));
    await git(this.dir, ['add', '-A']);
    if (!await git(this.dir, ['status', '--porcelain'])) return false;
    await git(this.dir, ['commit', '-q', '-m', commitMessage(this.d.machine)]);
    return true;
  }

  /** On start, after migrations: take the other laptop's data if it moved on, then send this laptop's. (Local changes
   *  were committed before the migrations ran, so rows the migrations touched don't count as changes here.) */
  async start(): Promise<void> {
    await this.exclusive(async () => {
      await this.reconcile({ startup: true });
      if (this.status.state === 'ok' || this.status.state === 'offline') {
        this.dirty = true; // migrations and first-start fixes may have changed rows
        await this.commitLocal();
        await this.reconcile();
      }
    });
    this.lastTick = Date.now();
    this.timer = setInterval(() => {
      const now = Date.now();
      const due = now - this.lastTick >= (this.d.intervalMs ?? 60_000);
      const settled = this.dirty && now - this.lastWrite >= (this.d.settleMs ?? 3_000);
      if ((due || settled) && !this.busy) void this.tick();
    }, 1_000);
    this.timer.unref();
  }

  /** One round: skipped while agents work or while the user must decide something. */
  async tick(opts: { force?: boolean } = {}): Promise<void> {
    if (!opts.force && this.d.isIdle && !this.d.isIdle()) return;
    if (this.status.state === 'conflict' || this.status.state === 'update') return;
    this.lastTick = Date.now();
    await this.exclusive(async () => {
      await this.commitLocal();
      await this.reconcile();
    });
  }

  /** On shutdown: commit, and push if that's quick. The next start pushes anything left. */
  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (this.status.state === 'conflict' || this.status.state === 'update') return;
    await this.exclusive(async () => {
      await this.commitLocal();
      await git(this.dir, ['push', '-q', 'origin', `HEAD:${SYNC_BRANCH}`], 8_000).catch(() => {});
    }).catch((e) => console.error('sync on shutdown:', e instanceof Error ? e.message : e));
    this.stopWrites?.();
  }

  /** The user's answer to a conflict. `this`: this laptop's data wins; `other`: the other laptop's does. The losing side
   *  is kept on the remote as a branch data-backup-<time>. */
  async resolve(keep: 'this' | 'other'): Promise<SyncStatus> {
    if (this.status.state !== 'conflict') throw new Error('there is no sync conflict to resolve');
    await this.exclusive(async () => {
      await this.commitLocal();
      const backup = `data-backup-${new Date().toISOString().replace(/[:.]/g, '-')}`;
      if (keep === 'this') {
        await git(this.dir, ['push', '-q', 'origin', `refs/remotes/origin/${SYNC_BRANCH}:refs/heads/${backup}`], 120_000);
        await git(this.dir, ['push', '-q', '--force', 'origin', `HEAD:${SYNC_BRANCH}`], 120_000);
        this.set('ok', null);
      } else {
        await git(this.dir, ['push', '-q', 'origin', `HEAD:refs/heads/${backup}`], 120_000);
        await git(this.dir, ['reset', '-q', '--hard', `origin/${SYNC_BRANCH}`]);
        await this.load();
      }
      console.log(`sync: kept ${keep === 'this' ? 'this' : 'the other'} laptop's data; the other side is saved as the ${backup} branch`);
    });
    return this.status;
  }

  private async reconcile(opts: { startup?: boolean } = {}): Promise<void> {
    try {
      await git(this.dir, ['fetch', '-q', 'origin', SYNC_BRANCH], 30_000);
    } catch (e) {
      this.set('offline', `Can't reach the data remote, so this laptop's changes aren't sent yet (${firstLine(e)}). It keeps trying.`);
      return;
    }
    const [ahead, behind] = (await git(this.dir, ['rev-list', '--left-right', '--count', `HEAD...origin/${SYNC_BRANCH}`])).split(/\s+/).map(Number);
    this.status.otherMachine = machineOf(await git(this.dir, ['log', '-1', '--format=%s', `origin/${SYNC_BRANCH}`]));
    if (ahead && behind) {
      this.set('conflict', `Both laptops changed data since they last synced${this.status.otherMachine ? ` (the other one is ${this.status.otherMachine})` : ''}. Pick which laptop's data to keep; the other is saved as a backup branch.`);
      return;
    }
    if (behind) {
      const meta = JSON.parse(await git(this.dir, ['show', `origin/${SYNC_BRANCH}:meta.json`])) as Meta;
      const local = await appliedMigrations(this.sql!);
      if (!sameList(meta.migrations, local)) {
        const newer = meta.migrations.some((m) => !local.includes(m));
        this.set('update', newer
          ? 'The other laptop runs a newer version of the app. Update this one (git pull on main), and it syncs when it restarts.'
          : 'The other laptop runs an older version of the app. Update it (git pull on main) and start it once.');
        return;
      }
      // Something was written after this round's commit (a message sent during the fetch): don't load over it. The next
      // round commits it, and then both sides have changes, which the user decides.
      if (!opts.startup && (this.dirty || (this.d.isIdle && !this.d.isIdle()))) return;
      await git(this.dir, ['merge', '-q', '--ff-only', `origin/${SYNC_BRANCH}`]);
      await this.load();
      return;
    }
    if (ahead) await git(this.dir, ['push', '-q', 'origin', `HEAD:${SYNC_BRANCH}`], 120_000);
    this.set('ok', null);
  }

  /** Replaces this laptop's data with what the sync folder holds. */
  private async load(): Promise<void> {
    if (!readMeta(this.dir)) throw new Error(`${this.dir} has no meta.json; not loading it`);
    this.loading = true;
    try {
      await loadDb(this.sql!, this.dir);
      await copyFiles(join(this.dir, 'files'), this.d.dataDir);
    } finally { this.loading = false; }
    this.dirty = false;
    this.set('ok', null);
    console.log(`sync: loaded data from ${this.status.otherMachine ?? 'the other laptop'}`);
    await this.d.onLoaded?.();
  }

  private set(state: SyncStatus['state'], message: string | null): void {
    const changed = state !== this.status.state || message !== this.status.message;
    this.status = { ...this.status, state, message, lastSyncAt: state === 'ok' ? new Date().toISOString() : this.status.lastSyncAt };
    if (changed) {
      if (message) console.log(`sync: ${message}`);
      this.d.bus?.emit({ type: 'sync.changed', sync: this.status });
    }
  }

  /** One sync step at a time. */
  private async exclusive(fn: () => Promise<void>): Promise<void> {
    while (this.busy) await this.busy.catch(() => {});
    this.busy = fn().catch((e) => {
      this.set('offline', `Sync failed: ${firstLine(e)}. It keeps trying.`);
    }).finally(() => { this.busy = null; });
    await this.busy;
  }
}

const firstLine = (e: unknown) => (e instanceof Error ? e.message : String(e)).split('\n').find((l) => l.trim()) ?? 'unknown error';

/** For the web when sync isn't running. */
export const SYNC_OFF: SyncStatus = { state: 'off', message: null, lastSyncAt: null, otherMachine: null };

