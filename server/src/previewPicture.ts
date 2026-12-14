import { getBrowser } from './browserTool.ts';

/** What a page looks like when it is opened (stage 58). `problem`: it loaded but shows an error, with the details. */
export interface PageLook { title: string; picture: Buffer | null; problem: string | null }

/** A small desktop window: the picture is shown at 234px, and a wider page would be too small to make out. */
const SIZE = { width: 1024, height: 640 };

/** Opens a page in the headless browser (browserTool.ts), checks that something is there and takes its picture. A Mac
 *  without that browser gets no picture, and the page counts as fine: it already answered. */
export async function lookAtPage(url: string): Promise<PageLook> {
  let browser;
  try { browser = await getBrowser(); } catch { return { title: '', picture: null, problem: null }; }
  const context = await browser.newContext({ viewport: SIZE, deviceScaleFactor: 1, reducedMotion: 'reduce' });
  try {
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message.slice(0, 500)));
    await page.goto(url, { waitUntil: 'load', timeout: 45_000 });
    await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => {});
    const title = (await page.title().catch(() => '')).trim().slice(0, 80);
    // A dev server answers "200 OK" for a page whose code doesn't build, and draws the error over it.
    const found = await page.evaluate(() => {
      const overlay = document.querySelector('vite-error-overlay')?.shadowRoot?.textContent
        ?? document.querySelector('nextjs-portal')?.shadowRoot?.querySelector('[role="dialog"]')?.textContent
        ?? document.querySelector('#webpack-dev-server-client-overlay')?.textContent;
      const body = document.body;
      const blank = !body || (!body.innerText.trim() && !body.querySelector('img, svg, canvas, video, iframe, input, button'));
      return { overlay: overlay == null ? null : overlay.trim().slice(0, 1500) || 'The page shows an error.', blank };
    });
    const problem = found.overlay ?? (found.blank && errors.length ? errors.slice(0, 5).join('\n') : null);
    return { title, picture: await page.screenshot({ type: 'jpeg', quality: 78 }), problem };
  } finally { await context.close().catch(() => {}); }
}
