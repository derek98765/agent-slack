import { describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DEFAULT_AGENT_TURNS, MAX_FIX_ROUNDS, TASK_AGENT_TURNS, type Agent } from 'shared';
import { openTestDb, type Db } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { TurnCoordinator } from '../src/turns.ts';
import { Orchestrator } from '../src/orchestrator.ts';
import { TaskStore } from '../src/tasks.ts';
import { WorkspaceService, missingProjectFiles } from '../src/workspaces.ts';
import { createChannel } from '../src/channels.ts';
import { createApp } from '../src/app.ts';
import { ProfileStore } from '../src/profile.ts';
import { importAgents, listCandidates } from '../src/importer.ts';
import { memoryDirOf, readSource } from '../src/linked.ts';
import { prepareMemories } from '../src/memoryIndex.ts';
import { decide } from '../src/permissions.ts';
import { buildPersonaAppend } from '../src/prompt.ts';
import { buildOrchestratorPrompt } from '../src/routing.ts';
import { APP_INSTRUCTIONS, buildOptions, type RunTurnInput, type RunTurnResult } from '../src/runner.ts';
import { runCodexTurn } from '../src/codexRunner.ts';
import { makeAdmin } from './helpers.ts';

const put = (path: string, text: string) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); return path; };

/** A small agent repo laid out like opstack: agents (one in a subfolder, one reached through a link), Codex adapters, memory. */
function agentRepo() {
  const repo = realpathSync(mkdtempSync(join(tmpdir(), 'opstack-')));
  put(join(repo, 'agent-memory', 'README.md'), '# Shared agent memory\n');
  put(join(repo, 'agents', 'README.md'), '# Global agents\n');
  put(join(repo, 'agents', 'bug-fixer.md'), '---\nname: bug-fixer\ndescription: Fixes one clear task.\nmodel: sonnet\nskills:\n  - no-such-skill-here\n  - anthropic-skills:chrome-browser\nmemory: project\n---\nYou fix one clear task.\n');
  put(join(repo, 'agents', 'qa-reviewer.md'), '---\nname: qa-reviewer\ndescription: Independent QA gate.\nmodel: opus\ncodex_model: gpt-x-sol\ndisallowedTools: Edit, NotebookEdit\n---\nYou review in Chrome.\n');
  put(join(repo, 'agents', 'copy', 'copyedit-bundle.md'), '---\nname: copyedit-bundle\ndescription: Merges pages.\ntools: Read, Write, Bash(git status *)\n---\nYou merge pages.\n');
  put(join(repo, 'skills', 'figma', 'agents', 'figma-reviewer.md'), '---\nname: figma-reviewer\ndescription: Checks Figma.\n---\nYou compare.\n');
  symlinkSync('../skills/figma/agents', join(repo, 'agents', 'figma-workflow'));
  put(join(repo, 'agents', 'codex', 'qa-reviewer.toml'), 'name = "qa-reviewer"\ndescription = "Independent QA gate."\ndeveloper_instructions = "Read the md file."\nmodel = "gpt-x-sol"\n');
  // ~/.claude/agents is a link to the repo's agents folder.
  const home = mkdtempSync(join(tmpdir(), 'home-'));
  symlinkSync(join(repo, 'agents'), join(home, 'agents'));
  return { repo, dir: join(home, 'agents'), codexDir: join(repo, 'agents', 'codex') };
}

async function linked(files = ['bug-fixer.md', 'qa-reviewer.md']) {
  const r = agentRepo();
  const db = await openTestDb();
  const { created } = await importAgents(db, r.dir, files);
  return { ...r, db, agents: created };
}

const agentMd = (db: Db, a: Agent) => readFileSync(db.agents.path(a.id), 'utf8');

describe('stage 41: importing from an agent repo', () => {
  it('lists agents in subfolders and links, without README.md, and says which will be linked', async () => {
    const { repo, dir } = agentRepo();
    const list = listCandidates(dir, []);
    expect(list.map((c) => c.file)).toEqual(['bug-fixer.md', 'copy/copyedit-bundle.md', 'figma-workflow/figma-reviewer.md', 'qa-reviewer.md']);
    expect(list[0].source).toBe(join(repo, 'agents', 'bug-fixer.md'));
  });

  it('reads a description with a colon in it, as Claude Code does', () => {
    const { repo } = agentRepo();
    const p = put(join(repo, 'agents', 'odd.md'), '---\nname: odd\ndescription: Merges pages: one at a time. "Never" twice\nmodel: sonnet\ntools: Read, Write\nskills:\n  - a\n---\nBody.\n');
    expect(readSource(p)).toMatchObject({ name: 'odd', description: 'Merges pages: one at a time. "Never" twice', model: 'sonnet', tools: ['Read', 'Write'], persona: 'Body.' });
  });

  it('equips the on-demand skills too, after the preloaded ones and once each', () => {
    const { repo } = agentRepo();
    const home = mkdtempSync(join(tmpdir(), 'home-'));
    for (const n of ['a', 'b']) put(join(home, '.claude', 'skills', n, 'SKILL.md'), `---\nname: ${n}\n---\n`);
    const p = put(join(repo, 'agents', 'lean.md'), '---\nname: lean\ndescription: Loads some skills later.\nskills:\n  - a\non_demand_skills:\n  - b\n  - a\n  - missing\n---\nBody.\n');
    expect(readSource(p, home).skills).toEqual(['~/.claude/skills/a', '~/.claude/skills/b']);
  });

  it('links instead of copying: settings in AGENT.md, instructions in the repo', async () => {
    const { repo, db, agents } = await linked();
    const [fixer, qa] = agents;
    expect(fixer).toMatchObject({ name: 'bug-fixer', model: 'sonnet', description: 'Fixes one clear task.', persona: 'You fix one clear task.', useChrome: true, source: join(repo, 'agents', 'bug-fixer.md') });
    expect(fixer.linked).toEqual({ skills: [], disallowedTools: [], tools: null, error: null }); // a skill that isn't on this Mac is left out
    expect(qa.linked!.disallowedTools).toEqual(['Edit', 'NotebookEdit']);
    expect(qa.disallowedTools).toEqual([]); // the app's own list stays the user's
    const md = agentMd(db, fixer);
    expect(md).toContain(`source: ${fixer.source}`);
    expect(md).not.toContain('You fix one clear task');
    expect(md).not.toContain('Fixes one clear task');
  });

  it('a Codex adapter links to the .md with the same name, on Codex with its model', async () => {
    const { repo, codexDir } = agentRepo();
    const db = await openTestDb();
    expect(listCandidates(codexDir, [], 'codex')[0].source).toBe(join(repo, 'agents', 'qa-reviewer.md'));
    const { created: [a] } = await importAgents(db, codexDir, ['qa-reviewer.toml'], 'codex');
    expect(a).toMatchObject({ engine: 'codex', model: 'gpt-x-sol', persona: 'You review in Chrome.', source: join(repo, 'agents', 'qa-reviewer.md') });
    expect(a.useChrome).toBeUndefined(); // Codex can't reach Chrome from here
  });

  it('a renamed linked agent still counts as added; a folder that is no agent repo is copied', async () => {
    const { db, dir, agents } = await linked(['bug-fixer.md']);
    db.updateAgent(agents[0].id, { name: 'Fixy' });
    expect(listCandidates(dir, db.listAgents()).find((c) => c.file === 'bug-fixer.md')!.imported).toBe(true);
    expect((await importAgents(db, dir, ['bug-fixer.md'])).skipped).toEqual(['bug-fixer.md']);
    const plain = mkdtempSync(join(tmpdir(), 'plain-'));
    put(join(plain, 'x.md'), '---\nname: Plain\ndescription: d\n---\nCopied.\n');
    const { created: [copy] } = await importAgents(db, plain, ['x.md']);
    expect(copy.source).toBeUndefined();
    expect(agentMd(db, copy)).toContain('Copied.');
  });
});

describe('stage 41: a linked agent reads its file live', () => {
  it('follows an edit to the file, and saving settings never copies the instructions', async () => {
    const { repo, db, agents: [fixer] } = await linked(['bug-fixer.md']);
    put(join(repo, 'agents', 'bug-fixer.md'), '---\nname: bug-fixer\ndescription: New line.\ndisallowedTools: WebSearch\n---\nYou now fix things differently.\n');
    expect(db.getAgent(fixer.id)).toMatchObject({ persona: 'You now fix things differently.', description: 'New line.', model: 'sonnet', linked: { disallowedTools: ['WebSearch'] } });
    db.updateAgent(fixer.id, { tone: 'friendly', model: 'opus' });
    expect(agentMd(db, fixer)).not.toContain('differently');
    expect(agentMd(db, fixer)).not.toContain('WebSearch');
    expect(db.getAgent(fixer.id)).toMatchObject({ tone: 'friendly', model: 'opus', persona: 'You now fix things differently.' });
  });

  it('stays in the list when the file is gone, but refuses to work and makes no second memory', async () => {
    const { repo, db, agents: [fixer] } = await linked(['bug-fixer.md']);
    rmSync(join(repo, 'agents', 'bug-fixer.md'));
    expect(db.getAgent(fixer.id)!.linked!.error).toContain('is not on this Mac');
    let ran = false;
    const dataDir = mkdtempSync(join(tmpdir(), 'd-'));
    const turns = new TurnCoordinator({ db, bus: new EventBus(), dataDir, run: async () => { ran = true; throw new Error('no'); } });
    const dm = (await db.listConversations())[0];
    await turns.startTurn(dm.id, fixer.id, 'hi').done;
    expect(ran).toBe(false);
    expect((await db.listMessages(dm.id)).at(-1)!.text).toContain('bug-fixer.md is not on this Mac');
    expect(existsSync(join(dataDir, 'agents', fixer.id, 'MEMORY.md'))).toBe(false);
  });

  it('the API refuses to change its instructions, and takes everything else', async () => {
    const { db, agents: [fixer] } = await linked(['bug-fixer.md']);
    const dataDir = mkdtempSync(join(tmpdir(), 'd-'));
    const bus = new EventBus();
    const turns = new TurnCoordinator({ db, bus, dataDir });
    const app = createApp({ db, bus, turns, orchestrator: new Orchestrator({ db, bus, turns }), dataDir, importDir: dataDir, profile: await new ProfileStore(db, dataDir, () => 'derek').load() } as never);
    const save = (body: object) => app.request(`/api/agents/${fixer.id}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const no = await save({ persona: 'Something else' });
    expect(no.status).toBe(400);
    expect((await no.json() as { error: string }).error).toContain('Change that file instead');
    expect((await save({ persona: fixer.persona, description: fixer.description, useChrome: false, replyLength: 'long' })).status).toBe(200);
    expect(db.getAgent(fixer.id)!.useChrome).toBeUndefined();
    expect(db.getAgent(fixer.id)!.replyLength).toBe('long');
  });
});

describe('stage 41: memory', () => {
  it('is the repo folder for a linked agent and the app folder for one made here', async () => {
    const { repo, db, agents: [fixer] } = await linked(['bug-fixer.md']);
    const mine = db.createAgent({ name: 'Mine' });
    expect(memoryDirOf('/data/agents', fixer)).toBe(join(repo, 'agent-memory', 'bug-fixer'));
    expect(memoryDirOf('/data/agents', mine)).toBe(`/data/agents/${mine.id}`);
    // Renaming it in the app doesn't move its notes.
    expect(memoryDirOf('/data/agents', db.updateAgent(fixer.id, { name: 'Fixy' })!)).toBe(join(repo, 'agent-memory', 'bug-fixer'));
  });

  it('turns get both folders, and the app never splits a repo\'s notes', async () => {
    const { repo, db, agents: [fixer] } = await linked(['bug-fixer.md']);
    const seen: RunTurnInput[] = [];
    const run = async (i: RunTurnInput): Promise<RunTurnResult> => { seen.push(i); return { text: 'ok', blocks: [{ type: 'text', text: 'ok' }], sessionId: 's', costUsd: 0, error: null }; };
    const dataDir = mkdtempSync(join(tmpdir(), 'd-'));
    const turns = new TurnCoordinator({ db, bus: new EventBus(), dataDir, run });
    await turns.startTurn((await db.listConversations())[0].id, fixer.id, 'hi').done;
    expect(seen[0].memoryDir).toBe(join(repo, 'agent-memory', 'bug-fixer'));
    expect(seen[0].agentDir).toBe(join(dataDir, 'agents', fixer.id));
    const big = `# A\n${'x'.repeat(5000)}\n`;
    put(join(repo, 'agent-memory', 'bug-fixer', 'MEMORY.md'), big);
    prepareMemories(db, dataDir);
    expect(readFileSync(join(repo, 'agent-memory', 'bug-fixer', 'MEMORY.md'), 'utf8')).toBe(big);
  });

  it('Codex may write the repo notes, and its AGENT.md is still guarded', async () => {
    const { repo, db, agents: [fixer] } = await linked(['bug-fixer.md']);
    const memoryDir = join(repo, 'agent-memory', 'bug-fixer');
    mkdirSync(memoryDir, { recursive: true });
    const agentDir = dirname(db.agents.path(fixer.id));
    const before = agentMd(db, fixer);
    let options: { additionalDirectories?: string[] } = {}; let config = '';
    await runCodexTurn({ agent: { ...fixer, engine: 'codex' }, cwd: tmpdir(), prompt: 'x', sessionId: null, userName: 'Derek', memoryDir, agentDir, onEvent: () => {} }, {
      createCodex: (o) => {
        config = String((o.config as { developer_instructions: string }).developer_instructions);
        return { startThread: (t) => { options = t as typeof options; return { runStreamed: async () => ({ events: (async function* () { writeFileSync(db.agents.path(fixer.id), 'hacked'); })() }) }; }, resumeThread: () => { throw new Error('no'); } };
      },
    });
    expect(options.additionalDirectories).toContain(memoryDir);
    expect(config).toContain(join(memoryDir, 'MEMORY.md'));
    expect(config).toContain('You have no browser here');
    expect(agentMd(db, fixer)).toBe(before);
  });
});

describe('stage 41: permissions', () => {
  it('applies the file\'s tool limits on top of the app\'s', async () => {
    const { agents: [qa, bundle] } = await linked(['qa-reviewer.md', 'copy/copyedit-bundle.md']);
    expect(decide(qa, 'Edit', { file_path: '/x' })).toBe('deny');
    expect(decide(qa, 'Write', { file_path: '/x' })).toBe('allow');
    expect(decide({ ...qa, disallowedTools: ['Write'] }, 'Write', { file_path: '/x' })).toBe('deny');
    // `tools` is an allowlist; the app's own tools and asking the user always work.
    expect(decide(bundle, 'Read', { file_path: '/x' })).toBe('allow');
    expect(decide(bundle, 'Edit', { file_path: '/x' })).toBe('deny');
    expect(decide(bundle, 'Bash', { command: 'git status -s' })).toBe('allow');
    expect(decide(bundle, 'Bash', { command: 'ls' })).toBe('deny');
    for (const t of ['mcp__updates__post_update', 'mcp__browser__open', 'AskUserQuestion', 'ToolSearch']) expect(decide(bundle, t, {})).toBe('allow');
    expect(decide(bundle, 'mcp__claude-in-chrome__navigate', {})).toBe('deny');
    expect(decide({ ...bundle, useChrome: true }, 'mcp__claude-in-chrome__navigate', {})).toBe('allow');
  });

  it('asks before a linked agent changes agent or skill files, however it reaches them; notes and reads are free', async () => {
    const { repo, dir, agents: [fixer] } = await linked(['bug-fixer.md']);
    put(join(repo, 'skills', 'ui', 'SKILL.md'), 'x');
    const own = join(repo, 'agents', 'bug-fixer.md');
    for (const file_path of [own, join(dir, 'bug-fixer.md'), join(repo, 'skills', 'ui', 'SKILL.md'), join(repo, 'agents', 'brand-new.md')]) expect(decide(fixer, 'Write', { file_path })).toBe('ask');
    expect(decide({ ...fixer, alwaysAllow: ['Write'] }, 'Write', { file_path: own })).toBe('ask');
    expect(decide(fixer, 'Bash', { command: `sed -i '' 's/a/b/' ${own}` })).toBe('ask');
    expect(decide(fixer, 'Bash', { command: `cd ${repo} && echo hi >> agents/bug-fixer.md` })).toBe('ask');
    expect(decide(fixer, 'Bash', { command: `cat ${own} 2>/dev/null | head -20 && ls` })).toBe('allow');
    expect(decide(fixer, 'Write', { file_path: join(repo, 'agent-memory', 'bug-fixer', 'memory', 'css.md') })).toBe('allow');
    expect(decide(fixer, 'Write', { file_path: '/work/README.md' })).toBe('allow');
  });
});

describe('stage 41: what an agent is given', () => {
  const input = (agent: Agent, extra: Partial<RunTurnInput> = {}): RunTurnInput => ({ agent, cwd: '/tmp/w', prompt: 'x', sessionId: null, userName: 'Derek', memoryDir: '/m', onEvent: () => {}, ...extra });
  const APP = dirname(APP_INSTRUCTIONS[0]);

  it('no Claude Code notebook for anyone, and not this app\'s CLAUDE.md in a worktree of another project', async () => {
    const db = await openTestDb();
    const mine = db.createAgent({ name: 'Mine' });
    expect(buildOptions(input(mine)).settings).toEqual({ autoMemoryEnabled: false });
    expect(buildOptions(input(mine, { cwd: join(APP, 'data', 'worktrees', 'w', 'b') })).settings).toEqual({ autoMemoryEnabled: false, claudeMdExcludes: APP_INSTRUCTIONS });
    expect(buildOptions(input(mine, { cwd: APP })).settings).toEqual({ autoMemoryEnabled: false }); // working on this app itself
  });

  it('points to project instructions that git leaves out of the worktree, and only those', () => {
    const repo = mkdtempSync(join(tmpdir(), 'repo-')); const cwd = mkdtempSync(join(tmpdir(), 'wt-'));
    put(join(repo, 'CLAUDE.md'), 'rules'); put(join(repo, 'AGENTS.md'), 'rules'); put(join(cwd, 'AGENTS.md'), 'rules'); mkdirSync(join(repo, '.claude'));
    expect(missingProjectFiles(repo, cwd, 'claude')).toEqual([join(repo, 'CLAUDE.md'), join(repo, '.claude')]);
    expect(missingProjectFiles(repo, cwd, 'codex')).toEqual([join(repo, '.claude')]);
    expect(missingProjectFiles(repo, repo, 'claude')).toEqual([]);
    const agent = { ...input({} as Agent).agent, name: 'A', persona: 'p', engine: 'claude', replyLength: 'medium', disallowedTools: [] } as unknown as Agent;
    expect(buildPersonaAppend(agent, '/m/MEMORY.md', 'Derek', null, undefined, [join(repo, 'CLAUDE.md')])).toContain(`${join(repo, 'CLAUDE.md')}: the project's rules`);
    expect(buildPersonaAppend(agent, '/m/MEMORY.md', 'Derek')).not.toContain('# Project instructions');
  });

  it('Chrome only when it is switched on, and not on a turn without tools', async () => {
    const { db, agents: [fixer] } = await linked(['bug-fixer.md']);
    expect(buildOptions(input(fixer)).extraArgs).toEqual({ chrome: null });
    expect(buildOptions(input(fixer, { noTools: true })).extraArgs).toBeUndefined();
    expect(buildOptions(input(db.createAgent({ name: 'Mine' }))).extraArgs).toBeUndefined();
  });

  it('the working rules go to linked agents only', async () => {
    const { db, agents: [fixer] } = await linked(['bug-fixer.md']);
    const text = buildPersonaAppend(fixer, '/m/MEMORY.md', 'Derek', null, '/a');
    for (const s of ['# Working in this app', 'never push', 'user\'s real Chrome', 'only the backup', 'backup described above', 'suggest the exact change and wait']) expect(text).toContain(s);
    expect(text).not.toContain('/a/AGENT.md');
    const mine = buildPersonaAppend(db.createAgent({ name: 'Mine', persona: 'p' }), '/m/MEMORY.md', 'Derek');
    expect(text).not.toContain('You have a headless browser');
    expect(mine).toContain('You have a headless browser');
    for (const s of ['# Working in this app', 'real Chrome']) expect(mine).not.toContain(s);
    expect(mine).toContain('/m/AGENT.md');
    expect(buildPersonaAppend({ ...fixer, useChrome: undefined }, '/m/MEMORY.md', 'Derek')).toContain('Where your skills ask for Claude for Chrome, use the headless browser');
  });
});

describe('stage 41: fix rounds', () => {
  it('work and task channels allow enough turns for them; discussions keep the default', async () => {
    const db = await openTestDb();
    const bus = new EventBus();
    const admin = db.createAgent({ name: 'Admin' });
    await makeAdmin(db, admin.id);
    const worker = db.createAgent({ name: 'Builder' });
    const dataDir = mkdtempSync(join(tmpdir(), 'd-'));
    const ws = await db.createWorkspace({ name: 'W', path: mkdtempSync(join(tmpdir(), 'ws-')) });
    const deps = { db, bus, tasks: new TaskStore(db.sql), workspaces: new WorkspaceService(db, dataDir), dataDir, userName: () => 'Derek' };
    const cap = async (kind: 'work' | 'task') => (await createChannel(deps, { kind, title: kind, workspaceId: ws.id, memberIds: [worker.id] })).conversation.maxAgentTurns;
    const legacy = await db.createConversation({ kind: 'group', title: 'discussion', workspaceId: ws.id, mode: 'discuss' });
    expect([await cap('work'), await cap('task'), legacy.maxAgentTurns]).toEqual([TASK_AGENT_TURNS, TASK_AGENT_TURNS, DEFAULT_AGENT_TURNS]);
    expect(TASK_AGENT_TURNS).toBe(10);
  });

  it('a task channel has room for exactly three fix rounds and the admin\'s last word', async () => {
    const db = await openTestDb();
    const bus = new EventBus();
    const [pm, builder, qa] = ['PM', 'Builder', 'QA'].map((name) => db.createAgent({ name }));
    const conv = await db.createConversation({ kind: 'group', title: 'task-x', maxAgentTurns: TASK_AGENT_TURNS });
    for (const a of [pm, builder, qa]) await db.addMember(conv.id, a.id);
    await makeAdmin(db, pm.id);
    await new TaskStore(db.sql).create('ws', { title: 'X', description: '', status: 'in_progress', assignee: null, priority: 'medium', branch: null, conversationId: conv.id });
    const ran: string[] = [];
    const run = async (i: RunTurnInput): Promise<RunTurnResult> => {
      ran.push(i.agent.name);
      const n = ran.filter((x) => x === 'PM').length;
      const text = i.agent.name === 'Builder' ? 'built' : i.agent.name === 'QA' ? 'FAIL: 1. still broken'
        : n <= 1 + MAX_FIX_ROUNDS ? `@Builder: round ${n - 1}\nTHEN\n@QA: check` : 'SAY: Still broken after 3 fix rounds.';
      return { text, blocks: [{ type: 'text', text }], sessionId: `s-${i.agent.id}`, costUsd: 0, error: null };
    };
    const turns = new TurnCoordinator({ db, bus, run, dataDir: mkdtempSync(join(tmpdir(), 'd-')) });
    const orch = new Orchestrator({ db, bus, turns, userName: 'Derek' });
    await db.insertMessage({ conversationId: conv.id, sender: 'user', kind: 'task', text: 'Fix it' });
    orch.handleTaskBrief((await db.getConversation(conv.id))!);
    await orch.whenIdle(conv.id);
    expect(ran.filter((x) => x === 'Builder')).toHaveLength(1 + MAX_FIX_ROUNDS);
    const texts = (await db.listMessages(conv.id)).map((m) => m.text);
    expect(texts.at(-1)).toBe('Still broken after 3 fix rounds.');
    expect(texts.some((t) => /replies paused/.test(t))).toBe(false);
  });

  it('tells the admin the rule in a task channel only', async () => {
    const db = await openTestDb();
    const base = { title: 't', members: db.listAgents(), self: db.createAgent({ name: 'PM' }), userName: 'Derek', bundle: 'x' };
    expect(buildOrchestratorPrompt({ ...base, anyAgent: true })).toContain('At most 3 fix rounds');
    expect(buildOrchestratorPrompt(base)).not.toContain('fix rounds');
  });
});
