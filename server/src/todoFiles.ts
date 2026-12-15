import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import type { TodoAccess, Workspace } from 'shared';
import { slugify } from './agents.ts';
import { expandHome } from './paths.ts';
import { TodoError } from './todo.ts';
import { mergeTodos } from './todoMerge.ts';

/** Where a project's TODO.md is (stage 53): in the app's data, `<data>/todos/<project>-<short id>/TODO.md`, with a link
 *  named TODO.md in the project's folder, or still in the project's folder. Nothing here moves a file by itself: only
 *  moveTodo does, on the user's click. */

export const TODO_FILE = 'TODO.md';
export const todosDir = (dataDir: string) => join(dataDir, 'todos');

/** The project's folder under <data>/todos. It is found by the id at its end, so renaming the project keeps it. */
export function todoDir(dataDir: string, ws: Pick<Workspace, 'id' | 'name'>): string {
  const short = ws.id.replace(/-/g, '').slice(0, 8);
  const root = todosDir(dataDir);
  const found = existsSync(root) ? readdirSync(root).find((n) => n.endsWith(`-${short}`)) : undefined;
  return join(root, found ?? `${slugify(ws.name)}-${short}`);
}

/** `project`: a file in the project's folder. `linked`: in the app's data, with its link in the project. `unlinked`: in
 *  the app's data, and this laptop's project folder has no TODO.md yet (or isn't set). `both`: in the app's data, and
 *  this laptop's project folder has another one. */
export type TodoPlace = 'none' | 'project' | 'linked' | 'unlinked' | 'both';

export interface TodoLocation {
  place: TodoPlace;
  /** The file the app reads and writes, or null when there is none. */
  file: string | null;
  /** TODO.md in the project's folder, whether it exists or not. Null without a folder on this laptop. */
  inProject: string | null;
  /** Committed to the project's git: it stays where it is unless the user says otherwise. */
  tracked: boolean;
  /** A link the user made to somewhere else. The app works through it and never moves it. */
  foreign: boolean;
}

const lstat = (p: string) => { try { return lstatSync(p); } catch { return null; } };
const real = (p: string) => { try { return realpathSync(p); } catch { return null; } };

function isTracked(dir: string): boolean {
  try { execFileSync('git', ['-C', dir, 'ls-files', '--error-unmatch', TODO_FILE], { stdio: 'ignore' }); return true; } catch { return false; }
}

export function locateTodo(dataDir: string, ws: Workspace): TodoLocation {
  const data = join(todoDir(dataDir, ws), TODO_FILE);
  const hasData = existsSync(data);
  const inProject = ws.path && existsSync(ws.path) ? join(ws.path, TODO_FILE) : null;
  const at = (place: TodoPlace, file: string | null, more: Partial<TodoLocation> = {}): TodoLocation => ({ place, file, inProject, tracked: false, foreign: false, ...more });
  const here = inProject ? lstat(inProject) : null;
  if (!inProject || !here) return hasData ? at('unlinked', data) : at('none', null);
  if (here.isSymbolicLink()) {
    const to = real(inProject);
    if (to && hasData && to === real(data)) return at('linked', data);
    // Our own link from when the app's data was somewhere else.
    if (!to && hasData && readlinkSync(inProject).endsWith(join('todos', basename(dirname(data)), TODO_FILE))) return at('unlinked', data);
    if (!to) return hasData ? at('both', data, { foreign: true }) : at('none', null, { foreign: true });
    return hasData ? at('both', data, { foreign: true }) : at('project', to, { foreign: true });
  }
  if (!here.isFile()) return hasData ? at('both', data, { foreign: true }) : at('none', null, { foreign: true });
  return at(hasData ? 'both' : 'project', hasData ? data : inProject, { tracked: isTracked(dirname(inProject)) });
}

/** A file's text, refused when writing it back would change bytes the app doesn't understand. */
function readWhole(file: string): string {
  const raw = readFileSync(file);
  const text = raw.toString('utf8');
  if (!Buffer.from(text, 'utf8').equals(raw)) throw new TodoError(`${file} isn't plain UTF-8 text, so the app doesn't change it.`);
  return text;
}

/** Puts a file in place in one step: a reader sees the old text or the new, never half of it. */
function replaceFile(file: string, text: string): void {
  const tmp = join(dirname(file), `.${basename(file)}.${process.pid}.tmp`);
  const mode = existsSync(file) ? statSync(file).mode : undefined;
  try {
    writeFileSync(tmp, text, mode === undefined ? {} : { mode });
    renameSync(tmp, file);
  } catch (e) { rmSync(tmp, { force: true }); throw e; }
}

/** Changes a TODO.md through any link to it. `edit` gets the text on disk. If another program saves the file meanwhile,
 *  its version is read again and the edit made on that, so neither change is lost. A file that has gone is an error
 *  unless `create`: writing it again would replace everything that was in it. */
export function editTodoFile(file: string, edit: (text: string) => string, opts: { create?: boolean } = {}): string {
  for (let tries = 0; tries < 5; tries++) {
    const target = real(file) ?? file;
    const before = existsSync(target) ? readWhole(target) : null;
    if (before === null && !opts.create) throw new TodoError("TODO.md can't be found, so nothing was saved.");
    const after = edit(before ?? '');
    if (after === before) return after;
    if ((existsSync(target) ? readFileSync(target, 'utf8') : null) !== before) continue;
    mkdirSync(dirname(target), { recursive: true });
    replaceFile(target, after);
    return after;
  }
  throw new TodoError('TODO.md keeps changing on disk. Nothing was saved: try again in a moment.');
}

/** Keeps a copy in the project's backups folder, next to the moved file (it syncs with it). Returns its path. */
export function backupTodo(dataDir: string, ws: Pick<Workspace, 'id' | 'name'>, text: string, label: string): string {
  const dir = join(todoDir(dataDir, ws), 'backups');
  mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  for (let n = 1; ; n++) {
    const path = join(dir, `${stamp}-${label}${n > 1 ? `-${n}` : ''}.md`);
    if (existsSync(path)) continue;
    writeFileSync(path, text, { flag: 'wx' });
    return path;
  }
}

/** Removes a link, a broken one too, and nothing if it is not there. (`rmSync` leaves a broken link on Node 23.) */
function dropLink(path: string): void {
  try { unlinkSync(path); } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; }
}

/** Makes the link in the project's folder where there is no TODO.md, or where our own link points at an old place. */
export function linkTodo(loc: TodoLocation): boolean {
  if (loc.place !== 'unlinked' || !loc.inProject || !loc.file) return false;
  // A TODO.md that git knows but is gone from the folder was deleted on purpose, or belongs to another branch.
  if (isTracked(dirname(loc.inProject))) return false;
  if (lstat(loc.inProject)?.isSymbolicLink()) dropLink(loc.inProject);
  symlinkSync(loc.file, loc.inProject);
  return true;
}

/** Moves the project's TODO.md into the app's data and leaves a link, or merges it into the one already there (the other
 *  laptop's). Every file it replaces is backed up first. Throws with the original in place when anything goes wrong. */
export function moveTodo(dataDir: string, ws: Workspace): { backups: string[]; merged: boolean } {
  const loc = locateTodo(dataDir, ws);
  if (loc.foreign) throw new TodoError(`${TODO_FILE} in this project is a link or folder of your own, so the app leaves it alone.`);
  if ((loc.place !== 'project' && loc.place !== 'both') || !loc.inProject) throw new TodoError('There is no TODO.md to move.');
  const data = join(todoDir(dataDir, ws), TODO_FILE);
  const mine = readWhole(loc.inProject);
  const theirs = loc.place === 'both' ? readWhole(data) : null;
  const backups = [backupTodo(dataDir, ws, mine, 'from-this-laptop'), ...(theirs === null ? [] : [backupTodo(dataDir, ws, theirs, 'from-the-app')])];
  const link = join(dirname(loc.inProject), `.${TODO_FILE}.${process.pid}.link`);
  try {
    const text = theirs === null ? mine : mergeTodos(theirs, mine);
    replaceFile(data, text);
    if (readFileSync(data, 'utf8') !== text) throw new TodoError('The copy in the app\'s data could not be checked.');
    dropLink(link);
    symlinkSync(data, link);
    if (readFileSync(loc.inProject, 'utf8') !== mine) throw new TodoError('TODO.md changed while it was being moved. Nothing was moved: try again.');
    renameSync(link, loc.inProject); // replaces the file with the link in one step
  } catch (e) {
    dropLink(link);
    if (theirs === null) rmSync(data, { force: true });
    else replaceFile(data, theirs);
    throw e;
  }
  return { backups, merged: theirs !== null };
}

/** Tells the projects' own lists from any other file called TODO.md: the one in a project's folder or in one of its
 *  worktrees, what a link there points at, and everything in the app's `todos` folder. `docs/TODO.md` is just a file. */
export function ownTodoFiles(dataDir: string, projects: readonly string[]): (path: string, cwd: string) => boolean {
  // The folder as it really is (macOS: /tmp is /private/tmp), and a name that any spelling of finds on a Mac.
  const at = (p: string) => join(real(dirname(p)) ?? dirname(p), basename(p).toLowerCase());
  const own = new Set(projects.flatMap((dir) => { const p = join(dir, TODO_FILE); const to = real(p); return [at(p), ...(to ? [at(to)] : [])]; }));
  const under = (p: string, dir: string) => { const root = real(dir) ?? dir; return p.startsWith(`${root}/`) ? p.slice(root.length + 1).split('/') : null; };
  const check = (p: string) => {
    const tree = under(p, join(dataDir, 'worktrees'));
    return own.has(p) || !!under(p, todosDir(dataDir)) || (tree?.length === 3 && tree[2] === TODO_FILE.toLowerCase());
  };
  return (path, cwd) => {
    const p = resolve(cwd, expandHome(path));
    const to = real(p);
    return check(at(p)) || (!!to && check(at(to)));
  };
}

// ---- letting Claude Code and Codex write to the real file's folder

/** The two settings files. Tests and scratch servers point them at copies. */
export interface AccessFiles { claude: string; codex: string }
export const accessFiles = (): AccessFiles => ({
  claude: process.env.CLAUDE_SETTINGS_FILE ?? join(homedir(), '.claude', 'settings.json'),
  codex: process.env.CODEX_CONFIG_FILE ?? join(homedir(), '.codex', 'config.toml'),
});

const readText = (file: string) => (existsSync(file) ? readFileSync(file, 'utf8') : '');

type ClaudeSettings = { permissions?: { additionalDirectories?: unknown } };
function claudeDirs(text: string): string[] {
  const dirs = text.trim() ? (JSON.parse(text) as ClaudeSettings).permissions?.additionalDirectories : undefined;
  return Array.isArray(dirs) ? dirs.filter((d): d is string => typeof d === 'string') : [];
}

const TABLE = /^[ \t]*\[sandbox_workspace_write\][ \t]*(?:#.*)?$/m;
/** The `writable_roots` list in Codex's config: where its `[` and `]` are. */
function codexRoots(text: string): { start: number; end: number; dirs: string[] } | null {
  const head = TABLE.exec(text);
  if (!head) return null;
  const from = head.index + head[0].length;
  const next = /^[ \t]*\[/m.exec(text.slice(from));
  const body = text.slice(from, next ? from + next.index : undefined);
  const key = /^[ \t]*writable_roots[ \t]*=[ \t]*\[/m.exec(body);
  if (!key) return null;
  const start = from + key.index + key[0].length;
  const dirs: string[] = [];
  let i = start;
  while (i < text.length && text[i] !== ']') {
    if (text[i] === '#') { while (i < text.length && text[i] !== '\n') i++; continue; }
    const s = /^(?:"((?:\\.|[^"\\])*)"|'([^']*)')/.exec(text.slice(i));
    if (s) { dirs.push(s[2] ?? JSON.parse(`"${s[1]}"`) as string); i += s[0].length; } else i++;
  }
  return i < text.length ? { start, end: i, dirs } : null;
}

const covers = (dirs: string[], folder: string) => dirs.some((d) => folder === d || folder.startsWith(`${d.replace(/\/+$/, '')}/`));

/** Which of the two still refuse to write in `<data>/todos`. One without a settings folder isn't used on this laptop. */
export function todoAccess(dataDir: string, files: AccessFiles): TodoAccess {
  const folder = todosDir(dataDir);
  const state = (file: string, dirs: (text: string) => string[]): TodoAccess['claude'] => {
    if (!existsSync(dirname(file))) return 'unused';
    try { return covers(dirs(readText(file)), folder) ? 'allowed' : 'missing'; } catch { return 'missing'; }
  };
  return { folder, claude: state(files.claude, claudeDirs), codex: state(files.codex, (t) => codexRoots(t)?.dirs ?? []), claudeFile: files.claude, codexFile: files.codex };
}

/** Claude Code's settings with the folder allowed; only `permissions.additionalDirectories` changes. */
export function allowInClaude(text: string, folder: string): string {
  if (!text.trim()) return `${JSON.stringify({ permissions: { additionalDirectories: [folder] } }, null, 2)}\n`;
  const settings = JSON.parse(text) as ClaudeSettings & Record<string, unknown>;
  const indent = /^([ \t]+)"/m.exec(text)?.[1] ?? 2;
  const next = { ...settings, permissions: { ...settings.permissions, additionalDirectories: [...claudeDirs(text), folder] } };
  return JSON.stringify(next, null, indent) + (text.endsWith('\n') ? '\n' : '');
}

/** Codex's config with the folder allowed; every other line stays as it is. */
export function allowInCodex(text: string, folder: string): string {
  const item = JSON.stringify(folder);
  const list = codexRoots(text);
  if (list) return `${text.slice(0, list.start)}${item}${list.dirs.length ? ', ' : ''}${text.slice(list.start)}`;
  if (/^[ \t]*sandbox_workspace_write\b/m.test(text)) throw new TodoError('its sandbox settings are written in a way the app does not edit');
  const head = TABLE.exec(text);
  if (!head) return `${text}${text && !text.endsWith('\n') ? '\n' : ''}${text ? '\n' : ''}[sandbox_workspace_write]\nwritable_roots = [${item}]\n`;
  if (/^[ \t]*writable_roots\b/m.test(text.slice(head.index))) throw new TodoError('its writable_roots are written in a way the app does not edit');
  const at = head.index + head[0].length;
  return `${text.slice(0, at)}\nwritable_roots = [${item}]${text.slice(at)}`;
}

/** Allows the folder where it isn't yet, keeping a copy of each settings file beside it. Returns what went wrong. */
export function allowTodoFolder(dataDir: string, files: AccessFiles): string[] {
  const access = todoAccess(dataDir, files);
  const problems: string[] = [];
  const change = (name: string, file: string, edit: (text: string, folder: string) => string) => {
    try {
      const before = readText(file);
      const after = edit(before, access.folder);
      const target = real(file) ?? file;
      if (before) writeFileSync(`${target}.backup-${new Date().toISOString().replace(/[:.]/g, '-')}`, before, { flag: 'wx', mode: statSync(target).mode });
      replaceFile(target, after);
    } catch (e) { problems.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); }
  };
  if (access.claude === 'missing') change('Claude Code', files.claude, allowInClaude);
  if (access.codex === 'missing') change('Codex', files.codex, allowInCodex);
  return problems;
}
