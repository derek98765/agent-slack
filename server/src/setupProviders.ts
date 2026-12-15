import { execFile, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { AGENT_ENGINES, CLAUDE_MODELS, ENGINES, MUSE_INSTALL, type AgentEngine } from 'shared';
import { cliBinary, runCli } from './cliProcess.ts';
import { codexBinary } from './codexRunner.ts';
import type { ProviderSetup, SetupProviders } from 'shared';

const execute = promisify(execFile);
export const SETUP_MODELS = { claude: 'opus', codex: 'gpt-6.2-sol' } as const;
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

/** Signed in counts as ready even on the copy bundled with the app; otherwise the user's own CLI says whether Claude
 *  is installed, so their terminal knows the `claude` command. */
export function claudeSetupStatus(bin = claudeSetupBinary(), onPath = !!cliBinary('claude', 'CLAUDE_BIN')): ProviderSetup {
  const base = { models: [...CLAUDE_MODELS], recommended: SETUP_MODELS.claude, ...providerCommands('claude') };
  if (!bin) return { state: 'not-installed', ...base };
  const check = spawnSync(bin, ['auth', 'status', '--json'], { encoding: 'utf8', timeout: 6000, maxBuffer: 200_000 });
  let authenticated = false;
  try {
    authenticated = (JSON.parse(check.stdout) as { loggedIn?: boolean }).loggedIn === true;
  } catch {
    // The CLI may not be able to read its credentials or may be unable to run.
  }
  return { state: authenticated ? 'ready' : onPath ? 'sign-in-needed' : 'not-installed', ...base };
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

/** Whether `npm` is there. An app opened from Finder has a short PATH, so the usual install folders count too. */
export function hasNpm(): boolean {
  return !!cliBinary('npm', 'NPM_BIN') || ['/opt/homebrew/bin', '/usr/local/bin'].some((dir) => existsSync(join(dir, 'npm')));
}

/** What the user runs to install and sign in to a provider, on the machine the server (and so the CLI) runs on. */
export function providerCommands(engine: AgentEngine, platform: NodeJS.Platform = process.platform, hasBrew = !!cliBinary('brew', 'BREW_BIN'), npmReady = hasNpm()): Pick<ProviderSetup, 'install' | 'signIn' | 'shell' | 'prerequisite' | 'automatic'> {
  const windows = platform === 'win32';
  const install: Record<AgentEngine, string> = {
    claude: windows ? 'irm https://claude.ai/install.ps1 | iex' : hasBrew ? 'brew install --cask claude-code' : 'curl -fsSL https://claude.ai/install.sh | bash',
    codex: !windows && hasBrew ? 'brew install codex' : 'npm install -g @openai/codex',
    gemini: windows ? 'irm https://antigravity.google/cli/install.ps1 | iex' : 'curl -fsSL https://antigravity.google/cli/install.sh | bash',
    grok: 'npm install -g @xai-official/grok',
    muse: windows ? MUSE_INSTALL.windows : MUSE_INSTALL.unix,
    minds: 'npm install -g @animocabrands/minds-cli',
  };
  const signIn: Record<AgentEngine, string> = {
    claude: 'claude auth login',
    codex: 'codex login',
    gemini: 'agy',
    grok: 'grok login',
    muse: 'muse',
    // Minds takes an API key, which the app reads from here.
    minds: windows ? 'setx MINDS_BUILDER_API_KEY "YOUR_KEY"' : "echo 'export MINDS_BUILDER_API_KEY=YOUR_KEY' >> ~/.zshenv",
  };
  const prerequisite = install[engine].startsWith('npm ') && !npmReady ? { name: 'Node.js', url: 'https://nodejs.org/en/download' } : null;
  return { install: install[engine], signIn: signIn[engine], shell: windows ? 'PowerShell' : 'Terminal', prerequisite, automatic: platform === 'darwin' };
}

const OPEN_SETUP_TERMINAL = [
  'on run argv',
  'tell application "Terminal"',
  'do script (item 1 of argv)',
  'activate',
  'end tell',
  'end run',
];

export async function startProviderSetup(engine: AgentEngine): Promise<{ ok: true } | { error: string }> {
  if (process.platform !== 'darwin') return { error: 'Open the manual steps to set up this provider.' };

  const info = (await setupProviders(true))[engine];
  if (info.state === 'ready') return { error: 'This provider is already connected.' };
  const needsInstall = info.state === 'not-installed';
  if (needsInstall && info.prerequisite) return { error: `Install ${info.prerequisite.name} first, then check again.` };

  const commands = [];
  if (needsInstall) commands.push(info.install);
  // The Minds command contains a placeholder. The user supplies the key through the manual steps.
  if (engine !== 'minds') commands.push(info.signIn);
  if (!commands.length) return { error: 'Open the manual steps to add your API key.' };

  const script = `export PATH="$PATH:$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin"\n${commands.join(' && ')}`;
  const quoted = `'${script.replaceAll("'", "'\\''")}'`;
  await execute('/usr/bin/osascript', [...OPEN_SETUP_TERMINAL.flatMap((line) => ['-e', line]), `/bin/bash -o pipefail -c ${quoted}`], { timeout: 15_000 });
  return { ok: true };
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
