import type { TaskStatus } from 'shared';
import { bodyEnd, columnKey, editRow, fillLine, ID, insertBlock, knownWord, linesOf, parseTodo, sectionEnd, setCell, splice, splitCells, type TodoDoc, type TodoRow, type TodoTable } from './todo.ts';

/** The first merge of two laptops' TODO.md files (stage 53). The promise: everything in either file is in the result.
 *
 *  The same item in both stays once, with the status that is further along and the other file's values in its empty
 *  cells. A column only one of them has is added to the table. What can't be one row stays as two, what can't go into a
 *  table stays in a table of its own, and text goes in whole blocks, so a code block is never cut. The result is checked
 *  against both files at the end; if anything were missing, the two files are put one after the other instead. */
export function mergeTodos(base: string, other: string): string {
  if (!base.trim() || !other.trim() || base === other) return base.trim() ? base : other;
  const eol = /\r\n/.test(base) ? '\r\n' : '\n';
  const theirs = other.replace(/^﻿/, '').replace(/\r?\n/g, eol);
  const merged = merge(base, parseTodo(theirs));
  if (holds(merged, parseTodo(base), parseTodo(theirs))) return merged;
  // An unclosed code block would swallow what comes after it, so that file goes last.
  const [first, last] = open(base) ? [theirs, base] : [base, theirs];
  return `${first.trimEnd()}${eol}${eol}${last}`;
}

const FURTHER: TaskStatus[] = ['backlog', 'review', 'in_progress', 'done'];
const clean = (s: string) => s.replace(ID, '').trim();
const open = (text: string) => { const last = linesOf(text).at(-1); return !!last?.off && !/^ {0,3}(`{3,}|~{3,}|.*-->)[ \t]*$/.test(last.text); };

const cellAt = (doc: TodoDoc, r: Pick<TodoRow, 'cells'>, c: number) => (r.cells[c] ? doc.text.slice(r.cells[c].start, r.cells[c].end).trim() : '');
/** A row's values outside Status and Task, by column. */
function values(doc: TodoDoc, r: TodoRow): { name: string; key: string; value: string }[] {
  const t = doc.tables[r.table];
  return t.names.flatMap((name, c) => {
    const value = c === t.statusCol || c === t.taskCol ? '' : cellAt(doc, r, c);
    return value ? [{ name, key: columnKey(name), value }] : [];
  });
}
const colOf = (t: TodoTable, key: string) => t.names.findIndex((n) => columnKey(n) === key);

/** The table with one more column, or null when a line already has more cells than the table has columns. */
function widen(doc: TodoDoc, table: number, name: string): TodoDoc | null {
  const t = doc.tables[table];
  const counts = t.lines.map((l) => splitCells(doc.text, l).length);
  if (counts.some((n) => n > t.columns)) return null;
  let { text } = doc;
  for (let i = t.lines.length - 1; i >= 0; i--) text = fillLine(text, t.lines[i], counts[i], t.columns, i === 0 ? name : i === 1 ? '---' : '');
  return parseTodo(text);
}

/** The heading above a heading that it belongs to, as an index; -1 for none. */
function parentOf(doc: TodoDoc, i: number): number {
  for (let k = i - 1; k >= 0; k--) if (doc.headings[k].level < doc.headings[i].level) return k;
  return -1;
}

/** Which of our headings each of theirs is, by its place under its parents, else by its text when only one fits. */
function matchSections(ours: TodoDoc, theirs: TodoDoc): Map<number, number> {
  const keys = (doc: TodoDoc) => {
    const seen = new Map<string, number>();
    return doc.headings.map((_, i) => {
      const path: string[] = [];
      for (let k = i; k >= 0; k = parentOf(doc, k)) path.unshift(`${doc.headings[k].level} ${doc.headings[k].text}`);
      const key = path.join('\n');
      seen.set(key, (seen.get(key) ?? 0) + 1);
      return `${key}\n${seen.get(key)}`;
    });
  };
  const mine = keys(ours);
  const out = new Map<number, number>([[-1, -1]]);
  const taken = new Set<number>();
  const pair = (a: number, b: number) => { if (b >= 0) { out.set(a, b); taken.add(b); } };
  keys(theirs).forEach((key, i) => pair(i, mine.indexOf(key)));
  theirs.headings.forEach((h, i) => {
    if (out.has(i)) return;
    const same = ours.headings.flatMap((x, k) => (!taken.has(k) && x.level === h.level && x.text === h.text ? [k] : []));
    if (same.length === 1) pair(i, same[0]);
  });
  return out;
}

/** Blocks of text: what stands between blank lines, with code blocks, comments and indented text kept whole. */
function blocksOf(text: string): string[] {
  const out: string[] = [];
  let block: string[] = [];
  const lines = linesOf(text);
  const end = () => { const b = block.join('\n').trimEnd(); if (b.trim()) out.push(b); block = []; };
  lines.forEach((l, i) => {
    if (l.off || l.text.trim()) { block.push(l.text); return; }
    if (!block.length) return;
    const next = lines.slice(i + 1).find((x) => x.off || x.text.trim());
    if (next && /^(\s{2,}|\t)/.test(next.text)) block.push(l.text);
    else end();
  });
  end();
  return out;
}

/** The text of one section without its TODO tables, in pieces, each with where it starts. */
function textOf(doc: TodoDoc, from: number, to: number): { start: number; text: string }[] {
  const out: { start: number; text: string }[] = [];
  let at = from;
  for (const t of doc.tables) {
    if (t.lines[0].start < from || t.lines[0].start >= to) continue;
    out.push({ start: at, text: doc.text.slice(at, t.lines[0].start) });
    at = t.lastEnd;
  }
  return [...out, { start: at, text: doc.text.slice(at, to) }];
}
const bodyOf = (doc: TodoDoc, i: number) => (i < 0 ? { from: 0, to: doc.headings[0]?.start ?? doc.text.length } : { from: doc.headings[i].bodyStart, to: bodyEnd(doc, doc.headings[i]) });
const allBlocks = (doc: TodoDoc) => [-1, ...doc.headings.keys()].flatMap((i) => { const b = bodyOf(doc, i); return textOf(doc, b.from, b.to).flatMap((p) => blocksOf(p.text)); });

function merge(base: string, theirs: TodoDoc): string {
  let doc = parseTodo(base);
  const sections = matchSections(doc, theirs);
  const sectionOf = (d: TodoDoc, t: TodoTable) => (t.section ? d.headings.indexOf(t.section) : -1);
  /** A table line for comparing: its cells, without the empty ones at the end. */
  const lineText = (d: TodoDoc, l: { start: number; end: number }) => splitCells(d.text, l).map((c) => clean(d.text.slice(c.start, c.end))).join(' | ').replace(/[\s|]+$/, '');
  const ourLines = new Set(doc.tables.flatMap((t) => t.lines.slice(2).map((l) => lineText(doc, l))));
  const taken = new Set<number>();
  // Their rows that become rows of one of our tables, and their lines that stay in a table of their own.
  const rows: { row: TodoRow; table: number }[] = [];
  const own = new Map<number, { start: number; end: number }[]>();

  /** Makes room for these columns in one of our tables. Row numbers stay the same. */
  const makeRoom = (table: number, cols: { name: string; key: string }[]) => {
    let next: TodoDoc | null = doc;
    for (const c of cols) if (next && colOf(next.tables[table], c.key) < 0) next = widen(next, table, c.name);
    if (next) doc = next;
    return !!next;
  };

  // Two rows can only be the same item when they are in the same section: "Add tests" under Cart and under Search are two
  // items. (One that was moved on one laptop shows twice, which loses nothing.) Rows that are the same in both files pair
  // up first. Of what is left, only a text that the section has once in each file can be the same item with another
  // status or solution: with more of them there is no telling which is which, so all stay.
  const ourSection = (r: TodoRow) => sectionOf(doc, doc.tables[r.table]);
  const theirSection = (r: TodoRow) => sections.get(sectionOf(theirs, theirs.tables[r.table]));
  const full = (d: TodoDoc, r: TodoRow) => JSON.stringify([r.raw, r.rawStatus || 'Open', values(d, r).map((x) => [x.key, x.value]).sort()]);
  const exact = new Map<TodoRow, number>();
  for (const r of theirs.rows) {
    const key = full(theirs, r);
    const i = doc.rows.findIndex((mine, k) => !taken.has(k) && ourSection(mine) === theirSection(r) && full(doc, mine) === key);
    if (i >= 0) { taken.add(i); exact.set(r, i); }
  }
  const single = new Set(theirs.rows.filter((r) => !exact.has(r)
    && theirs.rows.filter((x) => x.raw === r.raw && theirSection(x) === theirSection(r)).length === 1
    && doc.rows.filter((x) => x.raw === r.raw && ourSection(x) === theirSection(r)).length === 1));

  theirs.tables.forEach((t, ti) => {
    const keys = t.names.map(columnKey);
    const keep = (line: { start: number; end: number }) => own.set(ti, [...(own.get(ti) ?? []), line]);
    const here = sections.get(sectionOf(theirs, t));
    const target = () => (here === undefined ? -1 : doc.tables.findIndex((x) => sectionOf(doc, x) === here));
    // Their columns come along even when they are empty.
    const cols = t.names.map((name) => ({ name, key: columnKey(name) })).filter((c) => c.key);
    const hasCols = doc.tables.some((x) => sectionOf(doc, x) === here && cols.every((c) => colOf(x, c.key) >= 0));
    if (!hasCols && !(target() >= 0 && makeRoom(target(), cols)) && t.lines.length === 2) own.set(ti, []);
    for (const line of t.lines.slice(2)) {
      const row = theirs.rows.find((r) => r.line.start === line.start);
      if (row && exact.has(row) && row.cells.length <= t.columns) continue;
      if (!row || row.cells.length > t.columns || new Set(keys).size < keys.length || keys.includes('')) {
        // Not a plain row: an item without a task, or with more cells than columns.
        if (lineText(theirs, line).replace(/[|\s]/g, '') && !ourLines.has(lineText(theirs, line))) keep(line);
        continue;
      }
      const extra = values(theirs, row);
      const i = doc.rows.findIndex((mine, k) => {
        if (!single.has(row) || taken.has(k) || mine.raw !== row.raw || ourSection(mine) !== here) return false;
        if (mine.rawStatus !== row.rawStatus && !(knownWord(mine.rawStatus) && knownWord(row.rawStatus))) return false;
        return !extra.some((x) => { const c = colOf(doc.tables[mine.table], x.key); const v = c < 0 ? '' : cellAt(doc, mine, c); return v && v !== x.value; });
      });
      if (i >= 0 && makeRoom(doc.rows[i].table, extra)) {
        taken.add(i);
        for (const x of extra) {
          const c = colOf(doc.tables[doc.rows[i].table], x.key);
          if (!cellAt(doc, doc.rows[i], c)) doc = parseTodo(setCell(doc.text, doc.rows[i], c, x.value));
        }
        if (FURTHER.indexOf(row.status) > FURTHER.indexOf(doc.rows[i].status)) doc = parseTodo(editRow(doc, i, { status: row.status }));
        continue;
      }
      const table = target();
      if (table >= 0 && makeRoom(table, extra)) rows.push({ row, table });
      else keep(line);
    }
  });

  // Everything new, with its place in our text as it is now; put in from the bottom up.
  const puts: { at: number; rank: number; depth: number; row?: string; block?: string }[] = [];
  const block = (at: number, rank: number, depth: number, text: string) => puts.push({ at, rank, depth, block: text });
  const used = new Set(doc.rows.flatMap((r) => (r.id ? [r.id] : [])));
  /** An id that is free stays; one of ours would join two items. */
  const ownId = (s: string) => s.replace(ID, (m, id: string) => { if (used.has(id)) return ''; used.add(id); return m; });
  for (const { row, table } of rows) {
    const t = doc.tables[table];
    const extra = new Map(values(theirs, row).map((x) => [x.key, x.value]));
    const cells = t.names.map((name, c) => (c === t.statusCol ? row.rawStatus || 'Open' : c === t.taskCol ? ownId(cellAt(theirs, row, theirs.tables[row.table].taskCol)).trim() : extra.get(columnKey(name)) ?? ''));
    puts.push({ at: t.lastEnd, rank: 0, depth: 0, row: `| ${cells.map((c) => (c ? `${c} ` : '')).join('| ')}|` });
  }
  const have = new Set(allBlocks(doc));
  const places = new Map<number, { at: number; depth: number }>();
  for (const i of [-1, ...theirs.headings.keys()]) {
    const mine = sections.get(i);
    const span = bodyOf(theirs, i);
    const parts = textOf(theirs, span.from, span.to).flatMap((p) => blocksOf(p.text).filter((b) => !have.has(b)).map((text) => ({ start: p.start, text })));
    theirs.tables.forEach((t, ti) => {
      const lines = own.get(ti);
      if (!lines || t.lines[0].start < span.from || t.lines[0].start >= span.to) return;
      parts.push({ start: t.lines[0].start, text: [...t.lines.slice(0, 2), ...lines].map((l) => ownId(theirs.text.slice(l.start, l.end)).trimEnd()).join('\n') });
    });
    parts.sort((a, b) => a.start - b.start);
    if (mine !== undefined) {
      for (const p of parts) block(bodyOf(doc, mine).to, 1, 0, p.text);
      continue;
    }
    // A section we don't have goes to the end of the one it belongs to, but before a bigger heading in it, which it
    // would fall under.
    const parent = parentOf(theirs, i);
    const under = sections.get(parent) ?? -1;
    const stop = under < 0 ? doc.text.length : sectionEnd(doc, doc.headings[under]);
    const bigger = doc.headings.slice(under + 1).find((h) => h.start < stop && h.level < theirs.headings[i].level);
    const place = places.get(parent) ?? { at: bigger?.start ?? stop, depth: under < 0 ? 0 : doc.headings[under].level };
    places.set(i, place);
    for (const text of [`${'#'.repeat(theirs.headings[i].level)} ${theirs.headings[i].text}`, ...parts.map((p) => p.text)]) block(place.at, 2, place.depth, text);
  }
  const order = puts.map((p, i) => ({ ...p, i })).sort((a, b) => a.at - b.at || a.rank - b.rank || b.depth - a.depth || a.i - b.i);
  let { text } = doc;
  while (order.length) {
    const { at, row } = order.at(-1)!;
    // Rows and blocks at the same place go in as one piece each, so their order and the blank lines come out right.
    const same: string[] = [];
    while (order.length && order.at(-1)!.at === at && (order.at(-1)!.row === undefined) === (row === undefined)) { const p = order.pop()!; same.unshift(p.row ?? p.block!); }
    text = row !== undefined ? splice(text, { start: at, end: at }, same.map((r) => `${doc.eol}${r}`).join(''))
      : insertBlock({ eol: doc.eol, text }, at, same.join('\n\n').split(/\r?\n/));
  }
  return text;
}

/** Whether a merge kept everything: each block of text whole, each cell, each heading, and in every section as many rows
 *  of each item. */
function holds(merged: string, ...sources: TodoDoc[]): boolean {
  const out = parseTodo(merged);
  const flat = merged.replace(ID, '').replace(/\r\n/g, '\n');
  const blocks = allBlocks(out);
  const count = (doc: TodoDoc, row: TodoRow) => doc.rows.filter((r) => r.raw === row.raw && r.section === row.section).length;
  const headings = new Set(out.headings.map((h) => h.text));
  return sources.every((doc) => allBlocks(doc).every((b) => blocks.includes(b) || blocks.some((x) => x.includes(b)))
    && doc.headings.every((h) => headings.has(h.text))
    && doc.rows.every((r) => count(out, r) >= count(doc, r))
    && doc.tables.every((t) => t.lines.slice(2).every((l) => splitCells(doc.text, l).every((c, i) => {
        const value = clean(doc.text.slice(c.start, c.end));
        return !value || (i === t.statusCol && knownWord(value)) || flat.includes(value);
      }))));
}
