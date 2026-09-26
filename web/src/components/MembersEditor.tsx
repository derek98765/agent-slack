import { useEffect, useState } from 'react';
import { ASSISTANT_ID, type Agent, type ConversationWithMembers } from 'shared';
import { api } from '../api.ts';
import { useStore, workingAgentIds } from '../store.ts';
import { AgentAvatar, avatarText } from './Avatar.tsx';

/** A channel's members in Details: add an agent, or remove one. Changes apply right away (each posts a note in the
 *  channel). An agent with a turn running here can't be removed; removing the orchestrator asks who takes over. */
export default function MembersEditor({ conv, onOpenAgent }: { conv: ConversationWithMembers; onOpenAgent: (id: string) => void }) {
  const { addMember, removeMember } = useStore();
  const working = useStore((s) => workingAgentIds(s.liveTurns, conv.id).join(','));
  const [all, setAll] = useState<Agent[]>([]);
  const [adding, setAdding] = useState('');
  const [removing, setRemoving] = useState<string | null>(null); // the orchestrator being removed: pick an heir first
  const [heir, setHeir] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { api.agents().then(setAll).catch(() => setAll([])); }, [conv.members.length]);
  // The Assistant isn't a channel member: it posts for you instead.
  const outside = all.filter((a) => a.id !== ASSISTANT_ID && !conv.members.some((m) => m.id === a.id));
  const heirs = conv.members.filter((m) => m.id !== removing && m.engine === 'claude');

  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setError(null);
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  const add = () => run(async () => { await addMember(conv.id, adding); setAdding(''); });
  const remove = (m: Agent) => {
    if (m.id === conv.orchestratorId) { setRemoving(m.id); setHeir(heirs.find((h) => h.id !== m.id)?.id ?? ''); setError(null); return; }
    void run(() => removeMember(conv.id, m.id));
  };
  const confirmOrchestrator = () => run(async () => { await removeMember(conv.id, removing!, heir || null); setRemoving(null); });

  const leaving = conv.members.find((m) => m.id === removing);
  return (
    <div className="p-5">
      <div className="text-[14px] font-black mb-2">Members · {conv.members.length}</div>
      <ul className="space-y-1">
        {conv.members.map((m) => {
          const isWorking = working.split(',').includes(m.id);
          const last = conv.members.length === 1;
          return (
            <li key={m.id} className="member-row">
              <AgentAvatar agent={m} size={28} />
              <div className="min-w-0 flex-1">
                <div className="font-black text-[15px] leading-tight">
                  <button className="agent-link font-black" onClick={() => onOpenAgent(m.id)}>{m.name}</button>
                  {m.id === conv.orchestratorId && <span className="ml-2 text-[12px] font-normal px-1.5 rounded" style={{ background: 'var(--hover-row)', color: 'var(--ink-muted)' }}>orchestrator</span>}
                  {isWorking && <span className="ml-2 text-[12px] font-normal" style={{ color: 'var(--ink-muted)' }}>working…</span>}
                </div>
                <div className="text-[13px] truncate" style={{ color: 'var(--ink-muted)' }}>{m.description || m.persona.split('\n')[0]}</div>
              </div>
              <button className="btn small member-remove" disabled={busy || isWorking || last} onClick={() => remove(m)}
                title={isWorking ? `${m.name} is working here; wait for it to finish or press Stop` : last ? 'A channel needs at least one agent' : `Remove ${m.name} from the channel`}
                aria-label={`Remove ${m.name}`}>Remove</button>
            </li>
          );
        })}
      </ul>
      {leaving && (
        <div className="mt-3 p-3 rounded-lg text-[14px]" style={{ border: '1px solid var(--line)', background: '#FAFAFB' }} role="group" aria-label="Pick a new orchestrator">
          <div className="mb-2"><b>{leaving.name}</b> is the orchestrator: it handles messages with no @mention. Who takes over?</div>
          <select className="field" value={heir} onChange={(e) => setHeir(e.target.value)} aria-label="New orchestrator">
            {heirs.map((h) => <option key={h.id} value={h.id}>{`${avatarText(h)} ${h.name}`.trim()}</option>)}
            <option value="">Nobody: turn orchestration off</option>
          </select>
          <div className="flex gap-2 justify-end mt-2">
            <button className="btn small" onClick={() => setRemoving(null)} disabled={busy}>Cancel</button>
            <button className="btn small danger" onClick={() => void confirmOrchestrator()} disabled={busy}>Remove {leaving.name}</button>
          </div>
        </div>
      )}
      {outside.length > 0 && (
        <div className="flex gap-2 mt-3">
          <select className="field flex-1" style={{ marginTop: 0 }} value={adding} onChange={(e) => setAdding(e.target.value)} aria-label="Agent to add">
            <option value="">Add an agent…</option>
            {outside.map((a) => <option key={a.id} value={a.id}>{`${avatarText(a)} ${a.name}`.trim()}{a.description ? ` · ${a.description}` : ''}</option>)}
          </select>
          <button className="btn" disabled={!adding || busy} onClick={() => void add()}>Add</button>
        </div>
      )}
      {error && <div className="text-[13px] mt-2" role="alert" style={{ color: '#E01E5A' }}>{error}</div>}
    </div>
  );
}
