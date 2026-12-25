import { cp } from 'node:fs/promises';
import { defineConfig } from 'tsup';

export default defineConfig({
  // `server` is what the Dockerfile starts.
  entry: ['src/index.ts', 'src/server.ts'],
  format: ['esm'],
  target: 'node22',
  clean: true,
  // evdnt is published as one package, so the workspace packages are bundled in.
  noExternal: [/^@evdnt\//],
  // Bundled core code looks for its migrations and prompts next to the output file, and the
  // server gets its web app from there.
  onSuccess: async () => {
    await cp('../core/src/db/migrations', 'dist/migrations', { recursive: true });
    await cp('../core/prompts', 'dist/prompts', { recursive: true });
    await cp('../web/dist', 'dist/web', { recursive: true });
  },
});
