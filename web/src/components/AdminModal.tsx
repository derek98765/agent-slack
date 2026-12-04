import { Button } from './ui/Controls.tsx';
import { useMemo, useState } from 'react';
import { adminBlocker, type Agent } from 'shared';
import { api } from '../api.ts';
import { useMenu } from '../menu.tsx';
import { adminChangeNote } from '../menus.ts';
import { useStore } from '../store.ts';
import { AgentAvatar } from './Avatar.tsx';
import Icon from './Icon.tsx';
import Modal, { ModalHead } from './Modal.tsx';

/** Moves the admin badge. With `agentId` (Set as admin in an agent's menu) it only asks to confirm; without it
 *  (Change admin on Home) it lists every agent to pick from first. */
export default function AdminModal({ agentId }: { agentId?: string }) {
  const conversations = useStore((s) => s.conversations);
  const closePanel = useStore((s) => s.closePanel);
  const agents = useMemo(() => {
    const seen = new Map<string, Agent>();
    for (const c of conversations) if (c.kind === 'direct' && c.members[0] && !seen.has(c.members[0].id)) seen.set(c.members[0].id, c.members[0]);
    return [...seen.values()];
  }, [conversations]);
  const current = agents.find((a) => a.admin);
  const [picked, setPicked] = useState<string | null>(agentId ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const next = agents.find((a) => a.id === (agentId ?? picked));
  const choices = agents.filter((a) => !a.admin).sort((a, b) => Number(!!adminBlocker(a)) - Number(!!adminBlocker(b)) || a.name.localeCompare(b.name));

  const save = async () => {
    if (!next) return;
    setBusy(true); setError(null);
    try {
      await api.setAdmin(next.id);
      await useStore.getState().refresh();
      closePanel();
      useMenu.getState().showToast(`${next.name} is the Chief of Staff now`);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); setBusy(false); }
  };

  const title = agentId && next ? `Make ${next.name} the Chief of Staff?` : 'Change Chief of Staff';
  return (
    <Modal label={title} onClose={closePanel} busy={busy} className="w-[520px] max-h-[80vh]">
      <ModalHead title={title} onClose={closePanel} className="px-7 pt-7 pb-2" />
      <div className="px-7 overflow-y-auto min-h-0">
        {!agentId && (
          choices.length === 0 ? <p className="text-ui text-ink-muted">You have no other agents yet. Create one on the Agents page first.</p> : (
            <ul className="admin-picks" role="radiogroup" aria-label="New Chief of Staff">
              {choices.map((a) => {
                const blocked = adminBlocker(a);
                return (
                  <li key={a.id}>
                    <Button appearance="plain" type="button" role="radio" aria-checked={picked === a.id} disabled={!!blocked} className="admin-pick"
                      onClick={() => { setPicked(a.id); setError(null); }}>
                      <AgentAvatar agent={a} size={32} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-bold">{a.name}</span>
                        <span className="block truncate text-xs text-ink-muted">{blocked ?? (a.description || 'No description')}</span>
                      </span>
                      {picked === a.id && <Icon name="check" size={16} className="text-accent shrink-0" />}
                    </Button>
                  </li>
                );
              })}
            </ul>
          )
        )}
        {next && (
          <div className="admin-note" role="note">
            {adminChangeNote(next, current).map((line) => <p key={line}>{line}</p>)}
          </div>
        )}
        {error && <p className="mt-3 text-ui text-danger" role="alert">{error}</p>}
      </div>
      <div className="flex gap-3 justify-end px-7 pt-6 pb-7">
        <Button onClick={closePanel} disabled={busy}>Cancel</Button>
        <Button appearance="primary" onClick={() => void save()} disabled={!next || busy}>{busy ? 'Changing…' : next ? `Make ${next.name} Chief of Staff` : 'Make Chief of Staff'}</Button>
      </div>
    </Modal>
  );
}
