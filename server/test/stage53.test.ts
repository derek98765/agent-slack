import { describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { appToolName, type ServerEvent, type Task, type TodoAccess, type TodoInfo } from 'shared';
import { createApp } from '../src/app.ts';
import { createAppTools } from '../src/appTool.ts';
import { Db, openTestDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { Orchestrator } from '../src/orchestrator.ts';
import { ApprovalBroker, decide } from '../src/permissions.ts';
import { ProfileStore } from '../src/profile.ts';
import { adminGuide, buildPersonaAppend } from '../src/prompt.ts';
import { copyFiles, SYNCED_DIRS } from '../src/sync.ts';
import { TodoBoard } from '../src/todoBoard.ts';
import { TaskStore } from '../src/tasks.ts';
import { allowInClaude, allowInCodex, allowTodoFolder, editTodoFile, locateTodo, ownTodoFiles, todoAccess, todoDir } from '../src/todoFiles.ts';
import { parseTodo } from '../src/todo.ts';
import { TurnCoordinator } from '../src/turns.ts';
import { makeAdmin, tempRepo } from './helpers.ts';

const FILE = '# TODO\n\nIntro.\n\n## Feedback\n\n| Status | Task | Solution |\n| --- | --- | --- |\n| Open | **Fix login.** It fails. [Notes](#login-notes) | Use a token |\n| Partial | Rename \\| move | |\n| Blocked | Waits | |\n| Done | Old one | |\n\n#### Login notes\n\nSteps here.\n';

async function setup(opts: { file?: string | null; git?: boolean; reply?: () => string; on?: { db: Db; machine: string } } = {}) {
  // `on`: the second laptop, with the first one's database as the sync leaves it and folders of its own.
  const db = opts.on ? new Db(opts.on.db.sql, opts.on.db.agents, opts.on.machine) : await openTestDb();
  if (opts.on) await db.loadAdmin();
  const bus = new EventBus();
  const events: ServerEvent[] = [];
  bus.subscribe((e) => events.push(e));
  const dataDir = realpathSync(mkdtempSync(join(tmpdir(), 'data-')));
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'home-')));
  const path = opts.git ? tempRepo() : mkdtempSync(join(tmpdir(), 'proj-'));
  const inProject = join(path, 'TODO.md');
  if (opts.file !== null) writeFileSync(inProject, opts.file ?? FILE);
  if (opts.on) await db.setWorkspacePath((await db.listWorkspaces())[0].id, path);
  const ws = opts.on ? (await db.listWorkspaces())[0] : await db.createWorkspace({ name: 'Demo Shop', path });
  if (!opts.on) await makeAdmin(db, db.createAgent({ name: 'PM' }).id);
  const approvals = new ApprovalBroker({ db, bus });
  const run = async () => { const text = opts.reply?.() ?? ''; return { text, blocks: text ? [{ type: 'text' as const, text }] : [], sessionId: null, costUsd: 0, error: null }; };
  const turns = new TurnCoordinator({ db, bus, run, dataDir, approvals });
  const orchestrator = new Orchestrator({ db, bus, turns, userName: 'Derek' });
  const profile = new ProfileStore(db, dataDir, () => 'derek');
  const access = { claude: join(home, '.claude', 'settings.json'), codex: join(home, '.codex', 'config.toml') };
  const app = createApp({ db, bus, turns, orchestrator, approvals, dataDir, importDir: dataDir, profile, todoAccessFiles: access, machineName: opts.on ? 'Work Mac' : 'Home Mac' });
  const call = async (method: string, url: string, body?: unknown) => {
    const res = await app.request(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: res.status === 204 ? null : await res.json() };
  };
  const board = async () => (await call('GET', '/api/tasks')).body as Task[];
  const card = async (title: string) => (await board()).find((t) => t.title === title)!;
  const info = async () => ((await call('GET', '/api/todos')).body as { todos: TodoInfo[] }).todos.find((t) => t.workspaceId === ws.id);
  const move = (body = {}) => call('POST', `/api/workspaces/${ws.id}/todo/move`, body);
  const data = () => join(todoDir(dataDir, ws), 'TODO.md');
  const tools = (channelId?: string) => {
    const { definitions } = createAppTools({ fetch: (u, i) => app.request(u, i), channelId });
    return (name: string, args: Record<string, unknown>) => definitions.find((d) => d.name === name)!.handler(args, {}) as Promise<{ content: { text: string }[]; isError?: boolean }>;
  };
  return { db, bus, events, dataDir, home, path, inProject, ws, access, call, board, card, info, move, data, tools, app };
}

const noIds = (s: string) => s.replace(/ <!-- id:\w+ -->/g, '');

describe('the board reads TODO.md', () => {
  it('shows each row as a card and leaves a file in the project folder untouched', async () => {
    const { board, inProject, info, call, card } = await setup();
    const tasks = await board();
    expect(tasks.map((t) => [t.title, t.status, t.description])).toEqual([
      ['Fix login', 'backlog', 'It fails. [Notes](#login-notes)'], ['Old one', 'done', ''], ['Rename | move', 'in_progress', ''], ['Waits', 'review', ''],
    ]);
    expect(readFileSync(inProject, 'utf8')).toBe(FILE);
    expect((await board()).map((t) => t.id)).toEqual(tasks.map((t) => t.id));
    expect(await info()).toMatchObject({ place: 'project', open: 1, total: 4, suggestMove: true, suggestCleanup: false, tracked: false });
    expect((await call('GET', `/api/tasks/${(await card('Fix login')).id}/todo`)).body).toEqual({ section: 'Feedback', solution: 'Use a token', notes: [{ heading: 'Login notes', text: 'Steps here.' }], row: '| Open | **Fix login.** It fails. [Notes](#login-notes) | Use a token |' });
  });

  it('does nothing until someone asks, and keeps today\'s board without a file', async () => {
    const { db, inProject, ws, call, info, board, path } = await setup();
    expect((await db.sql.many('SELECT id FROM tasks')).length).toBe(0);
    expect(readFileSync(inProject, 'utf8')).toBe(FILE);
    rmSync(inProject);
    expect(await info()).toBeUndefined();
    const t = (await call('POST', `/api/workspaces/${ws.id}/tasks`, { title: 'Plain' })).body as Task;
    expect(t.todoId).toBeNull();
    expect((await board()).map((x) => x.title)).toEqual(['Plain']);
    expect(readdirSync(path)).toEqual([]);
  });

  it('follows edits made elsewhere: reworded, reordered, copied, removed', async () => {
    const { card, board, inProject, call, db, events, ws } = await setup();
    const login = await card('Fix login');
    const waits = await card('Waits');
    const old = await card('Old one');
    const conv = await db.createConversation({ kind: 'group', title: 'old', workspaceId: ws.id });
    await db.sql.run('UPDATE tasks SET conversation_id = $1 WHERE id = $2', [conv.id, old.id]);
    const plain = (await call('POST', `/api/workspaces/${ws.id}/tasks`, { title: 'New one' })).body as Task;
    expect(plain.todoId).toBeTruthy();
    const before = readFileSync(inProject, 'utf8');
    // Another tool puts a new file in place of the old one, as Claude Code does.
    const tmp = `${inProject}.new`;
    writeFileSync(tmp, before.replace('It fails.', 'It always fails.').replace('| Blocked | Waits | |\n', '').replace('| Done | Old one | |\n', '').replace('| Open | **Fix', '| Open | Very first | |\n| Open | **Fix'));
    events.length = 0;
    renameSync(tmp, inProject);
    await vi.waitFor(() => expect(events.some((e) => e.type === 'todo.changed')).toBe(true), { timeout: 4000 });
    const after = await board();
    expect(after.find((t) => t.id === login.id)).toMatchObject({ description: 'It always fails. [Notes](#login-notes)' });
    expect(after.some((t) => t.id === waits.id)).toBe(false);
    expect(after.find((t) => t.id === old.id)).toMatchObject({ todoId: null, conversationId: conv.id }); // it has a channel: kept, no longer in the TODO
    expect(after.filter((t) => t.status === 'backlog').map((t) => t.title)).toEqual(['Very first', 'Fix login', 'New one']);
  });
});

describe('moving it into the app\'s data', () => {
  it('moves on a click: link, ids, backup, and the same cards', async () => {
    const { board, move, inProject, data, info, dataDir, ws } = await setup();
    const before = await board();
    const { status, body } = await move();
    expect(status).toBe(200);
    expect(body).toMatchObject({ merged: false, problems: [] });
    expect(readFileSync((body as { backups: string[] }).backups[0], 'utf8')).toBe(FILE);
    expect(lstatSync(inProject).isSymbolicLink()).toBe(true);
    expect(realpathSync(inProject)).toBe(data());
    expect(data()).toMatch(/todos\/demo-shop-[0-9a-f]{8}\/TODO\.md$/);
    const text = readFileSync(inProject, 'utf8');
    expect(noIds(text)).toBe(FILE);
    expect(text).not.toBe(FILE);
    const after = await board();
    expect(after.map((t) => t.id)).toEqual(before.map((t) => t.id));
    expect(parseTodo(text).rows.map((r) => r.id)).toEqual(parseTodo(FILE).rows.map((r) => before.find((t) => t.title === r.title)!.todoId));
    expect(await info()).toMatchObject({ place: 'app', suggestMove: false });
    // Renaming the project keeps its folder.
    expect(todoDir(dataDir, { ...ws, name: 'Renamed' })).toBe(todoDir(dataDir, ws));
    expect((await move()).status).toBe(409);
  });

  it('leaves the original alone when the link cannot be made, and never moves a link of the user\'s', async () => {
    const { inProject, move, data, home, info } = await setup();
    rmSync(inProject);
    const elsewhere = join(home, 'my-todo.md');
    writeFileSync(elsewhere, FILE);
    symlinkSync(elsewhere, inProject);
    expect(await info()).toMatchObject({ foreign: true, suggestMove: false });
    expect((await move()).status).toBe(409);
    expect(existsSync(data())).toBe(false);
    expect(readFileSync(elsewhere, 'utf8')).toBe(FILE);
  });

  it('asks first for one committed to git', async () => {
    const { inProject, path, info } = await setup({ git: true });
    expect(await info()).toMatchObject({ tracked: false, suggestMove: true });
    execFileSync('git', ['-C', path, 'add', 'TODO.md']);
    expect(await info()).toMatchObject({ tracked: true, suggestMove: false, place: 'project' });
    expect(readFileSync(inProject, 'utf8')).toBe(FILE);
  });

  it('on the other laptop: links an empty folder, and merges a different file on a click', async () => {
    const one = await setup();
    await one.move();
    const shared = readFileSync(one.data(), 'utf8');
    // The folder isn't set here yet, then it is.
    const second = mkdtempSync(join(tmpdir(), 'second-'));
    await one.call('PUT', `/api/workspaces/${one.ws.id}/path`, { path: second });
    expect(realpathSync(join(second, 'TODO.md'))).toBe(one.data());
    // A folder with its own file: nothing is touched before the click.
    const third = mkdtempSync(join(tmpdir(), 'third-'));
    const theirs = '# TODO\n\n## Feedback\n\n| Status | Task | Solution |\n| --- | --- | --- |\n| Done | Waits | |\n| Open | Only on this laptop | |\n';
    writeFileSync(join(third, 'TODO.md'), theirs);
    await one.call('PUT', `/api/workspaces/${one.ws.id}/path`, { path: third });
    expect(await one.info()).toMatchObject({ place: 'both', suggestMove: true });
    expect(readFileSync(join(third, 'TODO.md'), 'utf8')).toBe(theirs);
    const { body } = await one.move();
    const backups = (body as { backups: string[] }).backups.map((b) => readFileSync(b, 'utf8'));
    expect(backups).toEqual([theirs, shared]);
    expect(realpathSync(join(third, 'TODO.md'))).toBe(one.data());
    expect((await one.board()).map((t) => [t.title, t.status])).toEqual([
      ['Fix login', 'backlog'], ['Only on this laptop', 'backlog'], ['Waits', 'done'], ['Old one', 'done'], ['Rename | move', 'in_progress'],
    ]);
  });

  it('travels with the data sync, backups included', async () => {
    const { move, dataDir, data } = await setup();
    await move();
    expect(SYNCED_DIRS).toContain('todos');
    const out = mkdtempSync(join(tmpdir(), 'sync-'));
    await copyFiles(dataDir, out);
    const copy = data().replace(dataDir, out);
    expect(readFileSync(copy, 'utf8')).toBe(readFileSync(data(), 'utf8'));
    // A status changed within the second of the last sync: the same size and time, but not the same text.
    const at = new Date(1_800_000_000_000);
    writeFileSync(data(), readFileSync(data(), 'utf8').replace('| Open |', '| Done |'));
    utimesSync(copy, at, at); utimesSync(data(), at, at);
    await copyFiles(dataDir, out);
    expect(readFileSync(copy, 'utf8')).toContain('| Done | **Fix login');
  });
});

describe('letting Claude Code and Codex write there', () => {
  it('changes the settings only when asked, and keeps the rest', async () => {
    const { move, access, dataDir, home, call } = await setup();
    mkdirSync(join(home, '.claude'));
    mkdirSync(join(home, '.codex'));
    const claude = '{\n    "model": "opus",\n    "permissions": {\n        "allow": ["Bash(ls)"]\n    }\n}\n';
    writeFileSync(access.claude, claude);
    writeFileSync(access.codex, 'model = "x" # mine\n');
    await move();
    expect(readFileSync(access.claude, 'utf8')).toBe(claude);
    const folder = join(dataDir, 'todos');
    expect(((await call('GET', '/api/todos')).body as { access: unknown }).access).toMatchObject({ folder, claude: 'missing', codex: 'missing' });
    expect(allowTodoFolder(dataDir, access)).toEqual([]);
    expect(JSON.parse(readFileSync(access.claude, 'utf8'))).toEqual({ model: 'opus', permissions: { allow: ['Bash(ls)'], additionalDirectories: [folder] } });
    expect(readFileSync(access.codex, 'utf8')).toBe(`model = "x" # mine\n\n[sandbox_workspace_write]\nwritable_roots = ["${folder}"]\n`);
    expect(todoAccess(dataDir, access)).toMatchObject({ claude: 'allowed', codex: 'allowed' });
    expect(readdirSync(join(home, '.claude')).length).toBe(2); // the file and its backup
    allowTodoFolder(dataDir, access);
    expect(readdirSync(join(home, '.claude')).length).toBe(2);
  });

  it('asks once per laptop to let the two edit a synced file', async () => {
    for (const answer of ['allow', 'not now', 'unticked'] as const) {
      const { call, move, home } = await setup();
      for (const d of ['.claude', '.codex']) mkdirSync(join(home, d), { recursive: true });
      const access = async () => ((await call('GET', '/api/todos')).body as { access: TodoAccess }).access;
      expect((await access()).suggest).toBe(false); // nothing synced yet
      expect((await move(answer === 'unticked' ? { allowAccess: false } : {})).status).toBe(200);
      expect((await access()).suggest).toBe(answer !== 'unticked');
      if (answer !== 'unticked') expect((await call('POST', '/api/todos/access', { allow: answer === 'allow' })).body).toEqual({ problems: [] });
      expect(await access()).toMatchObject(answer === 'allow' ? { suggest: false, claude: 'allowed', codex: 'allowed' } : { suggest: false, claude: 'missing', codex: 'missing' });
    }
  });

  it('fits into settings that are already there, or says why not', () => {
    expect(JSON.parse(allowInClaude('{"permissions":{"additionalDirectories":["/a"]}}', '/t'))).toEqual({ permissions: { additionalDirectories: ['/a', '/t'] } });
    expect(allowInClaude('', '/t')).toContain('"/t"');
    const multi = '[sandbox_workspace_write] # box\nnetwork_access = true\nwritable_roots = [\n  "/a", # one\n  \'/b]\',\n]\n\n[other]\nwritable_roots = []\n';
    expect(allowInCodex(multi, '/t')).toBe(multi.replace('[\n  "/a"', '["/t", \n  "/a"'));
    expect(allowInCodex('[sandbox_workspace_write]\nnetwork_access = true\n[b]\nx = 1\n', '/t')).toBe('[sandbox_workspace_write]\nwritable_roots = ["/t"]\nnetwork_access = true\n[b]\nx = 1\n');
    expect(() => allowInCodex('sandbox_workspace_write = { writable_roots = [] }\n', '/t')).toThrow();
    expect(() => allowInClaude('{ // a comment\n}', '/t')).toThrow();
  });
});

describe('the board writes back', () => {
  it('changes only the row: status, title, details, a new card, a delete', async () => {
    const { card, call, inProject, ws } = await setup();
    const login = await card('Fix login');
    const put = async (b: unknown) => { const r = await call('PUT', `/api/tasks/${login.id}`, b); expect(r.status).toBe(200); return r.body as Task; };
    const id = login.todoId;
    await put({ status: 'review' });
    const row = `| Blocked | **Fix login.** It fails. [Notes](#login-notes) <!-- id:${id} --> | Use a token |`;
    expect(readFileSync(inProject, 'utf8')).toBe(FILE.replace(/^\| Open .*$/m, row));
    const edited = await put({ title: 'Fix the login | page.', description: 'Two\nlines' });
    expect(edited).toMatchObject({ title: 'Fix the login | page', description: 'Two\nlines' });
    expect(readFileSync(inProject, 'utf8')).toBe(FILE.replace(/^\| Open .*$/m, `| Blocked | **Fix the login \\| page.** Two<br>lines <!-- id:${id} --> | Use a token |`));
    const made = (await call('POST', `/api/workspaces/${ws.id}/tasks`, { title: 'Made here', priority: 'high', status: 'done' })).body as Task;
    expect(made).toMatchObject({ title: 'Made here', priority: 'high', status: 'done' });
    expect(readFileSync(inProject, 'utf8')).toContain(`| Done | Old one | |\n| Done | Made here <!-- id:${made.todoId} --> | |\n`);
    expect((await call('DELETE', `/api/tasks/${made.id}`)).status).toBe(204);
    expect((await call('DELETE', `/api/tasks/${login.id}`)).status).toBe(204);
    expect(readFileSync(inProject, 'utf8')).toBe(FILE.replace(/^\| Open .*\n/m, ''));
    // What the file doesn't hold never writes to it.
    const waits = await card('Waits');
    await call('PUT', `/api/tasks/${waits.id}`, { priority: 'urgent', assignee: 'user' });
    expect(readFileSync(inProject, 'utf8')).toBe(FILE.replace(/^\| Open .*\n/m, ''));
  });

  it('writes through the link', async () => {
    const { move, card, call, inProject, data } = await setup();
    await move();
    await call('PUT', `/api/tasks/${(await card('Waits')).id}`, { status: 'done' });
    expect(lstatSync(inProject).isSymbolicLink()).toBe(true);
    expect(noIds(readFileSync(data(), 'utf8'))).toBe(FILE.replace('| Blocked |', '| Done |'));
  });

  it('keeps a change made on disk meanwhile, and refuses when it is the same text', async () => {
    const { card, inProject, db, bus, dataDir } = await setup();
    const login = await card('Fix login');
    const waits = await card('Waits');
    const tasks = new TaskStore(db.sql);
    const todos = new TodoBoard({ db, bus, tasks, dataDir });
    tasks.rows = todos;
    // The board hasn't read this yet.
    writeFileSync(inProject, FILE.replace('It fails.', 'It fails on Safari.'));
    await tasks.update(login.id, { status: 'in_progress' });
    expect(readFileSync(inProject, 'utf8')).toContain('| Partial | **Fix login.** It fails on Safari.');
    await expect(tasks.update(login.id, { description: 'Mine' })).rejects.toThrow('was changed in TODO.md');
    expect(readFileSync(inProject, 'utf8')).toContain('on Safari');
    writeFileSync(inProject, readFileSync(inProject, 'utf8').replace('| Blocked | Waits | |\n', ''));
    await expect(tasks.update(waits.id, { status: 'done' })).rejects.toThrow('no longer in TODO.md');
    expect((await tasks.get(waits.id))!.status).toBe('review');
    todos.close();
  });

  it('tells open boards when only a solution or a note changed on disk', async () => {
    const { board, events, inProject } = await setup();
    await board();
    const changed = () => events.filter((e) => e.type === 'todo.changed').length;
    const before = changed();
    await board(); // nothing changed: no event
    expect(changed()).toBe(before);
    writeFileSync(inProject, FILE.replace('Use a token', 'Use a session cookie'));
    await board();
    expect(changed()).toBe(before + 1);
    writeFileSync(inProject, readFileSync(inProject, 'utf8').replace('Steps here.', 'Other steps.'));
    await board();
    expect(changed()).toBe(before + 2);
  });

  it('reads again when the file changes during a save', () => {
    const dir = mkdtempSync(join(tmpdir(), 'edit-'));
    const file = join(dir, 'TODO.md');
    writeFileSync(file, 'one\n');
    let raced = false;
    const out = editTodoFile(file, (text) => {
      if (!raced) { raced = true; writeFileSync(file, 'one\ntheirs\n'); }
      return `${text}mine\n`;
    });
    expect(out).toBe('one\ntheirs\nmine\n');
    expect(readFileSync(file, 'utf8')).toBe(out);
    expect(readdirSync(dir)).toEqual(['TODO.md']);
    writeFileSync(file, Buffer.from([0x23, 0xff, 0x0a]));
    expect(() => editTodoFile(file, (t) => `${t}x`)).toThrow('UTF-8');
  });

  it('keeps the rows when the project is removed', async () => {
    const { board, call, ws, inProject } = await setup();
    await board();
    expect((await call('DELETE', `/api/workspaces/${ws.id}`)).status).toBe(204);
    expect(readFileSync(inProject, 'utf8')).toBe(FILE);
  });
});

describe('nothing the user wrote gets lost', () => {
  const T = '| Status | Task | Solution |\n| --- | --- | --- |\n';
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

  it('reads rows with the same text the same way every time, and says nothing when nothing changed', async () => {
    const file = `# TODO\n\n## One\n\n${T}| Open | First | |\n| Open | Add tests | for the cart |\n\n## Two\n\n${T}| Done | Add tests | for search |\n| Open | Add tests | for the menu |\n| Open | Other | |\n`;
    const { board, call, inProject, events } = await setup({ file });
    const first = await board();
    events.length = 0;
    // Moving a card on the board changes the board's order, not the file's.
    await call('PUT', `/api/tasks/${first.filter((t) => t.title === 'Add tests' && t.status === 'backlog')[1].id}`, { index: 0 });
    events.length = 0;
    for (let i = 0; i < 3; i++) expect((await board()).map((t) => [t.id, t.todoId, t.status]).sort()).toEqual(first.map((t) => [t.id, t.todoId, t.status]).sort());
    expect(events.filter((e) => e.type === 'todo.changed')).toEqual([]);
    const menu = (await Promise.all((await board()).map(async (t) => ({ t, d: (await call('GET', `/api/tasks/${t.id}/todo`)).body as { solution: string } })))).find((x) => x.d.solution === 'for the menu')!.t;
    expect((await call('PUT', `/api/tasks/${menu.id}`, { status: 'in_progress' })).status).toBe(200);
    expect(readFileSync(inProject, 'utf8')).toBe(file.replace('| Open | Add tests | for the menu |', `| Partial | Add tests <!-- id:${menu.todoId} --> | for the menu |`));
  });

  it('refuses a save over text that changed since the form opened, and gives that text back', async () => {
    const { board, card, call, inProject } = await setup();
    const t = await card('Fix login');
    const base = { title: t.title, description: t.description };
    writeFileSync(inProject, FILE.replace('It fails.', 'It fails. Added by Claude Code.'));
    await board(); // the card has the new text already: only the form is behind
    const r = await call('PUT', `/api/tasks/${t.id}`, { description: 'Mine', base });
    expect([r.status, r.body]).toEqual([409, { error: expect.stringContaining('since you opened it'), current: { title: 'Fix login', description: 'It fails. Added by Claude Code. [Notes](#login-notes)' } }]);
    expect(readFileSync(inProject, 'utf8')).toContain('Added by Claude Code.');
    // Seen now, so the next save is the user's choice. A change to another part was never a clash.
    expect((await call('PUT', `/api/tasks/${t.id}`, { description: 'Mine', base: { description: (r.body as { current: { description: string } }).current.description } })).status).toBe(200);
    expect((await call('PUT', `/api/tasks/${t.id}`, { title: 'Fix sign-in', base })).status).toBe(200);
    expect(readFileSync(inProject, 'utf8')).toContain('**Fix sign-in.** Mine');
  });

  it('refuses every change while the file is gone, says so, and has it all back with the file', async () => {
    for (const moved of [false, true]) {
      const { board, call, inProject, info, move, data, ws, events } = await setup();
      const before = await board();
      if (moved) await move();
      const file = moved ? data() : inProject;
      events.length = 0;
      renameSync(file, `${file}.away`);
      await vi.waitFor(() => expect(events.some((e) => e.type === 'todo.changed')).toBe(true), { timeout: 4000 });
      expect(await info()).toMatchObject({ place: 'missing', file, total: 4, error: "Demo Shop's TODO.md can't be found on this laptop.", suggestMove: false });
      const refused = [
        await call('PUT', `/api/tasks/${before[0].id}`, { description: 'typed while away' }), await call('PUT', `/api/tasks/${before[0].id}`, { status: 'done' }),
        await call('DELETE', `/api/tasks/${before[0].id}`), await call('POST', `/api/workspaces/${ws.id}/tasks`, { title: 'New' }),
        await call('POST', `/api/workspaces/${ws.id}/todo/items`, { title: 'New' }), await call('GET', `/api/workspaces/${ws.id}/todo`),
      ];
      for (const r of refused) expect([r.status, (r.body as { error: string }).error]).toEqual([409, "Demo Shop's TODO.md can't be found on this laptop, so nothing was saved."]);
      expect(existsSync(file)).toBe(false);
      expect((await board()).map((t) => [t.id, t.title, t.description, t.status])).toEqual(before.map((t) => [t.id, t.title, t.description, t.status]));
      // What the file doesn't hold can still change.
      expect((await call('PUT', `/api/tasks/${before[0].id}`, { priority: 'high' })).status).toBe(200);
      renameSync(`${file}.away`, file);
      expect((await board()).map((t) => t.id)).toEqual(before.map((t) => t.id));
      expect(await info()).toMatchObject({ error: null, total: 4 });
      // An emptied file is the same.
      writeFileSync(file, '');
      expect((await call('POST', `/api/workspaces/${ws.id}/todo/items`, { title: 'New' })).status).toBe(409);
      expect((await board())).toHaveLength(4);
      expect((await info())!.error).toContain('is empty');
    }
  });

  it('lets the user keep the cards when the file is gone for good', async () => {
    const { board, call, inProject, info, ws } = await setup();
    const before = await board();
    expect((await call('POST', `/api/workspaces/${ws.id}/todo/detach`)).status).toBe(409);
    rmSync(inProject);
    expect((await call('POST', `/api/workspaces/${ws.id}/todo/detach`)).status).toBe(204);
    expect(await info()).toBeUndefined();
    expect((await call('PUT', `/api/tasks/${before[0].id}`, { title: 'Changed again' })).status).toBe(200);
    expect((await board()).every((t) => t.todoId === null)).toBe(true);
  });

  it('does not delete text that was added to the row a moment earlier, its channel included', async () => {
    const { card, call, inProject, db, ws } = await setup();
    const t = await card('Waits');
    const conv = await db.createConversation({ kind: 'group', title: 'waits', workspaceId: ws.id });
    await db.sql.run('UPDATE tasks SET conversation_id = $1 WHERE id = $2', [conv.id, t.id]);
    writeFileSync(inProject, FILE.replace('| Waits | |', '| Waits | A solution just added |'));
    const r = await call('DELETE', `/api/tasks/${t.id}`);
    expect([r.status, (r.body as { error: string }).error]).toEqual([409, expect.stringContaining('was not deleted')]);
    expect(await db.getConversation(conv.id)).not.toBeNull();
    expect(readFileSync(inProject, 'utf8')).toContain('A solution just added');
    await wait(300);
    expect((await call('DELETE', `/api/tasks/${t.id}`)).status).toBe(204);
    expect(readFileSync(inProject, 'utf8')).toBe(FILE.replace('| Blocked | Waits | |\n', ''));
  });

  it('tells the Manager when an item changed since it read the list, and keeps links it leaves out', async () => {
    const { tools, inProject } = await setup({ file: `# TODO\n\n${T}| Open | Fix [checkout](https://example.com/c/1) in \`__init__.py\` | |\n| Open | **Two.** See [spec](https://example.com/spec/9) and more | |\n` });
    const call = tools();
    const ids = [...(await call('list_todo', {})).content[0].text.matchAll(/\[(\w+)\] Open/g)].map((m) => m[1]);
    await call('update_todo', { id: ids[0], details: 'New details' });
    await call('update_todo', { id: ids[1], details: 'Shorter' });
    const text = readFileSync(inProject, 'utf8');
    expect(text).toContain('| Open | Fix [checkout](https://example.com/c/1) in `__init__.py`<br>New details <!--');
    expect(text).toContain('**Two.** Shorter [spec](https://example.com/spec/9) <!--');
    writeFileSync(inProject, text.replace('Shorter', 'Longer, from disk'));
    const refused = await call('update_todo', { id: ids[1], details: 'Mine' });
    expect([refused.isError, refused.content[0].text]).toEqual([true, expect.stringContaining('Longer, from disk')]);
    expect((await call('update_todo', { id: ids[1], details: 'Both' })).isError).toBeFalsy();
  });

  it('keeps a solution the user approved, whatever the Manager sends', async () => {
    const { tools, inProject } = await setup();
    const call = tools();
    const id = /\[(\w+)\] Open: \*\*Fix login/.exec((await call('list_todo', {})).content[0].text)![1];
    for (const solution of ['', '  ', 'Something else']) {
      const r = await call('update_todo', { id, details: 'It fails. Suggested fix (not approved yet): use a token', solution });
      expect([r.isError, r.content[0].text]).toEqual([true, expect.stringContaining('a solution the user approved')]);
    }
    expect(readFileSync(inProject, 'utf8')).toBe(FILE);
    expect((await call('update_todo', { id, solution: 'Use a token, for a day' })).isError).toBeFalsy(); // adds to it
    expect((await call('update_todo', { id, solution: 'Use a cookie', replacesSolution: true })).isError).toBeFalsy();
    expect(readFileSync(inProject, 'utf8')).toMatch(/It fails\. \[Notes\]\(#login-notes\)<br>Earlier solution: Use a token, for a day <!-- id:\w+ --> \| Use a cookie \|/);
    for (const inChannel of [true, false]) expect(adminGuide(inChannel).join('\n')).toContain('Never empty it');
  });

  it('takes row ids out of the Manager\'s messages and out of the text it puts in the file', async () => {
    let id = '';
    const { db, tools, ws, call, inProject, board } = await setup({ reply: () => `Merged the login items (${id}). Next is ${id}.` });
    await board();
    id = /\[(\w+)\] Open: \*\*Fix login/.exec((await tools()('list_todo', {})).content[0].text)![1];
    const main = await db.ensureMainChannel(ws.id, db.admin()!.id, [], true);
    const dm = await db.createConversation({ kind: 'direct', title: 'PM' });
    await db.addMember(dm.id, db.admin()!.id);
    await call('POST', `/api/conversations/${dm.id}/messages`, { text: 'Go on' });
    await vi.waitFor(async () => {
      const reply = (await db.sql.many<{ sender: string; text: string; blocks: unknown }>("SELECT sender, text, blocks FROM messages WHERE conversation_id = $1 AND sender = 'agent'", [dm.id]))[0];
      expect(reply?.text).toBe('Merged the login items. Next is "Fix login".');
      expect(JSON.stringify(reply!.blocks)).not.toContain(id);
    }, { timeout: 4000 });
    await tools()('post_message', { channel: main.id, text: `See (${id})` });
    expect(JSON.stringify((await call('GET', `/api/conversations/${main.id}/messages`)).body)).not.toContain(`(${id})`);
    await tools()('add_to_todo', { items: [{ title: 'After login', details: `Needs ${id} first` }] });
    expect(readFileSync(inProject, 'utf8')).toContain('**After login.** Needs "Fix login" first');
  });

  it('on a laptop that never had the file: reads the cards, changes nothing, and says where the list is', async () => {
    for (const own of [null, '# TODO\n\n| Status | Task |\n| --- | --- |\n| Open | This laptop only |\n']) {
      const one = await setup();
      const before = await one.board();
      const two = await setup({ file: own, on: { db: one.db, machine: 'laptop-b' } });
      expect((await two.board()).map((t) => [t.id, t.title])).toEqual(before.map((t) => [t.id, t.title]));
      expect(await two.info()).toMatchObject({ place: 'elsewhere', error: "Demo Shop's TODO.md is on your other laptop (Home Mac).", canDetach: false, moved: false, ownFile: own !== null, suggestMove: false, hidden: false });
      expect((await two.call('POST', `/api/workspaces/${two.ws.id}/todo/dismiss`, { offer: 'elsewhere' })).status).toBe(204);
      expect(await two.info()).toMatchObject({ place: 'elsewhere', hidden: true });
      const refused = [
        await two.call('PUT', `/api/tasks/${before[0].id}`, { status: 'done' }), await two.call('PUT', `/api/tasks/${before[0].id}`, { description: 'x' }),
        await two.call('DELETE', `/api/tasks/${before[0].id}`), await two.call('POST', `/api/workspaces/${two.ws.id}/tasks`, { title: 'New' }),
        await two.call('POST', `/api/workspaces/${two.ws.id}/todo/items`, { title: 'New' }), ...(own ? [await two.move()] : []),
      ];
      for (const r of refused) expect([r.status, (r.body as { error: string }).error]).toEqual([409, expect.stringContaining("is on your other laptop (Home Mac), so nothing was saved here. To use it on both, sync it from that laptop.")]);
      expect((await two.call('POST', `/api/workspaces/${two.ws.id}/todo/detach`)).status).toBe(409);
      expect(existsSync(two.inProject) ? readFileSync(two.inProject, 'utf8') : null).toBe(own);
      // The first laptop goes on as before, and its cards are the same.
      expect((await one.board()).map((t) => [t.id, t.todoId])).toEqual(before.map((t) => [t.id, t.todoId]));
      expect(await one.info()).toMatchObject({ place: 'project', error: null });
      // Moved there, then synced: the second laptop has it too.
      await one.move();
      expect(await two.info()).toMatchObject({ place: 'elsewhere', moved: true });
      await copyFiles(one.dataDir, two.dataDir);
      expect((await two.board()).map((t) => t.id)).toEqual(before.map((t) => t.id));
      expect(await two.info()).toMatchObject({ place: own ? 'both' : 'app', error: null });
      expect((await two.call('PUT', `/api/tasks/${before[0].id}`, { status: 'in_progress' })).status).toBe(200);
      if (own) { await two.move(); expect((await two.board()).map((t) => t.title)).toContain('This laptop only'); }
    }
  });

  it('works on both laptops when git keeps the file, and only lets go of one that is gone from both', async () => {
    const one = await setup({ git: true });
    const before = await one.board();
    const two = await setup({ git: true, on: { db: one.db, machine: 'laptop-b' } });
    execFileSync('git', ['-C', two.path, 'add', 'TODO.md']);
    expect((await two.board()).map((t) => t.id)).toEqual(before.map((t) => t.id));
    expect(await two.info()).toMatchObject({ place: 'project', error: null });
    rmSync(two.inProject);
    expect(await two.info()).toMatchObject({ place: 'missing', canDetach: false });
    expect((await two.call('POST', `/api/workspaces/${two.ws.id}/todo/detach`)).status).toBe(409);
  });

  it('tells agents on every engine to leave the file alone', async () => {
    const { db } = await setup();
    for (const engine of ['claude', 'codex', 'gemini', 'grok'] as const) {
      const agent = db.createAgent({ name: `A ${engine}`, engine });
      expect(buildPersonaAppend(agent, '/m/MEMORY.md', 'Derek')).toContain("Only the Manager changes a project's TODO.md.");
    }
    expect(buildPersonaAppend(db.admin()!, '/m/MEMORY.md', 'Derek')).not.toContain('Only the Manager changes');
  });
});

describe('the Manager and TODO.md', () => {
  it('adds, changes and cleans up through its tools, in a DM and in a channel', async () => {
    const { tools, inProject, db, ws, board, dataDir } = await setup();
    const dm = tools();
    const list = (await dm('list_todo', {})).content[0].text;
    expect(list).toContain('TODO.md of Demo Shop: 1 open, 4 items.');
    expect(list).toContain('(1 done, not listed)');
    const loginId = /\[(\w+)\] Open: \*\*Fix login/.exec(list)![1];
    const channel = await db.createConversation({ kind: 'group', title: 'plan', workspaceId: ws.id });
    const here = tools(channel.id);
    const added = await here('add_to_todo', { items: [{ title: 'Login breaks', details: 'On Safari' }, { title: 'Add a logo' }] });
    expect(added.isError).toBeFalsy();
    const breaksId = /Login breaks" \((\w+)\)/.exec(added.content[0].text)![1];
    expect((await here('update_todo', { id: breaksId, status: 'Partial', solution: 'Fix the cookie' })).isError).toBeFalsy();
    expect(readFileSync(inProject, 'utf8')).toContain(`| Partial | **Login breaks.** On Safari <!-- id:${breaksId} --> | Fix the cookie |`);
    const cleaned = await here('clean_up_todo', { merge: [{ items: [loginId, breaksId], title: 'Fix login', details: 'It fails, also on Safari.' }] });
    expect(cleaned.isError).toBeFalsy();
    const tasks = await board();
    expect(tasks.some((t) => t.title === 'Login breaks')).toBe(false);
    const merged = tasks.find((t) => t.todoId === loginId)!;
    expect(merged).toMatchObject({ title: 'Fix login', status: 'in_progress' });
    expect(merged.description).toBe('It fails, also on Safari. [Notes](#login-notes) [Original items](#merged-fix-login)');
    // Rewriting the details keeps the links to the notes too.
    await here('update_todo', { id: loginId, details: 'Shorter. [Notes](#login-notes)' });
    expect((await board()).find((t) => t.todoId === loginId)!.description).toBe('Shorter. [Notes](#login-notes) [Original items](#merged-fix-login)');
    expect(readdirSync(join(todoDir(dataDir, ws), 'backups')).length).toBe(1);
    expect((await here('update_todo', { id: 'nope', status: 'Done' })).isError).toBe(true);
  });

  it('starts a TODO.md in the app\'s data for a project without one', async () => {
    const { tools, inProject, data, card, call, ws } = await setup({ file: null });
    await tools()('add_to_todo', { items: [{ title: 'First' }] });
    expect(realpathSync(inProject)).toBe(data());
    expect(await card('First')).toMatchObject({ status: 'backlog' });
    // The same entry point "Add to TODO" will use.
    const { status, body } = await call('POST', `/api/workspaces/${ws.id}/todo/items`, { title: 'Second', details: 'Brief' });
    expect([status, (body as Task).title, (body as Task).todoId]).toEqual([201, 'Second', expect.any(String)]);
  });

  it('is the only one that changes the project\'s own list, and only through the tools', async () => {
    const { db, path, dataDir, ws, move, data, home } = await setup();
    const dana = db.createAgent({ name: 'Dana' });
    const own = ownTodoFiles(dataDir, [path]);
    const tree = join(dataDir, 'worktrees', ws.id, 'feature');
    mkdirSync(join(tree, 'docs'), { recursive: true });
    mkdirSync(join(path, 'docs'));
    const policy = (cwd: string) => ({ edits: null, ownTodo: (p: string, from?: string) => own(p, from ?? cwd) });
    for (const agent of [dana, db.admin()!]) {
      const can = (tool: string, input: Record<string, unknown>, cwd = path) => decide(agent, tool, input, policy(cwd));
      for (const file_path of [join(path, 'TODO.md'), 'TODO.md', join(path, 'docs', '..', 'TODO.md'), join(path, 'todo.md')]) expect(can('Edit', { file_path })).toBe('deny');
      expect(can('Write', { file_path: 'TODO.md' }, tree)).toBe('deny');
      for (const command of [`echo "| Open | x | |" >> ${path}/TODO.md`, 'sed -i "" s/a/b/ TODO.md', `cd ${path} && rm TODO.md`, 'echo x >> "$DIR/TODO.md"']) expect(can('Bash', { command })).toBe('deny');
      // Any other file of that name is just a file.
      for (const dir of [path, tree]) {
        expect(can('Edit', { file_path: join(dir, 'docs', 'TODO.md') })).toBe('allow');
        expect(can('Bash', { command: 'cd docs && echo x >> TODO.md' }, dir)).toBe('allow');
        expect(can('Bash', { command: 'echo x >> docs/TODO.md' }, dir)).toBe('allow');
      }
      expect(can('Edit', { file_path: join(home, 'TODO.md') })).toBe('allow');
      expect(can('Bash', { command: `cat ${path}/TODO.md` })).toBe('allow');
      expect(can('Read', { file_path: join(path, 'TODO.md') })).toBe('allow');
      expect(can(appToolName('add_to_todo'), {})).toBe('allow');
    }
    expect(decide(dana, 'Edit', { file_path: join(path, 'src', 'a.ts') }, policy(path))).toBe('allow');
    // Moved: the link, the real file, its backups, and a file the user linked to are the list too.
    await move();
    const moved = ownTodoFiles(dataDir, [path]);
    for (const p of [join(path, 'TODO.md'), data(), join(todoDir(dataDir, ws), 'backups', 'x.md')]) expect(moved(p, path)).toBe(true);
    rmSync(join(path, 'TODO.md'));
    writeFileSync(join(home, 'list.md'), FILE);
    symlinkSync(join(home, 'list.md'), join(path, 'TODO.md'));
    expect(ownTodoFiles(dataDir, [path])(join(home, 'list.md'), path)).toBe(true);
    for (const inChannel of [true, false]) expect(adminGuide(inChannel).join('\n')).toContain('add_to_todo');
  });
});

describe('the clean-up suggestion', () => {
  const many = (n: number) => `# TODO\n\n| Status | Task | Solution |\n| --- | --- | --- |\n${Array.from({ length: n }, (_, i) => `| Open | Item ${i} | |\n`).join('')}`;

  it('shows above 10 open items, and once answered waits for the next start', async () => {
    const { info, inProject, call, ws, db, bus, dataDir } = await setup({ file: many(10) });
    expect((await info())!.suggestCleanup).toBe(false);
    writeFileSync(inProject, many(11));
    expect((await info())!.suggestCleanup).toBe(true);
    expect((await call('POST', `/api/workspaces/${ws.id}/todo/dismiss`, { offer: 'cleanup' })).status).toBe(204);
    expect((await info())!.suggestCleanup).toBe(false);
    await new TodoBoard({ db, bus, tasks: new TaskStore(db.sql), dataDir }).started(ws.id);
    expect((await info())!.suggestCleanup).toBe(true);
    expect((await info())!.suggestMove).toBe(true);
    await call('POST', `/api/workspaces/${ws.id}/todo/dismiss`, { offer: 'move' });
    expect(await info()).toMatchObject({ suggestMove: false, suggestCleanup: true });
  });

  it('asks the Manager in the project\'s #general', async () => {
    const { call, ws, db, info } = await setup({ file: many(12) });
    const main = await db.ensureMainChannel(ws.id, db.admin()!.id, [], true);
    const { status, body } = await call('POST', `/api/workspaces/${ws.id}/todo/ask-clean-up`);
    expect([status, body]).toEqual([200, { conversationId: main.id }]);
    const messages = (await call('GET', `/api/conversations/${main.id}/messages`)).body as { text: string }[];
    expect(JSON.stringify(messages)).toContain("Clean up this project's TODO.md.");
    expect((await info())!.suggestCleanup).toBe(false);
  });
});

describe('where the file is', () => {
  it('tells our own link to an old data folder from a broken one of the user\'s', async () => {
    const { move, inProject, data, dataDir, ws, board } = await setup();
    await move();
    rmSync(inProject);
    symlinkSync(data().replace(dataDir, '/gone/data'), inProject);
    expect(locateTodo(dataDir, ws).place).toBe('unlinked');
    await board();
    expect(realpathSync(inProject)).toBe(data());
    rmSync(inProject);
    symlinkSync('/gone/elsewhere.md', inProject);
    expect(locateTodo(dataDir, ws)).toMatchObject({ foreign: true });
  });
});

describe('the data sync compares by content', () => {
  it('copies an agent file and a team note saved within the same second at the same size, both ways; uploads stay by size and time', async () => {
    const a = mkdtempSync(join(tmpdir(), 'sync-a-')); const b = mkdtempSync(join(tmpdir(), 'sync-b-'));
    const at = new Date(1_800_000_000_000);
    const files = ['agents/a1/AGENT.md', 'team/notes.md', 'uploads/pic.txt'];
    for (const f of files) { mkdirSync(dirname(join(a, f)), { recursive: true }); writeFileSync(join(a, f), 'Open one'); }
    await copyFiles(a, b);
    const same = (root: string, text: string) => files.forEach((f) => { writeFileSync(join(root, f), text); utimesSync(join(root, f), at, at); });
    same(a, 'Open one'); same(b, 'Open one');
    same(a, 'Done one!'.slice(0, 8)); // 8 bytes, as long as 'Open one'
    utimesSync(join(b, files[0]), at, at);
    await copyFiles(a, b);
    expect(readFileSync(join(b, 'agents/a1/AGENT.md'), 'utf8')).toBe('Done one');
    expect(readFileSync(join(b, 'team/notes.md'), 'utf8')).toBe('Done one');
    expect(readFileSync(join(b, 'uploads/pic.txt'), 'utf8')).toBe('Open one'); // rsync's quick check
    // And back: the other laptop's same-second, same-size edit comes over.
    same(b, 'Back one');
    await copyFiles(b, a);
    expect(readFileSync(join(a, 'agents/a1/AGENT.md'), 'utf8')).toBe('Back one');
    expect(readFileSync(join(a, 'team/notes.md'), 'utf8')).toBe('Back one');
  });
});
