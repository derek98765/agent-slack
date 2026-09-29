import { useEffect, useRef, useState } from 'react';
import { useStore } from '../store.ts';
import WorkspaceAvatar from './WorkspaceAvatar.tsx';
import { Skeleton } from './Skeleton.tsx';
import Icon from './Icon.tsx';
import { errText, tell } from '../dialog.tsx';

/** The dropdown at the top of the channel sidebar: the current workspace's name, the others, add, settings. Logos live
 *  in the far-left WorkspaceBar. */
export default function WorkspaceSwitcher() {
  const { workspaces, selectedWorkspaceId, selectWorkspace, openPanel, loaded } = useStore();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const current = workspaces.find((w) => w.id === selectedWorkspaceId) ?? null;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (root.current && !root.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  const pick = async (id: string) => {
    setOpen(false);
    try { await selectWorkspace(id); } catch (e) { void tell(errText(e)); }
  };

  if (!loaded && !current) return <Skeleton dark h={18} w={140} />;
  return (
    <div ref={root} className="relative min-w-0">
      <button className="flex items-center gap-2 min-w-0 text-white font-black text-heading" onClick={() => setOpen(!open)} aria-haspopup="menu" aria-expanded={open} title={current ? current.path ?? 'Folder not set on this laptop' : 'No workspace'}>
        <span className="truncate">{current?.name ?? 'No workspace'}</span>
        <Icon name="chevron-down" size={14} />
      </button>
      {open && (
        <div className="ws-menu" role="menu">
          {workspaces.map((w) => (
            <button key={w.id} role="menuitemradio" aria-checked={w.id === selectedWorkspaceId} className="ws-menu-item" onClick={() => void pick(w.id)}>
              <WorkspaceAvatar ws={w} size={28} />
              <span className="min-w-0">
                <span className="block font-black text-sm truncate">{w.name}{w.id === selectedWorkspaceId && <span className="ml-2 text-2xs font-normal text-ink-muted">current</span>}</span>
                <span className="block text-xs truncate text-ink-muted">{w.path === null ? 'Folder not set on this laptop' : <>{w.path}{w.isGit ? ` · ${w.branch ?? 'detached'}` : ' · not a git repo'}</>}</span>
              </span>
            </button>
          ))}
          {workspaces.length === 0 && <div className="px-3 py-2 text-ui text-ink-muted">Workspaces are project folders. Add one to create channels.</div>}
          <div className="border-t border-line" />
          <button role="menuitem" className="ws-menu-item" onClick={() => { setOpen(false); openPanel({ kind: 'addWorkspace' }); }}>
            <span className="w-7 h-7 rounded-sm grid place-items-center text-lead bg-surface-muted">+</span>
            <span className="font-bold text-sm">Add workspace</span>
          </button>
          {current && (
            <button role="menuitem" className="ws-menu-item" onClick={() => { setOpen(false); openPanel({ kind: 'workspaceSettings' }); }}>
              <span className="w-7 h-7 rounded-sm grid place-items-center bg-surface-muted"><Icon name="sliders" size={16} /></span>
              <span className="font-bold text-sm">Workspace settings</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
