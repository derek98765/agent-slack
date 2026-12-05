import { Button, Card, Pill } from './ui/Controls.tsx';
import { useEffect, useState } from 'react';
import { ENGINES, keepsNotes } from 'shared';
import { api } from '../api.ts';
import { useSaveGroup } from '../saveGroup.tsx';
import { isWorking, useStore } from '../store.ts';
import AgentForm from './AgentForm.tsx';
import FolderField from './FolderField.tsx';
import LimitsForm from './LimitsForm.tsx';
import MemoryEditor from './MemoryEditor.tsx';
import UsagePanel from './UsagePanel.tsx';
import SummaryPanel from './SummaryPanel.tsx';
import { AgentAvatar } from './Avatar.tsx';
import Icon from './Icon.tsx';
import PortraitPanel from './PortraitPanel.tsx';
import { useLeaveGuard } from './DiscardChangesModal.tsx';
import TabMark from './TabMark.tsx';
import { permanent } from '../menus.ts';
import { errText, tell } from '../dialog.tsx';
import { confirmClearDm, confirmDeleteAgent } from '../menus.ts';

/** A DM's settings as a page: its agent's profile, memory, folder and limits. Every section's edits are saved together
 *  by the one "Save changes" button; leaving with unsaved edits asks first. */
export default function EditAgentPage() {
  const { details, closeDetails, openDetails, conversations, refresh, clearHistory, select, activeId, openAgent } = useStore();
  const conv = conversations.find((c) => c.id === details.conversationId);
  const agent = conv?.kind === 'direct' ? conv.members[0] : undefined;
  const working = useStore((s) => !!conv && isWorking(s, conv.id));
  const tab = details.tab === 'memory' || details.tab === 'summary' ? details.tab : 'about';
  const { Provider, dirty, saveAll } = useSaveGroup();
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // The agent's portrait, picked in the left panel and saved with the rest of the About form.
  const [portrait, setPortrait] = useState<string | null>(agent?.portrait ?? null);
  useEffect(() => { setPortrait(agent?.portrait ?? null); }, [agent?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const { leave, discard } = useLeaveGuard(() => dirty, closeDetails);

  const save = async () => {
    if (saving) return;
    setSaving(true); setError(null);
    const problem = await saveAll();
    setSaving(false);
    if (problem === null) closeDetails();
    else if (problem) setError(problem);
  };
  const clear = async () => {
    if (!conv || !agent || !(await confirmClearDm(agent.name))) return;
    if (activeId !== conv.id) await select(conv.id);
    await clearHistory();
  };
  const remove = async () => {
    if (!agent || !(await confirmDeleteAgent(agent))) return;
    try { await api.deleteAgent(agent.id); closeDetails(); await refresh(); } catch (e) { void tell(errText(e)); }
  };

  if (!conv || !agent) return null;

  return (
    <main className="agent-editor">
      <div className="agent-editor-inner">
        <Button appearance="link" className="agent-editor-back" onClick={() => leave()}><Icon name="arrow-left" size={16} />Back</Button>
        <header className="agent-editor-head">
          <AgentAvatar agent={agent} size={36} />
          <h1 className="agent-editor-title flex-1">
            Edit {agent.name}
            {agent.engine !== 'claude' && <Pill className="framed ml-2 align-middle">{ENGINES[agent.engine].label}</Pill>}
          </h1>
          <Button className="agent-editor-profile" onClick={() => leave(() => openAgent(agent.id))}><Icon name="user" size={16} />View Profile</Button>
        </header>
        <div className="agent-editor-body">
          <section className="flex-1 min-w-0">
            <div className="flex border-b border-line">
              <Button appearance="plain" className={`tab ${tab === 'about' ? 'active' : ''}`} onClick={() => openDetails('about', conv.id)}>About{tab === 'about' && <TabMark id="edit-agent" />}</Button>
              <Button appearance="plain" className={`tab ${tab === 'memory' ? 'active' : ''}`} onClick={() => openDetails('memory', conv.id)}>Memory{tab === 'memory' && <TabMark id="edit-agent" />}</Button>
              <Button appearance="plain" className={`tab ${tab === 'summary' ? 'active' : ''}`} onClick={() => openDetails('summary', conv.id)}>Summary{tab === 'summary' && <TabMark id="edit-agent" />}</Button>
            </div>
            <Provider>
              {/* The tabs stay mounted so switching tabs never drops unsaved edits. */}
              <div className="details-stack" hidden={tab !== 'about'}>
                <Card appearance="details"><AgentForm key={agent.id} agent={agent} portrait={portrait} /></Card>
                {ENGINES[agent.engine].localFiles && <FolderField key={`folder-${conv.id}`} conv={conv} />}
                {/* A change from another tab updates the untouched fields; unsaved edits stay. */}
                <LimitsForm key={conv.id} conv={conv} />
                <UsagePanel conv={conv} />
                <Card appearance="details" className="rows">
                  <Button appearance="plain" className="details-row" onClick={() => void clear()} disabled={working} data-tip={working ? 'Agents are working here: wait, or press Stop first' : undefined} aria-description={working ? 'Agents are working here: wait, or press Stop first' : undefined}>
                    <span>Clear history{working ? ' (agents are working)' : ''}</span><Icon name="chevron-right" size={16} />
                  </Button>
                  {!permanent(agent) && (
                    <Button appearance="plain" className="details-row text-danger" onClick={() => void remove()}>
                      <span>Delete agent</span><Icon name="chevron-right" size={16} />
                    </Button>
                  )}
                </Card>
              </div>
              <div hidden={tab !== 'summary'}><SummaryPanel key={`summary-${conv.id}`} conv={conv} active={tab === 'summary'} /></div>
              <div className="details-stack" hidden={tab !== 'memory'}><Card appearance="details"><MemoryEditor key={agent.id} base={`/api/agents/${agent.id}/memory`} indexName="MEMORY.md" folder="memory" active={tab === 'memory'} intro="The agent's permanent notes: MEMORY.md is a short index that goes into every new session; the topic files are read when needed. The agent keeps them up to date itself." onTidy={!keepsNotes(agent) ? undefined : () => api.tidyMemory(agent.id)} /></Card></div>
            </Provider>
          </section>
          <aside className="agent-editor-side">
            <PortraitPanel value={portrait} onChange={setPortrait} />
            <div className="form-actions flex gap-2 justify-end items-center">
              <Button appearance="primary" disabled={!dirty} aria-disabled={saving} onClick={() => void save()}>{saving ? 'Saving…' : 'Save changes'}</Button>
            </div>
            {error && <div className="text-ui text-danger" role="alert">{error}</div>}
          </aside>
        </div>
      </div>
      {discard}
    </main>
  );
}
