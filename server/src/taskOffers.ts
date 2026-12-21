import { canWrite, taskOfferOf, taskOfferText, taskReportOf, type Agent, type Message, type MessageBlock, type TaskOption, type TaskOfferBlock, type TaskOfferStatus } from 'shared';
import type { Db } from './db.ts';
import { enginesInfo } from './engines.ts';
import type { EventBus } from './events.ts';
import { findTemplate, resolveStaff, rosterable, skillsNow, type SkillContext } from './teamSkills.ts';

/** Stage 52: an agent suggests a task by ending its reply with "TASK: <title>" and a brief. This file reads
 *  that block and tells the agent later what became of it; chatTasks.ts starts the task and reports back. */

// Capitals only: "Task: …" is an ordinary way to start a line.
const TASK_START = /^\s*(?:#+\s*)?\**TASK\**\s*:\s*\**\s*(\S.*?)\s*\**\s*$/;
const FENCE = /^\s*(?:```|~~~)/;
const MAX_TITLE = 80;

const MAX_OPTIONS = 3;
const KEYED_LINE = /^\s*\**(OPTION|PICK)\**\s*:\s*\**\s*(.*?)\s*\**\s*$/;

/** An OPTION line as written: agent names, not yet matched to agents. */
export interface RawOption { label: string; names: string[]; reason?: string }

export interface ParsedTask { prose: string; title: string; brief: string; options: RawOption[]; pick: 'here' | 'channel' | null }

const blank = (lines: string[]) => lines.every((l) => !l.trim());

/** The Manager writes "SAY: …" lines in a channel: each is a short message of its own, without the keyword. */
export const spoken = (text: string): string => text.replace(/^[ \t]*\**(?:SAY|ASK|QUEUE)\**:\**[ \t]*/gm, '\n').replace(/\n{3,}/g, '\n\n').trim();

/** Takes the OPTION and PICK lines out of a brief (not those in a code block). */
function takeChoices(brief: string): { brief: string; options: RawOption[]; pick: 'here' | 'channel' | null } {
  const options: RawOption[] = [];
  let pick: 'here' | 'channel' | null = null;
  let fenced = false;
  const kept = brief.split('\n').filter((line) => {
    if (FENCE.test(line)) { fenced = !fenced; return true; }
    const m = fenced ? null : KEYED_LINE.exec(line);
    if (!m) return true;
    if (m[1] === 'PICK') {
      const v = m[2].toLowerCase();
      if (v === 'here' || v === 'channel') pick = v;
      return false;
    }
    const [label = '', who = '', ...why] = m[2].split('|').map((s) => s.trim());
    const names = who.split(',').map((n) => n.trim()).filter(Boolean);
    const reason = why.join(' | ');
    if (label && names.length && options.length < MAX_OPTIONS) options.push({ label, names, ...(reason ? { reason } : {}) });
    return false;
  });
  return { brief: kept.join('\n').trim(), options, pick };
}

/** A reply's suggested task: the title on its "TASK:" line and everything under it as the brief. What comes before is
 *  the prose. Null without a TASK line, a title or a brief. A TASK line inside a code block is an example, unless the
 *  code block holds the whole suggestion and ends the reply (some models wrap it). */
export function parseTaskBlock(text: string): ParsedTask | null {
  const lines = text.split('\n');
  let fence = -1; // the line an open code block started on
  for (let i = 0; i < lines.length; i++) {
    if (FENCE.test(lines[i])) { fence = fence < 0 ? i : -1; continue; }
    const m = TASK_START.exec(lines[i]);
    if (!m) continue;
    let end = lines.length;
    if (fence >= 0) {
      while (end > i && !FENCE.test(lines[end - 1])) end--;
      end -= 1;
      if (end <= i || !blank(lines.slice(fence + 1, i)) || !blank(lines.slice(end + 1))) continue;
    }
    const { brief, options, pick } = takeChoices(lines.slice(i + 1, end).join('\n'));
    if (!brief) return null;
    const title = m[1].length > MAX_TITLE ? `${m[1].slice(0, MAX_TITLE - 1).trimEnd()}…` : m[1];
    return { prose: spoken(lines.slice(0, fence >= 0 ? fence : i).join('\n')), title, brief, options, pick };
  }
  return null;
}

/** The message a reply that suggests a task is stored as: its own blocks, with the TASK block taken out of the text and
 *  the card's block at the end. Null when the reply suggests none. `sourceMessageId`: see TaskOfferBlock. `extras`: the
 *  card's options and pick, once the names are matched to agents. */
export function taskOfferMessage(blocks: MessageBlock[], text: string, sourceMessageId?: string, extras?: (p: ParsedTask) => Pick<TaskOfferBlock, 'options' | 'pick'>): { text: string; blocks: MessageBlock[] } | null {
  const whole = parseTaskBlock(text);
  let at = -1;
  blocks.forEach((b, i) => { if (b.type === 'text' && parseTaskBlock(b.text)) at = i; });
  const own = blocks[at];
  const parsed = own?.type === 'text' ? parseTaskBlock(own.text) : whole;
  if (!parsed) return null;
  const offer: TaskOfferBlock = { type: 'task_offer', title: parsed.title, brief: parsed.brief, status: 'open', ...(sourceMessageId ? { sourceMessageId } : {}), ...extras?.(parsed) };
  const prose = (b: MessageBlock | null): MessageBlock[] => (parsed.prose ? [{ ...b, type: 'text', text: parsed.prose }] : []);
  const rest = own
    ? blocks.flatMap((b, i) => (i === at ? prose(b) : [b]))
    : [...blocks.filter((b) => b.type !== 'text'), ...prose(null)]; // the title and the brief came in separate blocks
  return { text: taskOfferText(whole?.prose ?? parsed.prose, offer), blocks: [...rest, offer] };
}

/** Writes what became of a suggested task into its message. Null when it was already decided (or the message is gone). */
export async function settleTaskOffer(db: Db, bus: EventBus, messageId: string, patch: Partial<TaskOfferBlock> & Pick<TaskOfferBlock, 'status'>, from: TaskOfferStatus[] = ['open']): Promise<Message | null> {
  const cur = await db.getMessage(messageId);
  const offer = cur && taskOfferOf(cur);
  if (!offer || !from.includes(offer.status)) return null;
  const next: TaskOfferBlock = { ...offer, ...patch, decidedAt: new Date().toISOString() };
  const prose = cur.blocks.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n\n');
  const message = await db.updateMessage(cur.id, { text: taskOfferText(prose, next), blocks: cur.blocks.map((b) => (b.type === 'task_offer' ? next : b)) }, cur.blocks);
  if (message) bus.emit({ type: 'message.updated', message });
  return message;
}

/** The choice the app adds when every option of the Manager's needs someone new. */
export const CURRENT_TEAM = { label: 'Your current team', agentIds: [], reason: 'No new agent. The Manager picks from the agents you have.' } satisfies TaskOption;

/** The Manager's options as agents: names or slugs matched, anyone who can't take part dropped, an option left empty (or
 *  with one agent who can't write) dropped, and so is one whose expert can't be added. "new:<template>" is someone the
 *  user agrees to add by starting it, so there is always one choice that adds nobody. */
export function resolveOptions(agents: Agent[], raw: RawOption[], ctx: SkillContext = { engines: enginesInfo }): TaskOption[] {
  const out: TaskOption[] = [];
  for (const o of raw) {
    const staff = resolveStaff(agents, o.names, ctx);
    if (!staff) continue;
    const { agentIds, adds } = staff;
    const fresh = adds.filter((a) => !a.agentId);
    if (!agentIds.length && !fresh.length) continue;
    if (agentIds.length + fresh.length === 1) {
      const only = fresh.length ? findTemplate(fresh[0].templateId)! : agents.find((x) => x.id === agentIds[0])!;
      if (!canWrite(only)) continue;
    }
    const skills = skillsNow(agents, agentIds, ctx.home);
    out.push({ label: o.label, agentIds, ...(o.reason ? { reason: o.reason } : {}), ...(adds.length ? { adds } : {}), ...(skills ? { skills } : {}) });
  }
  if (out.length && out.every((o) => o.adds)) out.splice(MAX_OPTIONS - 1, 1, CURRENT_TEAM);
  return out;
}

/** Null when the roster still holds under the same rules, else the text to refuse with. `joining`: how many new agents
 *  would work beside them. */
export function rosterProblem(agents: Agent[], agentIds: string[], joining = 0): string | null {
  const found = agentIds.map((id) => ({ id, a: agents.find((x) => x.id === id) }));
  const bad = found.find(({ a }) => !a || !rosterable(a)) ?? (agentIds.length + joining === 1 && found[0] && !canWrite(found[0].a!) ? found[0] : undefined);
  return bad ? `${bad.a?.name ?? 'An agent'} is no longer available. Ask the Manager for another option.` : null;
}

/** The same task suggested again (after "also do X", say): only the newest card can be started. */
export async function replaceOlderOffers(db: Db, bus: EventBus, newest: Message): Promise<void> {
  const title = taskOfferOf(newest)?.title.toLowerCase();
  const rows = await db.sql.many<{ id: string }>(`SELECT id FROM messages WHERE conversation_id = $1 AND id <> $2
    AND blocks LIKE '%"type":"task_offer"%' AND (blocks LIKE '%"status":"open"%' OR blocks LIKE '%"status":"chatting"%')`, [newest.conversationId, newest.id]);
  for (const { id } of rows) {
    const m = await db.getMessage(id);
    if (m && taskOfferOf(m)?.title.toLowerCase() === title) await settleTaskOffer(db, bus, id, { status: 'replaced' }, ['open', 'chatting']);
  }
}

/** What happened to the tasks suggested in a DM since the agent's session last read it, for a session that is resumed:
 *  it only gets the user's new message otherwise. `lastSeenId`: the last message that session saw. Empty when nothing. */
export function taskNews(messages: Message[], lastSeenId: string | null): string {
  const seen = messages.find((m) => m.id === lastSeenId);
  if (!seen && lastSeenId) return '';
  // A session that only answered beside the agents (beside.ts) has read nothing yet.
  const since = seen ? Date.parse(seen.createdAt) : 0;
  const reports = messages.filter((m) => Date.parse(m.createdAt) > since).flatMap((m) => taskReportOf(m) ?? []);
  const decided = messages.flatMap((m) => taskOfferOf(m) ?? []).filter((o) => o.decidedAt && Date.parse(o.decidedAt) >= since);
  const started = decided.filter((o) => o.status === 'started' && !reports.some((r) => r.conversationId === o.conversationId));
  return [
    ...started.map((o) => `- "${o.title}" was started and runs in its own channel, #${o.channel}.`),
    ...decided.filter((o) => o.status === 'todo').map((o) => `- "${o.title}" was added to the project's TODO.md, to be built later.`),
    ...decided.filter((o) => o.status === 'chatting').map((o) => `- "${o.title}": the user wants to keep talking about it before choosing. Once they seem ready, suggest it again with the same title.`),
    ...reports.map((r) => `- "${r.title}" ${r.outcome === 'done' ? 'finished' : r.outcome === 'failed' ? 'failed' : 'was stopped'} in #${r.channel}: ${r.result.replace(/\s+/g, ' ')}`),
  ].join('\n');
}

const MAX_RESULT = 500;

/** An agent's final words in a reply: the text after its last tool call, else the whole text. */
export function finalText(m: Pick<Message, 'text' | 'blocks'>): string {
  const lastCall = m.blocks.reduce((at, b, i) => (b.type === 'tool_use' || b.type === 'tool_result' ? i : at), -1);
  return m.blocks.slice(lastCall + 1).flatMap((b) => (b.type === 'text' ? [b.text.trim()] : [])).filter(Boolean).join('\n\n') || m.text.trim();
}

/** A result short enough for the chat it is posted in: whole lines up to about 500 characters. The channel has the rest. */
export function shortResult(text: string, userName: string): string {
  // "@Derek The page is done": the greeting is for the channel.
  const body = text.trim().replace(new RegExp(`^@${userName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\s,:]+(.)`, 'i'), (_m, first: string) => first.toUpperCase());
  if (body.length <= MAX_RESULT) return body;
  const lines: string[] = [];
  let size = 0;
  for (const line of body.split('\n')) {
    if (size + line.length > MAX_RESULT) break;
    lines.push(line);
    size += line.length + 1;
  }
  // One long first line: cut at a word.
  if (!lines.some((l) => l.trim())) return `${body.slice(0, MAX_RESULT).replace(/\s+\S*$/, '')}…`;
  // Never end inside a code block, which would swallow what follows it.
  const fences = lines.flatMap((l, i) => (FENCE.test(l) ? [i] : []));
  if (fences.length % 2) lines.length = fences.at(-1)!;
  return `${lines.join('\n').trimEnd()}\n\n…`;
}
