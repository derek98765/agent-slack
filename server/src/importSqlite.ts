import Database from 'better-sqlite3';
import { existsSync, renameSync } from 'node:fs';
import { AgentStore, DEFAULT_SANDBOX, slugify } from './agents.ts';
import { claimRows } from './db.ts';
import type { Param, Sql } from './pg.ts';

/** Tables copied from the old SQLite app.db, in an order where nothing points at a row that isn't there yet. */
const TABLES = [
  'settings', 'workspaces', 'worktrees', 'conversations', 'conversation_members', 'agent_sessions', 'messages', 'approvals',
  'turn_usage', 'conversation_summaries', 'tasks', 'conversation_reads', 'activity',
] as const;

export interface ImportResult { tables: Record<string, number>; agentsMoved: number }

/** True when the Postgres database has none of the app's data yet (a first start after the switch). */
export async function isEmpty(sql: Sql): Promise<boolean> {
  const r = await sql.one<{ n: number }>('SELECT (SELECT COUNT(*) FROM conversations) + (SELECT COUNT(*) FROM settings) AS n');
  return r!.n === 0;
}

/** Copies every row of an old SQLite app.db into Postgres, keeping ids. Rows whose key already exists are skipped.
 *  `merge` is for bringing in a second machine's data: message numbers are given fresh (the two machines' numbers
 *  overlap) and read positions are not copied (they point at the old numbers); its conversations start as read.
 *  Folders, worktrees, sessions and approvals in the file are the laptop's that runs this (`machineId`): run a merge on
 *  the laptop the app.db came from. */
export async function importSqlite(sql: Sql, dbPath: string, agents: AgentStore, machineId: string, opts: { merge?: boolean } = {}): Promise<ImportResult> {
  const lite = new Database(dbPath, { readonly: true, fileMustExist: true });
  try {
    const has = (t: string) => !!lite.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
    const agentsMoved = has('agents') ? moveLegacyAgents(lite, agents) : 0;
    const tables: Record<string, number> = {};
    await sql.tx(async () => {
      for (const table of TABLES) {
        if (!has(table) || (opts.merge && table === 'conversation_reads')) continue;
        const target = new Set((await sql.many<{ column_name: string }>(
          "SELECT column_name FROM information_schema.columns WHERE table_name = $1 AND is_generated = 'NEVER'", [table],
        )).map((r) => r.column_name));
        const liteCols = (lite.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);
        const cols = liteCols.filter((c) => target.has(c) && !(opts.merge && table === 'messages' && c === 'seq'));
        const insert = `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) ON CONFLICT DO NOTHING`;
        let n = 0;
        for (const row of lite.prepare(`SELECT ${cols.join(', ')} FROM ${table}`).all() as Record<string, Param>[]) {
          n += await sql.run(insert, cols.map((c) => (table === 'activity' && c === 'read' ? row[c] === 1 : row[c])));
        }
        tables[table] = n;
      }
      // Folders were columns before stage 27; they are per-laptop rows now.
      const liteHas = (t: string, col: string) => has(t) && (lite.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).some((c) => c.name === col);
      if (liteHas('workspaces', 'path')) {
        for (const r of lite.prepare('SELECT id, path FROM workspaces').all() as { id: string; path: string }[]) {
          await sql.run(`INSERT INTO workspace_paths (workspace_id, machine_id, path) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, [r.id, machineId, r.path]);
        }
      }
      if (liteHas('conversations', 'cwd_override')) {
        for (const r of lite.prepare('SELECT id, cwd_override FROM conversations WHERE cwd_override IS NOT NULL').all() as { id: string; cwd_override: string }[]) {
          await sql.run(`INSERT INTO conversation_paths (conversation_id, machine_id, path) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, [r.id, machineId, r.cwd_override]);
        }
      }
      await claimRows(sql, machineId);
      // The identity column continues after the highest number copied in.
      await sql.run("SELECT setval(pg_get_serial_sequence('messages', 'seq'), GREATEST((SELECT MAX(seq) FROM messages), 1))");
      // A database from before read positions existed (or a merge): what is there has been seen.
      await sql.run(`INSERT INTO conversation_reads (conversation_id, last_read_seq)
        SELECT conversation_id, MAX(seq) FROM messages GROUP BY conversation_id ON CONFLICT DO NOTHING`);
    });
    return { tables, agentsMoved };
  } finally {
    lite.close();
  }
}

/** After a successful first-start import the old file is renamed, so it is never imported twice. */
export function retireSqlite(dbPath: string): string {
  const to = `${dbPath}.imported`;
  renameSync(dbPath, to);
  for (const ext of ['-wal', '-shm']) if (existsSync(dbPath + ext)) renameSync(dbPath + ext, to + ext);
  return to;
}

/** Pre-stage-6 databases kept agents in a table; they are files now. Rows whose file already exists are left alone. */
function moveLegacyAgents(lite: Database.Database, store: AgentStore): number {
  type Row = {
    id: string; name: string; avatar: string; persona: string; model: string | null;
    disallowed_tools: string; ask_patterns: string; always_allow: string; max_budget_usd: number | null; created_at: string; updated_at: string;
  };
  let written = 0;
  for (const r of lite.prepare('SELECT * FROM agents').all() as Row[]) {
    if (existsSync(store.path(r.id))) continue;
    store.put({
      id: r.id, name: r.name, slug: slugify(r.name), avatar: r.avatar, description: '', persona: r.persona,
      language: null, replyLength: 'medium', tone: null, engine: 'claude', model: r.model, sandbox: DEFAULT_SANDBOX, networkAccess: false, mindId: null,
      disallowedTools: JSON.parse(r.disallowed_tools), askPatterns: JSON.parse(r.ask_patterns),
      alwaysAllow: JSON.parse(r.always_allow), maxBudgetUsd: r.max_budget_usd, createdAt: r.created_at, updatedAt: r.updated_at,
    });
    written += 1;
  }
  return written;
}
