/**
 * What the API sends and accepts, shared with the web app: `import type { … } from '@evdnt/server/types'`.
 *
 * Days are `YYYY-MM-DD` and months `YYYY-MM`, in the laptop's time zone. Instants are ISO text. An
 * entry that took several days belongs to its last day, in every list and count. Hidden entries and
 * projects are in no list and no count, except when a request asks for them with `hidden=true`.
 */

export type ItemType =
  | 'Feature'
  | 'Bug fix'
  | 'Performance'
  | 'Architecture'
  | 'Integration'
  | 'Refactor'
  | 'Other';

export interface ProjectRef {
  id: string;
  name: string;
  /** Position in the color palette. It stays the same when other projects are hidden. */
  color: number;
}

export interface WorkItem {
  id: string;
  project: ProjectRef;
  title: string;
  /** Normally an `ItemType`. */
  type: string;
  problem: string;
  whatIDid: string;
  result: string;
  interviewStory: string;
  interviewQuestion: string;
  resumeBullet: string;
  tech: string[];
  skills: string[];
  star: boolean;
  usedInInterview: boolean;
  hidden: boolean;
  /** Written from commit messages only. The interview story and question are then empty. */
  fromCommits: boolean;
  /** The AI tool whose sessions this entry was written from. Null when it came from commits alone, or is older than this field. */
  tool: ItemTool | null;
  /** Fields edited by hand, which evdnt never overwrites. */
  editedFields: string[];
  firstDate: string;
  lastDate: string;
  updatedAt: string;
}

/** A tool whose sessions evdnt reads. */
export type ItemTool = 'claude_code' | 'codex' | 'antigravity' | 'gemini_cli' | 'cursor';

export interface DayProject {
  project: ProjectRef;
  /** Empty when the AI has not written it. */
  summary: string;
  commits: number;
  /** Why this project day has no up-to-date text yet, or null. */
  unfinished: string | null;
}

export interface Day {
  date: string;
  projects: DayProject[];
  items: WorkItem[];
}

export interface MonthCount {
  month: string;
  items: number;
  /** Days with any work, also those without an entry. */
  activeDays: number;
}

/** `GET /api/days?month=&project=`: the Timeline. Without `month`, the last month with work. */
export interface DaysReply {
  /** Null when there is no work at all. */
  month: string | null;
  totals: { items: number; activeDays: number };
  /** The month strip: every active day, oldest first. `projects` has the project id of each entry. */
  strip: { date: string; items: number; stars: number; projects: string[] }[];
  /** Newest first. Without the entries in `fromCommits`, and without days that have nothing else. */
  days: Day[];
  /** Entries written from the commits of a whole month, so they belong to no exact day. Newest first. */
  fromCommits: WorkItem[];
  /** Every month with work, newest first. */
  months: MonthCount[];
  /** For the project filter. */
  projects: ProjectRef[];
  /** Numbers about the month, counted in code over every visible project. Null without a month. */
  numbers: MonthNumbers | null;
}

export interface MonthNumbers {
  /** The calendar month before, also when it had no work. */
  lastMonth: { month: string; items: number; projects: { id: string; items: number }[] };
  /**
   * Days in a row with work, up to the last day with work in this month. A weekend without work
   * does not end the row.
   */
  streak: number;
  /** Tech that no entry had before this month. */
  newTech: string[];
}

/** `GET /api/items?project=&tech=&skill=&star=&hidden=`, newest first. */
export interface ItemsReply {
  items: WorkItem[];
}

/** `PATCH /api/items/:id` */
export interface ItemPatch {
  title?: string;
  type?: ItemType;
  problem?: string;
  whatIDid?: string;
  result?: string;
  interviewStory?: string;
  interviewQuestion?: string;
  resumeBullet?: string;
  tech?: string[];
  skills?: string[];
  star?: boolean;
  usedInInterview?: boolean;
  hidden?: boolean;
  /** Moves the entry to another project, on the same day. */
  projectId?: string;
}

export interface Project extends ProjectRef {
  client: string | null;
  /** The git remote, or the folder path if there is none. */
  repoKey: string;
  hidden: boolean;
  totals: { items: number; activeDays: number };
  /** Every month with work, newest first. */
  months: MonthCount[];
  latest: { id: string; title: string; date: string } | null;
}

/** `GET /api/projects?hidden=` */
export interface ProjectsReply {
  /** The last month with work in the whole log. The bars of every project end here. */
  month: string | null;
  projects: Project[];
}

/** `PATCH /api/projects/:id` */
export interface ProjectPatch {
  name?: string;
  client?: string | null;
  hidden?: boolean;
}

export type ReportPeriod = 'week' | 'month' | 'year';

export interface ReportHighlight {
  itemId: string;
  project: ProjectRef;
  title: string;
  text: string;
  /** The last day of the entry, to open it on the Timeline. Null when the entry is gone. */
  date: string | null;
}

export interface Report {
  id: string;
  headline: string;
  highlights: ReportHighlight[];
  /** Can be empty, like `next`. */
  learned: string;
  /** A suggestion for the next period. */
  next: string;
  edited: boolean;
  /** When the text was written. */
  createdAt: string;
  /** The whole report, to copy. */
  markdown: string;
}

/**
 * `GET /api/reports?period=&date=`: the period that has this day in it. Without `date`, the current
 * period, or the last one with work if there is none yet. All numbers are counted now.
 */
export interface ReportReply {
  period: ReportPeriod;
  /** The first day. Weeks start on Sunday. */
  start: string;
  /** `December 2026`, `2026` or `Week of 20 December 2026` */
  name: string;
  /** `1 to 22 December`. The current period ends at its last day with work. */
  range: string;
  isCurrent: boolean;
  /** First days of the nearest periods with work, or null. */
  previous: string | null;
  after: string | null;
  items: number;
  projects: { project: ProjectRef; items: number }[];
  report: Report | null;
  /** Work was added or changed after the report was written. */
  isOutdated: boolean;
  writing: { state: 'idle' | 'running' } | { state: 'failed'; reason: string };
}

/** `POST /api/reports/:period/generate`. Replies at once with a `ReportReply`; ask again until it is ready. */
export interface GenerateRequest {
  /** Any day in the period. */
  date: string;
  /** Needed when the report was edited by hand. Without it, the reply is an `edited` error. */
  replaceEdits?: boolean;
}

/** `PATCH /api/reports/:id`. A highlight with an empty text is removed; one that is not named stays. */
export interface ReportPatch {
  headline?: string;
  highlights?: { itemId: string; text: string }[];
  learned?: string;
  next?: string;
}

/** `GET /api/stats` */
export interface StatsReply {
  totals: { items: number; activeDays: number; stars: number; firstDate: string | null };
  /** The heatmap: every active day, oldest first. `items` can be 0. */
  days: { date: string; items: number }[];
  /**
   * The weekdays with the most entries, 0 for Sunday; more than one if they are equal. Empty when
   * the log covers less than two weeks, because then it says nothing about habits.
   */
  busiestWeekdays: number[];
  byProject: { project: ProjectRef; items: number }[];
  byType: { name: string; items: number }[];
  /** The ten most used. */
  byTech: { name: string; items: number }[];
  /** Every year with work, newest first. */
  years: string[];
  /** One year, for Your year: the one asked for, or the newest with work. Null without work. */
  year: YearStats | null;
}

/** `GET /api/stats?year=2026`: the work of one year, by the last day of each entry. */
export interface YearStats {
  year: string;
  items: number;
  /** All twelve months, oldest first. `projects` has the project id of each entry, grouped by project. */
  months: { month: string; projects: string[] }[];
  byProject: { project: ProjectRef; items: number }[];
  byType: { name: string; items: number }[];
  /** The ten most used. */
  byTech: { name: string; items: number }[];
}

export type ScreenId = 'timeline' | 'projects' | 'interview' | 'bullets' | 'reports' | 'stats';

/** `GET /api/search?q=` */
export interface SearchReply {
  screens: { id: ScreenId; title: string }[];
  projects: ProjectRef[];
  items: { id: string; title: string; type: string; date: string; project: ProjectRef }[];
  reports: { id: string; title: string; period: ReportPeriod; periodStart: string }[];
}

/** `GET /api/status`: the line under the menu, on every screen. */
export interface StatusReply {
  lastRunAt: string | null;
  /** How many project days still wait for their text. */
  unfinishedDays: number;
  /** evdnt is running and still writes older days and months. */
  isAddingOlder: boolean;
  /** Another text whenever a day or an entry was added or changed. */
  revision: string;
  /** Every tool evdnt has sessions from, in a fixed order. */
  tools: ToolStatus[];
}

/** For the menu: whether a tool's sessions are all written, or why some wait. */
export interface ToolStatus {
  tool: ItemTool;
  /** How many project days of this tool wait for their text. */
  waitingDays: number;
  /** Why they wait, as the last run said it, such as a sign-in to do. Null when none wait. */
  reason: string | null;
}

export type ErrorCode =
  | 'bad_request'
  | 'forbidden'
  | 'not_found'
  | 'busy'
  /** The report has edits, and replacing them was not confirmed. */
  | 'edited'
  /** There is no main AI to write reports with. */
  | 'no_ai'
  | 'internal';

/** Every reply that is not 2xx. The message is a full sentence for the user. */
export interface ErrorReply {
  error: { code: ErrorCode; message: string };
}
