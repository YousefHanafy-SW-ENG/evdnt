import { fileURLToPath } from 'node:url';
import { runOnline } from '@evdnt/server';

// `node dist/server.js`: the dashboard on a server, see the Dockerfile.
try {
  // The build puts the web app next to the output file.
  await runOnline({ webFolder: fileURLToPath(new URL('./web', import.meta.url)) });
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
