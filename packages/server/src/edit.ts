import { days, projects, reports, reportVersion, workItems, type Database } from '@evdnt/core';
import { and, eq } from 'drizzle-orm';
import { notFound } from './errors';
import type { ItemPatch, ProjectPatch, ReportPatch } from './types';

/** These say something about the entry instead of being its text, so no run ever writes them. */
const TOGGLES = ['star', 'usedInInterview', 'hidden', 'projectId'];

type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

/** Changes the log, one change at a time: SQLite has room for one writer. */
export class Editor {
  readonly #db: Database;
  #last: Promise<unknown> = Promise.resolve();

  constructor(db: Database) {
    this.#db = db;
  }

  /** Remembers every text field that changed, so that no later run overwrites it. */
  editItem(id: string, patch: ItemPatch): Promise<void> {
    return this.write(async (tx) => {
      const [item] = await tx.select().from(workItems).where(eq(workItems.id, id));
      if (!item) throw notFound('This entry');
      const changed = Object.entries(patch).filter(
        ([field, value]) =>
          value !== undefined &&
          JSON.stringify(value) !== JSON.stringify(item[field as keyof ItemPatch]),
      );
      if (changed.length === 0) return;
      const move = patch.projectId !== undefined && patch.projectId !== item.projectId;
      const dayId = move ? { dayId: await dayIn(tx, patch.projectId!, item.dayId) } : {};
      const edited = changed.map(([field]) => field).filter((field) => !TOGGLES.includes(field));
      const editedFields = [...new Set([...item.editedFields, ...edited])];
      await tx
        .update(workItems)
        .set({ ...Object.fromEntries(changed), ...dayId, editedFields })
        .where(eq(workItems.id, id));
    });
  }

  editProject(id: string, patch: ProjectPatch): Promise<void> {
    return this.write(async (tx) => {
      const rows = await tx.update(projects).set(patch).where(eq(projects.id, id)).returning();
      if (rows.length === 0) throw notFound('This project');
    });
  }

  editReport(id: string, patch: ReportPatch): Promise<void> {
    return this.write(async (tx) => {
      const [report] = await tx.select().from(reports).where(eq(reports.id, id));
      if (!report) throw notFound('This report');
      const { highlights: changes = [], ...texts } = patch;
      const highlights = report.highlights
        .map((old) => ({ ...old, text: changes.find((c) => c.itemId === old.itemId)?.text ?? old.text }))
        .filter((highlight) => highlight.text !== '');
      const { headline, learned, next } = { ...report, ...texts };
      const edited = { headline, highlights, learned, next };
      if (reportVersion(edited) === reportVersion(report)) return;
      await tx.update(reports).set({ ...edited, edited: true }).where(eq(reports.id, id));
    });
  }

  /** Runs one change after the ones before it. */
  write<T>(change: (tx: Transaction) => Promise<T>): Promise<T> {
    const result = this.#last.then(() => this.#db.transaction(change));
    this.#last = result.catch(() => {});
    return result;
  }
}

/** The same day as `dayId`, in another project. Made without a summary when that project has none. */
async function dayIn(tx: Transaction, projectId: string, dayId: string): Promise<string> {
  const [project] = await tx.select({ id: projects.id }).from(projects).where(eq(projects.id, projectId));
  if (!project) throw notFound('This project');
  const [{ date }] = (await tx.select({ date: days.date }).from(days).where(eq(days.id, dayId))) as [{ date: string }];
  await tx.insert(days).values({ date, projectId }).onConflictDoNothing();
  const [day] = await tx
    .select({ id: days.id })
    .from(days)
    .where(and(eq(days.date, date), eq(days.projectId, projectId)));
  return day!.id;
}
