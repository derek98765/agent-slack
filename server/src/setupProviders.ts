import { execFile, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { AGENT_ENGINES, CLAUDE_MODELS, ENGINES, type AgentEngine } from 'shared';
import { cliBinary, runCli } from './cliProcess.ts';
import { codexBinary } from './codexRunner.ts';
import type { ProviderSetup, SetupProviders } from 'shared';

const execute = promisify(execFile);
export const SETUP_MODELS = { claude: 'sonnet', codex: 'gpt-6.2-sol' } as const;
export type SetupEngine = keyof typeof SETUP_MODELS;

export function claudeSetupBinary(): string | undefined {
  const require = createRequire(import.meta.url);
  try {
    const packageName = `@anthropic-ai/claude-agent-sdk-${process.platform}-${process.arch}`;
    const file = join(dirname(require.resolve(`${packageName}/package.json`)), process.platform === 'win32' ? 'claude.exe' : 'claude');
    if (existsSync(file)) return file;
  } catch {
    // Platform package is optional. A standalone installation can supply the CLI.
  }
  return cliBinary('claude', 'CLAUDE_BIN');
}

export function claudeSetupStatus(bin = claudeSetupBinary()): ProviderSetup {
  const models = [...CLAUDE_MODELS];
  if (!bin) return { state: 'not-installed', models, recommended: SETUP_MODELS.claude, fix: providerFix('claude', 'not-installed') };
  const check = spawnSync(bin, ['auth', 'status', '--json'], { encoding: 'utf8', timeout: 6000, maxBuffer: 200_000 });
  let authenticated = false;
  try {
    authenticated = (JSON.parse(check.stdout) as { loggedIn?: boolean }).loggedIn === true;
  } catch {
    // The CLI may not be able to read its credentials or may be unable to run.
  }
  return {
    state: authenticated ? 'ready' : 'sign-in-needed',
    models,
    recommended: SETUP_MODELS.claude,
    fix: authenticated ? null : 'claude auth login',
  };
}

let cachedProviders: { at: number; value: SetupProviders } | undefined;
let checking: Promise<SetupProviders> | undefined;

export function setupProviders(fresh = false): Promise<SetupProviders> {
  if (checking) return checking;
  if (!fresh && cachedProviders && Date.now() - cachedProviders.at < 60_000) return Promise.resolve(cachedProviders.value);
  // The existing CLI probes use short synchronous commands. Run them off the app server's event loop.
  const script = fileURLToPath(new URL('./setupProbe.ts', import.meta.url));
  checking = execute(process.execPath, ['--import', 'tsx', script], { timeout: 55_000, maxBuffer: 200_000 })
    .then(({ stdout }) => {
      const value = JSON.parse(stdout) as SetupProviders;
      cachedProviders = { at: Date.now(), value };
      return value;
    }).finally(() => { checking = undefined; });
  return checking;
}

export function readyAlternativeProviders(current: AgentEngine): string[] {
  const status = cachedProviders?.value;
  if (!status || Date.now() - (cachedProviders?.at ?? 0) >= 60_000) return [];
  return AGENT_ENGINES.filter((id) => id !== current && status[id].state === 'ready').map((id) => ENGINES[id].short);
}

export function isSetupEngine(value: unknown): value is SetupEngine {
  return value === 'claude' || value === 'codex';
}

/** The command that fixes a provider, for the machine the server (and so the CLI) runs on. Windows has no Homebrew. */
export function providerFix(engine: AgentEngine, state: ProviderSetup['state'], platform: NodeJS.Platform = process.platform): string | null {
  if (state === 'ready') return null;
  const install: Record<AgentEngine, string> = {
    claude: platform === 'win32' ? 'irm https://claude.ai/install.ps1 | iex' : 'brew install --cask claude-code',
    codex: platform === 'win32' ? 'npm install -g @openai/codex' : 'brew install codex',
    gemini: 'npm install -g @google/gemini-cli',
    grok: 'npm install -g @xai-official/grok',
    minds: 'npm install -g @animocabrands/minds-cli',
  };
  const signIn: Record<AgentEngine, string> = {
    claude: 'claude auth login',
    codex: 'codex login',
    gemini: 'gemini',
    grok: 'grok login',
    minds: 'Set MINDS_BUILDER_API_KEY for the app server.',
  };
  return state === 'not-installed' ? install[engine] : signIn[engine];
}

/** An isolated, one-line real prompt. It discards sessions and loads no user-configured tools or skills. */
export async function verifySetupProvider(engine: SetupEngine, model: string, signal?: AbortSignal): Promise<{ ready: true } | { error: string }> {
  const binary = engine === 'claude' ? claudeSetupBinary() : codexBinary();
  if (!binary) return { error: `${engine === 'claude' ? 'Claude' : 'Codex'} could not start. Install it and check again.` };
  const cwd = mkdtempSync(join(tmpdir(), 'agent-slack-provider-'));
  const prompt = 'Reply with only READY.';
  const args = engine === 'claude'
    ? ['-p', '--output-format', 'json', '--no-session-persistence', '--setting-sources', '', '--strict-mcp-config', '--tools', '', '--model', model, '--', prompt]
    : ['exec', '--ephemeral', '--ignore-user-config', '--sandbox', 'read-only', '--skip-git-repo-check', '--json', '--model', model, '--', prompt];
  try {
    const timeout = AbortSignal.timeout(30_000);
    const run = runCli(binary, args, { cwd, signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
    let ready = false;
    let failure = '';
    for await (const event of run.lines) {
      if (engine === 'claude' && event.type === 'result') {
        ready ||= event.is_error !== true && typeof event.result === 'string' && /^READY[.!]?$/i.test(event.result.trim());
        if (typeof event.result === 'string') failure = event.result;
      } else if (engine === 'codex' && event.type === 'item.completed') {
        const item = event.item as { type?: string; text?: string } | undefined;
        ready ||= item?.type === 'agent_message' && /^READY[.!]?$/i.test(item.text?.trim() ?? '');
      } else if (event.type === 'turn.failed' || event.type === 'error') {
        const err = event.error as { message?: string } | undefined;
        failure = err?.message ?? (typeof event.message === 'string' ? event.message : '');
      }
    }
    const exit = await run.exit;
    if (exit.code === 0 && ready) return { ready: true };
    if (timeout.aborted) return { error: 'The provider did not respond in time. Check your connection and try again.' };
    const details = failure + exit.stderr;
    if (/sign in|log(?:ged)? in|401|unauthorized|authentication/i.test(details)) return { error: 'The provider rejected the current sign-in. Sign in again and retry.' };
    if (/model.*(?:not found|not supported|unavailable)|does not exist/i.test(details)) return { error: 'The provider could not use this model. Choose another model and retry.' };
    if (/rate limit|usage limit|quota|429/i.test(details)) return { error: 'The provider hit a usage limit. Wait a moment or choose another provider.' };
    return { error: 'The provider could not complete a reply. Check its sign-in, model and connection, then retry.' };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}
