import { describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { memoryPath, readMemory, writeMemory } from '../src/memory.ts';

describe('memory files', () => {
  it('reads empty when missing, writes (creating the dir), and writes empty content as an empty file', async () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'mem-')), 'nested');
    expect(readMemory(dir)).toBe('');
    writeMemory(dir, '- note');
    expect(readFileSync(memoryPath(dir), 'utf8')).toBe('- note');
    expect(readMemory(dir)).toBe('- note');
    writeMemory(dir, '');
    expect(existsSync(memoryPath(dir))).toBe(true);
    expect(readMemory(dir)).toBe('');
  });
});
