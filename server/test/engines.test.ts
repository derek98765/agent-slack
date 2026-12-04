import { describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AGENT_ENGINES, CLI_ENGINES, ENGINES, engineStatus, sessionEngine, templateEngine } from 'shared';
import { codexModels, enginesInfo } from '../src/engines.ts';

describe('engines', () => {
  it('lists the models Codex shows in its picker', async () => {
    const home = mkdtempSync(join(tmpdir(), 'codexhome-'));
    writeFileSync(join(home, 'models_cache.json'), JSON.stringify({ models: [
      { slug: 'gpt-5.5', display_name: 'GPT-5.5', visibility: 'list' },
      { slug: 'codex-auto-review', visibility: 'hide' },
      { slug: 'gpt-mini' },
    ] }));
    expect(codexModels(home)).toEqual([{ id: 'gpt-5.5', label: 'GPT-5.5' }, { id: 'gpt-mini', label: 'gpt-mini' }]);
    expect(codexModels(join(home, 'missing'))).toEqual([]);
  });

  it('says why Codex is unavailable when the CLI is missing or broken', async () => {
    expect(enginesInfo({ fresh: true, bin: undefined }).codex).toMatchObject({ available: false, reason: expect.stringMatching(/not installed/) });
    expect(enginesInfo({ fresh: true, bin: '/nonexistent/codex' }).codex).toMatchObject({ available: false, reason: expect.stringMatching(/could not run/) });
  });

  it('has distinct session prefixes and lets Claude and Codex orchestrate', () => {
    expect(AGENT_ENGINES).toEqual(['claude', 'codex', 'gemini', 'grok', 'minds']);
    for (const e of AGENT_ENGINES) {
      expect(ENGINES[e].id).toBe(e);
      expect(ENGINES[e].label).toBeTruthy();
      if (ENGINES[e].sessionPrefix) expect(sessionEngine(`${ENGINES[e].sessionPrefix}abc`)).toBe(e);
    }
    expect(sessionEngine('0b1c-uuid')).toBe('claude');
    expect(CLI_ENGINES).toEqual(['codex', 'gemini', 'grok']);
    expect(AGENT_ENGINES.filter((e) => ENGINES[e].orchestrate && ENGINES[e].assistant)).toEqual(['claude', 'codex']);
    expect(AGENT_ENGINES.filter((e) => ENGINES[e].approvals)).toEqual(['claude']);
    for (const e of CLI_ENGINES) expect(ENGINES[e]).toMatchObject({ sandbox: true, costUsd: false, askTool: false, install: expect.any(String), billing: expect.any(String) });
  });

  it('says which engines this Mac has, and templates fall back to Claude without theirs', () => {
    const cli = (available: boolean) => ({ available, version: available ? '1' : null, authMode: null, models: [], reason: available ? null : 'nope' });
    const info = { codex: cli(true), grok: cli(false) };
    expect(engineStatus(info, 'claude').available).toBe(true);
    expect(engineStatus(info, 'codex').available).toBe(true);
    expect(engineStatus(info, 'grok')).toMatchObject({ available: false, reason: 'nope' });
    expect(engineStatus(info, 'gemini').available).toBe(false); // not probed
    expect(templateEngine({ engine: 'grok', model: 'grok-4.7' }, info)).toEqual({ engine: 'claude', model: null });
    expect(templateEngine({ engine: 'codex', model: 'gpt-5.5' }, info)).toEqual({ engine: 'codex', model: 'gpt-5.5' });
  });
});
