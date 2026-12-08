import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// Each checkout keeps one port, so Chrome's per-address approval stays valid. Any other worktree gets 5013.
const PORTS: Record<string, number> = {
  'agent-slack': 4999,
  'agent-slack-develop-2nd': 5011,
  'agent-slack-develop-3rd': 5012,
};
const checkout = basename(fileURLToPath(new URL('..', import.meta.url)));

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: Number(process.env.PORT ?? PORTS[checkout] ?? 5013),
    strictPort: true,
    proxy: {
      '/api': `http://localhost:${process.env.API_PORT ?? 3001}`,
      '/ws': { target: `ws://localhost:${process.env.API_PORT ?? 3001}`, ws: true },
    },
  },
});
