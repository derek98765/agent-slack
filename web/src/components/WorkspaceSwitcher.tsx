import { Button } from './ui/Controls.tsx';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { WorkspaceInfo } from 'shared';
import { useStore, type Panel } from '../store.ts';
import WorkspaceAvatar from './WorkspaceAvatar.tsx';
import { Skeleton } from './Skeleton.tsx';
import Icon from './Icon.tsx';
import { openMenuAt, type MenuSpec } from '../menu.tsx';
import { promptIfFolderMissing, workspaceMenu } from '../menus.ts';
import { errText, tell } from '../dialog.tsx';

const folderOf = (w: WorkspaceInfo) => w.path ?? 'Folder not set on this laptop';
const tooltip = (w: WorkspaceInfo) => `${w.name}\n${folderOf(w)}${w.path === null ? '' : w.isGit ? `\nBranch: ${w.branch ?? 'detached'}` : '\nNot a git repo'}`;

/** A workspace's right-click menu, opened from the switcher. Picking a row by mouse or keyboard first closes the workspace
 *  menu and gives its trigger the focus back, so a modal the pick opens isn't covered and returns the focus there. */
const rowMenu = (w: WorkspaceInfo, trigger: RefObject<HTMLButtonElement | null>, close: () => void): MenuSpec =>
  workspaceMenu(w).map((it) => it && it !== 'sep'
    ? { ...it, onSelect: () => { trigger.current?.focus(); close(); return it.onSelect?.(); } }
    : it);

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

/** What both workspace triggers share: the workspaces, the selected one, and the menu. */
function useSwitcher() {
  const workspaces = useStore((s) => s.workspaces);
  const current = useStore((s) => s.workspaces.find((w) => w.id === s.selectedWorkspaceId) ?? null);
  const loading = useStore((s) => !s.loaded && !s.workspaces.length);
  const { open, trigger, close, triggerProps: props } = useDropMenu();
  const triggerProps = {
    ...props,
    onContextMenu: current ? (e: React.MouseEvent) => { close(); openMenuAt(e, rowMenu(current, trigger, close)); } : undefined,
  };
  const menu = open && <WorkspaceMenu trigger={trigger} onClose={close} />;
  return { workspaces, current, loading, triggerProps, menu };
}

/** The top of the rail, like Slack's: the active workspace's logo, with the edges of up to two others under it. It opens
 *  the workspace menu. With no workspaces it's a + that creates the first one. */
export default function WorkspaceSwitcher() {
  const { workspaces, current, loading, triggerProps, menu } = useSwitcher();
  if (loading) return <span className="ws-stack" aria-busy="true"><Skeleton dark w={36} h={36} shape="md" /></span>;
  if (!workspaces.length) {
    return (
      <Button appearance="plain" className="ws-stack" onClick={addWorkspace} data-tip="Create workspace" data-tip-side="right" aria-label="Create workspace">
        <span className="ws-stack-empty"><Icon name="plus" size={20} /></span>
      </Button>
    );
  }
  const others = workspaces.length - (current ? 1 : 0);
  return (
    <>
      <Button appearance="plain" {...triggerProps} className="ws-stack" data-tip={current ? tooltip(current) : 'Choose a workspace'} data-tip-side="right"
        aria-label={current ? `Workspace: ${current.name}. Switch workspace` : 'Choose a workspace'}>
        {current ? <WorkspaceAvatar ws={current} size={36} /> : <span className="ws-stack-empty"><Icon name="folder" size={20} /></span>}
        {others > 0 && <span className="ws-stack-edge" aria-hidden />}
        {others > 1 && <span className="ws-stack-edge" aria-hidden />}
      </Button>
      {menu}
    </>
  );
}

/** The workspace's name at the top of the channel sidebar. It opens the same menu as the rail's logo. */
export function WorkspaceName() {
  const { current, workspaces, loading, triggerProps, menu } = useSwitcher();
  if (loading) return <Skeleton dark h={18} w={140} />;
  if (!workspaces.length) return <span className="truncate min-w-0 text-(--sb-text-strong) font-black text-base">No workspace</span>;
  return (
    <>
      <Button appearance="plain" {...triggerProps} className="ws-name" data-tip={current ? tooltip(current) : undefined}>
        <span className="truncate">{current?.name ?? 'Choose a workspace'}</span>
        <Icon name="chevron-down" size={14} />
      </Button>
      {menu}
    </>
  );
}

// Every way out of the menu goes through leaveEditor: the create agent page is itself a panel, so opening another one
// (or switching) would drop unsaved edits without asking.
const leaveEditor = (action: () => void) => useStore.getState().leaveEditor(action);
const opens = (panel: Panel) => () => leaveEditor(() => useStore.getState().openPanel(panel));
const createAgent = opens({ kind: 'new' });
const createChannel = opens({ kind: 'newChannel' });
const addWorkspace = opens({ kind: 'addWorkspace' });
const openSettings = opens({ kind: 'workspaceSettings' });
const switchTo = (id: string) => {
  if (id === useStore.getState().selectedWorkspaceId) return;
  leaveEditor(() => { useStore.getState().selectWorkspace(id).then(() => promptIfFolderMissing(id)).catch((e: unknown) => void tell(errText(e))); });
};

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

/** The workspace menu: one row per workspace (right-click for more), then settings for the active one and Create workspace. */
function WorkspaceMenu({ trigger, onClose }: { trigger: RefObject<HTMLButtonElement | null>; onClose: () => void }) {
  const workspaces = useStore((s) => s.workspaces);
  const selectedId = useStore((s) => s.selectedWorkspaceId);
  const current = workspaces.find((w) => w.id === selectedId);
  return (
    <DropMenu trigger={trigger} onClose={onClose} label="Workspaces">
      {(pick) => (
        <>
          <div className="ws-menu-list" role="group" aria-label="Switch workspace">
            {workspaces.map((w) => (
              <Button appearance="plain" key={w.id} role="menuitemradio" aria-checked={w.id === selectedId} tabIndex={-1} className="ws-menu-item" data-tip={tooltip(w)} data-tip-side="right"
                onClick={() => pick(() => switchTo(w.id))} onMouseMove={hover} onContextMenu={(e) => openMenuAt(e, rowMenu(w, trigger, onClose))}>
                <span className="ws-menu-logo"><WorkspaceAvatar ws={w} size={36} /></span>
                <span className="min-w-0 flex-1">
                  <span className="block font-black text-sm truncate">{w.name}</span>
                  <span className="ws-menu-path"><bdi>{folderOf(w)}</bdi></span>
                </span>
                {w.id === selectedId && <span className="ws-menu-check"><Icon name="check" size={18} /></span>}
              </Button>
            ))}
          </div>
          <div className="ws-menu-sep" role="separator" />
          {current && (
            <Button appearance="plain" role="menuitem" tabIndex={-1} className="ws-menu-item" onClick={() => pick(openSettings)} onMouseMove={hover}>
              <span className="ws-menu-icon"><Icon name="gear" size={18} /></span>
              <span className="text-sm">Workspace settings</span>
            </Button>
          )}
          <Button appearance="plain" role="menuitem" tabIndex={-1} className="ws-menu-item" onClick={() => pick(addWorkspace)} onMouseMove={hover}>
            <span className="ws-menu-icon"><Icon name="plus" size={18} /></span>
            <span className="text-sm">Create workspace</span>
          </Button>
        </>
      )}
    </DropMenu>
  );
}

/** The create menu's rows. A channel belongs to a workspace, so without one that row is off and says why. */
export const createRows = (ctx: { hasWorkspaces: boolean; selected: boolean }): { icon: string; label: string; action: () => void; off?: string }[] => [
  { icon: 'user', label: 'Create agent', action: createAgent },
  { icon: 'hash', label: 'Create channel', action: createChannel, off: ctx.selected ? undefined : `${ctx.hasWorkspaces ? 'Choose' : 'Create'} a workspace first` },
  { icon: 'folder', label: 'Create workspace', action: addWorkspace },
];

/** The + after the workspace's name: a menu to create an agent, a channel or a workspace. */
export function CreateMenu() {
  const selected = useStore((s) => s.workspaces.some((w) => w.id === s.selectedWorkspaceId));
  const hasWorkspaces = useStore((s) => s.workspaces.length > 0);
  const loading = useStore((s) => !s.loaded && !s.workspaces.length);
  const { open, byKey, trigger, close, triggerProps } = useDropMenu();
  if (loading) return null;
  return (
    <>
      <Button appearance="plain" {...triggerProps} className="sb-head-action" data-tip="Create" aria-label="Create"><Icon name="plus" size={18} /></Button>
      {open && (
        <DropMenu trigger={trigger} onClose={close} label="Create" className="create" startOnRow={byKey}>
          {(pick) => createRows({ hasWorkspaces, selected }).map((r) => (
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
