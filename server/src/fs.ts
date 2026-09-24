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
