import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { effectiveMode, isProjectPlanningChannel } from 'shared';
import { createApp } from '../src/app.ts';
import { ensureAdmin } from '../src/admin.ts';
import { ensureMainChannel } from '../src/channels.ts';
import { openTestDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { Orchestrator } from '../src/orchestrator.ts';
import { ApprovalBroker } from '../src/permissions.ts';
import { ProfileStore } from '../src/profile.ts';
import type { RunTurnInput } from '../src/runner.ts';
import { TurnCoordinator } from '../src/turns.ts';
import { tempRepo } from './helpers.ts';

const cleanups: Array<() => void | Promise<void>> = [];
afterEach(async () => { while (cleanups.length) await cleanups.pop()!(); });
const folder = (path = mkdtempSync(join(tmpdir(), 'planning-modes-'))) => { cleanups.push(() => rmSync(path, { recursive: true, force: true })); return path; };

async function setup() {
  const dataDir = folder();
  const db = await openTestDb(join(dataDir, 'agents'));
  cleanups.push(() => db.close());
  const chief = await ensureAdmin(db);
  const bus = new EventBus();
  const approvals = new ApprovalBroker({ db, bus });
  const inputs: RunTurnInput[] = [];
  const turns = new TurnCoordinator({ db, bus, dataDir, approvals, run: async (input) => {
    inputs.push(input);
    return { sessionId: null, costUsd: null, error: null, text: input.agent.admin ? 'Read the project.' : 'PASS', blocks: [] };
  } });
  const orchestrator = new Orchestrator({ db, bus, turns });
  const app = createApp({ db, bus, turns, orchestrator, approvals, dataDir, importDir: join(dataDir, 'none'), profile: new ProfileStore(db, dataDir) });
  const call = (method: string, path: string, body?: unknown) => app.request(path, {
    method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  const project = await db.createWorkspace({ name: 'Cards', path: folder(tempRepo()) });
  const general = await ensureMainChannel(db, project);
  const made = await call('POST', '/api/conversations', { title: 'try-it-now', workspaceId: project.id, memberIds: [], kind: 'discuss' });
  const created = await made.json();
  return { db, chief, call, inputs, orchestrator, project, general, created };
}

describe('planning channels share one mode rule', () => {
  it('a planning channel is a project channel with no branch and no task, whatever its mode', () => {
    const base = { kind: 'group', workspaceId: 'w', isMain: false, branch: null, taskId: null, mode: 'discuss' } as const;
    expect(isProjectPlanningChannel({ ...base })).toBe(true);
    expect(isProjectPlanningChannel({ ...base, isMain: true })).toBe(true);
    expect(isProjectPlanningChannel({ ...base, mode: 'plan' })).toBe(true);
    expect(isProjectPlanningChannel({ ...base, mode: 'work' })).toBe(false); // an older work channel with no stored branch
    expect(isProjectPlanningChannel({ ...base, isMain: true, mode: 'work' })).toBe(true);
    expect(isProjectPlanningChannel({ ...base, branch: 'feat' })).toBe(false);
    expect(isProjectPlanningChannel({ ...base, taskId: 't' })).toBe(false);
    expect(isProjectPlanningChannel({ ...base, workspaceId: null })).toBe(false);
    expect(isProjectPlanningChannel({ ...base, kind: 'direct' })).toBe(false);
    // Work is shown as Discuss in a planning channel, and as stored anywhere else.
    expect(effectiveMode({ ...base, isMain: true, mode: 'work' })).toBe('discuss');
    expect(effectiveMode({ ...base, mode: 'work' })).toBe('work');
    expect(effectiveMode({ ...base, mode: 'plan' })).toBe('plan');
    expect(effectiveMode({ ...base, taskId: 't', mode: 'work' })).toBe('work');
  });

  it.each(['general', 'created'] as const)('#%s offers Discuss and Plan, refuses Work, and stays a planning channel in Plan mode', async (which) => {
    const s = await setup();
    const channel = which === 'general' ? s.general : s.created;
    const base = `/api/conversations/${channel.id}`;
    expect((await s.call('PUT', base, { mode: 'plan' })).status).toBe(200);
    expect(isProjectPlanningChannel((await s.db.getConversation(channel.id))!)).toBe(true);
    const refused = await s.call('PUT', base, { mode: 'work' });
    expect(refused.status).toBe(400);
    expect(((await refused.json()) as { error: string }).error).toMatch(/work channel/);
    expect((await s.db.getConversation(channel.id))!.mode).toBe('plan');
    expect((await s.call('PUT', base, { mode: 'discuss' })).status).toBe(200);
  });

  it.each(['general', 'created'] as const)('#%s stays read-only in Plan mode, and the Manager writes the plan', async (which) => {
    const s = await setup();
    const channel = which === 'general' ? s.general : s.created;
    await s.call('PUT', `/api/conversations/${channel.id}`, { mode: 'plan' });
    await s.call('POST', `/api/conversations/${channel.id}/messages`, { text: 'I want a card site.' });
    await s.orchestrator.whenIdle(channel.id);
    const turn = s.inputs.at(-1)!;
    expect(turn.policy).toMatchObject({ projectReadOnly: true });
    expect(turn.agent.id).toBe(s.chief.id);
    expect(turn.agent.disallowedTools).toEqual(expect.arrayContaining(['Write', 'Edit']));
    expect(await s.db.listWorktrees(s.project.id)).toEqual([]);
  });

  it('#general stored as Work runs as Discuss with the Manager leading, however many members; an @mention goes to that agent', async () => {
    const s = await setup();
    const editor = s.db.createAgent({ name: 'Editor' });
    await s.call('POST', `/api/conversations/${s.general.id}/members`, { agentId: editor.id });
    await s.db.updateConversation(s.general.id, { mode: 'work' });
    await s.call('POST', `/api/conversations/${s.general.id}/messages`, { text: 'New idea: a habit tracker. Who should build it?' });
    await s.orchestrator.whenIdle(s.general.id);
    expect(s.inputs.length).toBeGreaterThan(0);
    expect(s.inputs.every((i) => i.agent.id === s.chief.id)).toBe(true); // the Manager, not a round of Editor
    expect(s.inputs.at(-1)!.policy).toMatchObject({ projectReadOnly: true });
    const before = s.inputs.length;
    await s.call('POST', `/api/conversations/${s.general.id}/messages`, { text: '@Editor what do you think?' });
    await s.orchestrator.whenIdle(s.general.id);
    expect(s.inputs.slice(before).some((i) => i.agent.id === editor.id)).toBe(true);
  });

  it('a channel with no project stays in Discuss and refuses other modes, as before', async () => {
    const s = await setup();
    const made = await s.call('POST', '/api/conversations', { title: 'ideas', workspaceId: null, memberIds: [], kind: 'discuss' });
    const loose = await made.json() as { id: string };
    expect((await s.call('PUT', `/api/conversations/${loose.id}`, { mode: 'plan' })).status).toBe(400);
    expect((await s.call('PUT', `/api/conversations/${loose.id}`, { mode: 'discuss' })).status).toBe(200);
  });
});
