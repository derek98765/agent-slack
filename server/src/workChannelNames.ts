import { execFileSync } from 'node:child_process';
import { slugify } from './agents.ts';
import { defaultBranch, isGitRepo } from './worktrees.ts';

function gitNames(repo: string): string[] {
  try {
    return execFileSync('git', ['-C', repo, 'for-each-ref', '--format=%(refname)', 'refs/heads', 'refs/remotes'], {
      encoding: 'utf8', maxBuffer: 2_000_000, stdio: ['ignore', 'pipe', 'ignore'],
    }).split('\n').flatMap((ref) => {
      if (ref.startsWith('refs/heads/')) return [ref.slice('refs/heads/'.length)];
      if (ref.startsWith('refs/remotes/')) return [ref.slice('refs/remotes/'.length).split('/').slice(1).join('/')];
      return [];
    });
  } catch { return []; }
}

export function chooseWorkChannelName({ desired, repoPath, reservedTitles, reservedBranches }: {
  desired: string;
  repoPath: string | null;
  reservedTitles: Iterable<string>;
  reservedBranches: Iterable<string>;
}): string {
  const base = slugify(desired).slice(0, 64).replace(/-+$/, '') || 'work';
  const used = new Set(['general', 'main', 'master', ...Array.from(reservedTitles, (title) => title.toLowerCase()),
    ...reservedBranches]);
  if (repoPath && isGitRepo(repoPath)) {
    used.add(defaultBranch(repoPath));
    for (const ref of gitNames(repoPath)) used.add(ref);
  }
  let name = base;
  for (let suffix = 2; used.has(name); suffix++) name = `${base}-${suffix}`;
  return name;
}
