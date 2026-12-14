import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { CODEX_EFFORTS, ENGINES, MUSE_MODELS, type CliEngineInfo, type CliModel, type CodexEffort, type EnginesInfo } from 'shared';
import { codexBinary } from './codexRunner.ts';
import { GEMINI_MODELS, geminiBinary } from './geminiRunner.ts';
import { grokBinary } from './grokRunner.ts';
import { museBinary } from './museRunner.ts';
import { mindsBinary, probeMinds } from './minds.ts';
import { forgetMindsCache } from './mindsRunner.ts';

const TTL_MS = 60_000;
let cached: { at: number; info: EnginesInfo } | null = null;

/** Where Codex keeps its settings, login and model list. */
const codexHome = () => process.env.CODEX_HOME ?? join(homedir(), '.codex');

/** A cached model's `supported_reasoning_levels` (`[{ effort }]`) as the levels the app knows, or none when it lists none. */
const modelEfforts = (levels: unknown): { efforts?: CodexEffort[] } => {
  const listed = Array.isArray(levels) ? levels.map((l) => (l as { effort?: unknown } | null)?.effort) : [];
  const efforts = CODEX_EFFORTS.map((x) => x.id).filter((id) => listed.includes(id));
  return efforts.length ? { efforts } : {};
};

/** The models Codex offers in its picker (the ones it doesn't hide), with their reasoning effort levels, from its local cache. */
export function codexModels(home = codexHome()): CliModel[] {
  try {
    const raw = JSON.parse(readFileSync(join(home, 'models_cache.json'), 'utf8')) as { models?: unknown };
    const list = Array.isArray(raw.models) ? raw.models : Array.isArray(raw) ? raw : [];
    return (list as Record<string, unknown>[])
      .filter((m) => typeof m.slug === 'string' && m.visibility !== 'hide')
      .map((m) => ({ id: m.slug as string, label: typeof m.display_name === 'string' ? m.display_name : (m.slug as string), ...modelEfforts(m.supported_reasoning_levels) }));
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

/** KEY=value lines of a .env file (no expansion); {} when it can't be read. */
function readEnvFile(file: string): Record<string, string> {
  try {
    return Object.fromEntries(readFileSync(file, 'utf8').split('\n').map((l) => /^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(l))
      .filter((m): m is RegExpExecArray => !!m).map((m) => [m[1], m[2].replace(/^(['"])(.*)\1$/, '$2')]));
  } catch { return {}; }
}

/** How the Gemini CLI signs in: an API key or Vertex/Code Assist in the environment, else the login saved in
 *  `<home>/settings.json` (a Google login also needs its saved credentials). Null = not signed in. */
export function geminiAuth(home: string, processEnv: NodeJS.ProcessEnv = process.env): string | null {
  // Gemini also loads <home>/.env (values already in the environment win).
  const env = { ...readEnvFile(join(home, '.env')), ...processEnv };
  if (env.GEMINI_API_KEY || env.GOOGLE_API_KEY) return 'api-key';
  // Vertex AI needs Google Cloud credentials: an API key, or the gcloud application-default login.
  if (env.GOOGLE_GENAI_USE_VERTEXAI === 'true') {
    const adc = env.GOOGLE_APPLICATION_CREDENTIALS ?? join(homedir(), '.config', 'gcloud', 'application_default_credentials.json');
    try { readFileSync(adc); return 'vertex-ai'; } catch { /* fall through to a saved login */ }
  }
  if (env.GOOGLE_GENAI_USE_GCA === 'true') return 'oauth-personal';
  let type: unknown;
  try { type = (JSON.parse(readFileSync(join(home, 'settings.json'), 'utf8')) as { security?: { auth?: { selectedType?: unknown } } }).security?.auth?.selectedType; } catch { return null; }
  if (typeof type !== 'string' || !type) return null;
  if (type === 'oauth-personal') { try { readFileSync(join(home, 'oauth_creds.json')); } catch { return null; } }
  return type;
}

/** The Gemini CLI: installed, which version, signed in. Its models are its aliases plus the full names it offers. */
export function probeGemini(bin: string | undefined, home = process.env.GEMINI_CLI_HOME ?? join(homedir(), '.gemini'), env: NodeJS.ProcessEnv = process.env): CliEngineInfo {
  const install = `The gemini CLI is not installed (${ENGINES.gemini.install}, or set GEMINI_BIN).`;
  if (!bin) return { available: false, version: null, authMode: null, models: [], reason: install };
  try {
    const version = /(\d+\.\d+\.\d+\S*)/.exec(run(bin, ['--version']))?.[1] ?? null;
    const authMode = geminiAuth(home, env);
    const vertex = !authMode && ({ ...readEnvFile(join(home, '.env')), ...env }).GOOGLE_GENAI_USE_VERTEXAI === 'true';
    const reason = authMode ? null : vertex
      ? 'Gemini is set to use Vertex AI but has no Google Cloud login. Run `gcloud auth application-default login` in a terminal, or set GOOGLE_API_KEY.'
      : 'Gemini is installed but not signed in. Run `gemini` in a terminal and sign in, or set GEMINI_API_KEY.';
    return { available: !!authMode, version, authMode, models: GEMINI_MODELS, reason };
  } catch (e) {
    return { available: false, version: null, authMode: null, models: [], reason: `gemini could not run: ${e instanceof Error ? e.message : String(e)}` };
  }
}

/** Muse Code's saved sign-in may point to the OS keychain. Use the CLI's metadata without loading that credential. */
export function museAuth(env: NodeJS.ProcessEnv = process.env): string | null {
  if (env.META_API_KEY?.trim()) return 'api-key';
  try {
    const path = join(env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'muse', 'auth.json');
    const { providers } = JSON.parse(readFileSync(path, 'utf8')) as { providers?: { meta?: { mechanism?: string } } };
    const mechanism = providers?.meta?.mechanism;
    if (mechanism === 'oauth') return 'browser';
    if (mechanism === 'api_key' || mechanism === 'api-key') return 'api-key';
  } catch { /* The CLI has not saved a sign-in. */ }
  return null;
}

export function probeMuse(bin: string | undefined): CliEngineInfo {
  const models = MUSE_MODELS;
  const unavailable = (reason: string): CliEngineInfo => ({ available: false, version: null, authMode: null, models, reason });
  if (!bin) return unavailable('Muse Code is not installed. Install it from https://dev.meta.ai/docs/muse-code or set MUSE_BIN.');
  const check = spawnSync(bin, ['--version'], {
    encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, MUSE_NO_AUTO_UPDATE: '1' },
  });
  if (check.status !== 0) return unavailable('Muse Code could not start. Run `muse --version` in a terminal.');
  const version = /\b\d+\.\d+\.\d+\S*/.exec(check.stdout + '\n' + check.stderr)?.[0] ?? null;
  const authMode = museAuth();
  return { available: !!authMode, version, authMode, models, reason: authMode ? null : 'Muse Code is installed but signed out. Run `muse` in a terminal and sign in.' };
}

/** Probes the coding CLIs and the minds CLI: installed, which version, signed in; and the user's Minds. Cached for a
 *  minute (it spawns processes). Tests pass the binaries (undefined = not installed). */
export function enginesInfo(opts: { fresh?: boolean; bin?: string | undefined; home?: string; mindsBin?: string | undefined; grokBin?: string | undefined; geminiBin?: string | undefined; museBin?: string | undefined } = {}): EnginesInfo {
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
  const gemini = probeGemini('geminiBin' in opts ? opts.geminiBin : geminiBinary());
  const muse = probeMuse('museBin' in opts ? opts.museBin : museBinary());
  const info: EnginesInfo = { codex, gemini, grok, muse, minds };
  cached = { at: Date.now(), info };
  return info;
}
