import { useCallback, useEffect, useRef, useState } from 'react';
import type { ProviderSetup, SetupProviders } from 'shared';
import { api } from '../../api.ts';
import type { FailReason, TestResult } from './providers.ts';

export const MANAGER_ENGINES = ['claude', 'codex'] as const;
export type ManagerEngine = (typeof MANAGER_ENGINES)[number];

/** Where a provider stands. `connected` only after a real reply; `model` is the one that replied. */
export type Connection =
  | { is: 'checking' }
  | { is: 'connect'; waiting: boolean }
  | { is: 'failed'; reason: FailReason }
  | { is: 'connected'; model: string };

type Result = 'testing' | { reason: FailReason } | { model: string };

const POLL_MS = 2_500;
const POLL_FOR_MS = 5 * 60_000;

async function sendTest(engine: ManagerEngine, model: string): Promise<TestResult> {
  try {
    const reply = await fetch('/api/setup/test', { method: 'POST', body: JSON.stringify({ engine, model }) });
    return reply.ok ? await reply.json() as TestResult : { ready: false, reason: 'offline' };
  } catch {
    return { ready: false, reason: 'offline' };
  }
}

/** Installed, signed in and really replying, for Claude and Codex, from the moment setup starts (`active`). Coming
 *  back to the window checks again, and so does every few seconds while the user signs in: after `waitFor`, or while the connect window is `open`. */
export function useConnections(active: boolean, open: ManagerEngine | null) {
  const [providers, setProviders] = useState<SetupProviders | null>(null);
  const [results, setResults] = useState<Partial<Record<ManagerEngine, Result>>>({});
  const [waiting, setWaiting] = useState<ManagerEngine | null>(null);
  const [error, setError] = useState(false);
  const testing = useRef(new Set<ManagerEngine>());

  const check = useCallback(async () => {
    try { setProviders(await api.setupProviders(true)); setError(false); } catch { setError(true); }
  }, []);

  /** Tries the recommended model, then the smaller ones after it in the list, and the bigger ones last. */
  const test = useCallback(async (engine: ManagerEngine, info: ProviderSetup) => {
    if (testing.current.has(engine)) return;
    testing.current.add(engine);
    const put = (result: Result) => setResults((now) => ({ ...now, [engine]: result }));
    put('testing');
    const ids = info.models.map((m) => m.id);
    const at = Math.max(0, ids.indexOf(info.recommended ?? ''));
    const models = ids.length ? [...ids.slice(at), ...ids.slice(0, at)] : info.recommended ? [info.recommended] : [];
    let result: Result = { reason: 'model' };
    for (const model of models) {
      const reply = await sendTest(engine, model);
      if (reply.ready) { result = { model }; break; }
      result = { reason: reply.reason };
      if (reply.reason !== 'model') break;
    }
    testing.current.delete(engine);
    put(result);
  }, []);

  useEffect(() => {
    if (!active) return;
    void check();
    const again = () => void check();
    window.addEventListener('focus', again);
    return () => window.removeEventListener('focus', again);
  }, [active, check]);

  // Signed in: send the test message. Signed out again: forget what it said.
  useEffect(() => {
    if (!providers) return;
    for (const engine of MANAGER_ENGINES) {
      const ready = providers[engine].state === 'ready';
      if (ready && !results[engine]) void test(engine, providers[engine]);
      if (!ready && results[engine] && results[engine] !== 'testing') setResults((now) => ({ ...now, [engine]: undefined }));
    }
  }, [providers, results, test]);

  const connection = (engine: ManagerEngine): Connection => {
    if (!providers) return { is: 'checking' };
    if (providers[engine].state !== 'ready') return { is: 'connect', waiting: waiting === engine };
    const result = results[engine];
    if (!result || result === 'testing') return { is: 'checking' };
    return 'model' in result ? { is: 'connected', model: result.model } : { is: 'failed', reason: result.reason };
  };

  const polled = open ?? waiting;
  const settled = polled !== null && connection(polled).is === 'connected';
  useEffect(() => {
    if (!polled) return;
    if (settled) { setWaiting(null); return; }
    const started = Date.now();
    const timer = setInterval(() => {
      if (Date.now() - started > POLL_FOR_MS) setWaiting(null); else void check();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [polled, settled, check]);

  return {
    providers, error, check, connection, waitFor: setWaiting,
    retry: (engine: ManagerEngine) => { if (providers) void test(engine, providers[engine]); },
    sendTest,
  };
}
