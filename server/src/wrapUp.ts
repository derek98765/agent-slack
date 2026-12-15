import { WRITE_TOOLS, type MessageBlock, type TaskOutcome } from 'shared';
import type { RunTurnResult } from './runner.ts';
import { finalText } from './taskOffers.ts';

/** Stage 57: the Manager wraps up after agents did work in a work channel. This file says what counts as work, what is
 *  left unfinished, and how the Manager is asked when it stayed silent; orchestrator.ts keeps the round. */

/** Why an agent's part of a round isn't done. `earlier`: left over from before the user's last message. */
export interface Unfinished { outcome: Exclude<TaskOutcome, 'done'>; why: string; earlier?: boolean }

export const STOPPED: Unfinished = { outcome: 'stopped', why: 'It was stopped before it finished.' };

/** The limit on chained agent replies stopped an agent before its turn (a second look another agent asked for, say). */
export const LIMIT_REACHED: Unfinished = { outcome: 'stopped', why: "The limit on agent replies was reached before this agent's turn, so what it was asked to do (a review, a fix) did not happen." };

/** Whether the Manager is told about it: failures, and what the reply limit cut off. A user's Stop has its own note in the chat. */
export const toldToManager = (part: Unfinished): boolean => part.outcome === 'failed' || part === LIMIT_REACHED;

/** A reviewer's report starts with PASS or FAIL (prompt.ts), sometimes after the name it is for. */
const FAILED_REVIEW = /^(?:@[^\s:,]+[\s:,]+)?\W*FAIL\b/;

/** What an agent's turn left undone: an error, Claude's API error written out as a reply, or a review that failed. Null
 *  when it finished. `result` is null when the turn threw; its error is in the channel's note. */
export function unfinishedPart(result: RunTurnResult | null): Unfinished | null {
  const error = !result ? 'It ended with an error.' : result.error ?? result.apiError;
  if (error) return { outcome: 'failed', why: error };
  return FAILED_REVIEW.test(finalText(result!)) ? { outcome: 'failed', why: 'The review did not pass.' } : null;
}

/** Whether a turn changed something: files edited, or a commit. Reading and answering is not work to wrap up. */
export function didWork(blocks: MessageBlock[]): boolean {
  return blocks.some((b) => {
    if (b.type === 'file_changes') return true;
    if (b.type !== 'tool_use') return false;
    if (b.name === 'Bash') return /\bgit\b.*\bcommit\b/.test(JSON.stringify(b.input ?? ''));
    return WRITE_TOOLS.includes(b.name);
  });
}

/** What the Manager is told about agents that didn't finish: the chat only shows an error, or nothing. '' when all did. */
export function unfinishedNote(parts: { name: string; part: Unfinished }[]): string {
  if (!parts.length) return '';
  return `(From the app, not finished: ${parts.map(({ name, part }) => `${name}: ${part.why.replace(/\s+/g, ' ').slice(0, 300)}`).join(' | ')} Don't report this as done.)`;
}

/** One rule for git names, in the Manager's instructions and in the wrap-up request. */
export const gitNamesRule = (userName: string): string => `Don't name branches, commits or hashes unless ${userName} brought them up`;

/** What a wrap-up says, in the Manager's instructions and when it is asked for one. */
export const wrapUpRule = (userName: string): string =>
  `what is done and what it means for ${userName}, then what isn't done and why, then what you need from ${userName}`;

/** Asks the Manager, once, for the wrap-up it left out. Nobody can be assigned in this turn. */
export function buildAskWrapUpPrompt(a: { title: string; userName: string; bundle: string; note: string }): string {
  return [
    `(From the app: the agents' work in #${a.title} is over and ${a.userName} hasn't heard how it went. Wrap it up now, like a`,
    `colleague: ${wrapUpRule(a.userName)}. Leave out a part that has nothing to say.`,
    `Use a few short "SAY: ..." lines, each shown as a message of its own, without file names or commands, or`,
    `"ASK: ..." if the work can't go on without an answer. ${gitNamesRule(a.userName)}. Don't assign work and don't reply DONE. No other text.)`,
    ...(a.note ? [a.note] : []),
    ...(a.bundle ? ['', a.bundle] : []),
  ].join('\n');
}
