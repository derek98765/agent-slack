import { Button } from './ui/Controls.tsx';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { useStore, type Panel } from '../store.ts';
import Icon from './Icon.tsx';

/** A button that opens a `DropMenu`: whether it's open, and what the button needs. */
function useDropMenu() {
  const [open, setOpen] = useState(false);
  // Opened with the keyboard: start on the first row. With the mouse no row is marked until you point at one.
  const [byKey, setByKey] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  // Stable on purpose: a mousedown also clears the top bar's search, which re-renders the sidebar mid-event. A new
  // function each render would re-add the menu's outside-click listener just then, and that click would be missed.
  const close = useCallback(() => setOpen(false), []);
  const triggerProps = {
    ref: trigger,
    onClick: (e: React.MouseEvent) => { setByKey(e.detail === 0); setOpen((o) => !o); },
    onKeyDown: (e: ReactKeyboardEvent) => { if (e.key === 'ArrowDown' && !open) { e.preventDefault(); setByKey(true); setOpen(true); } },
    'aria-haspopup': 'menu' as const,
    'aria-expanded': open,
  };
  return { open, byKey, trigger, close, triggerProps };
}

// Every way out of the menu goes through leaveEditor: the create agent page is itself a panel, so opening another one
// would drop unsaved edits without asking.
const leaveEditor = (action: () => void) => useStore.getState().leaveEditor(action);
const opens = (panel: Panel) => () => leaveEditor(() => useStore.getState().openPanel(panel));
const createAgent = opens({ kind: 'new' });
const createChannel = opens({ kind: 'newChannel' });
const addWorkspace = opens({ kind: 'addWorkspace' });

// One highlighted row: the pointer moves the same focus the arrow keys do.
const hover = (e: React.MouseEvent<HTMLElement>) => { if (document.activeElement !== e.currentTarget) e.currentTarget.focus({ preventScroll: true }); };

/** The menus at the top of the sidebar and the rail, under their button. Arrow keys, Home and End move; Esc, Tab or a
 *  click outside closes it. It's drawn on the body, so the banners at the top don't cover it and the sidebar doesn't clip
 *  it. It starts on the checked row, else on the first one, or on no row with `startOnRow` off. */
function DropMenu({ trigger, onClose, label, className = '', startOnRow = true, children }: {
  trigger: RefObject<HTMLButtonElement | null>; onClose: () => void; label: string; className?: string; startOnRow?: boolean;
  /** `pick` closes the menu and runs the row's action. */
  children: (pick: (action: () => void) => void) => ReactNode;
}) {
  const list = useRef<HTMLDivElement>(null);
  const [pos] = useState(() => { const r = trigger.current!.getBoundingClientRect(); return { left: r.left, top: r.bottom + 4 }; });

  useLayoutEffect(() => {
    const el = list.current;
    (el?.querySelector<HTMLElement>('[aria-checked="true"]') ?? (startOnRow ? el?.querySelector<HTMLElement>('button:not(:disabled)') : el))?.focus();
  }, []);

  useEffect(() => {
    const onDown = (e: MouseEvent) => { if (!list.current?.contains(e.target as Node) && !trigger.current?.contains(e.target as Node)) onClose(); };
    // On the document, so the keys still work after a row's right-click menu took the focus and closed.
    const onKey = (e: KeyboardEvent) => {
      // The ↓ that opened the menu gets here too, after the button used it: it opens, it doesn't also move.
      if (e.defaultPrevented) return;
      if (e.key === 'Escape' || e.key === 'Tab') {
        if (e.key === 'Escape') e.preventDefault();
        trigger.current?.focus();
        onClose();
        return;
      }
      const rows = [...(list.current?.querySelectorAll<HTMLElement>('button:not(:disabled)') ?? [])];
      const at = rows.indexOf(document.activeElement as HTMLElement);
      const to = e.key === 'ArrowDown' ? (at + 1) % rows.length
        : e.key === 'ArrowUp' ? (at <= 0 ? rows.length : at) - 1
        : e.key === 'Home' ? 0
        : e.key === 'End' ? rows.length - 1 : null;
      if (to === null) return;
      e.preventDefault();
      rows[to]?.focus();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [trigger, onClose]);

  // The trigger gets the focus back first, so a modal opened from here returns it there when it closes.
  const pick = (action: () => void) => { trigger.current?.focus(); onClose(); action(); };

  return createPortal(
    <div ref={list} className={`ws-menu ${className}`} role="menu" aria-label={label} tabIndex={-1} style={pos}>{children(pick)}</div>,
    document.body,
  );
}

/** The create menu's rows. A channel belongs to a project, so without one that row is off and says why. */
export const createRows = (ctx: { hasWorkspaces: boolean }): { icon: string; label: string; action: () => void; off?: string }[] => [
  { icon: 'user', label: 'Create agent', action: createAgent },
  { icon: 'hash', label: 'Create channel', action: createChannel, off: ctx.hasWorkspaces ? undefined : 'Create a project first' },
  { icon: 'folder', label: 'Create project', action: addWorkspace },
];

/** The + at the right of the sidebar's head ("Chats"): a menu to create an agent, a channel or a project. */
export function CreateMenu() {
  const hasWorkspaces = useStore((s) => s.workspaces.length > 0);
  const loading = useStore((s) => !s.loaded && !s.workspaces.length);
  const { open, byKey, trigger, close, triggerProps } = useDropMenu();
  if (loading) return null;
  return (
    <>
      <Button appearance="plain" {...triggerProps} className="sb-head-action" data-tip="Create" aria-label="Create"><Icon name="plus" size={18} /></Button>
      {open && (
        <DropMenu trigger={trigger} onClose={close} label="Create" className="create" startOnRow={byKey}>
          {(pick) => createRows({ hasWorkspaces }).map((r) => (
            <Button appearance="plain" key={r.label} role="menuitem" tabIndex={-1} className="ws-menu-item" disabled={!!r.off} onClick={() => pick(r.action)} onMouseMove={hover}>
              <Icon name={r.icon} size={18} />
              <span className="min-w-0 text-sm">{r.label}{r.off && <span className="block text-xs">{r.off}</span>}</span>
            </Button>
          ))}
        </DropMenu>
      )}
    </>
  );
}
