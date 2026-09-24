import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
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

export function isGitRepo(repoPath: string): boolean {
  try { return git(repoPath, ['rev-parse', '--is-inside-work-tree']) === 'true'; } catch { return false; }
}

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
