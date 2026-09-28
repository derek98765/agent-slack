import { execFileSync } from 'node:child_process';
import type { BranchChanges } from 'shared';
import { currentBranch } from './worktrees.ts';

/** The diff shown in the app is cut here; the file list and commits are always complete. */
export const PATCH_LIMIT = 400 * 1024;

/** Runs git and returns stdout (untrimmed). Failures throw with git's own stderr as the message. */
function git(dir: string, args: string[], maxBuffer = 64 * 1024 * 1024): string {
  try {
    return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer });
  } catch (e) {
    const err = e as { stderr?: string; stdout?: string; message: string };
    throw new Error((err.stderr ?? '').trim() || (err.stdout ?? '').trim() || err.message);
  }
}

/** A user-facing refusal (the route answers 400 with the message) rather than a git failure. */
export class MergeRefused extends Error {
  constructor(message: string, readonly conflicts: string[] = []) { super(message); }
}

const SEP = '\x1f';

function branchExists(repo: string, branch: string): boolean {
  try { git(repo, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`]); return true; } catch { return false; }
}

/** What the branch has that base doesn't: commits, changed files and the patch (both against the merge base), plus the
 *  uncommitted edits in its worktree when it has one. */
export function branchChanges(a: { repo: string; worktree: string | null; base: string; branch: string }): Omit<BranchChanges, 'canPr'> {
  // The branch is made on the first agent turn that needs it: until then there is simply nothing to show.
  if (!branchExists(a.repo, a.branch)) {
    return {
      base: a.base, branch: a.branch, repoPath: a.repo, worktreePath: a.worktree,
      commits: [], files: [], patch: '', truncated: false, uncommitted: [], ahead: 0, behind: 0, merged: true,
    };
  }
  const range = `${a.base}...${a.branch}`;
  const commits = git(a.repo, ['log', `--format=%H${SEP}%s${SEP}%an${SEP}%aI`, `${a.base}..${a.branch}`]).split('\n').filter(Boolean).map((l) => {
    const [hash, subject, author, date] = l.split(SEP);
    return { hash, subject, author, date };
  });
  const files = git(a.repo, ['diff', '--numstat', range]).split('\n').filter(Boolean).map((l) => {
    const [added, removed, ...path] = l.split('\t');
    return { path: path.join('\t'), added: added === '-' ? -1 : Number(added), removed: removed === '-' ? -1 : Number(removed) };
  });
  const full = git(a.repo, ['diff', range]);
  const truncated = full.length > PATCH_LIMIT;
  const [behind, ahead] = git(a.repo, ['rev-list', '--left-right', '--count', range]).trim().split(/\s+/).map(Number);
  const uncommitted = a.worktree ? git(a.worktree, ['status', '--porcelain']).split('\n').filter((l) => l.trim()) : [];
  return {
    base: a.base, branch: a.branch, repoPath: a.repo, worktreePath: a.worktree,
    commits, files, patch: truncated ? full.slice(0, PATCH_LIMIT) : full, truncated, uncommitted,
    ahead, behind, merged: ahead === 0,
  };
}

/** Tracked files changed in the user's checkout (untracked files don't block a merge). */
function dirtyTracked(repo: string): string[] {
  return git(repo, ['status', '--porcelain', '--untracked-files=no']).split('\n').filter((l) => l.trim());
}

/** Merges the branch into base in the user's own checkout with a merge commit. Refuses (MergeRefused) when the checkout
 *  is on another branch or has changes, or when the branch still has uncommitted work; a conflict is aborted. */
export function mergeBranch(a: { repo: string; worktree: string | null; base: string; branch: string; message: string }): { commit: string } {
  const on = currentBranch(a.repo);
  if (on !== a.base) throw new MergeRefused(`Your checkout at ${a.repo} is on ${on ?? 'a detached HEAD'}, not ${a.base}. Switch it to ${a.base} and try again.`);
  if (dirtyTracked(a.repo).length) throw new MergeRefused(`Your checkout at ${a.repo} has uncommitted changes. Commit or stash them first.`);
  if (a.worktree && git(a.worktree, ['status', '--porcelain']).trim()) {
    throw new MergeRefused(`${a.branch} has uncommitted work in its worktree. Ask the agents to commit first.`);
  }
  if (git(a.repo, ['rev-list', '--count', `${a.base}..${a.branch}`]).trim() === '0') throw new MergeRefused(`${a.branch} has nothing to merge into ${a.base}.`);
  try {
    git(a.repo, ['merge', '--no-ff', '--no-edit', a.branch, '-m', a.message]);
  } catch (e) {
    const conflicts = (() => { try { return git(a.repo, ['diff', '--name-only', '--diff-filter=U']).split('\n').filter(Boolean); } catch { return []; } })();
    try { git(a.repo, ['merge', '--abort']); } catch { /* nothing to abort */ }
    if (conflicts.length) throw new MergeRefused(`Merging ${a.branch} into ${a.base} conflicts in ${conflicts.join(', ')}. Nothing was changed; resolve it in your editor.`, conflicts);
    throw new MergeRefused(`git could not merge ${a.branch}: ${e instanceof Error ? e.message : String(e)}`);
  }
  return { commit: git(a.repo, ['rev-parse', 'HEAD']).trim() };
}

/** origin's URL when it is a GitHub remote. */
function githubOrigin(repo: string): string | null {
  try {
    const url = git(repo, ['remote', 'get-url', 'origin']).trim();
    return /github\.com[:/]/.test(url) ? url : null;
  } catch { return null; }
}

/** Open PR is offered when origin is on GitHub and the gh CLI is signed in. `ghOk` is injectable for tests. */
export function canOpenPr(repo: string, ghOk: () => boolean = ghSignedIn): boolean {
  return githubOrigin(repo) !== null && ghOk();
}

let ghCache: { ok: boolean; at: number } | null = null;
function ghSignedIn(): boolean {
  // `gh auth status` makes a network call; the answer is kept for a minute.
  if (ghCache && Date.now() - ghCache.at < 60_000) return ghCache.ok;
  let ok = false;
  try { execFileSync('gh', ['auth', 'status'], { stdio: 'ignore', timeout: 10_000 }); ok = true; } catch { ok = false; }
  ghCache = { ok, at: Date.now() };
  return ok;
}

/** Pushes the branch and opens a pull request into base. Returns the PR's URL. */
export function openPr(a: { repo: string; base: string; branch: string; title: string; body: string }): string {
  if (!githubOrigin(a.repo)) throw new MergeRefused('This repo has no GitHub remote named origin.');
  git(a.repo, ['push', '-u', 'origin', a.branch]);
  let out: string;
  try {
    out = execFileSync('gh', ['pr', 'create', '--base', a.base, '--head', a.branch, '--title', a.title, '--body', a.body], {
      cwd: a.repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60_000,
    });
  } catch (e) {
    const err = e as { stderr?: string; message: string };
    throw new MergeRefused(`gh could not open the pull request: ${(err.stderr ?? '').trim() || err.message}`);
  }
  const url = out.split('\n').map((l) => l.trim()).reverse().find((l) => /^https?:\/\//.test(l));
  if (!url) throw new MergeRefused(`gh did not print a pull request URL: ${out.trim()}`);
  return url;
}
