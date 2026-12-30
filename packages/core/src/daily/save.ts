import { and, eq, inArray } from 'drizzle-orm';
import type { CommitItem, ItemText } from '../ai/index';
import { localDate, TOOL_ORDER } from '../capture/index';
import type { Database } from '../db/client';
import { commits, days, sessions, workItems } from '../db/schema';
import type { CommitMonth } from './history';
import { savedHashOf, type DayInput, type DayPart } from './inputs';
import { isTouched, itemsBeforeDay, toColumns, toText, uneditedColumns, type Snapshot } from './items';
import { deleteMeta, listMeta, metaKeys, setMeta, type Transaction } from './meta';
import { parseParts } from './session-parts';

export interface DayText {
  summary: string;
  items: ItemText[];
  /** Items that continue an older one, by position in `items`. */
  matches: { itemId: string; new: number[]; combined: ItemText }[];
}

export interface SavedItem {
  title: string;
  type: string;
  /** An older entry that now also covers this day. */
  isUpdate: boolean;
}

/**
 * Saves one part of a project day in one transaction. Without text, only the sessions, commits and
 * day are saved, older text stays, and the part is marked unfinished for the given reason.
 */
export async function saveDay(
  db: Database,
  input: DayInput,
  outcome: { text: DayText } | { unfinished: string },
  machine: string,
): Promise<SavedItem[]> {
  const { project, date, part } = input;
  return db.transaction(async (tx) => {
    // The run lock prevents this, unless two evdnt folders share one database file.
    if ((await savedHashOf(tx, date, project.id, part)) !== input.savedHash) {
      throw new Error('another evdnt saved this day at the same time');
    }
    await saveSessions(tx, input, machine);
    await saveCommits(tx, input);
    await tx.insert(days).values({ date, projectId: project.id }).onConflictDoNothing();
    if ('unfinished' in outcome) {
      await setMeta(tx, metaKeys.unfinished(date, project.id, part), outcome.unfinished);
      return [];
    }
    const saved = await saveText(tx, input, outcome.text);
    await setMeta(tx, metaKeys.saved(date, project.id, part), input.hash);
    await deleteMeta(tx, metaKeys.unfinished(date, project.id, part));
    // A mark from before parts is answered by the first part that is written.
    await deleteMeta(tx, metaKeys.unfinished(date, project.id));
    return saved;
  });
}

/**
 * Saves the entries of one month of commits in one transaction. Saved commits are never sent to the
 * AI again. Each entry gets its dates from its own commits.
 */
export async function saveMonth(
  db: Database,
  { project, commits: list }: CommitMonth,
  items: CommitItem[],
): Promise<SavedItem[]> {
  return db.transaction(async (tx) => {
    await saveCommits(tx, { newCommits: list, project });
    for (const { text, commits: positions } of items) {
      const dates = positions.map((i) => localDate(list[i]!.committedAt)).sort();
      const [firstDate, lastDate] = [dates[0]!, dates.at(-1)!];
      await tx.insert(days).values({ date: lastDate, projectId: project.id }).onConflictDoNothing();
      const isDay = and(eq(days.date, lastDate), eq(days.projectId, project.id));
      const [day] = await tx.select().from(days).where(isDay);
      await tx.insert(workItems).values({
        ...toColumns(text),
        projectId: project.id,
        dayId: day!.id,
        firstDate,
        lastDate,
        fromCommits: true,
      });
    }
    return items.map(({ text }) => ({ title: text.title, type: text.type, isUpdate: false }));
  });
}

async function saveSessions(tx: Transaction, { captured, project, date }: DayInput, machine: string) {
  for (const { session, text } of captured) {
    const { source, externalId, account } = session;
    const isSession = and(eq(sessions.source, source), eq(sessions.externalId, externalId));
    const [existing] = await tx.select().from(sessions).where(isSession);
    const parts = parseParts(existing?.extractText);
    parts[date] = {
      projectId: project.id,
      startedAt: session.startedAt.getTime(),
      endedAt: session.endedAt.getTime(),
      promptCount: session.promptCount,
      text,
    };
    const all = Object.entries(parts).sort(([a], [b]) => a.localeCompare(b));
    const row = {
      projectId: all.at(-1)![1].projectId,
      account,
      machine,
      startedAt: new Date(Math.min(...all.map(([, p]) => p.startedAt))),
      endedAt: new Date(Math.max(...all.map(([, p]) => p.endedAt))),
      promptCount: all.reduce((sum, [, p]) => sum + p.promptCount, 0),
      extractText: JSON.stringify(Object.fromEntries(all)),
    };
    if (existing) await tx.update(sessions).set(row).where(isSession);
    else await tx.insert(sessions).values({ source, externalId, ...row });
  }
}

async function saveCommits(tx: Transaction, { newCommits, project }: Pick<DayInput, 'newCommits' | 'project'>) {
  if (newCommits.length === 0) return;
  await tx
    .insert(commits)
    .values(newCommits.map((commit) => ({ projectId: project.id, ...commit })))
    .onConflictDoNothing();
}

/** The tool saved on the entries of a part. */
export const toolOfPart = (part: DayPart) => (part === 'commits' ? null : part);

/** The day's summary is the summaries of its parts, one paragraph each, in the order of TOOL_ORDER. */
async function saveSummary(tx: Transaction, input: DayInput, summary: string) {
  const { project, date, part } = input;
  const key = metaKeys.partSummary(date, project.id, part);
  if (summary) await setMeta(tx, key, summary);
  else await deleteMeta(tx, key);
  const parts = await listMeta(tx, metaKeys.partSummary(date, project.id, ''));
  const order: string[] = [...TOOL_ORDER, 'commits'];
  const rank = (key: string) => {
    const index = order.indexOf(key.split(':')[3] ?? '');
    return index === -1 ? order.length : index;
  };
  const text = [...parts]
    .sort(([a], [b]) => rank(a) - rank(b))
    .map(([, value]) => value)
    .join('\n\n');
  const isDay = and(eq(days.date, date), eq(days.projectId, project.id));
  await tx.update(days).set({ summaryMd: text }).where(isDay);
}

async function saveText(tx: Transaction, input: DayInput, text: DayText): Promise<SavedItem[]> {
  const { project, date, part } = input;
  const isDay = and(eq(days.date, date), eq(days.projectId, project.id));
  await saveSummary(tx, input, text.summary);
  const [day] = await tx.select().from(days).where(isDay);

  // Read again: the user may have edited or starred something while the AI was writing.
  const { replaced, kept, rewound } = await itemsBeforeDay(tx, project.id, date, part);
  if (replaced.length > 0) {
    const ids = replaced.map((item) => item.id);
    await tx.delete(workItems).where(inArray(workItems.id, ids));
  }
  for (const item of replaced) await deleteMeta(tx, metaKeys.beforeMerge(project.id, item.id));

  const saved: SavedItem[] = [];
  const merged = new Set<number>();
  for (const item of kept) {
    // The user can star or edit an entry while the AI is writing.
    const isLocked = input.isBackfill && isTouched(item);
    const match = isLocked ? undefined : text.matches.find((m) => m.itemId === item.id);
    if (!match && !rewound.has(item.id)) continue;
    const snapshotKey = metaKeys.beforeMerge(project.id, item.id);
    if (!match && input.hasLost && isTouched(item)) {
      // Its work moved to another project, but the entry is the user's, so it stays as it is.
      await deleteMeta(tx, snapshotKey);
      continue;
    }
    if (!match) {
      const { firstDate, lastDate } = item;
      const columns = { ...uneditedColumns(item, toText(item)), firstDate, lastDate };
      await tx.update(workItems).set(columns).where(eq(workItems.id, item.id));
      await deleteMeta(tx, snapshotKey);
      continue;
    }
    match.new.forEach((position) => merged.add(position));
    const { firstDate, lastDate } = item;
    const snapshot: Snapshot = { date, text: toText(item), firstDate, lastDate };
    await setMeta(tx, snapshotKey, JSON.stringify(snapshot));
    const columns = uneditedColumns(item, match.combined);
    await tx
      .update(workItems)
      .set({
        ...columns,
        firstDate: firstDate < date ? firstDate : date,
        lastDate: lastDate > date ? lastDate : date,
      })
      .where(eq(workItems.id, item.id));
    const { title, type } = { ...item, ...columns };
    saved.push({ title, type, isUpdate: true });
  }

  for (const [position, item] of text.items.entries()) {
    if (merged.has(position)) continue;
    await tx.insert(workItems).values({
      ...toColumns(item),
      projectId: project.id,
      dayId: day!.id,
      firstDate: date,
      lastDate: date,
      tool: toolOfPart(part),
    });
    saved.push({ title: item.title, type: item.type, isUpdate: false });
  }

  // Every session of this day moved to another project.
  if (input.sessions.length === 0 && input.commits.length === 0) {
    const [left] = await tx.select().from(workItems).where(eq(workItems.dayId, day!.id)).limit(1);
    const summaries = await listMeta(tx, metaKeys.partSummary(date, project.id, ''));
    if (!left && summaries.size === 0) await tx.delete(days).where(isDay);
  }
  return saved;
}
