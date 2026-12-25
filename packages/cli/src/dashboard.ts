import { fileURLToPath } from 'node:url';
import { ClaudeCodeProvider, readConfig } from '@evdnt/core';
import { runDashboard } from '@evdnt/server';

/** Shows the user's own log until Ctrl+C. */
export async function openDashboard(): Promise<void> {
  const { databaseUrl, databaseAuthToken, password } = await readConfig();
  await runDashboard({
    databaseUrl,
    databaseAuthToken,
    password,
    ai: new ClaudeCodeProvider(),
    // The build puts the web app next to the output file.
    webFolder: fileURLToPath(new URL('./web', import.meta.url)),
  });
}
