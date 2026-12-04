import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const git = promisify(execFile);
const pending = new Map<string, Promise<boolean>>();
const checked = new Map<string, { at: number; merged: boolean }>();

export function pullRequestMerged(url: string, repo: string): Promise<boolean> {
  // Only a GitHub PR may be queried, and the URL is an argument, not a command.
  if (!/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+\/?$/.test(url)) return Promise.resolve(false);
  const cached = checked.get(url);
  if (cached && Date.now() - cached.at < 60_000) return Promise.resolve(cached.merged);
  const inFlight = pending.get(url);
  if (inFlight) return inFlight;
  const request = git('gh', ['pr', 'view', url, '--json', 'state'], { cwd: repo, timeout: 6000, maxBuffer: 64_000 })
    .then(({ stdout }) => (JSON.parse(stdout) as { state?: string }).state === 'MERGED')
    .catch(() => false)
    .then((merged) => {
      checked.set(url, { at: Date.now(), merged });
      pending.delete(url);
      return merged;
    });
  pending.set(url, request);
  return request;
}

export async function branchHasWork(repo: string, branch: string): Promise<boolean> {
  try {
    const result = await git('git', ['reflog', 'show', '-n', '2', '--format=%H', `refs/heads/${branch}`], {
      cwd: repo, timeout: 3000, maxBuffer: 16_000,
    });
    return new Set(result.stdout.trim().split('\n').filter(Boolean)).size > 1;
  } catch { return false; }
}
