import { homedir } from 'node:os';
import { join } from 'node:path';

/** `~/…` to an absolute path. Skill folders and linked agents' files are stored with `~` so they work on both laptops. */
export const expandHome = (p: string, home = homedir()) => (p === '~' ? home : p.startsWith('~/') ? join(home, p.slice(2)) : p);
/** An absolute path under the home folder as `~/…`; anything else as given. */
export const tildify = (p: string, home = homedir()) => (p === home ? '~' : p.startsWith(`${home}/`) ? `~/${p.slice(home.length + 1)}` : p);
