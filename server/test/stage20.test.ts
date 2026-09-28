import { describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Agent } from 'shared';
import { openTestDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { TurnCoordinator } from '../src/turns.ts';
import { Orchestrator } from '../src/orchestrator.ts';
import { ApprovalBroker } from '../src/permissions.ts';
import { createApp } from '../src/app.ts';
import { ProfileStore } from '../src/profile.ts';
import { buildOptions, readToolContent, runTurn, type QueryFn } from '../src/runner.ts';
import { buildPersonaAppend } from '../src/prompt.ts';
import { contentTypeOf, fileInfos } from '../src/files.ts';
import { devCommands, DevServers, urlFromLog } from '../src/devServers.ts';
import { closeBrowser, createAgentTools, toUrl } from '../src/browserTool.ts';

const agent: Agent = {
  id: 'a1', name: 'Bot', slug: 'bot', avatar: '', description: '', persona: '', language: null, replyLength: 'medium', tone: null, engine: 'claude', model: null, sandbox: 'workspace-write', networkAccess: false, mindId: null,
  disallowedTools: [], askPatterns: [], alwaysAllow: [], maxBudgetUsd: null, createdAt: '', updatedAt: '',
};
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const tmp = (p: string) => mkdtempSync(join(tmpdir(), p));

describe('images from tool results', () => {
  it('keeps the text and saves each image (API or MCP shape) to the folder', async () => {
    const dir = tmp('shots-');
    const r = readToolContent([
      { type: 'text', text: 'Screenshot of x' },
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: PNG } },
      { type: 'image', mimeType: 'image/png', data: PNG },
      { type: 'image', source: { type: 'base64', media_type: 'image/tiff', data: PNG } },
    ], dir);
    expect(r.text).toBe('Screenshot of x');
    expect(r.images).toHaveLength(2);
    expect(r.images.every((p) => p.startsWith(dir) && p.endsWith('.png') && existsSync(p))).toBe(true);
    expect(readToolContent([{ type: 'image', mimeType: 'image/png', data: PNG }]).images).toEqual([]); // no folder: dropped
    expect(readToolContent('plain')).toEqual({ text: 'plain', images: [] });
  });

  it('stores the image paths on the tool_result block', async () => {
    const dir = tmp('shots-');
    const query = (() => (async function* () {
      yield { type: 'assistant', parent_tool_use_id: null, session_id: 's', message: { content: [{ type: 'tool_use', id: 't1', name: 'mcp__browser__screenshot', input: {} }] } };
      yield { type: 'user', parent_tool_use_id: null, session_id: 's', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: [{ type: 'image', source: { media_type: 'image/png', data: PNG } }] }] } };
      yield { type: 'result', subtype: 'success', session_id: 's', total_cost_usd: 0 };
    })()) as unknown as QueryFn;
    const r = await runTurn({ agent, cwd: tmpdir(), prompt: 'x', sessionId: null, userName: 'D', memoryDir: tmp('m-'), toolImagesDir: dir, onEvent: () => {} }, { query });
    const res = r.blocks.find((b) => b.type === 'tool_result');
    expect(res).toMatchObject({ type: 'tool_result', toolUseId: 't1', content: '' });
    expect((res as { images: string[] }).images[0]).toMatch(/\.png$/);
  });

  it('passes the browser server to the SDK only when tools are given', async () => {
    const base = { agent, cwd: tmpdir(), prompt: 'x', sessionId: null, userName: 'D', memoryDir: tmp('m-'), onEvent: () => {} };
    expect(Object.keys(buildOptions(base).mcpServers ?? {})).toEqual(['updates']); // post_update, every Claude turn (stage 38)
    const tools = createAgentTools({ cwd: tmpdir() });
    expect(Object.keys(buildOptions({ ...base, tools }).mcpServers ?? {})).toEqual(['browser', 'updates']);
  });
});

describe('the prompt', () => {
  it('tells Claude agents to screenshot only to review UI, and Codex agents nothing', async () => {
    const claude = buildPersonaAppend(agent, '/m/MEMORY.md', 'Derek');
    expect(claude).toContain('mcp__browser__screenshot');
    expect(claude).toContain('mcp__browser__dev_server');
    expect(claude).toMatch(/take one only to review or verify UI/);
    expect(claude).toMatch(/Otherwise don't take screenshots/);
    expect(buildPersonaAppend({ ...agent, engine: 'codex' }, '/m/MEMORY.md', 'Derek')).not.toContain('mcp__browser__');
  });
});

describe('files for cards and the viewer', () => {
  it('reports files in the folders, marks missing ones, and skips notes and outside paths', async () => {
    const cwd = tmp('cwd-');
    const dataDir = tmp('data-');
    writeFileSync(join(cwd, 'report.md'), '# Hi');
    mkdirSync(join(dataDir, 'agents', 'a1'), { recursive: true });
    writeFileSync(join(dataDir, 'agents', 'a1', 'MEMORY.md'), 'x');
    const infos = fileInfos([join(cwd, 'report.md'), join(cwd, 'gone.md'), join(dataDir, 'agents', 'a1', 'MEMORY.md'), '/etc/hosts', 'relative.md'], [cwd, dataDir], dataDir);
    expect(infos).toEqual([
      { path: join(cwd, 'report.md'), exists: true, size: 4, modifiedAt: expect.any(String) },
      { path: join(cwd, 'gone.md'), exists: false, size: null, modifiedAt: null },
    ]);
  });

  it('serves source as plain text and known types as themselves', async () => {
    expect(contentTypeOf('/a/b.ts')).toBe('text/plain; charset=utf-8');
    expect(contentTypeOf('/a/b.html')).toBe('text/html; charset=utf-8');
    expect(contentTypeOf('/a/b.pdf')).toBe('application/pdf');
    expect(contentTypeOf('/a/b.bin')).toBe('application/octet-stream');
  });

  async function setupApp() {
    const db = (await openTestDb());
    const bus = new EventBus();
    const dataDir = tmp('data-');
    const wsPath = join(dataDir, 'workspace');
    mkdirSync(wsPath);
    const ws = (await db.createWorkspace({ name: 'Default', path: wsPath }));
    (await db.setSetting('selected_workspace_id', ws.id));
    const a = db.createAgent({ name: 'Bot' });
    const conv = (await db.createConversation({ kind: 'direct', title: 'Bot' }));
    (await db.addMember(conv.id, a.id));
    const approvals = new ApprovalBroker({ db, bus });
    const turns = new TurnCoordinator({ db, bus, dataDir, approvals, run: async () => ({ text: '', blocks: [], sessionId: null, costUsd: 0, error: null }) });
    const orchestrator = new Orchestrator({ db, bus, turns, userName: 'Derek' });
    const app = createApp({ db, bus, turns, orchestrator, approvals, dataDir, importDir: dataDir, profile: new ProfileStore(db, dataDir, () => 'derek') });
    return { app, conv, wsPath, dataDir };
  }

  it('serves a file in the conversation folder with a sandbox CSP, and nothing outside it', async () => {
    const { app, conv, wsPath } = (await setupApp());
    writeFileSync(join(wsPath, 'page.html'), '<script>fetch("/api/agents")</script>');
    const url = (p: string, extra = '') => `/api/local-file?conv=${conv.id}&path=${encodeURIComponent(p)}${extra}`;
    const res = await app.request(url(join(wsPath, 'page.html')));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/^text\/html/);
    expect(res.headers.get('content-security-policy')).toMatch(/^sandbox allow-scripts/);
    expect(res.headers.get('content-disposition')).toBeNull();
    expect((await app.request(url(join(wsPath, 'page.html'), '&download=1'))).headers.get('content-disposition')).toBe('attachment; filename="page.html"');
    expect((await app.request(url('/etc/hosts'))).status).toBe(404);
    expect((await app.request(url(join(wsPath, '..', '..', 'x')))).status).toBe(404);
  });

  it('answers the file cards in one request', async () => {
    const { app, conv, wsPath } = (await setupApp());
    writeFileSync(join(wsPath, 'notes.md'), 'hello');
    const res = await app.request(`/api/conversations/${conv.id}/files`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ paths: [join(wsPath, 'notes.md'), join(wsPath, 'nope.md')] }),
    });
    const body = await res.json();
    expect(body.map((f: { exists: boolean; size: number | null }) => [f.exists, f.size])).toEqual([[true, 5], [false, null]]);
    const bad = await app.request(`/api/conversations/${conv.id}/files`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ paths: 'x' }) });
    expect(bad.status).toBe(400);
  });
});

describe('dev servers', () => {
  it('reads launch.json first, then the dev script', async () => {
    const cwd = tmp('proj-');
    writeFileSync(join(cwd, 'package.json'), JSON.stringify({ scripts: { dev: 'vite', start: 'node x' } }));
    expect(devCommands(cwd)).toEqual([{ name: 'dev', command: 'npm', args: ['run', 'dev'], env: {} }]);
    mkdirSync(join(cwd, '.claude'));
    writeFileSync(join(cwd, '.claude', 'launch.json'), JSON.stringify({ configurations: [
      { name: 'web', runtimeExecutable: 'npm', runtimeArgs: ['run', 'dev:web'], port: 5173, env: { A: 1 } },
      { name: 'prod', url: 'https://example.com' },
    ] }));
    expect(devCommands(cwd).map((c) => [c.name, c.command, c.args, c.env, c.url])).toEqual([
      ['web', 'npm', ['run', 'dev:web'], { A: '1' }, undefined], ['prod', '', [], {}, 'https://example.com'],
    ]);
    expect(devCommands(tmp('empty-'))).toEqual([]);
  });

  it('finds the URL a server prints', async () => {
    expect(urlFromLog('\x1b[32m  ➜  Local:   \x1b[1mhttp://localhost:5174/\x1b[0m')).toBe('http://localhost:5174/');
    expect(urlFromLog('listening on http://0.0.0.0:8080')).toBe('http://localhost:8080');
    expect(urlFromLog('nothing yet')).toBeNull();
  });

  it('starts a server on the PORT it is given, reuses it, and reports a crash with its output', async () => {
    const cwd = tmp('proj-');
    writeFileSync(join(cwd, 'server.mjs'), "import http from 'node:http'; http.createServer((q, s) => s.end('ok')).listen(Number(process.env.PORT));");
    writeFileSync(join(cwd, 'crash.mjs'), "console.error('boom: missing module'); process.exit(3);");
    mkdirSync(join(cwd, '.claude'));
    writeFileSync(join(cwd, '.claude', 'launch.json'), JSON.stringify({ configurations: [
      { name: 'app', runtimeExecutable: process.execPath, runtimeArgs: ['server.mjs'] },
      { name: 'bad', runtimeExecutable: process.execPath, runtimeArgs: ['crash.mjs'] },
    ] }));
    const servers = new DevServers(10_000);
    try {
      const first = await servers.start(cwd);
      expect(first).toMatchObject({ name: 'app', reused: false, others: ['bad'] });
      expect(await (await fetch(first.url)).text()).toBe('ok');
      expect(await servers.start(cwd)).toMatchObject({ url: first.url, reused: true });
      await expect(servers.start(cwd, 'bad')).rejects.toThrow(/exited \(code 3\)[\s\S]*boom: missing module/);
      await expect(servers.start(cwd, 'nope')).rejects.toThrow(/Available: app, bad/);
    } finally { servers.stopAll(); }
  });
});

describe('browser tool', () => {
  it('turns paths into file URLs', async () => {
    expect(toUrl('http://localhost:5173/x', '/p')).toBe('http://localhost:5173/x');
    expect(toUrl('localhost:3000', '/p')).toBe('http://localhost:3000');
    expect(toUrl('out/report.html', '/p')).toBe('file:///p/out/report.html');
  });

  it('opens a local page, clicks, types, and takes a screenshot (real headless Chromium)', async () => {
    const cwd = tmp('page-');
    writeFileSync(join(cwd, 'index.html'), `<title>Demo</title><input id="q"><button onclick="document.body.dataset.done=document.getElementById('q').value;console.error('clicked')">Go</button>`);
    const tools = createAgentTools({ cwd });
    const call = async (name: string, args: object) => (await tools.definitions.find((t) => t.name === name)!.handler(args as never, {})) as { content: Array<{ type: string; text?: string; data?: string }>; isError?: boolean };
    try {
      expect((await call('screenshot', {})).isError).toBe(true); // nothing open yet
      const opened = await call('open', { url: 'index.html' });
      expect(opened.content[0].text).toMatch(/Title: Demo[\s\S]*No console errors/);
      expect((await call('type', { selector: '#q', text: 'hello' })).isError).toBeUndefined();
      expect((await call('click', { text: 'Go' })).content[0].text).toMatch(/Console errors \(1\):\n- clicked/);
      const shot = await call('screenshot', { width: 390 });
      expect(shot.content[0]).toMatchObject({ type: 'image' });
      expect(Buffer.from(shot.content[0].data!, 'base64').subarray(1, 4).toString()).toBe('PNG');
      expect(shot.content[1].text).toMatch(/at 390×800/);
    } finally {
      await tools.close();
      await closeBrowser();
    }
  }, 60_000);
});
