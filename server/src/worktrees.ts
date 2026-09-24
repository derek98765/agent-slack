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

/** Valid for `git worktree add -b`: no spaces, no `..`, no leading dash. */
export const isValidBranchName = (b: string) => /^[\w][\w./-]*$/.test(b) && !b.includes('..') && !b.endsWith('/') && !b.endsWith('.lock');

function branchExists(repoPath: string, branch: string): boolean {
  try { git(repoPath, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`]); return true; } catch { return false; }
}

/** Checks the branch out into `dir` as a linked worktree, creating the branch from HEAD when it doesn't exist yet. */
export function addWorktree(a: { repoPath: string; dir: string; branch: string }): void {
  mkdirSync(dirname(a.dir), { recursive: true });
  git(a.repoPath, branchExists(a.repoPath, a.branch) ? ['worktree', 'add', a.dir, a.branch] : ['worktree', 'add', '-b', a.branch, a.dir]);
}

/** Removes the worktree directory even if it has uncommitted changes. The branch is kept. */
export function removeWorktree(a: { repoPath: string; dir: string }): void {
  git(a.repoPath, ['worktree', 'remove', '--force', a.dir]);
}

/** Forgets worktrees whose folders were deleted by hand, so their branches can be checked out again. */
export function pruneWorktrees(repoPath: string): void {
  try { git(repoPath, ['worktree', 'prune']); } catch { /* not a repo */ }
}
