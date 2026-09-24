import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { TurnCoordinator } from '../src/turns.ts';
import { WorkspaceService } from '../src/workspaces.ts';
import type { RunTurnInput } from '../src/runner.ts';
import { tempRepo } from './helpers.ts';

const currentBranch = (dir: string) => execFileSync('git', ['-C', dir, 'branch', '--show-current'], { encoding: 'utf8' }).trim();

function setup() {
  const db = openDb(':memory:');
  const dataDir = mkdtempSync(join(tmpdir(), 'data-'));
  const svc = new WorkspaceService(db, dataDir);
  const a = db.createAgent({ name: 'Code Reviewer' });
  const b = db.createAgent({ name: 'Coder' });
  const dm = db.createConversation({ kind: 'direct', title: 'Code Reviewer' });
  db.addMember(dm.id, a.id);
  return { db, dataDir, svc, a, b, dm };
}

describe('WorkspaceService', () => {
  it('channel in a git workspace: one worktree on chat/<slug>, created once and shared; main is refused', () => {
    const { db, dataDir, svc, a, b } = setup();
    const repo = tempRepo();
    const ws = db.createWorkspace({ name: 'App', path: repo });
    const chan = db.createConversation({ kind: 'group', title: 'Launch Day', workspaceId: ws.id });
    db.addMember(chan.id, a.id); db.addMember(chan.id, b.id);
    const conv = db.getConversation(chan.id)!;
    expect(svc.scopeFor(conv)).toBe(ws.id);
    const dir = join(dataDir, 'worktrees', ws.id, 'chat-launch-day');
    expect(svc.targetFor(conv)).toEqual({ cwd: dir, mode: 'worktree', workspaceId: ws.id, branch: 'chat/launch-day', warning: null });
    expect(existsSync(dir)).toBe(false);
    expect(svc.ensureCwd(conv, a.slug)).toBe(dir);
    expect(svc.ensureCwd(conv, b.slug)).toBe(dir);
    expect(currentBranch(dir)).toBe('chat/launch-day');
    expect(currentBranch(repo)).not.toBe('chat/launch-day'); // the user's checkout is untouched
    expect(svc.listWorktrees(ws.id)).toEqual([expect.objectContaining({ branch: 'chat/launch-day', path: dir, exists: true })]);

    // A folder removed by hand is recreated on the next turn.
    rmSync(dir, { recursive: true, force: true });
    expect(svc.listWorktrees(ws.id)[0].exists).toBe(false);
    expect(svc.ensureCwd(conv)).toBe(dir);
    expect(existsSync(join(dir, '.git'))).toBe(true);

    db.updateConversation(chan.id, { branch: 'main' });
    const onMain = db.getConversation(chan.id)!;
    expect(svc.targetFor(onMain).warning).toMatch(/never work on main/);
    expect(() => svc.ensureCwd(onMain)).toThrow(/never work on main/);

    db.updateConversation(chan.id, { branch: 'feature/x' });
    const feature = svc.ensureCwd(db.getConversation(chan.id)!);
    expect(feature).toBe(join(dataDir, 'worktrees', ws.id, 'feature-x'));
    expect(currentBranch(feature)).toBe('feature/x');
    svc.removeWorktree(ws, 'feature/x');
    expect(existsSync(feature)).toBe(false);
    expect(svc.listWorktrees(ws.id).map((w) => w.branch)).toEqual(['chat/launch-day']);
    svc.removeAllWorktrees(ws);
    expect(svc.listWorktrees(ws.id)).toEqual([]);
    expect(existsSync(join(dataDir, 'worktrees', ws.id))).toBe(false);
  });

  it('non-git workspace: agents run in the folder itself; no workspace at all: data/workspace', () => {
    const { db, dataDir, svc, a, b } = setup();
    const plain = mkdtempSync(join(tmpdir(), 'plain-'));
    const ws = db.createWorkspace({ name: 'Notes', path: plain });
    const chan = db.createConversation({ kind: 'group', title: 'c', workspaceId: ws.id, branch: 'ignored' });
    db.addMember(chan.id, a.id); db.addMember(chan.id, b.id);
    expect(svc.targetFor(db.getConversation(chan.id)!)).toEqual({ cwd: plain, mode: 'dir', workspaceId: ws.id, branch: null, warning: null });
    expect(svc.ensureCwd(db.getConversation(chan.id)!)).toBe(plain);
    const orphan = db.createConversation({ kind: 'group', title: 'o' });
    const t = svc.targetFor(orphan);
    expect(t).toMatchObject({ cwd: join(dataDir, 'workspace'), mode: 'fallback', workspaceId: null });
    expect(svc.scopeFor(orphan)).toBe('');
    expect(svc.ensureCwd(orphan)).toBe(t.cwd);
    expect(existsSync(t.cwd)).toBe(true);
  });

  it('DM: chat/<agent-slug> in the selected workspace, a folder override wins, and each is its own session scope', () => {
    const { db, dataDir, svc, a, dm } = setup();
    const repo = tempRepo();
    const ws1 = db.createWorkspace({ name: 'One', path: repo });
    const ws2 = db.createWorkspace({ name: 'Two', path: tempRepo() });
    expect(svc.selected()?.id).toBe(ws1.id); // nothing selected yet: the first workspace
    db.setSetting('selected_workspace_id', ws2.id);
    const conv = db.getConversation(dm.id)!;
    expect(svc.scopeFor(conv)).toBe(ws2.id);
    expect(svc.targetFor(conv, a.slug)).toMatchObject({ mode: 'worktree', workspaceId: ws2.id, branch: 'chat/code-reviewer', cwd: join(dataDir, 'worktrees', ws2.id, 'chat-code-reviewer') });
    expect(currentBranch(svc.ensureCwd(conv, a.slug))).toBe('chat/code-reviewer');

    const folder = mkdtempSync(join(tmpdir(), 'over-'));
    db.updateConversation(dm.id, { cwdOverride: folder });
    const over = db.getConversation(dm.id)!;
    expect(svc.scopeFor(over)).toBe(folder);
    expect(svc.targetFor(over)).toEqual({ cwd: folder, mode: 'override', workspaceId: null, branch: null, warning: null });
    expect(svc.ensureCwd(over)).toBe(folder);
    db.updateConversation(dm.id, { cwdOverride: repo });
    const onMain = svc.targetFor(db.getConversation(dm.id)!);
    expect(onMain.mode).toBe('override');
    expect(onMain.warning).toMatch(/checked out on (main|master)/);
    expect(svc.ensureCwd(db.getConversation(dm.id)!)).toBe(repo); // allowed, with the warning shown in the UI
    rmSync(folder, { recursive: true });
    db.updateConversation(dm.id, { cwdOverride: folder });
    expect(() => svc.ensureCwd(db.getConversation(dm.id)!)).toThrow(/no longer exists/);
  });

  it('legacy per-agent worktree folders are listed, workspace folders are not', () => {
    const { db, dataDir, svc } = setup();
    const ws = db.createWorkspace({ name: 'W', path: '/tmp/w' });
    mkdirSync(join(dataDir, 'worktrees', ws.id), { recursive: true });
    mkdirSync(join(dataDir, 'worktrees', 'old-agent-id'));
    expect(svc.legacyWorktrees()).toEqual([join(dataDir, 'worktrees', 'old-agent-id')]);
  });

  it('TurnCoordinator resumes a different Claude session per workspace for the same DM', async () => {
    const { db, dataDir, a, dm } = setup();
    const seen: (string | null)[] = [];
    const cwds: string[] = [];
    const run = async (i: RunTurnInput) => { seen.push(i.sessionId); cwds.push(i.cwd); return { text: 'ok', blocks: [{ type: 'text' as const, text: 'ok' }], sessionId: `s-${cwds.length}`, costUsd: 0, error: null }; };
    const turns = new TurnCoordinator({ db, bus: new EventBus(), run, dataDir });
    const one = db.createWorkspace({ name: 'One', path: tempRepo() });
    const two = db.createWorkspace({ name: 'Two', path: tempRepo() });
    db.setSetting('selected_workspace_id', one.id);
    await turns.startTurn(dm.id, a.id, 'hi').done;
    db.setSetting('selected_workspace_id', two.id);
    await turns.startTurn(dm.id, a.id, 'hi').done;
    db.setSetting('selected_workspace_id', one.id);
    await turns.startTurn(dm.id, a.id, 'hi').done;
    expect(seen).toEqual([null, null, 's-1']);
    expect(cwds).toEqual([join(dataDir, 'worktrees', one.id, 'chat-code-reviewer'), join(dataDir, 'worktrees', two.id, 'chat-code-reviewer'), join(dataDir, 'worktrees', one.id, 'chat-code-reviewer')]);
    expect(db.getSession(dm.id, a.id, one.id)?.claudeSessionId).toBe('s-3');
    expect(db.getSession(dm.id, a.id, two.id)?.claudeSessionId).toBe('s-2');
  });

  it('a refused cwd ends the turn with a system error message instead of running', async () => {
    const { db, dataDir, a, b } = setup();
    let ran = 0;
    const run = async () => { ran += 1; return { text: 'ok', blocks: [], sessionId: 's', costUsd: 0, error: null }; };
    const bus = new EventBus();
    const turns = new TurnCoordinator({ db, bus, run, dataDir });
    const ws = db.createWorkspace({ name: 'W', path: tempRepo() });
    const chan = db.createConversation({ kind: 'group', title: 'c', workspaceId: ws.id, branch: 'main' });
    db.addMember(chan.id, a.id); db.addMember(chan.id, b.id);
    expect(await turns.startTurn(chan.id, a.id, 'hi').done).toBeNull();
    expect(ran).toBe(0);
    expect(db.listMessages(chan.id).at(-1)?.text).toMatch(/never work on main/);
    expect(turns.isBusy(chan.id)).toBe(false);
  });
});
