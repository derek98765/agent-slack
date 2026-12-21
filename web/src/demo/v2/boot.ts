/** The first-run demo (/demo.html): the proposed setup screens (FirstRunV2.tsx) in front of the real app, with a
 *  pretend server in the page. The fakes go in before any app code loads (hence the dynamic import), so nothing reaches
 *  the API, a model, Terminal or this browser's saved settings.
 *  It always opens on Welcome. With ?resume a reload carries on where you were, as the real app would.
 *  Claude starts connected; ?state= picks another start (STATES in providers.ts; `new` has nothing connected); ?step= opens greeting, connect
 *  or customize, or skips setup: `guided` is the first chat and `empty` the empty app. ?speed=2 plays the team round
 *  twice as fast. */
import type { SetupProviders } from 'shared';
import { createBackend } from '../backend.ts';
import { clearProgress, readProgress, saveProgress } from './progress.ts';
import { createProviders, STATES } from './providers.ts';

const params = new URLSearchParams(location.search);
if (!params.has('resume')) clearProgress();
const state = STATES.find((s) => s === params.get('state')) ?? 'signed-in';
const step = (['greeting', 'connect', 'customize'] as const).find((s) => s === params.get('step'));
if (step) saveProgress({ view: step });
const past = (['guided', 'empty'] as const).find((s) => s === params.get('step'));
const speed = Math.min(4, Math.max(0.5, Number(params.get('speed')) || 1));
const progress = readProgress();

// Settings live in memory: the real app on this origin keeps its own.
const saved = new Map<string, string>();
const memory: Storage = {
  get length() { return saved.size; },
  clear: () => saved.clear(),
  getItem: (k) => saved.get(k) ?? null,
  key: (i) => [...saved.keys()][i] ?? null,
  removeItem: (k) => { saved.delete(k); },
  setItem: (k, v) => { saved.set(k, String(v)); },
};
Object.defineProperty(window, 'localStorage', { configurable: true, value: memory });

// A first-time browser has not been asked about notifications, and the demo never asks for real.
class DemoNotification {
  static permission: NotificationPermission = 'default';
  static requestPermission = async () => (DemoNotification.permission = 'granted');
  close() {}
}
Object.defineProperty(window, 'Notification', { configurable: true, value: DemoNotification });

// The app's live connection stays in the page. Other sockets (Vite's reload) are left alone.
const RealSocket = window.WebSocket;
const sockets = new Set<DemoSocket>();
class DemoSocket {
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  constructor() {
    sockets.add(this);
    setTimeout(() => this.onopen?.(), 0);
  }
  close() { sockets.delete(this); }
}
window.WebSocket = new Proxy(RealSocket, {
  construct: (target, [url, protocols]: [string | URL, (string | string[])?]) =>
    new URL(url, location.href).pathname === '/ws' ? new DemoSocket() : new target(url, protocols),
});

const backend = createBackend(past ?? (!progress || progress.view === 'welcome' ? 'welcome' : 'connect'), (event) => {
  for (const s of sockets) s.onmessage?.({ data: JSON.stringify(event) });
}, (conversationId) => {
  void import('../../store.ts').then(({ useStore }) => useStore.getState().openConversation(conversationId));
}, speed);
const at = (path: string) => new URL(`/api/${path}`, location.href);
// The guided chat's team offer asks the first demo's own server whether Codex is connected, so keep that in step.
const tellBackend = (engine: string) => { backend('POST', at(`setup/providers/${engine}/connect`), {}); };
const base = backend('GET', at('setup/providers'), {}).data as SetupProviders;
const providers = createProviders(state, base, progress?.signedIn, (engine) => {
  tellBackend(engine);
  const known = readProgress();
  if (known) saveProgress({ signedIn: [...new Set([...known.signedIn ?? [], engine])] });
});
if (state === 'both') tellBackend('codex');
progress?.signedIn?.forEach(tellBackend);
window.addEventListener('blur', providers.left);

const copy = navigator.clipboard?.writeText.bind(navigator.clipboard);
if (copy) navigator.clipboard.writeText = (text) => { providers.copied(text); return copy(text); };

/** The test message takes a moment, as a real reply does. */
const TEST_MS = 1_600;
const realFetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input, location.href);
  if (url.protocol === 'data:' || url.protocol === 'blob:') return realFetch(input, init);
  const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
  const method = init?.method ?? 'GET';
  const path = url.pathname.replace(/^\/api\//, '');
  const { status, data, raw } = providers.handle(method, path, body) ?? backend(method, url, body);
  await new Promise((done) => setTimeout(done, path === 'setup/test' ? TEST_MS : 120));
  return raw !== undefined
    ? new Response(raw, { status, headers: { 'content-type': 'text/plain; charset=utf-8' } })
    : new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
};

await import('./main.tsx');
