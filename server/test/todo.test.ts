import { describe, expect, it } from 'vitest';
import { addRow, assignIds, cleanUp, countOpen, editRow, linkedNotes, mergeTodos, parseTodo, removeRow, stampIds, toCell } from '../src/todo.ts';

/** Everything that could go wrong in one file. */
const TRICKY = [
  '# TODO', '', 'Intro with a | pipe and `<!-- id:zzzzzz -->` in code.', '',
  '## Feedback — 2026-12-06', '',
  '| Status | Task | Solution |', '| --- | --- | --- |',
  '| Open | **Fix login.** Email `a\\|b` fails, see [Details](#login-details) <!-- id:aaaaaa --> | |',
  '| Partial | Renaming a card |Use the panel \\| menu. |',
  '|Blocked|No spaces here|waits|',
  '| done | Old thing',
  '', 'Prose after the table.', '',
  '```', '| Status | Task | Solution |', '| --- | --- | --- |', '| Open | In a code block | |', '```', '',
  '| Metric | Value |', '| --- | --- |', '| Open | 3 |', '',
  '## Legacy', '', '- [ ] First thing', '  - [ ] a step', '  more text', '- [x] Second | thing', '', 'After the list.', '',
  '#### Login details', '', '1. Reproduce it.', '', '##### Deeper', 'More.', '',
  '## 別の言語', '', '| Task | Owner | Status |', '|:--|:-:|--:|', '| 修正する | me | Open |',
].join('\n');

const at = (text: string, title: string) => { const doc = parseTodo(text); return { doc, i: doc.rows.findIndex((r) => r.title === title) }; };

describe('reading', () => {
  it('finds the rows of TODO tables only', () => {
    const doc = parseTodo(TRICKY);
    expect(doc.rows.map((r) => [r.status, r.title])).toEqual([
      ['backlog', 'Fix login'], ['in_progress', 'Renaming a card'], ['review', 'No spaces here'], ['done', 'Old thing'], ['backlog', '修正する'],
    ]);
    expect(doc.rows[0]).toMatchObject({ id: 'aaaaaa', details: 'Email `a|b` fails, see [Details](#login-details)', section: 'Feedback — 2026-12-06' });
    expect(doc.rows[1].solution).toBe('Use the panel | menu.');
    expect(countOpen(doc)).toBe(2);
  });

  it('reads the notes a row links to, with their sub-headings', () => {
    const doc = parseTodo(TRICKY);
    expect(linkedNotes(doc, doc.rows[0])).toEqual([{ heading: 'Login details', text: '1. Reproduce it.\n\n##### Deeper\nMore.' }]);
  });

  it('shows a long task by its first sentence', () => {
    const long = 'The sidebar lists every project and cuts long names, e.g. `My. Project` in a narrow window. Show them in full on hover, and keep the order.';
    const doc = parseTodo(`| Status | Task |\n| --- | --- |\n| Open | ${long} |\n`);
    expect(doc.rows[0].title).toBe('The sidebar lists every project and cuts long names, e.g. My. Project in a narrow window');
    expect(doc.rows[0].details).toBe('Show them in full on hover, and keep the order.');
  });
});

describe('writing one row', () => {
  /** The lines that differ. */
  const diff = (a: string, b: string) => b.split('\n').filter((l, i) => l !== a.split('\n')[i]);

  it('changes nothing when nothing changed', () => {
    const doc = parseTodo(TRICKY);
    doc.rows.forEach((r, i) => expect(editRow(doc, i, { status: r.status, title: r.title, details: r.details, solution: r.solution })).toBe(TRICKY));
  });

  it('changes only the cell concerned, with any line ends', () => {
    for (const text of [TRICKY, TRICKY.replaceAll('\n', '\r\n')]) {
      const { doc, i } = at(text, 'Fix login');
      const out = editRow(doc, i, { status: 'done' });
      expect(out).toBe(text.replace('| Open | **Fix', '| Done | **Fix'));
      const tight = at(text, 'No spaces here');
      expect(editRow(tight.doc, tight.i, { status: 'backlog' })).toBe(text.replace('|Blocked|', '|Open|'));
    }
  });

  it('edits the title and keeps the rest of the cell, and the other way round', () => {
    const a = at(TRICKY, 'Fix login');
    expect(diff(TRICKY, editRow(a.doc, a.i, { title: 'Fix sign-in | out' }))).toEqual([
      '| Open | **Fix sign-in \\| out.** Email `a\\|b` fails, see [Details](#login-details) <!-- id:aaaaaa --> | |']);
    expect(diff(TRICKY, editRow(a.doc, a.i, { details: 'One\n\n- two | three' }))).toEqual([
      '| Open | **Fix login.** One<br><br>- two \\| three <!-- id:aaaaaa --> | |']);
    const b = at(TRICKY, 'Renaming a card');
    const out = editRow(b.doc, b.i, { details: 'From the panel.', id: 'bbbbbb' });
    expect(diff(TRICKY, out)).toEqual(['| Partial | **Renaming a card.** From the panel. <!-- id:bbbbbb --> |Use the panel \\| menu. |']);
    expect(parseTodo(out).rows[1]).toMatchObject({ title: 'Renaming a card', details: 'From the panel.', id: 'bbbbbb' });
  });

  it('fills a short row, and reads back what was typed', () => {
    const { doc, i } = at(TRICKY, 'Old thing');
    expect(diff(TRICKY, editRow(doc, i, { solution: 'x' }))).toEqual(['| done | Old thing | x |']);
    for (const details of ['a | b', 'a \\| b', 'ends with \\', 'line\nline', '`x|y`', '<!-- id:cccccc --> sneaky']) {
      const row = parseTodo(editRow(doc, i, { details, id: 'dddddd' })).rows[3];
      expect(row.id).toBe('dddddd');
      expect(row.title).toBe('Old thing');
      expect(row.solution).toBe('');
      if (!details.includes('id:') && !details.includes('\\|')) expect(row.details).toBe(details);
    }
    expect(parseTodo(`|Status|Task|\n|-|-|\n| Open | ${toCell('a \\| b')} |`).rows).toHaveLength(1);
  });

  it('removes a row and nothing else', () => {
    const { doc, i } = at(TRICKY, 'No spaces here');
    expect(removeRow(doc, i)).toBe(TRICKY.replace('|Blocked|No spaces here|waits|\n', ''));
  });
});

describe('ids', () => {
  const table = (...rows: string[]) => `| Status | Task | Solution |\n| --- | --- | --- |\n${rows.map((r) => `| Open | ${r} | |`).join('\n')}\n`;
  const known = [{ id: 'aaaaaa', title: 'One', details: '' }, { id: 'bbbbbb', title: 'Two words here', details: '' }];

  it('gives new rows an id and stamps it without touching other rows', () => {
    const doc = parseTodo(TRICKY);
    const ids = assignIds(doc.rows, []);
    expect(new Set(ids).size).toBe(5);
    const out = stampIds(doc, ids);
    expect(parseTodo(out).rows.map((r) => r.id)).toEqual(ids);
    expect(out.replace(/ <!-- id:\w+ -->/g, '')).toBe(TRICKY.replace(/ <!-- id:aaaaaa -->/, ''));
    expect(stampIds(parseTodo(out), ids)).toBe(out);
  });

  it('gives a copied row an id of its own', () => {
    const doc = parseTodo(table('One, copied <!-- id:aaaaaa -->', 'One <!-- id:aaaaaa -->'));
    const ids = assignIds(doc.rows, known);
    expect(ids[1]).toBe('aaaaaa');
    expect(ids[0]).not.toBe('aaaaaa');
    expect(parseTodo(stampIds(doc, ids)).rows.map((r) => r.id)).toEqual(ids);
  });

  it('finds the card again when a tool dropped the id', () => {
    expect(assignIds(parseTodo(table('Two words here', 'One')).rows, known)).toEqual(['bbbbbb', 'aaaaaa']);
    expect(assignIds(parseTodo(table('Two more words here')).rows, known)).toEqual(['bbbbbb']);
    expect(assignIds(parseTodo(table('Something else')).rows, known)).not.toContain('aaaaaa');
  });
});

describe('adding a row', () => {
  it('starts a file, and adds to its only table', () => {
    const one = addRow(parseTodo(''), { title: 'First | thing', details: 'Why\nhow' }, 'aaaaaa');
    expect(one).toBe('# TODO\n\n| Status | Task | Solution |\n| --- | --- | --- |\n| Open | **First \\| thing.** Why<br>how <!-- id:aaaaaa --> | |\n');
    const two = addRow(parseTodo(one.trimEnd()), { title: 'Second', status: 'done' }, 'bbbbbb');
    expect(two).toBe(`${one}| Done | Second <!-- id:bbbbbb --> | |`);
  });

  it('uses the named section or today\'s feedback heading, and fits a table with other columns', () => {
    const now = new Date(2026, 11, 15);
    const named = addRow(parseTodo(TRICKY), { title: 'New', section: '別の言語' }, 'cccccc', now);
    expect(named).toBe(`${TRICKY}\n| New <!-- id:cccccc --> | | Open |`);
    const dated = addRow(parseTodo(TRICKY), { title: 'New' }, 'cccccc', now);
    expect(dated.startsWith(TRICKY)).toBe(true);
    expect(dated.slice(TRICKY.length)).toBe('\n\n## Feedback — 2026-12-15\n\n| Status | Task | Solution |\n| --- | --- | --- |\n| Open | New <!-- id:cccccc --> | |\n');
    const again = addRow(parseTodo(dated), { title: 'Newer' }, 'dddddd', now);
    expect(parseTodo(again).rows.slice(-2).map((r) => r.section)).toEqual(['Feedback — 2026-12-15', 'Feedback — 2026-12-15']);
    const legacy = addRow(parseTodo(TRICKY), { title: 'New', section: 'Legacy' }, 'cccccc', now);
    expect(legacy).toContain('After the list.\n\n| Status | Task | Solution |\n| --- | --- | --- |\n| Open | New <!-- id:cccccc --> | |\n\n#### Login details');
  });
});

describe('clean-up', () => {
  const stamped = stampIds(parseTodo(TRICKY), ['aaaaaa', 'bbbbbb', 'cccccc', 'dddddd', 'eeeeee']);

  it('merges items, keeping every original word and both solutions', () => {
    const out = cleanUp(stamped, { merge: [{ items: ['bbbbbb', 'cccccc'], title: 'Rename cards', details: 'In the panel.' }] });
    const doc = parseTodo(out);
    const row = doc.rows.find((r) => r.id === 'bbbbbb')!;
    expect(row).toMatchObject({ title: 'Rename cards', status: 'in_progress', solution: 'Use the panel | menu.\nwaits' });
    expect(doc.rows.some((r) => r.id === 'cccccc')).toBe(false);
    expect(linkedNotes(doc, row)[0]).toEqual({ heading: 'Merged: Rename cards', text: '- Partial: Renaming a card\n- Blocked: No spaces here' });
    for (const line of TRICKY.split('\n').filter((l) => !/Renaming|No spaces/.test(l))) expect(out.replace(/ <!-- id:\w+ -->/g, '')).toContain(line.replace(/ <!-- id:\w+ -->/g, ''));
  });

  it('refuses finished and unknown items', () => {
    expect(() => cleanUp(stamped, { merge: [{ items: ['aaaaaa', 'dddddd'], title: 'x' }] })).toThrow('finished items stay');
    expect(() => cleanUp(stamped, { merge: [{ items: ['aaaaaa', 'nope'], title: 'x' }] })).toThrow('no item nope');
  });

  it('reorders rows within their table', () => {
    const doc = parseTodo(cleanUp(stamped, { order: ['eeeeee', 'cccccc', 'aaaaaa'] }));
    expect(doc.rows.map((r) => r.id)).toEqual(['cccccc', 'bbbbbb', 'aaaaaa', 'dddddd', 'eeeeee']);
  });

  it('turns checkboxes into rows and keeps what is nested under them', () => {
    const doc = parseTodo(cleanUp(stamped, { convert: ['Legacy'] }));
    const [a, b] = doc.rows.filter((r) => r.section === 'Legacy');
    expect([a.title, a.status, b.title, b.status]).toEqual(['First thing', 'backlog', 'Second | thing', 'done']);
    expect(linkedNotes(doc, a)[0].text).toContain('- [ ] a step\nmore text');
    expect(doc.text).toContain('After the list.');
  });
});

describe('two laptops', () => {
  it('keeps everything from both, and the status further along', () => {
    const other = '# TODO\n\nIntro for laptop two.\n\n## Feedback — 2026-12-06\n\n| Status | Task | Solution |\n| --- | --- | --- |\n| Done | No spaces here | waits |\n| Open | Only here | |\n\n## New section\n\nSome prose.\n\n| Status | Task | Solution |\n| --- | --- | --- |\n| Blocked | There too | because |\n';
    const out = mergeTodos(TRICKY, other);
    const doc = parseTodo(out);
    expect(doc.rows.map((r) => [r.title, r.status, r.section])).toEqual([
      ['Fix login', 'backlog', 'Feedback — 2026-12-06'], ['Renaming a card', 'in_progress', 'Feedback — 2026-12-06'],
      ['No spaces here', 'done', 'Feedback — 2026-12-06'], ['Old thing', 'done', 'Feedback — 2026-12-06'], ['Only here', 'backlog', 'Feedback — 2026-12-06'],
      ['修正する', 'backlog', '別の言語'], ['There too', 'review', 'New section'],
    ]);
    expect(out).toContain('Intro for laptop two.');
    expect(out).toContain('Some prose.');
    expect(mergeTodos(out, other)).toBe(out);
    expect(mergeTodos(TRICKY, TRICKY)).toBe(TRICKY);
    expect(mergeTodos('', other)).toBe(other);
  });

  it('keeps both when the solutions differ', () => {
    const t = (s: string) => `| Status | Task | Solution |\n| --- | --- | --- |\n| Open | Same | ${s} |\n`;
    expect(parseTodo(mergeTodos(t('A'), t('B'))).rows.map((r) => r.solution)).toEqual(['A', 'B']);
  });
});
