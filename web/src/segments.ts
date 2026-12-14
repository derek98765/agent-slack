/** Splits an agent reply into bubbles, one per paragraph, following markdown structure:
 *  - a fenced code block stays whole even when it contains blank lines;
 *  - a list stays whole across blank lines between its items (loose lists) and indented continuation lines;
 *  - a heading stays with the paragraph under it.
 *  Tables have no blank lines inside them, so they stay whole by the plain rule.
 *  The same function drives live rendering (via liveSegments) and history, so a reply never "jumps" when a turn ends. */
export function splitParagraphs(text: string): string[] {
  const segments: string[][] = [];
  let chunk: string[] = [];
  let fence: { char: string; len: number } | null = null;
  let afterBlank = false;

  const flush = () => {
    if (!chunk.length) return;
    const prev = segments.at(-1);
    if (prev && joins(prev, chunk)) prev.push('', ...chunk);
    else segments.push(chunk);
    chunk = [];
  };

  for (const line of text.split('\n')) {
    if (fence) {
      chunk.push(line);
      const close = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(line);
      if (close && close[1][0] === fence.char && close[1].length >= fence.len) fence = null;
      continue;
    }
    if (!line.trim()) { afterBlank = true; continue; }
    if (afterBlank) { flush(); afterBlank = false; }
    const open = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (open) fence = { char: open[1][0], len: open[1].length };
    chunk.push(line);
  }
  flush();
  return segments.map((s) => s.join('\n').replace(/\s+$/, '')).filter(Boolean);
}

const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])\s+\S/;
const HEADING = /^ {0,3}#{1,6}(?:\s|$)/;
const INDENTED = /^(?: {2,}|\t)/;

/** Whether `next` (a run of lines after a blank line) continues the bubble `prev` instead of starting a new one. */
function joins(prev: string[], next: string[]): boolean {
  if (HEADING.test(prev.at(-1)!)) return true;
  if (!inList(prev)) return false;
  return LIST_ITEM.test(next[0]) || INDENTED.test(next[0]);
}

/** True when `lines` ends inside a list: its last unindented line is a list item (or every line is indented under one). */
function inList(lines: string[]): boolean {
  const top = lines.filter((l) => l.trim() && !INDENTED.test(l)).at(-1);
  return top === undefined ? lines.some((l) => LIST_ITEM.test(l)) : LIST_ITEM.test(top);
}

/** At most this many short messages per stretch of text; the rest stays with the last one. */
export const MAX_MESSAGES = 4;
/** And per reply: its first reply and its summary together, which sit right under each other in a channel. */
export const MAX_REPLY_MESSAGES = 5;
/** A paragraph longer than this isn't a chat message but an explanation: it and what follows stay together. */
export const LONG_PARAGRAPH = 400;

// A fence, quote, heading or table row; or a list item.
const BLOCK_LINE = /^ {0,3}(?:`{3,}|~{3,}|>|#{1,6}(?:\s|$)|\|)|^\s*(?:[-*+]|\d+[.)])\s+\S/;
// The line under a table's head, or a horizontal rule.
const RULER = /^[\s:|-]*-{3,}[\s:|-]*$/;
const isBlockLine = (line: string) => BLOCK_LINE.test(line) || RULER.test(line);

/** Which paragraphs of a reply start a short message of their own (stage 57); the others belong to the message above.
 *  Sentences split. From the first code block, list, table, quote or heading on, after a long paragraph, or from message
 *  MAX_MESSAGES on, the rest of the text stays one message, so reports and long answers are never cut up. `used`: how
 *  many messages the reply already shows before this stretch; from MAX_REPLY_MESSAGES on nothing starts another. Each
 *  answer depends only on the paragraphs before it: what a streaming reply already shows is never split differently later. */
export function messageStarts(paragraphs: string[], used = 0): boolean[] {
  let count = 0;
  const most = Math.min(MAX_MESSAGES, MAX_REPLY_MESSAGES - used);
  let whole = false; // the rest stays with the message above
  return paragraphs.map((text) => {
    const lines = text.split('\n');
    // A bare list or table goes with the sentence that introduces it; one with its own lead-in starts a message.
    const bare = isBlockLine(lines[0]) || (lines[0].includes('|') && RULER.test(lines[1] ?? ''));
    const starts = most > 0 && (!count || (!whole && !bare));
    if (starts) count += 1;
    if (count >= most || text.length > LONG_PARAGRAPH || lines.some(isBlockLine)) whole = true;
    return starts;
  });
}

/** The bubbles of a reply that is still streaming that are known to be finished. A bubble is finished once the first
 *  line of the next one is complete (ends in a newline), since that line decides whether the two join. Everything
 *  after the last finished bubble stays hidden behind the typing indicator. */
export function liveSegments(buffer: string): string[] {
  const cut = buffer.lastIndexOf('\n');
  if (cut < 0) return [];
  return splitParagraphs(buffer.slice(0, cut)).slice(0, -1);
}
