import { Button } from './ui/Controls.tsx';
import { useMemo, useState } from 'react';
import type { Agent } from 'shared';
import { api } from '../api.ts';
import { useMenu } from '../menu.tsx';
import { adminChangeNote } from '../menus.ts';
import { useStore } from '../store.ts';
import Modal, { ModalHead } from './Modal.tsx';

/** Moves the admin badge: Set as Manager in an agent's menu asks to confirm here. */
export default function AdminModal({ agentId }: { agentId: string }) {
  const conversations = useStore((s) => s.conversations);
  const closePanel = useStore((s) => s.closePanel);
  const agents = useMemo(() => {
    const seen = new Map<string, Agent>();
    for (const c of conversations) if (c.kind === 'direct' && c.members[0] && !seen.has(c.members[0].id)) seen.set(c.members[0].id, c.members[0]);
    return [...seen.values()];
  }, [conversations]);
  const current = agents.find((a) => a.admin);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const next = agents.find((a) => a.id === agentId);

  const save = async () => {
    if (!next) return;
    setBusy(true); setError(null);
    try {
      await api.setAdmin(next.id);
      await useStore.getState().refresh();
      closePanel();
      useMenu.getState().showToast(`${next.name} is the Manager now`);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); setBusy(false); }
  };

  const title = next ? `Make ${next.name} the Manager?` : 'Change Manager';
  return (
    <Modal label={title} onClose={closePanel} busy={busy} className="w-[468px] max-h-[80vh]">
      <ModalHead title={title} onClose={closePanel} className="px-7 pt-7 pb-2" />
      <div className="px-7 overflow-y-auto min-h-0">
        {next && (
          <div className="admin-note" role="note">
            {adminChangeNote(next, current).map((line) => <p key={line}>{line}</p>)}
          </div>
        )}
        {error && <p className="mt-3 text-ui text-danger" role="alert">{error}</p>}
      </div>
      <div className="flex gap-3 justify-end px-7 pt-6 pb-7">
        <Button onClick={closePanel} disabled={busy}>Cancel</Button>
        <Button appearance="primary" onClick={() => void save()} disabled={!next || busy}>{busy ? 'Changing…' : next ? `Make ${next.name} Manager` : 'Make Manager'}</Button>
      </div>
    </Modal>
  );
}
