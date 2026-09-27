import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { AGENT_FILE, writtenByApp } from './agents.ts';

/** A CLI's binary: `$<envVar>`, else the first `name` on PATH. npm puts node_modules/.bin first on PATH, so those
 *  entries are skipped (a bundled copy is never the user's install). */
export function cliBinary(name: string, envVar: string): string | undefined {
  if (process.env[envVar]) return process.env[envVar];
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    if (!dir || dir.includes('node_modules')) continue;
    const p = join(dir, name);
    if (existsSync(p)) return p;
  }
  return undefined;
}

export interface CliRun {
  /** Each stdout line that parses as a JSON object, in order. */
  lines: AsyncGenerator<Record<string, unknown>>;
  /** Resolves when the process has exited: its exit code (null when killed), the tail of stderr, and the terminal
   *  prompt it was stopped at (`waitsOn`), if any. */
  exit: Promise<{ code: number | null; stderr: string; prompt?: string }>;
}

/** Spawns a headless CLI turn with stdin closed. The abort signal kills it (TERM, then KILL after 3s) so Stop never
 *  waits on the model. `waitsOn` matches a terminal prompt the CLI may print (a sign-in page, a y/n; on either stream):
 *  nobody can answer it, so the process is stopped and `exit.prompt` says what it wanted. */
export function runCli(bin: string, args: string[], opts: { cwd: string; env?: NodeJS.ProcessEnv; signal?: AbortSignal; waitsOn?: RegExp }): CliRun {
  // Its own process group, so Stop also ends the commands it started (they would keep the output pipe open).
  const child = spawn(bin, args, { cwd: opts.cwd, env: { ...process.env, ...opts.env }, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  const signalGroup = (sig: NodeJS.Signals) => { try { process.kill(-child.pid!, sig); } catch { try { child.kill(sig); } catch { /* gone */ } } };
  let stderr = '';
  let prompt: string | undefined;
  child.stderr.setEncoding('utf8');
  /** Stops the process if `text` (output that isn't an event) shows a prompt nobody can answer. */
  const watch = (text: string) => {
    const m = opts.waitsOn && !prompt ? opts.waitsOn.exec(text) : null;
    if (m) { prompt = text.slice(Math.max(0, text.lastIndexOf('\n', m.index) + 1)).split('\n')[0].trim() || m[0]; kill(); }
  };
  child.stderr.on('data', (d: string) => { stderr = (stderr + d).slice(-8000); watch(stderr); });
  let killed = false;
  const kill = () => {
    if (killed || !child.pid) return;
    killed = true;
    signalGroup('SIGTERM');
    setTimeout(() => signalGroup('SIGKILL'), 3000).unref();
  };
  if (opts.signal?.aborted) kill();
  else opts.signal?.addEventListener('abort', kill, { once: true });
  const exit = new Promise<{ code: number | null; stderr: string; prompt?: string }>((resolve) => {
    child.on('error', (e) => { stderr += `\n${e.message}`; });
    child.on('close', (code) => { opts.signal?.removeEventListener('abort', kill); resolve({ code, stderr: stderr.trim(), ...(prompt ? { prompt } : {}) }); });
  });
  async function* lines(): AsyncGenerator<Record<string, unknown>> {
    let buf = '';
    child.stdout.setEncoding('utf8');
    for await (const chunk of child.stdout as AsyncIterable<string>) {
      buf += chunk;
      if (!buf.trimStart().startsWith('{')) watch(buf); // a prompt has no newline after it
      let nl: number;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        const obj = parseLine(line);
        if (obj) yield obj;
        else if (line) watch(line);
      }
    }
    const obj = parseLine(buf.trim());
    if (obj) yield obj;
  }
  return { lines: lines(), exit };
}

function parseLine(line: string): Record<string, unknown> | null {
  if (!line.startsWith('{')) return null;
  try { const v = JSON.parse(line) as unknown; return v && typeof v === 'object' ? (v as Record<string, unknown>) : null; } catch { return null; }
}

/** The coding CLIs have no approval step, so one could rewrite its own AGENT.md (say, to lift its sandbox). Call before
 *  the turn; the returned function puts the file back afterwards unless the app itself wrote the change. */
export function guardAgentFile(memoryDir: string, label: string): () => void {
  const agentFile = join(memoryDir, AGENT_FILE);
  const before = existsSync(agentFile) ? readFileSync(agentFile, 'utf8') : null;
  return () => {
    const after = before !== null && existsSync(agentFile) ? readFileSync(agentFile, 'utf8') : null;
    // A change the app made meanwhile (the user saving the agent) is kept; anything else came from the agent.
    if (before !== null && after !== null && after !== before && !writtenByApp(agentFile, after)) {
      writeFileSync(agentFile, before);
      console.warn(`${label} changed its AGENT.md; the change was reverted. Edit agents in the app.`);
    }
  };
}

const MAX_OUTPUT = 20_000;
/** Tool output is clipped before it's stored: a long log would bloat the message. */
export const clipOutput = (s: string) => (s.length > MAX_OUTPUT ? `${s.slice(0, MAX_OUTPUT)}\n… (${s.length - MAX_OUTPUT} more characters)` : s);
