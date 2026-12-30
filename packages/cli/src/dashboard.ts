import { fileURLToPath } from 'node:url';
import { resolveAiProvider, type AiProvider } from '@evdnt/core';
import { runDashboard } from '@evdnt/server';

/**
 * Shows the user's own log until Ctrl+C. `print` keeps its lines apart from the progress of a run.
 * `ai` is the provider the run already chose, so the dashboard never picks a different one.
 */
export async function openDashboard(
  print: (line: string) => void = console.log,
  ai?: AiProvider,
): Promise<void> {
  await runDashboard({
    print,
    ai: ai ?? (await resolveAiProvider()),
    // The build puts the web app next to the output file.
    webFolder: fileURLToPath(new URL('./web', import.meta.url)),
  });
}
