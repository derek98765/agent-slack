import { useEffect, useState } from 'react';
import { api } from '../api.ts';
import { useSaveGroup } from '../saveGroup.tsx';
import { isWorking, useStore } from '../store.ts';
import AgentForm from './AgentForm.tsx';
import ChangesPanel from './ChangesPanel.tsx';
import FolderField from './FolderField.tsx';
import LimitsForm from './LimitsForm.tsx';
import MembersEditor from './MembersEditor.tsx';
import MemoryEditor from './MemoryEditor.tsx';
import UsagePanel from './UsagePanel.tsx';
import SummaryPanel from './SummaryPanel.tsx';
import { AgentAvatar } from './Avatar.tsx';
import Icon from './Icon.tsx';
import { permanent } from '../menus.ts';

/** Settings for one conversation, as a modal: for a DM its agent (profile, memory, folder, limits); for a channel its
 *  members and limits. Every section's edits are saved together by the one "Save changes" button. */
export default function DetailsModal() {
  const { details, closeDetails, openDetails, conversations, refresh, clearHistory, deleteChannel, select, activeId, openAgent, workspaces } = useStore();
  const conv = conversations.find((c) => c.id === details.conversationId);
  const agent = conv?.kind === 'direct' ? conv.members[0] : undefined;
  const working = useStore((s) => !!conv && isWorking(s, conv.id));
  // A channel in a git workspace works on a branch: its changes can be reviewed and merged here.
  const onBranch = conv?.kind === 'group' && !!workspaces.find((w) => w.id === conv.workspaceId)?.isGit;
  const tab = details.tab === 'memory' && !agent ? 'about' : details.tab === 'changes' && !onBranch ? 'about' : details.tab;
  const { Provider, dirty, saveAll } = useSaveGroup();
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const close = () => { if (dirty && !confirm('Discard your unsaved changes?')) return; closeDetails(); };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  const save = async () => {
    setSaving(true); setError(null);
    const problem = await saveAll();
    setSaving(false);
    if (problem === null) closeDetails();
    else if (problem) setError(problem);
  };
  const clear = async () => {
    if (!conv) return;
    const who = conv.kind === 'group' ? `#${conv.title}` : conv.title;
    if (!confirm(`Clear all messages with ${who}? The agent starts a fresh session next time. MEMORY.md is kept.`)) return;
    if (activeId !== conv.id) await select(conv.id);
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

  if (!conv) return null;
  const title = conv.kind === 'group' ? `#${conv.title}` : agent ? agent.name : conv.title;

  return (
    <div className="fixed inset-0 bg-black/40 grid place-items-center z-30">
      <div className="bg-white rounded-xl shadow-2xl w-[620px] h-[min(90vh,820px)] flex flex-col overflow-hidden" role="dialog" aria-modal="true" aria-label={`${title} settings`}>
        <div className="flex items-center gap-3 px-5 pt-5 pb-3 shrink-0">
          {agent && <AgentAvatar agent={agent} size={36} />}
          <h2 className="font-black text-[23px] truncate flex-1 min-w-0">{agent ? `Edit ${agent.name}` : `${title} settings`}
            {agent?.engine === 'codex' && <span className="chip ml-2 align-middle">OpenAI Codex</span>}{agent?.engine === 'minds' && <span className="chip ml-2 align-middle">Minds</span>}</h2>
          {agent && <button className="btn small" onClick={() => { if (!dirty || confirm('Discard your unsaved changes?')) openAgent(agent.id); }}>View page</button>}
          <button onClick={close} className="icon-btn" title="Close" aria-label="Close"><Icon name="x" size={16} /></button>
        </div>
        {(agent || onBranch) && (
          <div className="px-5 flex shrink-0" style={{ borderBottom: '1px solid var(--line)' }}>
            <button className={`tab ${tab === 'about' ? 'active' : ''}`} onClick={() => openDetails('about', conv.id)}>About</button>
            {agent && <button className={`tab ${tab === 'memory' ? 'active' : ''}`} onClick={() => openDetails('memory', conv.id)}>Memory</button>}
            {onBranch && <button className={`tab ${tab === 'changes' ? 'active' : ''}`} onClick={() => openDetails('changes', conv.id)}>Changes</button>}
          </div>
        )}
        <Provider>
          <div className="flex-1 overflow-y-auto min-h-0" style={agent || onBranch ? undefined : { borderTop: '1px solid var(--line)' }}>
            {/* The About and Memory tabs stay mounted so switching tabs never drops unsaved edits. */}
            <div hidden={tab !== 'about'}>
              {agent ? (
                <div className="p-5"><AgentForm key={agent.id} agent={agent} /></div>
              ) : conv.kind === 'direct' ? (
                <div className="p-5 text-[14px]" style={{ color: 'var(--ink-muted)' }}>
                  This agent's AGENT.md no longer exists in the data folder, so it can't reply. Delete the conversation, or restore the file.
                </div>
              ) : (
                <MembersEditor conv={conv} onOpenAgent={(id) => { if (!dirty || confirm('Discard your unsaved changes?')) openAgent(id); }} />
              )}
              {agent && agent.engine !== 'minds' && <FolderField key={`folder-${conv.id}`} conv={conv} />}
              {/* A change from another tab (or from Members above) updates the untouched fields; unsaved edits stay. */}
              <LimitsForm key={conv.id} conv={conv} />
              <SummaryPanel key={`summary-${conv.id}`} conv={conv} />
              <UsagePanel conv={conv} />
              <button className="details-row" onClick={() => void clear()} disabled={working} title={working ? 'Agents are working here: wait, or press Stop first' : undefined}>
                <span>Clear history{working ? ' (agents are working)' : ''}</span><span>›</span>
              </button>
              {agent && !permanent(agent.id) && (
                <button className="details-row" style={{ color: '#E01E5A' }} onClick={() => void remove()}>
                  <span>Delete agent</span><span>›</span>
                </button>
              )}
              {(conv.kind === 'group' || conv.members.length === 0) && (
                <button className="details-row" style={{ color: '#E01E5A' }} onClick={() => void removeChannel()}>
                  <span>{conv.kind === 'group' ? 'Delete channel' : 'Delete conversation'}</span><span>›</span>
                </button>
              )}
            </div>
            {agent && (
              <div className="p-5" hidden={tab !== 'memory'}><MemoryEditor key={agent.id} base={`/api/agents/${agent.id}/memory`} indexName="MEMORY.md" folder="memory" active={tab === 'memory'} intro="The agent's permanent notes: MEMORY.md is a short index that goes into every new session; the topic files are read when needed. The agent keeps them up to date itself." onTidy={agent.engine === 'minds' || (agent.engine === 'codex' && agent.sandbox === 'read-only') ? undefined : () => api.tidyMemory(agent.id)} /></div>
            )}
            {onBranch && tab === 'changes' && <ChangesPanel key={conv.id} conv={conv} />}
          </div>
        </Provider>
        <div className="flex items-center gap-2 px-5 py-3 shrink-0" style={{ borderTop: '1px solid var(--line)' }} hidden={tab === 'changes'}>
          <span className="text-[14px] mr-auto min-w-0" role="alert" style={{ color: '#E01E5A' }}>{error}</span>
          <button className="btn primary" disabled={saving || !dirty} onClick={() => void save()}>{saving ? 'Saving…' : 'Save changes'}</button>
        </div>
      </div>
    </div>
  );
}
