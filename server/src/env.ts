import { existsSync } from 'node:fs';
import { join } from 'node:path';

/** The repo root's `.env` (gitignored): DATABASE_URL and the Supabase keys. Values already in the environment win. */
export const ENV_FILE = join(import.meta.dirname, '..', '..', '.env');
if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);
