import type { DaysReply, ProjectRef, WorkItem } from '@evdnt/server/types';
import { daysInMonth, localDay, monthName, plural } from '@/lib/dates';
import { isOther } from '@/lib/project-color';

/** An entry with the day it is on. Entries written from a month of commits have no day. */
export interface DayEntry {
  item: WorkItem;
  date: string;
}

export interface MonthFilter {
  /** A project id, or undefined for all work. */
  project: string | undefined;
  isStarsOnly: boolean;
}

export const entriesOf = (data: DaysReply): DayEntry[] =>
  data.days.flatMap((day) => day.items.map((item) => ({ item, date: day.date })));

export const matches = (item: WorkItem, { project, isStarsOnly }: MonthFilter) =>
  (!project || item.project.id === project) && (!isStarsOnly || item.star);

export interface ProjectTab {
  /** Undefined for all work. */
  project: ProjectRef | undefined;
  count: number;
  /** Such as `5 more than November`. */
  note: string;
}

/** All work, then the projects of the month with the most entries first, then Other. */
export function projectTabs(data: DaysReply): ProjectTab[] {
  const all = [...entriesOf(data).map((e) => e.item), ...data.fromCommits];
  const counts = new Map<string, { project: ProjectRef; count: number }>();
  for (const { project } of all) counts.set(project.id, { project, count: (counts.get(project.id)?.count ?? 0) + 1 });
  const last = data.numbers?.lastMonth;
  const before = new Map(last?.projects.map((p) => [p.id, p.items]));
  const lastName = last ? monthName(last.month) : '';
  const ranked = [...counts.values()].sort(
    (a, b) =>
      Number(isOther(a.project)) - Number(isOther(b.project)) ||
      b.count - a.count ||
      a.project.name.localeCompare(b.project.name),
  );
  return [
    { project: undefined, count: all.length, note: versus(all.length, last?.items ?? 0, lastName) },
    ...ranked.map(({ project, count }) => ({ project, count, note: versus(count, before.get(project.id) ?? 0, lastName) })),
  ];
}

function versus(now: number, then: number, month: string): string {
  if (then === 0) return 'new this month';
  if (now === then) return `same as ${month}`;
  return `${Math.abs(now - then)} ${now > then ? 'more' : 'fewer'} than ${month}`;
}

/** One line of the numbers: the part that stands out, then the rest. */
export interface Fact {
  big: string;
  rest: string;
}

/** More new tech than this is not worth a line. */
const NEW_TECH_MOST = 5;

/** Only what there is something to say about. Every number is counted here, never by the AI. */
export function monthFacts(data: DaysReply, month: string, filter: MonthFilter, now = new Date()): Fact[] {
  const shown = entriesOf(data).filter((e) => matches(e.item, filter));
  const withCommits = [...shown.map((e) => e.item), ...data.fromCommits.filter((item) => matches(item, filter))];
  const days = [...new Set(shown.map((e) => e.date))].sort();
  const isAll = !filter.project;
  const isPlain = !filter.isStarsOnly;
  const numbers = data.numbers;
  const facts: Fact[] = [];

  if (isAll && isPlain && numbers && numbers.streak > 1) {
    facts.push({ big: `${numbers.streak} work days in a row`, rest: 'with something logged' });
  } else if (days.length > 0) {
    facts.push({ big: plural(days.length, 'day', 'days'), rest: `with work, last on ${dayAndMonth(days.at(-1)!)}` });
  }

  if (isPlain && numbers) {
    const then = filter.project
      ? (numbers.lastMonth.projects.find((p) => p.id === filter.project)?.items ?? 0)
      : numbers.lastMonth.items;
    const today = localDay(now);
    const left = today.startsWith(month) ? daysInMonth(month) - Number(today.slice(8)) : 0;
    const toGo = left > 0 ? `, with ${plural(left, 'day', 'days')} to go` : '';
    const name = monthName(numbers.lastMonth.month);
    const count = withCommits.length;
    if (then > 0 && count !== then) {
      facts.push({ big: `${Math.abs(count - then)} ${count > then ? 'more' : 'fewer'}`, rest: `than all of ${name}${toGo}` });
    } else if (then > 0) {
      facts.push({ big: `As many`, rest: `as in all of ${name}${toGo}` });
    } else if (count > 0) {
      facts.push({ big: 'New this month', rest: '' });
    }
  }

  const stars = withCommits.filter((item) => item.star).length;
  if (stars > 0) facts.push({ big: plural(stars, 'star story', 'star stories'), rest: 'ready for an interview' });

  // In a young log almost everything is new, which says nothing. Then the busiest day says more.
  const newTech = numbers?.newTech ?? [];
  if (isAll && isPlain && newTech.length > 0 && newTech.length <= NEW_TECH_MOST) {
    facts.push({ big: listOf(newTech), rest: 'used for the first time' });
  } else if (days.length > 1) {
    const perDay = (date: string) => shown.filter((e) => e.date === date).length;
    const busiest = days.reduce((best, date) => (perDay(date) >= perDay(best) ? date : best));
    facts.push({ big: longDayName(busiest), rest: 'was the busiest day' });
  }
  return facts;
}

/** The kinds of work of the month, the most first, with how many the filter leaves. */
export function kindsOf(data: DaysReply, filter: MonthFilter) {
  const all = [...entriesOf(data).map((e) => e.item), ...data.fromCommits];
  const total = new Map<string, number>();
  for (const { type } of all) total.set(type, (total.get(type) ?? 0) + 1);
  const shown = all.filter((item) => matches(item, filter));
  return [...total]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 5)
    .map(([name]) => ({ name, count: shown.filter((item) => item.type === name).length }));
}

function listOf(names: string[]): string {
  const shown = names.length > 3 ? [...names.slice(0, 2), `${names.length - 2} more`] : names;
  return shown.length === 1 ? shown[0]! : `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}`;
}

const toDate = (day: string) => new Date(`${day}T12:00:00`);
const dayAndMonth = (day: string) => toDate(day).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
export const longDayName = (day: string) =>
  toDate(day).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }).replace(',', '');
