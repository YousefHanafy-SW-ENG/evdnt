import type { TimeWindow } from './types';

/** The local calendar day of an instant, as `YYYY-MM-DD`. */
export function localDate(instant: Date): string {
  const month = String(instant.getMonth() + 1).padStart(2, '0');
  const day = String(instant.getDate()).padStart(2, '0');
  return `${instant.getFullYear()}-${month}-${day}`;
}

/** Local midnight to the next local midnight, so 23 or 25 hours when the clocks change. */
export function dayWindow(date: string): TimeWindow {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  return { start: new Date(year, month - 1, day), end: new Date(year, month - 1, day + 1) };
}
