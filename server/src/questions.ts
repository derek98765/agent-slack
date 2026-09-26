import {
  answerLines, checkReply, DECIDE_TEXT, MAX_OPTIONS, MAX_QUESTIONS, MIN_OPTIONS, questionMessageText, questionOf,
  type Message, type MessageBlock, type QuestionBlock, type QuestionItem, type QuestionReply, type QuestionStatus,
} from 'shared';
import type { Db } from './db.ts';
import type { EventBus } from './events.ts';

/** Claude's AskUserQuestion input as the card's questions, or null when it isn't 1–4 questions with 2–4 options each. */
export function questionsFromTool(input: Record<string, unknown>): QuestionItem[] | null {
  const raw = input.questions;
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > MAX_QUESTIONS) return null;
  const out: QuestionItem[] = [];
  for (const q of raw as Array<Record<string, unknown>>) {
    if (!q || typeof q.question !== 'string' || !q.question.trim() || !Array.isArray(q.options)) return null;
    const options = (q.options as Array<Record<string, unknown>>).map((o) => ({
      label: typeof o?.label === 'string' ? o.label.trim() : '',
      description: typeof o?.description === 'string' ? o.description.trim() : '',
    }));
    if (options.length < MIN_OPTIONS || options.length > MAX_OPTIONS || options.some((o) => !o.label)) return null;
    out.push({ question: q.question.trim(), header: typeof q.header === 'string' ? q.header.trim() : '', options, multiSelect: q.multiSelect === true });
  }
  return out;
}

/** The tool's answer: `answers` maps each question's text to the choice (several joined with ", ", as the SDK expects).
 *  "Let the agent decide" answers every question with the same note, so the agent goes with its own picks. */
export function toolAnswers(questions: QuestionItem[], reply: QuestionReply): { answers: Record<string, string> } {
  const answers: Record<string, string> = {};
  questions.forEach((q, i) => {
    if ('decide' in reply) { answers[q.question] = `Let the agent decide. ${DECIDE_TEXT}`; return; }
    const a = reply.answers[i];
    // The labels go back as the agent wrote them, "(Recommended)" included, so it can tell its options apart.
    answers[q.question] = [...a.selected, ...(a.other?.trim() ? [a.other.trim()] : [])].join(', ');
  });
  return { answers };
}

// ---- the QUESTION block in a reply's text (Codex, Minds) and the PM's ASK with options

const START = (keyword: string) => new RegExp(`^\\s*\\**${keyword}\\**\\s*:\\s*\\**\\s*(.+?)\\s*$`, 'i');
const HEADER = /^\s*\**HEADER\**\s*:\s*(.+?)\s*$/i;
const MULTI = /^\s*\**MULTI\**\s*(?::\s*(yes|true|no|false))?\s*\.?\s*$/i;
const OPTION = /^\s*(?:[-*•]|\d+[.)])\s+(.+?)\s*$/;

/** "- label: description" (or " — "); the label alone when there is no separator. Bold around the label is dropped. */
function parseOption(text: string): { label: string; description: string } {
  const m = /^(.+?)(?::\s+|\s+[—–-]\s+)(.+)$/.exec(text);
  const clean = (s: string) => s.replace(/^\*\*(.+?)\*\*$/, '$1').trim();
  return m ? { label: clean(m[1]), description: m[2].trim() } : { label: clean(text), description: '' };
}

export interface ParsedQuestions { prose: string; questions: QuestionItem[] }

/** Finds the QUESTION blocks in a reply (the PM writes ASK instead). Each block is the question line, then optional
 *  "HEADER: …" and "MULTI" lines, then 2–4 "- label: description" lines; several blocks make one card. Everything
 *  outside the blocks is kept as the prose. A block that breaks the rules makes the whole reply plain text (null), and
 *  so does a reply without blocks. For the PM, an ASK without options is its free-text question: null too. */
export function parseQuestionBlocks(text: string, keyword: 'QUESTION' | 'ASK' = 'QUESTION'): ParsedQuestions | null {
  const start = START(keyword);
  const lines = text.split('\n');
  const prose: string[] = [];
  const questions: QuestionItem[] = [];
  let cur: QuestionItem | null = null;
  let multiSet = false;
  const close = () => {
    if (cur) questions.push(cur);
    cur = null;
    multiSet = false;
  };
  for (const line of lines) {
    let m: RegExpExecArray | null;
    if ((m = start.exec(line))) { close(); cur = { question: m[1], header: '', options: [], multiSelect: false }; continue; }
    if (cur) {
      if (!line.trim()) continue; // blank lines inside a block are fine
      if (!cur.options.length && !cur.header && (m = HEADER.exec(line))) { cur.header = m[1]; continue; }
      if (!cur.options.length && !multiSet && (m = MULTI.exec(line))) { cur.multiSelect = !/^(no|false)$/i.test(m[1] ?? ''); multiSet = true; continue; }
      if ((m = OPTION.exec(line))) { cur.options.push(parseOption(m[1])); continue; }
      close();
    }
    prose.push(line);
  }
  close();
  if (!questions.length || questions.length > MAX_QUESTIONS) return null;
  if (questions.some((q) => q.options.length < MIN_OPTIONS || q.options.length > MAX_OPTIONS || q.options.some((o) => !o.label))) return null;
  return { prose: prose.join('\n').replace(/\n{3,}/g, '\n\n').trim(), questions };
}

/** The message a reply's questions are stored as: kind 'ask', the prose as text, and the question block. */
export function questionMessage(parsed: ParsedQuestions, status: QuestionStatus, otherBlocks: MessageBlock[] = []): { kind: 'ask'; text: string; blocks: MessageBlock[] } {
  const block: QuestionBlock = { type: 'question', questions: parsed.questions, status, reply: null };
  return {
    kind: 'ask',
    text: questionMessageText(parsed.prose, block),
    blocks: [...otherBlocks, ...(parsed.prose ? [{ type: 'text' as const, text: parsed.prose }] : []), block],
  };
}

/** The prose of a question message: its text blocks. */
const proseOf = (m: Message) => m.blocks.filter((b): b is Extract<MessageBlock, { type: 'text' }> => b.type === 'text').map((b) => b.text).join('\n\n');

/** The message the user's answer is posted as when the agent isn't paused on the question (Codex, Minds, the PM, or a
 *  question left behind by a restart): the same lines the card shows. */
export function answerMessageText(questions: QuestionItem[], reply: QuestionReply): string {
  if ('decide' in reply) return `About your question${questions.length === 1 ? '' : 's'}: let the agent decide. ${DECIDE_TEXT}`;
  return [`My answer${questions.length === 1 ? '' : 's'}:`, ...answerLines(questions, reply).map((l) => `- ${l}`)].join('\n');
}

export class QuestionError extends Error {
  constructor(message: string, readonly status: 400 | 404 | 409) { super(message); }
}

/** Posts an agent's questions and holds a paused Claude turn until the user answers; answers the text-block kind too.
 *  A question lives in its message (see QuestionBlock); only the waiting turns' callbacks are kept here. */
export class QuestionBroker {
  private waiting = new Map<string, { conversationId: string; agentId: string; wake: (reply: QuestionReply | null) => void }>();

  constructor(private readonly deps: { db: Db; bus: EventBus }) {}

  /** Posts the questions as the agent's message and waits for the reply. Null when the turn is stopped first. */
  async ask(a: { conversationId: string; agentId: string; questions: QuestionItem[]; signal?: AbortSignal }): Promise<QuestionReply | null> {
    const { kind, text, blocks } = questionMessage({ prose: '', questions: a.questions }, 'waiting');
    const message = await this.deps.db.insertMessage({ conversationId: a.conversationId, sender: 'agent', agentId: a.agentId, kind, text, blocks });
    this.deps.bus.emit({ type: 'message.created', message });
    return new Promise((resolve) => {
      this.waiting.set(message.id, { conversationId: a.conversationId, agentId: a.agentId, wake: resolve });
      const cancel = () => { this.cancel(message.id).catch((err) => console.error('question:', err)); };
      if (a.signal?.aborted) cancel();
      else a.signal?.addEventListener('abort', cancel, { once: true });
    });
  }

  /** The user answered. `live` says the paused turn got it; otherwise the caller posts the answer as a message.
   *  A question from another laptop's turn counts as not live here. */
  async answer(messageId: string, reply: QuestionReply): Promise<{ message: Message; questions: QuestionItem[]; live: boolean }> {
    const cur = await this.deps.db.getMessage(messageId);
    const block = cur ? questionOf(cur) : null;
    if (!cur || !block) throw new QuestionError('not found', 404);
    if (block.status === 'answered' || block.status === 'cancelled') throw new QuestionError('already answered', 409);
    const bad = checkReply(block.questions, reply);
    if (bad) throw new QuestionError(bad, 400);
    const waiter = this.waiting.get(messageId);
    const message = await this.settle(cur, 'answered', reply);
    if (!message) throw new QuestionError('already answered', 409);
    this.waiting.delete(messageId);
    waiter?.wake(reply);
    return { message, questions: block.questions, live: !!waiter };
  }

  /** Stop: the questions the conversation's paused turns (or one agent's) wait on are cancelled with them. */
  async cancelAll(conversationId: string, agentId?: string): Promise<void> {
    for (const [id, w] of [...this.waiting]) {
      if (w.conversationId === conversationId && (!agentId || w.agentId === agentId)) await this.cancel(id);
    }
  }

  /** True while a turn in this process is paused on the question. */
  isLive(messageId: string): boolean {
    return this.waiting.has(messageId);
  }

  /** On boot: a question still waiting belongs to a turn that died with the previous process. It stays answerable;
   *  the answer is then sent as a message. Only this laptop's questions: the other one's may still be live there. */
  async orphanStale(): Promise<number> {
    const rows = await this.deps.db.sql.many<{ id: string }>(`SELECT id FROM messages WHERE kind = 'ask' AND origin_machine = $1
      AND blocks LIKE '%"type":"question"%' AND blocks LIKE '%"status":"waiting"%'`, [this.deps.db.machineId]);
    let n = 0;
    for (const { id } of rows) {
      const m = await this.deps.db.getMessage(id);
      if (m && questionOf(m)?.status === 'waiting' && await this.settle(m, 'orphaned', null)) n++;
    }
    return n;
  }

  private async cancel(messageId: string): Promise<void> {
    const w = this.waiting.get(messageId);
    this.waiting.delete(messageId);
    const cur = await this.deps.db.getMessage(messageId);
    if (cur && questionOf(cur)?.status === 'waiting') await this.settle(cur, 'cancelled', null);
    w?.wake(null);
  }

  /** Writes the new status (and reply) into the message, only if nobody changed it meanwhile. Null when someone did. */
  private async settle(cur: Message, status: QuestionStatus, reply: QuestionReply | null): Promise<Message | null> {
    const block = questionOf(cur)!;
    const next: QuestionBlock = { ...block, status, reply };
    const blocks = cur.blocks.map((b) => (b.type === 'question' ? next : b));
    const message = await this.deps.db.updateMessage(cur.id, { text: questionMessageText(proseOf(cur), next), blocks }, cur.blocks);
    if (message) this.deps.bus.emit({ type: 'message.updated', message });
    return message;
  }
}
