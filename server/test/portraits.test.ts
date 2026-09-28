import { describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { createApp } from '../src/app.ts';
import { openTestDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { Orchestrator } from '../src/orchestrator.ts';
import { ApprovalBroker } from '../src/permissions.ts';
import { ProfileStore } from '../src/profile.ts';
import { TurnCoordinator } from '../src/turns.ts';
import { PortraitJobs, type CodexSetup, type DrawFn } from '../src/portraitGen.ts';
import { pickTraits, portraitPrompt, STYLE_PROMPT } from '../src/portraitTraits.ts';

/** A seeded random, so every trait combination gets tried across runs of the loop. */
const seeded = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };

describe('portrait traits', () => {
  it('always fill every slot and keep beards, skirts and hats sensible', () => {
    for (let s = 1; s < 500; s++) {
      const t = pickTraits(seeded(s));
      for (const k of ['age', 'skin', 'face', 'hairstyle', 'hairColor', 'top', 'bottom', 'shoes', 'palette', 'prop', 'pose', 'expression'] as const) expect(t[k]).toBeTruthy();
      if (t.gender !== 'man') expect(t.facialHair).toBeNull();
      if (t.gender === 'man') expect(t.bottom).not.toMatch(/skirt/);
      if (['space buns', 'a messy top knot', 'a shaved head'].includes(t.hairstyle)) expect(t.extra ?? '').not.toMatch(/beanie|cap|hat/);
    }
  });

  it('put the character after the shared style', () => {
    const p = portraitPrompt(pickTraits(seeded(7)));
    expect(p.startsWith(STYLE_PROMPT)).toBe(true);
    expect(p).toContain('Character: a ');
    expect(p).toContain('image generation tool');
  });
});

/** Polls a job until it leaves `running`. */
async function settle(call: (m: string, u: string) => Promise<{ body: unknown }>, id: string): Promise<any> {
  for (let i = 0; i < 200; i++) {
    const job = (await call('GET', `/api/portraits/generate/${id}`)).body as { status: string };
    if (job.status !== 'running') return job;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error('job never finished');
}

async function setup(opts: { setup?: CodexSetup; draw?: DrawFn } = {}) {
  const db = await openTestDb();
  const bus = new EventBus();
  const dataDir = mkdtempSync(join(tmpdir(), 'data-'));
  const refsDir = join(dataDir, 'refs');
  mkdirSync(refsDir);
  for (const f of ['a.png', 'b.png', 'c.png']) writeFileSync(join(refsDir, f), 'x');
  const approvals = new ApprovalBroker({ db, bus });
  const run = async () => ({ text: '', blocks: [], sessionId: null, costUsd: 0, error: null });
  const turns = new TurnCoordinator({ db, bus, run, dataDir, approvals });
  const orchestrator = new Orchestrator({ db, bus, turns, userName: 'Derek' });
  const profile = new ProfileStore(db, dataDir, () => 'derek');
  const drawn: { prompt: string; refs: string[] }[] = [];
  const draw: DrawFn = opts.draw ?? (async (prompt, refs) => {
    drawn.push({ prompt, refs });
    const out = join(dataDir, 'codex-out.png');
    writeFileSync(out, await sharp({ create: { width: 512, height: 512, channels: 3, background: '#888' } }).png().toBuffer());
    return out;
  });
  const portraitJobs = new PortraitJobs({ dataDir, draw, refsDir });
  const codex = { setup: () => opts.setup ?? { needs: null, reason: null, installCommand: 'brew install codex' }, install: async () => ({ ok: true, output: '' }), login: () => true };
  const app = createApp({ db, bus, turns, orchestrator, approvals, dataDir, importDir: join(dataDir, 'imp'), profile, portraitJobs, codex });
  const call = async (method: string, url: string, body?: unknown) => {
    const res = await app.request(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: res.status === 204 ? null : res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text() };
  };
  return { call, dataDir, drawn };
}

describe('portrait routes', () => {
  it('say what is missing when Codex is not installed', async () => {
    const { call } = await setup({ setup: { needs: 'install', reason: 'The Codex CLI is not installed.', installCommand: 'npm install -g @openai/codex' } });
    const r = await call('POST', '/api/portraits/generate');
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ needs: 'install', installCommand: 'npm install -g @openai/codex' });
  });

  it('generate a portrait into the data folder, list it and serve it', async () => {
    const { call, dataDir, drawn } = await setup();
    const start = await call('POST', '/api/portraits/generate');
    expect(start.status).toBe(202);
    const id = (start.body as { id: string }).id;
    const job = await settle(call, id);
    expect(job.status).toBe('done');
    expect(job.portrait).toMatch(/^gen-[0-9a-z-]+\.webp$/);
    expect(drawn[0].refs).toHaveLength(2);
    expect(drawn[0].prompt).toContain(STYLE_PROMPT);
    const sidecar = JSON.parse(readFileSync(join(dataDir, 'portraits', job.portrait.replace('.webp', '.json')), 'utf8'));
    expect(sidecar.traits.hairstyle).toBeTruthy();
    const list = await call('GET', '/api/portraits');
    expect(list.body).toEqual([{ id: job.portrait, url: `/api/portraits/${job.portrait}` }]);
    const img = await call('GET', `/api/portraits/${job.portrait}`);
    expect(img.status).toBe(200);
    expect(await sharp(join(dataDir, 'portraits', job.portrait)).metadata()).toMatchObject({ format: 'webp', width: 1024, height: 1536 });
  });

  it('offer a prompt to edit, and draw from the edited one', async () => {
    const { call, dataDir, drawn } = await setup();
    const offered = (await call('GET', '/api/portraits/prompt')).body as { prompt: string };
    expect(offered.prompt).toContain(STYLE_PROMPT);
    for (const gender of ['man', 'woman'] as const) {
      const r = (await call('GET', `/api/portraits/prompt?gender=${gender}`)).body as { prompt: string; gender: string };
      expect(r.gender).toBe(gender);
      expect(r.prompt).toContain(`Character: a ${gender} `);
    }
    expect((await call('POST', '/api/portraits/generate', { prompt: '   ' })).status).toBe(400);
    const start = await call('POST', '/api/portraits/generate', { prompt: '  A pirate with a parrot.  ' });
    expect(start.status).toBe(202);
    const job = await settle(call, (start.body as { id: string }).id);
    expect(job.status).toBe('done');
    expect(drawn[0].prompt).toBe('A pirate with a parrot.');
    const sidecar = JSON.parse(readFileSync(join(dataDir, 'portraits', job.portrait.replace('.webp', '.json')), 'utf8'));
    expect(sidecar).toMatchObject({ traits: null, prompt: 'A pirate with a parrot.' });
  });

  it('only serve generated file names', async () => {
    const { call } = await setup();
    expect((await call('GET', '/api/portraits/..%2Fsecret.png')).status).toBe(404);
    expect((await call('GET', '/api/portraits/avatar.png')).status).toBe(404);
  });

  it('cancel a running job, and report a failed one', async () => {
    let fail = false;
    const draw: DrawFn = (_p, _r, signal) => new Promise((resolve, reject) => {
      if (fail) { reject(new Error('Codex finished without making an image.')); return; }
      signal.addEventListener('abort', () => reject(new Error('cancelled')));
      void resolve;
    });
    const { call, dataDir } = await setup({ draw });
    const { id } = (await call('POST', '/api/portraits/generate')).body as { id: string };
    expect((await call('DELETE', `/api/portraits/generate/${id}`)).status).toBe(204);
    expect(await settle(call, id)).toEqual({ id, status: 'cancelled' });
    expect(existsSync(join(dataDir, 'portraits'))).toBe(false);
    fail = true;
    const second = (await call('POST', '/api/portraits/generate')).body as { id: string };
    expect(await settle(call, second.id)).toMatchObject({ status: 'error', error: 'Codex finished without making an image.' });
  });
});
