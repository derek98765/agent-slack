import { useEffect, useState } from 'react';
import type { HqChannels } from 'shared';
import { api } from '../api.ts';
import { errText, tell } from '../dialog.tsx';
import { useStore } from '../store.ts';
import Modal, { ModalHead } from './Modal.tsx';
import { Skeleton } from './Skeleton.tsx';
import { Button, Pill } from './ui/Controls.tsx';

const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;

/** Asked before the channels with no project (from before stage 56) are deleted: each with its message count, where the
 *  backup goes, and that it can't be undone. The server deletes only what this list showed, after the backup. */
export default function HqChannelsModal() {
  const closePanel = useStore((s) => s.closePanel);
  const refresh = useStore((s) => s.refresh);
  const synced = useStore((s) => !!s.sync && s.sync.state !== 'off');
  const [found, setFound] = useState<HqChannels | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const load = () => api.hqChannels().then(setFound, (e) => setError(errText(e)));
  useEffect(() => { void load(); }, []);
  const channels = found?.channels ?? [];

  const remove = async () => {
    setDeleting(true); setError(null);
    try {
      const { deleted, backup } = await api.deleteHqChannels(channels.map(({ id, messages }) => ({ id, messages })));
      await refresh();
      closePanel();
      // The button that opened this went with the channels, so the focus goes to the open conversation's row.
      void tell(`The backup is in ${backup}.`, `${count(deleted.length, 'channel')} deleted`).then(() => document.querySelector<HTMLElement>('.sb-item.active')?.focus());
    } catch (e) {
      setError(errText(e));
      void load(); // what the next try would delete
    } finally { setDeleting(false); }
  };

  const title = !found ? 'Delete channels with no project?' : `Delete ${count(channels.length, 'channel')} with no project?`;
  return (
    <Modal label={title} onClose={closePanel} busy={deleting} className="w-[504px] max-h-[80vh]">
      <ModalHead title={title} onClose={closePanel} className="px-6 pt-6 pb-4 border-b border-line" />
      <div className="overflow-y-auto min-h-0 p-6">
        {!found && !error && <div aria-hidden className="flex flex-col gap-3"><Skeleton h={14} w="60%" /><Skeleton h={14} w="45%" /></div>}
        {found && !channels.length && <p className="text-sm">There are none left.</p>}
        {channels.length > 0 && <>
          <ul className="hq-list" aria-label="Channels to delete">
            {channels.map((c) => (
              <li key={c.id}>
                <span className="min-w-0 truncate font-bold">#{c.title}</span>
                {c.starred && <Pill>Starred</Pill>}
                {c.archived && <Pill>Archived</Pill>}
                <span className="ml-auto shrink-0 text-ink-muted">{count(c.messages, 'message')}</span>
              </li>
            ))}
          </ul>
          <div className="dialog-body mt-4 text-sm">
            <p>The channels and all their messages are deleted for good. <b className="text-ink">This can’t be undone.</b> Your agents, direct messages and projects are kept.{synced && ' The channels stay deleted after your other laptop syncs.'}</p>
            <p>A backup you can read is saved first, to:</p>
            <p className="hint mono">{found!.backupDir}</p>
            {synced && <p>The backup stays on this laptop.</p>}
          </div>
        </>}
        {error && <p className="mt-4 text-ui text-danger" role="alert">{error}</p>}
      </div>
      <div className="flex gap-3 justify-end px-6 py-4 shrink-0 border-t border-line">
        <Button onClick={closePanel} disabled={deleting} autoFocus>{found && !channels.length ? 'Close' : 'Cancel'}</Button>
        {(!found || channels.length > 0) && (
          <Button appearance="danger" disabled={!found || deleting} onClick={() => void remove()}>{deleting ? 'Deleting…' : 'Back up and delete'}</Button>
        )}
      </div>
    </Modal>
  );
}
