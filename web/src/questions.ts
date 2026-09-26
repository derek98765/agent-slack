import { questionOf, type Message, type QuestionItem, type QuestionReply } from 'shared';

/** What the user has picked on a question card so far, per question: the options, and the Other box. */
export interface DraftAnswer { selected: string[]; otherOn: boolean; otherText: string }

export const emptyDraft = (questions: QuestionItem[]): DraftAnswer[] => questions.map(() => ({ selected: [], otherOn: false, otherText: '' }));

/** Picks option `index` of a question (index === options.length is Other). Single choice: that one only. Multi:
 *  toggles it. */
export function pick(draft: DraftAnswer[], qi: number, index: number, q: QuestionItem): DraftAnswer[] {
  return draft.map((d, i) => {
    if (i !== qi) return d;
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

/** True once the question has an option picked or Other text written. */
export const isAnswered = (d: DraftAnswer): boolean => d.selected.length > 0 || (d.otherOn && !!d.otherText.trim());

/** The reply to send, or null while some question has no answer. */
export function replyFrom(draft: DraftAnswer[]): QuestionReply | null {
  if (!draft.every(isAnswered)) return null;
  return { answers: draft.map((d) => ({ selected: d.selected, other: d.otherOn && d.otherText.trim() ? d.otherText.trim() : null })) };
}

/** The questions pinned above the message box: a turn waiting on it, or one asked in a reply (Codex, Minds, the PM)
 *  that nothing from the user has come after yet. */
export function pinnedQuestionIds(messages: ReadonlyArray<Pick<Message, 'id' | 'sender' | 'blocks'>>): string[] {
  let lastUser = -1;
  messages.forEach((m, i) => { if (m.sender === 'user') lastUser = i; });
  return messages.filter((m, i) => {
    const q = questionOf(m);
    return q && (q.status === 'waiting' || (q.status === 'open' && i > lastUser));
  }).map((m) => m.id);
}
