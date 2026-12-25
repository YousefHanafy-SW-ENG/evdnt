import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Test the source, not the last build.
  resolve: {
    alias: { '@evdnt/core': fileURLToPath(new URL('./packages/core/src/index.ts', import.meta.url)) },
  },
  test: {
    include: ['packages/*/{src,test}/**/*.test.{ts,tsx}'],
  },
});
