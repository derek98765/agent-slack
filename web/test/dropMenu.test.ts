// @vitest-environment happy-dom
import { act, createElement, type ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkspaceInfo } from 'shared';
import { useStore } from '../src/store.ts';
import Rail from '../src/components/Rail.tsx';
import { CreateMenu, WorkspaceName } from '../src/components/WorkspaceSwitcher.tsx';

const ws = (id: string): WorkspaceInfo => ({ id, name: id, color: '', logo: '', path: `/${id}`, createdAt: '', isGit: true, branch: 'main', missing: false } as unknown as WorkspaceInfo);

describe('the menus under the workspace name, the + and your photo, with the keyboard', () => {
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
    useStore.setState({ loaded: true, workspaces: [ws('One'), ws('Two')], selectedWorkspaceId: 'One' });
  });
  afterEach(async () => {
    await act(() => root.unmount());
    document.body.removeEventListener('keydown', flush);
    useStore.setState({ loaded: false, workspaces: [], selectedWorkspaceId: null });
    vi.unstubAllGlobals();
  });

  it('↓ opens the create menu on its first row, then moves', async () => {
    await show(CreateMenu, '.sb-head-action');
    await press('ArrowDown');
    expect(focused()).toBe('Create agent');
    await press('ArrowDown');
    expect(focused()).toBe('Create channel');
    await press('ArrowUp');
    await press('ArrowUp');
    expect(focused()).toBe('Create workspace');
  });

  it('↓ opens the workspace menu on the workspace you are in', async () => {
    await show(WorkspaceName, '.ws-name');
    await press('ArrowDown');
    expect(document.activeElement?.getAttribute('aria-checked')).toBe('true');
    expect(focused()).toContain('/One');
    await press('ArrowDown');
    expect(focused()).toContain('/Two');
  });

  it('Enter and Space open both on the same rows', async () => {
    await show(CreateMenu, '.sb-head-action');
    await click();
    expect(focused()).toBe('Create agent');
    await press('Escape');
    expect(document.activeElement?.className).toBe('sb-head-action');
    await show(WorkspaceName, '.ws-name');
    await click();
    expect(focused()).toContain('/One');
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
