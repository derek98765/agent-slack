import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { join } from 'node:path';

/** This laptop. Folders, worktrees, Claude sessions and pending approvals are stored per machine id. Never synced. */
export interface Machine { id: string; name: string }

/** Reads `<dataDir>/machine.json`, creating it on first start with a new id and the computer's name. */
export function loadMachine(dataDir: string): Machine {
  const file = join(dataDir, 'machine.json');
  if (existsSync(file)) {
    const m = JSON.parse(readFileSync(file, 'utf8')) as Partial<Machine>;
    if (typeof m.id === 'string' && /^[\w-]+$/.test(m.id)) return { id: m.id, name: typeof m.name === 'string' && m.name ? m.name : m.id };
    throw new Error(`${file} has no valid id; delete it to make a new one`);
  }
  const machine = { id: randomUUID(), name: hostname().replace(/\.local$/, '') };
  writeFileSync(file, `${JSON.stringify(machine, null, 2)}\n`);
  return machine;
}
