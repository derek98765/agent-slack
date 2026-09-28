import { describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { APP_TOOLS, ASSISTANT_ID, PM_ID, appToolName, type Message, type ServerEvent } from 'shared';
import { openTestDb, type Db } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { TurnCoordinator, type RunFn } from '../src/turns.ts';
import { Orchestrator, buildCatchUp } from '../src/orchestrator.ts';
import { ApprovalBroker, createCanUseTool, decide } from '../src/permissions.ts';
import { createApp } from '../src/app.ts';
import { ProfileStore } from '../src/profile.ts';
import { ensureAssistant, ensurePm, ensureSeed } from '../src/seed.ts';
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
  await ensureAssistant(db);
  await ensurePm(db);
  const dataDir = mkdtempSync(join(tmpdir(), 'data-'));
  const approvals = new ApprovalBroker({ db, bus });
  const run: RunFn = opts.run ?? (async () => ({ text: 'hi', blocks: [{ type: 'text', text: 'hi' }], sessionId: 's', costUsd: 0, error: null }));
  // The app is made after the coordinator, as in index.ts: the tools call it lazily.
  let tools: AppTools | null = null;
  const turns = new TurnCoordinator({ db, bus, run, dataDir, approvals, appTools: () => (tools ??= createAppTools({ fetch: (url, init) => app.request(url, init) })) });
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

describe('stage 31: the Assistant', () => {
  it('a new install starts with the Assistant, the PM and three starter agents, each with a DM, once', async () => {
    const { db } = await setup();
    const names = db.listAgents().map((a) => a.name).sort();
    expect(names).toEqual(['Assistant', 'Code Reviewer', 'Frontend Engineer', 'PM', 'UI/UX Designer']);
    expect(db.getAgent(ASSISTANT_ID)?.engine).toBe('claude');
    for (const a of db.listAgents()) expect(await dmOf(db, a.id)).toBeTruthy();
    // Starting again (or after the user removed a starter) brings nothing back.
    await db.deleteAgent(db.listAgents().find((a) => a.name === 'Code Reviewer')!.id);
    await ensureSeed(db); await ensureAssistant(db); await ensurePm(db);
    expect(db.listAgents()).toHaveLength(4);
    expect((await db.listConversations()).filter((c) => c.kind === 'direct')).toHaveLength(4);
  });

  it('an existing install gets no new agents, only the Assistant', async () => {
    const db = await openTestDb();
    const mine = db.createAgent({ name: 'Builder' });
    await setup({ db });
    expect(db.listAgents().map((a) => a.name).sort()).toEqual(['Assistant', 'Builder', 'PM']);
    expect(db.getAgent(mine.id)).toBeTruthy();
  });

  it('the old seeded "Assistant" becomes the special one and keeps its history, memory and tasks', async () => {
    const db = await openTestDb();
    await db.setSetting('seeded', '1');
    const old = db.createAgent({ name: 'Assistant', avatar: '🤖', persona: 'A friendly, concise general-purpose coding assistant.', model: 'opus' });
    const dm = await db.createConversation({ kind: 'direct', title: 'Assistant' });
    await db.addMember(dm.id, old.id);
    await db.insertMessage({ conversationId: dm.id, sender: 'user', text: 'hello' });
    await db.insertMessage({ conversationId: dm.id, sender: 'agent', agentId: old.id, text: 'hi there' });
    await db.upsertSession({ conversationId: dm.id, agentId: old.id, claudeSessionId: 'sess-1', costUsd: 0.5 });
    writeFileSync(join(db.agents.dir, old.id, 'MEMORY.md'), '- remember this\n');
    const ws = await db.createWorkspace({ name: 'W', path: mkdtempSync(join(tmpdir(), 'ws-')) });
    const task = await new TaskStore(db.sql).create(ws.id, { title: 'T', description: '', status: 'backlog', assignee: old.id, priority: 'medium', branch: null, conversationId: null });

    const agent = await ensureAssistant(db);
    expect(agent.id).toBe(ASSISTANT_ID);
    expect(agent).toMatchObject({ name: 'Assistant', avatar: '🤖', model: 'opus', engine: 'claude' });
    expect(agent.persona).not.toMatch(/general-purpose coding/);
    expect(db.getAgent(old.id)).toBeNull();
    expect(existsSync(join(db.agents.dir, ASSISTANT_ID, 'MEMORY.md'))).toBe(true);
    const conv = await dmOf(db, ASSISTANT_ID);
    expect(conv.id).toBe(dm.id);
    expect((await db.listMessages(dm.id)).map((m) => [m.text, m.agentId])).toEqual([['hello', null], ['hi there', ASSISTANT_ID]]);
    expect((await db.getSession(dm.id, ASSISTANT_ID))?.claudeSessionId).toBe('sess-1');
    expect((await new TaskStore(db.sql).get(task.id))?.assignee).toBe(ASSISTANT_ID);
    // One Assistant, one DM: nothing new on the next start.
    await ensureAssistant(db);
    expect(db.listAgents().filter((a) => a.name === 'Assistant')).toHaveLength(1);
    expect((await db.conversationsForAgent(ASSISTANT_ID)).filter((c) => c.kind === 'direct')).toHaveLength(1);
  });

  it("keeps a persona the user wrote when migrating, and makes a fresh Assistant when there's none", async () => {
    const db = await openTestDb();
    await db.setSetting('seeded', '1');
    db.createAgent({ name: 'assistant', persona: 'Talk like a pirate.' });
    expect((await ensureAssistant(db)).persona).toBe('Talk like a pirate.');
    const db2 = await openTestDb();
    await db2.setSetting('seeded', '1');
    const fresh = await ensureAssistant(db2);
    expect(fresh).toMatchObject({ id: ASSISTANT_ID, name: 'Assistant', engine: 'claude' });
    expect(await dmOf(db2, ASSISTANT_ID)).toBeTruthy();
  });

  it("can't be removed or moved off Claude, and isn't a channel member; its name, avatar, persona and model can change", async () => {
    const { db, call } = await setup();
    const del = await call('DELETE', `/api/agents/${ASSISTANT_ID}`);
    expect(del.status).toBe(400);
    expect(db.getAgent(ASSISTANT_ID)).toBeTruthy();
    expect((await call('PUT', `/api/agents/${ASSISTANT_ID}`, { engine: 'codex' })).status).toBe(400);
    const put = await call('PUT', `/api/agents/${ASSISTANT_ID}`, { name: 'Jarvis', avatar: '🦊', persona: 'Brief.', model: 'haiku' });
    expect(put.status).toBe(200);
    expect(db.getAgent(ASSISTANT_ID)).toMatchObject({ name: 'Jarvis', avatar: '🦊', persona: 'Brief.', model: 'haiku' });
    await call('POST', '/api/workspaces', { path: mkdtempSync(join(tmpdir(), 'ws-')) });
    const wsId = (await (await call('GET', '/api/workspaces')).json()).workspaces[0].id;
    const fe = db.listAgents().find((a) => a.name === 'Frontend Engineer')!;
    expect((await call('POST', '/api/conversations', { title: 'x', memberIds: [PM_ID, ASSISTANT_ID, fe.id], workspaceId: wsId })).status).toBe(400);
    const ch = await (await call('POST', '/api/conversations', { title: 'x', memberIds: [PM_ID, fe.id], orchestratorId: PM_ID, workspaceId: wsId })).json();
    expect((await call('POST', `/api/conversations/${ch.id}/members`, { agentId: ASSISTANT_ID })).status).toBe(400);
  });

  it('knows the app in every prompt, even after its persona is edited', async () => {
    const { db } = await setup();
    db.updateAgent(ASSISTANT_ID, { persona: 'Brief.' });
    const prompt = buildPersonaAppend(db.getAgent(ASSISTANT_ID)!, '/m/MEMORY.md', 'Derek');
    expect(prompt).toMatch(/only agent that can change the app/);
    expect(prompt).toMatch(/Brief\./);
    expect(buildPersonaAppend(db.getAgent(PM_ID)!, '/m/MEMORY.md', 'Derek')).not.toMatch(/change the app/);
  });
});

describe('stage 31: app tools', () => {
  it('every tool in the shared list exists, and only the edits and removals ask first', async () => {
    const { appTools } = await setup();
    expect(appTools().definitions.map((d) => d.name).sort()).toEqual(APP_TOOLS.map((t) => t.name).sort());
    const assistant = (await setup()).db.getAgent(ASSISTANT_ID)!;
    for (const t of APP_TOOLS) expect(decide(assistant, appToolName(t.name), {})).toBe(t.ask ? 'ask' : 'allow');
  });

  it('adds a workspace from a ~ path, creates agents and a channel, uses a team, adds a task, and lists them', async () => {
    const { db, tool, out, events } = await setup();
    const folder = mkdtempSync(join(tmpdir(), 'proj-'));
    expect(expandPath('~/Projects/foo')).toMatch(/\/Projects\/foo$/);
    let r = await tool('add_workspace', { path: folder, name: 'Shop' });
    expect(r.isError).toBeFalsy();
    const ws = (await db.listWorkspaces())[0];
    expect(ws).toMatchObject({ name: 'Shop', path: folder });
    expect(await db.getSetting('selected_workspace_id')).toBe(ws.id);
    expect(events.some((e) => e.type === 'workspaces.changed')).toBe(true);

    r = await tool('create_agent', { templateId: 'qa' });
    expect(out(r)).toMatch(/Created QA Tester/);
    expect(db.listAgents().find((a) => a.name === 'QA Tester')).toMatchObject({ avatar: '🐞' });
    // Same template again: the name clash rule applies.
    expect(out(await tool('create_agent', { templateId: 'QA Tester' }))).toMatch(/Created QA Tester 2/);
    // A Codex template on a Mac without Codex runs on Claude.
    await tool('create_agent', { templateId: 'image-artist' });
    expect(db.listAgents().find((a) => a.name === 'Image Artist')).toMatchObject({ engine: 'claude', model: null });
    expect(out(await tool('create_agent', { name: 'Scribe', description: 'Takes notes', avatar: '🖊️' }))).toMatch(/Created Scribe/);
    expect(events.filter((e) => e.type === 'agents.changed').length).toBeGreaterThanOrEqual(4);

    r = await tool('create_channel', { name: '#web', members: ['QA Tester', 'frontend engineer'], mode: 'discuss' });
    expect(out(r)).toMatch(/Created #web/);
    const web = (await db.listConversations()).find((c) => c.title === 'web')!;
    expect(web).toMatchObject({ kind: 'group', workspaceId: ws.id, orchestratorId: PM_ID, mode: 'discuss' });
    expect(web.members.map((m) => m.name).sort()).toEqual(['Frontend Engineer', 'PM', 'QA Tester']);
    expect(events.some((e) => e.type === 'conversation.created')).toBe(true);
    expect((await tool('create_channel', { name: 'solo', members: ['Nobody'] })).isError).toBe(true);

    r = await tool('use_team', { teamId: 'Product discovery' });
    expect(out(r)).toMatch(/#discovery/);
    expect(db.listAgents().some((a) => a.name === 'Data Analyst')).toBe(true);

    r = await tool('create_task', { title: 'Build the cart', priority: 'high', assignee: 'QA Tester' });
    expect(out(r)).toMatch(/Build the cart/);
    const tasks = await new TaskStore(db.sql).list(ws.id);
    expect(tasks[0]).toMatchObject({ title: 'Build the cart', priority: 'high', status: 'backlog' });

    expect(out(await tool('list_workspaces', {}))).toMatch(/Shop .*\[selected\]/);
    expect(out(await tool('list_agents', {}))).toMatch(/Assistant \(id assistant\) \[you\]/);
    expect(out(await tool('list_templates', {}))).toMatch(/Web app team/);
    expect(out(await tool('list_channels', { workspace: 'Shop' }))).toMatch(/#web .*#?discovery|#discovery[\s\S]*#web|#web[\s\S]*#discovery/);
    expect(out(await tool('list_tasks', {}))).toMatch(/Build the cart .*high .*QA Tester/);
  });

  it('posts in a channel as the Assistant, and the PM takes it as the request', async () => {
    const prompts: { agentId: string; prompt: string }[] = [];
    const s = await setup({ run: async (i) => { prompts.push({ agentId: i.agent.id, prompt: i.prompt }); return { text: 'DONE', blocks: [], sessionId: 's', costUsd: 0, error: null }; } });
    await s.tool('add_workspace', { path: mkdtempSync(join(tmpdir(), 'proj-')) });
    await s.tool('create_channel', { name: 'web', members: ['Frontend Engineer'] });
    const web = (await s.db.listConversations()).find((c) => c.title === 'web')!;
    const r = await s.tool('post_message', { channel: '#web', text: 'Build a landing page' });
    expect(r.isError).toBeFalsy();
    await idle(s.orchestrator, web.id);
    const msg = (await s.db.listMessages(web.id)).find((m) => m.text === 'Build a landing page')!;
    expect(msg).toMatchObject({ sender: 'agent', agentId: ASSISTANT_ID });
    const pm = prompts.find((p) => p.agentId === PM_ID);
    expect(pm?.prompt).toMatch(/\[Derek\]: Build a landing page/);
    // Only in channels.
    const dm = await dmOf(s.db, 'pm');
    expect((await s.call('POST', `/api/conversations/${dm.id}/messages`, { text: 'x', asAssistant: true })).status).toBe(400);
  });

  it('edits and removes agents, channels and workspaces, and changes settings, when allowed', async () => {
    const { db, tool, out, call } = await setup();
    await tool('add_workspace', { path: mkdtempSync(join(tmpdir(), 'proj-')), name: 'A' });
    await tool('add_workspace', { path: mkdtempSync(join(tmpdir(), 'proj-')), name: 'B' });
    await tool('create_channel', { name: 'web', members: ['Frontend Engineer'], workspace: 'A' });
    expect(out(await tool('update_agent', { agent: 'Code Reviewer', description: 'Reviews PRs', model: 'opus' }))).toMatch(/Updated Code Reviewer/);
    expect(db.listAgents().find((a) => a.name === 'Code Reviewer')).toMatchObject({ description: 'Reviews PRs', model: 'opus' });
    expect(out(await tool('update_channel', { channel: 'web', mode: 'discuss', addMembers: ['Code Reviewer'], maxCostUsd: 2 }))).toMatch(/added Code Reviewer/);
    let web = (await db.listConversations()).find((c) => c.title === 'web')!;
    expect(web).toMatchObject({ mode: 'discuss', maxCostUsd: 2 });
    expect(web.members.map((m) => m.name)).toContain('Code Reviewer');
    // Removing the orchestrator: orchestration goes off when the PM itself leaves.
    await tool('update_channel', { channel: 'web', removeMembers: ['PM'] });
    web = (await db.listConversations()).find((c) => c.title === 'web')!;
    expect(web.orchestratorId).toBeNull();
    expect(out(await tool('remove_agent', { agent: 'UI/UX Designer' }))).toMatch(/Removed/);
    expect(db.listAgents().some((a) => a.name === 'UI/UX Designer')).toBe(false);
    expect((await tool('remove_agent', { agent: 'PM' })).isError).toBe(true);
    expect((await tool('remove_agent', { agent: 'Assistant' })).isError).toBe(true);
    expect(out(await tool('remove_channel', { channel: 'web' }))).toMatch(/Deleted #web/);
    expect((await db.listConversations()).some((c) => c.title === 'web')).toBe(false);
    expect(out(await tool('remove_workspace', { workspace: 'B' }))).toMatch(/Removed the workspace B/);
    expect((await db.listWorkspaces()).map((w) => w.name)).toEqual(['A']);
    await call('PUT', '/api/settings', { tipSeen: 'channel' });
    expect(out(await tool('change_settings', { displayName: 'Dee', showTipsAgain: true }))).toMatch(/display name is Dee/);
    expect((await (await call('GET', '/api/profile')).json()).displayName).toBe('Dee');
    expect((await (await call('GET', '/api/settings')).json()).tipsSeen).toEqual([]);
  });

  it('ask-first tools show an approval card and do nothing when denied', async () => {
    const { db, approvals, events, tool } = await setup();
    const assistant = db.getAgent(ASSISTANT_ID)!;
    const dm = await dmOf(db, ASSISTANT_ID);
    const can = createCanUseTool({ agent: assistant, conversationId: dm.id, broker: approvals, db });
    const opts = { signal: new AbortController().signal, toolUseID: 't1', requestId: 'r1' } as Parameters<typeof can>[2];
    // What the SDK does: ask canUseTool, and only run the tool when allowed.
    const attempt = async (name: string, input: Record<string, unknown>, answer: 'allow' | 'deny') => {
      const p = can(appToolName(name), input, opts);
      await new Promise((r) => setTimeout(r, 20));
      const pending = await approvals.pending(dm.id);
      expect(pending).toHaveLength(1);
      expect(pending[0]).toMatchObject({ agentId: ASSISTANT_ID, toolName: appToolName(name) });
      await approvals.resolve(pending[0].id, answer);
      const res = await p;
      if (res?.behavior === 'allow') await tool(name, input);
      return res?.behavior;
    };
    expect(await attempt('remove_agent', { agent: 'Code Reviewer' }, 'deny')).toBe('deny');
    expect(db.listAgents().some((a) => a.name === 'Code Reviewer')).toBe(true);
    expect(events.some((e) => e.type === 'approval.requested' && e.approval.toolName === appToolName('remove_agent'))).toBe(true);
    expect(await attempt('remove_agent', { agent: 'Code Reviewer' }, 'allow')).toBe('allow');
    expect(db.listAgents().some((a) => a.name === 'Code Reviewer')).toBe(false);
    // Reads and additions never ask.
    await expect(can(appToolName('list_agents'), {}, opts)).resolves.toEqual({ behavior: 'allow' });
    await expect(can(appToolName('create_agent'), { templateId: 'qa' }, opts)).resolves.toEqual({ behavior: 'allow' });
  });

  it('only the Assistant gets the app tools', async () => {
    const seen: Record<string, boolean> = {};
    const s = await setup({ run: async (i) => { seen[i.agent.id] = !!i.appServer; return { text: 'ok', blocks: [{ type: 'text', text: 'ok' }], sessionId: 's', costUsd: 0, error: null }; } });
    for (const id of [ASSISTANT_ID, PM_ID, s.db.listAgents().find((a) => a.name === 'Frontend Engineer')!.id]) {
      await s.turns.startTurn((await dmOf(s.db, id)).id, id, 'hello').done;
    }
    expect(Object.values(seen)).toHaveLength(3);
    expect(seen[ASSISTANT_ID]).toBe(true);
    expect(seen[PM_ID]).toBe(false);
    expect(Object.entries(seen).filter(([, v]) => v).map(([k]) => k)).toEqual([ASSISTANT_ID]);
    // And the SDK options carry the `app` server only when given one.
    const base = { agent: s.db.getAgent(ASSISTANT_ID)!, cwd: '/tmp', prompt: 'x', sessionId: null, userName: 'D', memoryDir: '/tmp', onEvent: () => {} } as RunTurnInput;
    expect(Object.keys(buildOptions(base).mcpServers ?? {})).toEqual(['updates']); // post_update, every Claude turn (stage 38)
    expect(Object.keys(buildOptions({ ...base, appServer: s.appTools().server }).mcpServers ?? {})).toEqual(['app', 'updates']);
  });

  it("an Assistant post reads as the user's in a catch-up; its own replies as a member keep its name", () => {
    const m = (over: Partial<Message>): Message => ({ id: Math.random().toString(), conversationId: 'c', sender: 'agent', agentId: ASSISTANT_ID, kind: 'chat', text: 'do it', blocks: [], costUsd: null, createdAt: '', ...over });
    const bob = { id: 'b', name: 'Bob' } as never;
    expect(buildCatchUp([m({})], bob, [bob], null, 'Derek', false, 'x').bundle).toBe('[Derek]: do it');
    const assistant = { id: ASSISTANT_ID, name: 'Assistant' } as never;
    expect(buildCatchUp([m({})], bob, [bob, assistant], null, 'Derek', false, 'x').bundle).toBe('[Assistant]: do it');
  });
});

describe('stage 31: onboarding and tips', () => {
  it('ticks each checklist step from real data, on its own', async () => {
    const { call, db } = await setup();
    const get = async () => (await (await call('GET', '/api/onboarding')).json());
    expect(await get()).toEqual({ steps: { workspace: false, agents: false, channel: false, request: false }, dismissed: false });
    await call('POST', '/api/workspaces', { path: mkdtempSync(join(tmpdir(), 'ws-')) });
    expect((await get()).steps).toEqual({ workspace: true, agents: false, channel: false, request: false });
    await call('PUT', '/api/onboarding', { agentsPageSeen: true });
    expect((await get()).steps.agents).toBe(true);
    const wsId = (await db.listWorkspaces())[0].id;
    const fe = db.listAgents().find((a) => a.name === 'Frontend Engineer')!;
    const ch = await (await call('POST', '/api/conversations', { title: 'web', memberIds: [PM_ID, fe.id], orchestratorId: PM_ID, workspaceId: wsId })).json();
    expect((await get()).steps).toEqual({ workspace: true, agents: true, channel: true, request: false });
    await db.insertMessage({ conversationId: ch.id, sender: 'user', text: 'Build it' });
    expect((await get()).steps.request).toBe(true);
  });

  it('messaging any agent ticks "Meet your agents"; the Assistant posting for you ticks the first request', async () => {
    const { call, db } = await setup();
    await db.insertMessage({ conversationId: (await dmOf(db, ASSISTANT_ID)).id, sender: 'user', text: 'hi' });
    expect((await (await call('GET', '/api/onboarding')).json()).steps).toMatchObject({ agents: true, request: false });
    const ws = await db.createWorkspace({ name: 'W', path: mkdtempSync(join(tmpdir(), 'ws-')) });
    const ch = await db.createConversation({ kind: 'group', title: 'x', workspaceId: ws.id });
    await db.insertMessage({ conversationId: ch.id, sender: 'agent', agentId: PM_ID, text: 'ok' });
    expect((await (await call('GET', '/api/onboarding')).json()).steps.request).toBe(false);
    await db.insertMessage({ conversationId: ch.id, sender: 'agent', agentId: ASSISTANT_ID, text: 'Build it' });
    expect((await (await call('GET', '/api/onboarding')).json()).steps.request).toBe(true);
  });

  it('a synced install that already has everything is done from the start', async () => {
    const db = await openTestDb();
    await db.setSetting('seeded', '1');
    const a = db.createAgent({ name: 'Builder' });
    const ws = await db.createWorkspace({ name: 'W', path: mkdtempSync(join(tmpdir(), 'ws-')) });
    const ch = await db.createConversation({ kind: 'group', title: 'x', workspaceId: ws.id });
    await db.addMember(ch.id, a.id);
    await db.insertMessage({ conversationId: ch.id, sender: 'user', text: 'go' });
    const { call } = await setup({ db });
    expect((await (await call('GET', '/api/onboarding')).json()).steps).toEqual({ workspace: true, agents: true, channel: true, request: true });
  });

  it('Dismiss sticks until undone', async () => {
    const { call } = await setup();
    expect((await (await call('PUT', '/api/onboarding', { dismissed: true })).json()).dismissed).toBe(true);
    expect((await (await call('GET', '/api/onboarding')).json()).dismissed).toBe(true);
    expect((await call('PUT', '/api/onboarding', { dismissed: 'yes' })).status).toBe(400);
    expect((await (await call('PUT', '/api/onboarding', { dismissed: false })).json()).dismissed).toBe(false);
  });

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
