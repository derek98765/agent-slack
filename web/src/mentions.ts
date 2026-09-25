/** If the caret sits inside an "@..." token, return where it starts and what has been typed so far.
 *  Multi-word queries (one internal space) are only recognised when `names` contains a matching prefix,
 *  so "@Rev done" is a finished mention, while "@Code Rev" can still complete to "Code Reviewer". */
export function activeMention(text: string, caret: number, names: string[] = []): { start: number; query: string } | null {
  const before = text.slice(0, caret);
  const at = before.lastIndexOf('@');
  if (at < 0) return null;
  // Same rule as the server's parseMentions: not after a word character or a dot (an email).
  if (at > 0 && /[\w.]/.test(before.charAt(at - 1))) return null;
  const query = before.slice(at + 1);
  if (/\n/.test(query) || /\s$/.test(query)) return null;
  if (/\s/.test(query)) {
    const q = query.toLowerCase();
    if (!names.some((n) => n.toLowerCase().startsWith(q))) return null;
  }
  return { start: at, query };
}

export function insertMention(text: string, start: number, caret: number, name: string): { text: string; caret: number } {
  const inserted = `@${name} `;
  return { text: text.slice(0, start) + inserted + text.slice(caret), caret: start + inserted.length };
}

/** The same slug the server makes from a name, so `@code-reviewer` counts as a mention of "Code Reviewer". */
const slugOf = (s: string) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

/** Code (fenced blocks and inline spans), link targets and bare URLs: a mention inside them is left as written. */
const PROTECTED = /```[\s\S]*?(?:```|$)|`[^`\n]*`|\]\([^)]*\)|<[a-z]+:[^>\s]*>|\b[a-z][a-z0-9+.-]*:\/\/\S+/gi;

/** Markdown-bold every @mention of a known name (or its slug), matched like the server does: case-insensitive,
 *  longest name first, not after a word character or a dot (an email), and not inside code or a URL. */
export function boldMentions(text: string, names: string[]): string {
  const keys = [...new Set(names.flatMap((n) => [n, slugOf(n)]).filter(Boolean).map((k) => k.toLowerCase()))]
    .sort((a, b) => b.length - a.length);
  if (!keys.length) return text;
  const boldIn = (plain: string) => replaceMentions(plain, keys);
  let out = '';
  let last = 0;
  for (const m of text.matchAll(PROTECTED)) {
    out += boldIn(text.slice(last, m.index)) + m[0];
    last = m.index! + m[0].length;
  }
  return out + boldIn(text.slice(last));
}

function replaceMentions(plain: string, keys: string[]): string {
  let out = '';
  let i = 0;
  const re = /(^|[^\w.*])@/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(plain))) {
    const at = m.index + m[1].length;
    const rest = plain.slice(at + 1);
    const key = keys.find((k) => rest.toLowerCase().startsWith(k) && !/[\w-]/.test(rest.charAt(k.length)));
    if (!key) continue;
    out += plain.slice(i, at) + `**@${rest.slice(0, key.length)}**`;
    i = at + 1 + key.length;
    re.lastIndex = i;
  }
  return out + plain.slice(i);
}
