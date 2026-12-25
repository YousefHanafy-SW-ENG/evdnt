import { createInterface } from 'node:readline';
import { isFirstRun, previewFirstRun, saveFolders, shortenHome, type AiProvider } from '@evdnt/core';
import { createProgress } from './progress';
import { plural } from './text';

/** Reading, summarizing and comparing one project day takes about this long. */
const SECONDS_PER_DAY = 25;

export interface Terminal {
  /** Whether someone can read the message and press Enter. */
  isInteractive(): boolean;
  /** Resolves to false after Ctrl+C or any other answer. */
  waitForEnter(question: string): Promise<boolean>;
}

export const terminal: Terminal = {
  isInteractive: () => Boolean(process.stdin.isTTY && process.stdout.isTTY),
  waitForEnter: (question) =>
    new Promise((resolve) => {
      const input = createInterface({ input: process.stdin, output: process.stdout });
      const finish = (answer: boolean) => {
        resolve(answer);
        input.close();
      };
      input.on('SIGINT', () => finish(false));
      input.on('close', () => finish(false));
      input.question(question, (text) => finish(/^\s*(y|yes)?\s*$/i.test(text)));
    }),
};

/**
 * The only question evdnt asks, once per laptop: what it found, and who will read it. Returns
 * whether to go on. Until the answer, nothing is saved or sent.
 */
export async function confirmFirstRun(
  { days, yes }: { days?: number; yes: boolean },
  provider: AiProvider,
  user: Terminal,
): Promise<boolean> {
  if (!(await isFirstRun())) return true;

  const progress = createProgress();
  progress.show('Looking for your work');
  const [found, ai] = await Promise.all([previewFirstRun(days), provider.check()]).finally(() =>
    progress.stop(),
  );
  if (found.folders.length === 0) {
    const places = found.searched.map(shortenHome).join(' or ');
    throw new Error(
      `No Claude Code sessions found in ${places}. Use Claude Code first, or add its folder with: evdnt folder <path> <label>`,
    );
  }

  const period = found.days === 1 ? 'today' : `the last ${found.days} days`;
  const folders = found.folders.map((f) => shortenHome(f.path)).join(', ');
  console.log(`Found ${plural(found.projects, 'project')} from ${period}, from Claude Code (${folders}).`);
  if (ai.status === 'not_installed' || ai.status === 'not_signed_in') {
    const what = ai.status === 'not_installed' ? 'No AI found' : `${provider.name} is not signed in`;
    console.log(`${what}, so evdnt saves only stats for now, with secrets removed. This takes a few seconds.`);
    console.log(`To get summaries: ${ai.fix} The next evdnt then lets your own ${provider.name} write them.`);
  } else {
    console.log(`Secrets are removed, then your own ${provider.name} reads the text and writes the summaries.`);
    console.log(`This takes ${estimate(found.projectDays)}.`);
  }

  if (!yes) {
    if (!user.isInteractive()) {
      throw new Error(
        'Stopped, because there is no terminal to press Enter in. Nothing was saved or sent. To start anyway: evdnt --yes',
      );
    }
    if (!(await user.waitForEnter('\nPress Enter to start, or Ctrl+C to stop. '))) {
      console.log('\nStopped. Nothing was saved or sent.');
      process.exitCode = 130;
      return false;
    }
  }
  await saveFolders(found.folders);
  return true;
}

export function estimate(projectDays: number): string {
  const minutes = Math.ceil((projectDays * SECONDS_PER_DAY) / 60);
  return minutes <= 1 ? 'about a minute' : `about ${minutes} minutes`;
}
