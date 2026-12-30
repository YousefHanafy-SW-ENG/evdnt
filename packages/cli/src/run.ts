import {
  experimentalNotice,
  isFirstRun,
  runDaily,
  singleAi,
  type AiProvider,
  type AiSetup,
  type DailyEvent,
} from '@evdnt/core';
import { prepareAi } from './ai-setup';
import { openDashboard } from './dashboard';
import { confirmStart, terminal, type Start, type Terminal } from './first-run';
import { createProgress, type Progress } from './progress';
import { fail, plural } from './text';

/** Plain `evdnt` and `evdnt --days N`: saves the work, then shows the dashboard. */
export async function runEvdnt(
  { days, yes = false, open = true }: { days?: number; yes?: boolean; open?: boolean },
  provider?: AiProvider,
  user: Terminal = terminal,
  showDashboard: (print: (line: string) => void, setup: AiSetup) => Promise<void> = openDashboard,
): Promise<void> {
  try {
    const ai = provider ? singleAi(provider) : await prepareAi(user);
    // The first run says who writes the summaries in its question; later runs say it here.
    if (!(await isFirstRun())) {
      for (const writer of ai.all()) {
        const line = providerLine(writer);
        if (line) console.error(line);
      }
    }
    const start = await confirmStart({ days, yes }, ai, user);
    if (!start) return;
    // Without a terminal, such as in a script, nobody could press Ctrl+C.
    const canOpen = open && user.isInteractive();
    let dashboard: Promise<void> | undefined;
    const onReady = (progress: Progress) => {
      if (!canOpen) return;
      const print = (line: string) => progress.around(() => console.log(line));
      print('\nYour newest work is ready. evdnt goes on with older days while you look around.');
      // It runs next to the rest of the work, which must go on without it.
      dashboard = showDashboard(print, ai).catch(fail);
    };
    // A failure of the AI is no reason to stop here: older work and the stats are still there.
    const isSaved = await saveWork(start, ai, onReady);
    if (dashboard) await dashboard;
    else if (isSaved && canOpen) await showDashboard(console.log, ai);
  } catch (error) {
    fail(error);
  }
}

/** Names the AI that reads the transcripts when it is an experimental one, else undefined. */
export function providerLine(ai: AiProvider): string | undefined {
  const tool = ai.name === 'Codex CLI' ? 'codex' : ai.name === 'Antigravity' ? 'antigravity' : undefined;
  if (!tool) return undefined;
  return `Summaries are written by ${ai.name}. ${experimentalNotice([tool])}`;
}

/** Returns false after an error that stopped the whole run. */
async function saveWork(
  options: Start,
  setup: AiSetup,
  onReady: (progress: Progress) => void,
): Promise<boolean> {
  const start = Date.now();
  const progress = createProgress();
  const onInterrupt = () => {
    progress.stop();
    console.error('Stopped. The days listed above are saved; the next run does the rest.');
    for (const ai of setup.all()) ai.stop?.();
    // A transaction that is still open is never committed, so no day is half saved.
    process.exit(130);
  };
  process.once('SIGINT', onInterrupt);
  process.once('SIGTERM', onInterrupt);
  // The open dashboard listens to this too, so closing the terminal would not end the run.
  process.once('SIGHUP', onInterrupt);

  const onEvent = (event: DailyEvent) => {
    if (event.type === 'progress') progress.show(event.text);
    else if (event.type === 'warning') progress.around(() => console.error(`! ${event.text}`));
    else if (event.type === 'ready') onReady(progress);
    else if (event.type === 'month') progress.around(() => monthLines(event).forEach((line) => console.log(line)));
    else if (event.type === 'report') progress.around(() => console.log(reportLine(event)));
    else progress.around(() => dayLines(event).forEach((line) => console.log(line)));
  };
  try {
    const result = await runDaily({ setup, ...options, onEvent });
    const { finished, unfinished, months, waiting, reports, aiProblem } = result;
    progress.stop();
    const callCount = setup.all().reduce((sum, ai) => sum + ai.calls, 0);
    const calls = `${plural(callCount, 'AI call')}, ${duration(Date.now() - start)}`;
    if (finished + unfinished + months + waiting === 0) {
      const what = reports > 0 ? `\nNo new work, but wrote ${plural(reports, 'report')}.` : 'Nothing new since the last run.';
      console.log(`${what} ${calls}.`);
      return true;
    }
    if (aiProblem === 'not_installed') {
      const missing = setup.all().find((ai) => result.stopped.some((s) => s.name === ai.name));
      const { fix } = (await missing?.check()) ?? {};
      console.log(`\nNo AI found, so only the stats were saved. ${fix ?? ''}`.trimEnd());
      console.log('The next run then writes the missing summaries.');
      return true;
    }
    if (waiting > 0) {
      console.log(`\n${plural(waiting, 'older day or month', 'older days and months')} still to do. The next evdnt continues with them.`);
    }
    const left = unfinished > 0 ? `, ${unfinished} unfinished` : '';
    const written = reports > 0 ? ` and ${plural(reports, 'report')}` : '';
    const fromCommits = months > 0 ? `, ${plural(months, 'month')} from commits` : '';
    console.log(`\nSaved ${plural(finished, 'project day')}${fromCommits}${written}${left}. ${calls}.`);
    return true;
  } catch (error) {
    progress.stop();
    fail(error);
    return false;
  } finally {
    process.off('SIGINT', onInterrupt);
    process.off('SIGTERM', onInterrupt);
    process.off('SIGHUP', onInterrupt);
  }
}

export function dayLines(day: Extract<DailyEvent, { type: 'day' }>): string[] {
  // A warning said once already that this AI stopped.
  if (day.waiting) return [];
  const tool = day.tool && day.tool !== 'Claude Code' ? `  [${day.tool}]` : '';
  const start = `${day.date}  ${clean(day.project)}${tool}`;
  if (day.unfinished) return [`${start}  unfinished, evdnt will try again next run: ${day.unfinished}`];
  if (day.items.length === 0) return [`${start}  no work items`];
  return day.items.map(
    ({ title, type, isUpdate }) => `${start}  ${type}: ${clean(title)}${isUpdate ? ' (updated)' : ''}`,
  );
}

export function monthLines({ month, project, items, unfinished }: Extract<DailyEvent, { type: 'month' }>): string[] {
  const start = `${month}     ${clean(project)}`;
  if (unfinished) return [`${start}  not written from commits yet, evdnt will try again next run: ${clean(unfinished)}`];
  if (items.length === 0) return [`${start}  no work items in the commits`];
  return items.map(({ title, type }) => `${start}  ${type}: ${clean(title)} (from commits)`);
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
