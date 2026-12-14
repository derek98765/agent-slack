import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Hono } from 'hono';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { firstChatRoster, isSetupChatAnswer, setupNameAnswer, setupTeamAnswer, STARTER_AGENTS, starterPortrait, type SetupDraft } from 'shared';
import { openTestDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { addFirstRunRoutes } from '../src/firstRun.ts';

const clean: (() => Promise<void>)[] = [];
afterEach(async () => { while (clean.length) await clean.pop()!(); });

async function setup() {
  const db = await openTestDb();
  clean.push(() => db.close());
  const app = new Hono();
  const verify = vi.fn(async (): Promise<{ ready: true } | { error: string }> => ({ ready: true }));
  const projectPath = () => join(mkdtempSync(join(tmpdir(), 'first-run-')), 'My Workspace');
  const project = projectPath();
  mkdirSync(project);
  writeFileSync(join(project, 'keep.txt'), 'existing file');
  addFirstRunRoutes(app, db, new EventBus(), { projectPath: () => project, verify });
  const request = (url: string, body?: unknown) => app.request(url, body === undefined ? undefined : {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  return { db, request, verify, project };
}

const draft: SetupDraft = { name: 'Alex', engine: 'codex', model: 'gpt-6.2-sol', avatar: '📋', description: 'Coordinates the team.', portrait: null };

describe('first-run provisioning', () => {
  it('accepts a bare or explicitly stated name while leaving questions and greetings to chat', () => {
    expect(setupNameAnswer('Derek Fung')).toBe('Derek Fung');
    expect(setupNameAnswer('Call me D.')).toBe('D');
    expect(setupNameAnswer('Hello')).toBeUndefined();
    expect(setupNameAnswer('Who are you?')).toBeUndefined();
  });

  it('does not take everyday replies for a name', () => {
    for (const text of ['Sure', 'OK', 'Later', 'Nope', 'What', 'Just Chatting', 'Call me later', 'call me when you are ready', 'I’m Not Sure']) {
      expect(setupNameAnswer(text), text).toBeUndefined();
    }
    for (const text of ['I’m Derek', 'Im Derek', 'I am Derek.']) expect(setupNameAnswer(text), text).toBe('Derek');
    expect(setupNameAnswer('call me derek')).toBe('derek');
    expect(setupNameAnswer('My name is Hope')).toBe('Hope');
  });

  it('reads only whole, clear typed answers to the onboarding cards', () => {
    const all = STARTER_AGENTS.map(({ agent }) => agent.name);
    expect(all).toEqual(['Design Engineer', 'Visual Designer', 'QA Reviewer']);
    for (const text of ['add all', 'Yes', 'yes please', 'Yes, add them all!', 'add them', 'Add 3 agents', 'add all three']) expect(setupTeamAnswer(text), text).toEqual(all);
    for (const text of ['skip', 'Skip for now', 'no thanks', 'I’ll skip for now.', 'not now']) expect(setupTeamAnswer(text), text).toEqual([]);
    expect(setupTeamAnswer('add the design engineer and QA reviewer')).toEqual(['Design Engineer', 'QA Reviewer']);
    expect(setupTeamAnswer('QA Reviewer, Visual Designer')).toEqual(['Visual Designer', 'QA Reviewer']);
    for (const text of ['ok', 'add a data analyst', 'no, what can a developer do?', 'yes but not the developer', 'help me add all my files', 'Developer']) {
      expect(setupTeamAnswer(text), text).toBeUndefined();
    }
    expect(isSetupChatAnswer('Just chatting.')).toBe(true);
    expect(isSetupChatAnswer('can we chat about the project?')).toBe(false);
  });

  it.each([['claude', 'sonnet'], ['codex', 'gpt-6.2-sol']] as const)('uses the verified %s provider and advances the saved chat steps', async (engine, model) => {
    const { db, request, verify, project } = await setup();
    expect(await (await request('/api/setup')).json()).toEqual({ page: 'welcome' });
    expect(await (await request('/api/setup/start', {})).json()).toEqual({ page: 'provider' });
    expect(await (await request('/api/setup')).json()).toEqual({ page: 'provider' });
    const response = await request('/api/setup/complete', { ...draft, engine, model });
    expect(response.status).toBe(200);
    const state = await response.json();
    expect(state).toMatchObject({ page: 'app', guidedStep: 'name', chiefEngine: engine });
    expect(verify).toHaveBeenCalledWith(engine, model, expect.any(AbortSignal));
    expect(db.admin()).toMatchObject({ name: 'Alex', engine, model });
    expect(db.listAgents().map((agent) => agent.name)).toEqual(['Alex']);
    const [hqGeneral] = await db.channelsWithoutProject();
    expect(hqGeneral).toMatchObject({ title: 'general', mode: 'discuss', workspaceId: null, branch: null, taskId: null, orchestratorId: db.admin()!.id });
    expect(hqGeneral.isMain).toBeFalsy();
    expect(hqGeneral.members.map((agent) => agent.name)).toEqual(['Alex']);
    const [workspace] = await db.listWorkspaces();
    expect(workspace).toMatchObject({ name: 'My Workspace', path: project });
    const [main] = await db.conversationsInWorkspace(workspace.id);
    expect(main).toMatchObject({ isMain: true, title: 'general', branch: null, taskId: null, orchestratorId: db.admin()!.id });
    expect(main.members.map((agent) => agent.name)).toEqual(['Alex']);
    expect(readFileSync(join(project, 'keep.txt'), 'utf8')).toBe('existing file');
    const [welcome] = await db.listMessages(state.conversationId);
    expect(welcome.text).toBe('Hi, I’m Alex, the project manager! Very nice to meet you.');
    expect(await (await request('/api/setup/advance', { step: 'team' })).json()).toMatchObject({ guidedStep: 'name' });
    expect(await (await request('/api/setup/advance', { step: 'name' })).json()).toMatchObject({ guidedStep: 'team' });
    expect(await (await request('/api/setup/advance', { step: 'name' })).json()).toMatchObject({ guidedStep: 'team' });
    const messages = await db.listMessages(state.conversationId);
    expect(messages).toHaveLength(3);
    expect(messages[1]).toMatchObject({ sender: 'user', text: 'I’ll share my name later. Can you introduce me to the team first?' });
    expect(firstChatRoster(messages[2].text)?.suggested).toBe(true);
    expect(db.listAgents()).toHaveLength(1);

    const portraits = {
      'Design Engineer': 'derek-fung.webp',
      'Visual Designer': 'keung-mak.webp',
      'QA Reviewer': 'tung-gor.webp',
    };
    expect(firstChatRoster(messages[2].text)?.agents.map((agent) => agent.name)).toEqual(Object.keys(portraits));
    const confirmations = await Promise.all([
      request('/api/setup/advance', { step: 'team' }),
      request('/api/setup/advance', { step: 'team' }),
    ]);
    for (const confirmation of confirmations) expect(await confirmation.json()).toMatchObject({ guidedStep: 'task' });
    expect((await db.listMessages(state.conversationId)).map((message) => message.text)).toEqual([
      ...messages.map((message) => message.text), 'Add 3 agents to my team.', 'Great! Ready to start working anytime.\n\nJust let me know what task you would like to begin with.',
    ]);
    const updated = (await db.getConversation(main.id))!;
    expect(updated.members.map((agent) => agent.name).sort()).toEqual(['Alex', 'Design Engineer', 'QA Reviewer', 'Visual Designer']);
    expect(db.listAgents().map((agent) => agent.engine)).toEqual(Array(4).fill(engine));
    for (const [name, portrait] of Object.entries(portraits)) {
      const agent = updated.members.find((member) => member.name === name)!;
      expect(agent).toMatchObject({ avatar: 'portrait', portrait });
      // Standalone copies of opstack's agents (stage 51): their skills as portable references, never a link.
      expect(agent.source).toBeUndefined();
      expect(agent.skills?.length).toBeGreaterThan(0);
      for (const s of agent.skills!) expect(s).toMatch(/^~\/\.claude\/skills\/[\w.-]+$/);
      expect(await db.conversationsForAgent(agent.id)).toContainEqual(expect.objectContaining({ kind: 'direct', title: name }));
    }
    expect((await request('/api/setup/complete', { ...draft, engine, model })).status).toBe(200);
    expect(db.listAgents()).toHaveLength(4);
    expect((await db.channelsWithoutProject()).map(({ id }) => id)).toEqual([hqGeneral.id]);
    await db.deleteConversation(hqGeneral.id);
    expect((await request('/api/setup/complete', { ...draft, engine, model })).status).toBe(200);
    expect(await db.channelsWithoutProject()).toEqual([]);
  });

  it('keeps setup open without creating anything when the provider fails the real reply', async () => {
    const { db, request, verify } = await setup();
    verify.mockResolvedValueOnce({ error: 'The provider did not respond.' });
    await request('/api/setup/start', {});
    expect((await request('/api/setup/complete', draft)).status).toBe(422);
    expect(db.listAgents()).toHaveLength(0);
    expect(await db.listWorkspaces()).toHaveLength(0);
    expect(await (await request('/api/setup')).json()).toEqual({ page: 'provider' });
  });

  it('adds only the selected starter agents and refuses an invalid selection', async () => {
    const { db, request } = await setup();
    await request('/api/setup/complete', draft);
    await request('/api/setup/advance', { step: 'name' });
    for (const starterNames of [[], ['Unknown agent']]) {
      expect((await request('/api/setup/advance', { step: 'team', starterNames })).status).toBe(400);
    }
    expect(db.listAgents().map(({ name }) => name)).toEqual(['Alex']);
    const response = await request('/api/setup/advance', { step: 'team', starterNames: ['Design Engineer', 'QA Reviewer'] });
    expect(await response.json()).toMatchObject({ guidedStep: 'task' });
    const [workspace] = await db.listWorkspaces();
    const [main] = await db.conversationsInWorkspace(workspace.id);
    expect(main.members.map(({ name }) => name).sort()).toEqual(['Alex', 'Design Engineer', 'QA Reviewer']);
    expect(db.listAgents().map(({ name }) => name).sort()).toEqual(['Alex', 'Design Engineer', 'QA Reviewer']);

    await request('/api/setup/advance', { step: 'finish-task' });
    expect(await (await request('/api/setup')).json()).toMatchObject({ guidedStep: null, starterWorkspaceId: workspace.id });
    const additions = await Promise.all([
      request('/api/setup/starter-agent', { name: 'Visual Designer' }),
      request('/api/setup/starter-agent', { name: 'Visual Designer' }),
    ]);
    for (const addition of additions) expect(addition.status).toBe(200);
    const updated = (await db.getConversation(main.id))!;
    expect(updated.members.map(({ name }) => name).sort()).toEqual(['Alex', 'Design Engineer', 'QA Reviewer', 'Visual Designer']);
    const visualDesigner = updated.members.find(({ name }) => name === 'Visual Designer')!;
    expect(await db.conversationsForAgent(visualDesigner.id)).toContainEqual(expect.objectContaining({ kind: 'direct' }));
    expect(JSON.parse((await db.getSetting('starter_agent_ids'))!)).toHaveLength(3);
  });

  it('dismisses the suggested team without creating agents, even if a stale confirmation arrives later', async () => {
    const { db, request } = await setup();
    const state = await (await request('/api/setup/complete', draft)).json();
    await request('/api/setup/advance', { step: 'name' });
    expect(await (await request('/api/setup/advance', { step: 'dismiss-team' })).json()).toMatchObject({ guidedStep: 'task' });
    expect(await (await request('/api/setup/advance', { step: 'team' })).json()).toMatchObject({ guidedStep: 'task' });
    expect(await (await request('/api/setup')).json()).toMatchObject({ guidedStep: 'task' });
    expect(db.listAgents().map(({ name }) => name)).toEqual(['Alex']);
    const messages = await db.listMessages(state.conversationId);
    expect(messages).toHaveLength(5);
    expect(firstChatRoster(messages[2].text)).toMatchObject({ suggested: true, question: 'Select to add agent(s) to team.' });
    const legacyOffer = messages[2].text.replace('Here are 3 agents', 'Here are four agents')
      .replace('Select to add agent(s) to team.', 'Want to add them to your team now?');
    expect(firstChatRoster(legacyOffer)?.suggested).toBe(true);
    // A welcome from before stage 51 still shows its four agents, with their faces.
    const before51 = 'Nice to meet you, Alex! Here are 4 agents I’d suggest starting with.\n\n- **UXUI Designer** · Designs user flows, screens, and mockups.\n'
      + '- **Visual Designer** · Shapes the visual style and polishes the interface.\n- **Developer** · Builds features and fixes bugs.\n'
      + '- **QA Reviewer** · Tests changes and reviews code.\n\nSelect to add agent(s) to team.';
    const old = firstChatRoster(before51);
    expect(old?.agents.map((a) => a.name)).toEqual(['UXUI Designer', 'Visual Designer', 'Developer', 'QA Reviewer']);
    expect(old?.agents.map((a) => starterPortrait(a.name))).toEqual(['derek-fung.webp', 'keung-mak.webp', 'chris-wong.webp', 'tung-gor.webp']);
    expect(messages.slice(3)).toMatchObject([
      { sender: 'user', text: 'I’ll skip for now.' },
      { sender: 'agent', text: 'Sure, you can decide later.\n\nReady to start working anytime.\n\nJust let me know what task you would like to begin with.' },
    ]);
    expect(await (await request('/api/setup/advance', { step: 'finish-task' })).json()).toMatchObject({ guidedStep: null });
    expect(await (await request('/api/setup')).json()).toMatchObject({ guidedStep: null });
    expect(await db.listMessages(state.conversationId)).toEqual(messages);
    expect(await db.listWorkspaces()).toHaveLength(1);
  });

  it('opens an existing installation without provisioning starter agents', async () => {
    const { db, request, verify } = await setup();
    await db.setSetting('seeded', '1');
    db.createAgent({ name: 'Existing' });
    expect(await (await request('/api/setup')).json()).toMatchObject({ page: 'app', guidedStep: null });
    await request('/api/setup/complete', draft);
    expect(verify).not.toHaveBeenCalled();
    expect(db.listAgents().map(({ name }) => name)).toEqual(['Existing']);
  });
});
