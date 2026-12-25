import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { openDatabase } from '@evdnt/core';
import { runDashboard } from '../dashboard';
import { addSampleData } from './sample-data';

// `pnpm demo`: the dashboard with invented work, in a database that is deleted at the end. It never
// reads config.json or the environment, so it cannot touch or show a real log.
const folder = mkdtempSync(join(tmpdir(), 'evdnt-demo-'));
process.once('exit', () => rmSync(folder, { recursive: true, force: true }));
try {
  const databaseUrl = pathToFileURL(join(folder, 'demo.db')).href;
  const db = await openDatabase({ url: databaseUrl });
  await addSampleData(db);
  db.$client.close();
  console.log('Demo with invented sample data. Changes are gone when it stops.');
  await runDashboard({
    databaseUrl,
    webFolder: fileURLToPath(new URL('../../../web/dist', import.meta.url)),
    ...(process.argv.includes('--no-open') && { openBrowser: () => {} }),
  });
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
