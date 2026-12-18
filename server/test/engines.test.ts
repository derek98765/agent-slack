import { describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AGENT_ENGINES, CLI_ENGINES, effortOptions, ENGINES, engineStatus, sessionEngine, templateEngine } from 'shared';
import { codexModels } from '../src/codexModels.ts';
import { enginesInfo, museAuth, probeMuse } from '../src/engines.ts';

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

  it('offers the reasoning effort levels each Codex model takes', () => {
    const home = mkdtempSync(join(tmpdir(), 'codexhome-'));
    const levels = (...l: string[]) => l.map((effort) => ({ effort, description: '' }));
    writeFileSync(join(home, 'models_cache.json'), JSON.stringify({ models: [
      { slug: 'sol', supported_reasoning_levels: levels('low', 'medium', 'high', 'xhigh', 'max', 'ultra', 'brand-new') },
      { slug: 'luna', supported_reasoning_levels: levels('low', 'medium', 'high', 'xhigh') },
      { slug: 'plain', supported_reasoning_levels: [] },
    ] }));
    const models = codexModels(home);
    expect(models.map((m) => m.efforts)).toEqual([['low', 'medium', 'high', 'xhigh', 'max', 'ultra'], ['low', 'medium', 'high', 'xhigh'], undefined]);
    const ids = (model: string | null, list = models) => effortOptions(list, model).map((x) => x.id);
    expect(ids('sol')).toContain('ultra');
    expect(ids('luna')).toEqual(['low', 'medium', 'high', 'xhigh']);
    // Auto, or a model that isn't listed: what every listed model takes. No list at all: the safe three.
    expect(ids('')).toEqual(['low', 'medium', 'high', 'xhigh']);
    expect(ids('my-model')).toEqual(['low', 'medium', 'high', 'xhigh']);
    expect(ids(null, [])).toEqual(['low', 'medium', 'high']);
    expect(AGENT_ENGINES.filter((e) => ENGINES[e].effort)).toEqual(['codex']);
  });

  it('says why Codex is unavailable when the CLI is missing or broken', async () => {
    expect(enginesInfo({ fresh: true, bin: undefined }).codex).toMatchObject({ available: false, reason: expect.stringMatching(/not installed/) });
    expect(enginesInfo({ fresh: true, bin: '/nonexistent/codex' }).codex).toMatchObject({ available: false, reason: expect.stringMatching(/could not run/) });
  });

  it('has distinct session prefixes and lets Claude and Codex orchestrate', () => {
    expect(AGENT_ENGINES).toEqual(['claude', 'codex', 'gemini', 'grok', 'muse', 'minds']);
    for (const e of AGENT_ENGINES) {
      expect(ENGINES[e].id).toBe(e);
      expect(ENGINES[e].label).toBeTruthy();
      if (ENGINES[e].sessionPrefix) expect(sessionEngine(`${ENGINES[e].sessionPrefix}abc`)).toBe(e);
    }
    expect(sessionEngine('0b1c-uuid')).toBe('claude');
    expect(CLI_ENGINES).toEqual(['codex', 'gemini', 'grok', 'muse']);
    expect(AGENT_ENGINES.filter((e) => ENGINES[e].orchestrate && ENGINES[e].assistant)).toEqual(['claude', 'codex']);
    expect(AGENT_ENGINES.filter((e) => ENGINES[e].approvals)).toEqual(['claude']);
    for (const e of CLI_ENGINES) expect(ENGINES[e]).toMatchObject({ sandbox: true, costUsd: false, askTool: false, install: expect.any(String), billing: expect.any(String) });
  });

  it('checks for Muse Code and recognizes browser and API key sign-in', () => {
    expect(probeMuse(undefined)).toMatchObject({ available: false, reason: expect.stringMatching(/not installed/) });
    const root = mkdtempSync(join(tmpdir(), 'muse-auth-'));
    const env = { XDG_CONFIG_HOME: root };
    try {
      mkdirSync(join(root, 'muse'));
      expect(museAuth(env)).toBeNull();
      const file = join(root, 'muse', 'auth.json');
      writeFileSync(file, JSON.stringify({ providers: { meta: { mechanism: 'oauth', storage: 'keychain' } } }));
      expect(museAuth(env)).toBe('browser');
      expect(museAuth({ ...env, META_API_KEY: 'test-key' })).toBe('api-key');
      writeFileSync(file, JSON.stringify({ providers: { meta: { mechanism: 'api_key', storage: 'keychain' } } }));
      expect(museAuth(env)).toBe('api-key');
    } finally { rmSync(root, { recursive: true, force: true }); }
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
