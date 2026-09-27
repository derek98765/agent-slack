import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { ENGINES, type CliEngineInfo, type EnginesInfo } from 'shared';
import { codexBinary } from './codexRunner.ts';
import { grokBinary } from './grokRunner.ts';
import { mindsBinary, probeMinds } from './minds.ts';
import { forgetMindsCache } from './mindsRunner.ts';

const TTL_MS = 60_000;
let cached: { at: number; info: EnginesInfo } | null = null;

/** Where Codex keeps its settings, login and model list. */
const codexHome = () => process.env.CODEX_HOME ?? join(homedir(), '.codex');

/** The models Codex offers in its picker (the ones it doesn't hide), from its local cache. */
export function codexModels(home = codexHome()): { id: string; label: string }[] {
  try {
    const raw = JSON.parse(readFileSync(join(home, 'models_cache.json'), 'utf8')) as { models?: unknown };
    const list = Array.isArray(raw.models) ? raw.models : Array.isArray(raw) ? raw : [];
    return (list as Record<string, unknown>[])
      .filter((m) => typeof m.slug === 'string' && m.visibility !== 'hide')
      .map((m) => ({ id: m.slug as string, label: typeof m.display_name === 'string' ? m.display_name : (m.slug as string) }));
  } catch { return []; }
}

/** stdout and stderr together: codex prints some answers (like `login status`) on stderr. Throws if it can't run. */
function run(bin: string, args: string[]): string {
  const r = spawnSync(bin, args, { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'pipe'] });
  if (r.error) throw r.error;
  return `${r.stdout ?? ''}\n${r.stderr ?? ''}`.trim();
}

/** `grok models`: signed in or not (and how), the default model and the list. */
export function parseGrokModels(out: string): { authMode: string | null; models: { id: string; label: string }[] } {
  const authMode = /not authenticated|not signed in|not logged in/i.test(out) ? null
    : /XAI_API_KEY|api key/i.test(out) ? 'api-key' : /logged in with ([^\s.]+(?:\.[a-z]+)?)/i.exec(out)?.[1] ?? (/logged in/i.test(out) ? 'unknown' : null);
  const models = [...out.matchAll(/^\s*[*-]\s+(\S+)(\s+\(default\))?\s*$/gm)].map((m) => ({ id: m[1], label: m[2] ? `${m[1]} (default)` : m[1] }));
  return { authMode, models };
}

/** The Grok CLI: installed, which version, signed in, and its models. */
export function probeGrok(bin: string | undefined): CliEngineInfo {
  const install = `The grok CLI is not installed (${ENGINES.grok.install}, or set GROK_BIN).`;
  if (!bin) return { available: false, version: null, authMode: null, models: [], reason: install };
  try {
    const version = /grok\s+(\d\S*)/.exec(run(bin, ['--version']))?.[1] ?? null;
    const { authMode, models } = parseGrokModels(run(bin, ['models']));
    return { available: !!authMode, version, authMode, models, reason: authMode ? null : 'Grok is installed but not signed in. Run `grok login` in a terminal.' };
  } catch (e) {
    return { available: false, version: null, authMode: null, models: [], reason: `grok could not run: ${e instanceof Error ? e.message : String(e)}` };
  }
}

/** Probes the coding CLIs and the minds CLI: installed, which version, signed in; and the user's Minds. Cached for a
 *  minute (it spawns processes). Tests pass the binaries (undefined = not installed). */
export function enginesInfo(opts: { fresh?: boolean; bin?: string | undefined; home?: string; mindsBin?: string | undefined; grokBin?: string | undefined } = {}): EnginesInfo {
  if (!opts.fresh && cached && Date.now() - cached.at < TTL_MS) return cached.info;
  const bin = 'bin' in opts ? opts.bin : codexBinary();
  let codex: EnginesInfo['codex'];
  if (!bin) {
    codex = { available: false, version: null, authMode: null, models: [], reason: 'The codex CLI is not installed (brew install codex, or set CODEX_BIN).' };
  } else {
    try {
      const version = /codex-cli\s+(\S+)/.exec(run(bin, ['--version']))?.[1] ?? null;
      const status = run(bin, ['login', 'status']);
      const loggedIn = /logged in/i.test(status) && !/not logged in/i.test(status);
      const authMode = !loggedIn ? null : /chatgpt/i.test(status) ? 'chatgpt' : /api key/i.test(status) ? 'api-key' : 'unknown';
      codex = {
        available: loggedIn, version, authMode, models: codexModels(opts.home),
        reason: loggedIn ? null : 'Codex is installed but not logged in. Run `codex login` in a terminal.',
      };
    } catch (e) {
      codex = { available: false, version: null, authMode: null, models: [], reason: `codex could not run: ${e instanceof Error ? e.message : String(e)}` };
    }
  }
  const m = probeMinds('mindsBin' in opts ? opts.mindsBin : mindsBinary());
  const minds: EnginesInfo['minds'] = { available: m.ok, version: m.version, minds: m.minds, reason: m.reason };
  if (opts.fresh) forgetMindsCache();
  const grok = probeGrok('grokBin' in opts ? opts.grokBin : grokBinary());
  const info: EnginesInfo = { codex, grok, minds };
  cached = { at: Date.now(), info };
  return info;
}
