import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  // The server allows no `data:` fonts, so small files stay files.
  build: { assetsInlineLimit: 0, chunkSizeWarningLimit: 1000 },
  // `pnpm --filter @evdnt/web dev` next to a running `pnpm demo`.
  server: { proxy: { '/api': { target: 'http://127.0.0.1:4000', changeOrigin: false } } },
});
