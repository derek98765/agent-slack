import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmdirSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { isProjectPlanningChannel, type AgentEngine, type Conversation, type RunTarget, type Workspace, type WorkspaceInfo, type Worktree } from 'shared';
import { slugify } from './agents.ts';
import type { Db } from './db.ts';
import { addWorktree, currentBranch, isGitRepo, isProtectedBranch, pruneWorktrees, removeOwnWorktree, removeWorktree } from './worktrees.ts';

const projectLocationKey = (db: Db) => `project_location:${db.machineId}` as const;

export async function projectLocation(db: Db): Promise<{ path: string; defaultPath: string }> {
  const defaultPath = join(homedir(), 'Projects');
  return { path: await db.getSetting(projectLocationKey(db)) ?? defaultPath, defaultPath };
}

export function setProjectLocation(db: Db, path: string | null): Promise<void> {
  return db.setSetting(projectLocationKey(db), path);
}

/** The project instructions each engine reads by itself, from the folder it runs in. */
const PROJECT_FILES: Partial<Record<AgentEngine, string[]>> = { claude: ['CLAUDE.md'], codex: ['AGENTS.md'], gemini: ['GEMINI.md'], grok: ['AGENTS.md', 'CLAUDE.md'] };

/** Project instructions that are in the repo's main folder but not in this worktree, because the project keeps them out
 *  of git (with its .claude folder, when that is missing too). The engine can't find these itself. */
export function missingProjectFiles(repoPath: string | null, cwd: string, engine: AgentEngine): string[] {
  if (!repoPath || resolve(repoPath) === resolve(cwd)) return [];
  return [...(PROJECT_FILES[engine] ?? []), '.claude'].filter((f) => existsSync(join(repoPath, f)) && !existsSync(join(cwd, f))).map((f) => join(repoPath, f));
}

/** Where agents run. A conversation resolves to a *target* (a cwd plus how it was chosen) and a *scope* (which Claude
 *  session to resume). Worktrees live under <data>/worktrees/<workspace-id>/<branch-slug>, one per branch, shared by
 *  every agent on that branch, created lazily on the first turn that needs them. */
export class WorkspaceService {
  constructor(private readonly db: Db, private readonly dataDir: string) {}

  info(ws: Workspace): WorkspaceInfo {
    const isGit = ws.path !== null && isGitRepo(ws.path);
    return { ...ws, isGit, branch: isGit ? currentBranch(ws.path!) : null, missing: ws.path !== null && !existsSync(ws.path) };
  }

  /** The session scope for (conversation, agent): its project's id, or '' with none (a DM in No project). A DM resumes
   *  one session per project it has been in. */
  async scopeFor(conv: Conversation): Promise<string> {
    return (await this.workspaceFor(conv))?.id ?? '';
  }

  /** The conversation as it was when its scope was `scope`: a DM may move to another project while a turn that started
   *  in this one still runs, and what belongs to that turn (its session, its folder) must not move with it. */
  pin<T extends Conversation>(conv: T, scope: string): T {
    return conv.kind === 'direct' ? { ...conv, workspaceId: scope || null } : conv;
  }

  /** The project instructions a turn in `cwd` would miss (see missingProjectFiles). */
  async projectFilesFor(conv: Conversation, cwd: string, engine: AgentEngine): Promise<string[]> {
    return missingProjectFiles((await this.workspaceFor(conv))?.path ?? null, cwd, engine);
  }

  private async workspaceFor(conv: Conversation): Promise<Workspace | null> {
    return conv.workspaceId ? this.db.getWorkspace(conv.workspaceId) : null;
  }

  /** A DM's or a no-project channel's own empty folder, in the app's data folder: no repo, nothing of a project's. */
  scratchDir(conv: Pick<Conversation, 'id'>): string {
    return join(this.dataDir, 'scratch', conv.id);
  }

  /** The branch a conversation's agents work on in a git workspace: the chosen one, else chat/<slug>. */
  branchFor(conv: Conversation, agentSlug?: string): string {
    if (conv.branch) return conv.branch;
    return `chat/${conv.kind === 'group' ? slugify(conv.title) : agentSlug ?? slugify(conv.title)}`;
  }

  worktreePath(workspaceId: string, branch: string): string {
    return join(this.dataDir, 'worktrees', workspaceId, slugify(branch));
  }

  /** Resolves where an agent would run, without creating anything. */
  async targetFor(conv: Conversation & { taskId?: string | null }, agentSlug?: string): Promise<RunTarget> {
    const ws = await this.workspaceFor(conv);
    // No project: a DM in No project, or a channel with none (stage 48), runs in its own empty folder.
    if (!conv.workspaceId || (!ws && conv.kind === 'direct')) return { cwd: this.scratchDir(conv), mode: 'scratch', workspaceId: null, branch: null, warning: null };
    if (!ws) return { cwd: join(this.dataDir, 'workspace'), mode: 'fallback', workspaceId: null, branch: null, warning: 'No project: the agent runs in data/workspace. Add a project folder to start work.' };
    if (ws.path === null) return { cwd: '', mode: 'dir', workspaceId: ws.id, branch: null, warning: needsPathMessage(ws), needsPath: true };
    if (isProjectPlanningChannel(conv) || !isGitRepo(ws.path)) return { cwd: ws.path, mode: 'dir', workspaceId: ws.id, branch: null, warning: null };
    const branch = this.branchFor(conv, agentSlug);
    const warning = isProtectedBranch(ws.path, branch) ? `Agents never work on ${branch}. Pick another branch in Details.` : null;
    return { cwd: this.worktreePath(ws.id, branch), mode: 'worktree', workspaceId: ws.id, branch, warning };
  }

  /** The cwd for a turn, creating the worktree (or fallback folder) when needed. Throws with a readable reason. */
  async ensureCwd(conv: Conversation & { taskId?: string | null }, agentSlug?: string): Promise<string> {
    const t = await this.targetFor(conv, agentSlug);
    if (t.mode === 'fallback' || t.mode === 'scratch') {
      mkdirSync(t.cwd, { recursive: true });
      if (t.mode === 'scratch') isolateFromRepos(t.cwd);
      return t.cwd;
    }
    if (t.needsPath) throw new Error(t.warning!);
    if (t.mode === 'dir') {
      if (!existsSync(t.cwd)) throw new Error(`the workspace folder ${t.cwd} no longer exists`);
      return t.cwd;
    }
    if (t.warning) throw new Error(t.warning);
    const ws = (await this.db.getWorkspace(t.workspaceId!))!;
    await this.ensureWorktree(ws, t.branch!, t.cwd, conv.baseBranch ?? null);
    return t.cwd;
  }

  /** Worktrees being created right now, by folder: agents of one wave share a branch and start together. */
  private creating = new Map<string, Promise<void>>();

  /** `startPoint`: where a branch that doesn't exist yet starts (a lane: its original channel's branch). */
  private ensureWorktree(ws: Workspace, branch: string, dir: string, startPoint: string | null): Promise<void> {
    const running = this.creating.get(dir);
    if (running) return running;
    const p = this.createWorktree(ws, branch, dir, startPoint).finally(() => this.creating.delete(dir));
    this.creating.set(dir, p);
    return p;
  }

  private async createWorktree(ws: Workspace, branch: string, dir: string, startPoint: string | null): Promise<void> {
    const known = await this.db.getWorktree(ws.id, branch);
    if (known && existsSync(join(known.path, '.git'))) return;
    const repo = requirePath(ws);
    // A folder deleted by hand leaves git thinking the branch is still checked out; prune first.
    pruneWorktrees(repo);
    try { addWorktree({ repoPath: repo, dir, branch, startPoint }); }
    catch (e) { throw new Error(`could not create a worktree for ${branch}: ${gitError(e)}`); }
    await this.db.registerWorktree({ workspaceId: ws.id, branch, path: dir });
  }

  async listWorktrees(workspaceId: string): Promise<Worktree[]> {
    return (await this.db.listWorktrees(workspaceId)).map((w) => ({ ...w, exists: existsSync(join(w.path, '.git')) }));
  }

  /** Removes the worktree folder (uncommitted changes and all) and forgets it. The branch is kept. */
  async removeWorktree(ws: Workspace, branch: string): Promise<void> {
    const known = await this.db.getWorktree(ws.id, branch);
    const repo = requirePath(ws);
    if (known && existsSync(known.path)) removeWorktree({ repoPath: repo, dir: known.path });
    else pruneWorktrees(repo);
    await this.db.unregisterWorktree(ws.id, branch);
  }

  /** Best effort on workspace delete: a moved or deleted repo must not make the workspace undeletable. */
  async removeAllWorktrees(ws: Workspace): Promise<void> {
    for (const w of await this.db.listWorktrees(ws.id)) {
      try { await this.removeWorktree(ws, w.branch); }
      catch (e) { console.error(`could not remove worktree ${w.path}:`, e instanceof Error ? e.message : e); }
    }
    // The workspace's folder under data/worktrees is dropped only when nothing is left in it.
    try { rmdirSync(join(this.dataDir, 'worktrees', ws.id)); } catch { /* missing or not empty */ }
  }

  /** Folders under data/worktrees that are not workspaces: worktrees of pre-stage-9 per-agent isolation, left on disk. */
  async legacyWorktrees(): Promise<string[]> {
    const root = join(this.dataDir, 'worktrees');
    if (!existsSync(root)) return [];
    const ids = new Set((await this.db.listWorkspaces()).map((w) => w.id));
    return readdirSafe(root).filter((name) => !ids.has(name)).map((name) => join(root, name));
  }

  /** Removes one of the legacyWorktrees() folders: each git worktree in it is removed through git (its branch stays),
   *  then the folder itself. Refuses any other path. */
  async removeLegacyWorktree(path: string): Promise<void> {
    if (!(await this.legacyWorktrees()).includes(path)) throw new Error('not an old per-agent worktree');
    for (const dir of [path, ...readdirSafe(path).map((n) => join(path, n))]) {
      if (existsSync(join(dir, '.git'))) removeOwnWorktree(dir);
    }
    rmSync(path, { recursive: true, force: true });
  }
}

/** A scratch folder gets an empty git repo of its own, so git run in it (`status`, `add`, `commit`) never reaches a repo
 *  around it: the app's data folder is often inside the app's own repo, and a Claude agent has no OS sandbox. */
export function isolateFromRepos(dir: string): void {
  if (existsSync(join(dir, '.git'))) return;
  try { execFileSync('git', ['init', '-q'], { cwd: dir, stdio: 'ignore' }); }
  catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error(`could not set up the scratch folder ${dir}: ${e instanceof Error ? e.message : e}`); }
}

/** "Where is <name> on this laptop?": the workspace's folder hasn't been set here yet. */
export function needsPathMessage(ws: Workspace): string {
  return `Where is ${ws.name} on this laptop? Set its folder in the project settings before agents can work in it.`;
}

/** The saved folder was moved or deleted (a different state from needsPath, where no folder was ever set here). */
export function folderMissingMessage(ws: Workspace): string {
  return `The folder of ${ws.name} (${ws.path}) was moved or deleted.`;
}

/** The workspace's folder on this laptop; throws the needs-path message when it isn't set. */
export function requirePath(ws: Workspace): string {
  if (ws.path === null) throw new NeedsPathError(ws);
  return ws.path;
}

export class NeedsPathError extends Error {
  constructor(readonly workspace: Workspace) { super(needsPathMessage(workspace)); }
}

/** git's own error lines ("fatal: …"), without progress chatter such as "Preparing worktree". */
function gitError(e: unknown): string {
  const text = e instanceof Error ? e.message : String(e);
  const errors = text.split('\n').filter((l) => /^(fatal|error): /.test(l)).map((l) => l.replace(/^(fatal|error): /, ''));
  return errors.length ? errors.join('; ') : text;
}

function readdirSafe(dir: string): string[] {
  try { return readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name); }
  catch { return []; }
}
