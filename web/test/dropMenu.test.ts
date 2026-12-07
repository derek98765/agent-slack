// @vitest-environment happy-dom
import { act, createElement, type ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkspaceInfo } from 'shared';
import { useStore } from '../src/store.ts';
import Rail from '../src/components/Rail.tsx';
import Sidebar from '../src/components/Sidebar.tsx';

const ws = (id: string): WorkspaceInfo => ({ id, name: id, color: '', logo: '', path: `/${id}`, createdAt: '', isGit: true, branch: 'main', missing: false } as unknown as WorkspaceInfo);

describe('the sidebar switch and the profile menu, with the keyboard', () => {
  let root: Root;
  const flush = () => flushSync(() => {});
  const focused = () => document.activeElement?.textContent ?? '';
  const press = (key: string) => act(() => { document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); });
  /** Enter and Space on a button: the browser clicks it, with no mouse button (detail 0). */
  const click = () => act(() => { document.activeElement!.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 })); });
  const show = async (c: ComponentType, button: string) => {
    await act(() => root.render(createElement(c)));
    await act(() => document.querySelector<HTMLElement>(button)!.focus());
  };

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    document.body.innerHTML = '<div id="host"></div>';
    root = createRoot(document.getElementById('host')!);
    // In a browser the menu is up, listening on the document, before the key that opened it gets there.
    document.body.addEventListener('keydown', flush);
    useStore.setState({ loaded: true, workspaces: [ws('One'), ws('Two')] });
  });
  afterEach(async () => {
    await act(() => root.unmount());
    document.body.removeEventListener('keydown', flush);
    useStore.setState({ loaded: false, workspaces: [] });
    vi.unstubAllGlobals();
  });

  it('moves focus and selection between HQ and Projects', async () => {
    useStore.setState({ chatMode: 'general', conversations: [] });
    await show(Sidebar, '.sb-head [role="radio"][tabindex="0"]');
    expect(document.querySelectorAll('.sb-head button')).toHaveLength(2);
    expect(focused()).toBe('HQ');
    expect(document.activeElement?.querySelector('svg [fill="currentColor"]')).not.toBeNull();
    expect(document.querySelector('[role="radio"][aria-checked="false"] svg [fill="currentColor"]')).toBeNull();
    await press('ArrowRight');
    expect(focused()).toBe('Projects');
    expect(document.activeElement?.getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement?.querySelector('svg [fill="currentColor"]')).not.toBeNull();
    expect(document.querySelector('[role="radio"][aria-checked="false"] svg [fill="currentColor"]')).toBeNull();
    expect(document.querySelector('nav')?.getAttribute('aria-label')).toBe('Projects');
    await press('Home');
    expect(focused()).toBe('HQ');
    expect(document.activeElement?.getAttribute('aria-checked')).toBe('true');
  });

  it('↓, ↑, Enter and Space open the profile menu on its first row', async () => {
    await show(Rail, '.rail-me');
    for (const open of [() => press('ArrowDown'), () => press('ArrowUp'), click]) {
      await open();
      expect(focused()).toBe('Profile');
      await press('Escape');
      expect(document.activeElement?.className).toBe('rail-me');
    }
  });
});
