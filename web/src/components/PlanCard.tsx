import { useRef, useState, type ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import remarkGfm from 'remark-gfm';
import { planReplyText, type PlanBlock, type PlanReply } from 'shared';
import { useStore } from '../store.ts';
import Icon from './Icon.tsx';

const STATE: Record<PlanBlock['status'], { label: string; done: boolean }> = {
  waiting: { label: 'Waiting for you', done: false },
  open: { label: 'Waiting for you', done: false },
  orphaned: { label: 'No longer waiting: the agent stopped', done: false },
  cancelled: { label: 'Stopped before you answered', done: true },
  answered: { label: 'Answered', done: true },
};

/** An agent's plan in Plan mode (stage 40), like Claude Code's: the plan, then Approve (auto-accepts edits), Approve,
 *  ask before edits (`askable`: when the agents doing the work can ask), or Keep planning with a note on what to change.
 *  Once answered it collapses to one line, with the plan behind "Show plan".
 *  `preview`: the card is pinned above the message box, so the copy in the message list only shows its first lines.
 *  `top`: a line above the plan (who wrote it), for the pinned card. */
export default function PlanCard({ messageId, block, preview = false, top, askable = true }: {
  messageId: string; block: PlanBlock; preview?: boolean; top?: ReactNode; askable?: boolean;
}) {
  const answer = useStore((s) => s.answerPlan);
  const [busy, setBusy] = useState(false);
  const [changing, setChanging] = useState(false);
  const [note, setNote] = useState('');
  const [shown, setShown] = useState(false);
  const noteBox = useRef<HTMLTextAreaElement>(null);
  const { status } = block;
  const answerable = status === 'waiting' || status === 'open' || status === 'orphaned';
  const state = STATE[status];

  const send = async (reply: PlanReply) => {
    if (busy) return;
    setBusy(true);
    try { if (await answer(messageId, reply)) { setChanging(false); setNote(''); } } finally { setBusy(false); }
  };
  const sendBack = () => { if (note.trim()) void send({ approve: false, feedback: note.trim() }); };

  if (!answerable || preview) {
    return (
      <div className={`qc qc-compact plan-card ${state.done ? 'done' : ''}`} role="group" aria-label="Plan">
        <div className="qc-meta">
          <Icon name="clipboard" size={14} />
          <span>Plan for you</span>
          <span className="pill">{status === 'answered' && block.reply?.approve && <Icon name="check" size={12} />}{status === 'answered' && block.reply ? planReplyText(block.reply) : state.label}</span>
          {!preview && <button className="link-btn quiet ml-auto" aria-expanded={shown} onClick={() => setShown((s) => !s)}>{shown ? 'Hide plan' : 'Show plan'}</button>}
        </div>
        {(shown || preview) && <PlanText text={block.plan} clip={preview} />}
        {answerable && <div className="qc-note">Answer it above the message box.</div>}
      </div>
    );
  }

  return (
    <div className="qc plan-card" role="group" aria-label="Plan" onKeyDown={(e) => {
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !changing) { e.preventDefault(); void send({ approve: true, edits: 'auto' }); }
    }}>
      {top && <div className="qc-top">{top}</div>}
      {status === 'orphaned' && <div className="qc-note">The agent stopped. Your answer is sent as a message instead.</div>}
      <div className="qc-kicker">Plan</div>
      <PlanText text={block.plan} />
      {changing ? (
        <div className="plan-change">
          <textarea ref={noteBox} className="field" rows={3} value={note} disabled={busy} autoFocus
            placeholder="What should change in the plan?" aria-label="What should change in the plan"
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); sendBack(); }
              if (e.key === 'Escape') { e.preventDefault(); setChanging(false); }
            }} />
          <div className="plan-actions">
            <button className="btn" disabled={busy} onClick={() => setChanging(false)}>Cancel</button>
            <button className="btn primary" disabled={busy || !note.trim()} onClick={sendBack}>Send back</button>
          </div>
        </div>
      ) : (
        <div className="plan-actions">
          <button className="btn primary" disabled={busy} data-tip="Carry it out; file edits don't ask first (⌘Enter)"
            onClick={() => void send({ approve: true, edits: 'auto' })}><Icon name="check" size={14} />Approve</button>
          {askable && <button className="btn" disabled={busy} data-tip="Carry it out, asking before each file edit"
            onClick={() => void send({ approve: true, edits: 'ask' })}>Approve, ask before edits</button>}
          <button className="btn ml-auto" disabled={busy} onClick={() => setChanging(true)}><Icon name="edit" size={14} />Keep planning</button>
        </div>
      )}
    </div>
  );
}

/** The plan as markdown. `clip`: only its first lines, faded out (the copy in the message list). */
function PlanText({ text, clip = false }: { text: string; clip?: boolean }) {
  return (
    <div className={`msg-body plan-body${clip ? ' clip' : ''}`}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeHighlight]}>{text}</ReactMarkdown>
    </div>
  );
}
