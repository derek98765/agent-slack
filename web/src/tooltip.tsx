import { useEffect, useLayoutEffect, useRef, useState } from 'react';

// The app's one tooltip (DESIGN.md, Tooltip). Anything with a `data-tip="…"` attribute gets it: no wrapper and no state
// at the call site. `data-tip-side` picks the side it prefers (default `top`). It is light on a light surface and dark on a dark one. Never use `title`: that is the browser's own.

export type TipSide = 'top' | 'bottom' | 'left' | 'right';
type Box = Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'>;

const ID = 'app-tooltip';
const GAP = 6; // between the button and the tooltip
const EDGE = 8; // kept free along the window's edges
const WIDE = 240; // a row or card wider than this has its tooltip where the pointer came in, not at its middle
const LABEL = 40; // characters: up to here it's a bold label, beyond it a sentence, set like one
const OPPOSITE: Record<TipSide, TipSide> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };
/** Keys that move the focus. Focus that moves any other way (a modal or menu giving it back) shows no tooltip. */
const MOVES = new Set(['Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End']);
const MODIFIERS = new Set(['Shift', 'Control', 'Alt', 'Meta']);

/** Where the tooltip goes: on the side asked for, else the opposite one, else any with room, and always inside the window.
 *  `x` centres it there instead of on the anchor. */
export function placeTip(anchor: Box, size: { width: number; height: number }, win: { width: number; height: number }, side: TipSide = 'top', x?: number) {
  const fits: Record<TipSide, boolean> = {
    top: anchor.top - GAP - size.height >= EDGE,
    bottom: anchor.bottom + GAP + size.height <= win.height - EDGE,
    left: anchor.left - GAP - size.width >= EDGE,
    right: anchor.right + GAP + size.width <= win.width - EDGE,
  };
  const at = ([side, OPPOSITE[side], 'top', 'bottom', 'right', 'left'] as const).find((s) => fits[s]) ?? side;
  const left = at === 'left' ? anchor.left - GAP - size.width : at === 'right' ? anchor.right + GAP : (x ?? (anchor.left + anchor.right) / 2) - size.width / 2;
  const top = at === 'top' ? anchor.top - GAP - size.height : at === 'bottom' ? anchor.bottom + GAP : (anchor.top + anchor.bottom - size.height) / 2;
  const keep = (n: number, length: number, max: number) => Math.round(Math.max(EDGE, Math.min(n, max - length - EDGE)));
  return { side: at, left: keep(left, size.width, win.width), top: keep(top, size.height, win.height) };
}

const tipOf = (target: EventTarget | null) => (target instanceof Element ? target.closest<HTMLElement>('[data-tip]:not([data-tip=""])') : null);

/** Text cut with "…", on one line or after a few. */
function isCut(el: Element): boolean {
  const s = getComputedStyle(el);
  return (s.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth) || (Number(s.webkitLineClamp) > 0 && el.scrollHeight > el.clientHeight);
}

/** Whether an element's tooltip has something to say now. Not when its own menu is open, nor behind an open menu, nor
 *  when it would only repeat text that can be read in full (a name or path that isn't cut). */
function worthShowing(el: HTMLElement): boolean {
  if (el.hasAttribute('aria-haspopup') && el.getAttribute('aria-expanded') === 'true') return false;
  const menus = [...document.querySelectorAll('[role="menu"]')];
  if (menus.length && !menus.some((m) => m.contains(el))) return false;
  if (el instanceof HTMLInputElement) return el.value !== el.dataset.tip || el.scrollWidth > el.clientWidth;
  if (!el.textContent?.includes(el.dataset.tip!)) return true;
  return [el, ...(el.parentElement ? [el.parentElement] : []), ...el.querySelectorAll('*')].some(isCut);
}

/** Content we don't write (a link in an agent's markdown) can carry a `title`: it becomes one of our tooltips before the browser shows its own. */
function adoptTitles(target: EventTarget | null): void {
  for (let el = target instanceof Element ? target.closest('[title]') : null; el; el = el.closest('[title]')) {
    if (!el.hasAttribute('data-tip')) el.setAttribute('data-tip', el.getAttribute('title')!);
    el.removeAttribute('title');
  }
}

type Rgb = [number, number, number];

/** The colours an element paints, top layer first, each with its alpha. A gradient counts as the average of its stops. */
export function layers(s: Pick<CSSStyleDeclaration, 'backgroundImage' | 'backgroundColor'>): [...Rgb, number][] {
  const colours = (css: string) => [...css.matchAll(/(rgba?|color)\((?:srgb )?([\d.e+-]+)[ ,]+([\d.e+-]+)[ ,]+([\d.e+-]+)(?:[ ,/]+([\d.e+-]+))?\)/g)]
    .map(([, f, r, g, b, a]): [...Rgb, number] => { const k = f === 'color' ? 255 : 1; return [+r * k, +g * k, +b * k, a === undefined ? 1 : +a]; });
  const gradients = (s.backgroundImage ?? '').replace(/url\((".*?"|'.*?'|[^)]*)\)/g, '').split(/(?=(?:linear|radial|conic)-gradient\()/).map(colours).filter((c) => c.length);
  const average = (stops: [...Rgb, number][]): [...Rgb, number] => {
    const a = stops.reduce((n, c) => n + c[3], 0);
    const of = (i: number) => (a ? stops.reduce((n, c) => n + c[i] * c[3], 0) / a : 0);
    return [of(0), of(1), of(2), a / stops.length];
  };
  return [...gradients.map(average), ...colours(s.backgroundColor ?? '').slice(0, 1)];
}

interface Size { width: number; height: number }

/** Where a picture is drawn in its box, for an `object-fit` or a `background-size` with its position (computed values). */
export function drawnAt(box: Size, pic: Size, fit: string, position: string): Size & { x: number; y: number } {
  const of = (v: string, whole: number) => (v.endsWith('%') ? (whole * parseFloat(v)) / 100 : parseFloat(v));
  const fits = [box.width / pic.width, box.height / pic.height];
  const scale = fit === 'cover' ? Math.max(...fits) : fit === 'contain' ? Math.min(...fits) : 1;
  let { width, height } = fit === 'fill' ? box : { width: pic.width * scale, height: pic.height * scale };
  if (/^[\d.]/.test(fit)) {
    const [w, h = 'auto'] = fit.split(' ');
    width = of(w, box.width);
    height = h === 'auto' ? (width * pic.height) / pic.width : of(h, box.height);
  }
  const [px = '50%', py = '50%'] = position.split(' ');
  return { width, height, x: of(px, box.width - width) || 0, y: of(py, box.height - height) || 0 };
}

const backgrounds = new Map<string, HTMLImageElement>(); // pictures drawn by CSS, loaded again (from the cache) to read them
const samples = new WeakMap<HTMLImageElement, { key: string; colour: [...Rgb, number] | null }>();

/** The picture an element draws (an `<img>`, or a background photo such as an avatar's) as one layer: its average colour
 *  under `target`, as solid as the share of `target` it covers. Null when there is none or it can't be read yet. */
function picture(n: Element, s: CSSStyleDeclaration, target: DOMRect): [...Rgb, number] | null {
  let img: HTMLImageElement | undefined;
  if (n instanceof HTMLImageElement) img = n;
  else {
    const url = /^url\("(?!data:)([^"]+)"\)$/.exec(s.backgroundImage ?? '')?.[1];
    if (!url) return null;
    img = backgrounds.get(url);
    if (!img) { img = new Image(); img.src = url; backgrounds.set(url, img); }
  }
  if (!img.complete || !img.naturalWidth) return null; // the next frame looks again
  const box = n.getBoundingClientRect();
  const pic = { width: img.naturalWidth, height: img.naturalHeight };
  const at = img === n ? drawnAt(box, pic, s.objectFit, s.objectPosition) : drawnAt(box, pic, s.backgroundSize, s.backgroundPosition);
  const x = Math.max(target.left, box.left, box.left + at.x), y = Math.max(target.top, box.top, box.top + at.y);
  const width = Math.min(target.right, box.right, box.left + at.x + at.width) - x, height = Math.min(target.bottom, box.bottom, box.top + at.y + at.height) - y;
  if (width <= 0 || height <= 0) return null;
  const k = pic.width / at.width, l = pic.height / at.height;
  const crop = [(x - box.left - at.x) * k, (y - box.top - at.y) * l, width * k, height * l] as const;
  const key = [img.currentSrc, ...crop.map(Math.round)].join();
  let seen = samples.get(img);
  if (seen?.key !== key) { seen = { key, colour: average(img, crop) }; samples.set(img, seen); }
  const c = seen.colour;
  return c && [c[0], c[1], c[2], (c[3] * width * height) / (target.width * target.height)];
}

/** The average colour of a part of a picture. Null for one the browser won't let us read (from another site). */
function average(img: HTMLImageElement, [x, y, width, height]: readonly [number, number, number, number]): [...Rgb, number] | null {
  const N = 16;
  const ctx = Object.assign(document.createElement('canvas'), { width: N, height: N }).getContext('2d');
  if (!ctx) return null;
  try {
    ctx.drawImage(img, x, y, width, height, 0, 0, N, N);
    const d = ctx.getImageData(0, 0, N, N).data;
    const sum = [0, 0, 0, 0];
    for (let i = 0; i < d.length; i += 4) { const a = d[i + 3] / 255; sum[0] += d[i] * a; sum[1] += d[i + 1] * a; sum[2] += d[i + 2] * a; sum[3] += a; }
    const a = sum[3];
    return a ? [sum[0] / a, sum[1] / a, sum[2] / a, a / (d.length / 4)] : null;
  } catch { return null; }
}

/** What is drawn behind an element, nearest first: everything under its middle, so also a picture it is laid over.
 *  Its ancestors, when its middle can't be reached (scrolled out of the window). */
function behind(el: Element, r: DOMRect): Element[] {
  const stack = document.elementsFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
  const i = stack.indexOf(el);
  if (i >= 0) return stack.slice(i + 1);
  const up: Element[] = [];
  for (let n = el.parentElement; n; n = n.parentElement) up.push(n);
  return up;
}

/** The colour behind an element: what is painted under it, pictures too, see-through layers mixed over the ones below,
 *  down to the first solid one. Measured, so it's right in any theme and on any surface (frame, page, menu, modal, photo). */
export function surfaceOf(el: Element): Rgb {
  const mix: Rgb = [0, 0, 0];
  let left = 1; // how much still shows through
  const add = ([r, g, b, a]: [...Rgb, number]) => { [r, g, b].forEach((c, i) => { mix[i] += c * a * left; }); left *= 1 - a; };
  const target = el.getBoundingClientRect();
  for (const n of behind(el, target)) {
    if (left <= 0.01) break;
    const s = getComputedStyle(n);
    const pic = picture(n, s, target);
    if (pic) add(pic);
    layers(s).forEach(add);
  }
  add([255, 255, 255, 1]); // the browser's own canvas
  return mix.map(Math.round) as Rgb;
}

/** Dark when white text would read better on it than black (WCAG relative luminance under 0.18). */
export function isDark(rgb: Rgb): boolean {
  const [r, g, b] = rgb.map((c) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.18;
}

interface Tip { el: HTMLElement; text: string; by: 'pointer' | 'focus'; /** The focused control, which may sit inside `el`. */ on: Element; x?: number }

/** Draws the tooltip. Rendered once, at the root (App.tsx). */
export function TooltipHost() {
  const [tip, setTip] = useState<Tip | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const pointer = useRef({ x: 0, y: 0 });
  const shown = useRef(tip); shown.current = tip;

  // Listens on the window, before anything else can stop the event.
  useEffect(() => {
    let quiet: HTMLElement | null = null; // pressed or dismissed: stays quiet until the pointer leaves it
    let moved = false; // the last key moved the focus
    const hide = (by?: Tip['by']) => setTip((t) => (t && (!by || t.by === by) ? null : t));
    const onMove = (e: PointerEvent) => { pointer.current = { x: e.clientX, y: e.clientY }; };
    const onOver = (e: PointerEvent) => {
      onMove(e);
      adoptTitles(e.target);
      const el = tipOf(e.target);
      if (el !== quiet) quiet = null;
      if (e.pointerType === 'touch' || e.buttons || (el && el === quiet)) return;
      if (!el || !worthShowing(el)) { hide('pointer'); return; }
      const r = el.getBoundingClientRect();
      setTip((t) => (t?.el === el ? t : { el, text: el.dataset.tip!, by: 'pointer', on: el, x: r.width > WIDE ? e.clientX : undefined }));
    };
    const onOut = (e: PointerEvent) => { if (!e.relatedTarget) { quiet = null; hide('pointer'); } }; // out of the window
    const onDown = (e: PointerEvent) => { moved = false; quiet = tipOf(e.target); hide(); };
    const onKey = (e: KeyboardEvent) => {
      if (MODIFIERS.has(e.key)) return;
      moved = MOVES.has(e.key);
      if (shown.current?.by === 'pointer') quiet = shown.current.el;
      hide();
    };
    const onFocus = (e: FocusEvent) => {
      const on = e.target;
      if (!moved || !(on instanceof Element) || !on.matches(':focus-visible')) return;
      const el = tipOf(on);
      if (el && worthShowing(el)) setTip({ el, text: el.dataset.tip!, by: 'focus', on });
    };
    const onBlur = () => hide('focus');
    const onAway = (e: FocusEvent) => { if (e.target === window) { moved = false; hide(); } }; // another window or app
    const off = new AbortController();
    const o = { capture: true, passive: true, signal: off.signal };
    window.addEventListener('pointermove', onMove, o);
    window.addEventListener('pointerover', onOver, o);
    window.addEventListener('pointerout', onOut, o);
    window.addEventListener('pointerdown', onDown, o);
    window.addEventListener('keydown', onKey, o);
    window.addEventListener('focusin', onFocus, o);
    window.addEventListener('focusout', onBlur, o);
    window.addEventListener('blur', onAway, o);
    return () => off.abort();
  }, []);

  // While it shows, it follows its element every frame: the page can scroll, the text and the surface can change, and the element can go
  // away, be hidden or be covered (a modal opening) without any pointer event.
  useLayoutEffect(() => {
    if (!tip) return;
    const { el, text, by, x } = tip;
    const place = () => {
      const b = box.current;
      if (!b) return;
      // offsetWidth, not getBoundingClientRect: the box may be at the first, smaller frame of its opening animation.
      const at = placeTip(el.getBoundingClientRect(), { width: b.offsetWidth, height: b.offsetHeight }, { width: window.innerWidth, height: window.innerHeight }, el.dataset.tipSide as TipSide | undefined, x);
      b.style.left = `${at.left}px`; b.style.top = `${at.top}px`; b.dataset.side = at.side;
      // Again each time too: the surface can be fading to its colour (a theme switch, a row's hover) when the tooltip shows.
      const surface = surfaceOf(el);
      b.style.setProperty('--tip-surface', `rgb(${surface.join(' ')})`); b.dataset.on = isDark(surface) ? 'dark' : 'light';
    };
    const stillThere = () => {
      const r = el.getBoundingClientRect();
      const p = by === 'pointer' ? pointer.current : { x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 };
      return el.contains(document.elementFromPoint(p.x, p.y));
    };
    let frame = 0;
    const follow = () => {
      const now = el.dataset.tip;
      if (!now || !stillThere()) { setTip((t) => (t === tip ? null : t)); return; }
      if (now !== text) { setTip((t) => (t === tip ? { ...tip, text: now } : t)); return; }
      place();
      frame = requestAnimationFrame(follow);
    };
    place();
    frame = requestAnimationFrame(follow);
    return () => cancelAnimationFrame(frame);
  }, [tip]);

  // Screen readers hear it as the control's description, unless its name already says the same.
  useLayoutEffect(() => {
    if (!tip) return;
    const { on, text } = tip;
    if ((on.getAttribute('aria-label') ?? on.textContent ?? '').includes(text)) return;
    const before = on.getAttribute('aria-describedby');
    on.setAttribute('aria-describedby', before ? `${before} ${ID}` : ID);
    return () => { if (before) on.setAttribute('aria-describedby', before); else on.removeAttribute('aria-describedby'); };
  }, [tip]);

  if (!tip) return null;
  const long = tip.text.length > LABEL || tip.text.includes('\n');
  return <div ref={box} id={ID} role="tooltip" className={`tooltip${long ? ' long' : ''}`}>{tip.text}</div>;
}
