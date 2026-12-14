import { describe, expect, it } from 'vitest';
import { addRow, assignIds, checklists, cleanUp, countOpen, editRow, hideRowIds, linkedNotes, parseTodo, removeRow, stampIds, toCell } from '../src/todo.ts';
import { mergeTodos } from '../src/todoMerge.ts';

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
    expect(diff(TRICKY, out)).toEqual(['| Partial | Renaming a card<br>From the panel. <!-- id:bbbbbb --> |Use the panel \\| menu. |']);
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
    expect(linkedNotes(doc, row)[0]).toEqual({ heading: 'Merged: Rename cards', text: '- Partial: Renaming a card · Solution: Use the panel | menu.\n- Blocked: No spaces here · Solution: waits' });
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

describe('rows with the same text', () => {
  const rows = (...r: [string, string][]) => `| Status | Task | Solution |\n| --- | --- | --- |\n${r.map(([s, t]) => `| ${s} | ${t} | |`).join('\n')}\n`;
  const cards = (text: string, ids: string[]) => parseTodo(text).rows.map((r, i) => ({ id: ids[i], title: r.title, details: r.details, status: r.status }));
  const text = rows(['Open', 'First'], ['Open', 'Add tests'], ['Done', 'Add tests'], ['Open', 'Add tests'], ['Open', 'Other']);
  const known = cards(text, ['a', 'b', 'c', 'd', 'e']);

  it('keep their cards when nothing changed', () => {
    expect(assignIds(parseTodo(text).rows, known)).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('keep their cards when one of them changed, moved, or went', () => {
    const after = (...r: [string, string][]) => assignIds(parseTodo(rows(...r)).rows, known);
    expect(after(['Open', 'First'], ['Partial', 'Add tests'], ['Done', 'Add tests'], ['Open', 'Add tests'], ['Open', 'Other'])).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(after(['Open', 'First'], ['Done', 'Add tests'], ['Open', 'Add tests'], ['Open', 'Other'])).toEqual(['a', 'c', 'd', 'e']);
    expect(after(['Open', 'Other'], ['Open', 'First'], ['Open', 'Add tests'], ['Done', 'Add tests'], ['Open', 'Add tests'])).toEqual(['e', 'a', 'b', 'c', 'd']);
  });

  it('keep their cards when a row was copied with its id', () => {
    const copied = rows(['Open', 'Same <!-- id:aaaaaa -->'], ['Open', 'Same <!-- id:aaaaaa -->']);
    const first = assignIds(parseTodo(copied).rows, cards(rows(['Open', 'Same']), ['aaaaaa']));
    const both = cards(copied, first);
    expect(assignIds(parseTodo(copied).rows, both)).toEqual(first);
    expect(assignIds(parseTodo(copied.replace('Same', 'Reworded')).rows, both)).toEqual(first);
  });
});

describe('titles with links and code', () => {
  const row = (raw: string) => parseTodo(`| Status | Task | Solution |\n| --- | --- | --- |\n| Open | ${raw} | |\n`);
  const edit = (raw: string, patch: { title?: string; details?: string }) => parseTodo(editRow(row(raw), 0, patch)).rows[0];
  const LINKED = 'Fix [login page](https://example.com/a_(b)) and `__init__.py`';

  it('show plain words, underscores included', () => {
    expect(row(LINKED).rows[0].title).toBe('Fix login page and __init__.py');
    expect(row('**Use ~~old~~ `a\\|b` and ![shot](x.png).** More').rows[0]).toMatchObject({ title: 'Use old a|b and shot', details: 'More' });
  });

  it('keep every byte of the title when only the details change', () => {
    for (const raw of [LINKED, `**${LINKED}.** Old`, 'Fix **bold** words', 'See [the notes](#notes) for this']) {
      const was = row(raw).rows[0];
      const now = edit(raw, { details: 'New\ndetails' });
      expect([now.title, now.details]).toEqual([was.title, 'New\ndetails']);
      expect(now.raw.startsWith(raw.replace(' Old', ''))).toBe(true);
      expect(edit(now.raw, { details: '' }).title).toBe(was.title);
    }
  });

  it('keep links and code through a rename, or move the link to the details', () => {
    expect(edit(LINKED, { title: 'Fix login page and __init__.py!' }).raw).toBe(`${LINKED}!`);
    expect(edit(LINKED, { title: 'Repair the login page and __init__.py' }).raw).toBe(LINKED.replace('Fix ', 'Repair the '));
    expect(edit(LINKED, { title: 'Fix login screen and __init__.py' }).raw).toBe(LINKED.replace('login page', 'login screen'));
    expect(edit(LINKED, { title: 'Fix checkout and __init__.py' }).raw).toBe(LINKED.replace('login page', 'checkout'));
    const gone = edit(`**${LINKED}.** Why`, { title: 'Something else' });
    expect([gone.title, gone.details]).toEqual(['Something else', '[login page](https://example.com/a_(b)) Why']);
    expect(edit(LINKED, { title: 'Fix it' }).details).toContain('https://example.com/a_(b)');
    expect(edit('**Fix it now.** Why', { title: 'Fix it now!' }).raw).toBe('**Fix it now!** Why');
    for (const title of ['a | b', 'ends \\', '`x|y` z', 'two  spaces', '**bold** word']) {
      const doc = row(LINKED);
      const out = parseTodo(editRow(doc, 0, { title, id: 'abcdef' }));
      expect(out.rows).toHaveLength(1);
      expect(out.rows[0].id).toBe('abcdef');
      expect(out.text).toContain('https://example.com/a_(b)');
    }
  });
});

describe('row ids in what the Manager writes', () => {
  const names = new Map([['qd0hrz', 'Cart total'], ['lpkcx7', 'Dark mode'], ['button', 'A button'], ['sf0ez6', 'Fix login']]);
  const hide = (s: string) => hideRowIds(s, names);

  it('go, or become the item\'s title', () => {
    expect(hide('Merged the cart items (qd0hrz + lpkcx7) into one.')).toBe('Merged the cart items into one.');
    expect(hide('- **Cart total** (`qd0hrz`): open\n- Dark mode [id: lpkcx7]')).toBe('- **Cart total**: open\n- Dark mode');
    expect(hide('[qd0hrz] Cart total\n[sf0ez6, lpkcx7] both')).toBe('Cart total\nboth');
    expect(hide('I put qd0hrz before `lpkcx7`, since sf0ez6 needs it.')).toBe('I put "Cart total" before "Dark mode", since "Fix login" needs it.');
    expect(hide('"Dark mode" lpkcx7 stays.')).toBe('"Dark mode" stays.');
  });

  it('leave words, paths and unknown codes alone', () => {
    for (const s of ['Press the button (twice).', 'See data/todos/x-qd0hrz/TODO.md', 'Ticket ab12cd is open.', 'https://e.com/#qd0hrz', 'abqd0hrzx']) expect(hide(s)).toBe(s);
  });
});

describe('a clean-up keeps what words alone would lose', () => {
  const T = '| Status | Task | Solution | Owner |\n| --- | --- | --- | --- |\n';
  const ids = ' <!-- id:aaaaaa -->', two = ' <!-- id:bbbbbb -->';

  it('keeps the originals when a link, an image, code or another column would go', () => {
    const words = { items: ['aaaaaa', 'bbbbbb'], title: 'Login is broken', details: 'See the report and src/login.ts. Shot: screen' };
    const text = `${T}| Open | **Login is broken.** See [the report](https://example.com/42) and \`src/login.ts\`${ids} | | |\n| Open | Shot: ![screen](https://example.com/s.png)${two} | | Dana |\n`;
    const out = cleanUp(text, { merge: [words] });
    for (const s of ['[the report](https://example.com/42)', '`src/login.ts`', '![screen](https://example.com/s.png)', 'Owner: Dana']) expect(out).toContain(s);
    // True repeats need no second copy.
    expect(cleanUp(`${T}| Open | Login${ids} | | |\n| Open | login.${two} | | |\n`, { merge: [{ items: ['aaaaaa', 'bbbbbb'], title: 'Login' }] })).not.toContain('Merged:');
  });

  it('converts every list in the section and leaves an item its steps', () => {
    const text = '# TODO\n\n## Boxes\n\nIntro.\n\n- [ ] One a \\| b and `c|d`\n  - [ ] nested step\n\n    ```\n    code | here\n    ```\n- [x] Two\n\nBetween.\n\n- [ ] Three\n\n## Next\n\nEnd.\n';
    const doc = parseTodo(cleanUp(text, { convert: ['Boxes'] }));
    expect(doc.rows.map((r) => [r.title, r.status, r.section])).toEqual([['One a | b and c|d', 'backlog', 'Boxes'], ['Two', 'done', 'Boxes'], ['Three', 'backlog', 'Boxes']]);
    expect(linkedNotes(doc, doc.rows[0])[0].text).toBe('- [ ] nested step\n\n  ```\n  code | here\n  ```');
    expect(doc.text.indexOf('Between.')).toBeLessThan(doc.text.indexOf('#### One'));
    expect(checklists(doc)).toEqual([]);
    expect(() => cleanUp(doc.text, { convert: [doc.headings.find((h) => h.text.startsWith('One'))!.text] })).toThrow('steps of an item');
  });
});

describe('two laptops', () => {
  it('keeps extra columns and whole code blocks', () => {
    const a = '# TODO\n\nIntro A.\n\n## Work\n\n| Status | Task | Solution |\n| --- | --- | --- |\n| Open | Shared item | |\n| Open | Only A | |\n\n```sh\nnpm run a\n\nnpm run b\n```\n';
    const b = '# TODO\n\nIntro B.\n\n## Work\n\n| Status | Task | Solution | Effort | Branch |\n| --- | --- | --- | --- | --- |\n| Done | Shared item | fixed it | 2h | feat/shared |\n| Open | Only B | | 5 days | feat/only-b |\n\n```sh\nnpm run c\n\nnpm run b\n```\n\n- [ ] Checkbox B\n\n  nested B\n\n## Other\n\n| Name | Value |\n| --- | --- |\n| k | v |\n';
    const out = mergeTodos(a, b);
    expect(out).toContain('| Status | Task | Solution | Effort | Branch |\n| --- | --- | --- | --- | --- |\n| Done | Shared item | fixed it | 2h | feat/shared |\n| Open | Only A | | | |\n| Open | Only B | | 5 days | feat/only-b |');
    for (const s of ['```sh\nnpm run a\n\nnpm run b\n```', '```sh\nnpm run c\n\nnpm run b\n```', '- [ ] Checkbox B\n\n  nested B', 'Intro A.', 'Intro B.', '| k | v |']) expect(out).toContain(s);
    expect(mergeTodos(out, b)).toBe(out);
    expect(mergeTodos(out, a)).toBe(out);
    expect(mergeTodos(a.replaceAll('\n', '\r\n'), b)).not.toMatch(/[^\r]\n/);
  });

  it('keeps odd rows, repeated rows, same-named sections and what follows an open code block', () => {
    const a = '## A\n\n### Notes\n\nA notes.\n\n## B\n\n### Notes\n\nB notes.\n\n| Status | Task |\n| --- | --- |\n| Open | Twice |\n';
    const b = '## A\n\n### Notes\n\nA more.\n\n### New under A\n\nText.\n\n## B\n\n### Notes\n\nB more.\n\n| Status | Task |\n| --- | --- |\n| Open | Twice |\n| Open | Twice |\n| Review | Twice |\n| Open | Too | many | cells |\n| Open | | a note without a task |\n';
    const out = mergeTodos(a, b);
    const doc = parseTodo(out);
    expect(doc.rows.filter((r) => r.raw === 'Twice').map((r) => r.rawStatus)).toEqual(['Open', 'Open', 'Review']);
    for (const s of ['many | cells', 'a note without a task']) expect(out).toContain(s);
    const order = ['A notes.', 'A more.', '### New under A', '## B', 'B notes.', 'B more.'].map((s) => out.indexOf(s));
    expect(order.every((n, i) => n >= 0 && (i === 0 || n > order[i - 1]))).toBe(true);
    const unclosed = mergeTodos('# TODO\n\n```\nnever closed\n', '# TODO\n\n| Status | Task |\n| --- | --- |\n| Open | Still a row |\n');
    expect(unclosed).toContain('never closed');
    expect(parseTodo(unclosed).rows.map((r) => r.title)).toEqual(['Still a row']);
  });


  it('keeps items with the same text in different sections apart', () => {
    const t = '| Status | Task | Solution |\n| --- | --- | --- |\n';
    const a = `# TODO\n\n## Cart\n\n${t}| Open | Add tests | |\n\n## Search\n\n${t}| Open | Other | |\n`;
    for (const status of ['Done', 'Open']) {
      const b = `# TODO\n\n## Cart\n\n${t}| Open | Else | |\n\n## Search\n\n${t}| ${status} | Add tests | |\n| Partial | Other | |\n`;
      for (const [x, y] of [[a, b], [b, a]]) {
        const rows = parseTodo(mergeTodos(x, y)).rows.map((r) => [r.section, r.rawStatus, r.title]);
        expect(rows).toContainEqual(['Cart', 'Open', 'Add tests']);
        expect(rows).toContainEqual(['Search', status, 'Add tests']);
        expect(rows).toContainEqual(['Search', 'Partial', 'Other']); // the same item, in the same section: once
        expect(rows).toHaveLength(4);
      }
    }
  });

  it('never gives one of several same-named items the status or solution of another', () => {
    const t = (...r: string[]) => `| Status | Task | Solution |\n| --- | --- | --- |\n${r.join('\n')}\n`;
    const out = parseTodo(mergeTodos(t('| Done | Add tests | |', '| Open | Add tests | for the cart |'), t('| Open | Add tests | for search |', '| Open | Add tests | for the cart |')));
    expect(out.rows.map((r) => [r.rawStatus, r.solution])).toEqual([['Done', ''], ['Open', 'for the cart'], ['Open', 'for search']]);
  });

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
