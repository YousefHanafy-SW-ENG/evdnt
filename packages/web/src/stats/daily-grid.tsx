import type { StatsReply } from '@evdnt/server/types';
import { useLayoutEffect, useRef } from 'react';
import { localDay, longDay, plural, weekdayName } from '@/lib/dates';
import { cn } from '@/lib/utils';
import { buildGrid } from './daily-grid-data';

const LEVELS = ['var(--h0)', 'var(--h1)', 'var(--h2)', 'var(--h3)'];

export function DailyGrid({ stats }: { stats: StatsReply }) {
  const { weeks, months } = buildGrid(stats.days, localDay(new Date()));
  const scroller = useRef<HTMLDivElement>(null);
  const isLong = weeks.length > 20;
  // A long log does not fit. The newest weeks matter most, so it starts scrolled to the end.
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollLeft = scroller.current.scrollWidth;
  }, [weeks.length]);

  const gap = isLong ? 'gap-[3px]' : 'gap-[5px] phone:gap-y-2';
  return (
    <section className="min-w-0 flex-[1.25_1_440px] rounded-2xl border bg-card p-6 shadow-panel phone:flex-none">
      <h2 className="mb-4 text-[17px] font-semibold">Every day</h2>
      <div aria-hidden className="grid grid-cols-[32px_minmax(0,1fr)] gap-2">
        <div className={cn('grid grid-rows-[repeat(7,1fr)] pb-[30px] text-[13px] text-muted-foreground', gap)}>
          {[0, 1, 2, 3, 4, 5, 6].map((weekday) => (
            <span key={weekday} className="flex items-center leading-none">
              {weekday % 2 === 0 && weekdayName(weekday).slice(0, 3)}
            </span>
          ))}
        </div>
        <div ref={scroller} className="overflow-x-auto">
          <div
            className={cn('grid', gap)}
            style={{ gridTemplateColumns: `repeat(${weeks.length}, minmax(${isLong ? 14 : 0}px, 1fr))` }}
          >
            {weeks.map((week, w) =>
              week.map((day, d) => (
                <span
                  key={day.date}
                  title={`${longDay(day.date)}: ${day.items} logged`}
                  className={cn('aspect-square', isLong ? 'rounded-[4px]' : 'rounded-md')}
                  style={{ gridColumn: w + 1, gridRow: d + 1, background: LEVELS[day.level] }}
                />
              )),
            )}
            {months.map(({ week, name }) => (
              <span
                key={week}
                className={cn(
                  'flex h-[25px] w-0 pt-[3px] text-sm whitespace-nowrap text-muted-foreground',
                  // At the right edge there is only room to the left.
                  week > weeks.length - 4 && 'justify-end justify-self-end',
                )}
                style={{ gridColumn: week + 1, gridRow: 8 }}
              >
                {isLong ? name.slice(0, 3) : name}
              </span>
            ))}
          </div>
        </div>
      </div>
      <div className="mt-[18px] flex flex-wrap justify-between gap-2 text-sm text-muted-foreground">
        <span>{busiestText(stats.busiestWeekdays)}</span>
        <span aria-hidden className="flex items-center gap-[5px]">
          Less
          {LEVELS.map((color) => (
            <span key={color} className="size-3.5 rounded-[4px]" style={{ background: color }} />
          ))}
          More
        </span>
      </div>
      <div className="sr-only">
        <table>
          <caption>Pieces of work per day, newest first</caption>
          <thead>
            <tr>
              <th scope="col">Day</th>
              <th scope="col">Pieces of work</th>
            </tr>
          </thead>
          <tbody>
            {[...stats.days].reverse().map(({ date, items }) => (
              <tr key={date}>
                <th scope="row">{longDay(date)}</th>
                <td>{items}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** `You log the most on Sundays`. The server leaves the days out while there is too little to go by. */
export function busiestText(weekdays: number[]): string {
  if (weekdays.length === 0) return 'Your busiest weekday shows up after two weeks of work';
  if (weekdays.length > 2) return 'No weekday stands out';
  return `You log the most on ${weekdays.map((weekday) => `${weekdayName(weekday)}s`).join(' and ')}`;
}

export const statsLine = ({ totals }: StatsReply) =>
  `${plural(totals.items, 'piece', 'pieces')} of work on ${plural(totals.activeDays, 'day', 'days')}` +
  (totals.firstDate ? ` since ${longDay(totals.firstDate)}` : '');
