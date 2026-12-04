import { Button, Card } from './ui/Controls.tsx';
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
    <Card appearance="details" className="space-y-2">
      <div className="text-ui font-black">Folder</div>
      {pending !== undefined ? (
        <div className="text-ui text-ink-muted">
          {pending ? <>After saving, works directly in the folder below.</> : <>After saving, follows the selected workspace{ws ? <> <b>{ws.name}</b></> : null}.</>}
        </div>
      ) : conv.cwdOverride ? (
        <div className="text-ui">
          Works directly in <code className="break-all">{conv.cwdOverride}</code>
          {target?.mode === 'override' && target.branch && <> (git, on <b>{target.branch}</b>)</>}.
          {target?.warning && <div className="text-xs mt-1 text-warn">{target.warning}</div>}
        </div>
      ) : (
        <div className="text-ui wrap-any">
          {ws ? (
            <>Follows the selected workspace <b>{ws.name}</b>{target?.mode === 'worktree' && <>, on branch <code>{target.branch}</code> in its own worktree</>}{target?.mode === 'dir' && ws.missing && <> (its folder <code className="break-all">{ws.path}</code> was moved or deleted)</>}{target?.mode === 'dir' && !ws.missing && <> (not a git repo, so directly in <code className="break-all">{ws.path}</code>)</>}.</>
          ) : (
            <>No workspace selected: the agent runs in <code>data/workspace</code>.</>
          )}
          {target?.warning && <div className="text-xs mt-1 text-danger">{target.warning}</div>}
        </div>
      )}
      <FolderPicker value={shown ?? ''} info={pending ? info : null} onChange={(p, i) => { setPending(p); setInfo(i); }} prompt="Choose the folder this agent works in" placeholder="Follows the workspace" />
      {error && <div className="text-xs text-danger">{error}</div>}
      <div className="flex gap-2 justify-end">
        {pending !== undefined && <Button onClick={() => { setPending(undefined); setInfo(null); }}>Undo</Button>}
        {shown && <Button onClick={() => { setPending(null); setInfo(null); }}>Follow the workspace</Button>}
        {!grouped && pending !== undefined && <Button appearance="primary" onClick={() => void apply()}>Use this folder</Button>}
      </div>
    </Card>
  );
}
