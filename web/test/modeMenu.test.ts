// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { lockedModesFor, modesFor, ModeMenu } from '../src/components/ModeSwitch.tsx';

describe('modes offered per channel type', () => {
  it('a work channel offers all three, a DM Build and Plan, and only a planning channel locks Build', () => {
    expect(modesFor('group')).toEqual(['work', 'discuss', 'plan']);
    expect(modesFor('direct')).toEqual(['work', 'plan']);
    expect(lockedModesFor(false)).toEqual({});
    expect(lockedModesFor(true)).toEqual({ work: 'Agents build in a work channel.' });
  });

  it('greys out Build in a planning channel with its tip, and picking it does nothing', async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    const onChange = vi.fn();
    await act(async () => { root.render(createElement(ModeMenu, { value: 'discuss', onChange, locked: lockedModesFor(true), planning: true })); });
    await act(async () => { host.querySelector<HTMLButtonElement>('.mode-btn')!.click(); });
    const items = [...host.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')];
    expect(items.map((b) => b.querySelector('b')?.textContent)).toEqual(['Build', 'Discuss', 'Plan']);
    expect(items[0].getAttribute('aria-disabled')).toBe('true');
    expect(items[0].getAttribute('data-tip')).toBe('Agents build in a work channel.');
    expect(items[1].getAttribute('aria-disabled')).toBeNull();
    const text = (i: number) => items[i].textContent ?? '';
    expect(text(2)).toContain('opens a work channel');
    expect(text(2)).not.toContain('team does it');
    expect(items[2].getAttribute('data-tip')).toContain('returns to Discuss');
    await act(async () => { items[0].click(); });
    expect(onChange).not.toHaveBeenCalled();
    await act(async () => { items[2].click(); });
    expect(onChange).toHaveBeenCalledWith('plan');
    await act(async () => { root.unmount(); });
    host.remove();
  });
});
