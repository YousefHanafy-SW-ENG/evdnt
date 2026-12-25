import type { TimeWindow } from './types';

/** The local calendar day of an instant, as `YYYY-MM-DD`. */
export function localDate(instant: Date): string {
  const month = String(instant.getMonth() + 1).padStart(2, '0');
  const day = String(instant.getDate()).padStart(2, '0');
  return `${instant.getFullYear()}-${month}-${day}`;
}

/** The day `count` days later, or earlier if negative. */
export function addDays(date: string, count: number): string {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  return localDate(new Date(year, month - 1, day + count));
}

/** Every local day from one instant to another. */
export function datesBetween(from: Date, to: Date): string[] {
  const dates: string[] = [];
  for (let date = localDate(from); date <= localDate(to); date = addDays(date, 1)) dates.push(date);
  return dates;
}

/** Local midnight to the next local midnight, so 23 or 25 hours when the clocks change. */
export function dayWindow(date: string): TimeWindow {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  return { start: new Date(year, month - 1, day), end: new Date(year, month - 1, day + 1) };
}
