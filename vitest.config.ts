import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Test the source, not the last build.
  resolve: {
    alias: {
      '@/': fileURLToPath(new URL('./packages/web/src/', import.meta.url)),
      '@evdnt/core': fileURLToPath(new URL('./packages/core/src/index.ts', import.meta.url)),
      '@evdnt/server': fileURLToPath(new URL('./packages/server/src/index.ts', import.meta.url)),
    },
  },
  test: {
    // Never the evdnt folder of the person running the tests.
    env: { EVDNT_HOME: '' },
    include: ['packages/*/{src,test}/**/*.test.{ts,tsx}'],
  },
});
