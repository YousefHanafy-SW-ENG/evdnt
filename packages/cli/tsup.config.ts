import { cp } from 'node:fs/promises';
import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  target: 'node22',
  clean: true,
  // evdnt is published as one package, so the workspace packages are bundled in.
  noExternal: [/^@evdnt\//],
  // Bundled core code looks for its migrations next to the output file.
  onSuccess: () => cp('../core/src/db/migrations', 'dist/migrations', { recursive: true }),
});
