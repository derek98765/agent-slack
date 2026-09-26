import type { Message, MessageBlock, MessageKind, Sender } from 'shared';
import { liveSegments, splitParagraphs } from './segments.ts';
import type { LiveTurn } from './store.ts';

export interface GroupItem { id: string; kind: MessageKind; text: string; blocks: MessageBlock[]; createdAt: string; costUsd: number | null; liveText?: string }

type ToolUse = Extract<MessageBlock, { type: 'tool_use' }>;
type ToolResult = Extract<MessageBlock, { type: 'tool_result' }>;

export interface ToolCall { use: ToolUse; result?: ToolResult }

/** One rendered row of a message: a paragraph bubble, or a run of back-to-back tool calls (shown collapsed as one row). */
export type Part = { kind: 'text'; key: string; text: string } | { kind: 'tools'; key: string; calls: ToolCall[] };

/** A message's rows in order: each text block split into paragraph bubbles, consecutive tool calls grouped between
 *  them. While a turn is live, `liveText` (the text still streaming) contributes only the bubbles that are finished. */
export function messageParts(blocks: MessageBlock[], liveText?: string): Part[] {
  const results = new Map(blocks.filter((b): b is ToolResult => b.type === 'tool_result').map((b) => [b.toolUseId, b]));
  const parts: Part[] = [];
  blocks.forEach((b, i) => {
    if (b.type === 'text') splitParagraphs(b.text).forEach((text, j) => parts.push({ kind: 'text', key: `${i}.${j}`, text }));
    else if (b.type === 'tool_use') {
      const call = { use: b, result: results.get(b.id) };
      const prev = parts.at(-1);
      if (prev?.kind === 'tools') prev.calls.push(call);
      else parts.push({ kind: 'tools', key: `${i}`, calls: [call] });
    }
  });
  if (liveText) liveSegments(liveText).forEach((text, j) => parts.push({ kind: 'text', key: `live.${j}`, text }));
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

export function formatTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

/** Slack-style grouping: consecutive messages from one sender within 5 minutes share one avatar/name header.
 *  Every running turn that has something to show (a finished bubble or a tool call) is appended as a live item, joining
 *  a trailing group from the same agent when there is one. A turn with nothing yet shows only in the indicator rows. */
export function groupMessages(messages: Message[], lives: LiveTurn[] | LiveTurn = []): MessageGroup[] {
  const groups: MessageGroup[] = [];
  for (const msg of messages) {
    const last = groups.at(-1);
    const item: GroupItem = { id: msg.id, kind: msg.kind, text: msg.text, blocks: msg.blocks, createdAt: msg.createdAt, costUsd: msg.costUsd };
    const close = last && last.sender !== 'system' && msg.sender !== 'system' && last.sender === msg.sender && last.agentId === msg.agentId
      && Date.parse(msg.createdAt) - Date.parse(last.items.at(-1)!.createdAt) < FIVE_MIN;
    if (close) last.items.push(item);
    else groups.push({ key: msg.id, sender: msg.sender, agentId: msg.agentId, items: [item] });
  }
  for (const live of Array.isArray(lives) ? lives : [lives]) {
    if (!messageParts(live.blocks, live.liveText).length) continue;
    const now = new Date();
    const item: GroupItem = { id: `live:${live.turnId}`, kind: 'chat', text: '', blocks: live.blocks, createdAt: now.toISOString(), costUsd: null, liveText: live.liveText };
    const last = groups.at(-1);
    if (last && last.sender === 'agent' && last.agentId === live.agentId && now.getTime() - Date.parse(last.items.at(-1)!.createdAt) < FIVE_MIN) last.items.push(item);
    else groups.push({ key: `live:${live.turnId}`, sender: 'agent', agentId: live.agentId, items: [item] });
  }
  return groups;
}

const VERBS: Record<string, [string, string]> = {
  Bash: ['Ran', 'command'], Read: ['Read', 'file'], Edit: ['Edited', 'file'], MultiEdit: ['Edited', 'file'], Write: ['Wrote', 'file'],
  Grep: ['Searched', 'pattern'], Glob: ['Searched', 'pattern'], WebFetch: ['Fetched', 'page'], WebSearch: ['Searched the web', 'time'],
  mcp__browser__open: ['Opened', 'page'], mcp__browser__screenshot: ['Took', 'screenshot'], mcp__browser__click: ['Clicked', 'element'],
  mcp__browser__type: ['Typed in', 'field'], mcp__browser__dev_server: ['Started', 'dev server'], AskUserQuestion: ['Asked', 'question'],
};

/** "Ran 3 commands, read 2 files" for a collapsed run of tool calls, in the order the tools were first used. */
export function summarizeCalls(calls: ToolCall[]): string {
  const counts = new Map<string, { verb: string; noun: string; n: number }>();
  for (const c of calls) {
    const [verb, noun] = VERBS[c.use.name] ?? [`Used ${c.use.name}`, 'time'];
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
