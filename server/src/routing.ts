import type { Agent, MessageKind } from 'shared';

/** One "@Name: task" line from the orchestrator. */
export interface Assignment { agent: Agent; task: string }

export interface ParsedReply {
  assignments: Assignment[];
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

function findMember(name: string, members: Agent[], self: Agent): Agent | null {
  const key = name.trim().toLowerCase();
  return members.find((a) => a.id !== self.id && (a.name.toLowerCase() === key || a.slug === key)) ?? null;
}

export function parseRoutingReply(text: string, members: Agent[], self: Agent): ParsedReply {
  const out: ParsedReply = { assignments: [], ask: null, say: null, done: false, other: [] };
  const join = (cur: string | null, add: string) => (cur ? `${cur}\n${add}` : add);
  for (const raw of text.split('\n')) {
    if (!raw.trim()) continue;
    let m: RegExpExecArray | null;
    if (DONE.test(raw)) { out.done = true; continue; }
    if ((m = ASK.exec(raw))) { out.ask = join(out.ask, m[1]); continue; }
    if ((m = SAY.exec(raw))) { out.say = join(out.say, m[1]); continue; }
    if ((m = ASSIGN.exec(raw))) {
      const agent = findMember(m[1], members, self);
      if (agent) {
        if (!out.assignments.some((a) => a.agent.id === agent.id)) out.assignments.push({ agent, task: m[2] });
        continue;
      }
    }
    out.other.push(raw);
  }
  return out;
}

/** How the reply is stored: routing lines verbatim, a quiet DONE not at all, anything else as a plain message. */
export function shapeReply(parsed: ParsedReply, text: string): { kind: MessageKind; text: string } | 'drop' {
  if (parsed.assignments.length) return { kind: 'routing', text: text.trim() };
  if (parsed.done && !parsed.ask && !parsed.say && !parsed.other.length) return 'drop';
  const lines = text.split('\n').filter((l) => !DONE.test(l)).map((l) => {
    const a = ASK.exec(l); if (a) return a[1];
    const s = SAY.exec(l); if (s) return s[1];
    return l;
  });
  return { kind: 'chat', text: lines.join('\n').trim() };
}

export const describeMember = (a: Agent): string => a.description.trim() || a.persona.split('\n').find((l) => l.trim())?.trim() || '(no description)';

/** The PM's prompt for one orchestrating turn: who it can assign, the reply format, then the new messages. */
export function buildOrchestratorPrompt(a: { title: string; members: Agent[]; self: Agent; userName: string; bundle: string }): string {
  const others = a.members.filter((m) => m.id !== a.self.id);
  return [
    `(You are the orchestrator of #${a.title}. Members you can assign:`,
    ...others.map((m) => `- ${m.name}: ${describeMember(m)}`),
    `Reply with one line per assignment, "@Name: what to do", in the order they should run.`,
    `Use "ASK: ..." to ask ${a.userName} a question, "SAY: ..." for a message everyone should read, or "DONE" if nothing needs doing. No other text.)`,
    ``,
    a.bundle,
  ].join('\n');
}
