import { fileURLToPath } from 'node:url';
import type { AiSetup } from '@evdnt/core';
import { runDashboard } from '@evdnt/server';
import { prepareAi } from './ai-setup';
import { terminal } from './first-run';

/**
 * Shows the user's own log until Ctrl+C. `print` keeps its lines apart from the progress of a run.
 * `setup` is what the run already chose, so the dashboard never picks a different main AI. Reports
 * written in the dashboard use the main AI.
 */
export async function openDashboard(print: (line: string) => void = console.log, setup?: AiSetup): Promise<void> {
  const ai = setup ?? (await prepareAi(terminal, { offerFolders: false }));
  await runDashboard({
    print,
    ai: ai.main,
    aiMissing: ai.mainMissing,
    // The build puts the web app next to the output file.
    webFolder: fileURLToPath(new URL('./web', import.meta.url)),
  });
}
