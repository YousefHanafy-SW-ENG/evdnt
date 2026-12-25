import { addDays, monthTitle, weekdayOf } from '@/lib/dates';

const MIN_WEEKS = 12;
const MAX_WEEKS = 53;

export interface GridDay {
  date: string;
  items: number;
  /** The shade, from 0 for nothing to 3 for a lot. */
  level: number;
}

export interface Grid {
  /** Weeks from Sunday to Saturday, oldest first. The last one stops at the last day. */
  weeks: GridDay[][];
  /** The name of each month, above the week in which its first day falls. `week` counts from 0. */
  months: { week: number; name: string }[];
}

/** Lays the days out in weeks: at least 12, so a new log has room, and at most about a year. */
export function buildGrid(days: { date: string; items: number }[], today: string): Grid {
  const counts = new Map(days.map((day) => [day.date, day.items]));
  const last = [today, ...counts.keys()].sort().at(-1)!;
  const first = [...counts.keys()].sort()[0] ?? last;
  const lastSunday = addDays(last, -weekdayOf(last));

  let count = 1;
  while (count < MAX_WEEKS && (count < MIN_WEEKS || addDays(lastSunday, -7 * (count - 1)) > first)) count++;
  const start = addDays(lastSunday, -7 * (count - 1));

  const dates = Array.from({ length: count * 7 }, (_, i) => addDays(start, i)).filter((date) => date <= last);
  const most = Math.max(3, ...dates.map((date) => counts.get(date) ?? 0));
  const cells = dates.map((date): GridDay => {
    const items = counts.get(date) ?? 0;
    return { date, items, level: Math.ceil((items / most) * 3) };
  });
  const weeks = Array.from({ length: count }, (_, i) => cells.slice(i * 7, i * 7 + 7));

  const months = weeks.flatMap((week, i) => {
    const firstOfMonth = week.find((day) => day.date.endsWith('-01'));
    const day = firstOfMonth ?? (i === 0 ? week[0]! : undefined);
    return day ? [{ week: i, name: monthTitle(day.date.slice(0, 7), new Date(`${day.date}T12:00:00`)) }] : [];
  });
  // The month cut off at the start has no room for its name if the next one begins right after it.
  if (months[1] && months[1].week - months[0]!.week < 3) months.shift();
  return { weeks, months };
}
