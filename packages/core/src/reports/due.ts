import { eq } from 'drizzle-orm';
import type { AiProvider } from '../ai/index';
import { localDate } from '../capture/index';
import type { Database } from '../db/client';
import { projects, reports } from '../db/schema';
import { listMeta } from '../daily/meta';
import { reasonOf } from '../daily/reason';
import { draftReport, findReport, saveReport } from './build';
import { periodEnd, periodName, periodStart, previousStart, REPORT_PERIODS, type ReportTarget } from './periods';
import { loadPeriodWork } from './work';

export type ReportEvent =
  | { type: 'progress'; text: string }
  /** `kept`: it has edits, so it was not written again. `failed`: the next run tries again. */
  | { type: 'report'; name: string; status: 'written' | 'kept' }
  | { type: 'report'; name: string; status: 'failed'; reason: string };

interface DueOptions {
  today: string;
  /** Everything could be read, so there is no more work to wait for. */
  isComplete: boolean;
  /** This day still waits for its text, and so can all days before it. Their reports come later. */
  waitingSince?: string;
  onEvent: (event: ReportEvent) => void;
}

/**
 * The reports of a daily run: the last finished week, month and year. Returns how many were
 * written. A failure never stops the run.
 */
export async function writeDueReports(db: Database, provider: AiProvider, options: DueOptions): Promise<number> {
  const { today, waitingSince, onEvent } = options;
  const finished = REPORT_PERIODS.map((period): ReportTarget => {
    return { period, start: previousStart({ period, start: periodStart(period, today) }) };
  }).filter(({ start }) => !waitingSince || start > waitingSince);
  let written = 0;
  const attempt = async (target: ReportTarget): Promise<boolean> => {
    const name = periodName(target);
    try {
      const result = await writeIfDue(db, provider, target, options);
      if (result.status === 'written') written++;
      if (result.status === 'failed') {
        onEvent({ type: 'report', name, status: 'failed', reason: result.reason });
        return !result.isFinal;
      }
      if (result.status !== 'none') onEvent({ type: 'report', name, status: result.status });
      return true;
    } catch (error) {
      onEvent({ type: 'report', name, status: 'failed', reason: reasonOf(error) });
      return true;
    }
  };

  for (const target of finished) {
    // After a usage limit, for example, asking for the next report is pointless.
    if (!(await attempt(target))) break;
  }
  return written;
}

type Outcome =
  | { status: 'none' | 'written' | 'kept' }
  | { status: 'failed'; reason: string; isFinal: boolean };

async function writeIfDue(
  db: Database,
  provider: AiProvider,
  target: ReportTarget,
  { today, isComplete, onEvent }: DueOptions,
): Promise<Outcome> {
  const end = periodEnd(target);
  const isOver = end < today;
  const report = await findReport(db, target);
  if (report?.settled) return { status: 'none' };
  const work = await loadPeriodWork(db, target);
  if (work.items.length === 0) return { status: 'none' };
  // With days that still wait for their text, a later run can bring more work.
  const settled = isOver && isComplete && !(await hasUnfinishedDays(db, target.start, end));

  if (report) {
    const isUpToDate = localDate(report.createdAt) > end && work.hash === report.sourceHash;
    if (isUpToDate || report.edited) {
      if (settled) await db.update(reports).set({ settled }).where(eq(reports.id, report.id));
      // Said once, when nothing can change any more.
      return { status: settled && !isUpToDate ? 'kept' : 'none' };
    }
  }

  onEvent({ type: 'progress', text: `Writing the report: ${periodName(target)}` });
  const result = await draftReport(db, provider, target, today);
  if (result.status === 'empty') return { status: 'none' };
  if (result.status === 'failed') {
    const isFinal = result.cause !== undefined && result.cause !== 'timeout' && result.cause !== 'other';
    return { status: 'failed', reason: reasonOf(new Error(result.reason)), isFinal };
  }
  const isSaved = await db.transaction((tx) => saveReport(tx, target, result.draft, { settled }));
  return { status: isSaved ? 'written' : 'kept' };
}

async function hasUnfinishedDays(db: Database, first: string, last: string): Promise<boolean> {
  const rows = await db.select({ id: projects.id }).from(projects).where(eq(projects.hidden, false));
  const visible = new Set(rows.map((p) => p.id));
  return [...(await listMeta(db, 'unfinished:')).keys()].some((key) => {
    const [, date = '', projectId = ''] = key.split(':');
    return date >= first && date <= last && visible.has(projectId);
  });
}
