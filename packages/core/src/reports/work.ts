import { createHash } from 'node:crypto';
import { and, asc, eq, gte, lt, lte, ne } from 'drizzle-orm';
import type { Reader } from '../daily/meta';
import type { Database } from '../db/client';
import { days, projects, workItems } from '../db/schema';
import { periodEnd, type ReportTarget } from './periods';

export type WorkItemRow = typeof workItems.$inferSelect;

/** What a report is made from. Never sessions, and nothing that is hidden. */
export interface PeriodWork {
  /** Oldest first. An entry of several days belongs to its last day, as everywhere. */
  items: { item: WorkItemRow; project: string }[];
  summaries: { date: string; project: string; text: string }[];
  /** Changes when any of this work changes. */
  hash: string;
}

export async function loadPeriodWork(db: Reader, target: ReportTarget): Promise<PeriodWork> {
  const { start } = target;
  const end = periodEnd(target);
  const rows = await db
    .select({ item: workItems, project: projects.name })
    .from(workItems)
    .innerJoin(projects, eq(projects.id, workItems.projectId))
    .where(and(eq(projects.hidden, false), gte(workItems.lastDate, start), lte(workItems.firstDate, end)))
    .orderBy(asc(workItems.lastDate), asc(workItems.id));
  const items = rows.filter(({ item }) => !item.hidden && item.lastDate <= end);
  const hidden = rows.filter(({ item }) => item.hidden).map(({ item }) => item);

  const dayRows = await db
    .select({ date: days.date, projectId: days.projectId, project: projects.name, text: days.summaryMd })
    .from(days)
    .innerJoin(projects, eq(projects.id, days.projectId))
    .where(and(eq(projects.hidden, false), gte(days.date, start), lte(days.date, end), ne(days.summaryMd, '')))
    .orderBy(asc(days.date), asc(days.projectId));
  // The summary of a day can tell about an entry that was hidden later.
  const summaries = dayRows.filter(
    ({ date, projectId }) =>
      !hidden.some((i) => i.projectId === projectId && i.firstDate <= date && i.lastDate >= date),
  );

  // Without the names of projects: a new name is not new work.
  const source = [
    items.map(({ item }) => [item.id, item.title, item.type, item.problem, item.whatIDid, item.result, item.tech, item.skills]),
    summaries.map(({ date, projectId, text }) => [date, projectId, text]),
  ];
  return {
    items,
    summaries: summaries.map(({ date, project, text }) => ({ date, project, text })),
    hash: createHash('sha256').update(JSON.stringify(source)).digest('hex'),
  };
}

/** Tech in this work that no earlier entry has. Empty at the start of a log, when all of it is new. */
export async function findNewTech(db: Database, { items }: PeriodWork, start: string): Promise<string[]> {
  const earlier = await db
    .select({ tech: workItems.tech })
    .from(workItems)
    .innerJoin(projects, eq(projects.id, workItems.projectId))
    .where(and(eq(projects.hidden, false), eq(workItems.hidden, false), lt(workItems.lastDate, start)));
  if (earlier.length === 0) return [];
  const known = new Set(earlier.flatMap(({ tech }) => tech).map((name) => name.toLowerCase()));
  const names = new Map(items.flatMap(({ item }) => item.tech).map((name) => [name.toLowerCase(), name]));
  return [...names].filter(([key]) => !known.has(key)).map(([, name]) => name);
}
