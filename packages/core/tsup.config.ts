import { cp } from 'node:fs/promises';
import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  target: 'node22',
  external: ['node:sqlite'],
  dts: true,
  clean: true,
  onSuccess: async () => {
    await cp('src/db/migrations', 'dist/migrations', { recursive: true });
    await cp('prompts', 'dist/prompts', { recursive: true });
  },
});
