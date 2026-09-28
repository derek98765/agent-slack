import { spawn, spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { homedir, platform, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cliBinary, runCli } from './cliProcess.ts';
import { codexBinary } from './codexRunner.ts';
import { pickTraits, portraitPrompt, type PortraitTraits } from './portraitTraits.ts';

/** Generated portraits live in <data>/portraits (synced), next to a .json of the traits they were drawn from. */
export const portraitsDir = (dataDir: string) => join(dataDir, 'portraits');
/** The only names a generated portrait may have, so a request can never reach outside the folder. */
export const GENERATED_FILE = /^gen-[0-9a-z-]+\.png$/;
/** The built-in portraits, used as style references. */
export const BUILT_IN_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'web', 'src', 'images', 'portraits');
const TIMEOUT_MS = 4 * 60_000;

/** The generated portraits' file names, oldest first (the names start with the time they were made). */
export function listGenerated(dataDir: string): string[] {
  try { return readdirSync(portraitsDir(dataDir)).filter((f) => GENERATED_FILE.test(f)).sort(); } catch { return []; }
}

/** Draws one image from `prompt` with `refs` attached, and returns the path of the PNG it made. */
export type DrawFn = (prompt: string, refs: string[], signal: AbortSignal) => Promise<string>;

const codexHome = () => process.env.CODEX_HOME ?? join(homedir(), '.codex');

/** `codex exec` with image generation: the prompt goes before `-i` (which takes every path after it). The image lands in
 *  <codex home>/generated_images/<thread id>/. */
export const codexDraw: DrawFn = async (prompt, refs, signal) => {
  const bin = codexBinary();
  if (!bin) throw new Error('The codex CLI is not installed.');
  const args = ['exec', '--json', '--skip-git-repo-check', '--sandbox', 'read-only', prompt, ...(refs.length ? ['-i', ...refs] : [])];
  const run = runCli(bin, args, { cwd: tmpdir(), signal });
  let thread: string | null = null;
  let failure: string | null = null;
  for await (const ev of run.lines) {
    if (ev.type === 'thread.started' && typeof ev.thread_id === 'string') thread = ev.thread_id;
    if (ev.type === 'turn.failed' || ev.type === 'error') failure = JSON.stringify((ev as { error?: unknown }).error ?? ev.message ?? ev);
  }
  const exit = await run.exit;
  if (signal.aborted) throw new Error('cancelled');
  const dir = thread ? join(codexHome(), 'generated_images', thread) : null;
  const pngs = dir && existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.png')).map((f) => join(dir, f)) : [];
  if (!pngs.length) throw new Error(failure ?? (exit.code ? `codex exited with ${exit.code}: ${exit.stderr.split('\n').slice(-2).join(' ')}` : 'Codex finished without making an image.'));
  return pngs.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
};

/** Resizes to the built-ins' 1024×1536 on macOS (sips); elsewhere the image is kept as it came. */
function saveAs1024x1536(src: string, dest: string) {
  if (platform() === 'darwin') {
    const r = spawnSync('sips', ['-z', '1536', '1024', src, '--out', dest], { stdio: 'ignore', timeout: 20_000 });
    if (r.status === 0 && existsSync(dest)) return;
  }
  copyFileSync(src, dest);
}

export type JobState =
  | { id: string; status: 'running'; startedAt: string }
  | { id: string; status: 'done'; portrait: string }
  | { id: string; status: 'error'; error: string }
  | { id: string; status: 'cancelled' };

/** One generation at a time. A job's result is kept until the next one starts. */
export class PortraitJobs {
  private job: JobState | null = null;
  private abort: AbortController | null = null;
  constructor(private deps: { dataDir: string; draw?: DrawFn; refsDir?: string; rand?: () => number }) {}

  /** Two random built-ins as style references. */
  private refs(): string[] {
    const dir = this.deps.refsDir ?? BUILT_IN_DIR;
    let files: string[] = [];
    try { files = readdirSync(dir).filter((f) => /\.(png|jpe?g|webp)$/i.test(f)); } catch { /* no references */ }
    const rand = this.deps.rand ?? Math.random;
    const out: string[] = [];
    while (files.length && out.length < 2) out.push(join(dir, files.splice(Math.floor(rand() * files.length), 1)[0]));
    return out;
  }

  get(id: string): JobState | null { return this.job?.id === id ? this.job : null; }

  /** Starts a job, or returns the one already running. */
  start(): JobState {
    if (this.job?.status === 'running') return this.job;
    const id = randomUUID();
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
    this.abort = abort;
    this.job = { id, status: 'running', startedAt: new Date().toISOString() };
    const traits = pickTraits(this.deps.rand);
    const prompt = portraitPrompt(traits);
    void (this.deps.draw ?? codexDraw)(prompt, this.refs(), abort.signal)
      .then((src) => ({ id, status: 'done' as const, portrait: this.save(src, traits, prompt) }))
      .catch((e: unknown) => (abort.signal.aborted && this.job?.status === 'cancelled' ? this.job
        : { id, status: 'error' as const, error: abort.signal.aborted ? 'Codex took too long. Try again.' : e instanceof Error ? e.message : String(e) }))
      .then((next) => { clearTimeout(timer); if (this.job?.id === id) this.job = next; });
    return this.job;
  }

  cancel(id: string): boolean {
    if (this.job?.id !== id || this.job.status !== 'running') return false;
    this.job = { id, status: 'cancelled' };
    this.abort?.abort();
    return true;
  }

  private save(src: string, traits: PortraitTraits, prompt: string): string {
    const dir = portraitsDir(this.deps.dataDir);
    mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15).toLowerCase();
    const name = `gen-${stamp}-${randomBytes(3).toString('hex')}`;
    saveAs1024x1536(src, join(dir, `${name}.png`));
    writeFileSync(join(dir, `${name}.json`), `${JSON.stringify({ traits, prompt, createdAt: new Date().toISOString() }, null, 2)}\n`);
    return `${name}.png`;
  }
}

// ---- Codex setup: what's missing, and installing / signing in for the user

export interface CodexSetup { needs: 'install' | 'login' | null; reason: string | null; installCommand: string }

/** Homebrew when it's there (as the engine cards suggest), else npm. */
export function installCommand(): { bin: string; args: string[]; text: string } {
  const brew = cliBinary('brew', 'BREW_BIN');
  return brew ? { bin: brew, args: ['install', 'codex'], text: 'brew install codex' } : { bin: 'npm', args: ['install', '-g', '@openai/codex'], text: 'npm install -g @openai/codex' };
}

/** Whether codex is installed and signed in, asked fresh (the engines probe is cached for a minute). */
export function codexSetup(): CodexSetup {
  const bin = codexBinary();
  const cmd = installCommand().text;
  if (!bin) return { needs: 'install', reason: 'The Codex CLI is not installed.', installCommand: cmd };
  const r = spawnSync(bin, ['login', 'status'], { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'pipe'] });
  if (r.error) return { needs: 'install', reason: `codex could not run: ${r.error.message}`, installCommand: cmd };
  const out = `${r.stdout ?? ''}\n${r.stderr ?? ''}`;
  const loggedIn = /logged in/i.test(out) && !/not logged in/i.test(out);
  return loggedIn ? { needs: null, reason: null, installCommand: cmd } : { needs: 'login', reason: 'Codex is installed but not signed in.', installCommand: cmd };
}

/** Runs the install command; resolves with its exit code and the tail of its output. */
export function installCodex(): Promise<{ ok: boolean; output: string }> {
  const { bin, args } = installCommand();
  return new Promise((resolve) => {
    let output = '';
    const child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, HOMEBREW_NO_AUTO_UPDATE: '1' } });
    const add = (d: Buffer) => { output = (output + d.toString()).slice(-4000); };
    child.stdout.on('data', add);
    child.stderr.on('data', add);
    const timer = setTimeout(() => child.kill('SIGTERM'), 10 * 60_000);
    child.on('error', (e) => { clearTimeout(timer); resolve({ ok: false, output: `${output}\n${e.message}`.trim() }); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ ok: code === 0, output: output.trim() }); });
  });
}

/** `codex login` opens the browser and waits for the sign-in to come back; it runs on its own until then. */
export function startCodexLogin(): boolean {
  const bin = codexBinary();
  if (!bin) return false;
  const child = spawn(bin, ['login'], { stdio: 'ignore', detached: true });
  child.on('error', () => { /* reported by the next codexSetup() */ });
  child.unref();
  return true;
}
