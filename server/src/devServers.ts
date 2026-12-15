import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, connect } from 'node:net';
import { networkInterfaces } from 'node:os';
import { dirname, join } from 'node:path';

/** How to start a folder's dev server: a `.claude/launch.json` configuration, else the `dev` (or `start`) script. */
export interface DevCommand { name: string; command: string; args: string[]; env: Record<string, string>; url?: string }

interface LaunchConfig { name?: unknown; runtimeExecutable?: unknown; runtimeArgs?: unknown; env?: unknown; url?: unknown }

/** The dev servers a folder offers, in the order they are listed. */
export function devCommands(cwd: string): DevCommand[] {
  const launch = join(cwd, '.claude', 'launch.json');
  if (existsSync(launch)) {
    try {
      const configs = (JSON.parse(readFileSync(launch, 'utf8')) as { configurations?: LaunchConfig[] }).configurations ?? [];
      const out: DevCommand[] = [];
      for (const c of configs) {
        const name = typeof c.name === 'string' ? c.name : `config ${out.length + 1}`;
        const env = c.env && typeof c.env === 'object' ? Object.fromEntries(Object.entries(c.env).map(([k, v]) => [k, String(v)])) : {};
        const args = Array.isArray(c.runtimeArgs) ? c.runtimeArgs.map(String) : [];
        if (typeof c.runtimeExecutable === 'string') out.push({ name, command: c.runtimeExecutable, args, env });
        else if (typeof c.url === 'string') out.push({ name, command: '', args: [], env, url: c.url }); // attach to a running server
      }
      if (out.length) return out;
    } catch { /* fall through to package.json */ }
  }
  try {
    const scripts = (JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8')) as { scripts?: Record<string, string> }).scripts ?? {};
    return ['dev', 'start'].filter((s) => scripts[s]).slice(0, 1).map((s) => ({ name: s, command: 'npm', args: ['run', s], env: {} }));
  } catch { return []; }
}

/** Vite and Astro don't read PORT, so a plain `vite` script is told its port the way its own command line takes it. A script
 *  that says one itself, or runs several programs, is left as it is. */
export function portArgs(cwd: string, cmd: DevCommand, port: number): string[] {
  if (cmd.command !== 'npm' || cmd.args.length !== 2 || cmd.args[0] !== 'run') return [];
  try {
    const script = (JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8')) as { scripts?: Record<string, string> }).scripts?.[cmd.args[1]] ?? '';
    return /^(?:vite(?:\s+(?:dev|serve))?|astro\s+dev)(?:\s+--?[\w-]+(?:[= ][\w./-]+)?)*\s*$/.test(script) && !/--port|-p\b/.test(script) ? ['--', '--port', String(port)] : [];
  } catch { return []; }
}

const answers = (port: number, host: string) => new Promise<boolean>((resolve) => {
  const s = connect({ port, host, timeout: 1000 });
  const end = (open: boolean) => { s.destroy(); resolve(open); };
  s.once('connect', () => end(true));
  s.once('timeout', () => end(false));
  s.once('error', () => end(false));
});

const canBind = (port: number) => new Promise<boolean>((resolve) => {
  const srv = createServer();
  srv.once('error', () => resolve(false));
  srv.listen(port, '127.0.0.1', () => srv.close(() => resolve(true)));
});

const FIRST_PORT = 5280;
const PORTS = 400;
/** Ports handed out a moment ago, so two servers starting together don't get the same one. */
const handedOut = new Map<number, number>();
const HOLD_MS = 20_000;

/** A free port for a server on this Mac: the one asked for when it still is (a page that starts again keeps its address),
 *  else the first from 5280 up. Nothing may answer on it over IPv6 either, or `localhost` would open that one. */
export async function freePort(preferred?: number | null): Promise<number> {
  const free = async (port: number) => {
    const held = handedOut.get(port);
    if (held && Date.now() - held < HOLD_MS && port !== preferred) return false;
    handedOut.set(port, Date.now());
    if (!await answers(port, '::1') && !await answers(port, '127.0.0.1') && await canBind(port)) return true;
    handedOut.delete(port);
    return false;
  };
  if (preferred && await free(preferred)) return preferred;
  for (let port = FIRST_PORT; port < FIRST_PORT + PORTS; port++) if (await free(port)) return port;
  throw new Error('No free port was found.');
}

/** This Mac's addresses on its networks: a preview must not answer on any of them. */
const networkAddresses = () => Object.values(networkInterfaces()).flatMap((list) => (list ?? []).filter((a) => !a.internal && a.family === 'IPv4').map((a) => a.address));

/** Whether other devices on the network could open the port. */
async function reachableFromNetwork(port: number): Promise<boolean> {
  return (await Promise.all(networkAddresses().map((host) => answers(port, host)))).some(Boolean);
}

// eslint-disable-next-line no-control-regex
const stripAnsi = (s: string) => s.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');
const LOCAL_URL = /https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0):\d+\/?/;

/** The first localhost URL a server printed ("Local: http://localhost:5174/"), with 0.0.0.0 made reachable. */
export function urlFromLog(log: string): string | null {
  const m = LOCAL_URL.exec(stripAnsi(log));
  return m ? m[0].replace('0.0.0.0', 'localhost') : null;
}

/** Why a server didn't start. `kind` is for telling the user in plain words (previews.ts); the message has the output. */
export class DevServerError extends Error {
  constructor(message: string, readonly kind: 'none' | 'command' | 'exited' | 'timeout' | 'network' | 'install' | 'manager' | 'stopped', readonly program?: string) { super(message); }
}

/** The package manager a folder's lockfile belongs to, and how it installs exactly what is locked. */
export function installCommand(cwd: string): { command: string; args: string[]; fallback?: string[] } | null {
  const has = (f: string) => existsSync(join(cwd, f));
  if (!has('package.json')) return null;
  if (has('pnpm-lock.yaml')) return { command: 'pnpm', args: ['install', '--frozen-lockfile'] };
  if (has('yarn.lock')) return { command: 'yarn', args: ['install', has('.yarnrc.yml') ? '--immutable' : '--frozen-lockfile'] };
  if (has('bun.lock') || has('bun.lockb')) return { command: 'bun', args: ['install', '--frozen-lockfile'] };
  if (has('package-lock.json') || has('npm-shrinkwrap.json')) {
    // `npm ci` refuses when an agent added a package without updating the lockfile; the fallback leaves that file alone.
    return { command: 'npm', args: ['ci', '--no-audit', '--no-fund'], fallback: ['install', '--no-package-lock', '--no-audit', '--no-fund'] };
  }
  return null;
}

/** Packages are missing and the folder says which: a lockfile and no node_modules. */
export const needsInstall = (cwd: string): boolean =>
  !!installCommand(cwd) && !existsSync(join(cwd, 'node_modules')) && !existsSync(join(cwd, '.pnp.cjs'));

interface Running { key: string; cwd: string; name: string; proc: ChildProcess | null; log: string; ready: Promise<string>; exited: Promise<void>; stopping?: boolean }

export interface DevServerStart { key: string; url: string; name: string; reused: boolean; others: string[] }

export interface DevServerOptions {
  timeoutMs?: number;
  installTimeoutMs?: number;
  /** Where the running servers are written down, so one left over from a crash is stopped on the next start. */
  pidFile?: string;
  /** Environment variables that are the app's own and no business of a project's server. */
  hide?: Iterable<string>;
}

const PRELOAD = join(import.meta.dirname, 'loopbackOnly.cjs');
const tailOf = (log: string) => stripAnsi(log).trim().split('\n').slice(-25).join('\n');
const signal = (pid: number, sig: NodeJS.Signals) => { try { process.kill(-pid, sig); return true; } catch { return false; } };
/** When a process started, as the system says it: a pid that was reused since has another time. */
const startTime = (pid: number) => { try { return execFileSync('ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, LC_ALL: 'C' } }).trim(); } catch { return ''; } };

/** Dev servers the app started for agents and previews: one per folder and configuration, kept until it is stopped or the
 *  app stops. They only answer on this Mac. */
export class DevServers {
  private running = new Map<string, Running>();
  /** Package installs under way, per folder. */
  private installs = new Map<string, { proc: ChildProcess | null; done: Promise<void>; cancelled: boolean }>();
  private readonly timeoutMs: number;
  private readonly installTimeoutMs: number;
  private readonly hide: Set<string>;
  private readonly pidFile?: string;
  private exitListeners: ((key: string) => void)[] = [];

  constructor(opts: number | DevServerOptions = {}) {
    const o = typeof opts === 'number' ? { timeoutMs: opts } : opts;
    this.timeoutMs = o.timeoutMs ?? 90_000;
    this.installTimeoutMs = o.installTimeoutMs ?? 5 * 60_000;
    this.hide = new Set(o.hide ?? []);
    this.pidFile = o.pidFile;
  }

  /** Called with the server's key when a server that was up is gone: stopped, or ended by itself. */
  onExit(fn: (key: string) => void): void { this.exitListeners.push(fn); }

  private env(extra: Record<string, string>): NodeJS.ProcessEnv {
    const env: NodeJS.ProcessEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !this.hide.has(k)));
    Object.assign(env, extra);
    env.NODE_OPTIONS = [env.NODE_OPTIONS, `--require "${PRELOAD.replace(/(["\\])/g, '\\$1')}"`].filter(Boolean).join(' ');
    return env;
  }

  /** Starts (or reuses) a dev server in `cwd` on a free port (passed as PORT) and resolves with its URL. */
  /** `beforeSpawn` runs right before the program does, with nothing awaited in between, and may throw to stop it: the
   *  preview checks there that the command it gets, the one about to run, is still the one the user allowed. */
  async start(cwd: string, name?: string, opts: { port?: number | null; beforeSpawn?: (cmd: DevCommand) => void } = {}): Promise<DevServerStart> {
    const all = devCommands(cwd);
    if (!all.length) throw new DevServerError(`No dev server found in ${cwd}: add a .claude/launch.json configuration or a "dev" script to package.json.`, 'none');
    const cmd = name ? all.find((c) => c.name === name) : all[0];
    if (!cmd) throw new DevServerError(`No dev server named "${name}". Available: ${all.map((c) => c.name).join(', ')}.`, 'none');
    const others = all.filter((c) => c !== cmd).map((c) => c.name);
    const key = `${cwd}\n${cmd.name}`;
    const existing = this.running.get(key);
    if (existing) return { key, url: await existing.ready, name: cmd.name, reused: true, others };
    if (cmd.url) return { key, url: cmd.url, name: cmd.name, reused: true, others };

    // In the map before anything is awaited, so a second start at the same moment joins this one.
    let exited = () => {};
    const run: Running = { key, cwd, name: cmd.name, proc: null, log: '', ready: Promise.resolve(''), exited: new Promise((r) => { exited = r; }) };
    this.running.set(key, run);
    run.ready = this.launch(run, cmd, opts.port ?? null, exited, opts.beforeSpawn);
    run.ready.catch(() => {});
    return { key, url: await run.ready, name: cmd.name, reused: false, others };
  }

  private async launch(run: Running, cmd: DevCommand, wanted: number | null, exited: () => void, beforeSpawn?: (cmd: DevCommand) => void): Promise<string> {
    const { key, cwd } = run;
    const gone = () => this.running.get(key) !== run;
    let port: number;
    try { port = await freePort(wanted); } catch (e) { exited(); if (!gone()) this.running.delete(key); throw e; }
    if (gone()) { exited(); throw new DevServerError('The server was stopped before it started.', 'stopped'); }
    try { beforeSpawn?.(cmd); } catch (e) { exited(); if (!gone()) this.running.delete(run.key); throw e; }
    const proc = run.proc = spawn(cmd.command, [...cmd.args, ...portArgs(cwd, cmd, port)], {
      cwd, detached: true, stdio: ['ignore', 'pipe', 'pipe'],
      env: this.env({ ...cmd.env, PORT: String(port), BROWSER: 'none', FORCE_COLOR: '0' }),
    });
    const onData = (b: Buffer) => { run.log = (run.log + b.toString()).slice(-20_000); };
    proc.stdout?.on('data', onData);
    proc.stderr?.on('data', onData);
    this.writePids();
    let up = false;
    proc.once('exit', () => {
      // The script's own process ended; what it started may still hold the port.
      if (proc.pid) signal(proc.pid, 'SIGTERM');
      exited();
      if (!gone()) this.running.delete(key);
      this.writePids();
      if (up) this.ended(key);
    });
    return new Promise<string>((resolve, reject) => {
      const started = Date.now();
      let done = false;
      const finish = (err: Error | null, url?: string) => {
        if (done) return;
        done = true;
        clearInterval(timer);
        if (err) { void this.stopRun(run); reject(err); return; }
        up = true;
        resolve(url!);
      };
      const listening = async (url: string) => {
        const at = Number(new URL(url).port);
        if (at && await reachableFromNetwork(at)) return finish(new DevServerError(`The server at ${url} also answers on this Mac's network address, so other devices could open it. Make it listen on 127.0.0.1 only.`, 'network'));
        finish(null, url);
      };
      proc.once('error', (e) => { exited(); finish(new DevServerError(`Could not run ${cmd.command}: ${e.message}`, 'command', cmd.command)); });
      proc.once('exit', (code) => finish(run.stopping
        ? new DevServerError('The server was stopped.', 'stopped')
        : new DevServerError(`The dev server exited (code ${code}) before it was ready. Its output:\n${tailOf(run.log)}`, 'exited')));
      const timer = setInterval(async () => {
        const printed = urlFromLog(run.log);
        if (printed) return listening(printed);
        if (await answers(port, '127.0.0.1')) return listening(`http://localhost:${port}/`);
        if (Date.now() - started > this.timeoutMs) finish(new DevServerError(`The dev server was not ready after ${this.timeoutMs / 1000}s. Its output:\n${tailOf(run.log)}`, 'timeout'));
      }, 300);
    });
  }

  /** Installs the folder's packages with the project's own package manager, without touching its lockfile. Waits for an
   *  install already running there. A half-finished one leaves nothing behind. */
  install(cwd: string, opts: { beforeSpawn?: () => void } = {}): Promise<void> {
    const running = this.installs.get(cwd);
    if (running) return running.done;
    const how = installCommand(cwd);
    if (!how) return Promise.resolve();
    const job = { proc: null as ChildProcess | null, done: Promise.resolve(), cancelled: false };
    const once = (args: string[]) => new Promise<void>((resolve, reject) => {
      // Before each run, the fallback included: it throws when it may not run.
      opts.beforeSpawn?.();
      let log = '';
      // NODE_ENV=production (the app's own) would leave out what a dev server needs.
      const env = this.env({ FORCE_COLOR: '0', CI: '1' });
      delete env.NODE_ENV;
      const proc = job.proc = spawn(how.command, args, { cwd, detached: true, stdio: ['ignore', 'pipe', 'pipe'], env });
      const onData = (b: Buffer) => { log = (log + b.toString()).slice(-20_000); };
      proc.stdout?.on('data', onData);
      proc.stderr?.on('data', onData);
      const timer = setTimeout(() => { if (proc.pid) signal(proc.pid, 'SIGKILL'); }, this.installTimeoutMs);
      proc.once('error', (e) => { clearTimeout(timer); reject(new DevServerError(`Could not run ${how.command}: ${e.message}`, 'manager', how.command)); });
      proc.once('exit', (code) => {
        clearTimeout(timer);
        if (code === 0) resolve();
        else reject(new DevServerError(job.cancelled ? 'The install was stopped.' : `"${how.command} ${args.join(' ')}" did not finish (code ${code}). Its output:\n${tailOf(log)}`, job.cancelled ? 'stopped' : 'install'));
      });
    });
    job.done = once(how.args)
      .catch((e: unknown) => {
        if (how.fallback && !job.cancelled && e instanceof DevServerError && e.kind === 'install') return once(how.fallback);
        throw e;
      })
      .catch((e: unknown) => { rmSync(join(cwd, 'node_modules'), { recursive: true, force: true, maxRetries: 3 }); throw e; })
      .finally(() => this.installs.delete(cwd));
    this.installs.set(cwd, job);
    return job.done;
  }

  list(): { cwd: string; name: string }[] {
    return [...this.running.values()].map((r) => ({ cwd: r.cwd, name: r.name }));
  }

  private ended(key: string): void { for (const fn of this.exitListeners) fn(key); }

  /** Kills the whole process group (`npm run dev` starts the real server as a child), for good after a few seconds. */
  private async stopRun(run: Running): Promise<void> {
    run.stopping = true;
    if (this.running.get(run.key) === run) this.running.delete(run.key);
    const pid = run.proc?.pid;
    if (!pid) return;
    signal(pid, 'SIGTERM');
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([run.exited, new Promise<void>((r) => { timer = setTimeout(r, 3000); })]);
    clearTimeout(timer);
    signal(pid, 'SIGKILL');
    this.writePids();
  }

  /** Stops a server; resolves once it is gone. */
  async stop(key: string): Promise<void> {
    const r = this.running.get(key);
    if (r) await this.stopRun(r);
  }

  /** Stops everything that runs in a folder, an install included (its channel is archived, say). */
  async stopIn(cwd: string): Promise<void> {
    this.cancelInstall(cwd);
    await Promise.all([...this.running.values()].filter((r) => r.cwd === cwd).map((r) => this.stopRun(r)));
  }

  cancelInstall(cwd: string): void {
    const job = this.installs.get(cwd);
    if (!job) return;
    job.cancelled = true;
    if (job.proc?.pid) signal(job.proc.pid, 'SIGKILL');
  }

  async stopAll(): Promise<void> {
    for (const cwd of [...this.installs.keys()]) this.cancelInstall(cwd);
    await Promise.all([...this.running.values()].map((r) => this.stopRun(r)));
  }

  /** The last word when the app's process ends, however it ends: nothing may be awaited here. */
  killAll(): void {
    for (const cwd of [...this.installs.keys()]) this.cancelInstall(cwd);
    for (const r of this.running.values()) if (r.proc?.pid) signal(r.proc.pid, 'SIGKILL');
    this.running.clear();
    this.writePids();
  }

  private writePids(): void {
    if (!this.pidFile) return;
    const list = [...this.running.values()].flatMap((r) => (r.proc?.pid ? [{ pid: r.proc.pid, started: startTime(r.proc.pid) }] : []));
    try {
      mkdirSync(dirname(this.pidFile), { recursive: true });
      writeFileSync(this.pidFile, JSON.stringify(list));
    } catch (e) { console.error('dev servers:', e); }
  }

  /** On boot: stops servers a crashed run of the app left behind. Only a process that is still the same one. */
  sweep(): number {
    if (!this.pidFile) return 0;
    let left: { pid?: unknown; started?: unknown }[] = [];
    try { left = JSON.parse(readFileSync(this.pidFile, 'utf8')) as typeof left; } catch { return 0; }
    let n = 0;
    for (const { pid, started } of left) {
      if (typeof pid !== 'number' || pid <= 1 || !started || startTime(pid) !== started) continue;
      if (signal(pid, 'SIGKILL')) n += 1;
    }
    this.writePids();
    return n;
  }
}
