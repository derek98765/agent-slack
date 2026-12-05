import { Button, IconButton, Pill, TextField } from './ui/Controls.tsx';
import { useEffect, useState } from 'react';
import type { Agent, ConversationWithMembers } from 'shared';
import { api } from '../api.ts';
import { searchAgents } from '../members.ts';
import { useStore, workingAgentIds } from '../store.ts';
import { MoreButton, type MenuSpec } from '../menu.tsx';
import { AgentAvatar, AvatarFace } from './Avatar.tsx';
import Modal, { ModalHead } from './Modal.tsx';
import Icon from './Icon.tsx';

/** A channel's agents, opened from the members count in the header or Details: the one place to add and remove them.
 *  "Add agents" at the top (like Slack's "Add people") turns into a search: typing lists every matching agent, the
 *  ones already in dimmed with "Added", the rest with "+ Add". Each member's ⋯ has View details and Remove from channel. Changes apply right
 *  away (each posts a note in the channel). You are listed first, as "Name (You)", then the admin as "Admin ·
 *  Orchestrator" with no Remove: it is in every channel. An agent with a turn running here can't be removed, nor the
 *  last one besides the admin (outside a task channel). */
export default function MembersModal({ conv, onClose }: { conv: ConversationWithMembers; onClose: () => void }) {
  const { addMember, removeMember, openAgent, profile } = useStore();
  const working = useStore((s) => workingAgentIds(s.liveTurns, conv.id).join(','));
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const [all, setAll] = useState<Agent[]>([]);
  const [addingId, setAddingId] = useState<string | null>(null);
  useEffect(() => { if (searching) api.agents().then(setAll).catch(() => setAll([])); }, [searching]);
  const matches = searchAgents(all, conv, query);
  const closeSearch = () => { setSearching(false); setQuery(''); };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isGroup = conv.kind === 'group';
  const archived = !!conv.archivedAt;
  // The admin first, then everyone else in the order they joined.
  const shown = [...conv.members].sort((a, b) => Number(!!b.admin) - Number(!!a.admin));

  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setError(null);
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  const remove = (m: Agent) => void run(() => removeMember(conv.id, m.id));
  const add = (a: Agent) => run(async () => { setAddingId(a.id); try { await addMember(conv.id, a.id); } finally { setAddingId(null); } });

  const menu = (m: Agent): MenuSpec => {
    const isWorking = working.split(',').includes(m.id);
    const last = !conv.taskId && conv.members.filter((x) => !x.admin).length === 1;
    return [
      { icon: 'user', label: 'View details', onSelect: () => { onClose(); openAgent(m.id); } },
      isGroup && !m.admin && !archived && 'sep',
      isGroup && !m.admin && !archived && {
        icon: 'trash', danger: true, disabled: busy || isWorking || last, onSelect: () => remove(m),
        label: isWorking ? 'Remove from channel (working now)' : last ? 'Remove from channel (the only agent)' : 'Remove from channel',
      },
    ];
  };

  return (
    <Modal label="Members" onClose={onClose} className="w-[600px] max-h-[80vh]" busy={busy}>
        <ModalHead title={`Members · ${conv.members.length}`} onClose={onClose} className="px-7 pt-7 pb-5 border-b border-line" />
        <ul className="overflow-y-auto p-7 space-y-5">
          {isGroup && !archived && (
            <li>
              {searching ? (
                <label className="search-field">
                  <Icon name="search" size={15} />
                  <TextField appearance="inline" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search agents to add" aria-label="Search agents to add" autoFocus
                    onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); closeSearch(); } }} />
                  <IconButton onClick={closeSearch} aria-label="Close search" data-tip="Close search"><Icon name="x" size={14} /></IconButton>
                </label>
              ) : (
                <Button appearance="plain" className="add-member-row" onClick={() => setSearching(true)}>
                  <span className="add-member-icon" aria-hidden><Icon name="plus" size={20} /></span>
                  <span className="font-black text-sm">Add agents</span>
                </Button>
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
                ? <Button compact className="inline-flex items-center gap-1" disabled><Icon name="check" size={14} />Added</Button>
                : <Button compact className="inline-flex items-center gap-1" disabled={busy} onClick={() => void add(a)} aria-label={`Add ${a.name}`}>
                    <Icon name="plus" size={14} />{addingId === a.id ? 'Adding…' : 'Add'}
                  </Button>}
            </li>
          ))}
          {!query.trim() && isGroup && (
            <li className="member-item">
              <AvatarFace avatar={profile.avatar} name={profile.displayName} size={44} />
              <div className="min-w-0 flex-1">
                <div className="font-black text-sm leading-tight truncate">{profile.displayName} (You)</div>
                <div className="text-ui truncate text-ink-muted">Your messages go to the Chief of Staff, or to the agents you @mention.</div>
              </div>
            </li>
          )}
          {!query.trim() && shown.map((m) => (
            <li key={m.id} className="member-item">
              <AgentAvatar agent={m} size={44} />
              <div className="min-w-0 flex-1">
                <div className="font-black text-sm leading-tight flex items-center gap-2">
                  <span className="truncate">{m.name}</span>
                  {isGroup && m.admin && <Pill className="orchestrator">Chief of Staff · Orchestrator</Pill>}
                  {working.split(',').includes(m.id) && <span className="text-xs font-normal text-ink-muted">working…</span>}
                </div>
                <div className="text-ui truncate text-ink-muted">{m.description || m.persona.split('\n')[0]}</div>
              </div>
              <MoreButton items={() => menu(m)} label={`${m.name}: more actions`} />
            </li>
          ))}
          {error && <li className="text-xs text-danger" role="alert">{error}</li>}
        </ul>
    </Modal>
  );
}
