import { execFile } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, resolve } from 'node:path';
import { currentBranch, defaultBranch, isGitRepo } from './worktrees.ts';

/** What the in-app folder browser shows for one folder: its subfolders and whether it is a git repo. */
export interface DirListing {
  path: string;
  parent: string | null;
  exists: boolean;
  isGit: boolean;
  branch: string | null; // the checkout's current branch
  defaultBranch: string | null;
  dirs: { name: string; path: string; isGit: boolean }[];
}

/** Lists the subfolders of `path` (default: the home folder). Hidden folders and node_modules are skipped. */
export function listDirs(path?: string): DirListing {
  const p = path && isAbsolute(path) ? resolve(path) : homedir();
  const parent = dirname(p) === p ? null : dirname(p);
  if (!existsSync(p) || !statSync(p).isDirectory()) return { path: p, parent, exists: false, isGit: false, branch: null, defaultBranch: null, dirs: [] };
  const isGit = isGitRepo(p);
  let entries: string[] = [];
  try { entries = readdirSync(p, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules').map((e) => e.name); }
  catch { /* unreadable */ }
  const dirs = entries.sort((a, b) => a.localeCompare(b)).map((name) => {
    const full = resolve(p, name);
    return { name, path: full, isGit: existsSync(resolve(full, '.git')) };
  });
  return { path: p, parent, exists: true, isGit, branch: isGit ? currentBranch(p) : null, defaultBranch: isGit ? defaultBranch(p) : null, dirs };
}

/** Opens the macOS "Choose a folder" dialog and resolves with the picked folder, or null if the user cancels.
 *  The server runs on the user's own Mac, so this is the native Finder picker, brought to the front. */
export function pickFolder(prompt = 'Choose a folder', showHidden = false): Promise<string | null> {
  if (process.platform !== 'darwin') return Promise.reject(new Error('the native folder picker only works on macOS'));
  const script = [
    'tell application "System Events" to activate',
    `set f to choose folder with prompt ${JSON.stringify(prompt)} default location (path to home folder)${showHidden ? ' with invisibles' : ''}`,
    'POSIX path of f',
  ];
  return new Promise((ok, fail) => {
    execFile('osascript', script.flatMap((l) => ['-e', l]), { encoding: 'utf8' }, (err, stdout, stderr) => {
      if (!err) return ok(stdout.trim().replace(/(.)\/+$/, '$1'));
      if (/-128/.test(stderr)) return ok(null); // "User canceled."
      fail(new Error(stderr.trim() || err.message));
    });
  });
}

/** Shows a folder in Finder (`open`), or the system file manager elsewhere (`xdg-open`). */
export function revealFolder(path: string): Promise<void> {
  if (!existsSync(path)) return Promise.reject(new Error(`${path} does not exist`));
  const cmd = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer' : 'xdg-open';
  return new Promise((ok, fail) => {
    execFile(cmd, [path], (err, _out, stderr) => (err ? fail(new Error(String(stderr).trim() || err.message)) : ok()));
  });
}
