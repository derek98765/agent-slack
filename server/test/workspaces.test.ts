import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openTestDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { TurnCoordinator } from '../src/turns.ts';
import { WorkspaceService } from '../src/workspaces.ts';
import type { RunTurnInput } from '../src/runner.ts';
import { tempRepo } from './helpers.ts';

const currentBranch = (dir: string) => execFileSync('git', ['-C', dir, 'branch', '--show-current'], { encoding: 'utf8' }).trim();

async function setup() {
  const db = (await openTestDb());
  const dataDir = mkdtempSync(join(tmpdir(), 'data-'));
  const svc = new WorkspaceService(db, dataDir);
  const a = db.createAgent({ name: 'Code Reviewer' });
  const b = db.createAgent({ name: 'Coder' });
  const dm = (await db.createConversation({ kind: 'direct', title: 'Code Reviewer' }));
  (await db.addMember(dm.id, a.id));
  return { db, dataDir, svc, a, b, dm };
}

describe('WorkspaceService', () => {
  it('channel in a git workspace: one worktree on chat/<slug>, created once and shared; main is refused', async () => {
    const { db, dataDir, svc, a, b } = (await setup());
    const repo = tempRepo();
    const ws = (await db.createWorkspace({ name: 'App', path: repo }));
    const chan = (await db.createConversation({ kind: 'group', title: 'Launch Day', workspaceId: ws.id }));
    (await db.addMember(chan.id, a.id)); (await db.addMember(chan.id, b.id));
    const conv = (await db.getConversation(chan.id))!;
    expect((await svc.scopeFor(conv))).toBe(ws.id);
    const dir = join(dataDir, 'worktrees', ws.id, 'chat-launch-day');
    expect((await svc.targetFor(conv))).toEqual({ cwd: dir, mode: 'worktree', workspaceId: ws.id, branch: 'chat/launch-day', warning: null });
    expect(existsSync(dir)).toBe(false);
    expect((await svc.ensureCwd(conv, a.slug))).toBe(dir);
    expect((await svc.ensureCwd(conv, b.slug))).toBe(dir);
    expect(currentBranch(dir)).toBe('chat/launch-day');
    expect(currentBranch(repo)).not.toBe('chat/launch-day'); // the user's checkout is untouched
    expect((await svc.listWorktrees(ws.id))).toEqual([expect.objectContaining({ branch: 'chat/launch-day', path: dir, exists: true })]);

    // A folder removed by hand is recreated on the next turn.
    rmSync(dir, { recursive: true, force: true });
    expect((await svc.listWorktrees(ws.id))[0].exists).toBe(false);
    expect((await svc.ensureCwd(conv))).toBe(dir);
    expect(existsSync(join(dir, '.git'))).toBe(true);

    (await db.updateConversation(chan.id, { branch: 'main' }));
    const onMain = (await db.getConversation(chan.id))!;
    expect((await svc.targetFor(onMain)).warning).toMatch(/never work on main/);
    await expect(svc.ensureCwd(onMain)).rejects.toThrow(/never work on main/);

    (await db.updateConversation(chan.id, { branch: 'feature/x' }));
    const feature = (await svc.ensureCwd((await db.getConversation(chan.id))!));
    expect(feature).toBe(join(dataDir, 'worktrees', ws.id, 'feature-x'));
    expect(currentBranch(feature)).toBe('feature/x');
    (await svc.removeWorktree(ws, 'feature/x'));
    expect(existsSync(feature)).toBe(false);
    expect((await svc.listWorktrees(ws.id)).map((w) => w.branch)).toEqual(['chat/launch-day']);
    (await svc.removeAllWorktrees(ws));
    expect((await svc.listWorktrees(ws.id))).toEqual([]);
    expect(existsSync(join(dataDir, 'worktrees', ws.id))).toBe(false);
  });

  it('non-git workspace: agents run in the folder itself; no workspace at all: data/workspace', async () => {
    const { db, dataDir, svc, a, b } = (await setup());
    const plain = mkdtempSync(join(tmpdir(), 'plain-'));
    const ws = (await db.createWorkspace({ name: 'Notes', path: plain }));
    const chan = (await db.createConversation({ kind: 'group', title: 'c', workspaceId: ws.id, branch: 'ignored' }));
    (await db.addMember(chan.id, a.id)); (await db.addMember(chan.id, b.id));
    expect((await svc.targetFor((await db.getConversation(chan.id))!))).toEqual({ cwd: plain, mode: 'dir', workspaceId: ws.id, branch: null, warning: null });
    expect((await svc.ensureCwd((await db.getConversation(chan.id))!))).toBe(plain);
    const orphan = (await db.createConversation({ kind: 'group', title: 'o' }));
    const t = (await svc.targetFor(orphan));
    expect(t).toMatchObject({ cwd: join(dataDir, 'workspace'), mode: 'fallback', workspaceId: null });
    expect((await svc.scopeFor(orphan))).toBe('');
    expect((await svc.ensureCwd(orphan))).toBe(t.cwd);
    expect(existsSync(t.cwd)).toBe(true);
  });

  it('DM: chat/<agent-slug> in the selected workspace, a folder override wins, and each is its own session scope', async () => {
    const { db, dataDir, svc, a, dm } = (await setup());
    const repo = tempRepo();
    const ws1 = (await db.createWorkspace({ name: 'One', path: repo }));
    const ws2 = (await db.createWorkspace({ name: 'Two', path: tempRepo() }));
    expect((await svc.selected())?.id).toBe(ws1.id); // nothing selected yet: the first workspace
    (await db.setSetting('selected_workspace_id', ws2.id));
    const conv = (await db.getConversation(dm.id))!;
    expect((await svc.scopeFor(conv))).toBe(ws2.id);
    expect((await svc.targetFor(conv, a.slug))).toMatchObject({ mode: 'worktree', workspaceId: ws2.id, branch: 'chat/code-reviewer', cwd: join(dataDir, 'worktrees', ws2.id, 'chat-code-reviewer') });
    expect(currentBranch((await svc.ensureCwd(conv, a.slug)))).toBe('chat/code-reviewer');

    const folder = mkdtempSync(join(tmpdir(), 'over-'));
    (await db.updateConversation(dm.id, { cwdOverride: folder }));
    const over = (await db.getConversation(dm.id))!;
    expect((await svc.scopeFor(over))).toBe(folder);
    expect((await svc.targetFor(over))).toEqual({ cwd: folder, mode: 'override', workspaceId: null, branch: null, warning: null });
    expect((await svc.ensureCwd(over))).toBe(folder);
    (await db.updateConversation(dm.id, { cwdOverride: repo }));
    const onMain = (await svc.targetFor((await db.getConversation(dm.id))!));
    expect(onMain.mode).toBe('override');
    expect(onMain.warning).toMatch(/checked out on (main|master)/);
    expect((await svc.ensureCwd((await db.getConversation(dm.id))!))).toBe(repo); // allowed, with the warning shown in the UI
    rmSync(folder, { recursive: true });
    (await db.updateConversation(dm.id, { cwdOverride: folder }));
    await expect(svc.ensureCwd((await db.getConversation(dm.id))!)).rejects.toThrow(/no longer exists/);
  });

  it('legacy per-agent worktree folders are listed, workspace folders are not', async () => {
    const { db, dataDir, svc } = (await setup());
    const ws = (await db.createWorkspace({ name: 'W', path: '/tmp/w' }));
    mkdirSync(join(dataDir, 'worktrees', ws.id), { recursive: true });
    mkdirSync(join(dataDir, 'worktrees', 'old-agent-id'));
    expect((await svc.legacyWorktrees())).toEqual([join(dataDir, 'worktrees', 'old-agent-id')]);
  });

  it('TurnCoordinator resumes a different Claude session per workspace for the same DM', async () => {
    const { db, dataDir, a, dm } = (await setup());
    const seen: (string | null)[] = [];
    const cwds: string[] = [];
    const run = async (i: RunTurnInput) => { seen.push(i.sessionId); cwds.push(i.cwd); return { text: 'ok', blocks: [{ type: 'text' as const, text: 'ok' }], sessionId: `s-${cwds.length}`, costUsd: 0, error: null }; };
    const turns = new TurnCoordinator({ db, bus: new EventBus(), run, dataDir });
    const one = (await db.createWorkspace({ name: 'One', path: tempRepo() }));
    const two = (await db.createWorkspace({ name: 'Two', path: tempRepo() }));
    (await db.setSetting('selected_workspace_id', one.id));
    await turns.startTurn(dm.id, a.id, 'hi').done;
    (await db.setSetting('selected_workspace_id', two.id));
    await turns.startTurn(dm.id, a.id, 'hi').done;
    (await db.setSetting('selected_workspace_id', one.id));
    await turns.startTurn(dm.id, a.id, 'hi').done;
    expect(seen).toEqual([null, null, 's-1']);
    expect(cwds).toEqual([join(dataDir, 'worktrees', one.id, 'chat-code-reviewer'), join(dataDir, 'worktrees', two.id, 'chat-code-reviewer'), join(dataDir, 'worktrees', one.id, 'chat-code-reviewer')]);
    expect((await db.getSession(dm.id, a.id, one.id))?.claudeSessionId).toBe('s-3');
    expect((await db.getSession(dm.id, a.id, two.id))?.claudeSessionId).toBe('s-2');
  });

  it('a refused cwd ends the turn with a system error message instead of running', async () => {
    const { db, dataDir, a, b } = (await setup());
    let ran = 0;
    const run = async () => { ran += 1; return { text: 'ok', blocks: [], sessionId: 's', costUsd: 0, error: null }; };
    const bus = new EventBus();
    const turns = new TurnCoordinator({ db, bus, run, dataDir });
    const ws = (await db.createWorkspace({ name: 'W', path: tempRepo() }));
    const chan = (await db.createConversation({ kind: 'group', title: 'c', workspaceId: ws.id, branch: 'main' }));
    (await db.addMember(chan.id, a.id)); (await db.addMember(chan.id, b.id));
    expect(await turns.startTurn(chan.id, a.id, 'hi').done).toBeNull();
    expect(ran).toBe(0);
    expect((await db.listMessages(chan.id)).at(-1)?.text).toMatch(/never work on main/);
    expect(turns.isBusy(chan.id)).toBe(false);
  });
});
