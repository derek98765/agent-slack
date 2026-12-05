// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ContextMenu, openMenuAbove, useMenu } from '../src/menu.tsx';

describe('an open menu and scrolling (stage 47)', () => {
  let root: Root;
  let chat: HTMLElement, chip: HTMLElement, inChat: HTMLElement;
  const scroll = (target: EventTarget) => act(() => { target.dispatchEvent(new Event('scroll')); });
  const open = () => !!document.querySelector('.ctx-menu');

  beforeEach(async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    document.body.innerHTML = '<div id="chat"><button id="in-chat">⋯</button></div><button id="chip">in alpha</button><div id="host"></div>';
    chat = document.getElementById('chat')!; chip = document.getElementById('chip')!; inChat = document.getElementById('in-chat')!;
    root = createRoot(document.getElementById('host')!);
    await act(() => root.render(createElement(ContextMenu)));
  });
  afterEach(async () => {
    await act(() => useMenu.getState().close());
    await act(() => root.unmount());
    vi.unstubAllGlobals();
  });

  it('stays open while the chat scrolls by itself under a menu opened outside it, and closes when its own box scrolls', async () => {
    await act(() => openMenuAbove(chip, [{ label: 'proj-alpha', checked: true }, { label: 'Waiting on you', checked: false, toggle: true }]));
    expect(open()).toBe(true);
    expect([...document.querySelectorAll('.ctx-item')].map((b) => b.getAttribute('role'))).toEqual(['menuitemradio', 'menuitemcheckbox']);
    await scroll(chat);
    expect(open()).toBe(true);
    await act(() => { window.dispatchEvent(new Event('wheel')); });
    expect(open()).toBe(false);
    await act(() => openMenuAbove(inChat, [{ label: 'Copy' }]));
    await scroll(chat);
    expect(open()).toBe(false);
    await act(() => openMenuAbove(chip, [{ label: 'Copy' }]));
    await scroll(document);
    expect(open()).toBe(false);
  });
});
