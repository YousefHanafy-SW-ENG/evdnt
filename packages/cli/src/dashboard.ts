import { fileURLToPath } from 'node:url';
import { ClaudeCodeProvider } from '@evdnt/core';
import { runDashboard } from '@evdnt/server';

/** Shows the user's own log until Ctrl+C. `print` keeps its lines apart from the progress of a run. */
export async function openDashboard(print: (line: string) => void = console.log): Promise<void> {
  await runDashboard({
    print,
    ai: new ClaudeCodeProvider(),
    // The build puts the web app next to the output file.
    webFolder: fileURLToPath(new URL('./web', import.meta.url)),
  });
}
