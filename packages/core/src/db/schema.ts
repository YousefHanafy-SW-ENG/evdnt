import { integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { newId } from './id';

// Instants are stored as UTC milliseconds. Calendar days are `YYYY-MM-DD` text in the laptop's
// local time zone. Text the AI has not written (stats-only entries) is an empty string.
const id = () => text('id').primaryKey().$defaultFn(newId);
const instant = (name: string) => integer(name, { mode: 'timestamp_ms' });
const createdAt = () =>
  instant('created_at')
    .notNull()
    .$defaultFn(() => new Date());
const flag = (name: string) => integer(name, { mode: 'boolean' }).notNull().default(false);
const prose = (name: string) => text(name).notNull().default('');
const stringList = (name: string) =>
  text(name, { mode: 'json' }).$type<string[]>().notNull().default([]);

export const projects = sqliteTable(
  'projects',
  {
    id: id(),
    name: text('name').notNull(),
    /** The git remote, or the folder path if there is none. */
    repoKey: text('repo_key').notNull(),
    client: text('client'),
    hidden: flag('hidden'),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('projects_repo_key_unique').on(t.repoKey)],
);

const projectId = () =>
  text('project_id')
    .notNull()
    .references(() => projects.id);

/** Raw data: never edited by hand. */
export const sessions = sqliteTable(
  'sessions',
  {
    id: id(),
    projectId: projectId(),
    source: text('source', {
      enum: ['claude_code', 'codex', 'antigravity', 'gemini_cli', 'cursor'],
    }).notNull(),
    /** The session id given by the AI tool. */
    externalId: text('external_id').notNull(),
    /** Label of the session folder, such as `personal` or `work`. */
    account: text('account').notNull(),
    machine: text('machine').notNull(),
    startedAt: instant('started_at').notNull(),
    endedAt: instant('ended_at').notNull(),
    promptCount: integer('prompt_count').notNull(),
    /**
     * JSON with one part per day, see `daily/session-parts.ts`. Already redacted; never store the
     * original text.
     */
    extractText: text('extract_text').notNull(),
  },
  (t) => [uniqueIndex('sessions_source_external_id_unique').on(t.source, t.externalId)],
);

/** Raw data: never edited by hand. */
export const commits = sqliteTable(
  'commits',
  {
    id: id(),
    projectId: projectId(),
    sha: text('sha').notNull(),
    committedAt: instant('committed_at').notNull(),
    message: text('message').notNull(),
    filesChanged: integer('files_changed').notNull(),
    insertions: integer('insertions').notNull(),
    deletions: integer('deletions').notNull(),
  },
  (t) => [uniqueIndex('commits_project_id_sha_unique').on(t.projectId, t.sha)],
);

export const days = sqliteTable(
  'days',
  {
    id: id(),
    date: text('date').notNull(),
    projectId: projectId(),
    summaryMd: prose('summary_md'),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('days_date_project_id_unique').on(t.date, t.projectId)],
);

export const workItems = sqliteTable('work_items', {
  id: id(),
  projectId: projectId(),
  dayId: text('day_id')
    .notNull()
    .references(() => days.id),
  title: text('title').notNull(),
  type: text('type').notNull(),
  problem: prose('problem'),
  whatIDid: prose('what_i_did'),
  result: prose('result'),
  interviewStory: prose('interview_story'),
  interviewQuestion: prose('interview_question'),
  resumeBullet: prose('resume_bullet'),
  tech: stringList('tech'),
  skills: stringList('skills'),
  star: flag('star'),
  usedInInterview: flag('used_in_interview'),
  hidden: flag('hidden'),
  /** Written from commit messages only, because the sessions of that time are gone. */
  fromCommits: flag('from_commits'),
  /**
   * The AI tool whose sessions this entry was written from, by that tool's own AI. Empty for
   * entries written from commits alone, and for older entries whose tool is not known.
   */
  tool: text('tool', { enum: ['claude_code', 'codex', 'antigravity', 'gemini_cli', 'cursor'] }),
  /** Fields edited by hand, which evdnt must never overwrite. */
  editedFields: stringList('edited_fields'),
  firstDate: text('first_date').notNull(),
  lastDate: text('last_date').notNull(),
  updatedAt: instant('updated_at')
    .notNull()
    .$defaultFn(() => new Date())
    .$onUpdateFn(() => new Date()),
});

/** One entry that a report names, with the sentence about it. */
export interface SavedHighlight {
  itemId: string;
  projectId: string;
  /** For when the entry is gone, because evdnt wrote its day again. */
  title: string;
  text: string;
}

export const reports = sqliteTable(
  'reports',
  {
    id: id(),
    period: text('period', { enum: ['week', 'month', 'year'] }).notNull(),
    /** First day of the period. */
    periodStart: text('period_start').notNull(),
    /** The text, in parts. The markdown is made from them, see `reports/markdown.ts`. */
    headline: prose('headline'),
    highlights: text('highlights', { mode: 'json' }).$type<SavedHighlight[]>().notNull().default([]),
    learned: prose('learned'),
    next: prose('next'),
    /** Hash of the work it was written from, to notice new work. */
    sourceHash: prose('source_hash'),
    /** Edited by hand, so regenerating needs confirmation. */
    edited: flag('edited'),
    /** The period is over and evdnt has written the last version, so no run looks at it again. */
    settled: flag('settled'),
    /** When the text was written, so regenerating changes it. */
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('reports_period_period_start_unique').on(t.period, t.periodStart)],
);

export const meta = sqliteTable('meta', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});
