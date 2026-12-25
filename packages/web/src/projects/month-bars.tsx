import type { Project } from '@evdnt/server/types';
import { Link } from 'react-router';
import { lastMonths, monthTitle, plural, shortMonth } from '@/lib/dates';
import { projectColor } from '@/lib/project-color';
import { startAtTop } from '@/lib/start-at-top';
import { cn } from '@/lib/utils';

const MONTHS = 12;

/** The months that the bars show, up to the last one with work in the whole log. */
export const barMonths = (lastMonth: string) => lastMonths(lastMonth, MONTHS);

interface MonthBarsProps {
  project: Project;
  /** Oldest first. */
  shown: string[];
  /** The highest bar of all projects, so that they can be compared. */
  mostPerMonth: number;
}

/** One bar per month. Each one opens that month of this project on the Timeline. */
export function MonthBars({ project, shown, mostPerMonth }: MonthBarsProps) {
  const counts = new Map(project.months.map(({ month, items }) => [month, items]));
  return (
    <div className="mt-6">
      <ul
        aria-label="Pieces of work per month"
        className={cn('flex h-18 gap-1 transition-opacity', project.hidden && 'opacity-40')}
      >
        {shown.map((month) => {
          const items = counts.get(month) ?? 0;
          if (items === 0) {
            return (
              <li key={month} aria-hidden className="flex min-w-0 flex-1 items-end">
                <span className="h-1 w-full rounded-xs bg-[var(--sel)]" />
              </li>
            );
          }
          const label = `${monthTitle(month)}: ${plural(items, 'entry', 'entries')}`;
          const bar = (
            <span
              className="min-h-2 w-full rounded-[5px]"
              style={{ height: `${(items / mostPerMonth) * 100}%`, background: projectColor(project) }}
            />
          );
          const column = 'flex h-full items-end rounded-[5px]';
          return (
            <li key={month} className="min-w-0 flex-1">
              {project.hidden ? (
                // The entries of a project that is off are in no list, so there is nowhere to go.
                <span role="img" aria-label={label} title={label} className={column}>
                  {bar}
                </span>
              ) : (
                // As high as the chart, so that a low bar is easy to hit too.
                <Link
                  to={`/?month=${month}&project=${project.id}`}
                  onClick={startAtTop}
                  aria-label={label}
                  title={label}
                  className={cn(column, 'transition-colors hover:bg-accent')}
                >
                  {bar}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
      <p aria-hidden className="mt-1.5 flex justify-between text-sm text-muted-foreground">
        <span>{shortMonth(shown[0]!)}</span>
        <span>{shortMonth(shown.at(-1)!)}</span>
      </p>
    </div>
  );
}
