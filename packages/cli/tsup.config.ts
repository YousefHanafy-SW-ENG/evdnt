import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  target: 'node22',
  clean: true,
  // evdnt is published as one package, so the workspace packages are bundled in.
  noExternal: [/^@evdnt\//],
});
