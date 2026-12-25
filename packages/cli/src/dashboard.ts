import { fileURLToPath } from 'node:url';
import { ClaudeCodeProvider, readConfig } from '@evdnt/core';
import { openInBrowser, runDashboard } from '@evdnt/server';

/** Opens the online page, or shows the log on this laptop until Ctrl+C. */
export async function openDashboard(): Promise<void> {
  const { databaseUrl, databaseAuthToken, password, dashboardUrl, online } = await readConfig();
  if (dashboardUrl) {
    console.log(`Dashboard: ${dashboardUrl}`);
    openInBrowser(dashboardUrl);
    return;
  }
  if (online) console.log('Your online page is not finished. To go on, run: evdnt online');
  await runDashboard({
    databaseUrl,
    databaseAuthToken,
    password,
    ai: new ClaudeCodeProvider(),
    // The build puts the web app next to the output file.
    webFolder: fileURLToPath(new URL('./web', import.meta.url)),
  });
}
