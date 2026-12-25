import { eq } from 'drizzle-orm';
import type { Database } from '../db/client';
import { projects, workItems, type SavedHighlight } from '../db/schema';
import type { ReportRow } from './build';

export interface VisibleHighlight extends SavedHighlight {
  /** The last day of the entry, or null when the entry is gone. */
  date: string | null;
}

/** The highlights to show, with today's titles. An entry or project that was hidden since is left out. */
export async function visibleHighlights(db: Database, report: Pick<ReportRow, 'highlights'>): Promise<VisibleHighlight[]> {
  if (report.highlights.length === 0) return [];
  const listed = new Set(
    (await db.select({ id: projects.id }).from(projects).where(eq(projects.hidden, false))).map((p) => p.id),
  );
  const shown: VisibleHighlight[] = [];
  for (const highlight of report.highlights) {
    const [item] = await db
      .select({ title: workItems.title, date: workItems.lastDate, hidden: workItems.hidden })
      .from(workItems)
      .where(eq(workItems.id, highlight.itemId));
    if (!listed.has(highlight.projectId) || item?.hidden) continue;
    shown.push({ ...highlight, title: item?.title ?? highlight.title, date: item?.date ?? null });
  }
  return shown;
}
