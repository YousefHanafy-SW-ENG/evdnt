import {
  commits,
  dayWindow,
  days,
  findReport,
  isAddingOlderWork,
  listMeta,
  loadPeriodWork,
  localDate,
  periodName,
  periodStart,
  projects,
  readDayKey,
  REPORT_PERIODS,
  reportMarkdown,
  reportRange,
  reports,
  sessions,
  TOOL_ORDER,
  visibleHighlights,
  workItems,
  type Database,
  type ReportPeriod,
  type ReportTarget,
} from '@evdnt/core';
import { and, asc, count, desc, eq, gte, lt, lte, max, or, sql, type SQL } from 'drizzle-orm';
import { notFound } from './errors';
import type {
  Day,
  DaysReply,
  ItemsReply,
  MonthNumbers,
  MonthCount,
  Project,
  ProjectRef,
  ProjectsReply,
  ReportReply,
  ScreenId,
  SearchReply,
  StatsReply,
  StatusReply,
  YearStats,
  ToolStatus,
  WorkItem,
} from './types';

type ProjectRow = typeof projects.$inferSelect;
type ItemRow = typeof workItems.$inferSelect;

const isListed = and(eq(workItems.hidden, false), eq(projects.hidden, false))!;
const monthOf = (date: string) => date.slice(0, 7);
const newestFirst = [desc(workItems.lastDate), desc(workItems.id)];

export async function getStatus(db: Database): Promise<StatusReply> {
  const { visible } = await loadProjects(db);
  const runs = [...(await listMeta(db, 'last_run_at:')).values()].sort();
  const unfinished = await loadUnfinished(db);
  const [saved] = await db.select({ items: count(), at: max(workItems.updatedAt) }).from(workItems);
  const [dayRows] = await db.select({ days: count() }).from(days);
  return {
    lastRunAt: runs.at(-1) ?? null,
    unfinishedDays: [...unfinished.values()].filter(({ projectId }) => visible.has(projectId)).length,
    isAddingOlder: await isAddingOlderWork(db),
    revision: [dayRows!.days, unfinished.size, saved!.items, saved!.at?.getTime() ?? 0].join('-'),
    tools: await loadToolStatus(db, visible),
  };
}

async function loadToolStatus(db: Database, visible: Map<string, unknown>): Promise<ToolStatus[]> {
  const found = new Set((await db.selectDistinct({ source: sessions.source }).from(sessions)).map((row) => row.source));
  const waiting = new Map<string, { days: number; reason: string }>();
  for (const [key, reason] of await listMeta(db, 'unfinished:')) {
    const { projectId, part } = readDayKey(key);
    if (!part || !visible.has(projectId)) continue;
    const seen = waiting.get(part);
    waiting.set(part, { days: (seen?.days ?? 0) + 1, reason });
  }
  return TOOL_ORDER.filter((tool) => found.has(tool) || waiting.has(tool)).map((tool) => ({
    tool,
    waitingDays: waiting.get(tool)?.days ?? 0,
    reason: waiting.get(tool)?.reason ?? null,
  }));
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
    .map(([date, { items, stars, projects }]) => ({ date, items, stars, projects: [...projects].sort() }))
    .sort((a, b) => a.date.localeCompare(b.date));
  const list = shown ? await loadDays(db, `${shown}-01`, `${shown}-31`, project) : [];
  const commitDays = await loadCommitDays(db);
  return {
    month: shown,
    totals: { items: sum(strip.map((d) => d.items)), activeDays: strip.length },
    strip,
    days: list
      .map((day) => ({
        ...day,
        projects: day.projects.filter(
          (p) => p.summary || p.unfinished || !commitDays.has(`${day.date}:${p.project.id}`),
        ),
        items: day.items.filter((item) => !item.fromCommits),
      }))
      .filter((day) => day.items.length + day.projects.length > 0),
    fromCommits: list.flatMap((day) => day.items.filter((item) => item.fromCommits)),
    months,
    projects: [...visible.values()],
    numbers: shown ? await countNumbers(db, shown, project ? countDays(await loadWork(db)) : activity) : null,
  };
}

async function countNumbers(db: Database, month: string, activity: Activity): Promise<MonthNumbers> {
  const [year, number] = month.split('-').map(Number) as [number, number];
  const before = `${number === 1 ? year - 1 : year}-${String(number === 1 ? 12 : number - 1).padStart(2, '0')}`;
  const counts = new Map<string, number>();
  for (const [date, { projects: ids }] of activity) {
    if (monthOf(date) === before) for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const lastMonth = {
    month: before,
    items: sum([...counts.values()]),
    projects: [...counts].map(([id, items]) => ({ id, items })),
  };
  return { lastMonth, streak: countStreak(activity, month), newTech: await findNewTech(db, month) };
}

/** Walks back from the last day with work in `month`. Saturdays and Sundays without work are skipped. */
function countStreak(activity: Activity, month: string): number {
  const worked = new Set([...activity].filter(([, day]) => day.items > 0).map(([date]) => date));
  const last = [...worked].filter((date) => monthOf(date) === month).sort().at(-1);
  if (!last) return 0;
  let streak = 0;
  for (let day = new Date(`${last}T12:00:00`); ; day.setDate(day.getDate() - 1)) {
    if (worked.has(localDate(day))) streak++;
    else if (day.getDay() !== 0 && day.getDay() !== 6) return streak;
  }
}

async function findNewTech(db: Database, month: string): Promise<string[]> {
  const rows = await db
    .select({ tech: workItems.tech, date: workItems.firstDate })
    .from(workItems)
    .innerJoin(projects, eq(projects.id, workItems.projectId))
    .where(and(eq(projects.hidden, false), eq(workItems.hidden, false)));
  const first = new Map<string, { name: string; date: string }>();
  for (const { tech, date } of rows) {
    for (const name of tech) {
      const key = name.toLowerCase();
      const seen = first.get(key);
      if (!seen || date < seen.date) first.set(key, { name, date });
    }
  }
  return [...first.values()].filter(({ date }) => monthOf(date) === month).map(({ name }) => name).sort();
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
  const list = rows.filter((p) => p.hidden === hidden).map((row): Project => {
    const activity = countDays(work, row.id);
    const months = countMonths(activity);
    const latest = work.items.find((i) => i.projectId === row.id);
    return {
      ...all.get(row.id)!,
      client: row.client,
      repoKey: row.repoKey,
      hidden: row.hidden,
      totals: { items: sum(months.map((m) => m.items)), activeDays: activity.size },
      months,
      latest: latest ? { id: latest.id, title: latest.title, date: latest.date } : null,
    };
  });
  // The one worked on last comes first.
  list.sort((a, b) => (b.latest?.date ?? '').localeCompare(a.latest?.date ?? '') || a.color - b.color);
  return { month: lastDate ? monthOf(lastDate) : null, projects: list };
}

export async function getProject(db: Database, id: string): Promise<Project> {
  const [row] = await db.select().from(projects).where(eq(projects.id, id));
  const { projects: list } = await getProjects(db, row?.hidden ?? false);
  const project = list.find((p) => p.id === id);
  if (!project) throw notFound('This project');
  return project;
}

/** One report with its numbers, and the periods around it. `writing` is added by the caller. */
export async function getReport(
  db: Database,
  { period, date }: { period: ReportPeriod; date?: string },
): Promise<Omit<ReportReply, 'writing'>> {
  const { visible } = await loadProjects(db);
  const { items } = await loadWork(db);
  const today = localDate(new Date());
  const current = periodStart(period, today);
  const starts = [...new Set(items.map((item) => periodStart(period, item.date)))].sort();
  // A new week has nothing to show on its first morning.
  const start = date ? periodStart(period, date) : starts.includes(current) ? current : (starts.at(-1) ?? current);
  const target = { period, start };

  const work = await loadPeriodWork(db, target);
  // Without any visible entry, the text would only tell about hidden ones.
  const row = work.items.length > 0 ? await findReport(db, target) : undefined;
  // The current period is always one step away, to write its report as soon as there is work.
  const others = [...new Set([...starts, current])].sort();
  return {
    ...target,
    name: periodName(target),
    range: reportRange(target, work, today),
    isCurrent: start === current,
    previous: others.filter((other) => other < start).at(-1) ?? null,
    after: others.find((other) => other > start) ?? null,
    items: work.items.length,
    projects: countProjects(work.items.map(({ item }) => item), visible),
    report: row
      ? {
          id: row.id,
          headline: row.headline,
          highlights: (await visibleHighlights(db, row)).map(({ projectId, ...highlight }) => ({
            ...highlight,
            project: visible.get(projectId)!,
          })),
          learned: row.learned,
          next: row.next,
          edited: row.edited,
          createdAt: row.createdAt.toISOString(),
          markdown: await reportMarkdown(db, row, today),
        }
      : null,
    isOutdated: row !== undefined && row.sourceHash !== work.hash,
  };
}

export async function findReportTarget(db: Database, id: string): Promise<ReportTarget> {
  const [row] = await db.select().from(reports).where(eq(reports.id, id));
  if (!row) throw notFound('This report');
  return { period: row.period, start: row.periodStart };
}

const DAY_MS = 24 * 60 * 60 * 1000;
const MIN_DAYS_FOR_HABITS = 14;

export async function getStats(db: Database, year?: string): Promise<StatsReply> {
  const { visible } = await loadProjects(db);
  const activity = [...countDays(await loadWork(db))].sort(([a], [b]) => a.localeCompare(b));
  const rows = await db
    .select({ projectId: workItems.projectId, type: workItems.type, tech: workItems.tech, date: workItems.lastDate })
    .from(workItems)
    .innerJoin(projects, eq(projects.id, workItems.projectId))
    .where(isListed);
  const years = [...new Set(rows.map((r) => r.date.slice(0, 4)))].sort().reverse();

  const weekdays = Array<number>(7).fill(0);
  for (const [date, { items }] of activity) weekdays[dayWindow(date).start.getDay()]! += items;
  const most = Math.max(...weekdays);
  const [first, last] = [activity[0]?.[0], activity.at(-1)?.[0]];
  // Rounded, because a change to or from summer time makes one day an hour longer or shorter.
  const daysCovered =
    first && last ? Math.round((dayWindow(last).start.getTime() - dayWindow(first).start.getTime()) / DAY_MS) + 1 : 0;
  return {
    totals: {
      items: rows.length,
      activeDays: activity.length,
      stars: sum(activity.map(([, d]) => d.stars)),
      firstDate: activity[0]?.[0] ?? null,
    },
    days: activity.map(([date, { items }]) => ({ date, items })),
    busiestWeekdays:
      most > 0 && daysCovered >= MIN_DAYS_FOR_HABITS
        ? weekdays.flatMap((items, weekday) => (items === most ? [weekday] : []))
        : [],
    byProject: countProjects(rows, visible),
    byType: countNames(rows.map((r) => [r.type])),
    byTech: countNames(rows.map((r) => r.tech)).slice(0, 10),
    years,
    year: countYear(rows, year ?? years[0], visible),
  };
}

function countYear(
  all: { projectId: string; type: string; tech: string[]; date: string }[],
  year: string | undefined,
  visible: Map<string, ProjectRef>,
): YearStats | null {
  if (!year) return null;
  const rows = all.filter((r) => r.date.startsWith(year));
  const byProject = countProjects(rows, visible);
  const order = new Map(byProject.map(({ project }, i) => [project.id, i]));
  const months = Array.from({ length: 12 }, (_, i) => {
    const month = `${year}-${String(i + 1).padStart(2, '0')}`;
    const ids = rows.filter((r) => monthOf(r.date) === month).map((r) => r.projectId);
    return { month, projects: ids.sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0)) };
  });
  return {
    year,
    items: rows.length,
    months,
    byProject,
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
  { id: 'stats', title: 'Your year' },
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

  const periodsWithWork = new Set(
    (await loadWork(db)).items.flatMap(({ date }) => REPORT_PERIODS.map((p) => `${p}:${periodStart(p, date)}`)),
  );
  const foundReports: SearchReply['reports'] = [];
  for (const row of await db.select().from(reports).orderBy(desc(reports.periodStart), asc(reports.period))) {
    const { id, period, periodStart: start, headline, learned, next } = row;
    if (!periodsWithWork.has(`${period}:${start}`)) continue;
    const title = `${periodName({ period, start })} report`;
    const highlights = (await visibleHighlights(db, row)).map((h) => `${h.title}\n${h.text}`);
    if (matches(title, headline, learned, next, ...highlights)) foundReports.push({ id, title, period, periodStart: start });
  }
  return {
    screens: SCREENS.filter((s) => matches(s.title)),
    projects: rows
      .filter((p) => !p.hidden && matches(p.name, p.client, p.repoKey))
      .map((p) => visible.get(p.id)!),
    items: items
      .slice(0, MAX_RESULTS)
      .map(({ projectId, ...item }) => ({ ...item, project: visible.get(projectId)! })),
    reports: foundReports.slice(0, MAX_RESULTS),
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

type Activity = Map<string, { items: number; stars: number; projects: string[] }>;

/** Every day with work and its number of entries. An entry counts on its last day. */
function countDays(work: Work, projectId?: string): Activity {
  const isWanted = (row: { projectId: string }) => !projectId || row.projectId === projectId;
  const activity: Activity = new Map(
    work.days.filter(isWanted).map(({ date }) => [date, { items: 0, stars: 0, projects: [] }]),
  );
  for (const { date, star, projectId: project } of work.items.filter(isWanted)) {
    const day = activity.get(date) ?? { items: 0, stars: 0, projects: [] };
    activity.set(date, { items: day.items + 1, stars: day.stars + (star ? 1 : 0), projects: [...day.projects, project] });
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
  const commitCounts = await loadCommits(db, first, last);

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
      commits: commitCounts.get(`${date}:${id}`) ?? 0,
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
  return rows.map(({ item }) => toItem(item, all));
}

function toItem(row: ItemRow, all: Map<string, ProjectRef>): WorkItem {
  const { projectId, dayId: _, updatedAt, ...item } = row;
  return {
    ...item,
    project: all.get(projectId)!,
    updatedAt: updatedAt.toISOString(),
  };
}

/** The number of commits, by `date:projectId`. */
async function loadCommits(db: Database, first: string, last: string): Promise<Map<string, number>> {
  const rows = await db
    .select({ projectId: commits.projectId, at: commits.committedAt })
    .from(commits)
    .where(
      and(gte(commits.committedAt, dayWindow(first).start), lt(commits.committedAt, dayWindow(last).end)),
    );
  const counts = new Map<string, number>();
  for (const { projectId, at } of rows) {
    const key = `${localDate(at)}:${projectId}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

/** The project days that have an entry from commits, also a hidden one, as `date:projectId`. */
async function loadCommitDays(db: Database): Promise<Set<string>> {
  const rows = await db
    .select({ date: days.date, projectId: days.projectId })
    .from(workItems)
    .innerJoin(days, eq(days.id, workItems.dayId))
    .where(eq(workItems.fromCommits, true));
  return new Set(rows.map(({ date, projectId }) => `${date}:${projectId}`));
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
