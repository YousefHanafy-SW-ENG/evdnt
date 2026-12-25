import { and, eq, inArray } from 'drizzle-orm';
import type { ItemText } from '../ai/index';
import type { Database } from '../db/client';
import { commits, days, sessions, workItems } from '../db/schema';
import type { DayInput } from './inputs';
import { itemsBeforeDay, toColumns, toText, uneditedColumns, type Snapshot } from './items';
import { deleteMeta, getMeta, metaKeys, setMeta, type Transaction } from './meta';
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
 * Saves one project day in one transaction. Without text, only the sessions, commits and day are
 * saved, older text stays, and the day is marked unfinished for the given reason.
 */
export async function saveDay(
  db: Database,
  input: DayInput,
  outcome: { text: DayText } | { unfinished: string },
  machine: string,
): Promise<SavedItem[]> {
  const { project, date } = input;
  return db.transaction(async (tx) => {
    // Only another laptop on the same database can cause this.
    if ((await getMeta(tx, metaKeys.saved(date, project.id))) !== input.savedHash) {
      throw new Error('another laptop saved this day at the same time');
    }
    await saveSessions(tx, input, machine);
    await saveCommits(tx, input);
    await tx.insert(days).values({ date, projectId: project.id }).onConflictDoNothing();
    if ('unfinished' in outcome) {
      await setMeta(tx, metaKeys.unfinished(date, project.id), outcome.unfinished);
      return [];
    }
    const saved = await saveText(tx, input, outcome.text);
    await setMeta(tx, metaKeys.saved(date, project.id), input.hash);
    await deleteMeta(tx, metaKeys.unfinished(date, project.id));
    return saved;
  });
}

type Write = () => PromiseLike<unknown>;

/**
 * Starts all writes at once, so that an online database gets them in one request. Turso allows five
 * seconds for a whole transaction, which one request per row would not always make.
 */
const together = (writes: Write[]) => Promise.all(writes.map((write) => write()));

async function saveSessions(tx: Transaction, { captured, project, date }: DayInput, machine: string) {
  if (captured.length === 0) return;
  const ids = captured.map(({ session }) => session.externalId);
  const known = await tx.select().from(sessions).where(inArray(sessions.externalId, ids));
  const writes: Write[] = [];
  for (const { session, text } of captured) {
    const { source, externalId, account } = session;
    const existing = known.find((s) => s.source === source && s.externalId === externalId);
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
    writes.push(() =>
      existing
        ? tx.update(sessions).set(row).where(eq(sessions.id, existing.id))
        : tx.insert(sessions).values({ source, externalId, ...row }),
    );
  }
  await together(writes);
}

async function saveCommits(tx: Transaction, { newCommits, project }: DayInput) {
  if (newCommits.length === 0) return;
  await tx
    .insert(commits)
    .values(newCommits.map((commit) => ({ projectId: project.id, ...commit })))
    .onConflictDoNothing();
}

async function saveText(tx: Transaction, input: DayInput, text: DayText): Promise<SavedItem[]> {
  const { project, date } = input;
  const isDay = and(eq(days.date, date), eq(days.projectId, project.id));
  await tx.update(days).set({ summaryMd: text.summary }).where(isDay);
  const [day] = await tx.select().from(days).where(isDay);

  // Read again: the user may have edited or starred something while the AI was writing.
  const { replaced, kept, rewound } = await itemsBeforeDay(tx, project.id, date);
  const writes: Write[] = [];
  if (replaced.length > 0) {
    const ids = replaced.map((item) => item.id);
    writes.push(() => tx.delete(workItems).where(inArray(workItems.id, ids)));
  }
  for (const item of replaced) writes.push(() => deleteMeta(tx, metaKeys.beforeMerge(project.id, item.id)));

  const saved: SavedItem[] = [];
  const merged = new Set<number>();
  for (const item of kept) {
    const match = text.matches.find((m) => m.itemId === item.id);
    if (!match && !rewound.has(item.id)) continue;
    const snapshotKey = metaKeys.beforeMerge(project.id, item.id);
    if (!match) {
      const { firstDate, lastDate } = item;
      const columns = { ...uneditedColumns(item, toText(item)), firstDate, lastDate };
      writes.push(() => tx.update(workItems).set(columns).where(eq(workItems.id, item.id)));
      writes.push(() => deleteMeta(tx, snapshotKey));
      continue;
    }
    match.new.forEach((position) => merged.add(position));
    const { firstDate, lastDate } = item;
    const snapshot: Snapshot = { date, text: toText(item), firstDate, lastDate };
    writes.push(() => setMeta(tx, snapshotKey, JSON.stringify(snapshot)));
    const columns = uneditedColumns(item, match.combined);
    const dates = { firstDate: firstDate < date ? firstDate : date, lastDate: lastDate > date ? lastDate : date };
    writes.push(() => tx.update(workItems).set({ ...columns, ...dates }).where(eq(workItems.id, item.id)));
    const { title, type } = { ...item, ...columns };
    saved.push({ title, type, isUpdate: true });
  }

  for (const [position, item] of text.items.entries()) {
    if (merged.has(position)) continue;
    const place = { projectId: project.id, dayId: day!.id, firstDate: date, lastDate: date };
    writes.push(() => tx.insert(workItems).values({ ...toColumns(item), ...place }));
    saved.push({ title: item.title, type: item.type, isUpdate: false });
  }

  await together(writes);

  // Every session of this day moved to another project.
  if (input.sessions.length === 0 && input.commits.length === 0) {
    const [left] = await tx.select().from(workItems).where(eq(workItems.dayId, day!.id)).limit(1);
    if (!left) await tx.delete(days).where(isDay);
  }
  return saved;
}
