import type { TaskStatus } from 'shared';

/** Reads and edits a project's TODO.md (stage 53). Plain functions on text: no files, no database.
 *
 *  The shared TODO format is a `| Status | Task | Solution |` table per section. An edit changes only the cells of the
 *  row concerned and keeps every other byte: headings, prose, escaped pipes, other tables, old checklists, line ends.
 *  A row's fixed id is a hidden comment at the end of its Task cell: `<!-- id:ab12cd -->`. */

export interface TodoHeading { level: number; text: string; slug: string; start: number; bodyStart: number }

export interface Span { start: number; end: number }

export interface TodoTable {
  /** The heading it sits under, or null above the first one. */
  section: TodoHeading | null;
  statusCol: number; taskCol: number; solutionCol: number; columns: number;
  /** The column names as written. */
  names: string[];
  /** Its lines, without line ends: the names, the dashes, then the rows. */
  lines: Span[];
  /** Where its last line's text ends (before the line end). */
  lastEnd: number;
}

export interface TodoRow {
  /** The id written in the file, if any. */
  id: string | null;
  status: TaskStatus;
  /** The Status cell as written. */
  rawStatus: string;
  title: string;
  /** The rest of the Task cell in markdown, `<br>` as line breaks. */
  details: string;
  solution: string;
  section: string | null;
  table: number;
  /** The Task cell as written, without the id comment. */
  raw: string;
  line: Span;
  /** The start of the next line. */
  next: number;
  cells: Span[];
}

export interface TodoDoc { text: string; eol: string; headings: TodoHeading[]; tables: TodoTable[]; rows: TodoRow[] }

/** A change that can't be made, with a reason to show the user. `current`: the text in the file now, when that is why. */
export class TodoError extends Error {
  constructor(message: string, readonly current?: { title: string; description: string }) { super(message); }
}

const STATUS_WORDS: Record<TaskStatus, string> = { backlog: 'Open', in_progress: 'Partial', review: 'Blocked', done: 'Done' };
const WORD_STATUS: Record<string, TaskStatus> = { open: 'backlog', partial: 'in_progress', blocked: 'review', done: 'done' };
export const todoWord = (s: TaskStatus) => STATUS_WORDS[s];
/** A word we don't know shows in To-do; the cell is only rewritten when the card is moved. */
export const todoStatus = (word: string): TaskStatus => WORD_STATUS[columnKey(word)] ?? 'backlog';
export const knownWord = (word: string) => !word.trim() || columnKey(word) in WORD_STATUS;

// ---- cells

/** The id comment, not one shown as code (`<!-- id:… -->` between backticks). */
export const ID = /(?<!`)<!--\s*id:([\w-]+)\s*-->(?!`)/g;

const unescapePipes = (s: string) => s.replace(/\\([\\|])/g, (m, c: string) => (c === '|' ? '|' : m));
/** Escapes the pipes that aren't escaped yet. */
function escapePipes(s: string): string {
  return s.replace(/(\\*)\|/g, (_m, slashes: string) => `${slashes}${slashes.length % 2 ? '\\' : ''}\\|`);
}

/** Text as one table cell. */
export const toCell = (s: string) => escapePipes(s.replace(ID, '').trim().replace(/[ \t]*\r?\n/g, '<br>'));
const fromCell = (s: string) => unescapePipes(s).replace(/<br\s*\/?>/gi, '\n').trim();

/** A piece of inline markdown: where it is in the text, and which of the plain characters it shows. */
interface Mark { kind: 'link' | 'code' | 'bold'; raw: Span; from: number; to: number }
/** Inline markdown as the words it shows, with each character's place in the markdown. */
interface Plain { text: string; at: Span[]; marks: Mark[] }

const CODE = /(`+)([^`]|[^`][^]*?[^`])\1(?!`)/y;
const LINK = /!?\[((?:\\.|`[^`]*`|!\[[^\]]*\]\([^)]*\)|[^\]\\`])*)\]\(((?:[^()]|\([^()]*\))*)\)/y;
const BREAK = /<br\s*\/?>/iy;

function readPlain(raw: string): Plain {
  const chars: { c: string; start: number; end: number }[] = [];
  const marks: Mark[] = [];
  const put = (start: number, end = start + 1, c = raw[start]) => { chars.push({ c, start, end }); };
  const match = (re: RegExp, i: number, end: number) => { re.lastIndex = i; const m = re.exec(raw); return m && i + m[0].length <= end ? m : null; };
  const walk = (from: number, end: number) => {
    const open = new Map<string, { start: number; from: number }>();
    for (let i = from; i < end;) {
      if (raw[i] === '\\' && i + 1 < end) {
        if (raw[i + 1] === '|') put(i, i + 2, '|');
        else { put(i); if (/[\\*~`[\]!]/.test(raw[i + 1])) put(i + 1); else { i += 1; continue; } }
        i += 2;
        continue;
      }
      const code = raw[i] === '`' ? match(CODE, i, end) : null;
      if (code) {
        const mark: Mark = { kind: 'code', raw: { start: i, end: i + code[0].length }, from: chars.length, to: 0 };
        const stop = i + code[0].length - code[1].length;
        for (let k = i + code[1].length; k < stop;) { if (raw[k] === '\\' && raw[k + 1] === '|' && k + 1 < stop) { put(k, k + 2, '|'); k += 2; } else put(k++); }
        marks.push({ ...mark, to: chars.length });
        i += code[0].length;
        continue;
      }
      const br = raw[i] === '<' ? match(BREAK, i, end) : null;
      if (br) { put(i, i + br[0].length, ' '); i += br[0].length; continue; }
      const link = raw[i] === '[' || raw[i] === '!' ? match(LINK, i, end) : null;
      if (link) {
        const inner = i + (raw[i] === '!' ? 2 : 1);
        const first = chars.length;
        walk(inner, inner + link[1].length);
        marks.push({ kind: 'link', raw: { start: i, end: i + link[0].length }, from: first, to: chars.length });
        i += link[0].length;
        continue;
      }
      const two = raw.slice(i, i + 2);
      if ((two === '**' || two === '~~') && i + 2 <= end) {
        const was = open.get(two);
        const closes = raw.indexOf(two, i + 2);
        if (was) { marks.push({ kind: 'bold', raw: { start: was.start, end: i + 2 }, from: was.from, to: chars.length }); open.delete(two); }
        else if (closes > i + 2 && closes < end && !/\s/.test(raw[i + 2])) open.set(two, { start: i, from: chars.length });
        else { put(i); put(i + 1); }
        i += 2;
        continue;
      }
      put(i);
      i += 1;
    }
  };
  walk(0, raw.length);
  // One space where the markdown has several, none at the ends.
  const kept: typeof chars = [];
  const moved: number[] = [];
  for (const ch of chars) {
    moved.push(kept.length);
    if (!/\s/.test(ch.c)) kept.push(ch);
    else if (kept.length && kept.at(-1)!.c !== ' ') kept.push({ ...ch, c: ' ' });
  }
  moved.push(kept.length);
  if (kept.at(-1)?.c === ' ') kept.pop();
  const within = (n: number) => Math.min(moved[n], kept.length);
  return { text: kept.map((k) => k.c).join(''), at: kept, marks: marks.map((m) => ({ ...m, from: within(m.from), to: within(m.to) })) };
}

/** Inline markdown as plain words, for a card's title. Names such as `__init__.py` keep their underscores. */
export const plainText = (s: string) => readPlain(s).text;

/** The cells of a table line, as spans between its pipes (an escaped pipe is text). */
export function splitCells(text: string, line: Span): Span[] {
  let i = line.start;
  while (i < line.end && /[ \t]/.test(text[i])) i++;
  if (text[i] === '|') i++;
  const cells: Span[] = [];
  let from = i;
  for (; i < line.end; i++) {
    if (text[i] === '\\' && (text[i + 1] === '\\' || text[i + 1] === '|')) i++;
    else if (text[i] === '|') { cells.push({ start: from, end: i }); from = i + 1; }
  }
  if (text.slice(from, line.end).trim() || !cells.length) cells.push({ start: from, end: line.end });
  return cells;
}

// ---- a Task cell: its title, then the details

interface Lead { /** The title as written, with its bold marks. */ lead: string; sep: string; rest: string; title: string }

const trimTitle = (s: string) => plainText(s).replace(/[.:,;]$/, '').trim();
/** A Task cell longer than this shows its first sentence as the title. */
const TITLE_MAX = 100;

function splitTask(raw: string): Lead {
  const bold = /^(\*\*(?:\\.|`[^`]*`|[^*\\`]|\*(?!\*))+\*\*)([\s.:,;]*)([^]*)$/.exec(raw);
  if (bold) return { lead: bold[1], sep: bold[2], rest: bold[3], title: trimTitle(bold[1]) };
  // A line break after a plain title: the first line is the title.
  const br = /^(.*?\S)(\s*<br\s*\/?>\s*)([^]+)$/i.exec(raw);
  if (br) return { lead: br[1], sep: br[2], rest: br[3], title: trimTitle(br[1]) };
  if (raw.length > TITLE_MAX) {
    let code = false;
    for (let i = 0; i < Math.min(raw.length - 2, 240); i++) {
      if (raw[i] === '`') code = !code;
      const end = !code && /[.!?]/.test(raw[i]) && raw[i + 1] === ' ' && /[\p{Lu}\p{N}`"'*[(]/u.test(raw[i + 2] ?? '');
      if (end && !/\b(e\.g|i\.e|etc|vs)$/i.test(raw.slice(0, i))) return { lead: raw.slice(0, i + 1), sep: ' ', rest: raw.slice(i + 2), title: trimTitle(raw.slice(0, i + 1)) };
    }
  }
  // A link to its notes at the end isn't part of the title.
  const link = /^(.*\S)(\s+)(\[[^\]]*\]\(#[^)\s]+\))$/.exec(raw);
  if (link) return { lead: link[1], sep: link[2], rest: link[3], title: trimTitle(link[1]) };
  return { lead: raw, sep: '', rest: '', title: trimTitle(raw) };
}

const sameText = (a: string, b: string) => a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim();

/** The title part of a Task cell, as written. */
export const titleOf = (raw: string) => splitTask(raw).lead;

/** Links and images, as written. */
export const linksIn = (raw: string) => [...raw.matchAll(new RegExp(LINK.source, 'g'))].map((m) => ({ raw: m[0], target: m[2] }));
/** The links of `from` whose target `text` doesn't have any more. */
const missingLinks = (from: string, text: string) => [...new Map(linksIn(from).filter((l) => !text.includes(l.target)).map((l) => [l.target, l.raw])).values()];

const oneCell = (raw: string) => splitCells(raw, { start: 0, end: raw.length }).length === 1 && !/^\s*\|/.test(raw);
const oneLine = (s: string) => s.replace(ID, '').replace(/\s+/g, ' ').trim();

/** A title's markdown with the words the user changed. Links, code and bold around the rest stay as they are; a link
 *  whose own words went comes back in `lost`, for the details. */
function renameLead(lead: string, title: string): { lead: string; lost: string[] } {
  const p = readPlain(lead);
  const stop = /[.:,;]$/.exec(p.text)?.[0] ?? '';
  const next = title + (stop && !/[.!?:,;]$/.test(title) ? stop : '');
  let a = 0;
  while (a < p.text.length && a < next.length && p.text[a] === next[a]) a++;
  let b = p.text.length, nb = next.length;
  while (b > a && nb > a && p.text[b - 1] === next[nb - 1]) { b--; nb--; }
  // A change that runs over the edge of a piece of markdown takes all of that piece.
  for (let again = true; again;) {
    again = false;
    for (const m of p.marks) {
      if (a >= m.to || b <= m.from || (a >= m.from && b <= m.to) || (a <= m.from && b >= m.to)) continue;
      nb += Math.max(m.to - b, 0);
      a = Math.min(a, m.from);
      b = Math.max(b, m.to);
      again = true;
    }
  }
  const gone = a === b ? [] : p.marks.filter((m) => a <= m.from && b >= m.to && m.to > m.from && !(a === m.from && b === m.to && nb > a));
  const opening = p.marks.filter((m) => m.from === a && !(a < b && b <= m.to)).map((m) => m.raw.start);
  const start = a === p.text.length ? lead.trimEnd().length : Math.min(p.at[a].start, ...(a === b ? opening : gone.filter((m) => m.from === a).map((m) => m.raw.start)));
  const end = a === b ? start : Math.max(p.at[b - 1].end, ...gone.filter((m) => m.to === b).map((m) => m.raw.end));
  const out = lead.slice(0, start) + escapePipes(next.slice(a, nb)) + lead.slice(end);
  const plain = escapePipes(next);
  if (plainText(out) === plainText(plain) && oneCell(out)) return { lead: out, lost: missingLinks(lead, out) };
  return { lead: plain, lost: missingLinks(lead, plain) };
}

/** True when the cell reads back as this title and these details. */
function readsAs(raw: string, title: string, rest: string): boolean {
  const back = splitTask(raw);
  return sameText(back.title, title) && sameText(fromCell(back.rest), fromCell(rest)) && oneCell(raw);
}

/** The Task cell with a new title or details. The part that isn't changed keeps its bytes, links and code included. */
function composeTask(raw: string, patch: { title?: string; details?: string }): string {
  const cur = splitTask(raw);
  let { lead } = cur;
  let rest = patch.details === undefined ? cur.rest : toCell(patch.details);
  if (patch.title !== undefined) {
    const bold = /^\*\*([^]+)\*\*$/.exec(lead);
    const renamed = renameLead(bold ? bold[1] : lead, oneLine(patch.title));
    lead = bold ? `**${renamed.lead}**` : renamed.lead;
    rest = [...renamed.lost.filter((l) => !rest.includes(linksIn(l)[0].target)), ...(rest ? [rest] : [])].join(' ');
  }
  if (!rest) return lead;
  const kept = `${lead}${cur.sep || ' '}${rest}`;
  // Without a mark between them a plain title and its details would read as one: a line break keeps them apart.
  return readsAs(kept, trimTitle(lead), rest) ? kept : `${lead}<br>${rest}`;
}

/** The Task cell of a new item: the title in bold when details follow it. */
function newTask(title: string, details = ''): string {
  const lead = escapePipes(oneLine(title));
  const rest = toCell(details);
  if (!rest) return lead;
  const bold = `**${lead}${/[.!?:]$/.test(lead) ? '' : '.'}** ${rest}`;
  return !lead.includes('**') && readsAs(bold, trimTitle(lead), rest) ? bold : `${lead}<br>${rest}`;
}

// ---- parsing

const DELIMITER = /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;
const HEADING = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;

/** GitHub's anchor for a heading. */
const slugOf = (s: string) => plainText(s).toLowerCase().replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, '').trim().replace(/\s/g, '-');

/** A column's name for comparing. */
export const columnKey = (name: string) => name.replace(/[*_`]/g, '').trim().toLowerCase();

interface Line extends Span { next: number; text: string; /** Inside a code fence or a comment block. */ off: boolean }

export function linesOf(text: string): Line[] {
  const out: Line[] = [];
  let fence: string | null = null;
  let comment = false;
  for (let at = 0; at < text.length;) {
    const nl = text.indexOf('\n', at);
    const next = nl === -1 ? text.length : nl + 1;
    const end = nl === -1 ? text.length : nl > at && text[nl - 1] === '\r' ? nl - 1 : nl;
    const line = text.slice(at, end);
    let off = true;
    if (fence) {
      const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
      if (close && close[1][0] === fence[0] && close[1].length >= fence.length) fence = null;
    } else if (comment) {
      if (line.includes('-->')) comment = false;
    } else {
      const open = /^ {0,3}(`{3,}(?=[^`]*$)|~{3,})/.exec(line);
      if (open) fence = open[1];
      else if (/^ {0,3}<!--/.test(line)) comment = !line.includes('-->');
      else off = false;
    }
    out.push({ start: at, end, next, text: line, off });
    at = next;
  }
  return out;
}

export function parseTodo(text: string): TodoDoc {
  const lines = linesOf(text);
  const doc: TodoDoc = { text, eol: /\r\n/.test(text) ? '\r\n' : '\n', headings: [], tables: [], rows: [] };
  const slugs = new Map<string, number>();
  let section: TodoHeading | null = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.off) continue;
    const h = HEADING.exec(line.text);
    if (h) {
      const base = slugOf(h[2] ?? '');
      const n = slugs.get(base) ?? 0;
      slugs.set(base, n + 1);
      section = { level: h[1].length, text: (h[2] ?? '').trim(), slug: n ? `${base}-${n}` : base, start: line.start, bodyStart: line.next };
      doc.headings.push(section);
      continue;
    }
    const under = lines[i + 1];
    if (!line.text.includes('|') || /^( {4}|\t)/.test(line.text) || !under || under.off || !DELIMITER.test(under.text)) continue;
    const heads = splitCells(text, line).map((c) => text.slice(c.start, c.end).trim());
    const names = heads.map(columnKey);
    if (splitCells(text, under).length !== names.length) continue;
    const table: TodoTable = {
      section, statusCol: names.indexOf('status'), taskCol: names.indexOf('task'), solutionCol: names.indexOf('solution'), columns: names.length,
      names: heads, lines: [line, under].map(({ start, end }) => ({ start, end })), lastEnd: under.end,
    };
    const ours = table.statusCol >= 0 && table.taskCol >= 0;
    let j = i + 2;
    for (; j < lines.length; j++) {
      const l = lines[j];
      if (l.off || !l.text.trim() || HEADING.test(l.text) || /^ {0,3}>/.test(l.text) || !l.text.includes('|')) break;
      table.lastEnd = l.end;
      table.lines.push({ start: l.start, end: l.end });
      if (!ours) continue;
      const cells = splitCells(text, l);
      const at = (n: number) => (n >= 0 && cells[n] ? text.slice(cells[n].start, cells[n].end).trim() : '');
      const whole = at(table.taskCol);
      const id = [...whole.matchAll(ID)].at(-1)?.[1] ?? null;
      const raw = whole.replace(ID, '').trim();
      if (!raw) continue;
      const lead = splitTask(raw);
      doc.rows.push({
        id, status: todoStatus(at(table.statusCol)), rawStatus: at(table.statusCol), title: lead.title || plainText(raw) || raw, details: fromCell(lead.rest), solution: fromCell(at(table.solutionCol)),
        section: section?.text ?? null, table: doc.tables.length, raw, line: { start: l.start, end: l.end }, next: l.next, cells,
      });
    }
    if (ours) doc.tables.push(table);
    i = j - 1;
  }
  return doc;
}

export const countOpen = (doc: TodoDoc) => doc.rows.filter((r) => r.status === 'backlog').length;

/** Where a heading's own text ends: at the next heading of any level. */
export const bodyEnd = (doc: TodoDoc, h: TodoHeading) => doc.headings[doc.headings.indexOf(h) + 1]?.start ?? doc.text.length;

/** The notes a row links to: the text under the headings its Task and Solution cells point at (`[Details](#some-heading)`),
 *  with their sub-headings. */
export function linkedNotes(doc: TodoDoc, row: TodoRow): { heading: string; text: string }[] {
  const slugs = [...`${row.raw} ${row.solution}`.matchAll(/\]\(#([^)\s]+)\)/g)].map((m) => { try { return decodeURIComponent(m[1]); } catch { return m[1]; } });
  return [...new Set(slugs)].flatMap((slug) => {
    const h = doc.headings.find((x) => x.slug === slug);
    // A link to the section the row itself is in would repeat the whole list.
    if (!h || (row.line.start > h.start && row.line.start < sectionEnd(doc, h))) return [];
    return [{ heading: plainText(h.text), text: doc.text.slice(h.bodyStart, sectionEnd(doc, h)).trim() }];
  });
}

/** Where a heading's section ends: at the next heading of its level or above. */
export function sectionEnd(doc: TodoDoc, h: TodoHeading): number {
  return doc.headings.slice(doc.headings.indexOf(h) + 1).find((x) => x.level <= h.level)?.start ?? doc.text.length;
}

/** The Manager's new details with the links and images the old text had, so a rewrite never cuts an item off from its
 *  notes or its sources. `from` is markdown as the row has it; `elsewhere` is text of the item that stays. */
export function keepLinks(from: string, details: string, elsewhere = ''): string {
  return [details.trim(), ...missingLinks(from, `${details} ${elsewhere}`)].filter(Boolean).join(' ');
}

/** Headings that hold the notes of an item, and so never a list of items themselves. */
const noteSlugs = (doc: TodoDoc) => new Set(doc.rows.flatMap((r) => [...`${r.raw} ${r.solution}`.matchAll(/\]\(#([^)\s]+)\)/g)].map((m) => m[1])));

/** Sections with checkboxes that could be items. */
export const checklists = (doc: TodoDoc) => {
  const notes = noteSlugs(doc);
  return doc.headings.filter((h) => !notes.has(h.slug) && /^[-*+] \[[ xX]\] /m.test(doc.text.slice(h.bodyStart, bodyEnd(doc, h))));
};

const norm = (s: string) => plainText(s).replace(/^#+\s*/, '').toLowerCase();
export const findHeading = (doc: TodoDoc, name: string) => doc.headings.find((h) => norm(h.text) === norm(name) || h.slug === name.replace(/^#/, ''));

// ---- ids

/** What the app remembers of a row it has seen (its card). */
export interface KnownRow { id: string; title: string; details: string; status?: TaskStatus }

export function newRowId(used: ReadonlySet<string>): string {
  for (;;) {
    const id = Math.random().toString(36).slice(2, 8).padEnd(6, '0');
    // With a digit and a letter it can't be a word, so hideRowIds can tell it in a sentence.
    if (!used.has(id) && /\d/.test(id) && /[a-z]/.test(id)) return id;
  }
}

/** A text without the row ids the Manager put in it: "(ab12cd + ef34gh)" goes, and an id standing for an item becomes the
 *  item's title. `names` are the ids the app knows, with their titles. Ids without a digit only count in brackets or as
 *  code, since they could be words. */
export function hideRowIds(text: string, names: ReadonlyMap<string, string>): string {
  const found = [...new Set(text.match(/[\w-]+/g) ?? [])].filter((w) => names.has(w));
  if (!found.length) return text;
  const any = found.map((w) => w.replace(/[-]/g, '\\-')).join('|');
  const one = `\`?(?:ids?:?\\s*)?\`?(?:${any})\`?`;
  return text
    .replace(new RegExp(`(^|\\n)[([]\\s*${one}(?:\\s*(?:,|\\+|/|&|and|→|->)\\s*${one})*\\s*[)\\]][ \\t]*`, 'g'), '$1')
    .replace(new RegExp(`[ \\t]*[([]\\s*${one}(?:\\s*(?:,|\\+|/|&|and|→|->)\\s*${one})*\\s*[)\\]]`, 'g'), '')
    .replace(new RegExp(`\`(${any})\`|(?<![\\w/.#:=-])(${any})(?![\\w/=-])`, 'g'), (all, code: string | undefined, bare: string | undefined) => {
      if (bare && !/\d/.test(bare)) return all;
      return `"${names.get((code ?? bare)!)}"`;
    })
    // The title was already there beside the id.
    .replace(/("[^"\n]+")\s*[-–—:]?\s*\1/g, '$1');
}

const words = (s: string) => new Set(s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
function alike(a: string, b: string): number {
  const x = words(a), y = words(b);
  const shared = [...x].filter((w) => y.has(w)).length;
  return shared / Math.max(1, x.size + y.size - shared);
}

/** How well a row fits a card by its text: 0 is not at all. */
function fits(r: TodoRow, k: KnownRow): number {
  if (r.title !== k.title) return 0;
  return r.details !== k.details ? 2 : r.status === k.status ? 3.5 : 3;
}

/** Pairs rows and cards that kept their order, as a diff does: the pairing that fits best overall. Rows with the same
 *  text are told apart by what stands around them, and an unchanged file always pairs each row with its own card. */
function inOrder(rows: { r: TodoRow; i: number }[], cards: KnownRow[]): [number, KnownRow][] {
  const n = rows.length, m = cards.length;
  if (!n || !m || n * m > 4_000_000) return [];
  // Two matches are worth more than one perfect one, so a small extra for each.
  const worth = (a: number, b: number) => { const s = (rows[a].r.id === cards[b].id ? 5 : 0) + fits(rows[a].r, cards[b]); return s ? s + 0.25 : 0; };
  const best = Array.from({ length: n + 1 }, () => new Float64Array(m + 1));
  for (let a = n - 1; a >= 0; a--) {
    for (let b = m - 1; b >= 0; b--) {
      const w = worth(a, b);
      best[a][b] = Math.max(best[a + 1][b], best[a][b + 1], w ? w + best[a + 1][b + 1] : 0);
    }
  }
  const out: [number, KnownRow][] = [];
  for (let a = 0, b = 0; a < n && b < m;) {
    const w = worth(a, b);
    if (w && best[a][b] === w + best[a + 1][b + 1]) { out.push([rows[a].i, cards[b]]); a++; b++; }
    else if (best[a][b] === best[a + 1][b]) a++;
    else b++;
  }
  return out;
}

/** One id per row, in file order. `known` are the cards, in the order their rows had in the file. An id in the file
 *  counts. A copied row (the same id twice) and a row without one take the card they were: by order and text, then by
 *  text anywhere, then by nearly the same text (a tool that rewrote the row and dropped the comment). What is left is
 *  new. Reading an unchanged file gives the same ids every time. */
export function assignIds(rows: readonly TodoRow[], known: readonly KnownRow[]): string[] {
  const ids: (string | null)[] = rows.map(() => null);
  const groups = new Map<string, number[]>();
  rows.forEach((r, i) => { if (r.id) groups.set(r.id, [...(groups.get(r.id) ?? []), i]); });
  for (const [id, at] of groups) if (at.length === 1) ids[at[0]] = id;
  const used = new Set([...known.map((k) => k.id), ...groups.keys()]);
  const free = known.filter((k) => !ids.includes(k.id));
  const claim = (i: number, k: KnownRow | undefined) => { if (k) { ids[i] = k.id; free.splice(free.indexOf(k), 1); } };
  const rest = () => rows.flatMap((r, i) => (ids[i] === null ? [{ r, i }] : []));
  for (const [i, k] of inOrder(rest(), free)) claim(i, k);
  for (const [id, at] of groups) {
    if (at.length > 1 && !ids.includes(id)) { const i = at.find((x) => ids[x] === null); if (i !== undefined) { claim(i, free.find((k) => k.id === id)); ids[i] = id; } }
  }
  for (const worth of [3.5, 3, 2]) for (const { r, i } of rest()) claim(i, free.find((k) => fits(r, k) >= worth));
  for (const { r, i } of rest()) {
    const best = free.map((k) => ({ k, score: alike(`${k.title} ${k.details}`, `${r.title} ${r.details}`) })).sort((a, b) => b.score - a.score)[0];
    if (best && best.score >= 0.5) claim(i, best.k);
  }
  return ids.map((id) => { const out = id ?? newRowId(used); used.add(out); return out; });
}

// ---- edits: each takes text and gives the new text

export interface RowPatch {
  status?: TaskStatus; title?: string; details?: string; solution?: string; id?: string;
  /** The whole Task cell as written, in place of `title` and `details`. */
  raw?: string;
}

export const splice = (text: string, at: Span, put: string) => text.slice(0, at.start) + put + text.slice(at.end);

/** The same row with some cells changed. */
export function editRow(doc: TodoDoc, index: number, patch: RowPatch): string {
  const row = doc.rows[index];
  const table = doc.tables[row.table];
  const changes: { col: number; value: string }[] = [];
  if (patch.status !== undefined && (patch.status !== row.status || !row.rawStatus)) changes.push({ col: table.statusCol, value: todoWord(patch.status) });
  const textChanged = (patch.title !== undefined && patch.title !== row.title) || (patch.details !== undefined && patch.details !== row.details);
  const id = patch.id ?? row.id;
  if (textChanged || id !== row.id || patch.raw !== undefined) {
    const raw = patch.raw !== undefined ? patch.raw : textChanged ? composeTask(row.raw, { title: patch.title === row.title ? undefined : patch.title, details: patch.details === row.details ? undefined : patch.details }) : row.raw;
    changes.push({ col: table.taskCol, value: id ? `${raw} <!-- id:${id} -->` : raw });
  }
  if (patch.solution !== undefined && patch.solution !== row.solution) {
    if (table.solutionCol < 0) throw new TodoError("This table has no Solution column.");
    changes.push({ col: table.solutionCol, value: toCell(patch.solution) });
  }
  let { text } = doc;
  for (const c of changes.sort((a, b) => b.col - a.col)) text = setCell(text, row, c.col, c.value);
  return text;
}

/** Whether a table line ends with a pipe (an escaped one is text). */
const closed = (line: string) => { const m = /(\\*)\|\s*$/.exec(line); return !!m && m[1].length % 2 === 0; };

/** Adds a cell at column `col` of a line that stops before it. */
export function fillLine(text: string, line: Span, cells: number, col: number, value: string): string {
  const end = line.start + text.slice(line.start, line.end).trimEnd().length;
  return splice(text, { start: end, end }, `${closed(text.slice(line.start, end)) ? '' : ' |'}${' |'.repeat(col - cells)} ${value ? `${value} ` : ''}|`);
}

export function setCell(text: string, row: Pick<TodoRow, 'cells' | 'line'>, col: number, value: string): string {
  const cell = row.cells[col];
  if (!cell) return fillLine(text, row.line, row.cells.length, col, value);
  const old = text.slice(cell.start, cell.end);
  if (!old.trim()) return splice(text, cell, value ? ` ${value} ` : old);
  const start = cell.start + (old.length - old.trimStart().length);
  return splice(text, { start, end: start + old.trim().length }, value);
}

export function removeRow(doc: TodoDoc, index: number): string {
  const row = doc.rows[index];
  return splice(doc.text, { start: row.line.start, end: row.next }, '');
}

/** Writes the ids rows don't have yet, or that belong to another row. */
export function stampIds(doc: TodoDoc, ids: readonly string[]): string {
  let { text } = doc;
  // From the last row up, so the places of the rows above stay right.
  for (let i = ids.length - 1; i >= 0; i--) {
    const row = doc.rows[i];
    if (row.id !== ids[i]) text = setCell(text, row, doc.tables[row.table].taskCol, `${row.raw} <!-- id:${ids[i]} -->`);
  }
  return text;
}

export interface NewRow { title: string; details?: string; solution?: string; status?: TaskStatus; section?: string }

const TABLE_HEAD = ['| Status | Task | Solution |', '| --- | --- | --- |'];
const rowLine = (r: NewRow, id: string) => ({
  status: todoWord(r.status ?? 'backlog'), task: `${newTask(r.title, r.details)} <!-- id:${id} -->`, solution: toCell(r.solution ?? ''),
});
const standardLine = (c: ReturnType<typeof rowLine>) => `| ${c.status} | ${c.task} | ${c.solution ? `${c.solution} ` : ''}|`;

const localDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Adds a row: to the named section (made at the end when it doesn't exist), else to the file's only table, else under
 *  today's feedback heading, as the shared TODO format does. */
export function addRow(doc: TodoDoc, r: NewRow, id: string, now = new Date()): string {
  const cells = rowLine(r, id);
  const line = standardLine(cells);
  const { eol } = doc;
  if (!doc.text.trim()) return ['# TODO', '', ...TABLE_HEAD, line, ''].join(eol);
  const name = r.section?.trim().replace(/^#+\s*/, '') || (doc.tables.length === 1 ? null : `Feedback — ${localDate(now)}`);
  const heading = name ? findHeading(doc, name) : null;
  const table = name === null ? doc.tables[0] : doc.tables.find((t) => heading && t.section === heading);
  if (table) {
    const own = Array.from({ length: table.columns }, (_, i) => (i === table.statusCol ? cells.status : i === table.taskCol ? cells.task : i === table.solutionCol ? cells.solution : ''));
    if (table.solutionCol < 0 && cells.solution) throw new TodoError("This table has no Solution column.");
    const put = `${eol}| ${own.map((c) => (c ? `${c} ` : '')).join('| ')}|`;
    return splice(doc.text, { start: table.lastEnd, end: table.lastEnd }, put);
  }
  return insertBlock(doc, heading ? bodyEnd(doc, heading) : doc.text.length, [...(heading ? [] : [`## ${name}`, '']), ...TABLE_HEAD, line]);
}

/** Puts lines in as a block of their own, with a blank line around it. */
export function insertBlock({ eol, text }: Pick<TodoDoc, 'eol' | 'text'>, at: number, lines: string[]): string {
  const before = text.slice(0, at);
  const after = text.slice(at);
  const gap = !before.trim() ? '' : /\n\r?\n$/.test(before) ? '' : before.endsWith('\n') ? eol : `${eol}${eol}`;
  return `${before}${gap}${lines.join(eol)}${eol}${after.trim() && !/^[ \t]*\r?\n/.test(after) ? eol : ''}${after}`;
}

// ---- clean-up (the Manager asks for it, the app makes the changes, and no text is dropped)

export interface TodoCleanup {
  /** Items that ask for the same thing become one, at the first one's place. */
  merge?: { items: string[]; title: string; details?: string }[];
  /** Ids in the order to work on them. Rows move only within their own table. */
  order?: string[];
  /** Sections whose checkboxes become table rows. */
  convert?: string[];
}

const uniqueHeading = (doc: TodoDoc, title: string) => {
  const base = title.replace(/[#|]/g, ' ').replace(/\s+/g, ' ').trim();
  for (let n = 1; ; n++) {
    const name = n === 1 ? base : `${base} (${n})`;
    if (!doc.headings.some((h) => h.slug === slugOf(name))) return name;
  }
};

function mergeItems(doc: TodoDoc, m: { items: string[]; title: string; details?: string }): string {
  const at = [...new Set(m.items)].map((id) => {
    const i = doc.rows.findIndex((r) => r.id === id);
    if (i < 0) throw new TodoError(`There is no item ${id} in TODO.md.`);
    return i;
  });
  if (at.length < 2) throw new TodoError('Merging needs two or more items.');
  const rows = at.map((i) => doc.rows[i]);
  const done = rows.find((r) => r.status === 'done');
  if (done) throw new TodoError(`"${done.title}" is Done: finished items stay as they are.`);
  const solutions = [...new Set(rows.map((r) => r.solution).filter(Boolean))];
  const status = rows.some((r) => r.status === 'in_progress') ? 'in_progress' : rows.some((r) => r.status === 'backlog') ? 'backlog' : 'review';
  // The originals stay, word for word, unless the new text has every character of them: links, images and code too.
  const fold = (s: string) => s.replace(/\*\*/g, '').replace(/\s+/g, ' ').replace(/[.\s]+$/, '').toLowerCase();
  const merged = fold(newTask(m.title, m.details));
  const others = (r: TodoRow) => r.cells.flatMap((cell, c) => {
    const t = doc.tables[r.table];
    const value = c === t.statusCol || c === t.taskCol || c === t.solutionCol ? '' : doc.text.slice(cell.start, cell.end).trim();
    return value ? [`${plainText(t.names[c] ?? 'Also')}: ${unescapePipes(value)}`] : [];
  });
  const lost = rows.some((r, i) => !merged.includes(fold(r.raw)) || (i > 0 && others(r).length > 0));
  const name = lost ? uniqueHeading(doc, `Merged: ${plainText(m.title)}`) : null;
  // Links to notes also go on the item itself: that is where its builder looks for them.
  const notes = rows.flatMap((r) => linksIn(r.raw).filter((l) => l.target.startsWith('#') && l.raw.startsWith('[')).map((l) => l.raw)).join(' ');
  const details = [keepLinks(notes, m.details ?? ''), name ? `[Original items](#${slugOf(name)})` : ''].filter(Boolean).join(' ');
  let d = parseTodo(editRow(doc, at[0], { raw: newTask(m.title, details), status, ...(solutions.length ? { solution: solutions.join('\n') } : {}) }));
  const keep = rows[0].id!;
  for (const r of rows.slice(1)) d = parseTodo(removeRow(d, d.rows.findIndex((x) => x.id === r.id)));
  if (!name) return d.text;
  const home = d.rows.find((r) => r.id === keep)!;
  const under = d.tables[home.table].section;
  return insertBlock(d, under ? bodyEnd(d, under) : d.headings[0]?.start ?? d.text.length,
    [`#### ${name}`, '', ...rows.map((r) => `- ${[`${r.rawStatus || 'Open'}: ${unescapePipes(r.raw)}`, ...(r.solution ? [`Solution: ${r.solution.replace(/\n/g, '<br>')}`] : []), ...others(r)].join(' · ')}`)]);
}

function orderRows(doc: TodoDoc, order: string[]): string {
  const rank = new Map(order.map((id, i) => [id, i]));
  let { text } = doc;
  const tables = doc.tables.map((_, t) => doc.rows.filter((r) => r.table === t && r.id && rank.has(r.id)));
  for (const slots of tables.reverse()) {
    const sorted = [...slots].sort((a, b) => rank.get(a.id!)! - rank.get(b.id!)!);
    for (let i = slots.length - 1; i >= 0; i--) text = splice(text, slots[i].line, doc.text.slice(sorted[i].line.start, sorted[i].line.end));
  }
  return text;
}

const CHECKBOX = /^[-*+][ \t]+\[([ xX])\][ \t]+(.*)$/;

/** The checkboxes right under a heading as a table. What is nested under one moves to a details heading it links to. */
function convertChecklist(doc: TodoDoc, name: string): string {
  const heading = findHeading(doc, name);
  if (!heading) throw new TodoError(`There is no section "${name}" in TODO.md.`);
  if (noteSlugs(doc).has(heading.slug)) throw new TodoError(`"${plainText(heading.text)}" holds the steps of an item, so its checkboxes stay there.`);
  const end = bodyEnd(doc, heading);
  const lines = linesOf(doc.text).filter((l) => l.start >= heading.bodyStart && l.start < end);
  const runs: { from: number; to: number; items: { done: boolean; text: string; nested: string[] }[] }[] = [];
  let run: (typeof runs)[number] | null = null;
  let fenced: boolean | null = null;
  for (const l of lines) {
    const m = l.off ? null : CHECKBOX.exec(l.text);
    if (m) {
      if (!run) runs.push(run = { from: l.start, to: l.next, items: [] });
      run.items.push({ done: m[1] !== ' ', text: m[2], nested: [] });
      run.to = l.next;
      continue;
    }
    const item = run?.items.at(-1);
    if (!run || !item) continue;
    // A code block belongs to the item when its first line is indented under it.
    if (!l.off) fenced = null;
    else fenced ??= /^\s/.test(l.text);
    if (fenced ?? (/^\s/.test(l.text) || !l.text.trim())) item.nested.push(l.text);
    // A plain line straight after an item is the rest of its paragraph; after a blank line it is something else.
    else if (!item.nested.length && !l.off) item.text += ` ${l.text.trim()}`;
    else { run = null; continue; }
    run.to = l.next;
  }
  if (!runs.length) throw new TodoError(`"${plainText(heading.text)}" has no checkboxes to convert.`);
  // In a cell a pipe needs a backslash; one that has it already reads the same there.
  const cell = (s: string) => s.trim().replace(/(\\*)\|/g, (all, slashes: string) => (slashes.length % 2 ? all : `${slashes}\\|`));
  let scan = doc;
  const used = new Set(doc.rows.flatMap((r) => (r.id ? [r.id] : [])));
  const notes: string[] = [];
  const tables = runs.map(({ items }) => [...TABLE_HEAD, ...items.map((item) => {
    while (item.nested.length && !item.nested.at(-1)!.trim()) item.nested.pop();
    const id = newRowId(used);
    used.add(id);
    let link = '';
    if (item.nested.length) {
      const title = uniqueHeading(scan, splitTask(cell(item.text)).title.slice(0, 80));
      const indent = Math.min(...item.nested.filter((l) => l.trim()).map((l) => /^\s*/.exec(l)![0].length));
      notes.push(...(notes.length ? [''] : []), `#### ${title}`, '', ...item.nested.map((l) => l.slice(Math.min(indent, /^\s*/.exec(l)![0].length))));
      scan = parseTodo(`${scan.text}\n\n#### ${title}\n`);
      link = ` [Details](#${slugOf(title)})`;
    }
    return `| ${item.done ? 'Done' : 'Open'} | ${cell(item.text)}${link} <!-- id:${id} --> | |`;
  })]);
  // The details go to the end of the section, so the text between the lists stays in it. From the bottom up, so the
  // places above stay right.
  let { text } = doc;
  if (notes.length) text = insertBlock({ eol: doc.eol, text }, end, notes);
  for (let i = runs.length - 1; i >= 0; i--) text = insertBlock({ eol: doc.eol, text: splice(text, { start: runs[i].from, end: runs[i].to }, '') }, runs[i].from, tables[i]);
  return text;
}

/** Every row must have its id in the file first (stampIds). */
export function cleanUp(text: string, c: TodoCleanup): string {
  let doc = parseTodo(text);
  for (const name of c.convert ?? []) doc = parseTodo(convertChecklist(doc, name));
  for (const m of c.merge ?? []) doc = parseTodo(mergeItems(doc, m));
  return c.order?.length ? orderRows(doc, c.order) : doc.text;
}
