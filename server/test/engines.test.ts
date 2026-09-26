import { describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
});
