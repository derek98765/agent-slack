import { execFile, execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { MAX_FIX_ROUNDS, type ConversationWithMembers } from 'shared';
import type { Db } from './db.ts';
import type { EventBus } from './events.ts';
import type { LaneRunner } from './laneRun.ts';
import type { LaneMergeResult, LaneState } from './lanes.ts';
import type { Orchestrator } from './orchestrator.ts';
import type { WorkspaceService } from './workspaces.ts';
import { isProtectedBranch } from './worktrees.ts';

const run = promisify(execFile);
const link = (c: { id: string; title: string }) => `[#${c.title}](#/c/${c.id})`;

/** How long a build after a merge may take. */
export const BUILD_TIMEOUT_MS = 10 * 60_000;

function git(dir: string, args: string[]): string {
  return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 10_000_000 }).trim();
}
function tryGit(dir: string, args: string[]): { ok: true; out: string } | { ok: false; error: string } {
  try { return { ok: true, out: git(dir, args) }; }
  catch (e) { const err = e as { stderr?: string; message: string }; return { ok: false, error: (err.stderr ?? '').trim() || err.message }; }
}
const lastLines = (text: string, n = 15) => text.trim().split('\n').slice(-n).join('\n');

/** The project's build, as found in the lane folder: package.json's build script (run with the package manager its
 *  lockfile names), else a Makefile's build target. A worktree has no node_modules unless an agent installed them, so a
 *  build script that needs them is skipped with a note instead of failing every merge. */
export function buildCommand(dir: string): { cmd: string[] } | { skip: string } {
  const pkgPath = join(dir, 'package.json');
  if (existsSync(pkgPath)) {
    let scripts: Record<string, unknown> = {};
    try { scripts = (JSON.parse(readFileSync(pkgPath, 'utf8')) as { scripts?: Record<string, unknown> }).scripts ?? {}; } catch { /* unreadable: no script */ }
    if (typeof scripts.build === 'string') {
      const pm = existsSync(join(dir, 'pnpm-lock.yaml')) ? 'pnpm' : existsSync(join(dir, 'yarn.lock')) ? 'yarn'
        : existsSync(join(dir, 'bun.lockb')) || existsSync(join(dir, 'bun.lock')) ? 'bun' : 'npm';
      if (!existsSync(join(dir, 'node_modules'))) return { skip: `the build (\`${pm} run build\`) was not run: the lane folder has no node_modules (dependencies aren't installed in worktrees)` };
      return { cmd: [pm, 'run', 'build'] };
    }
  }
  const makefile = join(dir, 'Makefile');
  if (existsSync(makefile) && /^build\s*:/m.test(readFileSync(makefile, 'utf8'))) return { cmd: ['make', 'build'] };
  return { skip: 'no build command found (no build script in package.json, no Makefile build target), so no build was run' };
}

export interface LaneMergeDeps {
  db: Db;
  bus: EventBus;
  orchestrator: Orchestrator;
  workspaces: WorkspaceService;
  runner: LaneRunner;
}

/** Stage 49: once every lane has finished, each fully verified lane branch is merged into the original's branch, one at a
 *  time, in the original channel's own worktree (never the user's main folder, never the default branch), with a build
 *  after each merge. A lane with open items, a failed merge or a failed build is skipped, and the original's branch goes
 *  back to where it was. A conflict goes to the original's builder to resolve, up to MAX_FIX_ROUNDS rounds. Local only:
 *  nothing is pushed. The single-channel merge route (branchChanges.ts) is not involved. */
export class LaneMerger {
  /** What happens once every lane has been merged or skipped: the report (set by the app). */
  onMerged: ((originalId: string) => Promise<void>) | null = null;
  /** A TODO run that was stopped (stage 54): a lane that conflicts is skipped, nobody works on it any more. */
  stopped: ((originalId: string) => Promise<boolean>) | null = null;

  constructor(private readonly d: LaneMergeDeps) {
    d.runner.onAllFinished = (id) => this.merge(id);
    // The original's builder finished a conflict round: carry on with the merge.
    d.orchestrator.onIdle((id) => {
      void (async () => {
        const plan = await d.runner.planOf(id);
        if (plan?.phase === 'merging' && plan.merges.some((m) => m.result === 'conflict')) await d.runner.serial(id, () => this.merge(id));
      })().catch((err) => console.error('lane merge:', err));
    });
  }

  private async note(conversationId: string, text: string): Promise<void> {
    const message = await this.d.db.insertMessage({ conversationId, sender: 'system', text });
    this.d.bus.emit({ type: 'message.created', message });
  }

  /** Merges what is left to merge (called inside the run's serial chain). Returns early while a conflict is with the
   *  builder; the original's next idle calls it again. */
  async merge(originalId: string): Promise<void> {
    const { db, runner } = this.d;
    const plan = await runner.planOf(originalId);
    const original = await db.getConversation(originalId);
    if (!plan || !original || plan.phase === 'reported') return;
    if (plan.phase === 'running') {
      plan.phase = 'merging';
      await db.setLanePlan(originalId, plan);
      if (plan.laneIds.length > 1) await this.note(originalId, `Every lane has finished: merging the verified lanes into \`${original.branch}\`, one at a time.`);
    }
    const save = async (r: LaneMergeResult) => {
      plan.merges = [...plan.merges.filter((m) => m.laneId !== r.laneId), r];
      await db.setLanePlan(originalId, plan);
      // The lane's own state says it too, for its lane tag.
      if (r.result === 'conflict') return;
      const state = (await db.getLaneData(r.laneId)).state as LaneState | null;
      if (!state) return;
      await db.setLaneState(r.laneId, { ...state, merge: r.result });
      const changed = await db.getConversation(r.laneId);
      if (changed) this.d.bus.emit({ type: 'conversation.changed', conversation: changed });
    };
    const where = await this.whereToMerge(original);
    for (const laneId of plan.laneIds.slice(1)) {
      const done = plan.merges.find((m) => m.laneId === laneId);
      if (done && done.result !== 'conflict') continue;
      const lane = await db.getConversation(laneId);
      const state = (await db.getLaneData(laneId)).state as LaneState | null;
      const skip = async (note: string, extra: Partial<LaneMergeResult> = {}) => {
        await save({ laneId, result: 'skipped', note, conflictRounds: done?.conflictRounds ?? 0, ...extra });
        await this.note(originalId, `Skipped lane ${state?.n ?? '?'}${lane ? ` (${link(lane)})` : ''}: ${note}.`);
      };
      if (!lane?.branch) { await skip('its channel or branch is gone'); continue; }
      if ('error' in where) { await skip(where.error); continue; }
      const open = state?.status === 'finished' ? state.items.filter((i) => !i.done) : null;
      if (!open) { await skip('it did not finish'); continue; }
      if (open.length) { await skip(`not fully verified: ${open.map((i) => `item ${i.n} is open (${i.issues})`).join('; ')}`); continue; }
      const dir = where.dir;
      const outcome = await this.mergeOne(dir, original, lane, state!, done ?? null);
      if (outcome.kind === 'conflict') {
        const rounds = (done?.conflictRounds ?? 0) + 1;
        if (await this.stopped?.(originalId)) { await skip(`it conflicts with the other work in ${outcome.files.join(', ')}, and the run was stopped`); continue; }
        if (rounds > MAX_FIX_ROUNDS) { await skip(`its merge still conflicts after ${MAX_FIX_ROUNDS} rounds (${outcome.files.join(', ')})`, { conflictRounds: rounds - 1 }); continue; }
        await save({ laneId, result: 'conflict', note: outcome.files.join(', '), conflictRounds: rounds, before: outcome.before });
        await this.handToBuilder(original, lane, state!, outcome.files, rounds);
        return;
      }
      if (outcome.kind === 'skip') { await skip(outcome.note); continue; }
      await save({ laneId, result: 'merged', note: outcome.note, conflictRounds: done?.conflictRounds ?? 0, before: outcome.before });
      await this.note(originalId, `Merged lane ${state!.n} (${link(lane)}) into \`${original.branch}\`: ${outcome.note}.`);
    }
    plan.phase = 'reported';
    await db.setLanePlan(originalId, plan);
    if (this.onMerged) await this.onMerged(originalId);
  }

  /** The original's own worktree, checked: a branch of its own, not the default branch, not the user's main folder. */
  private async whereToMerge(original: ConversationWithMembers): Promise<{ dir: string } | { error: string }> {
    const { db, workspaces } = this.d;
    const ws = original.workspaceId ? await db.getWorkspace(original.workspaceId) : null;
    if (!ws?.path || !original.branch) return { error: `#${original.title} has no project folder or branch to merge into` };
    if (isProtectedBranch(ws.path, original.branch)) return { error: `\`${original.branch}\` is the default branch; lanes never merge into it` };
    const target = await workspaces.targetFor(original);
    if (target.mode !== 'worktree' || resolve(target.cwd) === resolve(ws.path)) return { error: `#${original.title} doesn't work in a folder of its own, so nothing was merged` };
    try { return { dir: await workspaces.ensureCwd(original) }; }
    catch (e) { return { error: `#${original.title}'s folder could not be opened: ${e instanceof Error ? e.message : e}` }; }
  }

  /** One lane into the original's worktree: merge (or find it already merged by the builder), then build. */
  private async mergeOne(dir: string, original: ConversationWithMembers, lane: ConversationWithMembers, state: LaneState, earlier: LaneMergeResult | null):
    Promise<{ kind: 'merged'; note: string; before: string } | { kind: 'skip'; note: string } | { kind: 'conflict'; files: string[]; before: string }> {
    const branch = lane.branch!;
    // A conflict round left the folder as it was before it, unless the builder committed the merge.
    const before = earlier?.before ?? git(dir, ['rev-parse', 'HEAD']);
    const back = () => {
      if (existsSync(join(gitDir(dir), 'MERGE_HEAD'))) tryGit(dir, ['merge', '--abort']);
      tryGit(dir, ['reset', '--hard', before]);
    };
    // Never undo anything in a folder that held unsaved work when we started: `back()` resets it. Only a merge the builder
    // left unfinished in a conflict round (MERGE_HEAD) is ours to undo. Anything else uncommitted stays exactly as it is,
    // so nothing is merged or built here either (a failed build would have to be undone).
    const status = tryGit(dir, ['status', '--porcelain', '--untracked-files=no']);
    const halfMerge = !!earlier && existsSync(join(gitDir(dir), 'MERGE_HEAD'));
    if ((!status.ok || status.out) && !halfMerge) {
      return { kind: 'skip', note: `#${original.title}'s folder has uncommitted changes, so nothing was merged into it, no build was run, and its files were left as they are` };
    }
    const merged = tryGit(dir, ['merge-base', '--is-ancestor', branch, 'HEAD']).ok;
    if (!merged) {
      if (earlier) back(); // the builder's round didn't land the merge: start again from where it began
      const email = tryGit(dir, ['config', 'user.email']);
      const who = email.ok && email.out ? [] : ['-c', 'user.name=Agent Chat', '-c', 'user.email=agent-chat@localhost'];
      const res = tryGit(dir, [...who, 'merge', '--no-ff', '--no-edit', '-m', `Merge lane ${state.n} (${branch}) into ${original.branch}`, branch]);
      if (!res.ok) {
        const files = tryGit(dir, ['diff', '--name-only', '--diff-filter=U']);
        const conflicted = files.ok ? files.out.split('\n').filter(Boolean) : [];
        back();
        if (conflicted.length) return { kind: 'conflict', files: conflicted, before };
        return { kind: 'skip', note: `git could not merge it: ${lastLines(res.error, 3)}` };
      }
    }
    const build = buildCommand(dir);
    if ('skip' in build) return { kind: 'merged', note: build.skip, before };
    try {
      await run(build.cmd[0], build.cmd.slice(1), { cwd: dir, timeout: BUILD_TIMEOUT_MS, maxBuffer: 20_000_000 });
      return { kind: 'merged', note: `built with \`${build.cmd.join(' ')}\``, before };
    } catch (e) {
      const err = e as { stdout?: string; stderr?: string; message: string };
      back();
      const out = lastLines(`${err.stdout ?? ''}\n${err.stderr ?? ''}`.trim() || err.message, 8);
      return { kind: 'skip', note: `the build failed after the merge (\`${build.cmd.join(' ')}\`), so the merge was undone:\n\`\`\`\n${out}\n\`\`\`\n` };
    }
  }

  /** A conflict goes back to the original's builder: it merges the lane branch itself, resolves, builds and commits. */
  private async handToBuilder(original: ConversationWithMembers, lane: ConversationWithMembers, state: LaneState, files: string[], round: number): Promise<void> {
    const { db, bus, orchestrator } = this.d;
    const own = (await db.getLaneData(original.id)).state as LaneState | null;
    const builder = original.members.find((m) => m.id === own?.builderId) ?? original.members.find((m) => !m.admin);
    if (!builder) { await this.note(original.id, `Merging lane ${state.n} conflicts in ${files.join(', ')}, and #${original.title} has no agent to resolve it.`); return; }
    const text = [
      `(From the app: merging lane ${state.n} (${link(lane)}) into \`${original.branch}\` conflicts in ${files.map((f) => `\`${f}\``).join(', ')}. Round ${round} of ${MAX_FIX_ROUNDS}.)`,
      `@${builder.name} Merge \`${lane.branch}\` into this branch here (\`git merge ${lane.branch}\`), resolve the conflicts so both lanes' work is kept, check that it still builds, and commit the merge. Don't push, and don't touch other branches.`,
    ].join('\n');
    const message = await db.insertMessage({ conversationId: original.id, sender: 'user', kind: 'task', text });
    bus.emit({ type: 'message.created', message });
    orchestrator.handleUserMessage((await db.getConversation(original.id))!, message);
  }
}

/** The worktree's own git folder (a linked worktree's .git is a file pointing at it). */
function gitDir(dir: string): string {
  try { return resolve(dir, git(dir, ['rev-parse', '--git-dir'])); } catch { return join(dir, '.git'); }
}
