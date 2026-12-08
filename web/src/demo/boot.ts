/** The first-run demo (/demo.html): the real app, with a pretend server in the page. The fakes go in before any app
 *  code loads (hence the dynamic import), so nothing reaches the API or this browser's saved settings. Reload starts
 *  over, except that an answered notifications banner stays answered while the tab is open. */
import { createBackend, STEPS, type Step } from './backend.ts';

const asked = new URLSearchParams(location.search).get('step');
const step: Step = STEPS.find((s) => s.id === asked)?.id ?? 'welcome';

// Settings live in memory: the real app on this origin keeps its own.
const saved = new Map<string, string>();
// The banner's answer must outlive a reload or a step switch, so it goes in this tab's session too.
const KEPT = 'notificationsAsked';
const answered = sessionStorage.getItem(`demo.${KEPT}`);
if (answered) saved.set(KEPT, answered);
const memory: Storage = {
  get length() { return saved.size; },
  clear: () => saved.clear(),
  getItem: (k) => saved.get(k) ?? null,
  key: (i) => [...saved.keys()][i] ?? null,
  removeItem: (k) => { saved.delete(k); },
  setItem: (k, v) => { saved.set(k, String(v)); if (k === KEPT) sessionStorage.setItem(`demo.${KEPT}`, String(v)); },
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

const backend = createBackend(step, (event) => {
  for (const s of sockets) s.onmessage?.({ data: JSON.stringify(event) });
});

// A copied command counts as run (see backend.ts).
const copy = navigator.clipboard.writeText.bind(navigator.clipboard);
navigator.clipboard.writeText = (text) => {
  backend('POST', new URL('/api/demo/copied', location.href), { text });
  return copy(text);
};

// Every request is answered here. Only data: and blob: URLs (already in the page) go to the real fetch.
const realFetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input, location.href);
  if (url.protocol === 'data:' || url.protocol === 'blob:') return realFetch(input, init);
  const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
  const { status, data } = backend(init?.method ?? 'GET', url, body);
  await new Promise((done) => setTimeout(done, 120));
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
};

const url = new URL(location.href);
url.searchParams.set('step', step);
history.replaceState(null, '', url);
const { useSetup } = await import('../setup.ts');
if (step === 'manager') useSetup.setState({ connected: true });
await import('../main.tsx');

// The step switcher sits outside the app's root. Each step is a fresh load, so nothing carries over.
const bar = document.createElement('nav');
bar.setAttribute('aria-label', 'Demo steps');
bar.className = 'demo-bar';
const style = document.createElement('style');
style.textContent = `
  .demo-bar { position: fixed; right: var(--space-8); top: var(--space-6); z-index: 1000; display: flex; align-items: center;
    gap: var(--space-4); padding: 0 var(--space-8); white-space: nowrap; border-radius: var(--r-md); background: var(--surface);
    border: 1px dashed var(--ink-muted); color: var(--ink); font-size: var(--text-xs); }
  .demo-bar b { margin-inline-end: var(--space-4); }
  .demo-bar a { padding: var(--space-6) var(--space-8); border-radius: var(--r-md); color: inherit; text-decoration: none; }
  .demo-bar a[aria-current] { background: var(--ink); color: var(--surface); font-weight: 700; }
  .demo-bar button { cursor: pointer; padding: var(--space-4); }
`;
const title = document.createElement('b');
title.textContent = 'Demo';
bar.append(title);
const links = STEPS.map((s) => {
  const link = document.createElement('a');
  link.href = `${location.pathname}?step=${s.id}`;
  link.textContent = s.label;
  bar.append(link);
  return { id: s.id, link };
});
// The marked step follows you through setup.
const mark = () => {
  const { state, connected } = useSetup.getState();
  const at = state?.page === 'welcome' ? 'welcome' : state?.page === 'provider' ? (connected ? 'manager' : 'connect')
    : step === 'empty' ? 'empty' : 'guided';
  for (const { id, link } of links) {
    if (id === at) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
};
useSetup.subscribe(mark);
mark();
const hide = document.createElement('button');
hide.textContent = '×';
hide.setAttribute('aria-label', 'Hide demo steps (reload to bring them back)');
hide.onclick = () => bar.remove();
bar.append(hide);
document.head.append(style);
document.body.append(bar);
