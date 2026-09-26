// Questions an agent asks the user with options (stage 32), stored as a `question` block on an 'ask' message.

/** One choice. A label ending in "(Recommended)" is the agent's pick; the card shows it as a tag. */
export interface QuestionOption { label: string; description: string }

/** Claude's AskUserQuestion shape: a short header chip, the question, 2–4 options, single or multi choice. */
export interface QuestionItem { question: string; header: string; options: QuestionOption[]; multiSelect: boolean }

/** waiting: a Claude turn is paused on it (the answer goes back as the tool's result). open: asked in a reply's text
 *  (Codex, Minds, the PM), so the answer goes back as a new message. orphaned: the turn it paused died with the server;
 *  answering sends a message. cancelled: the user stopped the turn. answered: done. */
export type QuestionStatus = 'waiting' | 'open' | 'answered' | 'cancelled' | 'orphaned';

/** The user's answer to one question: the labels picked and the Other text, if any. */
export interface QuestionAnswer { selected: string[]; other: string | null }

/** What the user sent: an answer per question, or "let the agent decide". */
export type QuestionReply = { answers: QuestionAnswer[] } | { decide: true };

export interface QuestionBlock {
  type: 'question';
  questions: QuestionItem[];
  status: QuestionStatus;
  /** Set once answered. */
  reply: QuestionReply | null;
}

export const MAX_QUESTIONS = 4;
export const MIN_OPTIONS = 2;
export const MAX_OPTIONS = 4;

/** What "Let the agent decide" tells the agent. */
export const DECIDE_TEXT = 'Use your best judgment: go with the options you recommend.';

const RECOMMENDED = /\s*\(recommended\)\s*$/i;

/** The label as the card shows it, and whether the agent marked it as its pick. */
export function optionLabel(label: string): { text: string; recommended: boolean } {
  return RECOMMENDED.test(label) ? { text: label.replace(RECOMMENDED, ''), recommended: true } : { text: label, recommended: false };
}

/** One question's answer as text: the picked labels (without "(Recommended)") and the Other text, comma-separated. */
export function answerText(answer: QuestionAnswer): string {
  const picked = answer.selected.map((l) => optionLabel(l).text);
  const other = answer.other?.trim();
  return [...picked, ...(other ? [other] : [])].join(', ');
}

/** The answered summary, per question: its header (or the question) and what the user chose. */
export function answerParts(questions: QuestionItem[], reply: QuestionReply): { label: string; value: string }[] {
  return questions.map((q, i) => ({
    label: q.header.trim() || q.question.trim(),
    value: 'decide' in reply ? 'Let the agent decide' : answerText(reply.answers[i] ?? { selected: [], other: null }),
  }));
}

/** The answered summary as lines, "Header: what you chose". The card shows it, and it is what the agent and the
 *  summaries read. */
export function answerLines(questions: QuestionItem[], reply: QuestionReply): string[] {
  return answerParts(questions, reply).map((p) => `${p.label}: ${p.value}`);
}

/** The questions as plain text, for the message's text (search, catch-ups, the activity snippet). */
export function questionsText(questions: QuestionItem[]): string {
  return questions.map((q) => [
    `${q.header.trim() ? `[${q.header.trim()}] ` : ''}${q.question.trim()}${q.multiSelect ? ' (pick any)' : ''}`,
    ...q.options.map((o) => `- ${o.label}${o.description.trim() ? `: ${o.description.trim()}` : ''}`),
  ].join('\n')).join('\n\n');
}

/** A question message's text: what the agent wrote around the questions, the questions, then the answer once there is one. */
export function questionMessageText(prose: string, block: Pick<QuestionBlock, 'questions' | 'reply'>): string {
  return [
    prose.trim(),
    questionsText(block.questions),
    block.reply ? `Answer:\n${answerLines(block.questions, block.reply).join('\n')}` : '',
  ].filter(Boolean).join('\n\n');
}

/** The question block of a message, if it has one. */
export function questionOf(message: { blocks: ReadonlyArray<{ type: string }> }): QuestionBlock | null {
  return (message.blocks.find((b) => b.type === 'question') as QuestionBlock | undefined) ?? null;
}

/** Checks a reply against the questions: one answer per question, picks among the options (one for a single-choice
 *  question), and something chosen or written for each. Returns an error message, or null when it is fine. */
export function checkReply(questions: QuestionItem[], reply: QuestionReply): string | null {
  if ('decide' in reply) return null;
  if (!Array.isArray(reply.answers) || reply.answers.length !== questions.length) return 'answer every question';
  for (const [i, q] of questions.entries()) {
    const a = reply.answers[i];
    if (!a || !Array.isArray(a.selected) || !a.selected.every((l) => typeof l === 'string') || (a.other != null && typeof a.other !== 'string')) return 'bad answer';
    const labels = new Set(q.options.map((o) => o.label));
    if (!a.selected.every((l) => labels.has(l))) return `"${q.question}" has no such option`;
    const count = a.selected.length + (a.other?.trim() ? 1 : 0);
    if (!count) return `answer "${q.question}"`;
    if (!q.multiSelect && count > 1) return `pick one answer for "${q.question}"`;
  }
  return null;
}
