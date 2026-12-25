/** Days are `YYYY-MM-DD` text. Noon keeps them on the same day in every time zone. */
const toDate = (day: string) => new Date(`${day}T12:00:00`);

const format = (date: Date, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-GB', options).format(date);

/** `Tuesday 22 December` */
export function dayTitle(day: string): string {
  const date = toDate(day);
  return `${format(date, { weekday: 'long' })} ${format(date, { day: 'numeric', month: 'long' })}`;
}

/** `22 Dec` */
export const shortDay = (day: string) => `${Number(day.slice(8))} ${toDate(day).toLocaleDateString('en-US', { month: 'short' })}`;

/** `22 December`, or `22 December 2025` when it is not in this year. */
export function longDay(day: string, now = new Date()): string {
  const isThisYear = day.startsWith(`${now.getFullYear()}-`);
  return format(toDate(day), { day: 'numeric', month: 'long', ...(!isThisYear && { year: 'numeric' }) });
}

export function addDays(day: string, count: number): string {
  const date = toDate(day);
  date.setDate(date.getDate() + count);
  return localDay(date);
}

/** 0 for Sunday. */
export const weekdayOf = (day: string) => toDate(day).getDay();

/** `Sunday`, for 0. */
export const weekdayName = (weekday: number) => format(new Date(2026, 1, 1 + weekday), { weekday: 'long' });

/** `December`, or `December 2025` when it is not in this year. */
export function monthTitle(month: string, now = new Date()): string {
  const isThisYear = month.startsWith(`${now.getFullYear()}-`);
  return format(toDate(`${month}-01`), { month: 'long', ...(!isThisYear && { year: 'numeric' }) });
}

/** `December`, for a place that already names the year. */
export const monthName = (month: string) => format(toDate(`${month}-01`), { month: 'long' });

/** `Dec` */
export const shortMonth = (month: string) => toDate(`${month}-01`).toLocaleDateString('en-US', { month: 'short' });

/** `January to December`, `December 2025 to March 2026`, or only `December`. */
export function monthRange(first: string, last: string, now = new Date()): string {
  if (first === last) return monthTitle(last, now);
  if (first.slice(0, 4) === last.slice(0, 4)) return `${monthName(first)} to ${monthTitle(last, now)}`;
  return `${monthName(first)} ${first.slice(0, 4)} to ${monthName(last)} ${last.slice(0, 4)}`;
}

/** The given month and the ones before it, oldest first. */
export function lastMonths(end: string, count: number): string[] {
  const [year, number] = end.split('-').map(Number) as [number, number];
  return Array.from({ length: count }, (_, i) => localDay(new Date(year, number - count + i, 1, 12)).slice(0, 7));
}

export function daysInMonth(month: string): number {
  const [year, number] = month.split('-').map(Number) as [number, number];
  return new Date(year, number, 0).getDate();
}

export function localDay(instant: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${instant.getFullYear()}-${two(instant.getMonth() + 1)}-${two(instant.getDate())}`;
}

/** `today, 18:42`, `yesterday, 18:42` or `22 December, 18:42` */
export function lastRunText(iso: string, now = new Date()): string {
  const instant = new Date(iso);
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const day = localDay(instant);
  const name = day === localDay(now) ? 'today' : day === localDay(yesterday) ? 'yesterday' : longDay(day, now);
  return `${name}, ${format(instant, { hour: '2-digit', minute: '2-digit' })}`;
}

export const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
