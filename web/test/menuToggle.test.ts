// @vitest-environment happy-dom
import { act, createElement, Fragment } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Select from '../src/components/Select.tsx';
import { ContextMenu, MoreButton, openMenuAt, useMenu } from '../src/menu.tsx';

const options = [{ value: 'a', label: 'Opus' }, { value: 'b', label: 'Sonnet' }];

describe('a menu opened from a button', () => {
  let root: Root;
  const clicked = vi.fn();
  /** A real click: the press comes first, then the click. */
  const press = (selector: string) => act(async () => {
    const el = document.querySelector<HTMLElement>(selector)!;
    el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  });
  const open = () => !!useMenu.getState().menu;

  beforeEach(async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    document.body.innerHTML = '<div id="host"></div>';
    root = createRoot(document.getElementById('host')!);
    await act(async () => root.render(createElement(Fragment, null,
      createElement(Select, { value: 'a', onChange: () => {}, options, 'aria-label': 'Model' }),
      createElement(MoreButton, { items: () => [{ label: 'Rename' }] }),
      createElement('p', { id: 'row', onClick: clicked, onContextMenu: (e: React.MouseEvent) => openMenuAt(e, [{ label: 'Copy' }]) }),
      createElement(ContextMenu))));
  });
  afterEach(async () => {
    await act(async () => { useMenu.getState().close(); root.unmount(); });
    clicked.mockClear();
    vi.unstubAllGlobals();
  });

  it.each(['.select-field', '.more-btn'])('%s opens it, closes it, and opens it again', async (button) => {
    await press(button); expect(open()).toBe(true);
    await press(button); expect(open()).toBe(false);
    await press(button); expect(open()).toBe(true);
  });

  it('another button still switches straight to its own menu', async () => {
    await press('.select-field');
    await press('.more-btn');
    expect(useMenu.getState().menu?.items).toHaveLength(1);
  });

  it('a right-click menu closes on a click on the same spot, which still counts there', async () => {
    await act(async () => { document.querySelector('#row')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })); });
    expect(open()).toBe(true);
    await press('#row');
    expect(open()).toBe(false);
    expect(clicked).toHaveBeenCalledOnce();
  });
});
