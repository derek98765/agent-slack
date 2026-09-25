import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createServer, connect } from 'node:net';
import { join } from 'node:path';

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

export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address() as { port: number };
      srv.close(() => resolve(port));
    });
  });
}

const portOpen = (port: number) => new Promise<boolean>((resolve) => {
  const s = connect(port, '127.0.0.1');
  s.once('connect', () => { s.destroy(); resolve(true); });
  s.once('error', () => resolve(false));
});

// eslint-disable-next-line no-control-regex
const stripAnsi = (s: string) => s.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');
const LOCAL_URL = /https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0):\d+\/?/;

/** The first localhost URL a server printed ("Local: http://localhost:5174/"), with 0.0.0.0 made reachable. */
export function urlFromLog(log: string): string | null {
  const m = LOCAL_URL.exec(stripAnsi(log));
  return m ? m[0].replace('0.0.0.0', 'localhost') : null;
}

interface Running { key: string; cwd: string; name: string; proc: ChildProcess | null; log: string; ready: Promise<string> }

export interface DevServerStart { url: string; name: string; reused: boolean; others: string[] }

/** Dev servers the app started for agents: one per folder and configuration, kept until the app stops. */
export class DevServers {
  private running = new Map<string, Running>();

  constructor(private readonly timeoutMs = 90_000) {}

  /** Starts (or reuses) a dev server in `cwd` on a free port (passed as PORT) and resolves with its URL. */
  async start(cwd: string, name?: string): Promise<DevServerStart> {
    const all = devCommands(cwd);
    if (!all.length) throw new Error(`No dev server found in ${cwd}: add a .claude/launch.json configuration or a "dev" script to package.json.`);
    const cmd = name ? all.find((c) => c.name === name) : all[0];
    if (!cmd) throw new Error(`No dev server named "${name}". Available: ${all.map((c) => c.name).join(', ')}.`);
    const others = all.filter((c) => c !== cmd).map((c) => c.name);
    const key = `${cwd}\n${cmd.name}`;
    const existing = this.running.get(key);
    if (existing) {
      try { return { url: await existing.ready, name: cmd.name, reused: true, others }; } catch { this.running.delete(key); }
    }
    if (cmd.url) return { url: cmd.url, name: cmd.name, reused: true, others };

    const port = await freePort();
    const proc = spawn(cmd.command, cmd.args, {
      cwd, detached: true, stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, ...cmd.env, PORT: String(port), BROWSER: 'none', FORCE_COLOR: '0' },
    });
    const run: Running = { key, cwd, name: cmd.name, proc, log: '', ready: Promise.resolve('') };
    const onData = (b: Buffer) => { run.log = (run.log + b.toString()).slice(-20_000); };
    proc.stdout?.on('data', onData);
    proc.stderr?.on('data', onData);
    run.ready = new Promise<string>((resolve, reject) => {
      const started = Date.now();
      const tail = () => stripAnsi(run.log).trim().split('\n').slice(-25).join('\n');
      let done = false;
      const finish = (err: Error | null, url?: string) => {
        if (done) return;
        done = true;
        clearInterval(timer);
        if (err) { this.stop(key); reject(err); } else resolve(url!);
      };
      proc.once('error', (e) => finish(new Error(`Could not run ${cmd.command}: ${e.message}`)));
      proc.once('exit', (code) => finish(new Error(`The dev server exited (code ${code}) before it was ready. Its output:\n${tail()}`)));
      const timer = setInterval(async () => {
        const printed = urlFromLog(run.log);
        if (printed) return finish(null, printed);
        if (await portOpen(port)) return finish(null, `http://localhost:${port}/`);
        if (Date.now() - started > this.timeoutMs) finish(new Error(`The dev server was not ready after ${this.timeoutMs / 1000}s. Its output:\n${tail()}`));
      }, 300);
    });
    this.running.set(key, run);
    return { url: await run.ready, name: cmd.name, reused: false, others };
  }

  list(): { cwd: string; name: string }[] {
    return [...this.running.values()].map((r) => ({ cwd: r.cwd, name: r.name }));
  }

  stop(key: string): void {
    const r = this.running.get(key);
    this.running.delete(key);
    // Kill the whole process group: `npm run dev` spawns the real server as a child.
    if (r?.proc?.pid && r.proc.exitCode === null) { try { process.kill(-r.proc.pid, 'SIGTERM'); } catch { /* already gone */ } }
  }

  stopAll(): void {
    for (const key of [...this.running.keys()]) this.stop(key);
  }
}
