import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** A throwaway git repo with one empty commit, so worktrees can branch off HEAD. */
export function tempRepo(): string {
  const repo = mkdtempSync(join(tmpdir(), 'repo-'));
  execFileSync('git', ['-C', repo, 'init', '-q']);
  execFileSync('git', ['-C', repo, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '--allow-empty', '-q', '-m', 'init']);
  return repo;
}

/** Gives an agent the admin badge (stage 39) without the rest of setAdmin: it orchestrates the channels it is in. */
export async function makeAdmin(db: { setSetting: (k: 'admin_id', v: string) => Promise<void>; loadAdmin: () => Promise<unknown> }, agentId: string): Promise<void> {
  await db.setSetting('admin_id', agentId);
  await db.loadAdmin();
}
