import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { WorkspaceInfo } from 'shared';
import { useStore } from '../store.ts';
import WorkspaceAvatar from './WorkspaceAvatar.tsx';
import { Skeleton } from './Skeleton.tsx';
import Icon from './Icon.tsx';
import { openMenuAt, type MenuSpec } from '../menu.tsx';
import { resolveMissingFolder, workspaceMenu } from '../menus.ts';
import { errText, tell } from '../dialog.tsx';

const folderOf = (w: WorkspaceInfo) => w.path ?? 'Folder not set on this laptop';
const tooltip = (w: WorkspaceInfo) => `${w.name}\n${folderOf(w)}${w.path === null ? '' : w.isGit ? `\nBranch: ${w.branch ?? 'detached'}` : '\nNot a git repo'}`;

/** A workspace's right-click menu, opened from the switcher. Picking a row by mouse or keyboard first closes the workspace
 *  menu and gives its trigger the focus back, so a modal the pick opens isn't covered and returns the focus there. */
const rowMenu = (w: WorkspaceInfo, trigger: RefObject<HTMLButtonElement | null>, close: () => void): MenuSpec =>
  workspaceMenu(w).map((it) => it && it !== 'sep'
    ? { ...it, onSelect: () => { trigger.current?.focus(); close(); return it.onSelect?.(); } }
    : it);

/** What both triggers share: the workspaces, the selected one, and whether the menu is open. */
function useSwitcher() {
  const workspaces = useStore((s) => s.workspaces);
  const current = useStore((s) => s.workspaces.find((w) => w.id === s.selectedWorkspaceId) ?? null);
  const loading = useStore((s) => !s.loaded && !s.workspaces.length);
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  // Stable on purpose: a mousedown also clears the top bar's search, which re-renders the sidebar mid-event. A new
  // function each render would re-add the menu's outside-click listener just then, and that click would be missed.
  const close = useCallback(() => setOpen(false), []);
  const triggerProps = {
    ref: trigger,
    onClick: () => setOpen((o) => !o),
    onKeyDown: (e: ReactKeyboardEvent) => { if (e.key === 'ArrowDown' && !open) { e.preventDefault(); setOpen(true); } },
    onContextMenu: current ? (e: React.MouseEvent) => { setOpen(false); openMenuAt(e, rowMenu(current, trigger, close)); } : undefined,
    'aria-haspopup': 'menu' as const,
    'aria-expanded': open,
  };
  const menu = open && <WorkspaceMenu trigger={trigger} onClose={close} />;
  return { workspaces, current, loading, triggerProps, menu };
}

/** The top of the rail, like Slack's: the active workspace's logo, with the edges of up to two others under it. It opens
 *  the workspace menu. With no workspaces it's a + that adds the first one. */
export default function WorkspaceSwitcher() {
  const { workspaces, current, loading, triggerProps, menu } = useSwitcher();
  if (loading) return <span className="ws-stack" aria-busy="true"><Skeleton dark w={36} h={36} shape="md" /></span>;
  if (!workspaces.length) {
    return (
      <button className="ws-stack" onClick={addWorkspace} title="Add workspace" aria-label="Add workspace">
        <span className="ws-stack-empty"><Icon name="plus" size={20} /></span>
      </button>
    );
  }
  const others = workspaces.length - (current ? 1 : 0);
  return (
    <>
      <button {...triggerProps} className="ws-stack" title={current ? tooltip(current) : 'Choose a workspace'}
        aria-label={current ? `Workspace: ${current.name}. Switch workspace` : 'Choose a workspace'}>
        {current ? <WorkspaceAvatar ws={current} size={36} /> : <span className="ws-stack-empty"><Icon name="folder" size={20} /></span>}
        {others > 0 && <span className="ws-stack-edge" aria-hidden />}
        {others > 1 && <span className="ws-stack-edge" aria-hidden />}
      </button>
      {menu}
    </>
  );
}

/** The workspace's name at the top of the channel sidebar. It opens the same menu as the rail's logo. */
export function WorkspaceName() {
  const { current, workspaces, loading, triggerProps, menu } = useSwitcher();
  if (loading) return <Skeleton dark h={18} w={140} />;
  if (!workspaces.length) return <span className="truncate text-white font-black text-heading">No workspace</span>;
  return (
    <>
      <button {...triggerProps} className="ws-name" title={current ? tooltip(current) : undefined}>
        <span className="truncate">{current?.name ?? 'Choose a workspace'}</span>
        <Icon name="chevron-down" size={14} />
      </button>
      {menu}
    </>
  );
}

// Every way out of the menu goes through leaveEditor: the create agent page is itself a panel, so opening another one
// (or switching) would drop unsaved edits without asking.
const leaveEditor = (action: () => void) => useStore.getState().leaveEditor(action);
const addWorkspace = () => leaveEditor(() => useStore.getState().openPanel({ kind: 'addWorkspace' }));
const openSettings = () => leaveEditor(() => useStore.getState().openPanel({ kind: 'workspaceSettings' }));
const switchTo = (id: string) => {
  if (id === useStore.getState().selectedWorkspaceId) return;
  leaveEditor(() => { useStore.getState().selectWorkspace(id).then(() => {
      // A folder that was moved or deleted is found out here, before the first action in it fails.
      const ws = useStore.getState().workspaces.find((w) => w.id === id);
      if (ws?.missing) void resolveMissingFolder(ws);
    }).catch((e: unknown) => void tell(errText(e))); });
};

/** The workspace menu: one row per workspace (right-click for more), then settings for the active one and Add workspace.
 *  Arrow keys, Home and End move; Esc, Tab or a click outside closes it. It's drawn on the body, so the
 *  banners at the top don't cover it and the sidebar doesn't clip it. */
function WorkspaceMenu({ trigger, onClose }: { trigger: RefObject<HTMLButtonElement | null>; onClose: () => void }) {
  const workspaces = useStore((s) => s.workspaces);
  const selectedId = useStore((s) => s.selectedWorkspaceId);
  const current = workspaces.find((w) => w.id === selectedId);
  const list = useRef<HTMLDivElement>(null);
  const [pos] = useState(() => { const r = trigger.current!.getBoundingClientRect(); return { left: r.left, top: r.bottom + 4 }; });

  useLayoutEffect(() => {
    const el = list.current;
    (el?.querySelector<HTMLElement>('[aria-checked="true"]') ?? el?.querySelector<HTMLElement>('button'))?.focus();
  }, []);

  useEffect(() => {
    const onDown = (e: MouseEvent) => { if (!list.current?.contains(e.target as Node) && !trigger.current?.contains(e.target as Node)) onClose(); };
    // On the document, so the keys still work after a row's right-click menu took the focus and closed.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Tab') {
        if (e.key === 'Escape') e.preventDefault();
        trigger.current?.focus();
        onClose();
        return;
      }
      const rows = [...(list.current?.querySelectorAll<HTMLElement>('button') ?? [])];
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
  // One highlighted row: the pointer moves the same focus the arrow keys do.
  const hover = (e: React.MouseEvent<HTMLElement>) => { if (document.activeElement !== e.currentTarget) e.currentTarget.focus({ preventScroll: true }); };

  return createPortal(
    <div ref={list} className="ws-menu" role="menu" aria-label="Workspaces" style={pos}>
      <div className="ws-menu-list" role="group" aria-label="Switch workspace">
        {workspaces.map((w) => (
          <button key={w.id} role="menuitemradio" aria-checked={w.id === selectedId} tabIndex={-1} className="ws-menu-item" title={tooltip(w)}
            onClick={() => pick(() => switchTo(w.id))} onMouseMove={hover} onContextMenu={(e) => openMenuAt(e, rowMenu(w, trigger, onClose))}>
            <span className="ws-menu-logo"><WorkspaceAvatar ws={w} size={36} /></span>
            <span className="min-w-0 flex-1">
              <span className="block font-black text-sm truncate">{w.name}</span>
              <span className="ws-menu-path"><bdi>{folderOf(w)}</bdi></span>
            </span>
            {w.id === selectedId && <span className="ws-menu-check"><Icon name="check" size={18} /></span>}
          </button>
        ))}
      </div>
      <div className="ws-menu-sep" role="separator" />
      {current && (
        <button role="menuitem" tabIndex={-1} className="ws-menu-item" onClick={() => pick(openSettings)} onMouseMove={hover}>
          <span className="ws-menu-icon"><Icon name="sliders" size={18} /></span>
          <span className="text-sm">Workspace settings</span>
        </button>
      )}
      <button role="menuitem" tabIndex={-1} className="ws-menu-item" onClick={() => pick(addWorkspace)} onMouseMove={hover}>
        <span className="ws-menu-icon"><Icon name="plus" size={18} /></span>
        <span className="text-sm">Add workspace</span>
      </button>
    </div>,
    document.body,
  );
}
