// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { drawnAt, isDark, layers, placeTip, surfaceOf, TooltipHost } from '../src/tooltip.tsx';

const win = { width: 1000, height: 600 };
const size = { width: 100, height: 30 };
const at = (left: number, top: number, width = 32, height = 32) => ({ left, top, right: left + width, bottom: top + height });

describe('placeTip', () => {
  it('sits above its button, centred', () => {
    expect(placeTip(at(400, 300), size, win)).toEqual({ side: 'top', left: 366, top: 265 });
  });
  it('flips when there is no room on its side', () => {
    expect(placeTip(at(400, 10), size, win).side).toBe('bottom');
    expect(placeTip(at(960, 300), size, win, 'right').side).toBe('left');
  });
  it('takes a free side when neither its own nor the opposite fits', () => {
    expect(placeTip(at(0, 10, 1000), size, win, 'right').side).toBe('bottom');
  });
  it('stays 7px inside the window', () => {
    expect(placeTip(at(0, 300), size, win).left).toBe(7);
    expect(placeTip(at(968, 300), size, win).left).toBe(893);
    expect(placeTip(at(400, 590), { width: 100, height: 200 }, win, 'right').top).toBe(393);
  });
  it('can be centred on the pointer, for a wide row', () => {
    expect(placeTip(at(0, 300, 1000), size, win, 'top', 700).left).toBe(650);
  });
});

/** happy-dom has no layout: `stack` is what is under the middle of the button, top first. */
const paintedUnder = (stack: Element[]) => { document.elementsFromPoint = () => stack; };
beforeEach(() => paintedUnder([]));

describe('drawnAt', () => {
  const box = { width: 100, height: 100 }, tall = { width: 200, height: 400 };
  it('follows object-fit and background-size, with the position', () => {
    expect(drawnAt(box, tall, 'fill', '50% 50%')).toEqual({ x: 0, y: 0, width: 100, height: 100 });
    expect(drawnAt(box, tall, 'cover', '50% 50%')).toEqual({ x: 0, y: -50, width: 100, height: 200 });
    expect(drawnAt(box, tall, 'contain', '50% 50%')).toEqual({ x: 25, y: 0, width: 50, height: 100 });
    expect(drawnAt(box, tall, '250%', '50% 0px')).toEqual({ x: -75, y: 0, width: 250, height: 500 }); // a portrait's head crop
    expect(drawnAt(box, tall, 'auto', '0% 0%')).toEqual({ x: 0, y: 0, width: 200, height: 400 });
  });
});

describe('the surface a tooltip goes by', () => {
  /** A button inside nested boxes, outermost first, each with its background. */
  const on = (...boxes: string[]) => {
    document.body.innerHTML = boxes.reduceRight((html, css) => `<div style='${css}'>${html}</div>`, '<button style="background-color: rgb(0, 0, 0)">x</button>');
    return surfaceOf(document.querySelector('button')!);
  };
  it("is the nearest solid background, not the button's own", () => {
    expect(on('background-color: rgb(43, 10, 47)', 'background-color: rgb(255, 255, 255)', '')).toEqual([255, 255, 255]);
  });
  it('mixes see-through layers over what is below', () => {
    expect(on('background-color: rgb(0, 0, 0)', 'background-color: rgba(255, 255, 255, 0.2)')).toEqual([51, 51, 51]);
  });
  it('averages a gradient and skips an image over it', () => {
    const grain = 'url("data:image/svg+xml,%3Csvg fill=\'rgb(1,2,3)\'/%3E")';
    expect(layers({ backgroundImage: `${grain}, linear-gradient(160deg, rgb(100, 0, 0) 0%, rgb(0, 0, 100) 100%)`, backgroundColor: 'rgba(0, 0, 0, 0)' }))
      .toEqual([[50, 0, 50, 1], [0, 0, 0, 0]]);
    // Two gradients are two layers, and see-through stops only thin theirs out.
    expect(layers({ backgroundImage: 'radial-gradient(rgb(200, 0, 0), rgba(0, 0, 0, 0)), linear-gradient(rgb(0, 0, 9), rgb(0, 0, 9))', backgroundColor: 'color(srgb 1 0 0 / 0.5)' }))
      .toEqual([[200, 0, 0, 0.5], [0, 0, 9, 1], [255, 0, 0, 0.5]]);
  });
  it('is white when nothing is painted', () => { expect(on('')).toEqual([255, 255, 255]); });
  describe('over a picture', () => {
    /** A button beside a picture in a box, the picture drawn in one colour; `covers` is how much of the button it lies under. */
    const over = (boxColour: string, pixel: number[], covers = 1, css = false) => {
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
        drawImage: () => {}, getImageData: () => ({ data: Array.from({ length: 16 * 16 }, () => pixel).flat() }),
      } as never);
      vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true);
      vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(100);
      vi.spyOn(HTMLImageElement.prototype, 'naturalHeight', 'get').mockReturnValue(100);
      document.body.innerHTML = `<div style="background-color: ${boxColour}">${css ? '<span id="pic"></span>' : '<img id="pic" style="object-fit: fill">'}<button>x</button></div>`;
      const [box, pic, button] = [document.querySelector('div')!, document.getElementById('pic')!, document.querySelector('button')!];
      if (css) { pic.style.backgroundImage = 'url("/a.webp")'; pic.style.backgroundSize = 'cover'; }
      button.getBoundingClientRect = () => new DOMRect(0, 0, 20, 20);
      pic.getBoundingClientRect = () => new DOMRect(0, 0, 20 * covers, 20);
      paintedUnder([button, pic, box]);
      return surfaceOf(button);
    };
    afterEach(() => { vi.restoreAllMocks(); });

    it('is the picture, not the box it sits in, in light and dark', () => {
      expect(over('rgb(24, 24, 24)', [250, 250, 250, 255])).toEqual([250, 250, 250]);
      expect(over('rgb(255, 255, 255)', [10, 20, 30, 255])).toEqual([10, 20, 30]);
    });
    it('reads a photo drawn by CSS too (an avatar)', () => {
      expect(over('rgb(255, 255, 255)', [10, 20, 30, 255], 1, true)).toEqual([10, 20, 30]);
    });
    it('lets the box through where the picture is see-through or ends', () => {
      expect(over('rgb(0, 0, 0)', [200, 200, 200, 0])).toEqual([0, 0, 0]);
      expect(over('rgb(0, 0, 0)', [200, 200, 200, 255], 0.5)).toEqual([100, 100, 100]);
    });
    it("goes by the box when the picture can't be read", () => {
      over('rgb(24, 24, 24)', [250, 250, 250, 255]);
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: () => {}, getImageData: () => { throw new Error('tainted'); } } as never);
      const img = document.getElementById('pic') as HTMLImageElement;
      const fresh = img.cloneNode() as HTMLImageElement; // not read before
      fresh.getBoundingClientRect = img.getBoundingClientRect;
      paintedUnder([document.querySelector('button')!, fresh, document.querySelector('div')!]);
      expect(surfaceOf(document.querySelector('button')!)).toEqual([24, 24, 24]);
    });
  });
  it('calls a surface dark when white text reads better on it', () => {
    expect([[43, 10, 47], [24, 24, 24], [18, 100, 163], [11, 125, 101]].map((c) => isDark(c as [number, number, number]))).toEqual([true, true, true, true]);
    expect([[255, 255, 255], [234, 234, 234], [236, 178, 46]].map((c) => isDark(c as [number, number, number]))).toEqual([false, false, false]);
  });
});

describe('TooltipHost', () => {
  let root: Root;
  let under: Element | null; // what the pointer (or the focused button's middle) is over
  const tip = () => document.querySelector('[role="tooltip"]')?.textContent ?? null;
  const $ = (id: string) => document.getElementById(id)!;
  const fire = (el: EventTarget, type: string, init: PointerEventInit = {}) => act(() => { el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: 'mouse', ...init })); });
  const over = (el: Element) => { under = el; return fire(el, 'pointerover'); };
  const key = (k: string, el: Element = document.body) => act(() => { el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })); });
  const frame = () => act(() => new Promise<void>((r) => { requestAnimationFrame(() => setTimeout(r, 0)); }));

  beforeEach(async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    document.elementFromPoint = () => under;
    document.body.innerHTML = `<div id="host"></div><p id="text">Text</p>
      <button id="a" data-tip="Close" aria-label="Close"><svg id="icon"></svg></button>
      <button id="b" data-tip="Why it is off" disabled>Merge</button>
      <button id="c" data-tip="Emoji" aria-label="Emoji" aria-haspopup="true" aria-expanded="true"></button>
      <span id="name" data-tip="launch">launch</span>
      <a id="link" href="#" title="From markdown">docs</a>`;
    root = createRoot($('host'));
    await act(() => root.render(createElement(TooltipHost)));
  });
  afterEach(async () => { await act(() => root.unmount()); vi.unstubAllGlobals(); });

  it('shows at once on hover, from anything inside the button, and goes when the pointer leaves', async () => {
    await over($('icon'));
    expect(tip()).toBe('Close');
    await over($('text'));
    expect(tip()).toBeNull();
  });

  it('shows on a disabled button, and describes a control whose name says something else', async () => {
    await over($('b'));
    expect(tip()).toBe('Why it is off');
    expect($('b').getAttribute('aria-describedby')).toBe('app-tooltip');
    await over($('a'));
    expect($('b').hasAttribute('aria-describedby')).toBe(false);
    expect($('a').hasAttribute('aria-describedby')).toBe(false);
  });

  it('a press and Escape hide it until the pointer comes back', async () => {
    for (const dismiss of [() => fire($('a'), 'pointerdown'), () => key('Escape')]) {
      await over($('a'));
      await dismiss();
      expect(tip()).toBeNull();
      await over($('icon')); // still on the same button
      expect(tip()).toBeNull();
      await over($('text'));
      await over($('a'));
      expect(tip()).toBe('Close');
      await over($('text'));
    }
  });

  it('shows when the keyboard moves the focus there, not when a closing modal gives it back', async () => {
    const focusVisible = vi.spyOn(Element.prototype, 'matches').mockReturnValue(true);
    under = $('a');
    await key('Escape');
    await act(() => $('a').focus());
    expect(tip()).toBeNull();
    await act(() => $('a').blur());
    await key('Tab');
    await act(() => $('a').focus());
    expect(tip()).toBe('Close');
    await act(() => $('a').blur());
    expect(tip()).toBeNull();
    focusVisible.mockRestore();
  });

  it('goes when its button is removed or covered, and follows a change of text', async () => {
    await over($('a'));
    const look = () => document.querySelector<HTMLElement>('[role="tooltip"]')!.dataset.on;
    expect(look()).toBe('light');
    document.body.style.backgroundColor = 'rgb(24, 24, 24)';
    await frame(); await frame();
    expect(look()).toBe('dark');
    document.body.style.backgroundColor = '';
    $('a').dataset.tip = 'Closed';
    await frame(); await frame();
    expect(tip()).toBe('Closed');
    under = $('text'); // a modal opened over it
    await frame(); await frame();
    expect(tip()).toBeNull();
    await over($('b'));
    $('b').remove(); under = document.body;
    await frame(); await frame();
    expect(tip()).toBeNull();
  });

  it('keeps quiet on a button whose popover is open, and behind an open menu', async () => {
    await over($('c'));
    expect(tip()).toBeNull();
    document.body.insertAdjacentHTML('beforeend', '<div role="menu"><button id="row" data-tip="More about it">Row</button></div>');
    await over($('a'));
    expect(tip()).toBeNull();
    await over($('row'));
    expect(tip()).toBe('More about it');
  });

  it("doesn't repeat text that can be read in full", async () => {
    await over($('name'));
    expect(tip()).toBeNull();
    $('name').style.textOverflow = 'ellipsis';
    Object.defineProperties($('name'), { scrollWidth: { value: 200 }, clientWidth: { value: 100 } });
    await over($('text'));
    await over($('name'));
    expect(tip()).toBe('launch');
  });

  it("turns a title we didn't write into ours", async () => {
    await over($('link'));
    expect(tip()).toBe('From markdown');
    expect($('link').hasAttribute('title')).toBe(false);
  });
});
