import { knownEquipped } from './minds.ts';
import { MAX_FIX_ROUNDS, type Agent, type MessageKind } from 'shared';
import { parseQuestionBlocks, type ParsedQuestions } from './questions.ts';
import { pickBy } from './prompt.ts';
import { gitNamesRule, wrapUpRule } from './wrapUp.ts';

/** One "@Name: task" line from the orchestrator. */
export interface Assignment { agent: Agent; task: string }

export interface ParsedReply {
  assignments: Assignment[];   // every assignment, in order (flat view of `steps`)
  steps: Assignment[][];       // groups separated by THEN lines: each group runs together, groups run in order
  ask: string | null;   // "ASK: ..." lines, joined
  say: string | null;   // "SAY: ..." lines, joined
  done: boolean;        // a bare "DONE" line was present
  other: string[];      // anything else, kept verbatim (a misspelled name, a preamble, prose)
}

// Lenient: tolerates list bullets, numbering and bold around the "@Name:" part.
const ASSIGN = /^\s*(?:[-*•]|\d+[.)])?\s*\**@([^:*]+?)\**\s*:\**\s*(.+?)\s*$/;
const ASK = /^\s*\**ASK\**:\s*(.+?)\s*$/i;
const SAY = /^\s*\**SAY\**:\s*(.+?)\s*$/i;
const DONE = /^\s*\**DONE\**\.?\s*$/i;
export const THEN = /^\s*(?:[-*•]|\d+[.)])?\s*\**THEN\**[.:]?\s*$/i;

function findMember(name: string, members: Agent[], self: Agent): Agent | null {
  const key = name.trim().toLowerCase();
  return members.find((a) => a.id !== self.id && (a.name.toLowerCase() === key || a.slug === key)) ?? null;
}

export function parseRoutingReply(text: string, members: Agent[], self: Agent): ParsedReply {
  const out: ParsedReply = { assignments: [], steps: [], ask: null, say: null, done: false, other: [] };
  const join = (cur: string | null, add: string) => (cur ? `${cur}\n\n${add}` : add);
  let group: Assignment[] = [];
  for (const raw of text.split('\n')) {
    if (!raw.trim()) continue;
    let m: RegExpExecArray | null;
    if (DONE.test(raw)) { out.done = true; continue; }
    if (THEN.test(raw)) { if (group.length) { out.steps.push(group); group = []; } continue; }
    if ((m = ASK.exec(raw))) { out.ask = join(out.ask, m[1]); continue; }
    if ((m = SAY.exec(raw))) { out.say = join(out.say, m[1]); continue; }
    if ((m = ASSIGN.exec(raw))) {
      const agent = findMember(m[1], members, self);
      if (agent) {
        // The same agent may appear again in a later step (e.g. "retest"), but only once per step.
        if (!group.some((a) => a.agent.id === agent.id)) { out.assignments.push({ agent, task: m[2] }); group.push({ agent, task: m[2] }); }
        continue;
      }
    }
    out.other.push(raw);
  }
  if (group.length) out.steps.push(group);
  return out;
}

/** How the reply is stored: routing lines verbatim, a quiet DONE not at all, a question for the user as an 'ask'
 *  (with `questions` when its ASK lists options), anything else as a plain message. */
export function shapeReply(parsed: ParsedReply, text: string): { kind: MessageKind; text: string; questions?: ParsedQuestions } | 'drop' {
  if (parsed.assignments.length) return { kind: 'routing', text: text.trim() };
  if (parsed.done && !parsed.ask && !parsed.say && !parsed.other.length) return 'drop';
  // Each SAY or ASK line is a paragraph of its own, which the chat shows as a separate short message (stage 57).
  const kept = text.split('\n').filter((l) => !DONE.test(l) && !THEN.test(l))
    .flatMap((l, i, all) => (i > 0 && all[i - 1].trim() && (SAY.test(l) || ASK.test(l)) ? ['', l] : [l]));
  // "ASK: …" followed by "- option" lines is a question card; an ASK without options stays the free-text question.
  const withOptions = parsed.ask ? parseQuestionBlocks(kept.map((l) => SAY.exec(l)?.[1] ?? l).join('\n'), 'ASK') : null;
  if (withOptions) return { kind: 'ask', text: withOptions.prose, questions: withOptions };
  const lines = kept.map((l) => (ASK.exec(l) ?? SAY.exec(l))?.[1] ?? l);
  return { kind: parsed.ask ? 'ask' : 'chat', text: lines.join('\n').trim() };
}

export const describeMember = (a: Agent): string => {
  const base = a.description.trim() || a.persona.split('\n').find((l) => l.trim())?.trim() || '(no description)';
  if (a.engine !== 'minds') return base;
  const tools = a.mindId ? knownEquipped(a.mindId).slice(0, 8) : [];
  return `${base} [A Mind on HelloMinds: can discuss, advise, research and write text, but can't touch the code or files, so`
    + ` don't give it coding tasks.${tools.length ? ` Its skills and apps: ${tools.join(', ')}.` : ''}]`;
};

/** How a task is built and reviewed (stage 41). In every one of the admin's prompts there, so it holds after a summary too. */
const reviewLoop = (userName: string): string[] => [
  `When the work changes code or screens and an agent here reviews or tests: assign the builder, THEN the reviewer. If the`,
  `review fails, give the same builder only the listed issues, THEN the same reviewer, saying which fix round it is.`,
  `At most ${MAX_FIX_ROUNDS} fix rounds after the first build: if it still fails, stop and SAY what is still wrong. When it passes, SAY so, with`,
  `anything the reviewer could not check, and that the work is ready for ${userName} to push. Agents commit; they never push.`,
];

/** Ways to say who is doing what, each with its own shape (stage 57). A model copies the one it sees, so each turn shows
 *  another two: one agent on it, and two, so neither is suggested. The names are nobody's. */
const ONE_AGENT = [
  "Good idea. I've asked Leo to sort out the checkout first.", "That page is Mia's, so it's with her now.",
  "Let's start with the sign-up form, which Leo is taking.", 'Happy to. Mia starts with the menu.',
];
const TWO_AGENTS = [
  "This is one for Mia. Leo has a look once it's in.", 'Two people on this: Leo writes the text while Mia builds the page.',
  'First Mia builds it, then Leo tries it out on a phone.',
];
const examplesFor = (seed: string): string => `"SAY: ${pickBy(seed, ONE_AGENT)}" or "SAY: ${pickBy(`${seed}+`, TWO_AGENTS)}"`;

/** The PM's prompt for one orchestrating turn: who it can assign, the reply format, then the new messages. */
export function buildOrchestratorPrompt(a: { title: string; members: Agent[]; self: Agent; userName: string; bundle: string; anyAgent?: boolean; staffedTask?: boolean;
  /** It ends with a wrap-up for the user (stage 57); not in a lane run, which has its own report. */ wrapsUp?: boolean;
  /** What the app knows isn't finished (wrapUp.ts). */ note?: string;
  /** It may end with a TASK block (stage 52): a planning channel. */ suggestsTask?: boolean }): string {
  const others = a.members.filter((m) => m.id !== a.self.id);
  return [
    a.anyAgent
      ? `(You are the orchestrator of #${a.title}. Agents you can assign (anyone you assign joins this channel; pick only the ones the work needs):`
      : `(You are the orchestrator of #${a.title}. Members you can assign:`,
    ...others.map((m) => `- ${m.name}: ${describeMember(m)}`),
    `Reply with one line per assignment, "@Name: what to do". Assignments in one block run AT THE SAME TIME.`,
    `Put a line with just "THEN" between blocks only when an agent needs another's result, not when ${a.userName} wants them together.`,
    `When ${a.userName} wants the same thing from several agents, give each the identical task text.`,
    `"[System]: Name was stopped." means ${a.userName} stopped that agent on purpose: don't assign it again unless ${a.userName} asks; carry on with the rest, or say what is left.`,
    ...(a.anyAgent || a.staffedTask ? reviewLoop(a.userName) : []),
    `Use "ASK: ..." to ask ${a.userName} a question, "SAY: ..." for a message to ${a.userName}, or "DONE" if nothing needs doing. No other text${a.suggestsTask ? ', except a TASK block at the end' : ''}.`,
    `Before the assignments, tell ${a.userName} in one or two SAY lines who is doing what. Open differently each time, not with a name or the request again, like ${examplesFor(a.title + a.bundle)} (made-up names).`,
    `SAY and ASK lines sound like a colleague: full sentences, no file names or commands. ${gitNamesRule(a.userName)}. Each SAY line is a message of its own, one or two sentences. The assignments stay precise.`,
    ...(a.wrapsUp ? [`When agents have done work and nothing is left to assign, don't reply DONE: wrap up in two to four SAY lines, as plain as the others: ${wrapUpRule(a.userName)}. Never call failed, stopped or unchecked work done. ASK only if the work can't go on without the answer. When an agent only answered a question, reply just DONE.`] : []),
    `To offer choices, put 2 to 4 lines "- label: what it means" right under the ASK line, your pick first with "(Recommended)"`,
    `at the end of its label; ${a.userName} answers on a card. Ask only when the choice really matters.)`,
    ...(a.note ? [a.note] : []),
    ``,
    a.bundle,
  ].join('\n');
}

/** "PASS": a speaker in a discussion with nothing to add. The reply isn't shown. */
const PASS = /^\s*\**PASS\**\.?\s*$/i;
export const isPass = (text: string): boolean => PASS.test(text);

/** Appended to a speaker's catch-up in Discuss mode: how to take part, and who speaks after it. */
export function buildDiscussNote(a: { title: string; round: number; rounds: number; next: string[]; userName: string }): string {
  return [
    `(This is a discussion in #${a.title}, round ${a.round} of ${a.rounds}. It is your turn to speak${a.next.length ? `; after you: ${a.next.join(', ')}` : ''}.`,
    `Respond to what the others said: agree or push back, with your reasons, and add something new. Don't repeat points`,
    `already made, and keep it short. Everyone gets a turn, so you don't need to @mention an agent to get its reply.`,
    `If you have nothing to add, reply with just PASS.)`,
  ].join('\n');
}

/** The PM's turn before a discussion in a task channel where no agent has joined yet: it picks who takes part. */
export function buildPickSpeakersPrompt(a: { title: string; members: Agent[]; self: Agent; userName: string; bundle: string }): string {
  const others = a.members.filter((m) => m.id !== a.self.id);
  return [
    `(You are the orchestrator of #${a.title}, which is in Discuss mode: ${a.userName} wants the agents to discuss the message below,`,
    `taking turns. Pick the agents who should take part (anyone you pick joins this channel; pick only the ones the topic needs):`,
    ...others.map((m) => `- ${m.name}: ${describeMember(m)}`),
    `Reply with one line per agent, "@Name: what they bring", in the order they should speak.`,
    `Or use "ASK: ..." if you need to ask ${a.userName} something first. No other text.)`,
    ``,
    a.bundle,
  ].join('\n');
}

/** The PM's one turn after a discussion's last round. */
export function buildWrapUpPrompt(a: { title: string; userName: string; bundle: string }): string {
  return [
    `(You are the orchestrator of #${a.title}. The agents have finished discussing. Sum it up for ${a.userName}: where they`,
    `agree, where they differ, and your recommendation. Sound like a colleague: a few short "SAY: ..." lines, each shown as a`,
    `message of its own, or "ASK: ..." if ${a.userName} needs to decide something. Don't assign work. No other text.)`,
    ``,
    a.bundle,
  ].join('\n');
}
