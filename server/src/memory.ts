import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const memoryPath = (dir: string) => join(dir, 'MEMORY.md');

export function readMemory(dir: string): string {
  const p = memoryPath(dir);
  return existsSync(p) ? readFileSync(p, 'utf8') : '';
}

export function writeMemory(dir: string, text: string): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(memoryPath(dir), text);
}
