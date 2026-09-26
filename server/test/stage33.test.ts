import { beforeEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { EnginesInfo } from 'shared';
import { createApp } from '../src/app.ts';
import { openTestDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { forgetCognitionCache, listMinds, mindCognitions, type MindsCli, type MindsOutput } from '../src/minds.ts';
import { Orchestrator } from '../src/orchestrator.ts';
import { ApprovalBroker } from '../src/permissions.ts';
import { ProfileStore } from '../src/profile.ts';
import { ensurePm } from '../src/seed.ts';
import { TurnCoordinator } from '../src/turns.ts';

const ok = (json: Record<string, unknown>): MindsOutput => ({ exitCode: 0, json: { ok: true, ...json }, stderr: '' });

/** A fake minds CLI that answers `cognition balance` from a table (missing id = a failed call) and tracks how many
 *  calls run at once. */
function balanceCli(balances: Record<string, number>, delayMs = 5) {
  const seen: string[] = [];
  let running = 0;
  let peak = 0;
  const cli: MindsCli = async (args) => {
    const id = args[args.indexOf('--mind') + 1];
    seen.push(id);
    running++; peak = Math.max(peak, running);
    await new Promise((r) => setTimeout(r, delayMs));
    running--;
    if (!(id in balances)) return { exitCode: 3, json: { ok: false, error: { message: 'boom' } }, stderr: '' };
    return ok({ balance: { cognition: balances[id] } });
  };
  return { cli, seen, peak: () => peak };
}

describe('stage 33: Mind ids, created dates and cognition in the import list', () => {
  beforeEach(() => forgetCognitionCache());

  it('passes createdAt through from minds list', async () => {
    const cli: MindsCli = async () => ok({ items: [
      { mindId: 'm1', name: 'a', model: 'x', isEnabled: true, createdAt: '2026-09-24T10:39:00.30' },
      { mindId: 'm2', name: 'b', model: 'x', isEnabled: false },
    ] });
    const list = await listMinds(cli);
    expect(list.map((m) => m.createdAt)).toEqual(['2026-09-24T10:39:00.30', null]);
  });

  it('reads every balance, at most 6 at a time, and gives null for one that fails', async () => {
    const ids = Array.from({ length: 14 }, (_, i) => `m${i}`);
    const balances = Object.fromEntries(ids.filter((id) => id !== 'm3').map((id, i) => [id, i - 1]));
    const { cli, peak } = balanceCli(balances);
    const out = await mindCognitions(ids, cli);
    expect(Object.keys(out).sort()).toEqual([...ids].sort());
    expect(out.m3).toBeNull();
    expect(out.m0).toBe(-1);
    expect(peak()).toBeLessThanOrEqual(6);
    expect(peak()).toBeGreaterThan(1);
  });

  it('keeps balances for a minute, but asks again for one that failed', async () => {
    let t = 0;
    const now = () => t;
    const { cli, seen } = balanceCli({ m1: 4.2 });
    await mindCognitions(['m1', 'm2'], cli, now);
    t = 30_000;
    const again = await mindCognitions(['m1', 'm2'], cli, now);
    expect(again).toEqual({ m1: 4.2, m2: null });
    expect(seen).toEqual(['m1', 'm2', 'm2']);
    t = 61_000;
    await mindCognitions(['m1'], cli, now);
    expect(seen.filter((x) => x === 'm1')).toHaveLength(2);
  });

  async function setup(available: boolean) {
    const db = await openTestDb();
    const bus = new EventBus();
    await ensurePm(db);
    const dataDir = mkdtempSync(join(tmpdir(), 'data-'));
    mkdirSync(join(dataDir, 'workspace'));
    const approvals = new ApprovalBroker({ db, bus });
    const turns = new TurnCoordinator({ db, bus, run: async () => { throw new Error('no turns'); }, dataDir, approvals });
    const orchestrator = new Orchestrator({ db, bus, turns, userName: 'Derek' });
    const engines = (): EnginesInfo => ({
      codex: { available: false, version: null, authMode: null, models: [], reason: 'not installed' },
      minds: { available, version: '0.1.4', reason: available ? null : 'no key', minds: available ? [
        { mindId: 'm1', name: 'mind99', model: 'glm', isEnabled: true, createdAt: '2026-09-24T10:39:00' },
        { mindId: 'm2', name: 'other', model: 'glm', isEnabled: true, createdAt: null },
      ] : [] },
    });
    const asked: string[][] = [];
    const app = createApp({
      db, bus, turns, orchestrator, approvals, dataDir, importDir: join(dataDir, 'none'), profile: new ProfileStore(db, dataDir, () => 'derek'),
      engines, cognitions: async (ids) => { asked.push(ids); return { m1: -2.77, m2: null }; },
    });
    return { app, asked };
  }

  it('GET /api/import/minds carries createdAt, and /cognition gives each balance', async () => {
    const { app, asked } = await setup(true);
    const list = (await (await app.request('/api/import/minds')).json()) as { minds: { mindId: string; createdAt: string | null }[] };
    expect(list.minds.map((m) => m.createdAt)).toEqual(['2026-09-24T10:39:00', null]);
    const cog = await (await app.request('/api/import/minds/cognition')).json();
    expect(cog).toEqual({ m1: -2.77, m2: null });
    expect(asked).toEqual([['m1', 'm2']]);
  });

  it('GET /api/import/minds/cognition is empty when Minds is not available', async () => {
    const { app, asked } = await setup(false);
    expect(await (await app.request('/api/import/minds/cognition')).json()).toEqual({});
    expect(asked).toEqual([]);
  });
});
