import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addWorktree, isGitRepo, removeWorktree } from '../src/worktrees.ts';
import { tempRepo } from './helpers.ts';

const currentBranch = (dir: string) => execFileSync('git', ['-C', dir, 'branch', '--show-current'], { encoding: 'utf8' }).trim();

describe('worktrees', () => {
  it('adds a worktree on a new branch, refuses a branch checked out elsewhere, removes it, reuses the branch', () => {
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

  it('isGitRepo is true for a repo and false for plain or missing dirs', () => {
    expect(isGitRepo(tempRepo())).toBe(true);
    expect(isGitRepo(mkdtempSync(join(tmpdir(), 'plain-')))).toBe(false);
    expect(isGitRepo('/nonexistent/for/sure')).toBe(false);
  });
});
