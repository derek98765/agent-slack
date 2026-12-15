import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { installCommand, type DevCommand } from './devServers.ts';

/** Preview safety: a preview runs the project's start command outside the agents' sandbox, and agents can edit it. So
 *  the user allows it first, per project and for the exact command: any change to it asks again. */

const RUNNERS = new Set(['npm', 'pnpm', 'yarn', 'bun']);
/** What npm, pnpm, yarn and bun run of the project's own during an install. */
const INSTALL_SCRIPTS = ['preinstall', 'install', 'postinstall', 'prepare'];
/** Settings the package managers read from the project folder, which can make them run other programs. */
const SETTINGS = ['.npmrc', '.yarnrc', '.yarnrc.yml', 'bunfig.toml'];
const SECRET = /auth|token|password|secret|key/i;

const quote = (a: string) => (/^[\w@%+=:,./-]+$/.test(a) ? a : `'${a.replace(/'/g, `'\\''`)}'`);

function scriptsOf(cwd: string): Record<string, string> {
  try {
    const scripts = (JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8')) as { scripts?: unknown }).scripts;
    return scripts && typeof scripts === 'object' ? Object.fromEntries(Object.entries(scripts).filter(([, v]) => typeof v === 'string')) as Record<string, string> : {};
  } catch { return {}; }
}

/** The script a package manager command runs: `npm run dev`, `pnpm dev`, `yarn run dev`. */
function scriptName(cmd: DevCommand, scripts: Record<string, string>): string | null {
  const runner = basename(cmd.command);
  if (!RUNNERS.has(runner)) return null;
  const [first, second] = cmd.args;
  if (first === 'run' || first === 'run-script') return second ?? null;
  if (first === 'start' && runner === 'npm') return 'start';
  return runner !== 'npm' && first && scripts[first] !== undefined ? first : null;
}

/** Everything the app would run to show a project's page, as the user reads it before allowing it: the install (when
 *  the project has a lockfile) with the project's own install scripts, the start command, the script text it runs with
 *  its pre and post scripts, and the package managers' settings in the folder (secrets hidden). Port numbers the app adds
 *  are left out, so a new port doesn't ask again. */
export function startCommand(cwd: string, cmd: DevCommand): string {
  const scripts = scriptsOf(cwd);
  const lines: string[] = [];
  const how = installCommand(cwd);
  if (how) {
    lines.push([how.command, ...how.args].map(quote).join(' '));
    for (const s of INSTALL_SCRIPTS) if (scripts[s]) lines.push(`  ${s}: ${scripts[s]}`);
  }
  lines.push([...Object.entries(cmd.env).map(([k, v]) => `${k}=${quote(v)}`), quote(cmd.command), ...cmd.args.map(quote)].join(' '));
  const script = scriptName(cmd, scripts);
  if (script) for (const s of [`pre${script}`, script, `post${script}`]) if (scripts[s]) lines.push(`  ${s}: ${scripts[s]}`);
  for (const f of SETTINGS) {
    let text: string;
    try { text = readFileSync(join(cwd, f), 'utf8'); } catch { continue; }
    const kept = text.split('\n').map((l) => l.trim()).filter((l) => l && !/^[#;]/.test(l))
      .map((l) => { const key = l.split(/=|:\s/)[0].trim(); return SECRET.test(key) ? `${key} (hidden)` : l; });
    if (kept.length) lines.push(`${f}:`, ...kept.map((l) => `  ${l}`));
  }
  return lines.join('\n');
}

/** The start commands the user allowed, per project and server name. This laptop's own: a file in `<data>/previews`, which
 *  the data sync doesn't copy (sync.ts, SYNCED_DIRS), so the other laptop asks for itself. Only the last allowed command
 *  of each is kept: going back to an older one asks again too. */
export class PreviewAllowances {
  private readonly file: string;
  private allowed: Record<string, Record<string, string>> = {};

  constructor(private readonly dir: string) {
    this.file = join(dir, 'allowed.json');
    try {
      const saved = JSON.parse(readFileSync(this.file, 'utf8')) as unknown;
      if (saved && typeof saved === 'object') this.allowed = saved as typeof this.allowed;
    } catch { /* none yet */ }
  }

  get(projectId: string, name: string): string | undefined {
    const text = this.allowed[projectId]?.[name];
    return typeof text === 'string' ? text : undefined;
  }

  allow(projectId: string, name: string, command: string): void {
    this.allowed[projectId] = { ...this.allowed[projectId], [name]: command };
    this.save();
  }

  /** The project was removed from the app: added again, it asks again. */
  forget(projectId: string): void {
    if (!this.allowed[projectId]) return;
    delete this.allowed[projectId];
    this.save();
  }

  private save(): void {
    try {
      if (!existsSync(this.dir)) mkdirSync(this.dir, { recursive: true });
      writeFileSync(this.file, `${JSON.stringify(this.allowed, null, 2)}\n`);
    } catch (err) { console.error('previews:', err); }
  }
}
