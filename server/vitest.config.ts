import { defineConfig } from 'vitest/config';
// Each test gets its own in-memory Postgres (PGlite); with every worker busy, a git-heavy test can pass 5s.
export default defineConfig({ test: { include: ['test/**/*.test.ts'], testTimeout: 15_000 } });
