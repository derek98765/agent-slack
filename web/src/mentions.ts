/** If the caret sits inside an "@..." token, return where it starts and what has been typed so far.
 *  Multi-word queries (one internal space) are only recognised when `names` contains a matching prefix,
 *  so "@Rev done" is a finished mention, while "@Code Rev" can still complete to "Code Reviewer". */
export function activeMention(text: string, caret: number, names: string[] = []): { start: number; query: string } | null {
  const before = text.slice(0, caret);
  const at = before.lastIndexOf('@');
  if (at < 0) return null;
  if (at > 0 && !/\s/.test(before.charAt(at - 1))) return null;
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

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Markdown-bold every @Name for known names (longest first) so mentions stand out in the transcript. */
export function boldMentions(text: string, names: string[]): string {
  let out = text;
  for (const name of [...names].sort((a, b) => b.length - a.length)) {
    out = out.replace(new RegExp(`(^|[^\\w*])@${escapeRe(name)}(?![\\w-])`, 'g'), `$1**@${name}**`);
  }
  return out;
}
