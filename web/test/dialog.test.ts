import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) ? [p] : [];
});

describe('dialogs', () => {
  it("never uses the browser's confirm(), alert() or prompt(): ask, tell and promptText in dialog.tsx instead", () => {
    const hits = files(join(__dirname, '../src')).flatMap((p) => readFileSync(p, 'utf8').split('\n')
      .map((line, i) => ({ p, i: i + 1, line }))
      .filter(({ line }) => !/^\s*(\/\/|\*|\{\/\*)/.test(line) && /(^|[^.\w])(window\.)?(confirm|alert|prompt)\(/.test(line)));
    expect(hits.map(({ p, i, line }) => `${p}:${i}: ${line.trim()}`)).toEqual([]);
  });
});
