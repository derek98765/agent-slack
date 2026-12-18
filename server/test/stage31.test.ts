import { describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { APP_TOOLS, ASSISTANT_ID, PM_ID, appToolName, type Message, type ServerEvent } from 'shared';
import { openTestDb, type Db } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { TurnCoordinator, type RunFn } from '../src/turns.ts';
import { Orchestrator, buildCatchUp } from '../src/orchestrator.ts';
import { ApprovalBroker, createCanUseTool, decide } from '../src/permissions.ts';
import { createApp } from '../src/app.ts';
import { ProfileStore } from '../src/profile.ts';
import { ensureSeed } from '../src/seed.ts';
import { ensureAdmin } from '../src/admin.ts';
import { createAppTools, expandPath, type AppTools } from '../src/appTool.ts';
import { buildOptions, type RunTurnInput } from '../src/runner.ts';
import { buildPersonaAppend } from '../src/prompt.ts';
import { TaskStore } from '../src/tasks.ts';

type ToolResult = { content: Array<{ type: string; text?: string }>; isError?: boolean };

/** A full app on a fresh database. `run` fakes the model; by default it answers "hi". */
async function setup(opts: { run?: RunFn; db?: Db } = {}) {
  const db = opts.db ?? await openTestDb();
  const bus = new EventBus();
  const events: ServerEvent[] = [];
  bus.subscribe((e) => events.push(e));
  await ensureSeed(db);
  await ensureAdmin(db);
  const dataDir = mkdtempSync(join(tmpdir(), 'data-'));
  const approvals = new ApprovalBroker({ db, bus });
  const run: RunFn = opts.run ?? (async () => ({ text: 'hi', blocks: [{ type: 'text', text: 'hi' }], sessionId: 's', costUsd: 0, error: null }));
  // The app is made after the coordinator, as in index.ts: the tools call it lazily.
  let tools: AppTools | null = null;
  const turns = new TurnCoordinator({ db, bus, run, dataDir, approvals, appTools: (channelId) => (channelId ? createAppTools({ fetch: (url, init) => app.request(url, init), channelId }) : (tools ??= createAppTools({ fetch: (url, init) => app.request(url, init) }))) });
  const orchestrator = new Orchestrator({ db, bus, turns, userName: 'Derek' });
  const engines = () => ({ codex: { available: false, version: null, authMode: null, models: [], reason: 'not installed' }, minds: { available: false, version: null, reason: 'no', minds: [] } });
  const app = createApp({ db, bus, turns, orchestrator, approvals, dataDir, importDir: join(dataDir, 'none'), profile: new ProfileStore(db, dataDir, () => 'derek'), engines });
  const call = (method: string, url: string, body?: unknown) =>
    app.request(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const appTools = () => (tools ??= createAppTools({ fetch: (url, init) => app.request(url, init) }));
  const tool = async (name: string, args: object) => (await appTools().definitions.find((t) => t.name === name)!.handler(args as never, {})) as ToolResult;
  const out = (r: ToolResult) => r.content.map((c) => c.text ?? '').join('\n');
  return { db, bus, events, dataDir, approvals, turns, orchestrator, call, tool, out, appTools };
}

const dmOf = async (db: Db, agentId: string) => (await db.conversationsForAgent(agentId)).find((c) => c.kind === 'direct')!;
const idle = async (orchestrator: Orchestrator, id: string) => { for (let i = 0; i < 200 && (orchestrator.isActive(id)); i++) await new Promise((r) => setTimeout(r, 10)); };

describe('stage 31/39: the admin', () => {
  it('uses the device’s chosen project location when no project path is supplied', async () => {
    const { db, call, tool } = await setup();
    try {
      const route = '/api/settings/project-location';
      const defaultPath = join(homedir(), 'Projects');
      expect(await (await call('GET', route)).json()).toEqual({ path: defaultPath, defaultPath });
      expect((await call('PUT', route, { path: 'relative' })).status).toBe(400);
      expect(await (await call('PUT', route, { path: ' ~ ' })).json()).toEqual({ path: homedir(), defaultPath });
      const custom = mkdtempSync(join(tmpdir(), 'project-location-'));
      expect(await (await call('PUT', route, { path: custom })).json()).toEqual({ path: custom, defaultPath });

      const created = await call('POST', '/api/workspaces', { name: 'My project', newFolder: true });
      expect(created.status).toBe(201);
      expect(await created.json()).toMatchObject({ name: 'My project', path: join(custom, 'My project') });
      expect(existsSync(join(custom, 'My project'))).toBe(true);
      expect((await call('POST', '/api/workspaces', { name: '../outside', newFolder: true })).status).toBe(400);
      expect((await tool('add_workspace', { name: 'Team project' })).isError).toBeUndefined();
      expect(existsSync(join(custom, 'Team project'))).toBe(true);

      expect(await (await call('PUT', route, { path: null })).json()).toEqual({ path: defaultPath, defaultPath });
      expect(existsSync(join(custom, 'My project'))).toBe(true);
    } finally {
      await db.close();
    }
  });

  it('a new install starts with the PM as admin and the build team, each with a DM, once', async () => {
    const { db } = await setup();
    const names = db.listAgents().map((a) => a.name).sort();
    expect(names).toEqual(['Bug Fixer', 'Design Engineer', 'PM', 'QA Reviewer', 'Visual Designer']);
    expect(db.admin()?.id).toBe(PM_ID);
    for (const a of db.listAgents()) expect(await dmOf(db, a.id)).toBeTruthy();
    // Starting again (or after the user removed a starter) brings nothing back.
    await db.deleteAgent(db.listAgents().find((a) => a.name === 'QA Reviewer')!.id);
    await ensureSeed(db); await ensureAdmin(db);
    expect(db.listAgents()).toHaveLength(4);
    expect((await db.listConversations()).filter((c) => c.kind === 'direct')).toHaveLength(4);
  });

  it('an existing install gets no new agents; the Assistant stays an ordinary agent, and the PM gets the badge on Sonnet', async () => {
    const db = await openTestDb();
    await db.setSetting('seeded', '1');
    const mine = db.createAgent({ name: 'Builder' });
    db.agents.put({ ...db.createAgent({ name: 'Assistant' }), id: ASSISTANT_ID });
    db.agents.put({ ...db.createAgent({ name: 'oscary', model: 'haiku' }), id: PM_ID });
    await setup({ db });
    expect(db.getAgent(mine.id)).toBeTruthy();
    expect(db.admin()).toMatchObject({ id: PM_ID, name: 'oscary', model: null });
    expect(db.getAgent(ASSISTANT_ID)?.admin).toBeUndefined();
  });

  it('the Assistant can be deleted and can join channels now', async () => {
    const db = await openTestDb();
    await db.setSetting('seeded', '1');
    const a = db.createAgent({ name: 'Assistant' });
    db.agents.put({ ...a, id: ASSISTANT_ID });
    const { call } = await setup({ db });
    const wsId = (await db.createWorkspace({ name: 'W', path: mkdtempSync(join(tmpdir(), 'ws-')) })).id;
    const ch = await call('POST', '/api/conversations', { title: 'x', memberIds: [ASSISTANT_ID], workspaceId: wsId });
    expect(ch.status).toBe(201);
    expect((await call('DELETE', `/api/agents/${ASSISTANT_ID}`)).status).toBe(204);
  });

  it('knows the app in its prompt, even after its persona is edited; in a channel it gets the short version', async () => {
    const { db } = await setup();
    db.updateAgent(PM_ID, { persona: 'Brief.' });
    const prompt = buildPersonaAppend(db.getAgent(PM_ID)!, '/m/MEMORY.md', 'Derek');
    expect(prompt).toMatch(/You set up the app for the user/);
    expect(prompt).toMatch(/Brief\./);
    const inChannel = buildPersonaAppend({ ...db.getAgent(PM_ID)!, inChannel: true } as never, '/m/MEMORY.md', 'Derek');
    expect(inChannel).toMatch(/In channels you only read and coordinate/);
    expect(inChannel).not.toMatch(/You set up the app/);
    const dev = db.listAgents().find((a) => a.name === 'Design Engineer')!;
    expect(buildPersonaAppend(dev, '/m/MEMORY.md', 'Derek')).not.toMatch(/You are the Manager/);
  });
});

describe('stage 31: app tools', () => {
  it('every tool in the shared list exists, and only the edits and removals ask first', async () => {
    const { appTools, db } = await setup();
    expect(appTools().definitions.map((d) => d.name).sort()).toEqual(APP_TOOLS.filter((t) => !t.main).map((t) => t.name).sort());
    const admin = db.admin()!;
    for (const t of APP_TOOLS) expect(decide(admin, appToolName(t.name), {})).toBe(t.ask ? 'ask' : 'allow');
  });

  it('adds a workspace from a ~ path, creates agents and a channel, adds a task, and lists them', async () => {
    const { db, tool, out, events } = await setup();
    const folder = mkdtempSync(join(tmpdir(), 'proj-'));
    expect(expandPath('~/Projects/foo')).toMatch(/\/Projects\/foo$/);
    let r = await tool('add_workspace', { path: folder, name: 'Shop' });
    expect(r.isError).toBeFalsy();
    const ws = (await db.listWorkspaces())[0];
    expect(ws).toMatchObject({ name: 'Shop', path: folder });
    expect(events.some((e) => e.type === 'workspaces.changed')).toBe(true);

    // The starter Design Engineer is already there, so the name clash rule applies.
    r = await tool('create_agent', { templateId: 'design-engineer' });
    expect(out(r)).toMatch(/Created Design Engineer 2/);
    // A template's skills and Chrome come with it (stage 51).
    expect(db.listAgents().find((a) => a.name === 'Design Engineer 2')).toMatchObject({
      avatar: '📐', useChrome: true, skills: expect.arrayContaining(['~/.claude/skills/ui-design', '~/.claude/skills/implement-solution']),
    });
    expect(out(await tool('create_agent', { templateId: 'Design Engineer' }))).toMatch(/Created Design Engineer 3/);
    // A Codex template on a Mac without Codex runs on Claude.
    await tool('create_agent', { templateId: '2d-artist' });
    expect(db.listAgents().find((a) => a.name === '2D Artist')).toMatchObject({ engine: 'claude', model: null });
    expect(out(await tool('create_agent', { name: 'Scribe', description: 'Takes notes', avatar: '🖊️' }))).toMatch(/Created Scribe/);
    expect(events.filter((e) => e.type === 'agents.changed').length).toBeGreaterThanOrEqual(4);

    r = await tool('create_channel', { name: '#web', members: ['Design Engineer 2', 'visual designer'] });
    expect(out(r)).toMatch(/Created #web/);
    const web = (await db.listConversations()).find((c) => c.title === 'web')!;
    expect(web).toMatchObject({ kind: 'group', workspaceId: ws.id, orchestratorId: PM_ID, mode: 'work', taskId: expect.any(String) });
    expect(web.members.map((m) => m.name).sort()).toEqual(['Design Engineer 2', 'PM', 'Visual Designer']);
    expect(events.some((e) => e.type === 'conversation.created')).toBe(true);
    expect((await tool('create_channel', { name: 'solo', members: ['Nobody'] })).isError).toBe(true);

    r = await tool('create_task', { title: 'Build the cart', priority: 'high', waitingOnYou: true });
    expect(out(r)).toMatch(/Build the cart/);
    const tasks = await new TaskStore(db.sql).list(ws.id);
    expect(tasks.find((t) => t.title === 'Build the cart')).toMatchObject({ priority: 'high', status: 'backlog', assignee: 'user' });

    expect(out(await tool('list_workspaces', {}))).toMatch(/Shop \(id /);
    expect(out(await tool('list_agents', {}))).toMatch(/PM \(id pm\) \[Manager: you\]/);
    expect(out(await tool('list_templates', {}))).toMatch(/Design Engineer \(id design-engineer, Build\)/);
    expect(out(await tool('list_templates', {}))).not.toMatch(/Teams:/);
    expect(out(await tool('list_channels', { workspace: 'Shop' }))).toMatch(/#web/);
    expect(out(await tool('list_tasks', {}))).toMatch(/Build the cart .*high .*waiting on the user/);
  });

  it('posts in a channel for the user; the admin itself takes it as the request', async () => {
    const prompts: { agentId: string; prompt: string }[] = [];
    const s = await setup({ run: async (i) => { prompts.push({ agentId: i.agent.id, prompt: i.prompt }); return { text: 'DONE', blocks: [], sessionId: 's', costUsd: 0, error: null }; } });
    await s.tool('add_workspace', { path: mkdtempSync(join(tmpdir(), 'proj-')) });
    await s.tool('create_channel', { name: 'web', members: ['Design Engineer'] });
    const web = (await s.db.listConversations()).find((c) => c.title === 'web')!;
    const r = await s.tool('post_message', { channel: '#web', text: 'Build a landing page' });
    expect(r.isError).toBeFalsy();
    await idle(s.orchestrator, web.id);
    const msg = (await s.db.listMessages(web.id)).find((m) => m.text === 'Build a landing page')!;
    expect(msg).toMatchObject({ sender: 'agent', agentId: PM_ID, kind: 'relay' });
    const pm = prompts.find((p) => p.agentId === PM_ID);
    expect(pm?.prompt).toMatch(/\[Derek\]: Build a landing page/);
    // Only in channels.
    const dm = await dmOf(s.db, 'pm');
    expect((await s.call('POST', `/api/conversations/${dm.id}/messages`, { text: 'x', asAdmin: true })).status).toBe(400);
  });

  it('edits and removes agents, channels and workspaces, and changes settings, when allowed', async () => {
    const { db, tool, out, call } = await setup();
    await tool('add_workspace', { path: mkdtempSync(join(tmpdir(), 'proj-')), name: 'A' });
    await tool('add_workspace', { path: mkdtempSync(join(tmpdir(), 'proj-')), name: 'B' });
    await tool('create_channel', { name: 'web', members: ['Design Engineer'], workspace: 'A' });
    expect(out(await tool('update_agent', { agent: 'QA Reviewer', description: 'Reviews PRs', model: 'opus' }))).toMatch(/Updated QA Reviewer/);
    expect(db.listAgents().find((a) => a.name === 'QA Reviewer')).toMatchObject({ description: 'Reviews PRs', model: 'opus' });
    expect(out(await tool('update_channel', { channel: 'web', mode: 'discuss', addMembers: ['QA Reviewer'], maxCostUsd: 2 }))).toMatch(/added QA Reviewer/);
    let web = (await db.listConversations()).find((c) => c.title === 'web')!;
    expect(web).toMatchObject({ mode: 'discuss', maxCostUsd: 2 });
    expect(web.members.map((m) => m.name)).toContain('QA Reviewer');
    // The admin itself can't leave; renaming the channel leaves the card's title alone.
    expect((await tool('update_channel', { channel: 'web', removeMembers: ['PM'] })).isError).toBe(true);
    await tool('update_channel', { channel: 'web', name: 'site' });
    web = (await db.listConversations()).find((c) => c.id === web.id)!;
    expect(web.title).toBe('site');
    expect((await new TaskStore(db.sql).get(web.taskId!))?.title).toBe('web');
    expect(out(await tool('remove_agent', { agent: 'Visual Designer' }))).toMatch(/Removed/);
    expect(db.listAgents().some((a) => a.name === 'Visual Designer')).toBe(false);
    expect((await tool('remove_agent', { agent: 'PM' })).isError).toBe(true);
    expect(out(await tool('remove_channel', { channel: 'site' }))).toMatch(/Deleted #site/);
    expect((await db.listConversations()).some((c) => c.title === 'site')).toBe(false);
    expect(out(await tool('remove_workspace', { workspace: 'B' }))).toMatch(/Removed the project B/);
    expect((await db.listWorkspaces()).map((w) => w.name)).toEqual(['A']);
    await call('PUT', '/api/settings', { tipSeen: 'channel' });
    expect(out(await tool('change_settings', { displayName: 'Dee', showTipsAgain: true }))).toMatch(/display name is Dee/);
    expect((await (await call('GET', '/api/profile')).json()).displayName).toBe('Dee');
    expect((await (await call('GET', '/api/settings')).json()).tipsSeen).toEqual([]);
  });

  it('ask-first tools show an approval card and do nothing when denied', async () => {
    const { db, approvals, events, tool } = await setup();
    const admin = db.admin()!;
    const dm = await dmOf(db, admin.id);
    const can = createCanUseTool({ agent: admin, conversationId: dm.id, broker: approvals, db });
    const opts = { signal: new AbortController().signal, toolUseID: 't1', requestId: 'r1' } as Parameters<typeof can>[2];
    // What the SDK does: ask canUseTool, and only run the tool when allowed.
    const attempt = async (name: string, input: Record<string, unknown>, answer: 'allow' | 'deny') => {
      const p = can(appToolName(name), input, opts);
      await new Promise((r) => setTimeout(r, 20));
      const pending = await approvals.pending(dm.id);
      expect(pending).toHaveLength(1);
      expect(pending[0]).toMatchObject({ agentId: admin.id, toolName: appToolName(name) });
      await approvals.resolve(pending[0].id, answer);
      const res = await p;
      if (res?.behavior === 'allow') await tool(name, input);
      return res?.behavior;
    };
    expect(await attempt('remove_agent', { agent: 'QA Reviewer' }, 'deny')).toBe('deny');
    expect(db.listAgents().some((a) => a.name === 'QA Reviewer')).toBe(true);
    expect(events.some((e) => e.type === 'approval.requested' && e.approval.toolName === appToolName('remove_agent'))).toBe(true);
    expect(await attempt('remove_agent', { agent: 'QA Reviewer' }, 'allow')).toBe('allow');
    expect(db.listAgents().some((a) => a.name === 'QA Reviewer')).toBe(false);
    // Reads and additions never ask.
    await expect(can(appToolName('list_agents'), {}, opts)).resolves.toEqual({ behavior: 'allow' });
    await expect(can(appToolName('create_agent'), { templateId: 'design-engineer' }, opts)).resolves.toEqual({ behavior: 'allow' });
  });

  it('only the admin gets the app tools: all of them in its DM, the channel ones read-only in a channel', async () => {
    const seen: Record<string, RunTurnInput> = {};
    const s = await setup({ run: async (i) => { seen[`${i.agent.id}:${i.conversationId}`] = i; return { text: 'ok', blocks: [{ type: 'text', text: 'ok' }], sessionId: 's', costUsd: 0, error: null }; } });
    const dev = s.db.listAgents().find((a) => a.name === 'Design Engineer')!;
    for (const id of [PM_ID, dev.id]) await s.turns.startTurn((await dmOf(s.db, id)).id, id, 'hello').done;
    expect(seen[`${PM_ID}:${(await dmOf(s.db, PM_ID)).id}`].appServer).toBeTruthy();
    expect(seen[`${dev.id}:${(await dmOf(s.db, dev.id)).id}`].appServer).toBeUndefined();
    // In a channel: read-only, and only the channel tools.
    await s.tool('add_workspace', { path: mkdtempSync(join(tmpdir(), 'proj-')) });
    await s.tool('create_channel', { name: 'web', members: ['Design Engineer'] });
    const web = (await s.db.listConversations()).find((c) => c.title === 'web')!;
    await s.turns.startTurn(web.id, PM_ID, 'hello').done;
    const inChannel = seen[`${PM_ID}:${web.id}`];
    expect(inChannel.agent.disallowedTools).toEqual(expect.arrayContaining(['Edit', 'Write', 'Bash']));
    expect(inChannel.appServer).toBeTruthy();
    const channelTools = createAppTools({ fetch: (url, init) => new Request(url, init) as never, channelId: web.id }).definitions.map((d) => d.name).sort();
    expect(channelTools).toEqual(APP_TOOLS.filter((t) => t.channel).map((t) => t.name).sort());
    expect(channelTools).not.toContain('create_agent');
    // And the SDK options carry the `app` server only when given one.
    const base = { agent: s.db.getAgent(PM_ID)!, cwd: '/tmp', prompt: 'x', sessionId: null, userName: 'D', memoryDir: '/tmp', onEvent: () => {} } as RunTurnInput;
    expect(Object.keys(buildOptions(base).mcpServers ?? {})).toEqual(['updates']); // post_update, every Claude turn (stage 38)
    expect(Object.keys(buildOptions({ ...base, appServer: s.appTools().server }).mcpServers ?? {})).toEqual(['app', 'updates']);
  });

  it("the admin's relayed post reads as the user's in a catch-up, even for the admin; its own replies keep its name", () => {
    const m = (over: Partial<Message>): Message => ({ id: Math.random().toString(), conversationId: 'c', sender: 'agent', agentId: PM_ID, kind: 'relay', text: 'do it', blocks: [], costUsd: null, createdAt: '', ...over });
    const bob = { id: 'b', name: 'Bob' } as never;
    const pm = { id: PM_ID, name: 'PM' } as never;
    expect(buildCatchUp([m({})], bob, [bob, pm], null, 'Derek', false, 'x').bundle).toBe('[Derek]: do it');
    expect(buildCatchUp([m({})], pm, [bob, pm], null, 'Derek', false, 'x').bundle).toBe('[Derek]: do it');
    expect(buildCatchUp([m({ kind: 'chat' })], bob, [bob, pm], null, 'Derek', false, 'x').bundle).toBe('[PM]: do it');
  });
});

describe('stage 31: one-time tips', () => {
  it('remembers each tip once, and "Show tips again" brings them back', async () => {
    const { call } = await setup();
    const seen = async () => (await (await call('GET', '/api/settings')).json()).tipsSeen;
    expect(await seen()).toEqual([]);
    await call('PUT', '/api/settings', { tipSeen: 'channel' });
    await call('PUT', '/api/settings', { tipSeen: 'channel' });
    await call('PUT', '/api/settings', { tipSeen: 'approval' });
    expect(await seen()).toEqual(['channel', 'approval']);
    expect((await call('PUT', '/api/settings', { tipSeen: 'nope' })).status).toBe(400);
    await call('PUT', '/api/settings', { tipsSeen: [] });
    expect(await seen()).toEqual([]);
  });
});
