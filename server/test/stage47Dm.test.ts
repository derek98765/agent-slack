import { describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { RunTurnInput, RunTurnResult } from '../src/runner.ts';
import { openTestDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { TurnCoordinator } from '../src/turns.ts';
import { Orchestrator, saidElsewhere } from '../src/orchestrator.ts';
import { convertFolderOverrides, mentionedProject, moveDmProject } from '../src/dmProject.ts';
import { taskReminder } from '../src/prompt.ts';
import { gitCommonDir } from '../src/codexRunner.ts';
import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { WorkspaceService } from '../src/workspaces.ts';
import { tempRepo } from './helpers.ts';

const MIGRATION = readFileSync(join(import.meta.dirname, '..', 'migrations', '013_dm_projects.sql'), 'utf8');

describe('stage 47: direct messages without a project', () => {
  it('migration 013 puts each DM in the project it followed: the selected one, else the first; channels are untouched', async () => {
    const db = await openTestDb();
    const one = await db.createWorkspace({ name: 'One', path: '/tmp/one' });
    const two = await db.createWorkspace({ name: 'Two', path: '/tmp/two' });
    const dm = await db.createConversation({ kind: 'direct', title: 'Bot' });
    const orphan = await db.createConversation({ kind: 'group', title: 'o' });
    await db.setSetting('selected_workspace_id', two.id);
    await db.sql.exec(MIGRATION);
    expect((await db.getConversation(dm.id))!.workspaceId).toBe(two.id);
    expect((await db.getConversation(orphan.id))!.workspaceId).toBeNull();
    // A selection that points at a deleted project: the first one, like WorkspaceService.selected().
    const other = await db.createConversation({ kind: 'direct', title: 'Other' });
    await db.setSetting('selected_workspace_id', 'gone');
    await db.sql.exec(MIGRATION);
    expect((await db.getConversation(other.id))!.workspaceId).toBe(one.id);
  });

  it('mentionedProject: by name or slug, case-insensitive, longest first, the last one written, never in code or after a word', () => {
    const ws = [{ id: 'a', name: 'agent-slack' }, { id: 'h', name: 'Hello Minds' }, { id: 'h2', name: 'Hello' }];
    expect(mentionedProject('work in #agent-slack please', ws)?.id).toBe('a');
    expect(mentionedProject('#hello minds, then', ws)?.id).toBe('h');
    expect(mentionedProject('#hello-minds', ws)?.id).toBe('h');
    expect(mentionedProject('#Hello there', ws)?.id).toBe('h2');
    expect(mentionedProject('#agent-slack first, then #Hello Minds', ws)?.id).toBe('h');
    expect(mentionedProject('issue#agent-slack and `#hello` and &#hello;', ws)).toBeNull();
    expect(mentionedProject('# Hello\nheading', ws)).toBeNull();
    expect(mentionedProject('#agent-slacker', ws)).toBeNull();
  });

  it('saidElsewhere: only what came after the DM left this project', () => {
    const m = (id: string, sender: 'user' | 'agent' | 'system', text: string, moved?: string | null) =>
      ({ id, conversationId: 'c', sender, agentId: sender === 'agent' ? 'bot' : null, kind: 'chat', text, createdAt: '', costUsd: null, reaction: null,
        blocks: moved === undefined ? [{ type: 'text', text }] : [{ type: 'text', text }, { type: 'moved', workspaceId: moved }] }) as never;
    const list = [m('1', 'user', 'hi'), m('2', 'agent', 'hello'), m('3', 'system', 'Moved to B', 'b'), m('4', 'user', 'in B'), m('5', 'agent', 'done in B'),
      m('6', 'system', 'Moved to A', 'a'), m('7', 'user', 'back')];
    const nameOf = (x: { sender: string }) => (x.sender === 'user' ? 'Derek' : x.sender === 'system' ? 'System' : 'Bot');
    expect(saidElsewhere(list, 6, '1', nameOf)).toBe('[System]: Moved to B\n[Derek]: in B\n[Bot]: done in B\n[System]: Moved to A');
    expect(saidElsewhere(list, 4, '4', nameOf)).toBe(''); // never left
    expect(saidElsewhere(list, 6, 'cleared', nameOf)).toBe('');
  });

  it('a DM moved away and back resumes its old session with what was said elsewhere; a new project starts from the chat', async () => {
    const db = await openTestDb();
    const bus = new EventBus();
    const dataDir = mkdtempSync(join(tmpdir(), 'data-'));
    const calls: RunTurnInput[] = [];
    const run = async (i: RunTurnInput): Promise<RunTurnResult> => {
      calls.push(i);
      return { text: `reply ${calls.length}`, blocks: [{ type: 'text', text: `reply ${calls.length}` }], sessionId: i.sessionId ?? `s${calls.length}`, costUsd: 0, error: null };
    };
    const turns = new TurnCoordinator({ db, bus, run, dataDir });
    const orchestrator = new Orchestrator({ db, bus, turns, userName: 'Derek' });
    const bot = db.createAgent({ name: 'Bot' });
    const dm = await db.createConversation({ kind: 'direct', title: 'Bot' });
    await db.addMember(dm.id, bot.id);
    const a = await db.createWorkspace({ name: 'Alpha', path: tempRepo() });
    const b = await db.createWorkspace({ name: 'Beta', path: tempRepo() });
    const say = async (text: string) => {
      const message = await db.insertMessage({ conversationId: dm.id, sender: 'user', text });
      orchestrator.handleUserMessage((await db.getConversation(dm.id))!, message);
      await orchestrator.whenIdle(dm.id);
    };
    const move = async (id: string | null) => moveDmProject(db, bus, (await db.getConversation(dm.id))!, id);

    await say('the plan is blue'); // No project: its scratch folder
    expect(calls[0]).toMatchObject({ cwd: join(dataDir, 'scratch', dm.id), sessionId: null, prompt: `${taskReminder(false)}\n\nthe plan is blue` });
    await move(a.id);
    await say('start in alpha');
    expect(calls[1].sessionId).toBeNull();
    expect(calls[1].cwd).toBe(join(dataDir, 'worktrees', a.id, 'chat-bot'));
    expect(calls[1].prompt).toContain('[Derek]: the plan is blue\n[Bot]: reply 1\n[System]: Moved to Alpha\n\n(Now:)\nstart in alpha');
    await move(b.id);
    await say('a detour in beta');
    await move(a.id);
    await say('back in alpha');
    expect(calls[3].sessionId).toBe('s2'); // Alpha's own session
    expect(calls[3].prompt).toBe(`${taskReminder(false)}\n\n(While this chat was in another project, it went on:)\n[System]: Moved to Beta\n[Derek]: a detour in beta\n[Bot]: reply 3\n[System]: Moved to Alpha\n\n(Now:)\nback in alpha`);
    await say('and again');
    expect(calls[4].prompt).toBe(`${taskReminder(false)}\n\nand again`);
  });

  it('a folder override becomes the DM\'s project: the project with that folder, or a new one', async () => {
    const db = await openTestDb();
    const bus = new EventBus();
    const repo = tempRepo();
    const loose = mkdtempSync(join(tmpdir(), 'loose-'));
    const known = await db.createWorkspace({ name: 'Known', path: repo });
    const dm1 = await db.createConversation({ kind: 'direct', title: 'One' });
    const dm2 = await db.createConversation({ kind: 'direct', title: 'Two' });
    const dm3 = await db.createConversation({ kind: 'direct', title: 'Three' });
    const put = (id: string, path: string) => db.sql.run('INSERT INTO conversation_paths (conversation_id, machine_id, path) VALUES ($1, $2, $3)', [id, db.machineId, path]);
    await put(dm1.id, repo);
    await put(dm2.id, loose);
    await put(dm3.id, '/no/such/folder');
    expect(await convertFolderOverrides(db, bus)).toBe(2);
    expect((await db.getConversation(dm1.id))!.workspaceId).toBe(known.id);
    const made = (await db.listWorkspaces()).find((w) => w.path === loose)!;
    expect(made.name).toBe(loose.split('/').pop());
    expect((await db.getConversation(dm2.id))!.workspaceId).toBe(made.id);
    expect((await db.conversationsInWorkspace(made.id)).map((c) => c.isMain)).toEqual([true]); // its #general
    expect((await db.getConversation(dm3.id))!.workspaceId).toBeNull();
    expect(await db.folderOverrides()).toEqual([]);
    expect((await db.listMessages(dm2.id)).at(-1)?.text).toBe(`Moved to ${made.name}`);
  });

  it('a reply records the project its turn ran in, also when the DM moves while it runs', async () => {
    const db = await openTestDb();
    const bus = new EventBus();
    const dataDir = mkdtempSync(join(tmpdir(), 'data-'));
    let release!: () => void;
    const held = new Promise<void>((r) => { release = r; });
    const run = async (): Promise<RunTurnResult> => { await held; return { text: 'done', blocks: [{ type: 'text', text: 'done' }], sessionId: 's1', costUsd: 0, error: null }; };
    const turns = new TurnCoordinator({ db, bus, run, dataDir });
    const bot = db.createAgent({ name: 'Bot' });
    const beta = await db.createWorkspace({ name: 'Beta', path: tempRepo() });
    const alpha = await db.createWorkspace({ name: 'Alpha', path: tempRepo() });
    const dm = await db.createConversation({ kind: 'direct', title: 'Bot', workspaceId: beta.id });
    await db.addMember(dm.id, bot.id);
    const { done } = turns.startTurn(dm.id, bot.id, 'run pwd');
    await new Promise((r) => setTimeout(r, 300)); // the turn has its scope and folder
    await moveDmProject(db, bus, (await db.getConversation(dm.id))!, alpha.id);
    release();
    await done;
    const reply = (await db.listMessages(dm.id)).find((m) => m.sender === 'agent')!;
    expect(reply.blocks.at(-1)).toEqual({ type: 'ran_in', workspaceId: beta.id });
  });

  it('a scratch folder made inside a repo is its own repo: git there never reaches the repo around it', async () => {
    const repo = tempRepo();
    const db = await openTestDb();
    const svc = new WorkspaceService(db, join(repo, 'data'));
    const dm = await db.createConversation({ kind: 'direct', title: 'Bot' });
    const cwd = await svc.ensureCwd(dm);
    expect(cwd).toBe(join(repo, 'data', 'scratch', dm.id));
    const top = execFileSync('git', ['-C', cwd, 'rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
    expect(realpathSync(top)).toBe(realpathSync(cwd));
    expect(await svc.ensureCwd(dm)).toBe(cwd); // again: left as it is
  });

  it('a scratch folder inside another repo gives the sandbox no git folder; a worktree does', () => {
    const repo = tempRepo();
    const scratch = join(repo, 'data', 'scratch', 'dm');
    mkdirSync(scratch, { recursive: true });
    expect(gitCommonDir(scratch)).toBeNull();
    expect(gitCommonDir(repo)).toMatch(/\.git$/);
  });
});
