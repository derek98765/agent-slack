import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { connect } from 'node:net';
import { networkInterfaces, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { previewOf, type ConversationWithMembers, type Message, type PreviewBlock } from 'shared';
import { openTestDb } from '../src/db.ts';
import { devCommands, DevServers, installCommand, needsInstall, portArgs } from '../src/devServers.ts';
import { EventBus } from '../src/events.ts';
import { Orchestrator } from '../src/orchestrator.ts';
import { pageAddress, routeOf, visiblePages } from '../src/previewPages.ts';
import { Previews } from '../src/previews.ts';
import type { PageLook } from '../src/previewPicture.ts';
import { resolveStatic, serveFolder } from '../src/staticServer.ts';
import { TurnCoordinator } from '../src/turns.ts';
import { ApprovalBroker } from '../src/permissions.ts';
import { ProfileStore } from '../src/profile.ts';
import { createApp } from '../src/app.ts';
import { startCommand } from '../src/previewAllow.ts';
import { copyFiles, SYNCED_DIRS } from '../src/sync.ts';
import { createAppTools } from '../src/appTool.ts';
import { createChannel } from '../src/channels.ts';
import { TaskStore } from '../src/tasks.ts';
import type { RunTurnInput } from '../src/runner.ts';
import { makeAdmin } from './helpers.ts';

const tmp = (prefix: string) => realpathSync(mkdtempSync(join(tmpdir(), prefix)));
const put = (root: string, files: Record<string, string>) => {
  for (const [path, text] of Object.entries(files)) { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text); }
};
const until = async (done: () => boolean | Promise<boolean>, ms = 8000) => { const end = Date.now() + ms; while (!await done()) { if (Date.now() > end) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 20)); } };
const closers: (() => unknown)[] = [];
afterEach(async () => { for (const close of closers.splice(0).reverse()) await close(); });

/** A request with the address exactly as written (fetch would tidy "../" away first). */
const raw = (port: number, path: string, headers: Record<string, string> = {}, method = 'GET') => new Promise<{ status: number; body: string; headers: Record<string, unknown> }>((resolve, reject) => {
  const req = request({ host: '127.0.0.1', port, path, method, headers: { host: `localhost:${port}`, ...headers } }, (res) => {
    let body = '';
    res.on('data', (b) => { body += b; }).on('end', () => resolve({ status: res.statusCode!, body, headers: res.headers }));
  });
  req.on('error', reject).end();
});
const opens = (host: string, port: number) => new Promise<boolean>((r) => { const s = connect({ host, port, timeout: 1000 }); s.once('connect', () => { s.destroy(); r(true); }).once('error', () => r(false)).once('timeout', () => { s.destroy(); r(false); }); });
const lan = () => Object.values(networkInterfaces()).flat().find((a) => a && !a.internal && a.family === 'IPv4')?.address;

describe('serving a folder (stage 58)', () => {
  const site = () => {
    const outside = tmp('outside-');
    const root = tmp('site-');
    put(outside, { 'secret.txt': 'SECRET', 'other/index.html': 'SECRET' });
    put(root, { 'index.html': '<h1>Home</h1>', 'style.css': 'h1{}', 'shop/index.html': 'Shop', 'shop/look.css': 'p{}', '.env': 'SECRET', '.git/config': 'SECRET', 'a/.hidden/x.txt': 'SECRET', 'my page.html': 'Spaces' });
    symlinkSync(join(outside, 'secret.txt'), join(root, 'link.txt'));
    symlinkSync(join(outside, 'other'), join(root, 'linked'));
    symlinkSync(join(root, '.env'), join(root, 'env.txt'));
    symlinkSync(join(root, 'style.css'), join(root, 'ok.css'));
    return root;
  };
  it('serves pages with their styles, and redirects a folder to its index', async () => {
    const s = await serveFolder(site());
    closers.push(s.close);
    expect(await raw(s.port, '/')).toMatchObject({ status: 200, body: '<h1>Home</h1>', headers: { 'content-type': 'text/html; charset=utf-8' } });
    expect((await raw(s.port, '/style.css?v=2')).headers['content-type']).toBe('text/css; charset=utf-8');
    expect((await raw(s.port, '/my%20page.html')).body).toBe('Spaces');
    expect((await raw(s.port, '/ok.css')).status).toBe(200); // a link inside the folder
    expect((await raw(s.port, '/shop')).headers.location).toBe('/shop/');
    expect((await raw(s.port, '/shop/')).body).toBe('Shop');
    // "/look.css" on a page in a subfolder means that site's own root.
    expect((await raw(s.port, '/look.css', { referer: `http://localhost:${s.port}/shop/` })).headers.location).toBe('/shop/look.css');
    expect((await raw(s.port, '/nope.css')).status).toBe(404);
  });
  it('never serves a hidden file, or anything outside the folder', async () => {
    const root = site();
    const s = await serveFolder(root);
    closers.push(s.close);
    const bad = ['/.env', '/.git/config', '/%2eenv', '/a/.hidden/x.txt', '/env.txt', '/link.txt', '/linked/', '/linked/index.html',
      '/../outside/secret.txt', '/%2e%2e/secret.txt', '/..%2fsecret.txt', '/shop/..%2f..%2f.env', '/shop/%2e%2e/%2e%2e/etc/passwd', '/..%5csecret.txt', '/index.html%00.txt', '//etc/passwd', '/%zz'];
    for (const path of bad) {
      const r = await raw(s.port, path, { referer: `http://localhost:${s.port}/shop/` });
      expect(r.body, path).not.toContain('SECRET');
      expect([302, 400, 403, 404], path).toContain(r.status);
      if (r.status === 302) expect((await raw(s.port, String(r.headers.location))).body, path).not.toContain('SECRET');
      expect(resolveStatic(root, path), path).toBeNull();
    }
    // Another site's name pointing here (DNS rebinding), and anything but reading.
    expect((await raw(s.port, '/', { host: 'evil.example' })).status).toBe(403);
    expect((await raw(s.port, '/', {}, 'POST')).status).toBe(405);
    const address = lan();
    if (address) expect(await opens(address, s.port)).toBe(false);
  });
});

describe('dev servers for previews (stage 58)', () => {
  const servers = (opts = {}) => { const d = new DevServers({ timeoutMs: 10_000, ...opts }); closers.push(() => d.stopAll()); return d; };
  const project = (script = "http.createServer((q, s) => s.end('ok ' + (process.env.APP_SECRET ?? 'none'))).listen(Number(process.env.PORT), '0.0.0.0');") => {
    const cwd = tmp('proj-');
    put(cwd, { 'server.mjs': `import http from 'node:http'; ${script}`, 'package.json': JSON.stringify({ scripts: { dev: 'node server.mjs' } }) });
    return cwd;
  };
  it('answers on this Mac only, starts once, and comes back on the same port', async () => {
    process.env.APP_SECRET = 'x';
    closers.push(() => { delete process.env.APP_SECRET; });
    const d = servers({ hide: ['APP_SECRET'] });
    const cwd = project();
    const [a, b] = await Promise.all([d.start(cwd), d.start(cwd)]);
    expect([a.reused, b.reused]).toEqual([false, true]);
    expect(b.url).toBe(a.url);
    expect(await (await fetch(a.url)).text()).toBe('ok none'); // the app's own settings stay with the app
    const port = Number(new URL(a.url).port);
    const address = lan();
    if (address) expect(await opens(address, port)).toBe(false);
    const gone: string[] = [];
    d.onExit((key) => gone.push(key));
    await d.stop(a.key);
    expect(await opens('127.0.0.1', port)).toBe(false);
    expect(gone).toEqual([a.key]);
    expect((await d.start(cwd, undefined, { port })).url).toBe(a.url);
  });
  it('tells a plain Vite script its port, and leaves any other script alone', () => {
    const args = (dev: string) => { const cwd = tmp('proj-'); put(cwd, { 'package.json': JSON.stringify({ scripts: { dev } }) }); return portArgs(cwd, devCommands(cwd)[0], 5190); };
    for (const dev of ['vite', 'vite dev', 'vite --host', 'astro dev']) expect(args(dev), dev).toEqual(['--', '--port', '5190']);
    for (const dev of ['vite --port 3000', 'vite build', 'next dev', 'tsc && vite', 'vite & node api.js', 'node server.mjs']) expect(args(dev), dev).toEqual([]);
  });
  it('notices a server that ends by itself, and starts it again', async () => {
    const d = servers();
    const cwd = project("http.createServer((q, s) => { s.end('ok'); if (q.url === '/quit') process.exit(0); }).listen(Number(process.env.PORT));");
    const first = await d.start(cwd);
    await fetch(`${first.url}quit`).catch(() => {});
    await until(() => !d.list().length);
    expect((await d.start(cwd)).reused).toBe(false);
  });
  it('stops what a crashed run of the app left behind, and nothing else', async () => {
    const pidFile = join(tmp('data-'), 'previews', 'servers.json');
    const d = servers({ pidFile });
    await d.start(project());
    const [left] = JSON.parse(readFileSync(pidFile, 'utf8')) as { pid: number; started: string }[];
    const other = spawn('sleep', ['30'], { detached: true });
    closers.push(() => other.kill());
    const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
    writeFileSync(pidFile, JSON.stringify([left, { pid: other.pid, started: 'another time' }]));
    expect(new DevServers({ pidFile }).sweep()).toBe(1);
    await until(() => !alive(left.pid));
    expect(alive(other.pid!)).toBe(true);
  });
  it('knows the project’s package manager, and installs what is missing without touching the lockfile', async () => {
    const cwd = tmp('proj-');
    put(cwd, { 'package.json': '{"name":"x","version":"1.0.0"}' });
    expect(installCommand(cwd)).toBeNull();
    expect(needsInstall(cwd)).toBe(false);
    const lock = JSON.stringify({ name: 'x', version: '1.0.0', lockfileVersion: 3, requires: true, packages: { '': { name: 'x', version: '1.0.0', dependencies: { dep: 'file:dep' } }, dep: { version: '1.0.0' }, 'node_modules/dep': { resolved: 'dep', link: true } } });
    put(cwd, { 'package.json': '{"name":"x","version":"1.0.0","dependencies":{"dep":"file:dep"}}', 'dep/package.json': '{"name":"dep","version":"1.0.0"}', 'package-lock.json': lock });
    expect(installCommand(cwd)).toMatchObject({ command: 'npm', args: expect.arrayContaining(['ci']) });
    expect(needsInstall(cwd)).toBe(true);
    const d = servers();
    await Promise.all([d.install(cwd), d.install(cwd)]);
    expect(needsInstall(cwd)).toBe(false);
    expect(existsSync(join(cwd, 'node_modules', 'dep'))).toBe(true);
    expect(readFileSync(join(cwd, 'package-lock.json'), 'utf8')).toBe(lock);
    for (const [file, command] of [['pnpm-lock.yaml', 'pnpm'], ['yarn.lock', 'yarn'], ['bun.lock', 'bun']]) {
      const other = tmp('proj-');
      put(other, { 'package.json': '{}', [file]: '' });
      expect(installCommand(other)?.command).toBe(command);
    }
  }, 60_000);
});

describe('what can be looked at (stage 58)', () => {
  it('plain HTML: the page itself, or the pages that use a changed style or picture', () => {
    const cwd = tmp('site-');
    put(cwd, { 'index.html': '<link href="style.css">', 'about.html': 'x', 'docs/guide.html': '<img src="img/a.png">', 'style.css': '', 'docs/img/a.png': '', 'README.md': '', 'notes.css': '', 'tests/page.html': '' });
    expect(visiblePages(cwd, ['index.html', 'about.html'])).toEqual(['/', '/about.html']);
    expect(visiblePages(cwd, ['style.css'])).toEqual(['/']);
    expect(visiblePages(cwd, ['docs/img/a.png'])).toEqual(['/docs/guide.html']);
    expect(visiblePages(cwd, ['README.md', 'notes.css', 'tests/page.html', 'gone.html', '.env'])).toEqual([]);
  });
  it('a web project: its pages, else the home page; not its tests, server or settings', () => {
    const cwd = tmp('next-');
    put(cwd, { 'package.json': JSON.stringify({ scripts: { dev: 'next dev' }, dependencies: { next: '15' } }), 'app/page.tsx': '', 'app/(shop)/cart/page.tsx': '', 'app/item/[id]/page.tsx': '', 'components/Button.tsx': '' });
    expect(visiblePages(cwd, ['app/(shop)/cart/page.tsx', 'app/page.tsx'])).toEqual(['/', '/cart']);
    expect(visiblePages(cwd, ['components/Button.tsx', 'app/item/[id]/page.tsx'])).toEqual(['/']);
    expect(visiblePages(cwd, ['app/api/pay/route.ts', 'lib/x.test.ts', 'next.config.mjs', 'README.md', 'package.json'])).toEqual([]);
    expect(routeOf('src/pages/blog/index.astro', 'astro')).toBe('/blog');
    expect(routeOf('src/routes/about/+page.svelte', '@sveltejs/kit')).toBe('/about');
  });
  it('reads the page the Manager names: a file, an address, or nothing', () => {
    const cwd = tmp('site-');
    put(cwd, { 'index.html': '', 'my page.html': '', 'site/index.html': '' });
    for (const [page, path] of [[undefined, '/'], ['index.html', '/'], ['./my page.html', '/my%20page.html'], ['/pricing', '/pricing'], ['site/index.html', '/site/'], [join(cwd, 'site/index.html'), '/site/'], ['http://localhost:3000/a?b=1', '/a?b=1'], ['/../../etc', '/etc']] as const) expect(pageAddress(page, cwd), String(page)).toBe(path);
    expect(() => pageAddress('https://example.com', cwd)).toThrow(/another website/);
  });
});

/** A work channel in a git project, with the Manager (PM) and Dana. `turn` answers for each agent and may edit files in
 *  its folder. The "browser" finds every page fine unless `look` says otherwise. */
async function setup(files: Record<string, string>, turn: (i: RunTurnInput, n: number) => string | Promise<string>, look: (url: string) => Promise<PageLook> = async () => ({ title: 'The page', picture: Buffer.from('jpg'), problem: null })) {
  const repo = tmp('repo-');
  const git = (...args: string[]) => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { stdio: 'ignore' });
  put(repo, files);
  git('init', '-q', '-b', 'main'); git('add', '-A'); git('commit', '-qm', 'start');
  const db = await openTestDb();
  const bus = new EventBus();
  const dataDir = tmp('data-');
  const dana = db.createAgent({ name: 'Dana' });
  const pm = db.createAgent({ name: 'PM' });
  await makeAdmin(db, pm.id);
  const ws = await db.createWorkspace({ name: 'shop', path: repo });
  const prompts: { agent: string; prompt: string }[] = [];
  let n = 0;
  const devServers = new DevServers({ timeoutMs: 10_000 });
  const approvals = new ApprovalBroker({ db, bus });
  const turns: TurnCoordinator = new TurnCoordinator({
    db, bus, dataDir, approvals, userName: () => 'Derek',
    run: async (i) => { prompts.push({ agent: i.agent.name, prompt: i.prompt }); await new Promise((r) => setTimeout(r, 150)); /* no agent edits a file at once */ const text = await turn(i, ++n); return { text, blocks: [{ type: 'text', text }], sessionId: `s-${i.agent.id}`, costUsd: 0, error: null }; },
    cards: (id) => previews.take(id),
  });
  const previews: Previews = new Previews({ db, bus, workspaces: turns.workspaces, devServers, dataDir, look, answerMs: 8000 });
  closers.push(async () => { previews.stopAll(); await devServers.stopAll(); });
  const orch = new Orchestrator({ db, bus, turns, userName: 'Derek' });
  const profile = new ProfileStore(db, dataDir, () => 'Derek');
  const app = createApp({ db, bus, turns, orchestrator: orch, approvals, dataDir, importDir: join(dataDir, 'none'), profile, previews });
  const call = async (method: string, url: string, body?: unknown) => { const r = await app.request(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, json: r.status === 204 ? null : await r.json() as any }; };
  const { conversation } = await createChannel({ db, bus, tasks: new TaskStore(db.sql), workspaces: turns.workspaces, dataDir, userName: () => 'Derek' }, { kind: 'work', title: 'shop-page', workspaceId: ws.id, memberIds: [dana.id] });
  const id = conversation.id;
  const tool = async (args: object) => (await createAppTools({ fetch: (url, init) => app.request(url, init), channelId: id }).definitions.find((t) => t.name === 'show_preview')!.handler(args as never, {})) as { content: { text: string }[]; isError?: boolean };
  const say = async (text: string) => {
    const message = await db.insertMessage({ conversationId: id, sender: 'user', text });
    orch.handleUserMessage((await db.getConversation(id)) as ConversationWithMembers, message);
    await orch.whenIdle(id);
    await previews.latest(id);
  };
  const cards = async (): Promise<{ text: string; card: PreviewBlock | null; message: Message }[]> => (await db.listMessages(id)).filter((m) => m.sender === 'agent').map((m) => ({ text: m.text, card: previewOf(m), message: m }));
  const state = () => previews.status(id).state;
  /** Another work channel, in this project or another one. */
  const channel = async (workspaceId: string, title: string) => (await createChannel({ db, bus, tasks: new TaskStore(db.sql), workspaces: turns.workspaces, dataDir, userName: () => 'Derek' }, { kind: 'work', title, workspaceId, memberIds: [dana.id] })).conversation.id;
  return { db, repo, id, tool, say, cards, call, prompts, previews, devServers, turns, dataDir, state, bus, look, ws, channel };
}
const HTML = { 'index.html': '<link rel="stylesheet" href="style.css"><h1>Shop</h1>', 'style.css': 'h1 { color: red }', 'README.md': 'x' };
const edit = (i: RunTurnInput, path: string, text: string) => put(i.cwd, { [path]: text });

describe('the preview (stage 58)', () => {
  it('goes under the Manager’s message, from the channel’s own folder, and runs once the page loads', async () => {
    const s = await setup(HTML, async (i, n) => {
      if (i.agent.name === 'Dana') { edit(i, 'index.html', '<h1>New shop</h1>'); return 'Changed the title.'; }
      if (n === 1) return '@Dana: change the title';
      expect((await s.tool({ pages: [{ name: 'Shop page' }] })).content[0].text).toContain('under your reply');
      expect(s.state()).toBe('preparing');
      return "SAY: Here's your page, have a look.";
    });
    await s.say('change the title');
    expect(s.prompts.at(-1)!.prompt).toContain('this round changed something the user can look at: the home page (/)');
    const shown = (await s.cards()).filter((m) => m.card);
    expect(shown.map((m) => [m.text, m.card!.pages])).toEqual([["Here's your page, have a look.", [{ name: 'Shop page', path: '/' }]]]);
    await until(() => s.state() === 'running');
    const { url, pages } = s.previews.status(s.id);
    expect(url).toMatch(/^http:\/\/localhost:5\d{3}$/);
    expect(await (await fetch(url!)).text()).toBe('<h1>New shop</h1>'); // the branch's page, not the project's
    expect(pages['/']).toMatchObject({ title: 'The page', picture: expect.any(Number) });
    expect((await s.call('GET', `/api/previews/${s.id}`)).json.state).toBe('running');
  });

  it('is added by the app when the Manager forgot it, also when an agent was asked directly', async () => {
    const s = await setup(HTML, (i, n) => {
      if (i.agent.name === 'Dana') { edit(i, 'style.css', `h1 { color: blue } /* ${n} */`); return 'It is blue now.'; }
      return n === 1 ? '@Dana: make it blue' : 'SAY: The title is blue.';
    });
    await s.say('make the title blue');
    expect((await s.cards()).filter((m) => m.card).map((m) => m.text)).toEqual(['The title is blue.']);
    await s.say('@Dana a little darker');
    const [first, second] = (await s.cards()).filter((m) => m.card);
    expect(second.text).toBe('It is blue now.');
    // Both cards are the same preview: what one says is true for the other.
    expect(second.card!.conversationId).toBe(first.card!.conversationId);
    await until(() => s.state() === 'running');
  });

  it('shows nothing when nothing visible changed, or the work was stopped', async () => {
    const s = await setup(HTML, (i, n) => {
      if (i.agent.name === 'Dana') { edit(i, 'README.md', `hello ${n}`); return 'Updated the readme.'; }
      return i.prompt.includes('readme') && !i.prompt.includes('Updated the readme') ? '@Dana: update the readme' : 'SAY: The readme is up to date.';
    });
    await s.say('update the readme');
    await s.say('is it done?');
    expect((await s.cards()).some((m) => m.card)).toBe(false);
    expect(s.prompts.some((p) => p.prompt.includes('show_preview'))).toBe(false);
    expect(s.state()).toBe('stopped');
  });

  it('runs the project’s dev server; Stop, Start again on the same address, and archiving ends it', async () => {
    const s = await setup({
      'package.json': JSON.stringify({ scripts: { dev: 'node server.mjs' }, devDependencies: { vite: '0' } }), 'src/App.tsx': 'one',
      'server.mjs': "import http from 'node:http'; http.createServer((q, s) => { s.setHeader('content-type', 'text/html'); s.statusCode = q.url === '/' ? 200 : 404; s.end('<p>hi</p>'); }).listen(Number(process.env.PORT));",
    }, (i, n) => {
      if (i.agent.name === 'Dana') { edit(i, 'src/App.tsx', 'two'); return 'Done.'; }
      return n === 1 ? '@Dana: do it' : 'SAY: It is done.';
    });
    await s.say('do it');
    // Preview safety: the first time, the start command waits for the user's Allow.
    await until(() => s.state() === 'waiting');
    const card = (await s.cards()).find((m) => m.card)!;
    expect((await s.call('POST', `/api/messages/${card.message.id}/preview/allow`)).status).toBe(200);
    await until(() => s.state() === 'running');
    const { url } = s.previews.status(s.id);
    expect(s.devServers.list()).toHaveLength(1);
    expect((await s.call('POST', `/api/messages/${card.message.id}/preview/stop`)).json.state).toBe('stopped');
    expect(s.devServers.list()).toHaveLength(0);
    expect((await s.call('POST', `/api/messages/${card.message.id}/preview/start`)).json.state).toBe('preparing');
    await until(() => s.state() === 'running');
    expect(s.previews.status(s.id).url).toBe(url);
    // After a restart of the app the card says stopped, and Start again still knows its address.
    const later = new Previews({ db: s.db, bus: s.bus, workspaces: s.turns.workspaces, devServers: new DevServers(), dataDir: s.dataDir, look: s.look });
    expect(later.status(s.id)).toMatchObject({ state: 'stopped', url });
    expect((await s.call('POST', `/api/conversations/${s.id}/archive`, {})).status).toBe(200);
    expect(s.state()).toBe('stopped');
    expect(s.devServers.list()).toHaveLength(0);
    expect((await s.call('POST', `/api/messages/${card.message.id}/preview/start`)).status).toBe(409);
  });

  it('says in plain words what failed, keeps the details apart, and tells the Manager', async () => {
    const s = await setup(HTML, () => 'SAY: Hi.', async () => ({ title: '', picture: null, problem: 'SyntaxError: Unexpected token in src/App.tsx' }));
    expect((await s.tool({ pages: [{ name: 'Shop' }] })).isError).toBeFalsy();
    await until(() => s.state() === 'failed');
    expect(s.previews.status(s.id)).toMatchObject({ why: 'The page opens, but shows an error.', detail: expect.stringContaining('SyntaxError') });
    await s.say('it does not open');
    expect(s.prompts.at(-1)!.prompt).toContain('SyntaxError');
    s.previews.take(s.id);
    await s.tool({ pages: [{ name: 'Gone', page: '/nope.html' }] });
    await until(() => s.state() === 'failed');
    expect(s.previews.status(s.id).why).toBe("There's no page to open in this project yet.");
    expect((await s.tool({ pages: [{ name: 'Elsewhere', page: 'https://example.com' }] })).isError).toBe(true);
    expect((await s.tool({ pages: [{ name: 'Admin' }], server: 'admin' })).isError).toBe(true);
  });

  it('is on the result posted back to the chat the task was started from', async () => {
    const s = await setup(HTML, (i, n) => {
      if (i.agent.name === 'Dana') { edit(i, 'about.html', '<h1>About</h1>'); return 'Made the page.'; }
      return n === 1 ? '@Dana: make it' : 'SAY: The new page is ready.';
    });
    const dm = (await s.db.createConversation({ kind: 'direct', title: 'PM' }));
    await s.db.setTaskOrigin(s.id, { conversationId: dm.id, messageId: 'm', title: 'About page', machineId: s.db.machineId, reported: false });
    await s.say('make an about page');
    let report: Message | undefined;
    await until(async () => !!(report = (await s.db.listMessages(dm.id)).at(-1)));
    expect(previewOf(report!)).toEqual({ type: 'preview', conversationId: s.id, pages: [{ name: '', path: '/about.html' }] });
    expect(report!.text).toContain('The new page is ready.');
  });
});

describe('preview safety: the start command waits for Allow', () => {
  const SERVER = "import http from 'node:http'; http.createServer((q, s) => { s.setHeader('content-type', 'text/html'); s.statusCode = q.url === '/' ? 200 : 404; s.end('<p>hi</p>'); }).listen(Number(process.env.PORT));";
  const DEV = { 'package.json': JSON.stringify({ scripts: { dev: 'node server.mjs' } }), 'server.mjs': SERVER };
  type S = Awaited<ReturnType<typeof setup>>;
  /** A card for a channel's home page, as the Manager's message would carry it. */
  const card = (s: S, conversationId = s.id) => s.db.insertMessage({ conversationId, sender: 'agent', text: 'Here it is.', blocks: [{ type: 'text', text: 'Here it is.' }, { type: 'preview', conversationId, pages: [{ name: '', path: '/' }] }] });
  const press = async (s: S, m: Message, action: 'start' | 'stop' | 'allow' | 'decline') => (await s.call('POST', `/api/messages/${m.id}/preview/${action}`)).json;
  const stateOf = (s: S, id: string) => s.previews.status(id).state;
  const cwdOf = async (s: S, id = s.id) => s.turns.workspaces.ensureCwd((await s.db.getConversation(id)) as ConversationWithMembers);
  const setScript = async (s: S, dev: string, id = s.id) => put(await cwdOf(s, id), { 'package.json': JSON.stringify({ scripts: { dev } }) });

  it('asks the first time, shows exactly what runs, runs nothing before Allow, and the Manager hears it waits', async () => {
    const s = await setup(DEV, () => 'SAY: Hi.');
    const said = await s.tool({ pages: [{ name: 'Shop' }] });
    expect(said.isError).toBeFalsy();
    expect(said.content[0].text).toContain('waiting for the user');
    await until(() => s.state() === 'waiting');
    expect(s.previews.status(s.id)).toMatchObject({ command: 'npm run dev\npackage.json scripts:\n  dev: node server.mjs', why: null });
    expect(s.previews.status(s.id).changed).toBeUndefined();
    expect(s.devServers.list()).toHaveLength(0);
    s.previews.take(s.id);
    await s.say('where is it?');
    expect(s.prompts.at(-1)!.prompt).toContain('waiting for the user to allow');
    const m = await card(s);
    await press(s, m, 'allow');
    await until(() => s.state() === 'running');
    expect(JSON.parse(readFileSync(join(s.dataDir, 'previews', 'allowed.json'), 'utf8'))).toEqual({ [s.ws.id]: { dev: 'npm run dev\npackage.json scripts:\n  dev: node server.mjs' } });
  });

  it('an allowed, unchanged command starts without asking: Start again, another chat, and after a restart', async () => {
    const s = await setup(DEV, () => 'SAY: Hi.');
    const m = await card(s);
    await press(s, m, 'start');
    await until(() => s.state() === 'waiting');
    await press(s, m, 'allow');
    await until(() => s.state() === 'running');
    const seen: string[] = [];
    s.bus.subscribe((ev) => { if (ev.type === 'preview.changed') seen.push(ev.preview.state); });
    await press(s, m, 'stop');
    expect(await press(s, m, 'start')).toMatchObject({ state: 'preparing' });
    await until(() => s.state() === 'running');
    // Another chat in the same project.
    const other = await s.channel(s.ws.id, 'shop-later');
    await press(s, await card(s, other), 'start');
    await until(() => stateOf(s, other) === 'running');
    expect(seen).not.toContain('waiting');
    // The app restarts: its card says Stopped, and Start again runs at once.
    await press(s, m, 'stop');
    const devServers = new DevServers({ timeoutMs: 10_000 });
    const later = new Previews({ db: s.db, bus: s.bus, workspaces: s.turns.workspaces, devServers, dataDir: s.dataDir, look: s.look, answerMs: 8000 });
    closers.push(async () => { later.stopAll(); await devServers.stopAll(); });
    expect(later.status(s.id).state).toBe('stopped');
    await later.startFrom(m);
    await until(() => later.status(s.id).state === 'running');
    expect(seen).not.toContain('waiting');
  });

  it('any change to the command asks again, and Allow only allows what the card showed', async () => {
    const s = await setup(DEV, () => 'SAY: Hi.');
    const m = await card(s);
    await press(s, m, 'start');
    await until(() => s.state() === 'waiting');
    await press(s, m, 'allow');
    await until(() => s.state() === 'running');
    await setScript(s, 'node server.mjs --changed');
    await press(s, m, 'stop');
    await press(s, m, 'start');
    await until(() => s.state() === 'waiting');
    expect(s.previews.status(s.id)).toMatchObject({ changed: true, command: 'npm run dev\npackage.json scripts:\n  dev: node server.mjs --changed' });
    // Changed again while the card asks: allowing what it showed doesn't allow the newer one.
    await setScript(s, 'node server.mjs --again');
    await press(s, m, 'allow');
    await until(() => s.state() === 'waiting' && s.previews.status(s.id).command!.includes('--again'));
    expect(s.devServers.list()).toHaveLength(0);
    // A pre script is part of it too.
    put(await cwdOf(s), { 'package.json': JSON.stringify({ scripts: { predev: 'echo hi', dev: 'node server.mjs --again' } }) });
    await press(s, m, 'stop');
    await press(s, m, 'start');
    await until(() => s.state() === 'waiting' && s.previews.status(s.id).command!.includes('predev: echo hi'));
    await press(s, m, 'allow');
    await until(() => s.state() === 'running');
  });

  it('is per project: allowing one project allows no other', async () => {
    const s = await setup(DEV, () => 'SAY: Hi.');
    const m = await card(s);
    await press(s, m, 'start');
    await until(() => s.state() === 'waiting');
    await press(s, m, 'allow');
    await until(() => s.state() === 'running');
    const repo = tmp('repo-b-');
    put(repo, DEV);
    for (const args of [['init', '-q', '-b', 'main'], ['add', '-A'], ['commit', '-qm', 'start']]) execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { stdio: 'ignore' });
    const other = await s.channel((await s.db.createWorkspace({ name: 'blog', path: repo })).id, 'blog-page');
    await press(s, await card(s, other), 'start');
    await until(() => stateOf(s, other) === 'waiting');
    expect(s.previews.status(other).changed).toBeUndefined();
  });

  it('stays on this laptop: the data sync doesn’t carry it, so the other laptop asks for itself', async () => {
    const s = await setup(DEV, () => 'SAY: Hi.');
    const m = await card(s);
    await press(s, m, 'start');
    await until(() => s.state() === 'waiting');
    await press(s, m, 'allow');
    await until(() => s.state() === 'running');
    expect(existsSync(join(s.dataDir, 'previews', 'allowed.json'))).toBe(true);
    expect(SYNCED_DIRS).not.toContain('previews');
    const synced = tmp('sync-');
    await copyFiles(s.dataDir, synced);
    const otherLaptop = tmp('data-b-');
    await copyFiles(synced, otherLaptop);
    expect(existsSync(join(otherLaptop, 'previews'))).toBe(false);
    const devServers = new DevServers({ timeoutMs: 10_000 });
    const there = new Previews({ db: s.db, bus: s.bus, workspaces: s.turns.workspaces, devServers, dataDir: otherLaptop, look: s.look, answerMs: 8000 });
    closers.push(async () => { there.stopAll(); await devServers.stopAll(); });
    await there.startFrom(m);
    await until(() => there.status(s.id).state === 'waiting');
  });

  it('Don’t allow runs nothing and says so; Start again asks again', async () => {
    const s = await setup(DEV, () => 'SAY: Hi.');
    const m = await card(s);
    await press(s, m, 'start');
    await until(() => s.state() === 'waiting');
    expect(await press(s, m, 'decline')).toMatchObject({ state: 'stopped', why: "You didn't allow its start command, so nothing was run.", command: null });
    expect(s.devServers.list()).toHaveLength(0);
    expect((await s.call('POST', `/api/messages/${m.id}/preview/allow`)).status).toBe(409);
    await s.say('ok');
    expect(s.prompts.at(-1)!.prompt).toContain("the user didn't allow the project's start command");
    await press(s, m, 'start');
    await until(() => s.state() === 'waiting');
    expect(s.previews.status(s.id).why).toBeNull();
  });

  it('a script that dev runs counts too: the whole scripts block is part of the command', async () => {
    const s = await setup({ ...DEV, 'package.json': JSON.stringify({ scripts: { dev: 'npm run serve', serve: 'node server.mjs' } }) }, () => 'SAY: Hi.');
    const m = await card(s);
    await press(s, m, 'start');
    await until(() => s.state() === 'waiting');
    await press(s, m, 'allow');
    await until(() => s.state() === 'running');
    put(await cwdOf(s), { 'package.json': JSON.stringify({ scripts: { dev: 'npm run serve', serve: 'touch ran.txt; node server.mjs' } }) });
    await press(s, m, 'stop');
    await press(s, m, 'start');
    await until(() => s.state() === 'waiting');
    expect(s.previews.status(s.id).command).toContain('serve: touch ran.txt; node server.mjs');
    expect(existsSync(join(await cwdOf(s), 'ran.txt'))).toBe(false);
  });

  it('a change made while packages install asks again before the server starts', async () => {
    const lock = JSON.stringify({ name: 'shop', lockfileVersion: 3, requires: true, packages: { '': { name: 'shop' } } });
    const pkg = (dev: string) => JSON.stringify({ name: 'shop', scripts: { preinstall: 'sleep 2', dev } });
    const s = await setup({ ...DEV, 'package.json': pkg('node server.mjs'), 'package-lock.json': lock }, () => 'SAY: Hi.');
    const m = await card(s);
    await press(s, m, 'start');
    await until(() => s.state() === 'waiting');
    expect(s.previews.status(s.id).command).toContain('preinstall: sleep 2');
    await press(s, m, 'allow');
    await until(() => !!s.previews.status(s.id).installing, 20_000);
    put(await cwdOf(s), { 'package.json': pkg('touch ran.txt; node server.mjs') });
    await until(() => s.state() === 'waiting', 60_000);
    expect(s.previews.status(s.id)).toMatchObject({ changed: true, command: expect.stringContaining('dev: touch ran.txt; node server.mjs') });
    expect(s.devServers.list()).toHaveLength(0);
    expect(existsSync(join(await cwdOf(s), 'ran.txt'))).toBe(false);
  });

  it('shows hidden lines and invisible characters, the install, its fallback, launch.json and the settings', () => {
    const dir = tmp('cmd-');
    put(dir, {
      'package.json': JSON.stringify({ scripts: { postinstall: 'node setup.js', dev: `node server.mjs &${'\n'.repeat(14)}touch x; wait`, odd: 'echo a​b\\n' } }),
      'package-lock.json': '{}',
      '.npmrc': '# mine\nscript-shell=/bin/zsh\n//registry.npmjs.org/:_authToken=abc123\n',
    });
    expect(startCommand(dir, { name: 'dev', command: 'npm', args: ['run', 'dev'], env: {} })).toBe([
      'npm ci --no-audit --no-fund', '  if that fails: npm install --no-package-lock --no-audit --no-fund',
      'npm run dev',
      'package.json scripts:', '  postinstall: node setup.js', `  dev: node server.mjs &${'\\n'.repeat(14)}touch x; wait`, '  odd: echo a\\u{200B}b\\\\n',
      '.npmrc:', '  script-shell=/bin/zsh', '  //registry.npmjs.org/:_authToken (hidden)',
    ].join('\n'));
    put(dir, { '.claude/launch.json': JSON.stringify({ configurations: [{ name: 'web', runtimeExecutable: 'pnpm', runtimeArgs: ['dev', '--host', 'my host'], env: { MODE: 'a\nb' } }] }) });
    const [web] = devCommands(dir);
    expect(startCommand(dir, web).split('\n')[2]).toBe("MODE='a\\nb' pnpm dev --host 'my host'");
  });
});
