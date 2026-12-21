import { Button, Pill, TextField } from './ui/Controls.tsx';
import { useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { optionLabel, type Agent, type PlanBlock, type QuestionBlock, type QuestionItem, type QuestionReply } from 'shared';
import { emptyDraft, isAnswered, pick, replyFrom, skip, typeOther, type DraftAnswer } from '../questions.ts';
import { useStore } from '../store.ts';
import { AgentAvatar } from './Avatar.tsx';
import Icon from './Icon.tsx';
import PlanCard from './PlanCard.tsx';

const STATE: Record<QuestionBlock['status'], { label: string; done: boolean }> = {
  waiting: { label: 'Waiting for you', done: false },
  open: { label: 'Waiting for you', done: false },
  orphaned: { label: 'No longer waiting: the agent stopped', done: false },
  cancelled: { label: 'Stopped before you answered', done: true },
  answered: { label: 'Answered', done: true },
};

/** An answer row (`.qc-row`), shared with onboarding's work question. One pick: a numbered key, ticked at the end of
 *  the row when `on`. Several picks (`multi`): a checkbox, then the number like a numbered list ("1."), then the text. */
export function OptionRow({ index, on = false, multi = false, children, ...props }: Omit<ComponentProps<typeof Button>, 'appearance' | 'className'> & { index: number; on?: boolean; multi?: boolean }) {
  return (
    <Button appearance="plain" type="button" data-row className={`qc-row ${on ? 'on' : ''}`} {...props}>
      {multi ? (
        <span className="checkbox qc-box" aria-hidden>
          <span className={`checkbox-box ${on ? 'on' : ''}`}>
            <svg className="checkbox-tick" viewBox="0 0 12 12" focusable="false"><path d="M2.6 6.4 5 8.8 9.6 3.6" pathLength={1} /></svg>
          </span>
        </span>
      ) : <span className="qc-key" aria-hidden>{index + 1}</span>}
      {multi && <span className="qc-num" aria-hidden>{index + 1}.</span>}
      <span className="qc-text">{children}</span>
      {on && !multi && <Icon name="check" size={14} className="qc-check" />}
    </Button>
  );
}

function AnsweredQuestions({ questions, reply }: { questions: QuestionItem[]; reply: QuestionReply }) {
  return (
    <ul className="q-summary qc-answers">
      {questions.map((q, i) => {
        const answer = 'answers' in reply ? reply.answers[i] : undefined;
        const other = 'decide' in reply ? 'Let the agent decide' : answer?.other?.trim();
        return (
          <li key={i}>
            <div className="qc-answered-prompt">{q.question}</div>
            <ul className="qc-answer-list">
              {answer?.selected.map((label, j) => {
                const index = q.options.findIndex((option) => option.label === label);
                return (
                  <li key={j} className="qc-answer">
                    {index >= 0 && <span className="qc-key">{index + 1}</span>}
                    <span>{optionLabel(label).text}</span>
                  </li>
                );
              })}
              {other && <li className="qc-answer">{other}</li>}
            </ul>
          </li>
        );
      })}
    </ul>
  );
}

/** An agent's question with options, like Claude's: one question at a time with "2 of 3" arrows, numbered options,
 *  and a "Something else" box with Skip. Picking an option (single choice) moves to the next question; the last one
 *  sends the answers. Pick-any questions toggle options and move on with Next. Keys: 1–9 pick, ↑↓ move, Enter
 *  selects, Esc skips, ←→ change question. "Let the agent decide" answers "use your best judgment".
 *  Once answered it keeps each question and the selected options with their original numbers.
 *  `preview`: the card is pinned above the message box, so the copy in the message list only shows the questions.
 *  `top`: a line above the question (who is asking), for the pinned card. */
export default function QuestionCard({ messageId, block, preview = false, top }: { messageId: string; block: QuestionBlock; preview?: boolean; top?: ReactNode }) {
  const answer = useStore((s) => s.answerQuestion);
  const [draft, setDraft] = useState<DraftAnswer[]>(() => emptyDraft(block.questions));
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const { questions, status } = block;
  const answerable = status === 'waiting' || status === 'open' || status === 'orphaned';
  const state = STATE[status];

  const send = async (r: ReturnType<typeof replyFrom> | { decide: true }) => {
    if (!r || busy) return;
    setBusy(true);
    try { await answer(messageId, r); } finally { setBusy(false); }
  };

  /** The rows of the question on screen: its options, then the "Something else" box. */
  const rows = () => [...(root.current?.querySelectorAll<HTMLElement>('[data-row]') ?? [])];
  const focusRow = (i: number) => rows()[i]?.focus();
  /** After the DOM shows question `qi`: focus its picked option or the first one, if focus was in the card. */
  const show = (qi: number) => {
    const had = root.current?.contains(document.activeElement);
    setStep(qi);
    if (had) requestAnimationFrame(() => (root.current?.querySelector<HTMLElement>('[data-row][aria-checked="true"]') ?? rows()[0])?.focus());
  };

  /** With `next` as the answers so far: go to the next unanswered question, or send when every one is answered. */
  const advance = (next: DraftAnswer[], from: number) => {
    setDraft(next);
    const order = [...questions.keys()].map((k) => (from + 1 + k) % questions.length);
    const todo = order.find((k) => !isAnswered(next[k]));
    if (todo === undefined) void send(replyFrom(next));
    else show(todo);
  };

  const choose = (index: number) => {
    const q = questions[step];
    const next = pick(draft, step, index, q);
    if (q.multiSelect) setDraft(next);
    else advance(next, step);
  };

  if (!answerable || preview) {
    return (
      <div className={`qc qc-compact ${state.done ? 'done' : ''}`} role="group" aria-label="Question">
        <div className="qc-meta">
          <span>{questions.length === 1 ? 'Question for you' : `${questions.length} questions for you`}</span>
          <Pill>{state.done && status === 'answered' && <Icon name="check" size={11} />}{state.label}</Pill>
        </div>
        {!answerable && block.reply
          ? <AnsweredQuestions questions={questions} reply={block.reply} />
          : <ul className="q-summary">{questions.map((q, i) => <li key={i}>{q.header && <b>{q.header}: </b>}{q.question}</li>)}</ul>}
        {answerable && <div className="qc-note">Answer it above the message box.</div>}
      </div>
    );
  }

  const q = questions[step];
  const d = draft[step];
  const last = questions.every((_, i) => i === step || isAnswered(draft[i]));

  const onKeyDown = (e: React.KeyboardEvent) => {
    const t = e.target as HTMLElement;
    const typing = t instanceof HTMLInputElement;
    const list = rows();
    const at = list.indexOf(t.closest<HTMLElement>('[data-row]') ?? t);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const n = list.length;
      focusRow(at < 0 ? 0 : (at + (e.key === 'ArrowDown' ? 1 : n - 1)) % n);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      advance(skip(draft, step), step);
    } else if (!typing && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && questions.length > 1) {
      e.preventDefault();
      show((step + (e.key === 'ArrowRight' ? 1 : questions.length - 1)) % questions.length);
    } else if (!typing && !e.metaKey && !e.ctrlKey && !e.altKey && /^[1-9]$/.test(e.key) && Number(e.key) <= q.options.length) {
      e.preventDefault();
      choose(Number(e.key) - 1);
    }
  };

  return (
    <div className="qc-wrap">
      <div ref={root} className="qc" role="group" aria-label="Question" onKeyDown={onKeyDown}>
        {top && <div className="qc-top">{top}</div>}
        {status === 'orphaned' && <div className="qc-note">The agent stopped. Your answer is sent as a message instead.</div>}
        <div className="qc-head">
          <div className="min-w-0">
            {q.header && <div className="qc-kicker">{q.header}{q.multiSelect && ' · pick any'}</div>}
            <h3 className="qc-title" id={`qc-${messageId}`}>{q.question}</h3>
          </div>
          {questions.length > 1 && (
            <div className="qc-pager">
              <Button appearance="plain" className="qc-icon-btn" data-tip="Previous question" aria-label="Previous question" onClick={() => show((step + questions.length - 1) % questions.length)}><Icon name="chevron-left" size={14} /></Button>
              <span aria-live="polite">{step + 1} of {questions.length}</span>
              <Button appearance="plain" className="qc-icon-btn" data-tip="Next question" aria-label="Next question" onClick={() => show((step + 1) % questions.length)}><Icon name="chevron-right" size={14} /></Button>
            </div>
          )}
        </div>

        <div className="qc-list" role={q.multiSelect ? 'group' : 'radiogroup'} aria-labelledby={`qc-${messageId}`}>
          {q.options.map((o, oi) => {
            const { text, recommended } = optionLabel(o.label);
            const on = d.selected.includes(o.label);
            return (
              <OptionRow key={oi} index={oi} on={on} multi={q.multiSelect} role={q.multiSelect ? 'checkbox' : 'radio'} aria-checked={on}
                disabled={busy} onClick={() => choose(oi)}>
                <span className="qc-label">{text}{recommended && <Pill className="ml-2 align-[1px]">Recommended</Pill>}</span>
                {o.description && <span className="qc-desc">{o.description}</span>}
              </OptionRow>
            );
          })}
        </div>

        <div className={`qc-other ${d.otherOn ? 'on' : ''}`}>
          <span className="qc-key dark" aria-hidden><Icon name="edit" size={13} /></span>
          <TextField appearance="inline" data-row type="text" value={d.otherText} placeholder="Something else" disabled={busy}
            aria-label={`Something else: ${q.question}`}
            onChange={(e) => setDraft((cur) => typeOther(cur, step, e.target.value, q))}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing && (d.otherText.trim() || (q.multiSelect && d.selected.length > 0))) { e.preventDefault(); advance(draft, step); }
            }} />
          {(q.multiSelect && d.selected.length > 0) || d.otherText.trim() ? (
            <Button appearance="primary" disabled={busy} onClick={() => advance(draft, step)}>{last ? 'Submit' : 'Next'}</Button>
          ) : (
            <Button disabled={busy} onClick={() => advance(skip(draft, step), step)}>Skip</Button>
          )}
        </div>
      </div>
      <div className="qc-hints">
        <span>↑↓ to navigate</span><span>Enter to select</span><span>Esc to skip</span>
        <Button appearance="plain" className="qc-decide" disabled={busy} onClick={() => void send({ decide: true })} data-tip="The agent goes with the options it recommends">Let the agent decide</Button>
      </div>
    </div>
  );
}

/** The open questions and plans pinned above the message box, each with who is asking. `askable`: whether a plan's
 *  card offers "Approve, ask before edits" (the agents doing the work can ask for approval). */
export function PinnedQuestions({ items, askable = true }: { items: { id: string; block: QuestionBlock | PlanBlock; agent?: Agent }[]; askable?: boolean }) {
  if (!items.length) return null;
  const top = (i: (typeof items)[number], what: string) => <>
    <AgentAvatar agent={i.agent} size={16} />
    <b>{i.agent?.name ?? 'An agent'}</b><span>{what}</span>
    <Button appearance="link" className="quiet ml-auto" onClick={() => document.getElementById(`msg-${i.id}`)?.scrollIntoView({ block: 'center' })}>Show in chat</Button>
  </>;
  return (
    <div className="q-pinned" aria-label="Questions waiting for you">
      {items.map((i) => (i.block.type === 'plan'
        ? <PlanCard key={i.id} messageId={i.id} block={i.block} askable={askable} top={top(i, 'has a plan for you')} />
        : <QuestionCard key={i.id} messageId={i.id} block={i.block} top={top(i, 'has a question')} />))}
    </div>
  );
}
