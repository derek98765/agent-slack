import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { MindDetails, MindSummary } from 'shared';

/** The minds CLI (HelloMinds Builder CLI): $MINDS_BIN, else the first `minds` on PATH outside node_modules. */
export function mindsBinary(): string | undefined {
  if (process.env.MINDS_BIN) return process.env.MINDS_BIN;
  for (const dir of [...(process.env.PATH ?? '').split(delimiter), '/usr/local/bin', '/opt/homebrew/bin']) {
    if (!dir || dir.includes('node_modules')) continue;
    const p = join(dir, 'minds');
    if (existsSync(p)) return p;
  }
  return undefined;
}

/** The Builder API key: the server's environment, else an `export MINDS_BUILDER_API_KEY=...` line in ~/.zshenv (the app
 *  may be started from a shell that never read it). Never logged or sent anywhere but to the CLI's environment. */
export function mindsKey(home = homedir()): string | undefined {
  if (process.env.MINDS_BUILDER_API_KEY) return process.env.MINDS_BUILDER_API_KEY;
  for (const f of ['.zshenv', '.zprofile', '.zshrc']) {
    try {
      const m = /^\s*(?:export\s+)?MINDS_BUILDER_API_KEY=["']?([^"'\s#]+)/m.exec(readFileSync(join(home, f), 'utf8'));
      if (m) return m[1];
    } catch { /* no such file */ }
  }
  return undefined;
}

/** What one CLI call printed: its exit code and the JSON on stdout (null if there was none). */
export interface MindsOutput { exitCode: number; json: Record<string, unknown> | null; stderr: string }

/** Runs one minds CLI command. Tests pass a fake. */
export type MindsCli = (args: string[], opts?: { stdin?: string; signal?: AbortSignal; timeoutMs?: number }) => Promise<MindsOutput>;

// The CLI's exit codes (src/core/exit-codes.ts in @animocabrands/minds-cli).
export const MINDS_EXIT = { USER_ERROR: 2, SERVER_ERROR: 3, AUTH_ERROR: 4, RATE_LIMIT: 5 } as const;

export const defaultMindsCli: MindsCli = (args, opts = {}) => new Promise((resolve, reject) => {
  const bin = mindsBinary();
  if (!bin) { reject(new MindsError('The minds CLI is not installed (npm install -g @animocabrands/minds-cli, or set MINDS_BIN).', 'missing_cli')); return; }
  const key = mindsKey();
  const child = spawn(bin, ['--quiet', '--no-color', ...args], {
    env: { ...process.env, ...(key ? { MINDS_BUILDER_API_KEY: key } : {}) },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let out = '';
  let err = '';
  child.stdout.on('data', (d: Buffer) => { out += d.toString('utf8'); });
  child.stderr.on('data', (d: Buffer) => { err += d.toString('utf8'); });
  const kill = () => child.kill('SIGTERM');
  opts.signal?.addEventListener('abort', kill, { once: true });
  const timer = opts.timeoutMs ? setTimeout(kill, opts.timeoutMs) : undefined;
  child.on('error', (e) => { clearTimeout(timer); reject(e); });
  child.on('close', (code) => {
    clearTimeout(timer);
    opts.signal?.removeEventListener('abort', kill);
    let json: Record<string, unknown> | null = null;
    try { json = out.trim() ? (JSON.parse(out) as Record<string, unknown>) : null; } catch { /* not JSON */ }
    resolve({ exitCode: code ?? 1, json, stderr: err.trim() });
  });
  child.stdin.end(opts.stdin ?? '');
});

export class MindsError extends Error {
  constructor(message: string, readonly code: string, readonly status?: number) { super(message); }
}

/** The CLI's `{ ok: false, ... }` or a failed exit, as a sentence the chat can show. */
export function mindsFailure(o: MindsOutput): MindsError {
  const j = o.json ?? {};
  const code = typeof j.error === 'string' ? j.error : 'error';
  const status = typeof j.status === 'number' ? j.status : undefined;
  const raw = typeof j.message === 'string' ? j.message : o.stderr || `minds exited with code ${o.exitCode}`;
  if (o.exitCode === MINDS_EXIT.AUTH_ERROR || status === 401 || status === 403) {
    return new MindsError('The Minds API key is missing or no longer works. Set MINDS_BUILDER_API_KEY (see `minds doctor`).', 'auth_error', status);
  }
  if (o.exitCode === MINDS_EXIT.RATE_LIMIT || status === 429) {
    const after = typeof j.retryAfterSeconds === 'number' ? ` in about ${j.retryAfterSeconds}s` : ' shortly';
    return new MindsError(`HelloMinds is rate-limiting requests. Try again${after}.`, 'rate_limited', status);
  }
  if (code === 'timeout') return new MindsError(raw, 'timeout', status);
  const hint = typeof j.hint === 'string' ? ` (${j.hint})` : '';
  return new MindsError(`${raw}${hint}`, code, status);
}

/** Runs a command and returns its JSON, or throws a MindsError. */
export async function mindsJson(cli: MindsCli, args: string[], opts?: Parameters<MindsCli>[1]): Promise<Record<string, unknown>> {
  const o = await cli(args, opts);
  if (o.exitCode !== 0 || !o.json || o.json.ok === false) throw mindsFailure(o);
  return o.json;
}

const items = (j: Record<string, unknown>): Record<string, unknown>[] => (Array.isArray(j.items) ? (j.items as Record<string, unknown>[]) : []);

export async function listMinds(cli: MindsCli): Promise<MindSummary[]> {
  return parseMindList(await mindsJson(cli, ['list'], { timeoutMs: 20_000 }));
}

function parseMindList(j: Record<string, unknown>): MindSummary[] {
  return items(j)
    .filter((m) => typeof m.mindId === 'string')
    .map((m) => ({
      mindId: m.mindId as string,
      name: typeof m.name === 'string' ? m.name : (m.mindId as string),
      model: typeof m.model === 'string' ? m.model : null,
      isEnabled: m.isEnabled !== false,
    }));
}

/** A row of `minds history` (newest first). senderType 0 = the Mind, 1 = a human. */
export interface MindsRow {
  fingerprint: string;
  senderType: number | null;
  messageText: string;
  attachments: Record<string, unknown>[];
}

export async function mindsHistory(cli: MindsCli, alias: string, limit: number, signal?: AbortSignal): Promise<MindsRow[]> {
  const j = await mindsJson(cli, ['history', alias, '--limit', String(limit)], { timeoutMs: 30_000, signal });
  return items(j).map((r) => ({
    fingerprint: typeof r.fingerprint === 'string' ? r.fingerprint : '',
    senderType: typeof r.senderType === 'number' ? r.senderType : null,
    messageText: typeof r.messageText === 'string' ? r.messageText : '',
    attachments: Array.isArray(r.attachments) ? (r.attachments as Record<string, unknown>[]) : [],
  }));
}

/** Replies from the Mind newer than `after` (fingerprints sort by time), oldest first. */
export const mindRepliesAfter = (rows: MindsRow[], after: string | null): MindsRow[] =>
  rows.filter((r) => r.senderType !== 1 && r.fingerprint && (!after || r.fingerprint > after))
    .sort((a, b) => (a.fingerprint < b.fingerprint ? -1 : 1));

/** The newest fingerprint in the rows, or `fallback`. */
export const newestFingerprint = (rows: MindsRow[], fallback: string | null): string | null =>
  rows.reduce<string | null>((max, r) => (r.fingerprint && (!max || r.fingerprint > max) ? r.fingerprint : max), fallback);

/** The skills and apps last read for each Mind, so the PM's member list can name them without a CLI call. */
const equippedSeen = new Map<string, { skills?: string[]; apps?: string[] }>();
export const knownEquipped = (mindId: string): string[] => {
  const e = equippedSeen.get(mindId);
  return [...(e?.skills ?? []), ...(e?.apps ?? [])];
};

/** Names of the Mind's equipped skills or apps. */
export async function mindEquipped(cli: MindsCli, mindId: string, what: 'skills' | 'apps'): Promise<string[]> {
  const names = await readEquipped(cli, mindId, what);
  equippedSeen.set(mindId, { ...equippedSeen.get(mindId), [what]: names });
  return names;
}

async function readEquipped(cli: MindsCli, mindId: string, what: 'skills' | 'apps'): Promise<string[]> {
  const j = await mindsJson(cli, ['mind', what, 'list', '--mind', mindId], { timeoutMs: 20_000 });
  const list = Array.isArray(j.items) ? j.items : Array.isArray(j.result) ? j.result : Array.isArray(j[what]) ? (j[what] as unknown[]) : [];
  return (list as Record<string, unknown>[])
    .map((x) => [x.name, x.appName, x.skillName, x.title, x.skillId, x.appId].find((v) => typeof v === 'string') as string | undefined)
    .filter((x): x is string => !!x);
}

export async function mindCognition(cli: MindsCli, mindId: string): Promise<number | null> {
  const j = await mindsJson(cli, ['cognition', 'balance', '--mind', mindId], { timeoutMs: 20_000 });
  const b = j.balance as Record<string, unknown> | undefined;
  return toNumber(b?.cognition ?? j.cognition);
}

/** The client library the minds CLI is built on (`@animocabrands/minds-client-lib`), loaded from the CLI's own install
 *  so it is always the version the CLI uses. Calling it in this process skips starting one CLI process per call, which
 *  made 116 balances ~6s (20 CLI processes at once) against ~2s (40 calls here). Null when it can't be found. */
type BalanceClient = { getCognitionBalance: (mindId: string) => Promise<{ cognition?: unknown }> };
let balanceClient: Promise<BalanceClient | null> | undefined;
function mindsClient(): Promise<BalanceClient | null> {
  balanceClient ??= (async () => {
    const bin = mindsBinary();
    const key = mindsKey();
    if (!bin || !key) return null;
    const lib = join(dirname(realpathSync(bin)), '..', 'node_modules', '@animocabrands', 'minds-client-lib', 'dist', 'index.js');
    if (!existsSync(lib)) return null;
    const m = (await import(pathToFileURL(lib).href)) as { createMindsClient?: (o: { builderApiKey: string }) => BalanceClient };
    return m.createMindsClient?.({ builderApiKey: key }) ?? null;
  })().catch(() => null);
  return balanceClient;
}

/** A balance through the client library, else the CLI. */
async function fastCognition(mindId: string): Promise<number | null> {
  const client = await mindsClient();
  if (!client) return mindCognition(defaultMindsCli, mindId);
  return toNumber((await client.getCognitionBalance(mindId)).cognition);
}

const toNumber = (v: unknown): number | null =>
  typeof v === 'number' ? v : typeof v === 'string' && v.trim() && !Number.isNaN(Number(v)) ? Number(v) : null;

const cognitionCache = new Map<string, { at: number; value: number }>();
/** Reads under way, so a second request (the warm-up, then the Minds tab) waits for the same call instead of another. */
const cognitionReads = new Map<string, Promise<number | null>>();
export const forgetCognitionCache = () => { cognitionCache.clear(); cognitionReads.clear(); };

/** How long a balance read for the import list is kept, and how many reads run at once: 40 through the client library
 *  (plain requests), 20 when each is a CLI process. Each read takes ~1.4s at HelloMinds; 116 Minds, no rate limit hit. */
export const COGNITION_TTL_MS = 5 * 60_000;

/** Each Mind's cognition balance, for the import list. `minds list` has no balance, so it's one call per Mind, in the
 *  order given. `onEach` hears each one as it lands (kept ones first), so the list fills in as it goes. A Mind whose
 *  balance couldn't be read gets null (not kept). */
export async function mindCognitions(ids: string[], cli: MindsCli = defaultMindsCli, now = Date.now,
  onEach?: (id: string, value: number | null) => void): Promise<Record<string, number | null>> {
  const out: Record<string, number | null> = {};
  const todo = ids.filter((id) => {
    const hit = cognitionCache.get(id);
    if (hit && now() - hit.at < COGNITION_TTL_MS) { out[id] = hit.value; onEach?.(id, hit.value); return false; }
    return true;
  });
  // The real CLI goes through the client library when it loads; a test's fake CLI is called as given.
  const client = cli === defaultMindsCli ? await mindsClient() : null;
  const read1 = cli === defaultMindsCli ? fastCognition : (id: string) => mindCognition(cli, id);
  let next = 0;
  const worker = async () => {
    while (next < todo.length) {
      const id = todo[next++];
      let read = cognitionReads.get(id);
      if (!read) {
        read = read1(id).catch(() => null).then((value) => {
          if (value !== null) cognitionCache.set(id, { at: now(), value });
          cognitionReads.delete(id);
          return value;
        });
        cognitionReads.set(id, read);
      }
      const value = await read;
      out[id] = value;
      onEach?.(id, value);
    }
  };
  await Promise.all(Array.from({ length: Math.min(client ? 40 : 20, todo.length) }, worker));
  return out;
}

/** What the agent page shows about a Mind. Each part is read on its own, so one failing leaves the others. */
export async function readMindDetails(mindId: string, cli: MindsCli = defaultMindsCli): Promise<MindDetails> {
  const [list, cognition, skills, apps] = await Promise.allSettled([
    listMinds(cli), mindCognition(cli, mindId), mindEquipped(cli, mindId, 'skills'), mindEquipped(cli, mindId, 'apps'),
  ]);
  const val = <T>(r: PromiseSettledResult<T>): T | null => (r.status === 'fulfilled' ? r.value : null);
  const firstError = [list, cognition, skills, apps].find((r) => r.status === 'rejected') as PromiseRejectedResult | undefined;
  const mind = val(list)?.find((m) => m.mindId === mindId) ?? null;
  const error = firstError ? (firstError.reason instanceof Error ? firstError.reason.message : String(firstError.reason))
    : val(list) && !mind ? 'This Mind is no longer on your HelloMinds account.' : null;
  return { mind, cognition: val(cognition), skills: val(skills), apps: val(apps), error };
}

/** `minds --version`, then `minds list` (which also proves the key and the connection work), for GET /api/engines.
 *  Synchronous with short timeouts, like the codex probe; the caller caches the answer. */
export function probeMinds(bin: string | undefined): { version: string | null; ok: boolean; reason: string | null; minds: MindSummary[] } {
  const no = (version: string | null, reason: string) => ({ version, ok: false, reason, minds: [] });
  if (!bin) return no(null, 'The minds CLI is not installed (npm install -g @animocabrands/minds-cli, or set MINDS_BIN).');
  const key = mindsKey();
  const env = { ...process.env, ...(key ? { MINDS_BUILDER_API_KEY: key } : {}) };
  const v = spawnSync(bin, ['--version'], { encoding: 'utf8', timeout: 5000, env });
  if (v.error) return no(null, `minds could not run: ${v.error.message}`);
  const version = /\d+\.\d+\.\d+\S*/.exec(`${v.stdout ?? ''}`)?.[0] ?? null;
  if (!key) return no(version, 'No Minds API key: set MINDS_BUILDER_API_KEY (in ~/.zshenv, say).');
  const l = spawnSync(bin, ['--quiet', 'list'], { encoding: 'utf8', timeout: 15_000, env });
  if (l.error) return no(version, `minds list could not run: ${l.error.message}`);
  let json: Record<string, unknown> | null = null;
  try { json = JSON.parse(l.stdout ?? '') as Record<string, unknown>; } catch { /* not JSON */ }
  if (l.status !== 0 || !json || json.ok === false) return no(version, mindsFailure({ exitCode: l.status ?? 1, json, stderr: l.stderr ?? '' }).message);
  return { version, ok: true, reason: null, minds: parseMindList(json) };
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };
const decode = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
  if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) ? String.fromCodePoint(n) : m; }
  return ENTITIES[e.toLowerCase()] ?? m;
});

/** Minds write replies as light HTML (<b>, <br>, lists, links). The chat renders markdown, so convert. Plain text passes through. */
export function mindsHtmlToMarkdown(html: string): string {
  if (!/<[a-z!/][^>]*>/i.test(html)) return decode(html).trim();
  let s = html.replace(/\r\n?/g, '\n');
  s = s.replace(/<pre[^>]*>([\s\S]*?)<\/pre>/gi, (_m, body: string) => `\n\`\`\`\n${body.replace(/<\/?code[^>]*>/gi, '')}\n\`\`\`\n`);
  s = s.replace(/<br\s*\/?>/gi, '\n');
  s = s.replace(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/gi, (_m, inner: string) => `\n\n**${inner.trim()}**\n\n`);
  s = s.replace(/<\/(p|div|ul|ol|blockquote|table)>/gi, '\n\n').replace(/<(p|div|ul|ol|table)[^>]*>/gi, '\n');
  s = s.replace(/<li[^>]*>/gi, '\n- ').replace(/<\/li>/gi, '');
  s = s.replace(/<tr[^>]*>/gi, '\n').replace(/<\/t[dh]>/gi, ' | ').replace(/<t[dh][^>]*>/gi, '');
  s = s.replace(/<(b|strong)[^>]*>([\s\S]*?)<\/\1>/gi, (_m, _t, inner: string) => (inner.trim() ? `**${inner}**` : inner));
  s = s.replace(/<(i|em)[^>]*>([\s\S]*?)<\/\1>/gi, (_m, _t, inner: string) => (inner.trim() ? `*${inner}*` : inner));
  s = s.replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, '`$1`');
  s = s.replace(/<a\s[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_m, href: string, text: string) => {
    const t = text.replace(/<[^>]+>/g, '').trim();
    return !t || t === href ? href : `[${t}](${href})`;
  });
  s = s.replace(/<[^>]+>/g, '');
  return decode(s).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
