import { useEffect } from 'react';
import type { ConversationWithMembers } from 'shared';
import { AgentAvatar } from './Avatar.tsx';
import Icon from './Icon.tsx';

/** Read-only list of a conversation's agents, opened from the members count in the header. Esc or the close button
 *  closes it; a click outside does not. */
export default function MembersModal({ conv, onClose }: { conv: ConversationWithMembers; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 bg-black/40 grid place-items-center z-30">
      <div className="bg-white rounded-xl shadow-2xl w-[480px] max-w-[calc(100vw-32px)] max-h-[80vh] flex flex-col overflow-hidden" role="dialog" aria-modal="true" aria-label="Members">
        <div className="flex items-center gap-3 px-5 pt-5 pb-3 shrink-0" style={{ borderBottom: '1px solid var(--line)' }}>
          <h2 className="font-black text-[23px] flex-1 min-w-0">Members · {conv.members.length}</h2>
          <button onClick={onClose} className="icon-btn" title="Close" aria-label="Close" autoFocus><Icon name="x" size={16} /></button>
        </div>
        <ul className="overflow-y-auto p-5 space-y-3">
          {conv.members.map((m) => (
            <li key={m.id} className="flex items-center gap-3">
              <AgentAvatar agent={m} size={36} />
              <div className="min-w-0">
                <div className="font-black text-[15px] leading-tight flex items-center gap-2">
                  <span className="truncate">{m.name}</span>
                  {m.id === conv.orchestratorId && <span className="chip">Orchestrator</span>}
                </div>
                <div className="text-[14px] truncate" style={{ color: 'var(--ink-muted)' }}>{m.description || m.persona.split('\n')[0]}</div>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
