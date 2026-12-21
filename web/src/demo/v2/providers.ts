import type { ProviderSetup, SetupProviders } from 'shared';
import type { Reply } from '../channelStage.ts';

/** What the pretend Mac starts with (?state=…), to look at every state of the connect step. */
export const STATES = ['new', 'signed-in', 'both', 'limit', 'expired', 'offline', 'plan', 'node', 'manual'] as const;
export type DemoState = (typeof STATES)[number];

/** Why a signed-in provider can't be used: what the test message ran into. */
export type FailReason = 'auth' | 'limit' | 'offline' | 'model';
export type TestResult = { ready: true } | { ready: false; reason: FailReason };

type Engine = 'claude' | 'codex';
const isEngine = (value: unknown): value is Engine => value === 'claude' || value === 'codex';
const ok = (data: unknown): Reply => ({ status: 200, data });

/** The provider half of the pretend server: install, sign in and the test message, in memory. `base` is the first
 *  demo's providers (models and commands). `signInMs` is how long the pretend sign-in in Terminal takes. */
export function createProviders(state: DemoState, base: SetupProviders, signedIn: string[] = [], onSignedIn: (engine: Engine) => void = () => {}, signInMs = 4_000) {
  const now: Record<Engine, ProviderSetup['state']> = {
    claude: state === 'new' || state === 'node' || state === 'manual' ? 'not-installed' : 'ready',
    codex: state === 'both' ? 'ready' : 'not-installed',
  };
  for (const engine of signedIn) if (isEngine(engine)) now[engine] = 'ready';
  let expired = state === 'expired';
  let offline = state === 'offline';
  let needsNode = state === 'node';

  const ready = (engine: Engine) => {
    now[engine] = 'ready';
    if (engine === 'claude') expired = false;
    onSignedIn(engine);
  };
  const info = (engine: Engine): ProviderSetup => ({
    ...base[engine], state: now[engine], automatic: state !== 'manual' && base[engine].automatic,
    ...(engine === 'codex' && needsNode && { install: 'npm install -g @openai/codex', prerequisite: { name: 'Node.js', url: 'https://nodejs.org/en/download' } }),
  });

  return {
    /** Leaving the window counts as having installed Node.js. */
    left: () => { needsNode = false; },
    /** A copied command counts as run. */
    copied: (text: string) => {
      for (const engine of ['claude', 'codex'] as const) {
        const { install, signIn } = info(engine);
        if (text === install && now[engine] === 'not-installed') now[engine] = 'sign-in-needed';
        else if (text === signIn && now[engine] !== 'not-installed') ready(engine);
      }
    },
    /** Answers the provider requests; undefined for anything else. */
    handle: (method: string, path: string, body: Record<string, unknown>): Reply | undefined => {
      if (method === 'GET' && path === 'setup/providers') return ok({ ...base, claude: info('claude'), codex: info('codex') });
      const engine = /^setup\/providers\/(\w+)\/connect$/.exec(path)?.[1];
      if (method === 'POST' && isEngine(engine)) {
        if (now[engine] === 'ready') now[engine] = 'sign-in-needed'; // its sign-in ran out
        setTimeout(() => ready(engine), signInMs);
        return ok({ ok: true });
      }
      if (method === 'POST' && path === 'setup/test') {
        const fail = (reason: FailReason) => ok({ ready: false, reason });
        if (body.engine === 'claude') {
          if (expired) return fail('auth');
          if (state === 'limit') return fail('limit');
          if (offline) { offline = false; return fail('offline'); }
          if (state === 'plan' && body.model === 'opus') return fail('model');
        }
        return ok({ ready: true });
      }
    },
  };
}
