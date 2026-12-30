import { and, eq } from 'drizzle-orm';
import type { ItemText } from '../ai/index';
import type { Database } from '../db/client';
import { days, workItems } from '../db/schema';
import type { DayPart } from './inputs';
import { listMeta, metaKeys, type Transaction } from './meta';

export type WorkItem = typeof workItems.$inferSelect;

/** The columns the AI writes, and their names in its replies. */
const TEXT_FIELDS = {
  title: 'title',
  type: 'type',
  problem: 'problem',
  whatIDid: 'what_i_did',
  result: 'result',
  interviewStory: 'interview_story',
  interviewQuestion: 'interview_question',
  resumeBullet: 'resume_bullet',
  tech: 'tech',
  skills: 'skills',
} as const satisfies Partial<Record<keyof WorkItem, keyof ItemText>>;

type TextField = keyof typeof TEXT_FIELDS;
type TextColumns = Pick<WorkItem, TextField>;
type LooseText = Omit<ItemText, 'type'> & { type: string };

/** A work item before one day was merged into it. */
export interface Snapshot {
  /** The day that was merged. */
  date: string;
  text: LooseText;
  firstDate: string;
  lastDate: string;
}

export function toText(item: WorkItem): LooseText {
  const entries = Object.entries(TEXT_FIELDS).map(([column, name]) => [name, item[column as TextField]]);
  return Object.fromEntries(entries) as LooseText;
}

export function toColumns(text: LooseText): TextColumns {
  const entries = Object.entries(TEXT_FIELDS).map(([column, name]) => [column, text[name]]);
  return Object.fromEntries(entries) as TextColumns;
}

/** The new text, without the fields the user edited by hand. */
export function uneditedColumns(item: WorkItem, text: LooseText): Partial<TextColumns> {
  const isEdited = (column: string, name: string) =>
    item.editedFields.includes(column) || item.editedFields.includes(name);
  const columns = Object.entries(toColumns(text)).filter(
    ([column]) => !isEdited(column, TEXT_FIELDS[column as TextField]),
  );
  return Object.fromEntries(columns);
}

export interface ItemsBeforeDay {
  /** Written for this day only and untouched by the user, so a new summary replaces them. */
  replaced: WorkItem[];
  /** All others, as they were before this day was merged into them. */
  kept: WorkItem[];
  /** Ids in `kept` that differ from the database because this day was taken out. */
  rewound: Set<string>;
}

/** The user did something with it, so it is never replaced. */
export const isTouched = (item: WorkItem) =>
  item.star || item.usedInInterview || item.hidden || item.editedFields.length > 0;

/**
 * The project's work items of one part as if the given day had not been summarized yet. A part only
 * sees the entries of its own tool, so one tool's text never reaches another tool's AI. The
 * `commits` part sees the entries without a tool.
 */
export async function itemsBeforeDay(
  db: Database | Transaction,
  projectId: string,
  date: string,
  part: DayPart,
): Promise<ItemsBeforeDay> {
  const tool = part === 'commits' ? null : part;
  const all = await db.select().from(workItems).where(eq(workItems.projectId, projectId));
  const rows = all.filter((row) => (row.tool ?? null) === tool);
  const [day] = await db
    .select({ id: days.id })
    .from(days)
    .where(and(eq(days.projectId, projectId), eq(days.date, date)));
  const snapshots = await listMeta(db, metaKeys.beforeMerge(projectId, ''));

  const result: ItemsBeforeDay = { replaced: [], kept: [], rewound: new Set() };
  for (const row of rows) {
    const value = snapshots.get(metaKeys.beforeMerge(projectId, row.id));
    const snapshot = value ? (JSON.parse(value) as Snapshot) : undefined;
    let item = row;
    if (snapshot?.date === date) {
      const { text, firstDate, lastDate } = snapshot;
      item = { ...row, ...uneditedColumns(row, text), firstDate, lastDate };
      result.rewound.add(row.id);
    }
    const isOfThisDay =
      item.dayId === day?.id && item.firstDate === date && item.lastDate === date;
    (isOfThisDay && !isTouched(item) ? result.replaced : result.kept).push(item);
  }
  return result;
}
