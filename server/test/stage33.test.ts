import { beforeEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { EnginesInfo } from 'shared';
import { createApp } from '../src/app.ts';
import { openTestDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { forgetCognitionCache, mindCognitions, type MindsCli, type MindsOutput } from '../src/minds.ts';
import { Orchestrator } from '../src/orchestrator.ts';
import { ApprovalBroker } from '../src/permissions.ts';
import { ProfileStore } from '../src/profile.ts';
import { ensureAdmin } from '../src/admin.ts';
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

describe('stage 33: cognition balances in the import list', () => {
  beforeEach(() => forgetCognitionCache());

  it('reads every balance, at most 20 at a time, and gives null for one that fails', async () => {
    const ids = Array.from({ length: 30 }, (_, i) => `m${i}`);
    const balances = Object.fromEntries(ids.filter((id) => id !== 'm3').map((id, i) => [id, i - 1]));
    const { cli, peak } = balanceCli(balances);
    const out = await mindCognitions(ids, cli);
    expect(Object.keys(out).sort()).toEqual([...ids].sort());
    expect(out.m3).toBeNull();
    expect(out.m0).toBe(-1);
    expect(peak()).toBe(20);
  });

  it('tells each balance as it lands, kept ones first', async () => {
    const { cli } = balanceCli({ m1: 1, m2: 2 });
    await mindCognitions(['m1'], cli);
    const heard: [string, number | null][] = [];
    await mindCognitions(['m2', 'm1', 'm3'], cli, Date.now, (id, v) => heard.push([id, v]));
    expect(heard[0]).toEqual(['m1', 1]);
    expect(heard.slice(1).sort()).toEqual([['m2', 2], ['m3', null]]);
  });

  it('two requests at once read each Mind once', async () => {
    const { cli, seen } = balanceCli({ m1: 1, m2: 2 }, 20);
    const [a, b] = await Promise.all([mindCognitions(['m1', 'm2'], cli), mindCognitions(['m2', 'm1'], cli)]);
    expect(a).toEqual({ m1: 1, m2: 2 });
    expect(b).toEqual({ m1: 1, m2: 2 });
    expect(seen.sort()).toEqual(['m1', 'm2']);
  });

  it('keeps balances for five minutes, but asks again for one that failed', async () => {
    let t = 0;
    const now = () => t;
    const { cli, seen } = balanceCli({ m1: 4.2 });
    await mindCognitions(['m1', 'm2'], cli, now);
    t = 4 * 60_000;
    const again = await mindCognitions(['m1', 'm2'], cli, now);
    expect(again).toEqual({ m1: 4.2, m2: null });
    expect(seen).toEqual(['m1', 'm2', 'm2']);
    t = 5 * 60_000 + 1;
    await mindCognitions(['m1'], cli, now);
    expect(seen.filter((x) => x === 'm1')).toHaveLength(2);
  });

  async function setup(available: boolean) {
    const db = await openTestDb();
    const bus = new EventBus();
    await ensureAdmin(db);
    const dataDir = mkdtempSync(join(tmpdir(), 'data-'));
    mkdirSync(join(dataDir, 'workspace'));
    const approvals = new ApprovalBroker({ db, bus });
    const turns = new TurnCoordinator({ db, bus, run: async () => { throw new Error('no turns'); }, dataDir, approvals });
    const orchestrator = new Orchestrator({ db, bus, turns, userName: 'Derek' });
    const engines = (): EnginesInfo => ({
      codex: { available: false, version: null, authMode: null, models: [], reason: 'not installed' },
      minds: { available, version: '0.1.4', reason: available ? null : 'no key', minds: available ? [
        { mindId: 'm1', name: 'mind99', model: 'glm', isEnabled: true },
        { mindId: 'm2', name: 'other', model: 'glm', isEnabled: true },
      ] : [] },
    });
    const asked: string[][] = [];
    const app = createApp({
      db, bus, turns, orchestrator, approvals, dataDir, importDir: join(dataDir, 'none'), profile: new ProfileStore(db, dataDir, () => 'derek'),
      engines, cognitions: async (ids, onEach) => { asked.push(ids); onEach('m1', -2.77); onEach('m2', null); },
    });
    return { app, asked };
  }

  const lines = async (res: Response) => (await res.text()).split('\n').filter(Boolean).map((l) => JSON.parse(l) as unknown);

  it('GET /api/import/minds/cognition streams one line per balance, in the tab\'s order', async () => {
    const { app, asked } = await setup(true);
    const res = await app.request('/api/import/minds/cognition');
    expect(res.headers.get('content-type')).toContain('ndjson');
    expect(await lines(res)).toEqual([{ id: 'm1', value: -2.77 }, { id: 'm2', value: null }]);
    expect(asked).toEqual([['m1', 'm2']]);
  });

  it('GET /api/import/minds/cognition is empty when Minds is not available', async () => {
    const { app, asked } = await setup(false);
    expect(await lines(await app.request('/api/import/minds/cognition'))).toEqual([]);
    expect(asked).toEqual([]);
  });
});
