import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addWorktree, isGitRepo, removeWorktree } from '../src/worktrees.ts';
import { tempRepo } from './helpers.ts';

const currentBranch = (dir: string) => execFileSync('git', ['-C', dir, 'branch', '--show-current'], { encoding: 'utf8' }).trim();

describe('worktrees', () => {
  it('adds a worktree on a new branch, refuses a branch checked out elsewhere, removes it, reuses the branch', async () => {
    const repo = tempRepo();
    const base = mkdtempSync(join(tmpdir(), 'wt-'));
    const dir = join(base, 'nested', 'a');
    addWorktree({ repoPath: repo, dir, branch: 'agent/x' });
    expect(existsSync(join(dir, '.git'))).toBe(true);
    expect(currentBranch(dir)).toBe('agent/x');
    expect(() => addWorktree({ repoPath: repo, dir: join(base, 'b'), branch: 'agent/x' })).toThrow(/already/);
    removeWorktree({ repoPath: repo, dir });
    expect(existsSync(dir)).toBe(false);
    addWorktree({ repoPath: repo, dir: join(base, 'c'), branch: 'agent/x' });
    expect(currentBranch(join(base, 'c'))).toBe('agent/x');
  });

  it('isGitRepo is true for a repo root, false for a subfolder of one, plain or missing dirs', async () => {
    const repo = tempRepo();
    expect(isGitRepo(repo)).toBe(true);
    mkdirSync(join(repo, 'sub'));
    expect(isGitRepo(join(repo, 'sub'))).toBe(false);
    expect(isGitRepo(mkdtempSync(join(tmpdir(), 'plain-')))).toBe(false);
    expect(isGitRepo('/nonexistent/for/sure')).toBe(false);
  });
});

describe('branch helpers', () => {
  it('currentBranch, defaultBranch, isProtectedBranch, isValidBranchName, pruneWorktrees', async () => {
    const { currentBranch, defaultBranch, isProtectedBranch, isValidBranchName, pruneWorktrees } = await import('../src/worktrees.ts');
    const { rmSync } = await import('node:fs');
    const repo = tempRepo();
    const head = currentBranch(repo)!;
    expect(['main', 'master']).toContain(head);
    expect(defaultBranch(repo)).toBe(head);
    expect(isProtectedBranch(repo, head)).toBe(true);
    expect(isProtectedBranch(repo, 'main')).toBe(true);
    expect(isProtectedBranch(repo, 'master')).toBe(true);
    expect(isProtectedBranch(repo, 'chat/x')).toBe(false);
    expect(currentBranch(mkdtempSync(join(tmpdir(), 'plain-')))).toBeNull();
    for (const ok of ['chat/x', 'feature/one-two', 'v1.2', 'a_b']) expect(isValidBranchName(ok)).toBe(true);
    for (const bad of ['', '-x', 'a b', 'a..b', 'x/', 'x.lock']) expect(isValidBranchName(bad)).toBe(false);
    // A worktree folder deleted by hand blocks its branch until pruned.
    const dir = join(mkdtempSync(join(tmpdir(), 'wt-')), 'gone');
    addWorktree({ repoPath: repo, dir, branch: 'chat/gone' });
    rmSync(dir, { recursive: true });
    expect(() => addWorktree({ repoPath: repo, dir, branch: 'chat/gone' })).toThrow();
    pruneWorktrees(repo);
    addWorktree({ repoPath: repo, dir, branch: 'chat/gone' });
    expect(currentBranch(dir)).toBe('chat/gone');
  });
});
