// Plans an agent shows the user in Plan mode (stage 40), stored as a `plan` block on an 'ask' message.
import type { QuestionStatus } from './questions.ts';

/** After approval: file edits skip the agent's ask patterns ('auto', the default), or every edit asks ('ask'). */
export type EditsMode = 'auto' | 'ask';

/** Approve (with how edits are handled), or send it back with what to change. */
export type PlanReply = { approve: true; edits: EditsMode } | { approve: false; feedback: string };

/** The same states as a question: waiting (a Claude turn is paused on ExitPlanMode), open (a PLAN block in a reply),
 *  orphaned (the paused turn died with the server), cancelled (Stop), answered. */
export interface PlanBlock {
  type: 'plan';
  /** The plan, in markdown. */
  plan: string;
  status: QuestionStatus;
  reply: PlanReply | null;
}

/** The plan block of a message, if it has one. */
export function planOf(message: { blocks: ReadonlyArray<{ type: string }> }): PlanBlock | null {
  return (message.blocks.find((b) => b.type === 'plan') as PlanBlock | undefined) ?? null;
}

/** The answered line the card shows, and what the summaries read. */
export function planReplyText(reply: PlanReply): string {
  if (!reply.approve) return `Sent back: ${reply.feedback.trim()}`;
  return reply.edits === 'auto' ? 'Approved · auto-accept edits' : 'Approved · ask before edits';
}

/** A plan message's text: what the agent wrote around it, the plan, then the answer once there is one. */
export function planMessageText(prose: string, block: Pick<PlanBlock, 'plan' | 'reply'>): string {
  return [prose.trim(), `Plan:\n${block.plan.trim()}`, block.reply ? `Answer: ${planReplyText(block.reply)}` : ''].filter(Boolean).join('\n\n');
}

/** Checks a reply: an approval names its edits mode, and sending it back says what to change. Null when it is fine. */
export function checkPlanReply(reply: unknown): string | null {
  const r = reply as Partial<{ approve: unknown; edits: unknown; feedback: unknown }> | null;
  if (!r || typeof r.approve !== 'boolean') return 'approve is required';
  if (r.approve) return r.edits === 'auto' || r.edits === 'ask' ? null : "edits must be 'auto' or 'ask'";
  return typeof r.feedback === 'string' && r.feedback.trim() ? null : 'say what to change';
}

/** What the agent is told when the plan is sent back. */
export const keepPlanningText = (feedback: string): string =>
  `The user wants changes before approving the plan:\n${feedback.trim()}\n\nKeep planning: revise the plan, then present it again.`;

/** The message posted for an agent that isn't paused on its plan (a PLAN block, or a turn a restart ended). */
export function planAnswerMessageText(reply: PlanReply): string {
  return reply.approve ? 'Plan approved. Carry it out.' : `Keep planning. What I want changed:\n${reply.feedback.trim()}`;
}
