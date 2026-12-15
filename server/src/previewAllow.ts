import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { installCommand, type DevCommand } from './devServers.ts';

/** Preview safety: a preview runs the project's start command outside the agents' sandbox, and agents can edit it. So
 *  the user allows it first, per project and for the exact command: any change to it asks again. */

/** Settings the package managers read from the project folder, which can make them run other programs. */
const SETTINGS = ['.npmrc', '.yarnrc', '.yarnrc.yml', 'bunfig.toml'];
const SECRET = /auth|token|password|secret|key/i;

/** Line breaks, tabs, control and invisible characters (zero-width, bidi, line separators) as visible escapes: a shell
 *  runs every line of a script, so a second line pushed out of sight must still be seen. A backslash is doubled, so a
 *  real `\n` in a script never looks like a line break. */
// eslint-disable-next-line no-control-regex
const HIDDEN = /[\\\u0000-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb]/g;
const NAMED: Record<string, string> = { '\\': '\\\\', '\n': '\\n', '\r': '\\r', '\t': '\\t' };
export const visible = (text: string): string =>
  text.replace(HIDDEN, (c) => NAMED[c] ?? `\\u{${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}}`);

const quote = (a: string) => { const v = visible(a); return /^[\w@%+=:,./-]+$/.test(v) ? v : `'${v.replace(/'/g, `'\\''`)}'`; };

/** The whole `scripts` block: a script can run any other (`dev: npm run serve`), so all of them count. */
function scriptsOf(cwd: string): [string, string][] {
  try {
    const scripts = (JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8')) as { scripts?: unknown }).scripts;
    return scripts && typeof scripts === 'object' ? Object.entries(scripts).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)]) : [];
  } catch { return []; }
}

/** Everything the app would run to show a project's page, as the user reads it before allowing it: the install (when
 *  the project has a lockfile) and the install it falls back to, the start command (a launch.json configuration's
 *  program, arguments and environment), every script in package.json, and the package managers' settings in the folder
 *  (secrets hidden). Hidden characters are shown as escapes. Port numbers the app adds are left out, so a new port
 *  doesn't ask again. */
export function startCommand(cwd: string, cmd: DevCommand): string {
  const lines: string[] = [];
  const how = installCommand(cwd);
  if (how) {
    lines.push([how.command, ...how.args].map(quote).join(' '));
    if (how.fallback) lines.push(`  if that fails: ${[how.command, ...how.fallback].map(quote).join(' ')}`);
  }
  lines.push([...Object.entries(cmd.env).map(([k, v]) => `${visible(k)}=${quote(v)}`), quote(cmd.command), ...cmd.args.map(quote)].join(' '));
  const scripts = scriptsOf(cwd);
  if (scripts.length) lines.push('package.json scripts:', ...scripts.map(([k, v]) => `  ${visible(k)}: ${visible(v)}`));
  for (const f of SETTINGS) {
    let text: string;
    try { text = readFileSync(join(cwd, f), 'utf8'); } catch { continue; }
    const kept = text.split('\n').map((l) => l.trim()).filter((l) => l && !/^[#;]/.test(l))
      .map((l) => { const key = l.split(/=|:\s/)[0].trim(); return visible(SECRET.test(key) ? `${key} (hidden)` : l); });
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
