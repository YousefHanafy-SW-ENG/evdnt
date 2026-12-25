import type { DaysReply } from '@evdnt/server/types';
import { daysInMonth, localDay, longDay, plural, shortDay } from '@/lib/dates';
import { useStatus } from '@/lib/queries';
import { cn } from '@/lib/utils';

const HEIGHT = 50;
/** More than this in one day would be too thin to see. */
const MAX_BLOCKS = 12;

/** One column per day with a block per entry, stars on top. */
export function BlockStrip({ data, month }: { data: DaysReply; month: string }) {
  const { data: status } = useStatus();
  const lastRun = status?.lastRunAt ? localDay(new Date(status.lastRunAt)) : '';
  const byDate = new Map(data.strip.map((day) => [day.date, day]));

  // The last month ends at the last run, because what comes after it is not known yet.
  const monthEnd = `${month}-${daysInMonth(month)}`;
  const lastKnown = [lastRun, data.strip.at(-1)?.date ?? ''].sort().at(-1)!;
  const isLastMonth = lastKnown.startsWith(month);
  const end = isLastMonth ? lastKnown : monthEnd;
  const dates = Array.from(
    { length: Number(end.slice(8)) },
    (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`,
  );

  // The design has room for three blocks. On busier days, all blocks get lower.
  const most = Math.min(MAX_BLOCKS, Math.max(3, ...data.strip.map((day) => day.items)));
  const gap = most > 3 ? 2 : 3;
  const height = most > 3 ? (HEIGHT - gap * (most - 1)) / most : 14;

  return (
    <div className="min-w-0 basis-115 phone:w-full phone:basis-full">
      <div
        role="img"
        aria-label={`Work logged each day from ${longDay(dates[0]!)} to ${longDay(end)}, star stories in yellow`}
        className="grid items-end gap-1"
        style={{ height: HEIGHT, gridTemplateColumns: `repeat(${dates.length}, minmax(0, 1fr))` }}
      >
        {dates.map((date) => {
          const { items = 0, stars = 0 } = byDate.get(date) ?? {};
          return (
            <span key={date} title={`${longDay(date)}: ${plural(items, 'entry', 'entries')}`} className="flex flex-col" style={{ gap }}>
              {items === 0 && <span className="h-1 rounded-xs bg-border" />}
              {Array.from({ length: Math.min(items, MAX_BLOCKS) }, (_, i) => (
                <span
                  key={i}
                  className={cn('rounded-sm', i < stars ? 'bg-star-fill' : 'bg-primary')}
                  style={{ height, borderRadius: Math.min(4, height / 2) }}
                />
              ))}
            </span>
          );
        })}
      </div>
      <p aria-hidden className="mt-2 flex justify-between text-sm text-muted-foreground">
        <span>{shortDay(dates[0]!)}</span>
        <span>Yellow blocks are star stories</span>
        <span>{shortDay(end)}</span>
      </p>
    </div>
  );
}
