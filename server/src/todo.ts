import type { TaskStatus } from 'shared';

/** Reads and edits a project's TODO.md (stage 53). Plain functions on text: no files, no database.
 *
 *  The shared TODO format is a `| Status | Task | Solution |` table per section. An edit changes only the cells of the
 *  row concerned and keeps every other byte: headings, prose, escaped pipes, other tables, old checklists, line ends.
 *  A row's fixed id is a hidden comment at the end of its Task cell: `<!-- id:ab12cd -->`. */

export interface TodoHeading { level: number; text: string; slug: string; start: number; bodyStart: number }

interface Span { start: number; end: number }

export interface TodoTable {
  /** The heading it sits under, or null above the first one. */
  section: TodoHeading | null;
  statusCol: number; taskCol: number; solutionCol: number; columns: number;
  /** Where its last line starts, and where that line's text ends (before the line end). */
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

/** A change that can't be made, with a reason to show the user. */
export class TodoError extends Error {}

const STATUS_WORDS: Record<TaskStatus, string> = { backlog: 'Open', in_progress: 'Partial', review: 'Blocked', done: 'Done' };
const WORD_STATUS: Record<string, TaskStatus> = { open: 'backlog', partial: 'in_progress', blocked: 'review', done: 'done' };
export const todoWord = (s: TaskStatus) => STATUS_WORDS[s];
/** A word we don't know shows in To-do; the cell is only rewritten when the card is moved. */
export const todoStatus = (word: string): TaskStatus => WORD_STATUS[word.replace(/[*_`]/g, '').trim().toLowerCase()] ?? 'backlog';

// ---- cells

/** The id comment, not one shown as code (`<!-- id:… -->` between backticks). */
const ID = /(?<!`)<!--\s*id:([\w-]+)\s*-->(?!`)/g;

const unescapePipes = (s: string) => s.replace(/\\([\\|])/g, (m, c: string) => (c === '|' ? '|' : m));
/** Escapes the pipes that aren't escaped yet. */
function escapePipes(s: string): string {
  return s.replace(/(\\*)\|/g, (_m, slashes: string) => `${slashes}${slashes.length % 2 ? '\\' : ''}\\|`);
}

/** Text as one table cell. */
export const toCell = (s: string) => escapePipes(s.replace(ID, '').trim().replace(/[ \t]*\r?\n/g, '<br>'));
const fromCell = (s: string) => unescapePipes(s).replace(/<br\s*\/?>/gi, '\n').trim();

/** Inline markdown as plain words, for a card's title. */
export function plainText(s: string): string {
  return unescapePipes(s).replace(/<br\s*\/?>/gi, ' ').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\*\*|__|~~|`/g, '').replace(/\s+/g, ' ').trim();
}

/** The cells of a table line, as spans between its pipes (an escaped pipe is text). */
function splitCells(text: string, line: Span): Span[] {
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

/** The Task cell with a new title or details; the part that isn't changed keeps its bytes. */
function composeTask(raw: string, patch: { title?: string; details?: string }): string {
  const cur = splitTask(raw);
  const title = patch.title === undefined ? cur.title : patch.title.replace(/\s+/g, ' ').trim();
  const rest = patch.details === undefined ? cur.rest : toCell(patch.details);
  const isBold = cur.lead.startsWith('**') && cur.lead.endsWith('**');
  const dot = /[.:,;]\**$/.exec(cur.lead)?.[0][0] ?? '';
  const lead = patch.title === undefined ? cur.lead : isBold ? `**${toCell(title)}${dot}**` : `${toCell(title)}${cur.rest ? dot : ''}`;
  const kept = rest ? `${lead}${cur.sep.trim() || cur.sep ? cur.sep : ' '}${rest}` : lead;
  const back = splitTask(kept);
  if (sameText(back.title, trimTitle(toCell(title))) && sameText(fromCell(back.rest), fromCell(rest))) return kept;
  // The plain form wouldn't read back as this title and these details: a bold title always does.
  const name = toCell(title).replace(/\*\*/g, '');
  return `**${name}${/[.!?:]$/.test(name) ? '' : '.'}**${rest ? ` ${rest}` : ''}`;
}

// ---- parsing

const DELIMITER = /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;
const HEADING = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;

/** GitHub's anchor for a heading. */
const slugOf = (s: string) => plainText(s).toLowerCase().replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, '').trim().replace(/\s/g, '-');

interface Line extends Span { next: number; text: string; /** Inside a code fence or a comment block. */ off: boolean }

function linesOf(text: string): Line[] {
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
    const names = splitCells(text, line).map((c) => text.slice(c.start, c.end).replace(/[*_`]/g, '').trim().toLowerCase());
    if (splitCells(text, under).length !== names.length) continue;
    const table: TodoTable = {
      section, statusCol: names.indexOf('status'), taskCol: names.indexOf('task'), solutionCol: names.indexOf('solution'), columns: names.length, lastEnd: under.end,
    };
    const ours = table.statusCol >= 0 && table.taskCol >= 0;
    let j = i + 2;
    for (; j < lines.length; j++) {
      const l = lines[j];
      if (l.off || !l.text.trim() || HEADING.test(l.text) || /^ {0,3}>/.test(l.text) || !l.text.includes('|')) break;
      table.lastEnd = l.end;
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
const bodyEnd = (doc: TodoDoc, h: TodoHeading) => doc.headings[doc.headings.indexOf(h) + 1]?.start ?? doc.text.length;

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

/** New details with the links to notes the old rows had, so a rewrite by the Manager never cuts an item off from its notes. */
export function keepNoteLinks(rows: readonly TodoRow[], details: string): string {
  const links = rows.flatMap((r) => r.raw.match(/\[[^\]]*\]\(#[^)\s]+\)/g) ?? []);
  const lost = [...new Set(links)].filter((l) => !details.includes(l.slice(l.indexOf('](#') + 1)));
  return [details.trim(), ...lost].filter(Boolean).join(' ');
}

const norm = (s: string) => plainText(s).replace(/^#+\s*/, '').toLowerCase();
export const findHeading = (doc: TodoDoc, name: string) => doc.headings.find((h) => norm(h.text) === norm(name) || h.slug === name.replace(/^#/, ''));

// ---- ids

/** What the app remembers of a row it has seen (its card). */
export interface KnownRow { id: string; title: string; details: string }

export function newRowId(used: ReadonlySet<string>): string {
  for (;;) {
    const id = Math.random().toString(36).slice(2, 8).padEnd(6, '0');
    if (!used.has(id)) return id;
  }
}

const words = (s: string) => new Set(s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
function alike(a: string, b: string): number {
  const x = words(a), y = words(b);
  const shared = [...x].filter((w) => y.has(w)).length;
  return shared / Math.max(1, x.size + y.size - shared);
}

/** One id per row, in file order. An id in the file counts; a copied row (the same id twice) keeps it only where the text
 *  still fits the card. A row without one takes the id of the card it was: the same text first, then nearly the same
 *  (a tool that rewrote the row and dropped the comment). What is left is new. */
export function assignIds(rows: readonly TodoRow[], known: readonly KnownRow[]): string[] {
  const ids: (string | null)[] = rows.map(() => null);
  const byId = new Map(known.map((k) => [k.id, k]));
  const groups = new Map<string, number[]>();
  rows.forEach((r, i) => { if (r.id) groups.set(r.id, [...(groups.get(r.id) ?? []), i]); });
  for (const [id, at] of groups) {
    const card = byId.get(id);
    const keeper = (card && (at.find((i) => rows[i].title === card.title && rows[i].details === card.details) ?? at.find((i) => rows[i].title === card.title))) ?? at[0];
    ids[keeper] = id;
  }
  const used = new Set([...known.map((k) => k.id), ...groups.keys()]);
  const free = known.filter((k) => !groups.has(k.id));
  const claim = (i: number, k: KnownRow | undefined) => { if (k) { ids[i] = k.id; free.splice(free.indexOf(k), 1); } };
  const rest = () => rows.flatMap((r, i) => (ids[i] === null ? [{ r, i }] : []));
  for (const { r, i } of rest()) claim(i, free.find((k) => k.title === r.title && k.details === r.details));
  for (const { r, i } of rest()) claim(i, free.find((k) => k.title === r.title));
  for (const { r, i } of rest()) {
    const best = free.map((k) => ({ k, score: alike(`${k.title} ${k.details}`, `${r.title} ${r.details}`) })).sort((a, b) => b.score - a.score)[0];
    if (best && best.score >= 0.5) claim(i, best.k);
  }
  return ids.map((id) => { const out = id ?? newRowId(used); used.add(out); return out; });
}

// ---- edits: each takes text and gives the new text

export interface RowPatch { status?: TaskStatus; title?: string; details?: string; solution?: string; id?: string }

const splice = (text: string, at: Span, put: string) => text.slice(0, at.start) + put + text.slice(at.end);

/** The same row with some cells changed. */
export function editRow(doc: TodoDoc, index: number, patch: RowPatch): string {
  const row = doc.rows[index];
  const table = doc.tables[row.table];
  const changes: { col: number; value: string }[] = [];
  if (patch.status !== undefined && (patch.status !== row.status || !row.rawStatus)) changes.push({ col: table.statusCol, value: todoWord(patch.status) });
  const textChanged = (patch.title !== undefined && patch.title !== row.title) || (patch.details !== undefined && patch.details !== row.details);
  const id = patch.id ?? row.id;
  if (textChanged || id !== row.id) {
    const raw = textChanged ? composeTask(row.raw, { title: patch.title === row.title ? undefined : patch.title, details: patch.details === row.details ? undefined : patch.details }) : row.raw;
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

function setCell(text: string, row: TodoRow, col: number, value: string): string {
  const cell = row.cells[col];
  if (!cell) {
    // A short row: fill up to the column.
    const line = text.slice(row.line.start, row.line.end);
    const closed = /\|\s*$/.test(line) && !/\\\|\s*$/.test(line);
    const missing = col - row.cells.length;
    return splice(text, { start: row.line.end, end: row.line.end }, `${closed ? '' : ' |'}${' |'.repeat(missing)} ${value} |`);
  }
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
const rowLine = (r: NewRow, id: string) => {
  const raw = composeTask(toCell(r.title.replace(/\s+/g, ' ')), r.details?.trim() ? { details: r.details } : {});
  return { status: todoWord(r.status ?? 'backlog'), task: `${raw} <!-- id:${id} -->`, solution: toCell(r.solution ?? '') };
};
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
function insertBlock(doc: TodoDoc, at: number, lines: string[]): string {
  const { eol, text } = doc;
  const before = text.slice(0, at);
  const after = text.slice(at);
  const gap = !before.trim() ? '' : /\n\r?\n$/.test(before) ? '' : before.endsWith('\n') ? eol : `${eol}${eol}`;
  return `${before}${gap}${lines.join(eol)}${eol}${after.trim() ? eol : ''}${after}`;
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
  const base = title.replace(/[#|]/g, '').trim();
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
  const text = `${plainText(m.title)} ${m.details ?? ''}`;
  // The originals, word for word, unless the new text already says all of it.
  const lost = rows.some((r) => !norm(text).includes(norm(r.raw)));
  const name = lost ? uniqueHeading(doc, `Merged: ${plainText(m.title)}`) : null;
  const details = [keepNoteLinks(rows, m.details ?? ''), name ? `[Original items](#${slugOf(name)})` : ''].filter(Boolean).join(' ');
  let d = parseTodo(editRow(doc, at[0], { title: plainText(m.title), details, status, ...(solutions.length ? { solution: solutions.join('\n') } : {}) }));
  const keep = rows[0].id!;
  for (const r of rows.slice(1)) d = parseTodo(removeRow(d, d.rows.findIndex((x) => x.id === r.id)));
  if (!name) return d.text;
  const home = d.rows.find((r) => r.id === keep)!;
  const under = d.tables[home.table].section;
  return insertBlock(d, under ? bodyEnd(d, under) : d.headings[0]?.start ?? d.text.length,
    [`#### ${name}`, '', ...rows.map((r) => `- ${r.rawStatus || 'Open'}: ${unescapePipes(r.raw)}`)]);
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
  const end = bodyEnd(doc, heading);
  const lines = linesOf(doc.text).filter((l) => l.start >= heading.bodyStart && l.start < end);
  const first = lines.findIndex((l) => !l.off && CHECKBOX.test(l.text));
  if (first < 0) throw new TodoError(`"${plainText(heading.text)}" has no checkboxes to convert.`);
  const items: { done: boolean; text: string; nested: string[] }[] = [];
  let i = first;
  for (; i < lines.length; i++) {
    const m = lines[i].off ? null : CHECKBOX.exec(lines[i].text);
    if (m) { items.push({ done: m[1] !== ' ', text: m[2], nested: [] }); continue; }
    const item = items.at(-1)!;
    if (lines[i].off || /^\s/.test(lines[i].text) || !lines[i].text.trim()) { item.nested.push(lines[i].text); continue; }
    // A plain line straight after an item is the rest of its paragraph; after a blank line it is something else.
    if (item.nested.length) break;
    item.text += ` ${lines[i].text.trim()}`;
  }
  let scan = doc;
  const used = new Set(doc.rows.flatMap((r) => (r.id ? [r.id] : [])));
  const table = [...TABLE_HEAD];
  const notes: string[] = [];
  for (const item of items) {
    while (item.nested.length && !item.nested.at(-1)!.trim()) item.nested.pop();
    const id = newRowId(used);
    used.add(id);
    let link = '';
    if (item.nested.length) {
      const title = uniqueHeading(scan, splitTask(escapePipes(item.text)).title.slice(0, 80));
      const indent = Math.min(...item.nested.filter((l) => l.trim()).map((l) => /^\s*/.exec(l)![0].length));
      notes.push('', `#### ${title}`, '', ...item.nested.map((l) => l.slice(Math.min(indent, /^\s*/.exec(l)![0].length))));
      scan = parseTodo(`${scan.text}\n\n#### ${title}\n`);
      link = ` [Details](#${slugOf(title)})`;
    }
    table.push(`| ${item.done ? 'Done' : 'Open'} | ${escapePipes(item.text.trim())}${link} <!-- id:${id} --> | |`);
  }
  const from = lines[first].start;
  const to = i < lines.length ? lines[i].start : end;
  const before = doc.text.slice(0, from);
  const after = doc.text.slice(to);
  const gap = /\n\r?\n$/.test(before) || !before ? '' : doc.eol;
  return `${before}${gap}${[...table, ...notes].join(doc.eol)}${doc.eol}${after ? doc.eol : ''}${after}`;
}

/** Every row must have its id in the file first (stampIds). */
export function cleanUp(text: string, c: TodoCleanup): string {
  let doc = parseTodo(text);
  for (const name of c.convert ?? []) doc = parseTodo(convertChecklist(doc, name));
  for (const m of c.merge ?? []) doc = parseTodo(mergeItems(doc, m));
  return c.order?.length ? orderRows(doc, c.order) : doc.text;
}

// ---- the first merge of two laptops' files

const FURTHER: TaskStatus[] = ['backlog', 'review', 'in_progress', 'done'];

/** `base` with everything `other` has that it lacks: rows, sections and prose. The same item in both keeps the status
 *  that is further along; one whose text or solution differs is kept twice rather than losing either. */
export function mergeTodos(base: string, other: string): string {
  if (!base.trim() || !other.trim() || base === other) return base.trim() ? base : other;
  let doc = parseTodo(base);
  const theirs = parseTodo(other);
  const same = (a: TodoRow, b: TodoRow) => a.raw === b.raw;
  const missing = new Set<TodoRow>();
  for (const r of theirs.rows) {
    const i = doc.rows.findIndex((x) => same(x, r) && (!x.solution || !r.solution || x.solution === r.solution));
    if (i < 0) { missing.add(r); continue; }
    const mine = doc.rows[i];
    const patch: RowPatch = {};
    if (FURTHER.indexOf(r.status) > FURTHER.indexOf(mine.status)) patch.status = r.status;
    if (!mine.solution && r.solution && doc.tables[mine.table].solutionCol >= 0) patch.solution = r.solution;
    if (Object.keys(patch).length) doc = parseTodo(editRow(doc, i, patch));
  }
  const blocks = (s: string) => s.split(/\r?\n[ \t]*(?:\r?\n)+/).map((b) => b.replace(/^\s*\n|\s+$/g, '')).filter((b) => b.trim());
  const have = new Set(blocks(base));
  const parts = [null, ...theirs.headings].map((h, i) => ({ h, start: h ? h.start : 0, body: h ? h.bodyStart : 0, end: theirs.headings[i]?.start ?? theirs.text.length }));
  for (const p of parts) {
    const rows = theirs.rows.filter((r) => missing.has(r) && r.line.start >= p.start && r.line.start < p.end);
    const isTable = (b: string) => /^\s*\|?.*\|.*\n\s*\|?[ \t]*:?-+/.test(b) && parseTodo(b).tables.length > 0;
    const prose = blocks(theirs.text.slice(p.body, p.end)).filter((b) => !have.has(b) && !isTable(b));
    const mine = p.h && findHeading(doc, p.h.text);
    if (!rows.length && !prose.length && (!p.h || mine)) continue;
    const add = [...(p.h && !mine ? [`${'#'.repeat(p.h.level)} ${p.h.text}`] : []), ...prose].join(`${doc.eol}${doc.eol}`);
    const table = mine && rows.length ? doc.tables.find((t) => t.section === mine) : undefined;
    if (table) {
      // Their rows go into the same section's table, cell by cell.
      for (const r of rows) {
        const used = new Set(doc.rows.flatMap((x) => (x.id ? [x.id] : [])));
        doc = parseTodo(addRawRow(doc, p.h!.text, r, r.id && !used.has(r.id) ? r.id : null));
      }
    }
    const lines = [...(add ? [add] : []), ...(!table && rows.length ? [...(add ? [''] : []), ...TABLE_HEAD, ...rows.map((r) => {
      const used = new Set(doc.rows.flatMap((x) => (x.id ? [x.id] : [])));
      return rawLine(r, r.id && !used.has(r.id) ? r.id : null);
    })] : [])];
    if (!lines.length) continue;
    const here = p.h && findHeading(doc, p.h.text);
    doc = parseTodo(insertBlock(doc, here ? bodyEnd(doc, here) : doc.text.length, lines));
  }
  return doc.text;
}

const rawLine = (r: TodoRow, id: string | null) => `| ${r.rawStatus || 'Open'} | ${r.raw}${id ? ` <!-- id:${id} -->` : ''} | ${r.solution ? `${toCell(r.solution)} ` : ''}|`;
function addRawRow(doc: TodoDoc, section: string, r: TodoRow, id: string | null): string {
  const heading = findHeading(doc, section)!;
  const table = doc.tables.find((t) => t.section === heading)!;
  const own = Array.from({ length: table.columns }, (_, i) => (i === table.statusCol ? r.rawStatus || 'Open' : i === table.taskCol ? `${r.raw}${id ? ` <!-- id:${id} -->` : ''}` : i === table.solutionCol ? toCell(r.solution) : ''));
  return splice(doc.text, { start: table.lastEnd, end: table.lastEnd }, `${doc.eol}| ${own.map((c) => (c ? `${c} ` : '')).join('| ')}|`);
}
