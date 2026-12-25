import { stat } from 'node:fs/promises';
import { and, eq, gte, lte } from 'drizzle-orm';
import { summarizeCommits, type AiProvider, type CommitItem, type SummaryResult } from '../ai/index';
import { localDate } from '../capture/index';
import { connectDatabase, defaultDatabaseFile, type Database } from '../db/client';
import { workItems } from '../db/schema';
import type { Commit } from '../git/index';
import { commitKey } from './inputs';
import { savedMachineName } from './machine';
import { getMeta, metaKeys, setMeta, type Reader } from './meta';
import type { Project } from './projects';

/** How far back the log can start. */
export const HISTORY_DAYS = 365;

/** The days before evdnt was first used, which it covers once. The user chose how many. */
export interface History {
  /** The first and the last of these days. After the last one, `last_run_at` takes over. */
  from: string;
  to: string;
  /** Whether all of them were read. Days that still wait for their text have an `unfinished` mark. */
  isDone: boolean;
}

export async function getHistory(db: Reader, machine: string): Promise<History | undefined> {
  const value = await getMeta(db, metaKeys.history(machine));
  return value ? (JSON.parse(value) as History) : undefined;
}

export const setHistory = (db: Reader, machine: string, history: History) =>
  setMeta(db, metaKeys.history(machine), JSON.stringify(history));

/** Whether the user has answered how far back the log should go. Changes nothing. */
export async function isHistoryChosen(): Promise<boolean> {
  const machine = await savedMachineName();
  // Connecting would create the file.
  const isThere = await stat(defaultDatabaseFile()).then(() => true, () => false);
  if (!machine || !isThere) return false;
  const db = connectDatabase();
  try {
    const tables = await db.$client.execute("select name from sqlite_master where type = 'table' and name = 'meta'");
    return tables.rows.length > 0 && (await getHistory(db, machine)) !== undefined;
  } finally {
    db.$client.close();
  }
}

/** One project's commits of one month from days without sessions. */
export interface CommitMonth {
  project: Pick<Project, 'id' | 'name'>;
  /** `YYYY-MM` */
  month: string;
  /** Oldest first, each once. */
  commits: Commit[];
}

/** Groups commits by month. `isWanted` says whether a day has only its commits to go by. */
export function groupByMonth(commits: Commit[], isWanted: (date: string) => boolean): Map<string, Commit[]> {
  const months = new Map<string, Commit[]>();
  const seen = new Set<string>();
  for (const commit of commits.toSorted((a, b) => +a.committedAt - +b.committedAt)) {
    const date = localDate(commit.committedAt);
    if (!isWanted(date) || seen.has(commitKey(commit))) continue;
    seen.add(commitKey(commit));
    const month = date.slice(0, 7);
    months.set(month, [...(months.get(month) ?? []), commit]);
  }
  return months;
}

/** The AI part of one month. It also sees what the log has already, to not tell it twice. */
export async function writeMonth(
  db: Database,
  provider: AiProvider,
  { project, month, commits }: CommitMonth,
): Promise<SummaryResult<CommitItem[]>> {
  const logged = await db
    .select({ title: workItems.title, whatIDid: workItems.whatIDid })
    .from(workItems)
    .where(
      and(
        eq(workItems.projectId, project.id),
        gte(workItems.lastDate, `${month}-01`),
        lte(workItems.firstDate, `${month}-31`),
      ),
    );
  return summarizeCommits(provider, {
    project: project.name,
    commits: commits.map((c) => ({ date: localDate(c.committedAt), message: c.message })),
    logged,
  });
}
