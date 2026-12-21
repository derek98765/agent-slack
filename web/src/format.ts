import type { Message, MessageBlock, MessageKind, Reaction, Sender } from 'shared';
import { liveSegments, messageStarts, splitParagraphs } from './segments.ts';
import type { LiveTurn } from './store.ts';

export interface GroupItem {
  id: string; kind: MessageKind; text: string; blocks: MessageBlock[]; createdAt: string; costUsd: number | null; liveText?: string;
  reaction?: Reaction | null;
  /** A later piece of a reply split around the user's message (groupMessages): the message's own id, for its actions. */
  messageId?: string;
  /** A later piece: text before its first tool call is thinking aloud too, not the reply's opening line. */
  cont?: boolean;
  /** More pieces of the same reply follow: what shows once, at its end (the reaction), waits for the last one. */
  more?: boolean;
}

type ToolUse = Extract<MessageBlock, { type: 'tool_use' }>;
type ToolResult = Extract<MessageBlock, { type: 'tool_result' }>;

export interface ToolCall { use: ToolUse; result?: ToolResult }

/** In an expanded tools row: a call, or thinking aloud the agent wrote between calls (folded, stage 38). */
export type ToolStep = { kind: 'call'; call: ToolCall } | { kind: 'text'; text: string };

/** One rendered row of a message: a paragraph, a progress update, or a run of tool calls (shown collapsed as one row;
 *  `steps` is the calls and the folded text between them, in order). A paragraph reads as a short message of its own,
 *  unless it is `joined` to the one above (messageStarts). */
export type Part =
  | { kind: 'text'; key: string; text: string; joined?: boolean }
  | { kind: 'update'; key: string; update: 'plan' | 'done'; text: string; joined?: boolean }
  | { kind: 'tools'; key: string; calls: ToolCall[]; steps: ToolStep[] };

/** What an agent says in its own words: text, and its first reply to a request when it came through post_update. */
export const isSpoken = (part: Part | undefined): part is Extract<Part, { kind: 'text' | 'update' }> =>
  part?.kind === 'text' || (part?.kind === 'update' && part.update === 'plan');

/** Marks the paragraphs that belong to the message above them, in each stretch of spoken text. The messages are counted
 *  over the whole reply: in a channel the tool calls between two stretches don't show, so they read as one. */
function joinParagraphs(parts: Part[]): void {
  let run: Extract<Part, { kind: 'text' | 'update' }>[] = [];
  let used = 0;
  const settle = () => {
    messageStarts(run.map((p) => p.text), used).forEach((starts, i) => { if (starts) used += 1; else run[i].joined = true; });
    run = [];
  };
  for (const part of parts) { if (isSpoken(part)) run.push(part); else settle(); }
  settle();
}

/** A message's rows in order: update blocks, text split into paragraph bubbles, and tool calls grouped between them.
 *  In a turn with tool calls, only the text before the first call (the confirmation) and after the last one (the summary)
 *  shows; text between calls is the agent thinking aloud and folds into the tools row next to it. A turn with no tool
 *  calls shows all its text. While a turn is live, `liveText` (still streaming) adds only its finished bubbles.
 *  `keepLead` false (a later piece of a split reply): text before the first call folds too. */
export function messageParts(allBlocks: MessageBlock[], liveText?: string, keepLead = true): Part[] {
  // The app's own tools (mcp__app__…) are housekeeping: never shown in the chat, not even as a tools row.
  const blocks = allBlocks.filter((b) => !(b.type === 'tool_use' && isAppTool(b.name)));
  const results = new Map(blocks.filter((b): b is ToolResult => b.type === 'tool_result').map((b) => [b.toolUseId, b]));
  const callAt = blocks.flatMap((b, i) => (b.type === 'tool_use' ? [i] : []));
  const firstCall = callAt[0] ?? -1;
  const lastCall = callAt.at(-1) ?? -1;
  const parts: Part[] = [];
  let folded: ToolStep[] = []; // waits for the next call's row (an update may sit between it and the previous row)
  blocks.forEach((b, i) => {
    if (b.type === 'text') {
      if (firstCall >= 0 && (keepLead ? i > firstCall : true) && i < lastCall) { if (b.text.trim()) folded.push({ kind: 'text', text: b.text.trim() }); return; }
      splitParagraphs(b.text).forEach((text, j) => parts.push({ kind: 'text', key: `${i}.${j}`, text }));
    } else if (b.type === 'update') {
      if (b.kind === 'done') parts.push({ kind: 'update', key: `${i}`, update: 'done', text: b.text });
      else splitParagraphs(b.text).forEach((text, j) => parts.push({ kind: 'update', key: `${i}.${j}`, update: 'plan', text }));
    } else if (b.type === 'tool_use') {
      const call = { use: b, result: results.get(b.id) };
      const steps: ToolStep[] = [...folded, { kind: 'call', call }];
      folded = [];
      const prev = parts.at(-1);
      if (prev?.kind === 'tools') { prev.calls.push(call); prev.steps.push(...steps); }
      else parts.push({ kind: 'tools', key: `${i}`, calls: [call], steps });
    }
  });
  if (liveText) liveSegments(liveText).forEach((text, j) => parts.push({ kind: 'text', key: `live.${j}`, text }));
  joinParagraphs(parts);
  return parts;
}

const IMAGE_PATH = /(?:\/|\.{0,2}\/)?[\w@%+=:,.~-]+(?:\/[\w@%+=:,.~-]+)*\.(?:png|jpe?g|gif|webp)(?![\w/])/gi;

/** Image files an agent's message points at: any path ending in an image extension in its text, tool inputs and tool
 *  results. Relative paths are resolved against the agent's working folder. Order of appearance, no repeats. */
export function imagePaths(blocks: MessageBlock[], cwd: string | null): string[] {
  const found = new Set<string>();
  const scan = (s: string) => {
    for (const m of s.matchAll(IMAGE_PATH)) {
      const p = m[0];
      if (p.startsWith('/')) found.add(p);
      else if (cwd) found.add(`${cwd.replace(/\/$/, '')}/${p.replace(/^\.\//, '')}`);
    }
  };
  for (const b of blocks) {
    if (b.type === 'text') scan(b.text);
    else if (b.type === 'tool_use') scan(typeof b.input === 'string' ? b.input : JSON.stringify(b.input ?? ''));
    else if (b.type === 'tool_result') {
      scan(b.content);
      for (const p of b.images ?? []) found.add(p); // a browser screenshot, saved by the server
    }
  }
  // Codex writes a generated image under ~/.codex/generated_images and the agent then copies it into the project: the
  // same picture twice. When a copy exists, the project one is the deliverable.
  const all = [...found];
  const outside = all.filter((p) => !p.includes('/.codex/generated_images/'));
  return outside.length ? outside : all;
}

export interface LivePhase { phase: 'thinking' | 'typing' | 'settling'; tool: string | null }

/** thinking: before any text arrives, and while a tool runs (named). typing: reply text is streaming in.
 *  settling: a text block just finished and nothing new has started; usually the turn is about to end, so no row shows
 *  (the queue strip still says the agent is running) instead of a "thinking…" flash under a finished reply. */
export function livePhase(turn: LiveTurn): LivePhase {
  const done = new Set(turn.blocks.filter((b): b is ToolResult => b.type === 'tool_result').map((b) => b.toolUseId));
  const running = turn.blocks.filter((b): b is ToolUse => b.type === 'tool_use' && !done.has(b.id)).at(-1);
  if (running) return { phase: 'thinking', tool: running.name };
  if (turn.liveText.trim()) return { phase: 'typing', tool: null };
  return { phase: turn.blocks.at(-1)?.type === 'text' ? 'settling' : 'thinking', tool: null };
}

export type RoutingLine = { to: string; task: string } | { then: true } | { text: string };

/** Splits an orchestrator's routing message into "→ Name: task" chips and leftover text lines. */
export function splitRoutingLines(text: string, memberNames: string[]): RoutingLine[] {
  const byKey = new Map(memberNames.map((n) => [n.toLowerCase(), n]));
  const out: RoutingLine[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || /^\**DONE\**\.?$/i.test(line)) continue;
    if (/^(?:[-*•]|\d+[.)])?\s*\**THEN\**[.:]?$/i.test(line)) { out.push({ then: true }); continue; }
    const m = /^(?:[-*•]|\d+[.)])?\s*\**@([^:*]+?)\**\s*:\**\s*(.+?)$/.exec(line);
    const to = m ? byKey.get(m[1].trim().toLowerCase()) : undefined;
    if (m && to) out.push({ to, task: m[2].trim() });
    else out.push({ text: line.replace(/^\**(SAY|ASK)\**:\s*/i, '') });
  }
  return out;
}
export interface MessageGroup { key: string; sender: Sender; agentId: string | null; items: GroupItem[] }

const FIVE_MIN = 5 * 60 * 1000;

/** Replaces the home folder with ~ so paths fit a header or a tooltip. */
export function shortenPath(p: string): string {
  const m = /^\/Users\/[^/]+|^\/home\/[^/]+/.exec(p);
  return m ? `~${p.slice(m[0].length)}` : p;
}

export function formatTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

/** Slack-style grouping: consecutive messages from one sender within 5 minutes share one avatar/name header.
 *  Everything is in time order. A saved reply is dated when its turn started (server turns.ts), and so is a running
 *  turn (a live item; it shows once it has a finished bubble or a tool call, until then only the indicator rows do).
 *  A reply the user wrote to while it was being written is split at each of their messages, by when each of its blocks
 *  arrived: the work done before the message stays above it, the rest (the answer) comes below, as it happened.
 *  The same goes for a question or plan card the agent paused on: what it wrote after the user's pick comes below the card. */
export function groupMessages(messages: Message[], lives: LiveTurn[] | LiveTurn = []): MessageGroup[] {
  const now = new Date().toISOString();
  const userTimes = messages.filter((m) => m.sender === 'user').map((m) => Date.parse(m.createdAt)).sort((a, b) => a - b);
  // The cards each agent posted: one posted during a reply is a question or plan that reply paused on.
  const cardTimes = new Map<string, number[]>();
  for (const m of messages) {
    if (m.sender === 'agent' && m.agentId && m.blocks.some(isAskCard)) cardTimes.set(m.agentId, [...cardTimes.get(m.agentId) ?? [], Date.parse(m.createdAt)]);
  }
  type Entry = { sender: Sender; agentId: string | null; key: string; item: GroupItem; t: number; i: number };
  const entries: Entry[] = [];
  let order = 0;
  const add = (sender: Sender, agentId: string | null, item: GroupItem) => {
    const cards = (sender === 'agent' && agentId && cardTimes.get(agentId)) || [];
    const pieces = sender !== 'agent' ? [item]
      : item.kind !== 'chat' || item.blocks.some(isAskCard) ? [placeAfter(item, cards)]
      // A suggested task stays whole around the user's messages, but still comes after the questions it asked first.
      : splitAround(item, item.blocks.some((b) => b.type === 'task_offer') ? cards : [...userTimes, ...cards].sort((a, b) => a - b));
    for (const p of pieces) entries.push({ sender, agentId, key: p.id, item: p, t: Date.parse(p.createdAt), i: order++ });
  };
  for (const msg of messages) add(msg.sender, msg.agentId, {
    id: msg.id, kind: msg.kind, text: msg.text, blocks: msg.blocks, createdAt: msg.createdAt,
    costUsd: msg.costUsd ?? msg.estimatedCostUsd ?? null, reaction: msg.reaction,
  });
  for (const live of Array.isArray(lives) ? lives : [lives]) {
    add('agent', live.agentId, { id: `live:${live.turnId}`, kind: 'chat', text: '', blocks: live.blocks, createdAt: live.startedAt ?? now, costUsd: null, liveText: live.liveText });
  }
  // By time, stable: messages keep their stored order on a tie, and live items come after them.
  entries.sort((a, b) => (a.t - b.t) || (a.i - b.i));
  const groups: MessageGroup[] = [];
  for (const { sender, agentId, key, item } of entries) {
    if (!messageParts(item.blocks, item.liveText, !item.cont).length && item.liveText !== undefined) continue; // nothing to show yet
    const last = groups.at(-1);
    const close = last && last.sender !== 'system' && sender !== 'system' && last.sender === sender && last.agentId === agentId
      && Date.parse(item.createdAt) - Date.parse(last.items.at(-1)!.createdAt) < FIVE_MIN;
    if (close) last.items.push(item);
    else groups.push({ key, sender, agentId, items: [item] });
  }
  return groups;
}

const isAskCard = (b: MessageBlock) => b.type === 'question' || b.type === 'plan';

/** When a reply's last timed block arrived; one saved before blocks had times has no end, so nothing falls inside it. */
function endOf(blocks: MessageBlock[]): number {
  const times = blocks.flatMap((b) => (b.at ? [Date.parse(b.at)] : []));
  return times.length ? Math.max(...times) : -Infinity;
}

/** A reply that shows as one text (the Manager's assignments or question) can't be cut: when the agent paused on a card
 *  while writing it, all of it comes after the last one, dated by when the agent carried on. */
function placeAfter(item: GroupItem, cardTimes: number[]): GroupItem {
  const start = Date.parse(item.createdAt);
  const end = endOf(item.blocks);
  const card = Math.max(...cardTimes.filter((t) => t > start && t < end));
  if (card === -Infinity) return item;
  return { ...item, createdAt: item.blocks.find((b) => b.at && Date.parse(b.at) > card)!.at! };
}

/** Whether a piece of a reply has anything to show (a piece may hold only the app's notes, like `ran_in`). */
const shows = (blocks: MessageBlock[]) => messageParts(blocks).length > 0 || blocks.some((b) => b.type === 'preview' || b.type === 'task_offer');

/** An agent's reply cut at each of `cutTimes` after it started (the user's messages, and the cards it paused on), by
 *  when its blocks arrived (`at`). Tool results go
 *  with every piece (a call and its result may land on either side); a block with no time counts as the end, and
 *  a reply with no times at all (saved before they existed) stays whole. Later
 *  pieces are dated by their first block, keep the message's id for its actions (`messageId`), and only the last one
 *  shows the cost. The still-streaming text of a live turn belongs to the last piece. */
function splitAround(item: GroupItem, cutTimes: number[]): GroupItem[] {
  const start = Date.parse(item.createdAt);
  const live = item.liveText !== undefined;
  const end = live ? Infinity : endOf(item.blocks);
  const cuts = cutTimes.filter((t) => t > start && t < end);
  if (!cuts.length) return [item];
  const results = item.blocks.filter((b) => b.type === 'tool_result');
  const pieces: MessageBlock[][] = cuts.map(() => []).concat([[]]);
  for (const b of item.blocks) {
    if (b.type === 'tool_result') continue;
    const t = b.at ? Date.parse(b.at) : Infinity;
    pieces[cuts.filter((c) => c < t).length].push(b);
  }
  const lastPiece = live ? cuts.length : pieces.reduce((last, p, k) => (shows(p) ? k : last), -1);
  if (lastPiece <= 0) return [item];
  pieces[lastPiece].push(...pieces.slice(lastPiece + 1).flat());
  const out: GroupItem[] = [];
  pieces.forEach((own, k) => {
    if (k > lastPiece || (!own.length && k !== lastPiece)) return;
    const blocks = [...own, ...results];
    const createdAt = k === 0 ? item.createdAt : own[0]?.at ?? new Date(cuts[k - 1] + 1).toISOString();
    out.push({
      ...item, id: k === 0 ? item.id : `${item.id}#${k}`, messageId: item.id, blocks, createdAt, cont: k > 0, more: k < lastPiece,
      costUsd: k === lastPiece ? item.costUsd : null, liveText: k === lastPiece ? item.liveText : live ? '' : undefined,
    });
  });
  return out;
}

const VERBS: Record<string, [string, string]> = {
  Bash: ['Ran', 'command'], Read: ['Read', 'file'], Edit: ['Edited', 'file'], MultiEdit: ['Edited', 'file'], Write: ['Wrote', 'file'],
  Grep: ['Searched', 'pattern'], Glob: ['Searched', 'pattern'], WebFetch: ['Fetched', 'page'], WebSearch: ['Searched the web', 'time'],
  mcp__browser__open: ['Opened', 'page'], mcp__browser__screenshot: ['Took', 'screenshot'], mcp__browser__click: ['Clicked', 'element'],
  mcp__browser__type: ['Typed in', 'field'], mcp__browser__dev_server: ['Started', 'dev server'], AskUserQuestion: ['Asked', 'question'],
};

/** The app's own tools, which agents use to read and change the app (list agents, tasks, notes…). */
export const isAppTool = (name: string) => name.startsWith('mcp__app__');

/** "Ran 3 commands, read 2 files" for a collapsed run of tool calls, in the order the tools were first used. Never a
 *  raw tool name: one we have no words for is just "tool". */
export function summarizeCalls(calls: ToolCall[]): string {
  const counts = new Map<string, { verb: string; noun: string; n: number }>();
  for (const c of calls) {
    const [verb, noun] = VERBS[c.use.name] ?? (c.use.name.startsWith('mcp__claude-in-chrome__') ? ['Used your Chrome', 'time'] : ['Used', 'tool']);
    const k = `${verb}|${noun}`;
    counts.set(k, { verb, noun, n: (counts.get(k)?.n ?? 0) + 1 });
  }
  return [...counts.values()].map(({ verb, noun, n }, i) => {
    const v = i === 0 ? verb : verb.charAt(0).toLowerCase() + verb.slice(1);
    return `${v} ${n} ${noun}${n === 1 ? '' : 's'}`;
  }).join(', ');
}

/** PM questions the user hasn't answered: every `ask` after the user's last message in the conversation. */
export function waitingAskIds(messages: ReadonlyArray<Pick<Message, 'id' | 'sender' | 'kind'>>): Set<string> {
  let lastUser = -1;
  messages.forEach((m, i) => { if (m.sender === 'user') lastUser = i; });
  return new Set(messages.slice(lastUser + 1).filter((m) => m.kind === 'ask').map((m) => m.id));
}

/** The queue strip's two halves: who runs now, and the waves after it ("Reviewer & Tester, then PM"). Null when idle. */
export function queueSummary(running: string[], waves: string[][]): { running: string; next: string } | null {
  if (!running.length && !waves.length) return null;
  return { running: running.join(', '), next: waves.map((w) => w.join(' & ')).join(', then ') };
}

/** How close a conversation's spend is to its cap: 'near' from 80%, 'over' at or past it. */
export function costLevel(spent: number, cap: number | null): 'ok' | 'near' | 'over' {
  if (cap == null) return 'ok';
  if (spent >= cap) return 'over';
  return spent >= cap * 0.8 ? 'near' : 'ok';
}

/** "950", "12.3k", "1.2M" for token counts. */
export function formatTokens(n: number): string {
  if (n < 1000) return String(Math.round(n));
  if (n < 1_000_000) return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0)}k`;
  return `${(n / 1_000_000).toFixed(1)}M`;
}

/** Share of the input read from the prompt cache, as "82%", or "—" before any input. */
export function cacheShareLabel(t: { inputTokens: number; cacheReadTokens: number; cacheWriteTokens: number }): string {
  const all = t.inputTokens + t.cacheReadTokens + t.cacheWriteTokens;
  return all ? `${Math.round((t.cacheReadTokens / all) * 100)}%` : '—';
}

/** A reply's first lines as plain text: the markdown marks (bold, code, headings, links) are dropped. */
export const plainText = (text: string) => text.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\*+|`+|~~|__|^#+\s+/gm, '').replace(/\s+/g, ' ').trim();
