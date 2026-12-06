import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { isDiscussionChannel, sidebarColumn, type ServerEvent } from 'shared';
import { createApp } from '../src/app.ts';
import { ensureAdmin, ensureWorkCards } from '../src/admin.ts';
import { ensureMainChannel, ensureMainChannels } from '../src/channels.ts';
import { openTestDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { geminiArgs } from '../src/geminiRunner.ts';
import { Orchestrator } from '../src/orchestrator.ts';
import { ApprovalBroker, decide } from '../src/permissions.ts';
import { ProfileStore } from '../src/profile.ts';
import type { RunTurnInput } from '../src/runner.ts';
import { TurnCoordinator } from '../src/turns.ts';
import { tempRepo } from './helpers.ts';

const cleanups: Array<() => void | Promise<void>> = [];
afterEach(async () => { while (cleanups.length) await cleanups.pop()!(); });
function folder(path = mkdtempSync(join(tmpdir(), 'main-channel-'))) {
  cleanups.push(() => rmSync(path, { recursive: true, force: true }));
  return path;
}

async function setup() {
  const dataDir = folder();
  const db = await openTestDb(join(dataDir, 'agents'));
  cleanups.push(() => db.close());
  const chief = await ensureAdmin(db);
  const bus = new EventBus();
  const events: ServerEvent[] = [];
  bus.subscribe((event) => events.push(event));
  const approvals = new ApprovalBroker({ db, bus });
  const inputs: RunTurnInput[] = [];
  const turns = new TurnCoordinator({ db, bus, dataDir, approvals, run: async (input) => {
    inputs.push(input);
    return { sessionId: null, costUsd: null, error: null, text: 'Read the project.', blocks: [] };
  } });
  const orchestrator = new Orchestrator({ db, bus, turns });
  const app = createApp({ db, bus, turns, orchestrator, approvals, dataDir, importDir: join(dataDir, 'none'), profile: new ProfileStore(db, dataDir) });
  const call = (method: string, path: string, body?: unknown) => app.request(path, {
    method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { db, chief, call, turns, inputs, events, orchestrator };
}

describe('permanent main channel', () => {
  it('backfills once without repurposing an existing discussion named general', async () => {
    const { db, chief } = await setup();
    const project = await db.createWorkspace({ name: 'Existing', path: folder() });
    const legacy = await db.createConversation({ kind: 'group', title: 'general', workspaceId: project.id, mode: 'discuss' });
    const starter = db.createAgent({ name: 'Developer' });
    await Promise.all([ensureMainChannels(db), ensureMainChannels(db)]);
    await ensureWorkCards(db);
    const [main, old] = await db.conversationsInWorkspace(project.id);
    expect(main).toMatchObject({ id: `general-${project.id}`, isMain: true, title: 'general', taskId: null, branch: null });
    expect(main.members.map((agent) => agent.id).sort()).toEqual([chief.id, starter.id].sort());
    expect(old).toMatchObject({ id: legacy.id, title: 'general', taskId: null, mode: 'discuss' });
    expect(sidebarColumn(main)).toBeNull();
    expect(isDiscussionChannel(main)).toBe(false);
    expect(isDiscussionChannel(old)).toBe(true);
    await db.removeMember(main.id, starter.id);
    await ensureMainChannels(db);
    expect((await db.getConversation(main.id))?.members.map((agent) => agent.id)).toEqual([chief.id]);
  });

  it('creates #general atomically, supports Discuss and member changes, and removes it only with the project', async () => {
    const { call, db, chief, events } = await setup();
    const path = folder(tempRepo());
    const created = await call('POST', '/api/workspaces', { path, name: 'Project' });
    expect(created.status).toBe(201);
    const project = await created.json() as { id: string };
    const [main] = await db.conversationsInWorkspace(project.id);
    expect(main.members.map((agent) => agent.id)).toEqual([chief.id]);
    expect(events.some((event) => event.type === 'conversation.created' && event.conversation.id === main.id)).toBe(true);
    const base = `/api/conversations/${main.id}`;
    const editor = db.createAgent({ name: 'Editor' });
    expect((await call('POST', `${base}/members`, { agentId: editor.id })).status).toBe(201);
    expect((await call('DELETE', `${base}/members/${editor.id}`)).status).toBe(200);
    expect((await call('PUT', base, { mode: 'discuss' })).status).toBe(200);
    expect((await call('PUT', base, { mode: 'work' })).status).toBe(200);
    expect((await call('PUT', base, { title: 'Renamed' })).status).toBe(400);
    expect((await call('PUT', base, { branch: 'topic' })).status).toBe(400);
    expect((await call('PUT', base, { starred: true })).status).toBe(400);
    expect((await call('POST', `${base}/move`, { index: 1 })).status).toBe(400);
    expect((await call('GET', `${base}/changes`)).status).toBe(400);
    expect((await call('POST', `${base}/archive`)).status).toBe(400);
    expect((await call('POST', `${base}/task`)).status).toBe(400);
    expect((await call('POST', `/api/workspaces/${project.id}/tasks`, { title: 'Link', conversationId: main.id })).status).toBe(400);
    expect((await call('POST', '/api/conversations', { title: '#General', workspaceId: project.id, memberIds: [editor.id] })).status).toBe(400);
    expect((await call('POST', '/api/conversations', { title: 'Ideas', workspaceId: project.id, memberIds: [editor.id], kind: 'discuss' })).status).toBe(400);
    expect((await call('DELETE', base)).status).toBe(400);
    expect((await call('DELETE', `/api/workspaces/${project.id}`)).status).toBe(204);
    expect(await db.getConversation(main.id)).toBeNull();
    expect(existsSync(path)).toBe(true);
  });

  it('reads the current project directly and applies read-only policy to every local provider', async () => {
    const { db, turns, inputs } = await setup();
    const path = folder(tempRepo());
    const project = await db.createWorkspace({ name: 'Git project', path });
    const main = await ensureMainChannel(db, project);
    writeFileSync(join(path, 'fresh.txt'), 'current uncommitted project content');
    for (const engine of ['claude', 'codex', 'grok', 'gemini'] as const) {
      const worker = db.createAgent({ name: engine, engine, sandbox: 'workspace-write', alwaysAllow: ['Bash', 'Write', 'Agent'] });
      await db.addMember(main.id, worker.id);
      const run = turns.startTurn(main.id, worker.id, 'Inspect the current files.');
      expect(await run.done).not.toBeNull();
      const input = inputs.at(-1)!;
      expect(input).toMatchObject({ cwd: path, policy: { projectReadOnly: true } });
      expect(input.prompt).toContain('Do not change project files here.');
      expect(input.tools).toBeUndefined();
      if (engine === 'claude') {
        expect(decide(input.agent, 'Read', { file_path: 'fresh.txt' }, input.policy)).toBe('allow');
        for (const tool of ['Bash', 'Write', 'Agent', 'Skill', 'mcp__browser__dev_server']) {
          expect(decide(input.agent, tool, {}, input.policy)).toBe('deny');
        }
      } else {
        expect(input.agent.sandbox).toBe('read-only');
        if (engine === 'gemini') expect(geminiArgs(input, input.prompt, null, [])).toEqual(expect.arrayContaining(['plan', '--sandbox']));
      }
    }
    expect(await db.listWorktrees(project.id)).toEqual([]);
  });

  it.each([true, false])('moves requested work out of #general, preserving context with git=%s', async (git) => {
    const { call, db, orchestrator } = await setup();
    const path = git ? folder(tempRepo()) : folder();
    const project = await (await call('POST', '/api/workspaces', { path, name: 'Work QA' })).json();
    const [main] = await db.conversationsInWorkspace(project.id);
    const worker = db.createAgent({ name: 'Worker' });
    const route = `/api/conversations/${main.id}/start-work`;
    const request = { name: 'Login page', brief: 'Use the existing layout.', members: [worker.id] };
    expect((await call('POST', route, request)).status).toBe(409);
    const source = await db.insertMessage({ conversationId: main.id, sender: 'user', text: 'Build a login page.' });
    await db.insertMessage({ conversationId: main.id, sender: 'user', text: 'What is our support email?' });
    const sourceRequest = { ...request, sourceMessageId: source.id };
    const response = await call('POST', route, sourceRequest);
    expect(response.status).toBe(201);
    const channel = await response.json();
    expect(channel).toMatchObject({ title: 'login-page', branch: git ? 'login-page' : null, workspaceId: project.id });
    // No title given: the card falls back to the channel name as typed.
    const cards = async () => (await (await call('GET', `/api/workspaces/${project.id}/tasks`)).json()) as { id: string; title: string }[];
    expect((await cards()).find((t) => t.id === channel.taskId)?.title).toBe('Login page');
    await orchestrator.whenIdle(channel.id);
    const kickoff = (await db.listMessages(channel.id))[0];
    expect(kickoff.text).toContain('Build a login page.');
    expect(kickoff.text).toContain('Use the existing layout.');
    expect(kickoff.text).not.toContain('What is our support email?');
    expect(kickoff.text).toContain(`#/c/${main.id}`);
    expect((await db.listMessages(main.id)).at(-1)?.text).toContain(`#/c/${channel.id}`);
    expect((await call('POST', route, sourceRequest)).status).toBe(409);
    // A readable title from the Chief of Staff names the card; the channel and branch keep the slug.
    const titled = await (await call('POST', route, { ...sourceRequest, name: 'launch', title: ' Launch page for Hello Minds ', proposed: true })).json();
    expect(titled).toMatchObject({ title: 'launch', branch: git ? 'launch' : null });
    expect((await cards()).find((t) => t.id === titled.taskId)?.title).toBe('Launch page for Hello Minds');
    const duplicates: { title: string }[] = await Promise.all([1, 2].map(async () => {
      const response = await call('POST', '/api/conversations', {
        title: 'Login page', memberIds: [worker.id], workspaceId: project.id,
      });
      return response.json();
    }));
    expect(duplicates.map((item) => item.title).sort()).toEqual(['login-page-2', 'login-page-3']);
    if (!git) {
      const offer = `/api/conversations/${channel.id}/archive-offer`;
      expect(await (await call('GET', offer)).json()).toEqual({ ready: false });
      expect((await call('PUT', `/api/tasks/${channel.taskId}`, { status: 'done' })).status).toBe(200);
      expect(await (await call('GET', offer)).json()).toEqual({ ready: true });
    }
  });

});
