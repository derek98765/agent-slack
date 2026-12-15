import { Button, IconButton, Pill, TextField } from './ui/Controls.tsx';
import { useEffect, useRef, useState } from 'react';
import type { Agent, ConversationWithMembers } from 'shared';
import { searchAgents } from '../members.ts';
import { useStore, workingAgentIds, type MembersScreen } from '../store.ts';
import { MoreButton, type MenuSpec } from '../menu.tsx';
import { AgentAvatar, AvatarFace } from './Avatar.tsx';
import Modal, { ModalHead } from './Modal.tsx';
import Icon from './Icon.tsx';

/** A channel's agents, opened from the members count in the header or Details: the one place to add and remove them.
 *  "Add agents" opens a list of agents available to add, with an optional search. Each member's ⋯ has View details
 *  and Remove from channel. Changes apply right away (each posts a note in the channel). You are listed first, as
 *  "Name (You)", then the Manager, who stays in every channel. An agent with a turn running here can't be removed. */
export default function MembersModal({ conv, initialScreen = 'members', onClose }: {
  conv: ConversationWithMembers; initialScreen?: MembersScreen; onClose: () => void;
}) {
  const { addMember, removeMember, openAgent, openPanel, profile, agents } = useStore();
  const working = useStore((s) => workingAgentIds(s.liveTurns, conv.id).join(','));
  const [picking, setPicking] = useState(initialScreen === 'add');
  const [query, setQuery] = useState('');
  const [addingId, setAddingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const addTrigger = useRef<HTMLButtonElement>(null);
  const pickerBody = useRef<HTMLDivElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const isGroup = conv.kind === 'group';
  const archived = !!conv.archivedAt;
  const canAdd = isGroup && !archived;
  const showPicker = canAdd && picking;
  const available = showPicker ? searchAgents(agents, conv, '') : [];
  const matches = query.trim() ? searchAgents(available, conv, query) : available;
  // The admin first, then everyone else in the order they joined.
  const shown = [...conv.members].sort((a, b) => Number(!!b.admin) - Number(!!a.admin));

  useEffect(() => {
    if (showPicker) pickerBody.current?.focus();
    else addTrigger.current?.focus();
  }, [showPicker]);

  const closePicker = () => {
    setPicking(false);
    setQuery('');
    setError(null);
    setStatus('');
  };
  const closeModal = () => { if (!busy) onClose(); };

  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setError(null);
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  const remove = (m: Agent) => void run(() => removeMember(conv.id, m.id));
  const add = (agent: Agent) => void run(async () => {
    pickerBody.current?.focus({ preventScroll: true });
    setAddingId(agent.id);
    setStatus('');
    try {
      await addMember(conv.id, agent.id);
      setStatus(`${agent.name} added to this channel.`);
    } finally {
      setAddingId(null);
    }
  });

  const menu = (m: Agent): MenuSpec => {
    const isWorking = working.split(',').includes(m.id);
    return [
      { icon: 'user', label: 'View details', onSelect: () => { onClose(); openAgent(m.id); } },
      isGroup && !m.admin && !archived && 'sep',
      isGroup && !m.admin && !archived && {
        icon: 'trash', danger: true, disabled: busy || isWorking, onSelect: () => remove(m),
        label: isWorking ? 'Remove from channel (working now)' : 'Remove from channel',
      },
    ];
  };

  return (
    <Modal label={showPicker ? 'Add agents' : 'Members'} onClose={closeModal} className="w-[540px] max-h-[80vh]" busy={busy}>
        <ModalHead title={showPicker ? 'Add agents' : `Members · ${conv.members.length}`} onClose={closeModal} className="px-7 pt-7 pb-5 border-b border-line" />
        {showPicker ? (
          <div ref={pickerBody} tabIndex={-1} className="flex min-h-0 flex-col outline-none"
            onKeyDown={(e) => { if (e.key === 'Escape' && !busy) { e.preventDefault(); closePicker(); } }}>
            <div className="mx-7 mt-5 flex shrink-0 items-center gap-4">
              {available.length > 0 && (
                <div className="search-field min-w-0 flex-1">
                  <Icon name="search" size={14} />
                  <TextField ref={searchInput} appearance="inline" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search agents" aria-label="Search agents to add" />
                  {query && <IconButton type="button" onClick={() => { setQuery(''); searchInput.current?.focus(); }} aria-label="Clear search" data-tip="Clear search"><Icon name="x" size={13} /></IconButton>}
                </div>
              )}
              <Button type="button" appearance="link" className="ml-auto inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-ui" disabled={busy}
                onClick={() => { onClose(); openPanel({ kind: 'new', tab: 'custom', channelId: conv.id }); }}>
                <Icon name="plus" />Create New
              </Button>
            </div>
            <div className="min-h-0 overflow-y-auto px-7 py-5">
              {matches.length > 0 ? (
                <ul aria-label="Available agents" className="space-y-5">
                  {matches.map((agent) => (
                    <li key={agent.id} className="member-item">
                      <AgentAvatar agent={agent} size={40} />
                      <div className="min-w-0 flex-1">
                        <div className="font-black text-sm leading-tight truncate">{agent.name}</div>
                        <div className="text-ui truncate text-ink-muted">{agent.description || agent.persona.split('\n')[0]}</div>
                      </div>
                      <Button type="button" compact className="member-pick" disabled={busy} onClick={() => add(agent)} aria-label={`Add ${agent.name}`}>
                        <Icon name="plus" size={13} />{addingId === agent.id ? 'Adding…' : 'Add'}
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : <p className="text-ui text-ink-muted">{available.length ? `No agents match “${query.trim()}”.` : 'All agents are already in this channel.'}</p>}
              {error && <p className="mt-4 text-xs text-danger" role="alert">{error}</p>}
              <p className="sr-only" role="status">{status}</p>
            </div>
            <div className="flex shrink-0 justify-between border-t border-line px-7 py-4">
              <Button type="button" className="inline-flex items-center gap-2" disabled={busy} onClick={closePicker}>
                <Icon name="arrow-left" />Back
              </Button>
              <Button type="button" appearance="primary" disabled={busy} onClick={closeModal}>Done</Button>
            </div>
          </div>
        ) : <ul className="overflow-y-auto p-7 space-y-5">
          {canAdd && (
            <li>
              <Button ref={addTrigger} type="button" appearance="plain" className="add-member-row" disabled={busy}
                onClick={() => { setError(null); setPicking(true); }}>
                <span className="add-member-icon" aria-hidden><Icon name="plus" size={18} /></span>
                <span className="font-black text-sm">Add agents</span>
              </Button>
            </li>
          )}
          {isGroup && (
            <li className="member-item">
              <AvatarFace avatar={profile.avatar} name={profile.displayName} size={40} />
              <div className="min-w-0 flex-1">
                <div className="font-black text-sm leading-tight truncate">{profile.displayName} (You)</div>
                <div className="text-ui truncate text-ink-muted">Your messages go to the Manager, or to the agents you @mention.</div>
              </div>
            </li>
          )}
          {shown.map((m) => (
            <li key={m.id} className="member-item">
              <AgentAvatar agent={m} size={40} />
              <div className="min-w-0 flex-1">
                <div className="font-black text-sm leading-tight flex items-center gap-2">
                  <span className="truncate">{m.name}</span>
                  {isGroup && m.admin && <Pill className="orchestrator">Manager</Pill>}
                  {working.split(',').includes(m.id) && <span className="text-xs font-normal text-ink-muted">working…</span>}
                </div>
                <div className="text-ui truncate text-ink-muted">{m.description || m.persona.split('\n')[0]}</div>
              </div>
              <MoreButton items={() => menu(m)} label={`${m.name}: more actions`} />
            </li>
          ))}
          {error && <li className="text-xs text-danger" role="alert">{error}</li>}
        </ul>}
    </Modal>
  );
}
