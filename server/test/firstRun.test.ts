import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Hono } from 'hono';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FIRST_CHAT_TASK_PROMPT, firstChatRoster, setupNameAnswer, type SetupDraft } from 'shared';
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
    expect(messages).toHaveLength(2);
    expect(firstChatRoster(messages[1].text)?.suggested).toBe(true);
    expect(db.listAgents()).toHaveLength(1);

    const portraits = {
      'UXUI Designer': 'derek-fung.webp',
      'Visual Designer': 'keung-mak.webp',
      Developer: 'chris-wong.webp',
      'QA Reviewer': 'tung-gor.webp',
    };
    expect(firstChatRoster(messages[1].text)?.agents.map((agent) => agent.name)).toEqual(Object.keys(portraits));
    const confirmations = await Promise.all([
      request('/api/setup/advance', { step: 'team' }),
      request('/api/setup/advance', { step: 'team' }),
    ]);
    for (const confirmation of confirmations) expect(await confirmation.json()).toMatchObject({ guidedStep: 'task' });
    expect((await db.listMessages(state.conversationId)).map((message) => message.text)).toEqual([
      ...messages.map((message) => message.text), FIRST_CHAT_TASK_PROMPT,
    ]);
    const updated = (await db.getConversation(main.id))!;
    expect(updated.members.map((agent) => agent.name).sort()).toEqual(['Alex', 'Developer', 'QA Reviewer', 'UXUI Designer', 'Visual Designer']);
    expect(db.listAgents().map((agent) => agent.engine)).toEqual(Array(5).fill(engine));
    for (const [name, portrait] of Object.entries(portraits)) {
      const agent = updated.members.find((member) => member.name === name)!;
      expect(agent).toMatchObject({ avatar: 'portrait', portrait });
      expect(await db.conversationsForAgent(agent.id)).toContainEqual(expect.objectContaining({ kind: 'direct', title: name }));
    }
    expect((await request('/api/setup/complete', { ...draft, engine, model })).status).toBe(200);
    expect(db.listAgents()).toHaveLength(5);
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

  it('dismisses the suggested team without creating agents, even if a stale confirmation arrives later', async () => {
    const { db, request } = await setup();
    const state = await (await request('/api/setup/complete', draft)).json();
    await request('/api/setup/advance', { step: 'name' });
    expect(await (await request('/api/setup/advance', { step: 'dismiss-team' })).json()).toMatchObject({ guidedStep: 'task' });
    expect(await (await request('/api/setup/advance', { step: 'team' })).json()).toMatchObject({ guidedStep: 'task' });
    expect(await (await request('/api/setup')).json()).toMatchObject({ guidedStep: 'task' });
    expect(db.listAgents().map(({ name }) => name)).toEqual(['Alex']);
    const messages = await db.listMessages(state.conversationId);
    expect(messages).toHaveLength(3);
    expect(firstChatRoster(messages[1].text)).toMatchObject({ suggested: true, question: 'Want to add them to your team now?' });
    expect(messages[2].text).toBe(FIRST_CHAT_TASK_PROMPT);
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
