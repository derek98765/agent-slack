import { describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, renameSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/app.ts';
import { openTestDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { Orchestrator } from '../src/orchestrator.ts';
import { ApprovalBroker } from '../src/permissions.ts';
import { ProfileStore } from '../src/profile.ts';
import { TurnCoordinator } from '../src/turns.ts';
import { tempRepo } from './helpers.ts';

async function setup() {
  const db = await openTestDb();
  const repo = tempRepo();
  const ws = await db.createWorkspace({ name: 'Site', path: repo });
  const other = await db.createWorkspace({ name: 'Other', path: tempRepo() });
  const dataDir = mkdtempSync(join(tmpdir(), 'data-'));
  const bus = new EventBus();
  const approvals = new ApprovalBroker({ db, bus });
  const turns = new TurnCoordinator({ db, bus, dataDir, approvals });
  const app = createApp({ db, bus, turns, orchestrator: new Orchestrator({ db, bus, turns }), approvals, dataDir, importDir: join(dataDir, 'none'), profile: new ProfileStore(db, dataDir, () => 'derek') });
  const send = (method: string, url: string, body?: unknown) =>
    app.request(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const moved = `${repo}-moved`;
  return { db, ws, other, repo, moved, send };
}

describe('a workspace whose saved folder was moved or deleted', () => {
  it('is flagged missing in the list, and only then', async () => {
    const { ws, other, repo, moved, send } = await setup();
    const list = async () => ((await (await send('GET', '/api/workspaces')).json()) as { workspaces: { id: string; missing: boolean }[] }).workspaces;
    expect((await list()).map((w) => w.missing)).toEqual([false, false]);
    renameSync(repo, moved);
    const after = await list();
    expect(after.find((w) => w.id === ws.id)!.missing).toBe(true);
    expect(after.find((w) => w.id === other.id)!.missing).toBe(false);
  });

  it('refuses to reveal it with a folderMissing flag that names the old path, not an error text to match', async () => {
    const { ws, repo, moved, send } = await setup();
    renameSync(repo, moved);
    const res = await send('POST', `/api/workspaces/${ws.id}/reveal`);
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body).toMatchObject({ folderMissing: true });
    expect(body.needsPath).toBeUndefined();
    expect(body.error).toContain(repo);
  });

  it('takes a new location, saves it for this laptop and clears the flag', async () => {
    const { ws, repo, moved, send } = await setup();
    renameSync(repo, moved);
    const res = await send('PUT', `/api/workspaces/${ws.id}/path`, { path: moved });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ path: moved, missing: false, isGit: true });
    expect(existsSync(moved)).toBe(true);
  });

  it('keeps the folder picker errors clear: not a folder, or already another workspace', async () => {
    const { ws, other, repo, moved, send } = await setup();
    renameSync(repo, moved);
    const gone = await send('PUT', `/api/workspaces/${ws.id}/path`, { path: join(moved, 'nope') });
    expect(gone.status).toBe(400);
    expect((await gone.json()).error).toContain('not a folder');
    const taken = await send('PUT', `/api/workspaces/${ws.id}/path`, { path: other.path });
    expect(taken.status).toBe(400);
    expect((await taken.json()).error).toContain('already another workspace');
    expect(((await (await send('GET', '/api/workspaces')).json()) as { workspaces: { id: string; missing: boolean }[] }).workspaces.find((w) => w.id === ws.id)!.missing).toBe(true);
  });

  it('can be removed without touching its folder', async () => {
    const { ws, repo, moved, send } = await setup();
    renameSync(repo, moved);
    mkdirSync(join(moved, 'keep'));
    expect((await send('DELETE', `/api/workspaces/${ws.id}`)).status).toBe(204);
    expect(existsSync(join(moved, 'keep'))).toBe(true);
  });
});
