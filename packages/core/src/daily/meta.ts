import { eq, like } from 'drizzle-orm';
import type { Database } from '../db/client';
import { meta } from '../db/schema';

export type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];
type Reader = Database | Transaction;

export const metaKeys = {
  /** When the last complete run on this laptop started, for one session folder. */
  lastRun: (machine: string, folder: string) => `last_run_at:${machine}:${folder}`,
  /** Hash of the work a finished project day was written from. */
  saved: (date: string, projectId: string) => `saved:${date}:${projectId}`,
  /** Why a project day has no up-to-date text yet. */
  unfinished: (date: string, projectId: string) => `unfinished:${date}:${projectId}`,
  /** The dashboard asked for a report that only the laptop can write, see `reports/request.ts`. */
  reportRequest: (period: string, start: string) => `report_request:${period}:${start}`,
  /** The address of the online page that uses this database, written by its server. */
  pageUrl: 'page_url',
  /** The laptop's time zone, so that the online page has the same days. */
  timeZone: 'time_zone',
  /** `evdnt online` is copying a log into this database and has not checked it yet. */
  copying: 'copying',
  /** The text of a work item before the last day that was merged into it. */
  beforeMerge: (projectId: string, itemId: string) => `before_merge:${projectId}:${itemId}`,
};

export async function getMeta(db: Reader, key: string): Promise<string | undefined> {
  const [row] = await db.select().from(meta).where(eq(meta.key, key));
  return row?.value;
}

/** Every key that starts with `prefix`, with its value. */
export async function listMeta(db: Reader, prefix: string): Promise<Map<string, string>> {
  const rows = await db.select().from(meta).where(like(meta.key, `${prefix}%`));
  return new Map(rows.filter((r) => r.key.startsWith(prefix)).map((r) => [r.key, r.value]));
}

export async function setMeta(db: Reader, key: string, value: string): Promise<void> {
  await db.insert(meta).values({ key, value }).onConflictDoUpdate({ target: meta.key, set: { value } });
}

export async function deleteMeta(db: Reader, key: string): Promise<void> {
  await db.delete(meta).where(eq(meta.key, key));
}
