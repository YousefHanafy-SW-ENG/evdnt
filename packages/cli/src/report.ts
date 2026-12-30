import {
  acquireRunLock,
  draftReport,
  findReport,
  loadPeriodWork,
  localDate,
  openDatabase,
  periodEnd,
  periodName,
  periodStart,
  reportMarkdown,
  saveReport,
  type AiProvider,
  type ReportPeriod,
} from '@evdnt/core';
import { prepareAi } from './ai-setup';
import { terminal } from './first-run';
import { createProgress } from './progress';
import { duration } from './run';
import { fail, plural } from './text';

/**
 * `evdnt report <period> [date]`: prints a report as markdown, and writes it first if there is none.
 * Everything that is not the report goes to stderr, so the output can go straight into a file.
 */
export async function reportCommand(
  period: ReportPeriod,
  date?: string,
  provider?: AiProvider,
): Promise<void> {
  try {
    const today = localDate(new Date());
    if (date !== undefined && !isDay(date)) throw new Error('Write the date as in 2026-12-31.');
    const target = { period, start: periodStart(period, date ?? today) };
    const name = periodName(target);
    const db = await openDatabase();
    try {
      const work = await loadPeriodWork(db, target);
      if (work.items.length === 0) {
        throw new Error(`There are no entries for ${name}, so there is no report. To log new work, run: evdnt`);
      }
      const saved = await findReport(db, target);
      if (saved && saved.sourceHash !== work.hash) {
        console.error('! There is new or changed work since this report was written. Regenerate it in the dashboard.');
      }
      if (!saved) {
        const setup = provider ? undefined : await prepareAi(terminal, { offerFolders: false });
        const ai = provider ?? setup?.main;
        if (!ai) throw new Error(setup?.mainMissing ?? 'There is no main AI to write the report.');
        const start = Date.now();
        const progress = createProgress();
        const release = await acquireRunLock();
        try {
          progress.show(`Writing the report: ${name}`);
          const result = await draftReport(db, ai, target, today);
          if (result.status !== 'ok') {
            throw new Error(result.status === 'failed' ? result.reason : `There are no entries for ${name}.`);
          }
          await db.transaction((tx) => saveReport(tx, target, result.draft));
        } finally {
          progress.stop();
          release();
        }
        console.error(`Wrote the report. ${plural(ai.calls, 'AI call')}, ${duration(Date.now() - start)}.`);
      }
      const report = (await findReport(db, target))!;
      if (periodEnd(target) >= today) console.error(`This ${period} is still in progress.`);
      process.stdout.write(await reportMarkdown(db, report, today));
    } finally {
      db.$client.close();
    }
  } catch (error) {
    fail(error);
  }
}

const isDay = (text: string) =>
  /^\d{4}-\d\d-\d\d$/.test(text) && localDate(new Date(`${text}T12:00:00`)) === text;
