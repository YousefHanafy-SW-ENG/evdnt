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
  /** Fields edited by hand, which evdnt never overwrites. */
  editedFields: string[];
  firstDate: string;
  lastDate: string;
  /**
   * Commits in the project from the first to the last day. evdnt does not know which commit belongs
   * to which entry, so entries of one project and day share them: never add these up.
   */
  commits: number;
  updatedAt: string;
}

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
  /** The month strip: every active day, oldest first. */
  strip: { date: string; items: number; stars: number }[];
  /** Newest first. */
  days: Day[];
  /** Every month with work, newest first. */
  months: MonthCount[];
  /** For the project filter. */
  projects: ProjectRef[];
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
}

export interface Project extends ProjectRef {
  client: string | null;
  /** The git remote, or the folder path if there is none. */
  repoKey: string;
  hidden: boolean;
  totals: { items: number; activeDays: number };
  /**
   * Entries in `ProjectsReply.month`, in total and per calendar week (from Sunday), up to the last
   * week in which any project has work.
   */
  thisMonth: { items: number; weeks: number[] };
  /** Every month with work, newest first. */
  months: MonthCount[];
  latest: { id: string; title: string; date: string } | null;
}

/** `GET /api/projects?hidden=` */
export interface ProjectsReply {
  /** The last month with work in the whole log. */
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

export interface Report {
  id: string;
  period: ReportPeriod;
  periodStart: string;
  /** The last day of the period, included. */
  periodEnd: string;
  bodyMd: string;
  edited: boolean;
  createdAt: string;
  /** Entries in the period, counted now. */
  items: number;
  projects: { project: ProjectRef; items: number }[];
  /** The star stories of the period, newest first. */
  highlights: { id: string; title: string; result: string; project: ProjectRef }[];
}

/** `GET /api/reports?period=`, newest first. */
export interface ReportsReply {
  reports: Report[];
}

/** `PATCH /api/reports/:id` */
export interface ReportPatch {
  bodyMd: string;
}

/** `GET /api/stats` */
export interface StatsReply {
  totals: { items: number; activeDays: number; stars: number; firstDate: string | null };
  /** The heatmap: every active day, oldest first. `items` can be 0. */
  days: { date: string; items: number }[];
  /** The weekday with the most entries, 0 for Sunday. */
  busiestWeekday: number | null;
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
}

/** `POST /api/login`. Replies `{ ok: true }` and sets the session cookie. */
export interface LoginRequest {
  password: string;
}

export type ErrorCode =
  | 'bad_request'
  | 'not_logged_in'
  | 'wrong_password'
  | 'too_many_tries'
  | 'forbidden'
  | 'not_found'
  | 'busy'
  | 'internal';

/** Every reply that is not 2xx. The message is a full sentence for the user. */
export interface ErrorReply {
  error: { code: ErrorCode; message: string; /** Only for `wrong_password`. */ triesLeft?: number };
}
