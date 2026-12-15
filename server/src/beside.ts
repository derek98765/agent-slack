import type { Agent } from 'shared';
import { TASK_BLOCK } from './prompt.ts';
import { parseRoutingReply, THEN } from './routing.ts';
import { parseTaskBlock, spoken } from './taskOffers.ts';

/** Stage 52: the Manager answers a new message in a work channel right away, beside the agents still working. That turn
 *  only talks: it queues the request, suggests it as a task of its own, or answers it. This file holds its prompt, how its
 *  reply is read and what its follow-up is told about the queue; orchestrator.ts keeps the queue itself. */

/** queued: done after the current work. offered: the reply ends with a Start as new task card. answered: nothing to do. */
export type BesideOutcome = 'queued' | 'offered' | 'answered';

export function buildBesidePrompt(a: { title: string; userName: string; working: string[]; task: string; earlier: string; message: string }): string {
  return [
    `(You are the orchestrator of #${a.title}. ${a.working.join(' and ')} ${a.working.length === 1 ? 'is' : 'are'} still working, and ${a.userName} just sent the message at the end. Answer it now, in short.`,
    `This reply only talks: it starts, stops and assigns nobody, and you have no tools for it.`,
    ...(a.task ? [`What this channel is for: ${a.task}`] : []),
    `Reply in exactly one of these three ways:`,
    `1. It is part of this channel's work (a fix, a change, an addition or a follow-up to it, an answer the agents need), or you're not sure: one or two lines "QUEUE: ..." telling ${a.userName} that it's part of this work, that you've queued it and will get on it once the current step is done. The app brings it back to you then.`,
    `2. It asks for other project work that has nothing to do with this channel's work: two short friendly lines "SAY: ..." saying it's better as a task of its own, then end with this block:`,
    TASK_BLOCK,
    `The app shows it as a card: ${a.userName} starts it as a new task or queues it here. Keep the word TASK in capitals and in English.`,
    `3. A question or a remark you can answer yourself, with nothing to build: one or two lines "SAY: ...". If only the agents' work can answer it, use QUEUE.`,
    `Sound like a colleague, in your own words: full sentences, no file names, branches or commands outside a brief. Never say something is started or done that isn't.)`,
    ...(a.earlier ? ['', '(Before it:)', a.earlier] : []),
    '',
    `[${a.userName}]: ${a.message}`,
  ].join('\n');
}

/** What the reply decided, and how it reads in the chat ('' for a suggested task, which the turn turns into its card).
 *  Anything unclear counts as queued, so no request is lost. Null for a bare DONE: the follow-up reads the message. */
export function parseBeside(text: string, members: Agent[], self: Agent): { outcome: BesideOutcome; text: string } | null {
  if (parseTaskBlock(text)) return { outcome: 'offered', text: '' };
  let assigned = false;
  const said = spoken(text.split('\n').filter((line) => {
    const parsed = parseRoutingReply(line, members, self);
    if (parsed.assignments.length) assigned = true; // it starts nobody, so the chat doesn't show it
    return !parsed.done && !parsed.assignments.length && !THEN.test(line);
  }).join('\n'));
  if (!said && !assigned) return null;
  const answered = !assigned && /^\s*\**SAY\**:/m.test(text) && !/^\s*\**QUEUE\**:/m.test(text);
  return { outcome: answered ? 'answered' : 'queued', text: said || "Got it. I've queued this and will get on it once the current step is done." };
}

/** A queued request, in the Manager's next turns. `handed`: it assigned something since, hopefully this. */
export const queuedNote = (userName: string, text: string, handed: boolean): string => (handed
  ? `(From the app: ${userName} also asked for this while the agents worked: "${text}" If it isn't done yet, assign it now. Your one wrap-up covers the earlier work and this.)`
  : `(From the app: while the agents worked, ${userName} asked for this and was told it is queued: "${text}" It is its turn now: assign it, before any wrap-up. You wrap up once it is done too.)`);

const STOPPED_BEFORE = 'Stopped before it was started: ';
/** Posted when the user stops everything while requests are queued. The Manager reads it too (buildCatchUp). */
export const droppedNote = (texts: string[]): string =>
  `${STOPPED_BEFORE}${texts.map((t) => `“${t.length > 120 ? `${t.slice(0, 119).trimEnd()}…` : t}”`).join(', ')}. Send it again if you still want it.`;
export const isDroppedNote = (text: string): boolean => text.startsWith(STOPPED_BEFORE);

/** Put before the messages an agent reads when the user @mentions it in a work channel, which skips the Manager. */
export const channelTaskRule = (userName: string): string => [
  `(From the app, before you act: is ${userName}'s latest message a question, or part of this channel's work (a fix, a change, an addition or a follow-up to it), or has this channel had no work yet? Then just do it here. When unsure, do it.`,
  `Only when it asks for other project work, in several steps, that has nothing to do with the work here: don't start it. Say in two or three friendly sentences that it's better as a task of its own, then end your reply with this block and stop:`,
  TASK_BLOCK,
  `The app shows it as a card, and nothing starts until ${userName} says so. Keep the word TASK in capitals and in English.)`,
].join('\n');
