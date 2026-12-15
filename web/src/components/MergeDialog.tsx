import { useState, type ReactNode } from 'react';
import type { BranchChanges, ConversationWithMembers } from 'shared';
import { api } from '../api.ts';
import Modal, { ModalHead } from './Modal.tsx';
import { Checkbox } from './ui/Checkbox.tsx';
import { Button } from './ui/Controls.tsx';

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** A confirm dialog above Details. */
export function Confirm({ title, children, confirmLabel, busy, error, onConfirm, onClose }: {
  title: string; children: ReactNode; confirmLabel: string; busy: boolean; error: string | null;
  onConfirm: () => void; onClose: () => void;
}) {
  return (
    <Modal label={title} onClose={onClose} busy={busy} top className="w-[432px]">
      <ModalHead title={title} onClose={onClose} small />
      <div className="px-5 pb-5 space-y-4">
        <div className="text-sm space-y-3">{children}</div>
        {error && <div className="text-ui text-danger" role="alert">{error}</div>}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose} disabled={busy}>Cancel</Button>
          <Button appearance="primary" onClick={onConfirm} disabled={busy} autoFocus>{busy ? 'Working…' : confirmLabel}</Button>
        </div>
      </div>
    </Modal>
  );
}

/** Merges a work channel's branch into the base branch, from its Code changes tab or a task's result card. */
export default function MergeDialog({ conv, data, onMerged, onClose }: {
  conv: ConversationWithMembers; data: Pick<BranchChanges, 'base' | 'branch' | 'repoPath' | 'worktreePath'>;
  onMerged: (r: { commit: string; worktreeError: string | null }) => void; onClose: () => void;
}) {
  const [moveToDone, setMoveToDone] = useState(true);
  const [removeWorktree, setRemoveWorktree] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const merge = async () => {
    setBusy(true); setError(null);
    try { onMerged(await api.merge(conv.id, { moveToDone: moveToDone && !!conv.taskId, removeWorktree: removeWorktree && !!data.worktreePath })); }
    catch (e) { setError(errText(e)); setBusy(false); }
  };
  return (
    <Confirm title={`Merge into ${data.base}`} confirmLabel="Merge" busy={busy} error={error} onConfirm={() => void merge()} onClose={onClose}>
      <p>Merges <b>{data.branch}</b> into <b>{data.base}</b> in <span className="font-mono text-xs">{data.repoPath}</span>, with a merge commit.</p>
      <p className="text-ui text-ink-muted">Your checkout must be on {data.base} with no uncommitted changes. On a conflict nothing is changed.</p>
      {conv.taskId && <label className="flex items-center gap-2"><Checkbox checked={moveToDone} onChange={(e) => setMoveToDone(e.target.checked)} />Move the task to Done</label>}
      {data.worktreePath && <label className="flex items-center gap-2"><Checkbox checked={removeWorktree} onChange={(e) => setRemoveWorktree(e.target.checked)} />Remove the worktree (the branch is kept)</label>}
    </Confirm>
  );
}
