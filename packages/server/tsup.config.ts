import { defineConfig } from 'tsup';

export default defineConfig({
  // `types` is what the web app imports. `demo` is only for this repo, see `pnpm demo`.
  entry: ['src/index.ts', 'src/types.ts', 'src/demo/demo.ts'],
  format: ['esm'],
  target: 'node22',
  dts: { entry: ['src/index.ts', 'src/types.ts'] },
  clean: true,
});
