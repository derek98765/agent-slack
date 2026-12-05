import { Button, Pill } from './ui/Controls.tsx';
import { useEffect, useState } from 'react';
import { cleanupOf, type CleanupBlock, type CleanupRow } from 'shared';
import { api } from '../api.ts';
import { archiveItem } from '../menus.ts';
import { isWorking, useStore } from '../store.ts';
import { askWithCheckbox } from '../dialog.tsx';
import { canStartReview, queueSessionReviews, reviewState } from '../sessionReview.ts';
import { formatWhen } from '../tasks.ts';
import Icon from './Icon.tsx';
import Modal, { ModalHead } from './Modal.tsx';
import { SkelAvatarRow } from './Skeleton.tsx';

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function cleanUpAll(messageId: string): Promise<void> {
  const rows = (await api.cleanupRows(messageId)).filter(({ archived }) => !archived);
  if (!rows.length) throw new Error('There are no inactive channels left to archive.');
  const checks = await Promise.all(rows.map(async (row) => {
    const [branch, review] = await Promise.all([api.branchState(row.id).catch(() => null), reviewState(row.id)]);
    return { row, review, unmerged: branch ? branch.git && (branch.merged === false || branch.dirty) : row.merged === false };
  }));
  const ready = checks.filter(({ row }) => !isWorking(useStore.getState(), row.id));
  const busy = checks.length - ready.length;
  const eligible = ready.filter(({ review }) => canStartReview(review));
  const unmerged = ready.filter((check) => check.unmerged).length;
  const reviewed = ready.filter(({ review }) => review?.status === 'reviewed').length;
  const channelCount = (n: number) => `${n} channel${n === 1 ? '' : 's'}`;
  const reviewCount = (n: number) => `${n} session${n === 1 ? '' : 's'}`;
  const body = [
    `This archives ${channelCount(ready.length)} and their task cards. Archived channels are read-only. You can bring them and their cards back from Archived.`,
    unmerged ? `${channelCount(unmerged)} with unmerged or uncommitted work will keep their worktrees.` : '',
    busy ? `${channelCount(busy)} with agents still working will be skipped.` : '',
    reviewed ? `${reviewCount(reviewed)} already reviewed.` : '',
    eligible.length ? '' : 'There are no sessions eligible for review.',
  ].filter(Boolean).join('\n\n');
  if (!ready.length) throw new Error('Agents are still working in these channels. Try again when they finish, or archive a channel individually to stop its agents.');
  const answer = await askWithCheckbox({
    title: 'Clean up inactive channels?',
    body, confirmLabel: 'Clean up',
    ...(eligible.length ? { checkbox: { label: `Learn from ${reviewCount(eligible.length)}`, checked: true } } : {}),
  });
  if (!answer) return;
  const result = await api.cleanupAll(messageId, ready.map(({ row }) => row.id));
  if (answer.checked) {
    const cleaned = new Set(cleanupOf(result)?.cleaned);
    await queueSessionReviews(eligible.filter(({ row }) => cleaned.has(row.id)).map(({ row }) => row.id));
  }
}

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
        <Button appearance="primary" compact disabled={busy} onClick={() => void run(() => cleanUpAll(messageId))}>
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
