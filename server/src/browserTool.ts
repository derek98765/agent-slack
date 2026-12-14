import { createSdkMcpServer, tool, type McpSdkServerConfigWithInstance, type SdkMcpToolDefinition } from '@anthropic-ai/claude-agent-sdk';
import { isAbsolute, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Browser, BrowserContext, Page } from 'playwright';
import { z } from 'zod';
import type { DevServers } from './devServers.ts';

/** The MCP server name: its tools reach the agent as mcp__browser__open, mcp__browser__screenshot, … */
export const BROWSER_SERVER = 'browser';

export interface AgentTools {
  server: McpSdkServerConfigWithInstance;
  /** The tool definitions (tests call their handlers directly). */
  definitions: SdkMcpToolDefinition<any>[];
  close(): Promise<void>;
}

const VIEWPORT = { width: 1280, height: 800 };
/** A full-page screenshot is cut at this height: taller images are shrunk so much the model can't read them. */
const MAX_FULL_HEIGHT = 6000;

// One headless Chromium for the whole app, started on first use; each turn gets its own context (cookies, tabs).
let browser: Promise<Browser> | null = null;
export function getBrowser(): Promise<Browser> {
  browser ??= import('playwright').then(({ chromium }) => chromium.launch()).catch((err: unknown) => {
    browser = null;
    throw new Error(`The browser could not start (${err instanceof Error ? err.message.split('\n')[0] : err}). Run "npx playwright install chromium" in the app's folder.`);
  });
  return browser;
}

export async function closeBrowser(): Promise<void> {
  const b = browser;
  browser = null;
  await b?.then((x) => x.close()).catch(() => {});
}

/** "http://…" as is; a path (absolute, or relative to the working folder) becomes a file:// URL. */
export function toUrl(target: string, cwd: string): string {
  const t = target.trim();
  if (/^(https?|file|about|data):/i.test(t)) return t;
  if (/^(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(t)) return `http://${t}`;
  return pathToFileURL(isAbsolute(t) ? t : resolve(cwd, t)).href;
}

const text = (s: string) => ({ content: [{ type: 'text' as const, text: s }] });
const fail = (s: string) => ({ content: [{ type: 'text' as const, text: s }], isError: true });
const clampSize = (n: number | undefined, fallback: number, max: number) => (n ? Math.max(200, Math.min(max, Math.round(n))) : fallback);

/** The browser and dev server tools for one turn. The page stays open between calls in the turn; `close` ends it. */
export function createAgentTools(opts: { cwd: string; devServers?: DevServers; /** The agent has the user's Chrome: this browser is its backup. */ backup?: boolean }): AgentTools {
  let context: BrowserContext | null = null;
  let page: Page | null = null;
  let errors: string[] = [];

  const ensurePage = async (size?: { width?: number; height?: number }): Promise<Page> => {
    if (!context) context = await (await getBrowser()).newContext({ viewport: VIEWPORT, deviceScaleFactor: 1 });
    if (!page || page.isClosed()) {
      page = await context.newPage();
      page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
      page.on('pageerror', (e) => errors.push(e.message.slice(0, 300)));
    }
    if (size?.width || size?.height) {
      await page.setViewportSize({ width: clampSize(size.width, VIEWPORT.width, 3840), height: clampSize(size.height, VIEWPORT.height, 2400) });
    }
    return page;
  };

  /** Page title, address and console errors since the last report. */
  const report = async (p: Page, lead: string) => {
    const errs = errors.splice(0);
    const title = await p.title().catch(() => '');
    return [lead, `URL: ${p.url()}`, `Title: ${title || '(none)'}`,
      errs.length ? `Console errors (${errs.length}):\n${errs.slice(0, 10).map((e) => `- ${e}`).join('\n')}` : 'No console errors.'].join('\n');
  };

  const settle = async (p: Page) => { await p.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {}); };

  const tools = [
    tool('open', (opts.backup ? 'BACKUP ONLY, for when the claude-in-chrome tools have failed or are missing. ' : '') + 'Open a page in a headless browser: a URL (http://localhost:5173) or a local file path (an HTML report). Returns the title and any console errors. Take a screenshot afterwards to see it.', {
      url: z.string().describe('URL, or a file path (absolute or relative to your working folder)'),
      width: z.number().optional().describe('Viewport width in px (default 1280)'),
      height: z.number().optional().describe('Viewport height in px (default 800)'),
    }, async (a) => {
      try {
        const p = await ensurePage(a);
        errors = [];
        const res = await p.goto(toUrl(a.url, opts.cwd), { waitUntil: 'load', timeout: 30_000 });
        await settle(p);
        return text(await report(p, `Opened (HTTP ${res?.status() ?? 'n/a'}).`));
      } catch (e) { return fail(`Could not open ${a.url}: ${e instanceof Error ? e.message.split('\n')[0] : e}`); }
    }, { alwaysLoad: true }),

    tool('screenshot', 'Screenshot the open page and look at it. Use it to check your UI work, and mention in your reply that you did: the user sees the screenshot in the chat.', {
      fullPage: z.boolean().optional().describe('The whole scrolling page instead of the viewport'),
      width: z.number().optional().describe('Resize the viewport first (e.g. 390 for a phone)'),
      height: z.number().optional(),
      selector: z.string().optional().describe('Only this element (CSS selector)'),
    }, async (a) => {
      if (!page) return fail('No page is open: call open first.');
      try {
        const p = await ensurePage(a);
        await settle(p);
        let buf: Buffer;
        let note = '';
        if (a.selector) buf = await p.locator(a.selector).first().screenshot({ timeout: 10_000 });
        else if (a.fullPage) {
          const h = await p.evaluate(() => document.documentElement.scrollHeight);
          const w = p.viewportSize()?.width ?? VIEWPORT.width;
          buf = h > MAX_FULL_HEIGHT ? await p.screenshot({ fullPage: true, clip: { x: 0, y: 0, width: w, height: MAX_FULL_HEIGHT } }) : await p.screenshot({ fullPage: true });
          if (h > MAX_FULL_HEIGHT) note = ` The page is ${h}px tall; only the top ${MAX_FULL_HEIGHT}px are shown.`;
        } else buf = await p.screenshot();
        const size = p.viewportSize();
        return { content: [
          { type: 'image' as const, data: buf.toString('base64'), mimeType: 'image/png' },
          { type: 'text' as const, text: `Screenshot of ${p.url()} at ${size?.width}×${size?.height}.${note}` },
        ] };
      } catch (e) { return fail(`Screenshot failed: ${e instanceof Error ? e.message.split('\n')[0] : e}`); }
    }, { alwaysLoad: true }),

    tool('click', 'Click an element on the open page, by CSS selector or by its visible text.', {
      selector: z.string().optional(),
      text: z.string().optional().describe('Visible text of the element (used when no selector is given)'),
    }, async (a) => {
      if (!page) return fail('No page is open: call open first.');
      if (!a.selector && !a.text) return fail('Give a selector or a text.');
      try {
        const target = a.selector ? page.locator(a.selector).first() : page.getByText(a.text!, { exact: false }).first();
        await target.click({ timeout: 10_000 });
        await settle(page);
        return text(await report(page, 'Clicked.'));
      } catch (e) { return fail(`Click failed: ${e instanceof Error ? e.message.split('\n')[0] : e}`); }
    }, { alwaysLoad: true }),

    tool('type', 'Type into a field on the open page (replaces its value), optionally pressing Enter.', {
      selector: z.string(),
      text: z.string(),
      submit: z.boolean().optional().describe('Press Enter afterwards'),
    }, async (a) => {
      if (!page) return fail('No page is open: call open first.');
      try {
        const field = page.locator(a.selector).first();
        await field.fill(a.text, { timeout: 10_000 });
        if (a.submit) { await field.press('Enter'); await settle(page); }
        return text(await report(page, a.submit ? 'Typed and pressed Enter.' : 'Typed.'));
      } catch (e) { return fail(`Typing failed: ${e instanceof Error ? e.message.split('\n')[0] : e}`); }
    }, { alwaysLoad: true }),

    ...(opts.devServers ? [tool('dev_server', "Start the project's dev server in your working folder (from .claude/launch.json or package.json) on a free port, or reuse the one already running, and return its URL. Use this instead of starting servers with Bash.", {
      name: z.string().optional().describe('A launch.json configuration name (default: the first)'),
    }, async (a) => {
      try {
        const r = await opts.devServers!.start(opts.cwd, a.name);
        return text([`${r.reused ? 'Already running' : 'Started'}: "${r.name}" at ${r.url}`,
          ...(r.others.length ? [`Other configurations: ${r.others.join(', ')}.`] : [])].join('\n'));
      } catch (e) { return fail(e instanceof Error ? e.message : String(e)); }
    }, { alwaysLoad: true })] : []),
  ];

  return {
    server: createSdkMcpServer({ name: BROWSER_SERVER, version: '1.0.0', tools }),
    definitions: tools,
    async close() {
      const c = context;
      context = null;
      page = null;
      await c?.close().catch(() => {});
    },
  };
}
