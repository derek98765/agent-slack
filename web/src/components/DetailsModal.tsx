import { Button, Card, Tabs } from './ui/Controls.tsx';
import { useRef, useState } from 'react';
import { useSaveGroup } from '../saveGroup.tsx';
import { isWorking, useStore, type DetailsTab } from '../store.ts';
import { AgentAvatar } from './Avatar.tsx';
import ChangesPanel from './ChangesPanel.tsx';
import Icon from './Icon.tsx';
import LimitsForm from './LimitsForm.tsx';
import UsagePanel from './UsagePanel.tsx';
import SummaryPanel from './SummaryPanel.tsx';
import TabMark from './TabMark.tsx';
import Modal, { ModalHead } from './Modal.tsx';
import { ask, errText, tell } from '../dialog.tsx';
import { confirmClearDm } from '../menus.ts';

/** A channel's settings, as a modal. Tabs: About (branch, orchestrator, limits, usage), Summary (the conversation's, read-only, and agents' engine switch summaries, which can be edited) and, for a
 *  channel on a git branch, Code changes (review and merge the branch). Members are added and removed in the Members
 *  modal, opened from "Members (N)" on the tab row. A DM's settings are the Edit agent page instead. Every section's
 *  edits are saved together by the one "Save changes" button. */
export default function DetailsModal() {
  const { details, closeDetails, openDetails, openMembers, conversations, clearHistory, deleteChannel, select, activeId, workspaces } = useStore();
  const conv = conversations.find((c) => c.id === details.conversationId);
  const working = useStore((s) => !!conv && isWorking(s, conv.id));
  // A channel in a git workspace works on a branch: its changes can be reviewed and merged here.
  const onBranch = conv?.kind === 'group' && !conv.isMain && !!workspaces.find((w) => w.id === conv.workspaceId)?.isGit;
  const tab = details.tab === 'changes' && onBranch ? 'changes' : details.tab === 'summary' ? 'summary' : 'about';
  const tabs: [DetailsTab, string][] = [['about', 'About'], ['summary', 'Summary'], ...(onBranch ? [['changes', 'Code changes'] as [DetailsTab, string]] : [])];
  const { Provider, dirty, saveAll } = useSaveGroup();
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // An action that would abandon unsaved edits: run right away when nothing's dirty, otherwise held for the discard modal.
  const [pending, setPending] = useState<(() => void) | null>(null);
  const guarded = (action: () => void) => { if (dirty) setPending(() => action); else action(); };
  const downOnOverlay = useRef(false);

  const close = () => guarded(closeDetails);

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
    const ok = conv.kind === 'group'
      ? await ask({ title: `Clear history in ${who}?`, danger: true, confirmLabel: 'Clear history', body: 'Every message in the channel is deleted. The agents start fresh sessions next time; their MEMORY.md is kept.' })
      : await confirmClearDm(who);
    if (!ok) return;
    if (activeId !== conv.id) await select(conv.id);
    await clearHistory();
  };
  const removeChannel = async () => {
    if (!conv || conv.isMain) return;
    const ok = await ask(conv.kind === 'group'
      ? { title: `Delete #${conv.title}?`, danger: true, confirmLabel: 'Delete', body: 'The channel and its history are deleted for good. The agents themselves are kept.' }
      : { title: 'Delete this conversation?', danger: true, confirmLabel: 'Delete', body: "It and its history are deleted for good. Its agent's AGENT.md is already gone." });
    if (!ok) return;
    try { await deleteChannel(conv.id); } catch (e) { void tell(errText(e)); }
  };

  if (!conv) return null;
  const title = conv.kind === 'group' ? `#${conv.title}` : conv.title;

  return (
    <Modal label={pending ? 'Discard your unsaved changes?' : `${title} settings`} onClose={pending ? () => setPending(null) : close}
      className="w-[760px] h-[min(90vh,860px)]">
      {/* Kept mounted (not swapped out) so a stray edit never gets lost: `hidden` only covers it while the discard question is up. */}
      <div className="flex-1 min-w-0 flex flex-col min-h-0" hidden={!!pending}>
        <ModalHead onClose={close} className="px-6 pt-6 pb-2 gap-3" title={`${title} settings`} />
        {conv.kind === 'group' && (
          <div className="details-tabs">
            <Tabs appearance="plain" className="flex" role="tablist">
              {tabs.map(([id, label]) => (
                <Button appearance="plain" key={id} role="tab" aria-selected={tab === id} className={`tab ${tab === id ? 'active' : ''}`} onClick={() => openDetails(id, conv.id)}>{label}{tab === id && <TabMark id="details" />}</Button>
              ))}
            </Tabs>
            <Button appearance="plain" className="details-members" onClick={() => guarded(() => openMembers(conv.id))}>
              <span className="avatar-stack" aria-hidden>
                {conv.members.slice(0, 3).map((m, i) => <div key={m.id} style={{ zIndex: 10 - i }}><AgentAvatar agent={m} size={28} /></div>)}
                {conv.members.length > 3 && <div className="avatar-more">+{conv.members.length - 3}</div>}
              </span>
              <span className="link-btn">Members ({conv.members.length})<Icon name="chevron-right" size={16} /></span>
            </Button>
          </div>
        )}
        <Provider>
          <div className={`flex-1 overflow-y-auto min-h-0 details-body${conv.kind === 'group' ? '' : ' border-t border-line'}`}>
            {/* Each pane fades in when its tab is picked (.tab-pane: the animation replays when `hidden` comes off). */}
            <div className="details-stack tab-pane" hidden={tab !== 'about'}>
              {conv.kind === 'direct' && (
                <Card appearance="details" className="text-ui text-ink-muted">
                  This agent's AGENT.md no longer exists in the data folder, so it can't reply. Delete the conversation, or restore the file.
                </Card>
              )}
              {/* A change from another tab updates the untouched fields; unsaved edits stay. */}
              <LimitsForm key={conv.id} conv={conv} />
              <UsagePanel conv={conv} />
              <Card appearance="details" className="rows">
                <Button appearance="plain" className="details-row" onClick={() => void clear()} disabled={working} data-tip={working ? 'Agents are working here: wait, or press Stop first' : undefined} aria-description={working ? 'Agents are working here: wait, or press Stop first' : undefined}>
                  <span>Clear history{working ? ' (agents are working)' : ''}</span><Icon name="chevron-right" size={16} />
                </Button>
                {(!conv.isMain && (conv.kind === 'group' || conv.members.length === 0)) && (
                  <Button appearance="plain" className="details-row text-danger" onClick={() => void removeChannel()}>
                    <span>{conv.kind === 'group' ? 'Delete channel' : 'Delete conversation'}</span><Icon name="chevron-right" size={16} />
                  </Button>
                )}
              </Card>
            </div>
            <div className="tab-pane" hidden={tab !== 'summary'}><SummaryPanel key={`summary-${conv.id}`} conv={conv} active={tab === 'summary'} /></div>
            {tab === 'changes' && <div className="tab-pane"><ChangesPanel key={conv.id} conv={conv} /></div>}
          </div>
        </Provider>
        <div className="flex items-center gap-2 px-6 py-4 shrink-0 border-t border-line" hidden={tab !== 'about'}>
          <span className="text-ui mr-auto min-w-0 text-danger" role="alert">{error}</span>
          <Button appearance="primary" disabled={saving || !dirty} onClick={() => void save()}>{saving ? 'Saving…' : 'Save changes'}</Button>
        </div>
      </div>
      {/* Swaps in over the same box (one dim layer, not a modal stacked on another) instead of a separate confirm(). */}
      <div className="discard-overlay" hidden={!pending}
        onMouseDown={(e) => { downOnOverlay.current = e.target === e.currentTarget; }}
        onMouseUp={(e) => { if (downOnOverlay.current && e.target === e.currentTarget) setPending(null); downOnOverlay.current = false; }}>
        <div className="discard-card" role="alertdialog" aria-label="Discard your unsaved changes?">
          <ModalHead title="Discard your unsaved changes?" onClose={() => setPending(null)} small className="px-5 pt-5 pb-4" />
          <div className="flex gap-2 justify-end px-5 pb-5">
            <Button onClick={() => setPending(null)}>Continue Editing</Button>
            <Button appearance="danger" onClick={() => { const action = pending; setPending(null); action?.(); }}>Discard Changes</Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
