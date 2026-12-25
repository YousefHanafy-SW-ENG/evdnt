import { ClaudeCodeProvider, runDaily, type AiProvider, type DailyEvent } from '@evdnt/core';
import { openDashboard } from './dashboard';
import { confirmFirstRun, terminal, type Terminal } from './first-run';
import { createProgress } from './progress';
import { fail, plural } from './text';

/** Plain `evdnt` and `evdnt --days N`: saves the work, then shows the dashboard. */
export async function runEvdnt(
  { days, yes = false, open = true }: { days?: number; yes?: boolean; open?: boolean },
  provider: AiProvider = new ClaudeCodeProvider(),
  user: Terminal = terminal,
  showDashboard: () => Promise<void> = openDashboard,
): Promise<void> {
  try {
    if (!(await confirmFirstRun({ days, yes }, provider, user))) return;
    // A failure of the AI is no reason to stop here: older work and the stats are still there.
    const isSaved = await saveWork(days, provider);
    // Without a terminal, such as in a script, nobody could press Ctrl+C.
    if (isSaved && open && user.isInteractive()) await showDashboard();
  } catch (error) {
    fail(error);
  }
}

/** Returns false after an error that stopped the whole run. */
async function saveWork(days: number | undefined, provider: AiProvider): Promise<boolean> {
  const start = Date.now();
  const progress = createProgress();
  const onInterrupt = () => {
    progress.stop();
    console.error('Stopped. The days listed above are saved; the next run does the rest.');
    // A transaction that is still open is never committed, so no day is half saved.
    process.exit(130);
  };
  process.once('SIGINT', onInterrupt);
  process.once('SIGTERM', onInterrupt);

  const onEvent = (event: DailyEvent) => {
    if (event.type === 'progress') progress.show(event.text);
    else if (event.type === 'warning') progress.around(() => console.error(`! ${event.text}`));
    else if (event.type === 'report') progress.around(() => console.log(reportLine(event)));
    else progress.around(() => dayLines(event).forEach((line) => console.log(line)));
  };
  try {
    const { finished, unfinished, reports, aiProblem } = await runDaily({ provider, days, onEvent });
    progress.stop();
    const calls = `${plural(provider.calls, 'AI call')}, ${duration(Date.now() - start)}`;
    if (finished + unfinished === 0) {
      const what = reports > 0 ? `\nNo new work, but wrote ${plural(reports, 'report')}.` : 'Nothing new since the last run.';
      console.log(`${what} ${calls}.`);
      return true;
    }
    if (aiProblem === 'not_installed') {
      const { fix } = await provider.check();
      console.log(`\nNo AI found, so only the stats were saved. ${fix ?? ''}`.trimEnd());
      console.log('The next run then writes the missing summaries.');
      return true;
    }
    const left = unfinished > 0 ? `, ${unfinished} unfinished` : '';
    const written = reports > 0 ? ` and ${plural(reports, 'report')}` : '';
    console.log(`\nSaved ${plural(finished, 'project day')}${written}${left}. ${calls}.`);
    return true;
  } catch (error) {
    progress.stop();
    fail(error);
    return false;
  } finally {
    process.off('SIGINT', onInterrupt);
    process.off('SIGTERM', onInterrupt);
  }
}

export function dayLines(day: Extract<DailyEvent, { type: 'day' }>): string[] {
  const start = `${day.date}  ${clean(day.project)}`;
  if (day.unfinished) return [`${start}  unfinished, evdnt will try again next run: ${day.unfinished}`];
  if (day.items.length === 0) return [`${start}  no work items`];
  return day.items.map(
    ({ title, type, isUpdate }) => `${start}  ${type}: ${clean(title)}${isUpdate ? ' (updated)' : ''}`,
  );
}

export function reportLine(report: Extract<DailyEvent, { type: 'report' }>): string {
  const start = `Report for ${report.name}`;
  if (report.status === 'failed') {
    return `${start} is not written yet, evdnt will try again next run: ${clean(report.reason)}`;
  }
  return report.status === 'written'
    ? `${start} is ready`
    : `${start} was not written again, because you edited it. To replace your text, use Regenerate in the dashboard.`;
}

/** Titles come from an AI, so they may not move the cursor or start a new line. */
function clean(text: string): string {
  return text.replace(/[\p{Cc}\s]+/gu, ' ').trim();
}

export function duration(ms: number): string {
  const seconds = Math.round(ms / 1000);
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}
