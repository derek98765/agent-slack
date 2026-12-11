import { useState } from 'react';
import { projectOfferOutcome, type ProjectOfferBlock } from 'shared';
import { tell } from '../dialog.tsx';
import { fixFolderBeforeMove, refreshProjects } from '../dmProject.ts';
import { chooseWorkspaceFolder } from './LaptopBanners.tsx';
import { useStore } from '../store.ts';
import Icon from './Icon.tsx';
import { Button, Pill } from './ui/Controls.tsx';

/** A DM in No project gave a folder outside every project, or named a project with a common word ("web"): the message
 *  waits while this asks to move the chat (stage 47). Same look as a plan card; once answered it collapses to one line.
 *  Yes on a project whose folder is missing here fixes the folder first, as the chip does. */
export default function ProjectOfferCard({ messageId, block, question }: { messageId: string; block: ProjectOfferBlock; question: string }) {
  const answer = useStore((s) => s.answerProjectOffer);
  const [busy, setBusy] = useState(false);

  const send = async (accept: boolean) => {
    if (busy) return;
    setBusy(true);
    try {
      // Reload the projects first, so a folder moved since the page loaded gets the missing-folder prompt; one never set
      // on this laptop asks where it is. Cancelling leaves the card open and the message waiting.
      if (accept && block.workspaceId) {
        await refreshProjects();
        const ws = useStore.getState().workspaces.find((w) => w.id === block.workspaceId);
        if (ws?.missing && !(await fixFolderBeforeMove(ws))) return;
        if (ws && !ws.missing && ws.path === null) {
          try { if (!(await chooseWorkspaceFolder(ws))) return; }
          catch (e) { await tell(e instanceof Error ? e.message : String(e), "Couldn't use that folder"); return; }
        }
      }
      await answer(messageId, accept);
    } finally { setBusy(false); }
  };

  if (block.status !== 'open') {
    return <div id={`msg-${messageId}`} className="guided-row">
      <div className="col-start-2 qc qc-compact done" role="group" aria-label="Project for this chat">
        <div className="qc-meta">
          <Icon name="folder" size={13} />
          <span className="min-w-0 flex-1 font-normal text-ink-muted wrap-any">{question}</span>
          <Pill>{block.status === 'accepted' && <Icon name="check" size={11} />}{projectOfferOutcome(block)}</Pill>
        </div>
      </div>
    </div>;
  }

  return <div id={`msg-${messageId}`} className="guided-row">
    <div className="col-start-2 qc" role="group" aria-label="Project for this chat">
      <div className="qc-kicker">Project</div>
      <div className="qc-title wrap-any">{question}</div>
      <div className="qc-note">
        {block.noFolder ? `${block.name}’s folder isn’t found on this laptop, so moving asks where it is first.`
          : block.path ? 'The agent then works on its own branch there, with the project’s instructions and team notes.'
          : `The agent then works on its own branch in ${block.name}.`}
        {' '}Your message waits for your answer.
      </div>
      <div className="plan-actions">
        <Button appearance="primary" disabled={busy} onClick={() => void send(true)}>
          <Icon name="check" size={13} />{block.path ? 'Add and move' : `Move to ${block.name}`}
        </Button>
        <Button disabled={busy} onClick={() => void send(false)}>Stay in No project</Button>
      </div>
    </div>
  </div>;
}
