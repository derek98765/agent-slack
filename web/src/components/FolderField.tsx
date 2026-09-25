import { useState } from 'react';
import type { ConversationWithMembers } from 'shared';
import type { DirListing } from '../api.ts';
import { useSaver } from '../saveGroup.tsx';
import { useStore } from '../store.ts';
import FolderPicker from './FolderPicker.tsx';

/** Where a DM's agent works: the selected workspace (a chat/<agent> branch in it) or any folder as an override.
 *  A change is staged here and written by the surrounding "Save changes". */
export default function FolderField({ conv }: { conv: ConversationWithMembers }) {
  const { updateLimits, targets, workspaces, selectedWorkspaceId } = useStore();
  const target = targets[conv.id];
  const ws = workspaces.find((w) => w.id === selectedWorkspaceId);
  // undefined = unchanged; null = follow the workspace; a path = work directly in that folder.
  const [pending, setPending] = useState<string | null | undefined>(undefined);
  const [info, setInfo] = useState<DirListing | null>(null);
  const [error, setError] = useState<string | null>(null);

  const persist = async () => { await updateLimits(conv.id, { cwdOverride: pending ?? null }); setPending(undefined); setInfo(null); };
  const grouped = useSaver(`folder-${conv.id}`, { dirty: pending !== undefined && pending !== conv.cwdOverride, save: persist });
  const apply = async () => {
    setError(null);
    try { await persist(); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };

  const shown = pending === undefined ? conv.cwdOverride : pending;
  return (
    <div className="p-5 space-y-2" style={{ borderTop: '1px solid var(--line)' }}>
      <div className="text-[13px] font-black">Folder</div>
      {pending !== undefined ? (
        <div className="text-[13px]" style={{ color: 'var(--ink-muted)' }}>
          {pending ? <>After saving, works directly in the folder below.</> : <>After saving, follows the selected workspace{ws ? <> <b>{ws.name}</b></> : null}.</>}
        </div>
      ) : conv.cwdOverride ? (
        <div className="text-[13px]">
          Works directly in <code className="break-all">{conv.cwdOverride}</code>
          {target?.mode === 'override' && target.branch && <> (git, on <b>{target.branch}</b>)</>}.
          {target?.warning && <div className="text-xs mt-1" style={{ color: '#E8912D' }}>{target.warning}</div>}
        </div>
      ) : (
        <div className="text-[13px]">
          {ws ? (
            <>Follows the selected workspace <b>{ws.name}</b>{target?.mode === 'worktree' && <>, on branch <code>{target.branch}</code> in its own worktree</>}{target?.mode === 'dir' && <> (not a git repo, so directly in <code className="break-all">{ws.path}</code>)</>}.</>
          ) : (
            <>No workspace selected: the agent runs in <code>data/workspace</code>.</>
          )}
          {target?.warning && <div className="text-xs mt-1" style={{ color: '#E01E5A' }}>{target.warning}</div>}
        </div>
      )}
      <FolderPicker value={shown ?? ''} info={pending ? info : null} onChange={(p, i) => { setPending(p); setInfo(i); }} prompt="Choose the folder this agent works in" placeholder="Follows the workspace" />
      {error && <div className="text-xs" style={{ color: '#E01E5A' }}>{error}</div>}
      <div className="flex gap-2 justify-end">
        {pending !== undefined && <button className="btn" onClick={() => { setPending(undefined); setInfo(null); }}>Undo</button>}
        {shown && <button className="btn" onClick={() => { setPending(null); setInfo(null); }}>Follow the workspace</button>}
        {!grouped && pending !== undefined && <button className="btn primary" onClick={() => void apply()}>Use this folder</button>}
      </div>
    </div>
  );
}
