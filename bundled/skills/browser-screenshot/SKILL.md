---
name: browser-screenshot
description: Screenshot a web page in the user's real Chrome via your tool's Chrome extension, Claude for Chrome in Claude Code or the Codex Chrome extension in the Codex app — the current view, one section/element, or the full scrollable page — at desktop (1920), tablet (768) or mobile (393) width. Playwright MCP only where no Chrome extension works, such as the Codex CLI. Use whenever the user asks to "take a screenshot", "screenshot this page/section", "full page screenshot", "capture at mobile/tablet/desktop", or "save screenshots to <folder>".
---

# Browser screenshot

**Always use your tool's Chrome extension: Claude for Chrome in Claude Code, the Codex Chrome extension in the Codex app. Use the Playwright MCP only where no extension works, as set out in the shared conventions.** The point is the true render in the user's real Chrome.

**Never resize the browser window, at any width.** The user works in the same Chrome. Show every width, desktop included, in an iframe inside your own tab.

**In Codex,** follow the same steps with the Codex Chrome tools: open a tab, run the same page scripts in it, take clipped screenshots, close the tab. Never change the window size with `management.windows.update`, and use the iframe instead of the `viewport` override. Codex screenshots are JPEG, so save them as `.jpg`.

Speed comes from **few round trips**. Every response you wait on costs seconds, so follow this exact five-step flow and put everything else inside `browser_batch`:

1. `ToolSearch`: load the tools
2. `navigate`: open the page
3. batch: prepare and measure
4. batch: capture and close the tab
5. `Bash`: save or stitch

Don't ask questions you can default (size defaults to desktop, folder to `~/Downloads`). Don't `Read` the result afterwards, because the zoom image already shows in the chat.

## 1. Load the tools

One call: `select:mcp__claude-in-chrome__navigate,mcp__claude-in-chrome__browser_batch,mcp__claude-in-chrome__computer,mcp__claude-in-chrome__javascript_tool,mcp__claude-in-chrome__tabs_create_mcp,mcp__claude-in-chrome__tabs_close_mcp,mcp__claude-in-chrome__tabs_context_mcp`.

If the extension isn't connected, ask the user to connect it. Don't switch to another browser.

## 2. Open the page

Call `navigate` **standalone, without `tabId`**. It creates this session's tab group and tab by itself and returns the `tabId`. No separate `tabs_context_mcp` or `tabs_create_mcp` call is needed.

If other agents may be using Chrome, call `tabs_context_mcp` with `createIfEmpty: true`. If that created the group, use its blank tab. Otherwise call `tabs_create_mcp`. Pass your own `tabId` to `navigate`. Without it, `navigate` takes over the first tab in the group, which may be another agent's. Then label the tab (see "One labelled tab per agent" in `<bundle>/skills/conventions.md`).

## 3. Prepare and measure (one batch)

| Size | W | H (at most) |
|---|---|---|
| Desktop (default) | 1920 | 1050 |
| Tablet | 768 | 852 |
| Mobile | 393 | 852 |

For any other width the user or task names (1440, 1024), use that as W. Media queries inside the iframe follow its width, not the window's.

Use one `javascript_tool` item. It waits for readiness (not a fixed sleep), mounts the page in a same-origin iframe, does any setup the user asked for (clicking a tab, opening a menu), and returns everything step 4 needs:

```js
const until = async (f, ms = 3000) => { const t = Date.now(); while (!f() && Date.now() - t < ms) await new Promise(r => setTimeout(r, 100)); };
const ready = d => d.readyState === 'complete' && [...d.images].every(i => i.complete);
await until(() => ready(document));
const W = 1920, H = Math.min(1050, innerHeight), f = document.createElement('iframe');
f.id = '__shot'; f.src = location.href;
f.style.cssText = `position:fixed;top:0;left:0;width:${W}px;height:${H}px;max-width:none;border:0;z-index:2147483647;background:#fff`;
document.body.appendChild(f); await new Promise(r => f.onload = r); await until(() => ready(f.contentDocument));
const d = f.contentDocument, w = f.contentWindow;   // the page, from here on
// --- setup, e.g. a Radix tab or menu (they open on pointerdown) ---
// el.dispatchEvent(new PointerEvent('pointerdown', {bubbles: true})); el.click(); await new Promise(r => setTimeout(r, 400));
// --- target ---
const el = d.querySelector('<selector>');
el.scrollIntoView({ block: 'center' }); await new Promise(r => setTimeout(r, 300));
const r = el.getBoundingClientRect();
JSON.stringify({ win: innerWidth, vw: w.innerWidth, vh: w.innerHeight, x: r.x, y: r.y, right: r.right, bottom: r.bottom })
```

`vw` must equal W. If it doesn't, re-check once in the next batch before reporting.

- **Frame wider than the window** (`vw` > `win`): nothing is lost. Step 4 slides the frame sideways and captures it in tiles, at full sharpness. To see or click through the whole page at once, scale it instead: `const s = Math.min(1, innerWidth / W); f.style.transformOrigin = '0 0'; f.style.transform = 'scale(' + s + ')'`. Click at the frame's coordinates times `s`, and remove the transform before capturing.
- **The site refuses to load in an iframe:** capture the page at the window's current width, say which width that was, and don't resize.

**Full page:** replace the target part with this prep. It flattens sticky and fixed elements, plays scroll-reveal animations, and returns the tile offsets:

```js
d.querySelectorAll('*').forEach(e => { const p = w.getComputedStyle(e).position;
  if (p === 'sticky') e.style.position = 'static';
  else if (p === 'fixed') (e.tagName === 'NAV' || e.querySelector('nav')) ? e.style.position = 'absolute' : e.style.visibility = 'hidden'; });
const docH = () => d.documentElement.scrollHeight;
for (let y = 0; y < docH(); y += 800) { w.scrollTo(0, y); await new Promise(r => setTimeout(r, 120)); }
w.scrollTo(0, 0); await new Promise(r => setTimeout(r, 300));
const vh = w.innerHeight, h = docH(), offs = [];
for (let y = 0; y < h - vh; y += vh) offs.push(y); offs.push(Math.max(0, h - vh));
JSON.stringify({ h, vh, win: innerWidth, cw: d.documentElement.clientWidth, offs })
```

## 4. Capture and close (one batch)

**Capture with `computer` → `zoom`, never `screenshot`.** `screenshot` is capped at about 1568px wide and saved as a JPEG, so it comes out blurry. `zoom` saves a native 1:1 PNG for regions up to about 1500px wide. `region` is `[x0, y0, x1, y1]` in CSS px and must stay inside the viewport. Always pass `save_to_disk: true`, and never pass `scale`.

The batch is:

1. `hover` a spot outside the region, so the cursor isn't in the shot
2. the zoom(s)
3. `tabs_close_mcp`

What to zoom:

- **Section/element:** one zoom over `[x-16, y-16, right+16, bottom+16]`, kept inside the frame. If it runs past `win`, slide the frame first and subtract the slide from the x values.
- **Current view:** tiles across the frame, each at most as wide as the window and 1500px. For the tile starting at X, run `document.getElementById('__shot').style.left = '-<X>px'; await new Promise(r => setTimeout(r, 250))`, then zoom `[0, 0, tileWidth, vh]`. A 1920 frame in a window at least 960 wide is two tiles, X = 0 and 960.
- **Full page:** for each offset, scroll with `document.getElementById('__shot').contentWindow.scrollTo(0, <off>)`, wait 250ms, and take that row's tiles the same way. The last tile in a row is `cw - X` wide.

## 5. Save (one Bash call)

Name files `<page>-<section?>-<size>-<YYYYMMDD-HHMMSS>.png` in the folder the user named, or `~/Downloads`.

- **Single zoom:** `cp` the saved PNG to the output path.
- **Tiles:** stitch them, giving each tile's X (how far the frame was slid) and scroll offset. For one view the offsets are all 0 and `<h>` is `vh`:

```bash
python3 <bundle>/skills/browser-screenshot/scripts/stitch.py OUT.png <cw> <h> a0.png:0,0 b0.png:960,0 a1.png:0,<off1> b1.png:960,<off1> ...
```

Report each file's path and its real dimensions.
