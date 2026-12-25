import { createHash } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { writeReport, type AiProvider, type FailureCause } from '../ai/index';
import type { Database } from '../db/client';
import { reports, type SavedHighlight } from '../db/schema';
import { deleteMeta, metaKeys, type Transaction } from '../daily/meta';
import { periodEnd, periodName, type ReportTarget } from './periods';
import { findNewTech, loadPeriodWork } from './work';

export type ReportRow = typeof reports.$inferSelect;

/** The text of a report that is not saved yet. */
export interface ReportDraft {
  headline: string;
  highlights: SavedHighlight[];
  learned: string;
  next: string;
  sourceHash: string;
}

export type DraftResult =
  | { status: 'ok'; draft: ReportDraft }
  /** No entries, so the AI was not asked. */
  | { status: 'empty' }
  | { status: 'failed'; reason: string; cause?: FailureCause };

const isReport = ({ period, start }: ReportTarget) =>
  and(eq(reports.period, period), eq(reports.periodStart, start));

export async function findReport(db: Database | Transaction, target: ReportTarget): Promise<ReportRow | undefined> {
  const [row] = await db.select().from(reports).where(isReport(target));
  return row;
}

/** Lets the AI write a report, in one call. This takes a while, so it saves nothing yet. */
export async function draftReport(
  db: Database,
  provider: AiProvider,
  target: ReportTarget,
  today: string,
): Promise<DraftResult> {
  const work = await loadPeriodWork(db, target);
  if (work.items.length === 0) return { status: 'empty' };
  const reply = await writeReport(provider, {
    period: target.period,
    name: periodName(target),
    isInProgress: periodEnd(target) >= today,
    entries: work.items.map(({ item, project }) => ({ ...item, project })),
    summaries: work.summaries,
    newTech: await findNewTech(db, work, target.start),
  });
  if (reply.status !== 'ok') {
    return { status: 'failed', reason: reply.reason, ...(reply.status === 'unavailable' && { cause: reply.cause }) };
  }
  const { headline, highlights, learned, next } = reply.data;
  return {
    status: 'ok',
    draft: {
      headline,
      highlights: highlights.map(({ entry, text }) => {
        const { item } = work.items.find((i) => i.item.id === entry)!;
        return { itemId: entry, projectId: item.projectId, title: item.title, text };
      }),
      learned,
      next,
      sourceHash: work.hash,
    },
  };
}

/** Tells versions of the text apart. */
export function reportVersion({ headline, highlights, learned, next }: Omit<ReportDraft, 'sourceHash'>): string {
  return createHash('sha256').update(JSON.stringify([headline, highlights, learned, next])).digest('hex');
}

export interface SaveOptions {
  /** The edited version that the user agreed to replace. */
  replace?: string;
  settled?: boolean;
}

/**
 * Saves a report, over the one that was there. It looks at the edits only now, because the user can
 * have changed the text while the AI was writing. Returns false when that text was kept.
 */
export async function saveReport(
  tx: Transaction,
  target: ReportTarget,
  draft: ReportDraft,
  { replace, settled = false }: SaveOptions = {},
): Promise<boolean> {
  await deleteMeta(tx, metaKeys.reportRequest(target.period, target.start));
  const old = await findReport(tx, target);
  if (old?.edited && reportVersion(old) !== replace) return false;
  const row = { ...draft, settled, edited: false, createdAt: new Date() };
  if (old) await tx.update(reports).set(row).where(eq(reports.id, old.id));
  else await tx.insert(reports).values({ period: target.period, periodStart: target.start, ...row });
  return true;
}
