import { addDays, dayWindow, localDate } from '../capture/index';

export const REPORT_PERIODS = ['week', 'month', 'year'] as const;
export type ReportPeriod = (typeof REPORT_PERIODS)[number];

/** One report: a period and its first day. */
export interface ReportTarget {
  period: ReportPeriod;
  start: string;
}

const parts = (date: string) => date.split('-').map(Number) as [number, number, number];

/** The first day of the period that a day is in. Weeks start on Sunday. */
export function periodStart(period: ReportPeriod, date: string): string {
  if (period === 'week') return addDays(date, -dayWindow(date).start.getDay());
  return period === 'month' ? `${date.slice(0, 7)}-01` : `${date.slice(0, 4)}-01-01`;
}

/** The last day, included. */
export function periodEnd({ period, start }: ReportTarget): string {
  const [year, month] = parts(start);
  if (period === 'week') return addDays(start, 6);
  return localDate(period === 'month' ? new Date(year, month, 0) : new Date(year, 11, 31));
}

/** The period just before. */
export const previousStart = ({ period, start }: ReportTarget) => periodStart(period, addDays(start, -1));

const monthName = (date: string) => dayWindow(date).start.toLocaleDateString('en', { month: 'long' });

/** `December 2026`, `2026` or `Week of 20 December 2026` */
export function periodName({ period, start }: ReportTarget): string {
  const [year, , day] = parts(start);
  if (period === 'year') return `${year}`;
  if (period === 'month') return `${monthName(start)} ${year}`;
  return `Week of ${day} ${monthName(start)} ${year}`;
}

/** `1 to 22 December`, with years when they are not `thisYear`. */
export function rangeText(first: string, last: string, thisYear: string): string {
  const named = (date: string) => ({ day: Number(date.slice(8)), month: monthName(date), year: date.slice(0, 4) });
  const [a, b] = [named(first), named(last)];
  const end = `${b.day} ${b.month}${b.year === thisYear && a.year === b.year ? '' : ` ${b.year}`}`;
  if (first === last) return end;
  if (a.year !== b.year) return `${a.day} ${a.month} ${a.year} to ${end}`;
  return a.month === b.month ? `${a.day} to ${end}` : `${a.day} ${a.month} to ${end}`;
}
