import { useState } from 'react';
import type { ConversationWithMembers } from 'shared';
import type { DirListing } from '../api.ts';
import { useStore } from '../store.ts';
import FolderBrowser, { GitNote } from './FolderBrowser.tsx';

/** Where a DM's agent works: the selected workspace (a chat/<agent> branch in it) or any folder as an override. */
export default function FolderField({ conv }: { conv: ConversationWithMembers }) {
  const { updateLimits, targets, workspaces, selectedWorkspaceId } = useStore();
  const target = targets[conv.id];
  const ws = workspaces.find((w) => w.id === selectedWorkspaceId);
  const [picking, setPicking] = useState(false);
  const [path, setPath] = useState('');
  const [info, setInfo] = useState<DirListing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const apply = async (cwdOverride: string | null) => {
    setSaving(true); setError(null);
    try { await updateLimits(conv.id, { cwdOverride }); setPicking(false); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setSaving(false); }
  };

  return (
    <div className="p-4 space-y-2" style={{ borderTop: '1px solid var(--line)' }}>
      <div className="text-[13px] font-black">Folder</div>
      {conv.cwdOverride ? (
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
      {picking && (
        <div className="space-y-2">
          <FolderBrowser value={conv.cwdOverride ?? ''} onChange={(p, i) => { setPath(p); setInfo(i); }} />
          <div className="text-[12px]"><GitNote info={info} /></div>
        </div>
      )}
      {error && <div className="text-xs" style={{ color: '#E01E5A' }}>{error}</div>}
      <div className="flex gap-2 justify-end">
        {picking ? (
          <>
            <button className="btn" onClick={() => setPicking(false)}>Cancel</button>
            <button className="btn primary" disabled={saving || !path.startsWith('/')} onClick={() => void apply(path)}>Use this folder</button>
          </>
        ) : (
          <>
            {conv.cwdOverride && <button className="btn" disabled={saving} onClick={() => void apply(null)}>Follow the workspace</button>}
            <button className="btn" onClick={() => { setPath(conv.cwdOverride ?? ''); setInfo(null); setPicking(true); }}>{conv.cwdOverride ? 'Change folder…' : 'Use another folder…'}</button>
          </>
        )}
      </div>
    </div>
  );
}
