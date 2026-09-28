import { useEffect, useState } from 'react';
import { ENGINES, type Agent, type ConversationWithMembers } from 'shared';
import { api } from '../api.ts';
import { searchAgents } from '../members.ts';
import { useStore, workingAgentIds } from '../store.ts';
import { MoreButton, type MenuSpec } from '../menu.tsx';
import { AgentAvatar, avatarText } from './Avatar.tsx';
import Modal, { ModalHead } from './Modal.tsx';
import Icon from './Icon.tsx';

/** A channel's agents, opened from the members count in the header or Details: the one place to add and remove them.
 *  "Add agents" at the top (like Slack's "Add people") turns into a search: typing lists every matching agent, the
 *  ones already in dimmed with "Added", the rest with "+ Add". Each member's ⋯ has View details and Remove from channel. Changes apply right
 *  away (each posts a note in the channel). An agent with a turn running here can't be removed, nor the last one;
 *  removing the orchestrator asks who takes over first. */
export default function MembersModal({ conv, onClose }: { conv: ConversationWithMembers; onClose: () => void }) {
  const { addMember, removeMember, openAgent } = useStore();
  const working = useStore((s) => workingAgentIds(s.liveTurns, conv.id).join(','));
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const [all, setAll] = useState<Agent[]>([]);
  const [addingId, setAddingId] = useState<string | null>(null);
  useEffect(() => { if (searching) api.agents().then(setAll).catch(() => setAll([])); }, [searching]);
  const matches = searchAgents(all, conv, query);
  const closeSearch = () => { setSearching(false); setQuery(''); };
  const [removing, setRemoving] = useState<string | null>(null); // the orchestrator being removed: pick an heir first
  const [heir, setHeir] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isGroup = conv.kind === 'group';
  const heirs = conv.members.filter((m) => m.id !== removing && ENGINES[m.engine].orchestrate);
  const leaving = conv.members.find((m) => m.id === removing);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setError(null);
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  const remove = (m: Agent) => {
    if (m.id === conv.orchestratorId) { setRemoving(m.id); setHeir(heirs.find((h) => h.id !== m.id)?.id ?? ''); setError(null); return; }
    void run(() => removeMember(conv.id, m.id));
  };
  const add = (a: Agent) => run(async () => { setAddingId(a.id); try { await addMember(conv.id, a.id); } finally { setAddingId(null); } });
  const confirmOrchestrator = () => run(async () => { await removeMember(conv.id, removing!, heir || null); setRemoving(null); });

  const menu = (m: Agent): MenuSpec => {
    const isWorking = working.split(',').includes(m.id);
    const last = conv.members.length === 1;
    return [
      { icon: 'user', label: 'View details', onSelect: () => { onClose(); openAgent(m.id); } },
      isGroup && 'sep',
      isGroup && {
        icon: 'trash', danger: true, disabled: busy || isWorking || last, onSelect: () => remove(m),
        label: isWorking ? 'Remove from channel (working now)' : last ? 'Remove from channel (the only agent)' : 'Remove from channel',
      },
    ];
  };

  return (
    <Modal label="Members" onClose={onClose} className="w-[600px] max-h-[80vh]" busy={busy}>
        <ModalHead title={`Members · ${conv.members.length}`} onClose={onClose} className="px-7 pt-7 pb-5 border-b border-line" />
        <ul className="overflow-y-auto p-7 space-y-5">
          {isGroup && (
            <li>
              {searching ? (
                <label className="search-field">
                  <Icon name="search" size={15} />
                  <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search agents to add" aria-label="Search agents to add" autoFocus
                    onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); closeSearch(); } }} />
                  <button className="icon-btn" onClick={closeSearch} aria-label="Close search" title="Close search"><Icon name="x" size={14} /></button>
                </label>
              ) : (
                <button className="add-member-row" onClick={() => setSearching(true)}>
                  <span className="add-member-icon" aria-hidden><Icon name="plus" size={20} /></span>
                  <span className="font-black text-sm">Add agents</span>
                </button>
              )}
            </li>
          )}
          {query.trim() && matches.length === 0 && <li className="text-ui text-ink-muted">No agents match “{query.trim()}”.</li>}
          {query.trim() && matches.map(({ agent: a, added }) => (
            <li key={a.id} className={`member-item ${added ? 'added' : ''}`}>
              <AgentAvatar agent={a} size={44} />
              <div className="min-w-0 flex-1">
                <div className="font-black text-sm leading-tight truncate">{a.name}</div>
                <div className="text-ui truncate text-ink-muted">{a.description || a.persona.split('\n')[0]}</div>
              </div>
              {added
                ? <button className="btn small inline-flex items-center gap-1" disabled><Icon name="check" size={14} />Added</button>
                : <button className="btn small inline-flex items-center gap-1" disabled={busy} onClick={() => void add(a)} aria-label={`Add ${a.name}`}>
                    <Icon name="plus" size={14} />{addingId === a.id ? 'Adding…' : 'Add'}
                  </button>}
            </li>
          ))}
          {!query.trim() && conv.members.map((m) => (
            <li key={m.id} className="member-item">
              <AgentAvatar agent={m} size={44} />
              <div className="min-w-0 flex-1">
                <div className="font-black text-sm leading-tight flex items-center gap-2">
                  <span className="truncate">{m.name}</span>
                  {m.id === conv.orchestratorId && <span className="pill orchestrator">Orchestrator</span>}
                  {working.split(',').includes(m.id) && <span className="text-xs font-normal text-ink-muted">working…</span>}
                </div>
                <div className="text-ui truncate text-ink-muted">{m.description || m.persona.split('\n')[0]}</div>
              </div>
              <MoreButton items={() => menu(m)} label={`${m.name}: more actions`} />
            </li>
          ))}
          {leaving && (
            <li className="p-3 rounded-md text-ui border border-line bg-surface-muted" role="group" aria-label="Pick a new orchestrator">
              <div className="mb-2"><b>{leaving.name}</b> is the orchestrator: it handles messages with no @mention. Who takes over?</div>
              <select className="field" value={heir} onChange={(e) => setHeir(e.target.value)} aria-label="New orchestrator" autoFocus>
                {heirs.map((h) => <option key={h.id} value={h.id}>{`${avatarText(h)} ${h.name}`.trim()}</option>)}
                <option value="">Nobody: turn orchestration off</option>
              </select>
              <div className="flex gap-2 justify-end mt-2">
                <button className="btn small" onClick={() => setRemoving(null)} disabled={busy}>Cancel</button>
                <button className="btn small danger" onClick={() => void confirmOrchestrator()} disabled={busy}>Remove {leaving.name}</button>
              </div>
            </li>
          )}
          {error && <li className="text-xs text-danger" role="alert">{error}</li>}
        </ul>
    </Modal>
  );
}
