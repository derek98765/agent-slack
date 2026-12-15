import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';

/** The repo root's `.env` (gitignored): DATABASE_URL and the Supabase keys. Values already in the environment win. */
export const ENV_FILE = join(import.meta.dirname, '..', '..', '.env');
/** The app's own settings: what it loaded from `.env`, and where its data is. A project's dev server must not inherit them
 *  (its own DATABASE_URL would lose to the app's). */
export const APP_ENV = new Set(['DATABASE_URL', 'DATA_DIR', 'DATA_SYNC', 'CLAUDE_AGENTS_DIR']);
if (existsSync(ENV_FILE)) {
  for (const key of Object.keys(parseEnv(readFileSync(ENV_FILE, 'utf8')))) if (process.env[key] === undefined) APP_ENV.add(key);
  process.loadEnvFile(ENV_FILE);
}
