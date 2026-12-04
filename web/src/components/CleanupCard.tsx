import { Button, Pill } from './ui/Controls.tsx';
import { useEffect, useState } from 'react';
import type { CleanupBlock, CleanupRow } from 'shared';
import { api } from '../api.ts';
import { archiveItem } from '../menus.ts';
import { useStore } from '../store.ts';
import { formatWhen } from '../tasks.ts';
import Icon from './Icon.tsx';
import Modal, { ModalHead } from './Modal.tsx';
import { SkelAvatarRow } from './Skeleton.tsx';

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The buttons under the admin's cleanup reminder in its DM. While it waits: Clean up all and Take a look (no decline:
 *  it can simply be ignored). Once cleaned up: Undo. The message text itself says how many and what happened. */
export default function CleanupCard({ messageId, block }: { messageId: string; block: CleanupBlock }) {
  const openPanel = useStore((s) => s.openPanel);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true); setError(null);
    try { await fn(); } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  };
  if (!block.cleaned && !block.channelIds.length) return null;
  return (
    <div className="cleanup-card">
      {block.cleaned ? (
        <Button compact disabled={busy} onClick={() => void run(() => api.cleanupUndo(messageId))}>
          <Icon name="refresh" size={13} />{busy ? 'Undoing…' : 'Undo'}
        </Button>
      ) : <>
        <Button appearance="primary" compact disabled={busy} onClick={() => void run(() => api.cleanupAll(messageId))}>
          <Icon name="archive" size={13} />{busy ? 'Cleaning up…' : 'Clean up all'}
        </Button>
        <Button compact disabled={busy} onClick={() => openPanel({ kind: 'cleanup', messageId })}>Take a look</Button>
      </>}
      {error && <span className="text-xs text-danger" role="alert">{error}</span>}
    </div>
  );
}

/** Take a look: each inactive channel with its last activity and whether its branch is merged, each with Clean up. */
export function CleanupModal({ messageId }: { messageId: string }) {
  const { closePanel, openConversation } = useStore();
  const [rows, setRows] = useState<CleanupRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const load = () => api.cleanupRows(messageId).then(setRows, (e) => setError(errText(e)));
  useEffect(() => { void load(); }, [messageId]); // eslint-disable-line react-hooks/exhaustive-deps
  const clean = async (r: CleanupRow) => {
    setBusyId(r.id);
    try { await archiveItem({ conversationId: r.id }, `#${r.title}`); await load(); } finally { setBusyId(null); }
  };
  return (
    <Modal label="Inactive channels" onClose={closePanel} className="w-[560px] max-h-[80vh]">
      <ModalHead title="Inactive channels" onClose={closePanel} className="px-6 pt-6 pb-4 border-b border-line" />
      <div className="overflow-y-auto p-6">
        <p className="text-ui text-ink-muted mb-4">Their tasks are Done and nobody has posted in them for 30 days. Cleaning up archives a channel with its card; its branch is kept.</p>
        {error && <p className="text-ui text-danger" role="alert">{error}</p>}
        <ul className="space-y-3">
          {!rows && !error && [0, 1, 2].map((i) => <li key={i} aria-hidden><SkelAvatarRow size={28} lines={1} seed={i} /></li>)}
          {rows?.length === 0 && <li className="text-ui text-ink-muted">Nothing to clean up right now.</li>}
          {rows?.map((r) => (
            <li key={r.id} className="cleanup-row">
              <Button appearance="plain" className="min-w-0 flex-1 text-left" onClick={() => { closePanel(); void openConversation(r.id); }} data-tip={`Open #${r.title}`}>
                <div className="font-black text-sm truncate">#{r.title}</div>
                <div className="text-xs text-ink-muted">Last activity {formatWhen(r.lastActivityAt)}</div>
              </Button>
              {r.merged === null ? null : r.merged
                ? <Pill className="success">Merged</Pill>
                : <Pill data-tip="Its worktree stays when it is archived">Not merged</Pill>}
              {r.archived
                ? <span className="btn small" aria-disabled="true"><Icon name="check" size={13} />Cleaned up</span>
                : <Button compact disabled={busyId === r.id} onClick={() => void clean(r)}>{busyId === r.id ? 'Cleaning up…' : 'Clean up'}</Button>}
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  );
}
