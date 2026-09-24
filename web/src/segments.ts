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

/** The bubbles of a reply that is still streaming that are known to be finished. A bubble is finished once the first
 *  line of the next one is complete (ends in a newline), since that line decides whether the two join. Everything
 *  after the last finished bubble stays hidden behind the typing indicator. */
export function liveSegments(buffer: string): string[] {
  const cut = buffer.lastIndexOf('\n');
  if (cut < 0) return [];
  return splitParagraphs(buffer.slice(0, cut)).slice(0, -1);
}
