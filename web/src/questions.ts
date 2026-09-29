import { planOf, questionOf, type Message, type QuestionItem, type QuestionReply } from 'shared';

/** What the user has picked on a question card so far, per question: the options, the Other box, and whether they
 *  skipped it. */
export interface DraftAnswer { selected: string[]; otherOn: boolean; otherText: string; skipped?: boolean }

export const emptyDraft = (questions: QuestionItem[]): DraftAnswer[] => questions.map(() => ({ selected: [], otherOn: false, otherText: '' }));

/** What a skipped question tells the agent. */
export const SKIP_TEXT = 'No preference: use your best judgment.';

/** Picks option `index` of a question (index === options.length is Other). Single choice: that one only. Multi:
 *  toggles it. */
export function pick(draft: DraftAnswer[], qi: number, index: number, q: QuestionItem): DraftAnswer[] {
  return draft.map((d, i) => {
    if (i !== qi) return d;
    d = { selected: d.selected, otherOn: d.otherOn, otherText: d.otherText }; // picking un-skips it
    const other = index === q.options.length;
    const label = q.options[index]?.label;
    if (!q.multiSelect) return other ? { ...d, selected: [], otherOn: true } : { ...d, selected: [label], otherOn: false };
    if (other) return { ...d, otherOn: !d.otherOn };
    // Keep the options' own order, whatever order they were clicked in.
    const on = d.selected.includes(label) ? d.selected.filter((l) => l !== label) : [...d.selected, label];
    return { ...d, selected: q.options.map((o) => o.label).filter((l) => on.includes(l)) };
  });
}

export const setOtherText = (draft: DraftAnswer[], qi: number, text: string): DraftAnswer[] =>
  draft.map((d, i) => (i === qi ? { ...d, otherText: text } : d));

/** Typing in the "Something else" box: it turns Other on while there is text. For a single-choice question it
 *  replaces the picked option. */
export const typeOther = (draft: DraftAnswer[], qi: number, text: string, q: QuestionItem): DraftAnswer[] =>
  draft.map((d, i) => {
    if (i !== qi) return d;
    const on = !!text.trim();
    return { ...d, otherText: text, otherOn: on, skipped: false, selected: on && !q.multiSelect ? [] : d.selected };
  });

/** Skips question `qi`: the agent is told to use its own judgment for it. */
export const skip = (draft: DraftAnswer[], qi: number): DraftAnswer[] =>
  draft.map((d, i) => (i === qi ? { selected: [], otherOn: false, otherText: '', skipped: true } : d));

/** True once the question has an option picked or Other text written. */
export const isAnswered = (d: DraftAnswer): boolean => !!d.skipped || d.selected.length > 0 || (d.otherOn && !!d.otherText.trim());

/** The reply to send, or null while some question has no answer. */
export function replyFrom(draft: DraftAnswer[]): QuestionReply | null {
  if (!draft.every(isAnswered)) return null;
  return { answers: draft.map((d) => d.skipped ? { selected: [], other: SKIP_TEXT }
    : { selected: d.selected, other: d.otherOn && d.otherText.trim() ? d.otherText.trim() : null }) };
}

/** The questions pinned above the message box: a turn waiting on it, or one asked in a reply (Codex, Minds, the PM)
 *  that nothing from the user has come after yet. */
export function pinnedQuestionIds(messages: ReadonlyArray<Pick<Message, 'id' | 'sender' | 'blocks'>>): string[] {
  let lastUser = -1;
  messages.forEach((m, i) => { if (m.sender === 'user') lastUser = i; });
  return messages.filter((m, i) => {
    const q = questionOf(m) ?? planOf(m);
    return q && (q.status === 'waiting' || (q.status === 'open' && i > lastUser));
  }).map((m) => m.id);
}
