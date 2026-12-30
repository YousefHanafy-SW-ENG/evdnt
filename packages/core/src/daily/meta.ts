import { eq, like } from 'drizzle-orm';
import type { Database } from '../db/client';
import { meta } from '../db/schema';

export type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];
export type Reader = Database | Transaction;

export const metaKeys = {
  /** When the last complete run on this laptop started, for one session folder. */
  lastRun: (machine: string, folder: string) => `last_run_at:${machine}:${folder}`,
  /** How far back evdnt goes on this laptop, see `History`. */
  history: (machine: string) => `history:${machine}`,
  /** Set while a run writes older days and months, see `OlderWork`. */
  olderWork: (machine: string) => `older_work:${machine}`,
  /**
   * Hash of the work one part of a project day was written from. A part is the sessions of one AI
   * tool, or `commits` for a day with commits only. Logs from before parts have no `:part`.
   */
  saved: (date: string, projectId: string, part?: string) => dayKey('saved', date, projectId, part),
  /** Why one part of a project day has no up-to-date text yet. Older logs have no `:part`. */
  unfinished: (date: string, projectId: string, part?: string) => dayKey('unfinished', date, projectId, part),
  /** The summary one part of a project day was written with, see `days.summaryMd`. */
  partSummary: (date: string, projectId: string, part: string) => dayKey('part_summary', date, projectId, part),
  /** Which project a repo's folder belongs to, and the address the repo had there, as JSON. */
  repoFolder: (root: string) => `repo_folder:${root}`,
  /** The project that had this address before. */
  oldAddress: (repoKey: string) => `old_address:${repoKey}`,
  /** The text of a work item before the last day that was merged into it. */
  beforeMerge: (projectId: string, itemId: string) => `before_merge:${projectId}:${itemId}`,
};

function dayKey(kind: string, date: string, projectId: string, part?: string) {
  return part ? `${kind}:${date}:${projectId}:${part}` : `${kind}:${date}:${projectId}`;
}

/** The date, project and part in a `saved:`, `unfinished:` or `part_summary:` key. */
export function readDayKey(key: string): { date: string; projectId: string; part?: string } {
  const [, date = '', projectId = '', part] = key.split(':');
  return { date, projectId, part };
}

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
