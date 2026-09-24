import { useEffect, useRef, useState } from 'react';
import { useStore } from '../store.ts';
import WorkspaceAvatar from './WorkspaceAvatar.tsx';

/** The dropdown at the top of the channel sidebar: current workspace (avatar + name), the others, add, settings. */
export default function WorkspaceSwitcher() {
  const { workspaces, selectedWorkspaceId, selectWorkspace, openPanel } = useStore();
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
    try { await selectWorkspace(id); } catch (e) { alert(e instanceof Error ? e.message : String(e)); }
  };

  return (
    <div ref={root} className="relative min-w-0">
      <button className="flex items-center gap-2 min-w-0 text-white font-black text-[17px]" onClick={() => setOpen(!open)} aria-haspopup="menu" aria-expanded={open} title={current?.path ?? 'No workspace'}>
        {current ? <WorkspaceAvatar ws={current} /> : <span className="w-[22px] h-[22px] rounded bg-white/30 shrink-0" aria-hidden />}
        <span className="truncate">{current?.name ?? 'No workspace'}</span>
        <span className="text-xs">▾</span>
      </button>
      {open && (
        <div className="ws-menu" role="menu">
          {workspaces.map((w) => (
            <button key={w.id} role="menuitemradio" aria-checked={w.id === selectedWorkspaceId} className="ws-menu-item" onClick={() => void pick(w.id)}>
              <WorkspaceAvatar ws={w} size={28} />
              <span className="min-w-0">
                <span className="block font-black text-[14px] truncate">{w.name}{w.id === selectedWorkspaceId && <span className="ml-2 text-[11px] font-normal" style={{ color: 'var(--ink-muted)' }}>current</span>}</span>
                <span className="block text-[12px] truncate" style={{ color: 'var(--ink-muted)' }}>{w.path}{w.isGit ? ` · ${w.branch ?? 'detached'}` : ' · not a git repo'}</span>
              </span>
            </button>
          ))}
          {workspaces.length === 0 && <div className="px-3 py-2 text-[13px]" style={{ color: 'var(--ink-muted)' }}>No workspaces yet. Add a project folder to get channels.</div>}
          <div style={{ borderTop: '1px solid var(--line)' }} />
          <button role="menuitem" className="ws-menu-item" onClick={() => { setOpen(false); openPanel({ kind: 'addWorkspace' }); }}>
            <span className="w-7 h-7 rounded grid place-items-center text-[16px]" style={{ background: 'var(--hover-row)' }}>+</span>
            <span className="font-bold text-[14px]">Add workspace</span>
          </button>
          {current && (
            <button role="menuitem" className="ws-menu-item" onClick={() => { setOpen(false); openPanel({ kind: 'workspaceSettings' }); }}>
              <span className="w-7 h-7 rounded grid place-items-center text-[16px]" style={{ background: 'var(--hover-row)' }}>⚙</span>
              <span className="font-bold text-[14px]">Workspace settings</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
