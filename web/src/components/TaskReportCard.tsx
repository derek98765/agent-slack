import { AnimatePresence } from 'motion/react';
import { useCallback, useEffect, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { TASK_OUTCOME_LABEL, type BranchChanges, type TaskReportBlock, type TaskResultState } from 'shared';
import { api } from '../api.ts';
import { tell } from '../dialog.tsx';
import { archiveItem } from '../menus.ts';
import { isWorking, useStore } from '../store.ts';
import Icon from './Icon.tsx';
import MergeDialog from './MergeDialog.tsx';
import PreviewCard from './PreviewCard.tsx';
import { Button, Pill } from './ui/Controls.tsx';

const TONE: Record<TaskReportBlock['outcome'], string | undefined> = { done: 'success', failed: 'danger', stopped: undefined };

/** A finished task's result, in the chat it was started from (stage 52): what the agents said, the link to its channel,
 *  then the next step. With commits: Review changes and Merge; once merged (or in a project without git) Archive. A run
 *  that failed or was stopped leads with its channel and has no Merge. The buttons follow the channel as it changes. */
export default function TaskReportCard({ messageId, block }: { messageId: string; block: TaskReportBlock }) {
  const channel = useStore((s) => s.conversations.find((c) => c.id === block.conversationId));
  const working = useStore((s) => isWorking(s, block.conversationId));
  const [state, setState] = useState<TaskResultState | null>(null);
  const [merging, setMerging] = useState<BranchChanges | null>(null);
  const live = !!channel && !channel.archivedAt;

  const load = useCallback(async () => {
    try { setState(await api.taskResult(block.conversationId)); } catch { /* the link to the channel still works */ }
  }, [block.conversationId]);
  // Its newest message covers a merge made elsewhere (it leaves a note) and agents that worked on.
  const exists = !!channel;
  useEffect(() => { if (exists && !working) void load(); }, [exists, working, channel?.lastMessageAt, load]);

  const open = () => void useStore.getState().showInChat(block.conversationId, null);
  const merge = async () => {
    try { setMerging(await api.changes(block.conversationId)); } catch (e) { await tell(e instanceof Error ? e.message : String(e)); }
  };

  const finished = block.outcome === 'done';
  // Looking at the work comes first: with a preview, its Open preview is the card's one main button.
  const lead = block.preview && live ? 'neutral' : 'primary';
  const code = live ? state?.code : undefined;
  const canReview = code === 'changes' || (code === 'empty' && !!state?.uncommitted);
  const busyTip = working ? 'Agents are still working in this channel' : undefined;
  const note = !channel ? 'Its channel was deleted.'
    : channel.archivedAt ? 'Its channel is archived.'
    : !finished ? null
    : code === 'changes' && state?.uncommitted ? "Some changes aren't committed yet, so a merge would stop. Ask the agent in the channel to commit them."
    : code === 'empty' ? (state?.uncommitted ? "The changes aren't committed yet, so there is nothing to merge." : 'No code was changed.')
    : null;

  return (
    <div id={`msg-${messageId}`} className="guided-row">
      <div className="col-start-2 qc" role="group" aria-label="Task result">
        <div className="qc-head">
          <div className="min-w-0">
            <div className="qc-kicker">Task result</div>
            <h3 className="qc-title wrap-any">{block.title}</h3>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <Pill className={TONE[block.outcome]}>{finished && <Icon name="check" size={11} />}{TASK_OUTCOME_LABEL[block.outcome]}</Pill>
            {channel && state?.code === 'merged' && <Pill className="success"><Icon name="merge" size={11} />Merged</Pill>}
          </div>
        </div>
        <div className="msg-body task-result"><ReactMarkdown remarkPlugins={[remarkGfm]}>{block.result}</ReactMarkdown></div>
        {block.preview && <PreviewCard messageId={messageId} block={block.preview} inline />}
        {note && <p className="qc-note">{note}</p>}
        {channel && <div className="plan-actions">
          {!finished && live && <Button appearance={lead} onClick={open}><Icon name="hash" size={13} />Open channel</Button>}
          {canReview && <Button appearance={finished ? lead : 'neutral'} onClick={() => useStore.getState().openDetails('changes', channel.id)}><Icon name="code" size={13} />Review changes</Button>}
          {finished && code === 'changes' && <Button disabled={working} data-tip={busyTip} aria-description={busyTip} onClick={() => void merge()}><Icon name="merge" size={13} />Merge</Button>}
          {finished && (code === 'merged' || code === 'none') && <Button appearance={code === 'merged' ? lead : 'neutral'} onClick={() => void archiveItem({ conversationId: channel.id }, `#${channel.title}`)}><Icon name="archive" size={13} />Archive</Button>}
          <Button appearance="link" className="task-result-link" onClick={open}>#{channel.title}</Button>
        </div>}
      </div>
      <AnimatePresence>
        {merging && channel && <MergeDialog key="merge" conv={channel} data={merging} onClose={() => setMerging(null)}
          onMerged={(r) => { setMerging(null); void load(); if (r.worktreeError) void tell(r.worktreeError); }} />}
      </AnimatePresence>
    </div>
  );
}
