/** The team demo (/team-demo.html): the real app, with a pretend server in the page that plays one scripted round of
 *  the Manager handing work to the starter team. Like the first-run demo (boot.ts), the fakes go in before any app code
 *  loads, so nothing reaches the API, a model, or this browser's saved settings. Reload starts over.
 *  ?speed=2 plays twice as fast; ?autoplay=1 sends the request on its own. */
import { createTeamBackend } from './teamBackend.ts';

const params = new URLSearchParams(location.search);
const speed = Math.min(4, Math.max(0.5, Number(params.get('speed')) || 1));

// Settings live in memory. The demo opens on the work channel, in the Projects list.
const saved = new Map<string, string>([
  ['agent-chat.lastConversation', 'demo-channel'],
  ['agent-chat.chatMode', 'projects'],
]);
const memory: Storage = {
  get length() { return saved.size; },
  clear: () => saved.clear(),
  getItem: (k) => saved.get(k) ?? null,
  key: (i) => [...saved.keys()][i] ?? null,
  removeItem: (k) => { saved.delete(k); },
  setItem: (k, v) => { saved.set(k, String(v)); },
};
Object.defineProperty(window, 'localStorage', { configurable: true, value: memory });

class DemoNotification {
  static permission: NotificationPermission = 'denied';
  static requestPermission = async () => DemoNotification.permission;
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
    setTimeout(() => {
      this.onopen?.();
      this.onmessage?.({ data: JSON.stringify({ type: 'turn.snapshot', turns: [], teamRounds: [] }) });
    }, 0);
  }
  close() { sockets.delete(this); }
}
window.WebSocket = new Proxy(RealSocket, {
  construct: (target, [url, protocols]: [string | URL, (string | string[])?]) =>
    new URL(url, location.href).pathname === '/ws' ? new DemoSocket() : new target(url, protocols),
});

const backend = createTeamBackend((event) => {
  for (const s of sockets) s.onmessage?.({ data: JSON.stringify(event) });
}, speed);

// Every request is answered here. Only data: and blob: URLs and the app's own files go to the real fetch.
const realFetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input, location.href);
  if (url.protocol === 'data:' || url.protocol === 'blob:' || !url.pathname.startsWith('/api/')) return realFetch(input, init);
  const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
  const { status, data, raw } = backend.handle(init?.method ?? 'GET', url, body);
  await new Promise((done) => setTimeout(done, 80));
  return raw !== undefined
    ? new Response(raw, { status, headers: { 'content-type': 'text/plain; charset=utf-8' } })
    : new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
};

await import('../main.tsx');

// The demo's own bar sits outside the app's root.
const bar = document.createElement('nav');
bar.setAttribute('aria-label', 'Team demo');
bar.className = 'demo-bar';
const style = document.createElement('style');
style.textContent = `
  .demo-bar { position: fixed; right: var(--space-8); top: var(--space-6); z-index: 1000; display: flex; align-items: center;
    gap: var(--space-4); padding: 0 var(--space-8); white-space: nowrap; border-radius: var(--r-md);
    background: var(--surface); border: 1px dashed var(--ink-muted); color: var(--ink); font-size: var(--text-xs); }
  .demo-bar a, .demo-bar button { cursor: pointer; padding: var(--space-4) var(--space-8); border-radius: var(--r-md);
    color: inherit; text-decoration: none; font: inherit; background: none; border: 0; }
  .demo-bar .go { background: var(--ink); color: var(--surface); font-weight: 700; }
  .demo-bar .go:disabled { opacity: 0.5; cursor: default; }
  .demo-bar a[aria-current] { font-weight: 700; text-decoration: underline; }
`;
const title = document.createElement('b');
title.textContent = 'Team demo';
const go = document.createElement('button');
go.className = 'go';
go.textContent = 'Send the request';
go.title = backend.request;
let started = false;
const start = () => {
  if (started) return;
  started = true;
  go.disabled = true;
  go.textContent = 'Playing…';
  void typeRequest();
};
/** Fake typing: the request goes into the channel's composer a few letters at a time, then Send is pressed.
 *  Away from the channel, or with no composer, it is sent straight away. */
const typeRequest = async () => {
  const box = document.querySelector<HTMLElement>('.composer-input [contenteditable="true"]');
  const sendBtn = () => document.querySelector<HTMLButtonElement>('.composer .send-btn');
  if (!box || memory.getItem('agent-chat.lastConversation') !== backend.channelId) {
    void fetch(`/api/conversations/${backend.channelId}/messages`, { method: 'POST', body: JSON.stringify({ text: backend.request, images: [] }) });
    return;
  }
  box.focus();
  const text = backend.request;
  for (let i = 0; i < text.length; i += 3) {
    document.execCommand('insertText', false, text.slice(i, i + 3));
    await new Promise((done) => setTimeout(done, (/[.,:]/.test(text[i + 2] ?? '') ? 150 : 35) / speed));
  }
  await new Promise((done) => setTimeout(done, 400 / speed));
  sendBtn()?.click();
};
go.onclick = start;
backend.onFinished(() => { go.textContent = 'Done: open Settings (gear) › Code changes'; });
// Typing your own request in the channel plays the same round.
const sendMessage = window.fetch;
window.fetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input, location.href);
  if (init?.method === 'POST' && url.pathname === `/api/conversations/${backend.channelId}/messages` && !started) {
    started = true; go.disabled = true; go.textContent = 'Playing…';
  }
  return sendMessage(input, init);
};
bar.append(title, go);
for (const s of [1, 2]) {
  const link = document.createElement('a');
  link.href = `${location.pathname}?speed=${s}`;
  link.textContent = `${s}×`;
  if (s === speed) link.setAttribute('aria-current', 'true');
  bar.append(link);
}
const restart = document.createElement('a');
restart.href = `${location.pathname}?speed=${speed}`;
restart.textContent = 'Restart';
const hide = document.createElement('button');
hide.textContent = '×';
hide.setAttribute('aria-label', 'Hide the demo bar (reload to bring it back)');
hide.onclick = () => bar.remove();
bar.append(restart, hide);
document.head.append(style);
document.body.append(bar);
if (params.get('autoplay') === '1') setTimeout(start, 1500 / speed);
