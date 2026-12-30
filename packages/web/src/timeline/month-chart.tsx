import type { DaysReply } from '@evdnt/server/types';
import { useEffect, useRef, useState } from 'react';
import { daysInMonth, localDay, plural } from '@/lib/dates';
import { isOther, projectColor } from '@/lib/project-color';
import { useStatus } from '@/lib/queries';
import { entriesOf, kindsOf, longDayName, matches, monthFacts, type MonthFilter } from './month-work';

/** Under the blocks: the line and the number of each day. */
const LABELS = 26;
/** Room above the highest block. */
const TOP = 20;
/** Five blocks fit at full height. On busier days, all blocks get lower. */
const FULL = 5;

interface MonthChartProps {
  data: DaysReply;
  month: string;
  filter: MonthFilter;
  /** The day picked in the chart, which the list then shows alone. */
  day: string | undefined;
  onPickDay: (day: string | undefined) => void;
  /** While the month is replayed, the last day that is shown. */
  until: number | undefined;
  /** The color of the picked project, or the accent for all work. */
  color: string;
}

/** One block per entry, stacked by day, with the numbers of the month beside it. */
export function MonthChart({ data, month, filter, day, onPickDay, until, color }: MonthChartProps) {
  return (
    <section
      aria-label="This month in numbers"
      className="flex flex-wrap items-stretch gap-x-14 gap-y-7 border-b desktop:px-7 desktop:pt-7 desktop:pb-8 phone:py-6"
    >
      <Blocks data={data} month={month} filter={filter} day={day} onPickDay={onPickDay} until={until} color={color} />
      <Numbers data={data} month={month} filter={filter} until={until} color={color} />
    </section>
  );
}

function Blocks({ data, month, filter, day, onPickDay, until, color }: MonthChartProps) {
  const { data: status } = useStatus();
  const dates = monthDates(data, month, status?.lastRunAt ?? null);
  const shownUntil = until ?? dates.length;
  const projectOrder = new Map(data.projects.map((project, i) => [project.id, i]));
  // The same order every time, so a block keeps its place when others fall away.
  const entries = entriesOf(data).sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      Number(isOther(b.item.project)) - Number(isOther(a.item.project)) ||
      (projectOrder.get(a.item.project.id) ?? 0) - (projectOrder.get(b.item.project.id) ?? 0) ||
      a.item.id.localeCompare(b.item.id),
  );
  const perDay = new Map<string, number>();
  for (const { date } of entries) perDay.set(date, (perDay.get(date) ?? 0) + 1);
  const most = Math.max(3, ...perDay.values());
  const step = most > FULL ? (FULL * 50) / most : 50;
  const height = LABELS + Math.min(most, FULL) * 50 + TOP;

  const placed = new Map<string, number>();
  const shownPerDay = new Map<string, number>();
  for (const { item, date } of entries) {
    if (!matches(item, filter) || Number(date.slice(8)) > shownUntil) continue;
    const place = shownPerDay.get(date) ?? 0;
    placed.set(item.id, place);
    shownPerDay.set(date, place + 1);
  }
  const isFull = until === undefined && !day;
  const columns = dates.length;

  return (
    <div className="flex min-w-0 flex-[1.7_1_560px] flex-col justify-end phone:basis-full">
      <div
        role="group"
        aria-label={`Days of ${monthLabel(month)}. Pick a day to see only its work.`}
        className="relative"
        style={{ height }}
      >
        {entries.map(({ item, date }) => {
          const index = Number(date.slice(8)) - 1;
          const place = placed.get(item.id);
          const isOn = place !== undefined;
          const isDim = day !== undefined && day !== date;
          const isBefore = Number(date.slice(8)) <= shownUntil;
          return (
            <span
              key={item.id}
              aria-hidden
              className="block-move pointer-events-none absolute"
              style={{
                bottom: LABELS,
                left: `${(index / columns) * 100}%`,
                width: `calc(100% / ${columns} - 5px)`,
                height: step - 4,
                opacity: isOn ? (isDim ? 0.25 : 1) : 0,
                transform: isOn
                  ? `translateY(${-place * step}px)`
                  : `translateY(${isBefore ? 14 : -130}px) scale(${isBefore ? 0.5 : 1})`,
                transitionDelay: isFull ? `${(index + 1) * 9}ms` : '0ms',
              }}
            >
              <span
                className="block-fall grid size-full place-items-center"
                style={{
                  borderRadius: Math.min(8, (step - 4) / 2),
                  background: projectColor(item.project),
                  animationDelay: `${(index + 1) * 28}ms`,
                }}
              >
                {item.star && <BlockStar />}
              </span>
            </span>
          );
        })}
        <div className="absolute inset-0 grid" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
          {dates.map((date, i) => {
            const count = entries.filter((e) => e.date === date && matches(e.item, filter)).length;
            const isPicked = day === date;
            const isLast = i === columns - 1;
            return (
              <button
                key={date}
                type="button"
                aria-pressed={isPicked}
                aria-label={`${longDayName(date)}: ${count ? plural(count, 'entry', 'entries') : 'no work'}`}
                title={`${longDayName(date)}: ${count ? plural(count, 'entry', 'entries') : 'no work'}`}
                disabled={count === 0 && !isPicked}
                onClick={() => onPickDay(isPicked ? undefined : date)}
                className="mr-[5px] flex flex-col items-center justify-end rounded-lg hover:bg-[color-mix(in_srgb,var(--tx)_7%,transparent)] disabled:cursor-default disabled:hover:bg-transparent"
              >
                <span className="h-0.5 w-full rounded-[1px]" style={{ background: isPicked ? color : 'var(--line)' }} />
                <span
                  className={`h-[22px] pt-0.5 text-[13px] leading-5 tabular-nums phone:text-[11px] ${isPicked || isLast ? 'font-semibold text-foreground' : 'text-muted-foreground'}`}
                >
                  {Number(date.slice(8))}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function Numbers({ data, month, filter, until, color }: Omit<MonthChartProps, 'day' | 'onPickDay'>) {
  const shown = entriesOf(data).filter((e) => matches(e.item, filter));
  const goal =
    until === undefined
      ? shown.length + data.fromCommits.filter((item) => matches(item, filter)).length
      : shown.filter((e) => Number(e.date.slice(8)) <= until).length;
  const total = useCountUp(goal, until !== undefined);
  const facts = monthFacts(data, month, filter);
  const kinds = kindsOf(data, filter);
  const top = Math.max(1, ...kinds.map((kind) => kind.count));
  const project = data.projects.find((p) => p.id === filter.project);
  const where = !project ? ` in ${monthLabel(month)}` : isOther(project) ? ' outside your projects' : ` in ${project.name}`;
  const key = `${filter.project ?? 'all'}-${filter.isStarsOnly}`;

  return (
    <div className="flex min-w-0 flex-[1_1_340px] flex-col gap-3.5">
      <p className="flex items-baseline gap-3">
        <span aria-hidden className="text-[68px] leading-[0.9] font-semibold tracking-[-0.05em] tabular-nums">
          {total}
        </span>
        <span className="text-[17px] leading-[1.3] font-medium">
          <span className="sr-only">{goal} </span>
          {goal === 1 ? 'piece of work' : 'pieces of work'}
          {where}
        </span>
      </p>
      <div key={key} className="swap-in flex flex-col gap-[3px]">
        {facts.map((fact) => (
          <span key={fact.big} className="text-muted-foreground">
            <span className="font-medium text-foreground">{fact.big}</span> {fact.rest}
          </span>
        ))}
      </div>
      {kinds.length > 0 && (
        <div role="img" aria-label={kinds.map((k) => `${k.name} ${k.count}`).join(', ')} className="flex flex-col gap-[5px]">
          {kinds.map((kind) => (
            <span
              key={kind.name}
              className="block-move grid grid-cols-[92px_minmax(0,1fr)_20px] items-center gap-2.5 text-[13px]"
              style={{ opacity: kind.count ? 1 : 0.45 }}
            >
              <span className="truncate">{kind.name}</span>
              <span className="h-[7px] overflow-hidden rounded-[3px] bg-secondary">
                <span
                  className="block-move block h-full origin-left rounded-[3px]"
                  style={{ background: color, transform: `scaleX(${kind.count / top})` }}
                />
              </span>
              <span className="text-right text-muted-foreground tabular-nums">{kind.count}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/** Counts up or down to a new number in about 400 ms. With reduced motion, or while replaying, at once. */
function useCountUp(goal: number, isAtOnce: boolean): number {
  const [shown, setShown] = useState(goal);
  const from = useRef(goal);
  useEffect(() => {
    if (isAtOnce || prefersLessMotion()) {
      from.current = goal;
      setShown(goal);
      return;
    }
    const start = from.current;
    let step = 0;
    const timer = setInterval(() => {
      step += 1;
      const t = Math.min(1, step / 10);
      const value = Math.round(start + (goal - start) * (1 - (1 - t) ** 3));
      from.current = value;
      setShown(value);
      if (t === 1) clearInterval(timer);
    }, 40);
    return () => clearInterval(timer);
  }, [goal, isAtOnce]);
  return shown;
}

export const prefersLessMotion = () =>
  typeof matchMedia !== 'function' || matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The days of the month, up to the last run in the newest month, because later days are not known yet. */
export function monthDates(data: DaysReply, month: string, lastRunAt: string | null): string[] {
  const lastRun = lastRunAt ? localDay(new Date(lastRunAt)) : '';
  const lastKnown = [lastRun, data.strip.at(-1)?.date ?? ''].sort().at(-1)!;
  const end = lastKnown.startsWith(month) ? Number(lastKnown.slice(8)) : daysInMonth(month);
  return Array.from({ length: end }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
}

const monthLabel = (month: string) => new Date(`${month}-01T12:00:00`).toLocaleDateString('en-GB', { month: 'long' });

function BlockStar() {
  return (
    <svg width="12" height="12" viewBox="0 0 20 20" aria-hidden style={{ fill: 'var(--bg)' }}>
      <path d="M10 1.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L10 14.9l-5.2 2.8 1-5.9L1.5 7.7l5.9-.8z" />
    </svg>
  );
}
