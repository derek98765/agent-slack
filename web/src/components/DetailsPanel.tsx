import { api } from '../api.ts';
import { useStore } from '../store.ts';
import AgentForm from './AgentForm.tsx';
import FolderField from './FolderField.tsx';
import LimitsForm from './LimitsForm.tsx';
import MemoryEditor from './MemoryEditor.tsx';

export default function DetailsPanel() {
  const { details, closeDetails, openDetails, conversations, activeId, refresh, clearHistory, memoryDirty, setMemoryDirty, deleteChannel } = useStore();
  const conv = conversations.find((c) => c.id === activeId);
  const agent = conv?.kind === 'direct' ? conv.members[0] : undefined;

  const discardOk = () => !memoryDirty || confirm('You have unsaved memory edits. Discard them?');
  const close = () => { if (!discardOk()) return; setMemoryDirty(false); closeDetails(); };
  const showTab = (tab: 'about' | 'memory') => { if (tab === details.tab) return; if (!discardOk()) return; setMemoryDirty(false); openDetails(tab); };
  const clear = async () => {
    if (!conv) return;
    const who = conv.kind === 'group' ? `#${conv.title}` : conv.title;
    if (!confirm(`Clear all messages with ${who}? The agent starts a fresh session next time. MEMORY.md is kept.`)) return;
    await clearHistory();
  };
  const removeChannel = async () => {
    if (!conv) return;
    const ask = conv.kind === 'group' ? `Delete #${conv.title} and its history? The agents themselves are kept.` : `Delete this conversation and its history? Its agent's AGENT.md is already gone.`;
    if (!confirm(ask)) return;
    try { await deleteChannel(conv.id); } catch (e) { alert(e instanceof Error ? e.message : String(e)); }
  };
  const remove = async () => {
    if (!agent || !confirm(`Delete ${agent.name} and its chat history? MEMORY.md stays on disk.`)) return;
    try { await api.deleteAgent(agent.id); closeDetails(); await refresh(); } catch (e) { alert(e instanceof Error ? e.message : String(e)); }
  };

  return (
    <aside className="flex flex-col min-h-0 bg-white" style={{ borderLeft: '1px solid var(--line)' }}>
      <div className="flex items-start justify-between px-4 shrink-0" style={{ height: 49, borderBottom: '1px solid var(--line)' }}>
        <div className="pt-2">
          <div className="font-black text-[18px] leading-tight">Details</div>
          <div className="text-[13px]" style={{ color: 'var(--ink-muted)' }}>{conv ? (conv.kind === 'group' ? `#${conv.title}` : conv.title) : ''}</div>
        </div>
        <button onClick={close} className="icon-btn mt-2" title="Close">✕</button>
      </div>
      {conv && (
        <>
          <div className="px-4 flex shrink-0" style={{ borderBottom: '1px solid var(--line)' }}>
            <button className={`tab ${details.tab === 'about' ? 'active' : ''}`} onClick={() => showTab('about')}>About</button>
            {agent && <button className={`tab ${details.tab === 'memory' ? 'active' : ''}`} onClick={() => showTab('memory')}>Memory</button>}
          </div>
          <div className="flex-1 overflow-y-auto">
            {details.tab === 'about' && (
              <>
                {agent ? (
                  <div className="p-4"><AgentForm key={agent.id} agent={agent} /></div>
                ) : conv.kind === 'direct' ? (
                  <div className="p-4 text-[13px]" style={{ color: 'var(--ink-muted)' }}>
                    This agent's AGENT.md no longer exists in the data folder, so it can't reply. Delete the conversation, or restore the file.
                  </div>
                ) : (
                  <div className="p-4">
                    <div className="text-[13px] font-black mb-2">Members · {conv.members.length}</div>
                    <ul className="space-y-2">
                      {conv.members.map((m) => (
                        <li key={m.id} className="flex items-center gap-2">
                          <span className="msg-avatar" style={{ width: 28, height: 28, fontSize: 16 }}>{m.avatar}</span>
                          <div className="min-w-0">
                            <div className="font-black text-[14px] leading-tight">{m.name}{m.id === conv.orchestratorId && <span className="ml-2 text-[11px] font-normal px-1.5 rounded" style={{ background: 'var(--hover-row)', color: 'var(--ink-muted)' }}>orchestrator</span>}</div>
                            <div className="text-[12px] truncate" style={{ color: 'var(--ink-muted)' }}>{m.description || m.persona.split('\n')[0]}</div>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {agent && <FolderField key={`folder-${conv.id}`} conv={conv} />}
                <LimitsForm key={conv.id} conv={conv} />
                <button className="details-row" onClick={() => void clear()}>
                  <span>Clear history</span><span>›</span>
                </button>
                {agent && agent.id !== 'pm' && (
                  <button className="details-row" style={{ color: '#E01E5A' }} onClick={() => void remove()}>
                    <span>Delete agent</span><span>›</span>
                  </button>
                )}
                {(conv.kind === 'group' || conv.members.length === 0) && (
                  <button className="details-row" style={{ color: '#E01E5A' }} onClick={() => void removeChannel()}>
                    <span>{conv.kind === 'group' ? 'Delete channel' : 'Delete conversation'}</span><span>›</span>
                  </button>
                )}
              </>
            )}
            {details.tab === 'memory' && agent && (
              <div className="p-4"><MemoryEditor key={agent.id} agentId={agent.id} onDirtyChange={setMemoryDirty} /></div>
            )}
          </div>
        </>
      )}
    </aside>
  );
}
