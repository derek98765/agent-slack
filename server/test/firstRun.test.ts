import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Hono } from 'hono';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  firstChatClosing, firstChatRoster, firstChatTeamOffer, firstChatWorkPrompt, firstChatWorkReply, isFirstChatTaskPrompt, isFirstChatWorkPrompt,
  setupNameAnswer, setupTeamAnswer, setupWorkAnswer, starterPortrait, workTeam, BUILT_IN_TEMPLATES, type AgentEngine, type SetupDraft,
} from 'shared';
import { openTestDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { addFirstRunRoutes, postFirstChatName, postFirstChatTeam, postFirstChatWork } from '../src/firstRun.ts';

const clean: (() => Promise<void>)[] = [];
afterEach(async () => { while (clean.length) await clean.pop()!(); });

async function setup(opts: { providerReady?: (engine: AgentEngine) => Promise<boolean> } = {}) {
  const db = await openTestDb();
  clean.push(() => db.close());
  const app = new Hono();
  const verify = vi.fn(async (): Promise<{ ready: true } | { error: string }> => ({ ready: true }));
  const projectPath = () => join(mkdtempSync(join(tmpdir(), 'first-run-')), 'My Workspace');
  const project = projectPath();
  mkdirSync(project);
  writeFileSync(join(project, 'keep.txt'), 'existing file');
  const bus = new EventBus();
  addFirstRunRoutes(app, db, bus, { projectPath: () => project, verify, providerReady: opts.providerReady ?? (async () => true) });
  const request = (url: string, body?: unknown) => app.request(url, body === undefined ? undefined : {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  return { db, bus, request, verify, project };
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

  it('maps work answers to teams', () => {
    expect(workTeam(['build'])).toEqual(['Design Engineer', 'Visual Designer', 'Bug Fixer', 'QA Reviewer']);
    expect(workTeam(['slides'])).toEqual(['Ppt Designer', '2D Artist']);
    expect(workTeam(['media'])).toEqual(['2D Artist', 'Video Animator']);
    expect(workTeam(['slides', 'media'])).toEqual(['Ppt Designer', '2D Artist', 'Video Animator']);
    expect(workTeam(['later'])).toEqual([]);
    expect(firstChatWorkReply(['build', 'slides'])).toBe('I build websites or apps and make presentation slides.');
    expect(firstChatWorkReply(['later'])).toBe('I’ll decide later.');
  });

  it('reads only whole, clear typed work answers', () => {
    expect(setupWorkAnswer('slides')).toEqual(['slides']);
    expect(setupWorkAnswer('Slides and videos')).toEqual(['slides', 'media']);
    expect(setupWorkAnswer('websites, slides')).toEqual(['build', 'slides']);
    expect(setupWorkAnswer('all')).toEqual(['build', 'slides', 'media']);
    for (const t of ['later', 'skip', 'not sure', 'I’ll decide later.']) expect(setupWorkAnswer(t), t).toEqual(['later']);
    for (const t of ['hi', 'what can you do?', 'I make slides for my boss every week', 'help', '', 'constructor', 'toString', 'slides and constructor', '__proto__']) {
      expect(setupWorkAnswer(t), t).toBeUndefined();
    }
    for (const t of ['image', 'video']) expect(setupWorkAnswer(t), t).toEqual(['media']);
    for (const t of ['slide', 'presentation']) expect(setupWorkAnswer(t), t).toEqual(['slides']);
    for (const t of ['website', 'app']) expect(setupWorkAnswer(t), t).toEqual(['build']);
    expect(setupWorkAnswer('an app')).toBeUndefined();
  });

  it('reads typed team answers against the offered agents', () => {
    const offered = ['Ppt Designer', '2D Artist'];
    expect(setupTeamAnswer('add all', offered)).toEqual(offered);
    expect(setupTeamAnswer('add the ppt designer', offered)).toEqual(['Ppt Designer']);
    expect(setupTeamAnswer('QA Reviewer', offered)).toBeUndefined();
    expect(setupTeamAnswer('skip', offered)).toEqual([]);
    for (const text of ['Yes', 'yes please', 'Yes, add them all!', 'add them', 'Add 2 agents', 'add all two']) expect(setupTeamAnswer(text, offered), text).toEqual(offered);
    for (const text of ['ok', 'add a data analyst', 'no, what can a developer do?', 'yes but not the developer', 'help me add all my files']) {
      expect(setupTeamAnswer(text, offered), text).toBeUndefined();
    }
  });

  it('round-trips the new team offer and still reads old ones', () => {
    const roster = firstChatRoster(firstChatTeamOffer(['Ppt Designer', '2D Artist']))!;
    expect(roster.suggested).toBe(true);
    expect(roster.agents.map((a) => a.name)).toEqual(['Ppt Designer', '2D Artist']);
    expect(firstChatRoster('Nice to meet you, Alex! Here are 3 agents I’d suggest starting with.\n\n- **Design Engineer** · Designs and builds screens and flows in code.\n\nSelect to add agent(s) to team.')?.suggested).toBe(true);
    expect(isFirstChatWorkPrompt(firstChatWorkPrompt('Avery'))).toBe(true);
    expect(isFirstChatWorkPrompt(firstChatWorkPrompt())).toBe(true);
    expect(firstChatWorkPrompt('Avery')).toBe('Nice to meet you, Avery! What do you mostly work on?');
    expect(isFirstChatTaskPrompt('Great! Ready to start working anytime.\n\nJust let me know what task you would like to begin with.')).toBe(true);
    expect(firstChatClosing(true, [])).toEqual(['Great, we’re ready to start whenever you are.',
      'Tell me what you’d like to get done and I’ll bring in the right person, or message any agent directly in the sidebar.']);
    expect(firstChatClosing(true, ['2D Artist'])[1]).toMatch(/2D Artist needs Codex/);
    expect(firstChatClosing(true, ['A', 'B'])[1]).toMatch(/A and B need Codex: connect it and add them from the templates\.$/);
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
    // Every channel belongs to a project (stage 56): setup makes only the project's own #general.
    expect((await db.listConversations()).filter((c) => c.kind === 'group')).toHaveLength(1);
    expect(await db.channelsWithoutProject()).toEqual([]);
    const [workspace] = await db.listWorkspaces();
    expect(workspace).toMatchObject({ name: 'My Workspace', path: project });
    const [main] = await db.conversationsInWorkspace(workspace.id);
    expect(main).toMatchObject({ isMain: true, title: 'general', branch: null, taskId: null, orchestratorId: db.admin()!.id });
    expect(main.members.map((agent) => agent.name)).toEqual(['Alex']);
    expect(readFileSync(join(project, 'keep.txt'), 'utf8')).toBe('existing file');
    const [welcome] = await db.listMessages(state.conversationId);
    expect(welcome.text).toBe('Hi, I’m Alex, the project manager! Very nice to meet you.');
    expect(await (await request('/api/setup/advance', { step: 'team' })).json()).toMatchObject({ guidedStep: 'name' });
    expect(await (await request('/api/setup/advance', { step: 'work', work: ['build'] })).json()).toMatchObject({ guidedStep: 'name' });
    expect(await (await request('/api/setup/advance', { step: 'name' })).json()).toMatchObject({ guidedStep: 'work' });
    expect(await (await request('/api/setup/advance', { step: 'name' })).json()).toMatchObject({ guidedStep: 'work' });
    expect((await db.listMessages(state.conversationId)).slice(1).map(({ sender, text }) => [sender, text])).toEqual([
      ['user', 'I’ll share my name later.'],
      ['agent', firstChatWorkPrompt()],
    ]);
    expect(await (await request('/api/setup/advance', { step: 'work', work: ['build'] })).json()).toMatchObject({ guidedStep: 'team' });
    const messages = await db.listMessages(state.conversationId);
    expect(messages.slice(3).map(({ sender, text }) => [sender, text])).toEqual([
      ['user', 'I build websites or apps.'],
      ['agent', firstChatTeamOffer(['Design Engineer', 'Visual Designer', 'Bug Fixer', 'QA Reviewer'])],
    ]);
    expect(db.listAgents()).toHaveLength(1);

    const portraits = {
      'Design Engineer': 'derek-fung.webp',
      'Visual Designer': 'keung-mak.webp',
      'Bug Fixer': 'chris-wong.webp',
      'QA Reviewer': 'tung-gor.webp',
    };
    expect(firstChatRoster(messages[4].text)?.agents.map((agent) => agent.name)).toEqual(Object.keys(portraits));
    const confirmations = await Promise.all([
      request('/api/setup/advance', { step: 'team' }),
      request('/api/setup/advance', { step: 'team' }),
    ]);
    for (const confirmation of confirmations) expect(await confirmation.json()).toMatchObject({ guidedStep: null, starterWorkspaceId: workspace.id });
    expect((await db.listMessages(state.conversationId)).map((message) => message.text)).toEqual([
      ...messages.map((message) => message.text), 'Add 4 agents to my team.', ...firstChatClosing(true, []),
    ]);
    const updated = (await db.getConversation(main.id))!;
    expect(updated.members.map((agent) => agent.name).sort()).toEqual(['Alex', 'Bug Fixer', 'Design Engineer', 'QA Reviewer', 'Visual Designer']);
    expect(db.listAgents().map((agent) => agent.engine)).toEqual(Array(5).fill(engine));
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
    expect(db.listAgents()).toHaveLength(5);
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

  it('asks what the user works on after a typed name', async () => {
    const { db, request } = await setup();
    const state = await (await request('/api/setup/complete', draft)).json();
    const answered = await postFirstChatName(db, state.conversationId, db.admin()!.id, 'Avery');
    expect(answered).toMatchObject({ reply: { sender: 'agent', text: firstChatWorkPrompt('Avery') } });
    expect(await (await request('/api/setup')).json()).toMatchObject({ guidedStep: 'work' });
  });

  it('offers the team for the picked work, once', async () => {
    const { db, request } = await setup();
    const state = await (await request('/api/setup/complete', draft)).json();
    await request('/api/setup/advance', { step: 'name' });
    for (const work of [undefined, [], ['nope'], ['later', 'build'], 'slides', ['constructor']]) {
      expect((await request('/api/setup/advance', { step: 'work', work })).status, JSON.stringify(work)).toBe(400);
    }
    expect(await (await request('/api/setup/advance', { step: 'work', work: ['slides'] })).json()).toMatchObject({ guidedStep: 'team' });
    const messages = await db.listMessages(state.conversationId);
    expect(messages.slice(3).map(({ sender, text }) => [sender, text])).toEqual([
      ['user', 'I make presentation slides.'],
      ['agent', firstChatTeamOffer(['Ppt Designer', '2D Artist'])],
    ]);
    const again = await request('/api/setup/advance', { step: 'work', work: ['slides'] });
    expect(again.status).toBe(200);
    expect(await again.json()).toMatchObject({ guidedStep: 'team' });
    expect(await db.listMessages(state.conversationId)).toEqual(messages);
    // Only names the offer showed.
    for (const starterNames of [[], ['Design Engineer'], ['Ppt Designer', 'QA Reviewer']]) {
      expect((await request('/api/setup/advance', { step: 'team', starterNames })).status).toBe(400);
    }
    expect((await request('/api/setup/starter-agent', { name: 'Ppt Designer' })).status).toBe(409);
    expect(db.listAgents().map(({ name }) => name)).toEqual(['Alex']);
  });

  it('closes the guided chat without agents when the user decides later', async () => {
    const { db, request } = await setup();
    const state = await (await request('/api/setup/complete', draft)).json();
    await request('/api/setup/advance', { step: 'name' });
    expect(await (await request('/api/setup/advance', { step: 'work', work: ['later'] })).json()).toMatchObject({ guidedStep: null });
    expect((await db.listMessages(state.conversationId)).slice(3).map(({ sender, text }) => [sender, text])).toEqual([
      ['user', 'I’ll decide later.'],
      ...firstChatClosing(false, []).map((text) => ['agent', text]),
    ]);
    expect(await db.getSetting('guided_setup_step')).toBe('done');
    expect(db.listAgents().map(({ name }) => name)).toEqual(['Alex']);
    expect((await request('/api/setup/advance', { step: 'finish-task' })).status).toBe(400);
  });

  it('takes a typed work answer like the card', async () => {
    const { db, bus, request } = await setup();
    const state = await (await request('/api/setup/complete', draft)).json();
    await request('/api/setup/advance', { step: 'name' });
    const chief = db.admin()!;
    expect(await postFirstChatWork(db, bus, state.conversationId, chief, 'what can you do?')).toBeUndefined();
    expect(await postFirstChatTeam(db, bus, state.conversationId, chief, 'add all')).toBeUndefined();
    expect(await postFirstChatWork(db, bus, state.conversationId, chief, 'slides and videos')).toMatchObject({ sender: 'user', text: 'slides and videos' });
    expect((await db.listMessages(state.conversationId)).at(-1)?.text).toBe(firstChatTeamOffer(['Ppt Designer', '2D Artist', 'Video Animator']));
    expect(await (await request('/api/setup')).json()).toMatchObject({ guidedStep: 'team' });
    expect(await postFirstChatWork(db, bus, state.conversationId, chief, 'slides')).toBeUndefined();
  });

  it('refuses agents whose provider is not connected, and leaves them out of a typed "add all"', async () => {
    const providerReady = vi.fn(async (engine: string) => engine !== 'codex');
    const { db, bus, request } = await setup({ providerReady });
    const state = await (await request('/api/setup/complete', { ...draft, engine: 'claude', model: 'sonnet' })).json();
    await request('/api/setup/advance', { step: 'name' });
    await request('/api/setup/advance', { step: 'work', work: ['slides'] });
    const refused = await request('/api/setup/advance', { step: 'team', starterNames: ['Ppt Designer', '2D Artist'] });
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ error: 'Connect Codex first.' });
    expect(db.listAgents().map(({ name }) => name)).toEqual(['Alex']);
    expect(providerReady).toHaveBeenCalledWith('codex');

    const chief = db.admin()!;
    expect(await postFirstChatTeam(db, bus, state.conversationId, chief, 'add all', providerReady)).toMatchObject({ text: 'add all' });
    expect(db.listAgents().map(({ name }) => name).sort()).toEqual(['Alex', 'Ppt Designer']);
    expect((await db.listMessages(state.conversationId)).at(-1)?.text).toBe(firstChatClosing(true, ['2D Artist'])[1]);
    expect(await (await request('/api/setup')).json()).toMatchObject({ guidedStep: null });

    const later = await request('/api/setup/starter-agent', { name: '2D Artist' });
    expect(later.status).toBe(409);
    expect(await later.json()).toEqual({ error: 'Connect Codex first.' });
    expect((await request('/api/setup/starter-agent', { name: 'Design Engineer' })).status).toBe(400);
  });

  it('makes an agent that needs Codex on Codex, and the others on the Manager’s provider', async () => {
    const { db, request } = await setup({ providerReady: async () => true });
    await request('/api/setup/complete', { ...draft, engine: 'claude', model: 'sonnet' });
    await request('/api/setup/advance', { step: 'name' });
    await request('/api/setup/advance', { step: 'work', work: ['slides'] });
    expect(await (await request('/api/setup/advance', { step: 'team', starterNames: ['Ppt Designer', '2D Artist'] })).json()).toMatchObject({ guidedStep: null });
    const agents = db.listAgents();
    const artist = BUILT_IN_TEMPLATES.find(({ id }) => id === '2d-artist')!;
    expect(agents.find(({ name }) => name === '2D Artist')).toMatchObject({ engine: 'codex', model: artist.model });
    expect(agents.find(({ name }) => name === 'Ppt Designer')).toMatchObject({ engine: 'claude', model: 'sonnet' });
    expect(db.admin()).toMatchObject({ engine: 'claude' });
  });

  it('treats an install saved at the old task step as done', async () => {
    const { db, request } = await setup();
    await request('/api/setup/complete', draft);
    await db.setSetting('guided_setup_step', 'task');
    const [workspace] = await db.listWorkspaces();
    expect(await (await request('/api/setup')).json()).toMatchObject({ guidedStep: null, starterWorkspaceId: workspace.id });
  });

  it('adds only the selected starter agents and refuses an invalid selection', async () => {
    const { db, request } = await setup();
    await request('/api/setup/complete', draft);
    await request('/api/setup/advance', { step: 'name' });
    await request('/api/setup/advance', { step: 'work', work: ['build'] });
    for (const starterNames of [[], ['Unknown agent']]) {
      expect((await request('/api/setup/advance', { step: 'team', starterNames })).status).toBe(400);
    }
    expect(db.listAgents().map(({ name }) => name)).toEqual(['Alex']);
    const response = await request('/api/setup/advance', { step: 'team', starterNames: ['Design Engineer', 'QA Reviewer'] });
    const [workspace] = await db.listWorkspaces();
    expect(await response.json()).toMatchObject({ guidedStep: null, starterWorkspaceId: workspace.id });
    const [main] = await db.conversationsInWorkspace(workspace.id);
    expect(main.members.map(({ name }) => name).sort()).toEqual(['Alex', 'Design Engineer', 'QA Reviewer']);
    expect(db.listAgents().map(({ name }) => name).sort()).toEqual(['Alex', 'Design Engineer', 'QA Reviewer']);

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
    await request('/api/setup/advance', { step: 'work', work: ['build'] });
    expect(await (await request('/api/setup/advance', { step: 'dismiss-team' })).json()).toMatchObject({ guidedStep: null });
    expect(await (await request('/api/setup/advance', { step: 'team' })).json()).toMatchObject({ guidedStep: null });
    expect(await (await request('/api/setup')).json()).toMatchObject({ guidedStep: null });
    expect(db.listAgents().map(({ name }) => name)).toEqual(['Alex']);
    const messages = await db.listMessages(state.conversationId);
    expect(messages).toHaveLength(8);
    expect(firstChatRoster(messages[4].text)).toMatchObject({ suggested: true, question: 'Select to add agent(s) to team.' });
    const legacyOffer = 'Nice to meet you, Alex! Here are four agents I’d suggest starting with.\n\n- **Design Engineer** · Designs and builds screens and flows in code.\n\nWant to add them to your team now?';
    expect(firstChatRoster(legacyOffer)?.suggested).toBe(true);
    // A welcome from before stage 51 still shows its four agents, with their faces.
    const before51 = 'Nice to meet you, Alex! Here are 4 agents I’d suggest starting with.\n\n- **UXUI Designer** · Designs user flows, screens, and mockups.\n'
      + '- **Visual Designer** · Shapes the visual style and polishes the interface.\n- **Developer** · Builds features and fixes bugs.\n'
      + '- **QA Reviewer** · Tests changes and reviews code.\n\nSelect to add agent(s) to team.';
    const old = firstChatRoster(before51);
    expect(old?.agents.map((a) => a.name)).toEqual(['UXUI Designer', 'Visual Designer', 'Developer', 'QA Reviewer']);
    expect(old?.agents.map((a) => starterPortrait(a.name))).toEqual(['derek-fung.webp', 'keung-mak.webp', 'chris-wong.webp', 'tung-gor.webp']);
    expect(messages.slice(5)).toMatchObject([
      { sender: 'user', text: 'I’ll skip for now.' },
      ...firstChatClosing(false, []).map((text) => ({ sender: 'agent', text })),
    ]);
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
