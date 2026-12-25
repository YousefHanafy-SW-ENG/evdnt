import {
  commits,
  dayWindow,
  days,
  listMeta,
  localDate,
  projects,
  reports,
  workItems,
  type Database,
} from '@evdnt/core';
import { and, asc, desc, eq, gte, lt, lte, or, sql, type SQL } from 'drizzle-orm';
import { notFound } from './errors';
import type {
  Day,
  DaysReply,
  ItemsReply,
  MonthCount,
  Project,
  ProjectRef,
  ProjectsReply,
  Report,
  ReportPeriod,
  ReportsReply,
  ScreenId,
  SearchReply,
  StatsReply,
  StatusReply,
  WorkItem,
} from './types';

type ProjectRow = typeof projects.$inferSelect;
type ItemRow = typeof workItems.$inferSelect;
type ReportRow = typeof reports.$inferSelect;

const isListed = and(eq(workItems.hidden, false), eq(projects.hidden, false))!;
const monthOf = (date: string) => date.slice(0, 7);
const newestFirst = [desc(workItems.lastDate), desc(workItems.id)];

export async function getStatus(db: Database): Promise<StatusReply> {
  const { visible } = await loadProjects(db);
  const runs = [...(await listMeta(db, 'last_run_at:')).values()].sort();
  const unfinished = await loadUnfinished(db);
  return {
    lastRunAt: runs.at(-1) ?? null,
    unfinishedDays: [...unfinished.values()].filter(({ projectId }) => visible.has(projectId)).length,
  };
}

export async function getDays(
  db: Database,
  { month, project }: { month?: string; project?: string },
): Promise<DaysReply> {
  const { visible } = await loadProjects(db);
  const activity = countDays(await loadWork(db), project);
  const months = countMonths(activity);
  const shown = month ?? months[0]?.month ?? null;
  const strip = [...activity]
    .filter(([date]) => monthOf(date) === shown)
    .map(([date, { items, stars }]) => ({ date, items, stars }))
    .sort((a, b) => a.date.localeCompare(b.date));
  return {
    month: shown,
    totals: { items: sum(strip.map((d) => d.items)), activeDays: strip.length },
    strip,
    days: shown ? await loadDays(db, `${shown}-01`, `${shown}-31`, project) : [],
    months,
    projects: [...visible.values()],
  };
}

export async function getDay(db: Database, date: string): Promise<Day> {
  const [day] = await loadDays(db, date, date);
  if (!day) throw notFound(`Work on ${date}`);
  return day;
}

export async function getItems(
  db: Database,
  filter: { project?: string; tech?: string; skill?: string; star?: boolean; hidden: boolean },
): Promise<ItemsReply> {
  const { project, star, hidden } = filter;
  const rows = await loadItems(
    db,
    and(
      eq(projects.hidden, false),
      eq(workItems.hidden, hidden),
      project ? eq(workItems.projectId, project) : undefined,
      star === undefined ? undefined : eq(workItems.star, star),
    ),
  );
  const has = (list: string[], name: string | undefined) =>
    !name || list.some((entry) => entry.toLowerCase() === name.toLowerCase());
  return { items: rows.filter((i) => has(i.tech, filter.tech) && has(i.skills, filter.skill)) };
}

/** Also finds a hidden entry, so that it can be looked at and unhidden. */
export async function getItem(db: Database, id: string): Promise<WorkItem> {
  const [item] = await loadItems(db, eq(workItems.id, id));
  if (!item) throw notFound('This entry');
  return item;
}

export async function getProjects(db: Database, hidden: boolean): Promise<ProjectsReply> {
  const { rows, all } = await loadProjects(db);
  const visibleWork = await loadWork(db);
  const work = hidden ? await loadWork(db, true) : visibleWork;
  const lastDate = [...countDays(visibleWork).keys()].sort().at(-1);
  const month = lastDate ? monthOf(lastDate) : null;
  const list = rows.filter((p) => p.hidden === hidden).map((row): Project => {
    const activity = countDays(work, row.id);
    const months = countMonths(activity);
    const weeks = Array<number>(lastDate ? weekOfMonth(lastDate) + 1 : 0).fill(0);
    for (const [date, { items }] of activity) {
      // A hidden project can have later work than the listed ones.
      const week = weekOfMonth(date);
      if (monthOf(date) === month) weeks[week] = (weeks[week] ?? 0) + items;
    }
    for (let i = 0; i < weeks.length; i++) weeks[i] ??= 0;
    const latest = work.items.find((i) => i.projectId === row.id);
    return {
      ...all.get(row.id)!,
      client: row.client,
      repoKey: row.repoKey,
      hidden: row.hidden,
      totals: { items: sum(months.map((m) => m.items)), activeDays: activity.size },
      thisMonth: { items: sum(weeks), weeks },
      months,
      latest: latest ? { id: latest.id, title: latest.title, date: latest.date } : null,
    };
  });
  // The one worked on last comes first.
  list.sort((a, b) => (b.latest?.date ?? '').localeCompare(a.latest?.date ?? '') || a.color - b.color);
  return { month, projects: list };
}

export async function getProject(db: Database, id: string): Promise<Project> {
  const [row] = await db.select().from(projects).where(eq(projects.id, id));
  const { projects: list } = await getProjects(db, row?.hidden ?? false);
  const project = list.find((p) => p.id === id);
  if (!project) throw notFound('This project');
  return project;
}

export async function getReports(db: Database, period?: ReportPeriod): Promise<ReportsReply> {
  const rows = await db
    .select()
    .from(reports)
    .where(period ? eq(reports.period, period) : undefined)
    .orderBy(desc(reports.periodStart), asc(reports.period));
  return { reports: await withContents(db, rows) };
}

export async function getReport(db: Database, id: string): Promise<Report> {
  const [report] = await withContents(db, await db.select().from(reports).where(eq(reports.id, id)));
  if (!report) throw notFound('This report');
  return report;
}

export async function getStats(db: Database): Promise<StatsReply> {
  const { visible } = await loadProjects(db);
  const activity = [...countDays(await loadWork(db))].sort(([a], [b]) => a.localeCompare(b));
  const rows = await db
    .select({ projectId: workItems.projectId, type: workItems.type, tech: workItems.tech })
    .from(workItems)
    .innerJoin(projects, eq(projects.id, workItems.projectId))
    .where(isListed);

  const weekdays = Array<number>(7).fill(0);
  for (const [date, { items }] of activity) weekdays[dayWindow(date).start.getDay()]! += items;
  const most = Math.max(...weekdays);
  return {
    totals: {
      items: rows.length,
      activeDays: activity.length,
      stars: sum(activity.map(([, d]) => d.stars)),
      firstDate: activity[0]?.[0] ?? null,
    },
    days: activity.map(([date, { items }]) => ({ date, items })),
    busiestWeekday: most > 0 ? weekdays.indexOf(most) : null,
    byProject: countProjects(rows, visible),
    byType: countNames(rows.map((r) => [r.type])),
    byTech: countNames(rows.map((r) => r.tech)).slice(0, 10),
  };
}

const SCREENS: { id: ScreenId; title: string }[] = [
  { id: 'timeline', title: 'Timeline' },
  { id: 'projects', title: 'Projects' },
  { id: 'interview', title: 'Interview prep' },
  { id: 'bullets', title: 'Resume bullets' },
  { id: 'reports', title: 'Reports' },
  { id: 'stats', title: 'Stats' },
];
const MAX_RESULTS = 20;
const MAX_WORDS = 10;

/** Finds what contains every word of the search, in any field. */
export async function search(db: Database, q: string): Promise<SearchReply> {
  const words = q.toLowerCase().split(/\s+/).slice(0, MAX_WORDS);
  const matches = (...texts: (string | null)[]) => {
    const all = texts.join('\n').toLowerCase();
    return words.every((word) => all.includes(word));
  };
  const { rows, visible } = await loadProjects(db);

  const fields = [
    workItems.title,
    workItems.type,
    workItems.problem,
    workItems.whatIDid,
    workItems.result,
    workItems.interviewStory,
    workItems.interviewQuestion,
    workItems.resumeBullet,
    workItems.tech,
    workItems.skills,
    projects.name,
  ];
  const contains = (word: string) => {
    const pattern = `%${word.replace(/[\\%_]/g, '\\$&')}%`;
    return or(...fields.map((field) => sql`${field} like ${pattern} escape '\\'`));
  };
  const hits = await db
    .select({
      id: workItems.id,
      title: workItems.title,
      type: workItems.type,
      date: workItems.lastDate,
      projectId: workItems.projectId,
    })
    .from(workItems)
    .innerJoin(projects, eq(projects.id, workItems.projectId))
    .where(and(isListed, ...words.map(contains)))
    .orderBy(...newestFirst);
  // A match in the title is most likely the one that is meant.
  const items = [...hits.filter((i) => matches(i.title)), ...hits.filter((i) => !matches(i.title))];

  const allReports = await db.select().from(reports).orderBy(desc(reports.periodStart));
  return {
    screens: SCREENS.filter((s) => matches(s.title)),
    projects: rows
      .filter((p) => !p.hidden && matches(p.name, p.client, p.repoKey))
      .map((p) => visible.get(p.id)!),
    items: items
      .slice(0, MAX_RESULTS)
      .map(({ projectId, ...item }) => ({ ...item, project: visible.get(projectId)! })),
    reports: allReports
      .map(({ id, period, periodStart, bodyMd }) => {
        return { id, title: reportTitle(period, periodStart), period, periodStart, bodyMd };
      })
      .filter((r) => matches(r.title, r.bodyMd))
      .slice(0, MAX_RESULTS)
      .map(({ bodyMd: _, ...report }) => report),
  };
}

// Loading and counting

interface Projects {
  rows: ProjectRow[];
  all: Map<string, ProjectRef>;
  visible: Map<string, ProjectRef>;
}

async function loadProjects(db: Database): Promise<Projects> {
  const rows = await db.select().from(projects).orderBy(asc(projects.createdAt), asc(projects.id));
  const all = new Map(rows.map(({ id, name }, color) => [id, { id, name, color }]));
  const visible = new Map(rows.filter((p) => !p.hidden).map((p) => [p.id, all.get(p.id)!]));
  return { rows, all, visible };
}

interface Work {
  days: { date: string; projectId: string }[];
  /** Newest first. */
  items: { id: string; title: string; date: string; star: boolean; projectId: string }[];
}

/** The days and entries of all projects that are listed, or of all hidden ones. */
async function loadWork(db: Database, hiddenProjects = false): Promise<Work> {
  const ofProjects = eq(projects.hidden, hiddenProjects);
  const dayRows = await db
    .select({ date: days.date, projectId: days.projectId })
    .from(days)
    .innerJoin(projects, eq(projects.id, days.projectId))
    .where(ofProjects);
  const items = await db
    .select({
      id: workItems.id,
      title: workItems.title,
      date: workItems.lastDate,
      star: workItems.star,
      projectId: workItems.projectId,
    })
    .from(workItems)
    .innerJoin(projects, eq(projects.id, workItems.projectId))
    .where(and(ofProjects, eq(workItems.hidden, false)))
    .orderBy(...newestFirst);
  return { days: dayRows, items };
}

type Activity = Map<string, { items: number; stars: number }>;

/** Every day with work and its number of entries. An entry counts on its last day. */
function countDays(work: Work, projectId?: string): Activity {
  const isWanted = (row: { projectId: string }) => !projectId || row.projectId === projectId;
  const activity: Activity = new Map(
    work.days.filter(isWanted).map(({ date }) => [date, { items: 0, stars: 0 }]),
  );
  for (const { date, star } of work.items.filter(isWanted)) {
    const day = activity.get(date) ?? { items: 0, stars: 0 };
    activity.set(date, { items: day.items + 1, stars: day.stars + (star ? 1 : 0) });
  }
  return activity;
}

function countMonths(activity: Activity): MonthCount[] {
  const months = new Map<string, MonthCount>();
  for (const [date, { items }] of activity) {
    const month = monthOf(date);
    const count = months.get(month) ?? { month, items: 0, activeDays: 0 };
    months.set(month, { month, items: count.items + items, activeDays: count.activeDays + 1 });
  }
  return [...months.values()].sort((a, b) => b.month.localeCompare(a.month));
}

/** The days from `first` to `last`, both included, newest first. */
async function loadDays(db: Database, first: string, last: string, projectId?: string): Promise<Day[]> {
  const { all } = await loadProjects(db);
  const rows = await db
    .select({ date: days.date, projectId: days.projectId, summary: days.summaryMd })
    .from(days)
    .innerJoin(projects, eq(projects.id, days.projectId))
    .where(
      and(
        eq(projects.hidden, false),
        gte(days.date, first),
        lte(days.date, last),
        projectId ? eq(days.projectId, projectId) : undefined,
      ),
    );
  const items = await loadItems(
    db,
    and(
      isListed,
      gte(workItems.lastDate, first),
      lte(workItems.lastDate, last),
      projectId ? eq(workItems.projectId, projectId) : undefined,
    ),
  );
  const unfinished = await loadUnfinished(db);
  const commitsOf = await loadCommits(db, first, last);

  const found = new Map<string, Day>();
  const day = (date: string) => {
    const entry = found.get(date) ?? { date, projects: [], items: [] };
    found.set(date, entry);
    return entry;
  };
  for (const { date, projectId: id, summary } of rows) {
    day(date).projects.push({
      project: all.get(id)!,
      summary,
      commits: commitsOf(id, date, date),
      unfinished: unfinished.get(`${date}:${id}`)?.reason ?? null,
    });
  }
  for (const item of items) day(item.lastDate).items.push(item);
  for (const entry of found.values()) entry.projects.sort((a, b) => a.project.color - b.project.color);
  return [...found.values()].sort((a, b) => b.date.localeCompare(a.date));
}

/** Newest first. `where` can use the columns of the entry and of its project. */
async function loadItems(db: Database, where: SQL | undefined): Promise<WorkItem[]> {
  const { all } = await loadProjects(db);
  const rows = await db
    .select({ item: workItems })
    .from(workItems)
    .innerJoin(projects, eq(projects.id, workItems.projectId))
    .where(where)
    .orderBy(...newestFirst);
  if (rows.length === 0) return [];
  const first = rows.reduce((min, { item }) => (item.firstDate < min ? item.firstDate : min), '9999');
  const commitsOf = await loadCommits(db, first, rows[0]!.item.lastDate);
  return rows.map(({ item }) => toItem(item, all, commitsOf));
}

type CommitCount = (projectId: string, first: string, last: string) => number;

function toItem(row: ItemRow, all: Map<string, ProjectRef>, commitsOf: CommitCount): WorkItem {
  const { projectId, dayId: _, updatedAt, ...item } = row;
  return {
    ...item,
    project: all.get(projectId)!,
    commits: commitsOf(projectId, row.firstDate, row.lastDate),
    updatedAt: updatedAt.toISOString(),
  };
}

async function loadCommits(db: Database, first: string, last: string): Promise<CommitCount> {
  const rows = await db
    .select({ projectId: commits.projectId, at: commits.committedAt })
    .from(commits)
    .where(
      and(gte(commits.committedAt, dayWindow(first).start), lt(commits.committedAt, dayWindow(last).end)),
    );
  const byProject = new Map<string, Map<string, number>>();
  for (const { projectId, at } of rows) {
    const dates = byProject.get(projectId) ?? new Map<string, number>();
    const date = localDate(at);
    byProject.set(projectId, dates.set(date, (dates.get(date) ?? 0) + 1));
  }
  return (projectId, from, to) =>
    sum([...(byProject.get(projectId) ?? [])].filter(([d]) => d >= from && d <= to).map(([, n]) => n));
}

/** By `date:projectId`. */
async function loadUnfinished(db: Database) {
  const marks = await listMeta(db, 'unfinished:');
  return new Map(
    [...marks].map(([key, reason]) => {
      const [, date = '', projectId = ''] = key.split(':');
      return [`${date}:${projectId}`, { projectId, reason }];
    }),
  );
}

async function withContents(db: Database, rows: ReportRow[]): Promise<Report[]> {
  if (rows.length === 0) return [];
  const { visible } = await loadProjects(db);
  const items = await db
    .select({
      id: workItems.id,
      title: workItems.title,
      result: workItems.result,
      star: workItems.star,
      date: workItems.lastDate,
      projectId: workItems.projectId,
    })
    .from(workItems)
    .innerJoin(projects, eq(projects.id, workItems.projectId))
    .where(isListed)
    .orderBy(...newestFirst);
  return rows.map(({ createdAt, ...report }) => {
    const end = periodEnd(report.period, report.periodStart);
    const inside = items.filter((i) => i.date >= report.periodStart && i.date <= end);
    return {
      ...report,
      periodEnd: end,
      createdAt: createdAt.toISOString(),
      items: inside.length,
      projects: countProjects(inside, visible),
      highlights: inside
        .filter((i) => i.star)
        .map(({ id, title, result, projectId }) => ({ id, title, result, project: visible.get(projectId)! })),
    };
  });
}

function periodEnd(period: ReportPeriod, start: string): string {
  const [year, month, day] = start.split('-').map(Number) as [number, number, number];
  if (period === 'week') return localDate(new Date(year, month - 1, day + 6));
  return localDate(period === 'month' ? new Date(year, month, 0) : new Date(year, 11, 31));
}

function reportTitle(period: ReportPeriod, start: string): string {
  const { start: date } = dayWindow(start);
  const month = date.toLocaleDateString('en', { month: 'long' });
  if (period === 'year') return `${date.getFullYear()} report`;
  if (period === 'month') return `${month} ${date.getFullYear()} report`;
  return `Week of ${date.getDate()} ${month} ${date.getFullYear()} report`;
}

/** 0 for the week with the first day of the month. Weeks start on Sunday. */
function weekOfMonth(date: string): number {
  const firstWeekday = dayWindow(`${monthOf(date)}-01`).start.getDay();
  return Math.floor((Number(date.slice(8)) - 1 + firstWeekday) / 7);
}

const sum = (numbers: number[]) => numbers.reduce((total, n) => total + n, 0);

function countProjects(rows: { projectId: string }[], all: Map<string, ProjectRef>) {
  const counts = new Map<string, number>();
  for (const { projectId } of rows) counts.set(projectId, (counts.get(projectId) ?? 0) + 1);
  return [...counts]
    .map(([id, items]) => ({ project: all.get(id)!, items }))
    .sort((a, b) => b.items - a.items || a.project.color - b.project.color);
}

/** How many entries have each name. `node.js` and `Node.js` are one, spelled as most entries do. */
function countNames(lists: string[][]): { name: string; items: number }[] {
  const groups = new Map<string, Map<string, number>>();
  for (const list of lists) {
    const names = new Map(list.map((name) => [name.toLowerCase(), name]));
    for (const [key, name] of names) {
      const spellings = groups.get(key) ?? new Map<string, number>();
      groups.set(key, spellings.set(name, (spellings.get(name) ?? 0) + 1));
    }
  }
  return [...groups.values()]
    .map((spellings) => ({
      name: [...spellings].sort(([, a], [, b]) => b - a)[0]![0],
      items: sum([...spellings.values()]),
    }))
    .sort((a, b) => b.items - a.items || a.name.localeCompare(b.name));
}
