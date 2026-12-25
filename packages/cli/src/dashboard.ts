import { fileURLToPath } from 'node:url';
import { ClaudeCodeProvider } from '@evdnt/core';
import { runDashboard } from '@evdnt/server';

/** Shows the user's own log until Ctrl+C. */
export async function openDashboard(): Promise<void> {
  await runDashboard({
    ai: new ClaudeCodeProvider(),
    // The build puts the web app next to the output file.
    webFolder: fileURLToPath(new URL('./web', import.meta.url)),
  });
}
