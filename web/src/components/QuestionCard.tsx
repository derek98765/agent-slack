import { useRef, useState } from 'react';
import { answerParts, optionLabel, type Agent, type QuestionBlock } from 'shared';
import { emptyDraft, isAnswered, pick, replyFrom, setOtherText, type DraftAnswer } from '../questions.ts';
import { useStore } from '../store.ts';
import { AgentAvatar } from './Avatar.tsx';
import Icon from './Icon.tsx';

const STATE: Record<QuestionBlock['status'], { label: string; tone: 'waiting' | 'answered' }> = {
  waiting: { label: 'Waiting for you', tone: 'waiting' },
  open: { label: 'Waiting for you', tone: 'waiting' },
  orphaned: { label: 'No longer waiting: the agent stopped', tone: 'answered' },
  cancelled: { label: 'Stopped before you answered', tone: 'answered' },
  answered: { label: 'Answered', tone: 'answered' },
};

/** An agent's question with options, like Claude's: radio buttons for one choice, checkboxes for several, the agent's
 *  pick tagged Recommended, and an Other box on every question. One Submit answers them all; "Let the agent decide"
 *  answers "use your best judgment". Keys: 1–9 pick an option of the question you are in, Tab moves to the next
 *  question, Cmd+Enter submits. Once answered it collapses to one line per question.
 *  `preview`: the card is pinned above the message box, so the copy in the message list only shows the questions. */
export default function QuestionCard({ messageId, block, preview = false }: { messageId: string; block: QuestionBlock; preview?: boolean }) {
  const answer = useStore((s) => s.answerQuestion);
  const [draft, setDraft] = useState<DraftAnswer[]>(() => emptyDraft(block.questions));
  const [busy, setBusy] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const { questions, status } = block;
  const answerable = status === 'waiting' || status === 'open' || status === 'orphaned';
  const state = STATE[status];
  const reply = replyFrom(draft);

  const send = async (r: typeof reply | { decide: true }) => {
    if (!r || busy) return;
    setBusy(true);
    try { await answer(messageId, r); } finally { setBusy(false); }
  };

  /** The inputs of question `qi` (its options, then Other), for moving focus. */
  const inputsOf = (qi: number) => [...(root.current?.querySelectorAll<HTMLInputElement>(`[data-q="${qi}"] input[data-opt]`) ?? [])];
  const focusQuestion = (qi: number) => {
    const inputs = inputsOf(qi);
    (inputs.find((i) => i.checked) ?? inputs[0])?.focus();
  };
  const choose = (qi: number, index: number) => {
    setDraft((d) => pick(d, qi, index, questions[qi]));
    // Picking Other opens its box: type straight away.
    if (index === questions[qi].options.length) setTimeout(() => root.current?.querySelector<HTMLInputElement>(`[data-q="${qi}"] input[data-other-text]`)?.focus(), 0);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const t = e.target as HTMLElement;
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void send(reply); return; }
    const qEl = t.closest<HTMLElement>('[data-q]');
    if (!qEl) return;
    const qi = Number(qEl.dataset.q);
    const typing = t instanceof HTMLInputElement && t.type === 'text';
    if (e.key === 'Tab' && !typing) {
      const next = e.shiftKey ? qi - 1 : qi + 1;
      if (next < 0) return; // Shift+Tab out of the first question: the browser's own order
      e.preventDefault();
      if (next < questions.length) focusQuestion(next);
      else root.current?.querySelector<HTMLButtonElement>('[data-submit]')?.focus();
      return;
    }
    const n = Number(e.key);
    if (!typing && !e.metaKey && !e.ctrlKey && !e.altKey && Number.isInteger(n) && n >= 1 && n <= questions[qi].options.length + 1) {
      e.preventDefault();
      choose(qi, n - 1);
      inputsOf(qi)[n - 1]?.focus();
    }
  };

  const head = (
    <div className="flex items-center gap-2 flex-wrap">
      <span className="ask-tag" style={{ marginBottom: 0 }}>{questions.length === 1 ? 'Question for you' : `${questions.length} questions for you`}</span>
      <span className={`ask-state ${state.tone}`}>{status === 'answered' && <Icon name="check" size={11} />}{state.label}</span>
    </div>
  );

  // Answered or stopped: one line per question.
  if (!answerable) {
    return (
      <div className="ask-card answered q-card" role="group" aria-label="Question">
        {head}
        {block.reply ? (
          <ul className="q-summary">
            {answerParts(questions, block.reply).map((p, i) => <li key={i}><b>{p.label}:</b> {p.value}</li>)}
          </ul>
        ) : (
          <ul className="q-summary">{questions.map((q, i) => <li key={i}>{q.question}</li>)}</ul>
        )}
      </div>
    );
  }

  // In the message list while the same card is pinned above the message box: the questions only.
  if (preview) {
    return (
      <div className="ask-card q-card" role="group" aria-label="Question">
        {head}
        <ul className="q-summary">{questions.map((q, i) => <li key={i}>{q.header && <b>{q.header}: </b>}{q.question}</li>)}</ul>
        <div className="text-[13px] mt-1" style={{ color: 'var(--ink-muted)' }}>Answer it above the message box.</div>
      </div>
    );
  }

  return (
    <div ref={root} className="ask-card q-card" role="group" aria-label="Question" onKeyDown={onKeyDown}>
      {head}
      {status === 'orphaned' && <div className="text-[13px] mt-1" style={{ color: 'var(--ink-muted)' }}>Your answer is sent as a message instead.</div>}
      {questions.map((q, qi) => {
        const d = draft[qi];
        const name = `q-${messageId}-${qi}`;
        return (
          <fieldset key={qi} className="q-question" data-q={qi}>
            <legend className="q-legend">
              {q.header && <span className="q-header">{q.header}</span>}
              <span className="q-text">{q.question}</span>
              {q.multiSelect && <span className="q-hint">Pick any</span>}
            </legend>
            {q.options.map((o, oi) => {
              const { text, recommended } = optionLabel(o.label);
              return (
                <label key={oi} className={`q-option ${d.selected.includes(o.label) ? 'on' : ''}`}>
                  <input type={q.multiSelect ? 'checkbox' : 'radio'} name={name} data-opt={oi} checked={d.selected.includes(o.label)}
                    onChange={() => choose(qi, oi)} />
                  <span className="q-key" aria-hidden>{oi + 1}</span>
                  <span className="min-w-0">
                    <span className="q-label">{text}</span>
                    {recommended && <span className="q-rec">Recommended</span>}
                    {o.description && <span className="q-desc">{o.description}</span>}
                  </span>
                </label>
              );
            })}
            <label className={`q-option ${d.otherOn ? 'on' : ''}`}>
              <input type={q.multiSelect ? 'checkbox' : 'radio'} name={name} data-opt={q.options.length} checked={d.otherOn}
                onChange={() => choose(qi, q.options.length)} />
              <span className="q-key" aria-hidden>{q.options.length + 1}</span>
              <span className="min-w-0 flex-1">
                <span className="q-label">Other</span>
                {d.otherOn && (
                  <input type="text" data-other-text className="q-other" value={d.otherText} placeholder="Type your answer"
                    aria-label={`Other answer to: ${q.question}`} onChange={(e) => setDraft((cur) => setOtherText(cur, qi, e.target.value))} />
                )}
              </span>
            </label>
            {!isAnswered(d) && questions.length > 1 && <span className="sr-only">Not answered yet</span>}
          </fieldset>
        );
      })}
      <div className="flex items-center gap-2 flex-wrap pt-2">
        <button className="btn primary" data-submit disabled={!reply || busy} onClick={() => void send(reply)}>Submit</button>
        <button className="btn" disabled={busy} onClick={() => void send({ decide: true })} title="The agent goes with the options it recommends">Let the agent decide</button>
        <span className="text-[12px] ml-auto" style={{ color: 'var(--ink-muted)' }}>
          Keys: 1–{Math.max(...questions.map((q) => q.options.length)) + 1} pick{questions.length > 1 ? ', Tab next question' : ''}, ⌘Enter submit
        </span>
      </div>
    </div>
  );
}

/** The open questions pinned above the message box, each with who is asking. */
export function PinnedQuestions({ items }: { items: { id: string; block: QuestionBlock; agent?: Agent }[] }) {
  if (!items.length) return null;
  return (
    <div className="q-pinned" aria-label="Questions waiting for you">
      {items.map((i) => (
        <div key={i.id} className="q-pinned-item">
          <div className="flex items-center gap-2 mb-1 text-[14px]">
            <AgentAvatar agent={i.agent} size={20} />
            <b>{i.agent?.name ?? 'An agent'}</b><span style={{ color: 'var(--ink-muted)' }}>has a question</span>
            <button className="ml-auto text-[13px] hover:underline" style={{ color: 'var(--ink-muted)' }}
              onClick={() => document.getElementById(`msg-${i.id}`)?.scrollIntoView({ block: 'center' })}>Show in chat</button>
          </div>
          <QuestionCard messageId={i.id} block={i.block} />
        </div>
      ))}
    </div>
  );
}
