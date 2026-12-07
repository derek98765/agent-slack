import { execFileSync } from 'node:child_process';
import { mkdirSync, realpathSync } from 'node:fs';
import { dirname } from 'node:path';

/** Runs git in the repo and returns stdout. Failures throw with git's own stderr as the message. */
function git(repoPath: string, args: string[]): string {
  try {
    return execFileSync('git', ['-C', repoPath, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  } catch (e) {
    const err = e as { stderr?: string; message: string };
    throw new Error((err.stderr ?? '').trim() || err.message);
  }
}

/** True only for the root of a working tree: a subfolder of a repo is treated as a plain folder, so a workspace
 *  like data/workspace inside this app's own repo doesn't get worktrees of the wrong project. */
export function isGitRepo(repoPath: string): boolean {
  try { return realpathSync(git(repoPath, ['rev-parse', '--show-toplevel'])) === realpathSync(repoPath); } catch { return false; }
}

/** The checked-out branch of a working tree, or null when detached or not a repo. */
export function currentBranch(dir: string): string | null {
  try { return git(dir, ['branch', '--show-current']) || null; } catch { return null; }
}

/** The branch agents must never work on: origin's HEAD when known, else main, else master. */
export function defaultBranch(repoPath: string): string {
  try {
    const ref = git(repoPath, ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD']);
    if (ref) return ref.replace(/^origin\//, '');
  } catch { /* no remote HEAD */ }
  return branchExists(repoPath, 'main') ? 'main' : 'master';
}

/** True when the branch is main, master, or the repo's default branch. Agents inside the app never work on these. */
export function isProtectedBranch(repoPath: string, branch: string): boolean {
  return branch === 'main' || branch === 'master' || branch === defaultBranch(repoPath);
}

/** The folder where the branch is checked out (the repo's own checkout or a linked worktree), or null. */
export function checkedOutAt(repoPath: string, branch: string): string | null {
  let out: string;
  try { out = git(repoPath, ['worktree', 'list', '--porcelain']); } catch { return null; }
  let path: string | null = null;
  for (const line of out.split('\n')) {
    if (line.startsWith('worktree ')) path = line.slice('worktree '.length);
    else if (line === `branch refs/heads/${branch}`) return path;
  }
  return null;
}

/** Valid for `git worktree add -b`: no spaces, no `..`, no leading dash. */
export const isValidBranchName = (b: string) => /^[\w][\w./-]*$/.test(b) && !b.includes('..') && !b.endsWith('/') && !b.endsWith('.lock');

function branchExists(repoPath: string, branch: string): boolean {
  try { git(repoPath, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`]); return true; } catch { return false; }
}

/** Checks the branch out into `dir` as a linked worktree. A branch that doesn't exist yet is created from `startPoint`
 *  (a lane starts from its original channel's branch, stage 49), else from the main folder's HEAD. An existing branch is
 *  checked out as it is, whatever `startPoint` says. */
export function addWorktree(a: { repoPath: string; dir: string; branch: string; startPoint?: string | null }): void {
  mkdirSync(dirname(a.dir), { recursive: true });
  if (branchExists(a.repoPath, a.branch)) git(a.repoPath, ['worktree', 'add', a.dir, a.branch]);
  else git(a.repoPath, ['worktree', 'add', '-b', a.branch, a.dir, ...(a.startPoint ? [a.startPoint] : [])]);
}

/** Removes the worktree directory even if it has uncommitted changes. The branch is kept. */
export function removeWorktree(a: { repoPath: string; dir: string }): void {
  git(a.repoPath, ['worktree', 'remove', '--force', a.dir]);
}

/** Removes a linked worktree given only its folder (the repo is found from it). Best effort: a folder git no longer
 *  knows is left for the caller to delete. */
export function removeOwnWorktree(dir: string): void {
  try { git(dir, ['worktree', 'remove', '--force', dir]); } catch { /* not a worktree any more */ }
}

/** Forgets worktrees whose folders were deleted by hand, so their branches can be checked out again. */
export function pruneWorktrees(repoPath: string): void {
  try { git(repoPath, ['worktree', 'prune']); } catch { /* not a repo */ }
}

/** True when the branch has nothing `base` doesn't (it was merged, or never got a commit of its own), or doesn't exist:
 *  removing its worktree then loses no committed work. False when it has commits of its own, or git can't tell. */
export function isBranchMerged(repoPath: string, base: string, branch: string): boolean {
  if (!branchExists(repoPath, branch)) return true;
  try { return git(repoPath, ['rev-list', '--count', `${base}..${branch}`]) === '0'; } catch { return false; }
}
