import type { ConversationWithMembers } from 'shared';
import { AgentAvatar } from './Avatar.tsx';
import Modal, { ModalHead } from './Modal.tsx';

/** Read-only list of a conversation's agents, opened from the members count in the header. */
export default function MembersModal({ conv, onClose }: { conv: ConversationWithMembers; onClose: () => void }) {
  return (
    <Modal label="Members" onClose={onClose} className="w-[480px] max-h-[80vh]">
        <ModalHead title={`Members · ${conv.members.length}`} onClose={onClose} className="px-5 pt-5 pb-3 border-b border-line" />
        <ul className="overflow-y-auto p-5 space-y-3">
          {conv.members.map((m) => (
            <li key={m.id} className="flex items-center gap-3">
              <AgentAvatar agent={m} size={36} />
              <div className="min-w-0">
                <div className="font-black text-sm leading-tight flex items-center gap-2">
                  <span className="truncate">{m.name}</span>
                  {m.id === conv.orchestratorId && <span className="pill framed">Orchestrator</span>}
                </div>
                <div className="text-ui truncate text-ink-muted">{m.description || m.persona.split('\n')[0]}</div>
              </div>
            </li>
          ))}
        </ul>
    </Modal>
  );
}
