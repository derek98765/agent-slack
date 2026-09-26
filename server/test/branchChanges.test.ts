import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { branchChanges, canOpenPr, MergeRefused, mergeBranch } from '../src/branchChanges.ts';
import { addWorktree } from '../src/worktrees.ts';
import { tempRepo } from './helpers.ts';

const git = (dir: string, ...args: string[]) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim();

/** A repo with a worktree on task/x holding one committed file. */
function repoWithBranch() {
  const repo = tempRepo();
  git(repo, 'config', 'user.email', 't@t'); git(repo, 'config', 'user.name', 't');
  const base = git(repo, 'branch', '--show-current');
  const wt = join(mkdtempSync(join(tmpdir(), 'wt-')), 'x');
  addWorktree({ repoPath: repo, dir: wt, branch: 'task/x' });
  writeFileSync(join(wt, 'a.txt'), 'one\ntwo\n');
  git(wt, 'add', '.'); git(wt, 'commit', '-q', '-m', 'add a');
  return { repo, base, wt };
}

describe('branchChanges', () => {
  it('lists commits, files, the patch and uncommitted edits', async () => {
    const { repo, base, wt } = repoWithBranch();
    writeFileSync(join(wt, 'b.txt'), 'draft');
    const c = branchChanges({ repo, worktree: wt, base, branch: 'task/x' });
    expect(c.commits.map((x) => x.subject)).toEqual(['add a']);
    expect(c.files).toEqual([{ path: 'a.txt', added: 2, removed: 0 }]);
    expect(c.patch).toContain('+one');
    expect(c.truncated).toBe(false);
    expect(c.uncommitted).toEqual(['?? b.txt']);
    expect([c.ahead, c.behind, c.merged]).toEqual([1, 0, false]);
  });
});

describe('mergeBranch', () => {
  it('merges with a merge commit', async () => {
    const { repo, base, wt } = repoWithBranch();
    mergeBranch({ repo, worktree: wt, base, branch: 'task/x', message: 'Merge task/x: X' });
    expect(readFileSync(join(repo, 'a.txt'), 'utf8')).toBe('one\ntwo\n');
    expect(git(repo, 'log', '-1', '--format=%s')).toBe('Merge task/x: X');
    expect(git(repo, 'rev-list', '--parents', '-n1', 'HEAD').split(' ')).toHaveLength(3); // a real merge commit
    expect(branchChanges({ repo, worktree: wt, base, branch: 'task/x' }).merged).toBe(true);
  });

  it('refuses on the wrong branch, with a dirty checkout, or with uncommitted worktree edits', async () => {
    const { repo, base, wt } = repoWithBranch();
    const m = () => mergeBranch({ repo, worktree: wt, base, branch: 'task/x', message: 'm' });
    writeFileSync(join(wt, 'a.txt'), 'changed');
    expect(m).toThrow(/uncommitted work in its worktree/);
    git(wt, 'checkout', '--', 'a.txt');

    writeFileSync(join(repo, 'tracked.txt'), 'x'); git(repo, 'add', '.'); git(repo, 'commit', '-q', '-m', 't');
    writeFileSync(join(repo, 'tracked.txt'), 'dirty');
    expect(m).toThrow(MergeRefused);
    expect(m).toThrow(/uncommitted changes/);
    git(repo, 'checkout', '--', 'tracked.txt');
    writeFileSync(join(repo, 'untracked.txt'), 'fine'); // untracked files don't block

    git(repo, 'checkout', '-q', '-b', 'other');
    expect(m).toThrow(/is on other, not/);
    git(repo, 'checkout', '-q', base);
    m();
    expect(existsSync(join(repo, 'a.txt'))).toBe(true);
  });

  it('aborts a conflict cleanly and names the files', async () => {
    const { repo, base, wt } = repoWithBranch();
    writeFileSync(join(repo, 'a.txt'), 'different\n'); git(repo, 'add', '.'); git(repo, 'commit', '-q', '-m', 'base edit');
    const before = git(repo, 'rev-parse', 'HEAD');
    let err: unknown;
    try { mergeBranch({ repo, worktree: wt, base, branch: 'task/x', message: 'm' }); } catch (e) { err = e; }
    expect(err).toBeInstanceOf(MergeRefused);
    expect((err as MergeRefused).conflicts).toEqual(['a.txt']);
    expect(git(repo, 'rev-parse', 'HEAD')).toBe(before);
    expect(git(repo, 'status', '--porcelain')).toBe('');
  });
});

describe('canOpenPr', () => {
  it('needs a GitHub origin and a signed-in gh', async () => {
    const repo = tempRepo();
    expect(canOpenPr(repo, () => true)).toBe(false);
    git(repo, 'remote', 'add', 'origin', 'git@github.com:me/x.git');
    expect(canOpenPr(repo, () => true)).toBe(true);
    expect(canOpenPr(repo, () => false)).toBe(false);
  });
});
