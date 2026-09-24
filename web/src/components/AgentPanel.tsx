import { useRef } from 'react';
import { api } from '../api.ts';
import { useStore } from '../store.ts';
import AgentForm from './AgentForm.tsx';
import MemoryEditor from './MemoryEditor.tsx';

export default function AgentPanel() {
  const { panel, closePanel, conversations, refresh } = useStore();
  const memoryDirty = useRef(false);
  const close = () => {
    if (memoryDirty.current && !confirm('You have unsaved memory edits. Discard them?')) return;
    memoryDirty.current = false;
    closePanel();
  };
  if (!panel) return null;
  const agent = panel.kind === 'edit' ? conversations.flatMap((c) => c.members).find((a) => a.id === panel.agentId) : undefined;
  const remove = async () => {
    if (!agent || !confirm(`Delete ${agent.name} and its chat history? MEMORY.md stays on disk.`)) return;
    try { await api.deleteAgent(agent.id); closePanel(); await refresh(); } catch (e) { alert(e instanceof Error ? e.message : String(e)); }
  };
  return (
    <div className="fixed inset-0 bg-black/30 grid place-items-center z-10" onClick={close}>
      <div className="bg-white rounded-2xl shadow-xl w-[560px] max-h-[90vh] overflow-y-auto p-5 space-y-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">{agent ? `Edit ${agent.name}` : 'New agent'}</h2>
          {agent && <button onClick={() => void remove()} className="text-xs text-red-600">Delete agent</button>}
        </div>
        <AgentForm agent={agent} />
        {agent && <MemoryEditor agentId={agent.id} onDirtyChange={(d) => { memoryDirty.current = d; }} />}
      </div>
    </div>
  );
}
