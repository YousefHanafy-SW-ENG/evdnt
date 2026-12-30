import type { StatsReply, YearStats } from '@evdnt/server/types';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import { PageHeader, ScreenBody } from '@/components/page-header';
import { EmptyState, ErrorState, Skeleton, StaleNote } from '@/components/states';
import { plural, shortMonth } from '@/lib/dates';
import { projectColor } from '@/lib/project-color';
import { useStats } from '@/lib/queries';
import { usePageTitle } from '@/lib/use-page-title';
import { cn } from '@/lib/utils';
import { BarList } from './bar-list';
import { MonthBlocks } from './month-blocks';

/** Your year: every piece of work of one year as a block, by month, and what kind of work it was. */
export function StatsPage() {
  usePageTitle('Your year');
  const [params] = useSearchParams();
  const asked = params.get('year') ?? undefined;
  const { data: stats, isPending, isPlaceholderData, error, refetch } = useStats(asked);
  if (isPending) {
    return (
      <div role="status" aria-label="Loading your year">
        <PageHeader title="Your year" />
        <ScreenBody className="flex flex-col gap-8">
          <Skeleton className="h-14 w-2/3" />
          <Skeleton className="h-[280px] rounded-xl" />
        </ScreenBody>
      </div>
    );
  }
  if (!stats) {
    return (
      <>
        <PageHeader title="Your year" />
        <ScreenBody>
          <ErrorState title="Your year could not be loaded" error={error!} onRetry={() => void refetch()} />
        </ScreenBody>
      </>
    );
  }
  const year = stats.year;
  if (!year) {
    return (
      <>
        <PageHeader title="Your year" />
        <ScreenBody>
          <EmptyState title="Nothing to count yet">
            <p>
              Run <code className="font-mono text-foreground">evdnt</code> at the end of a day of work, and your first
              numbers show up here.
            </p>
          </EmptyState>
        </ScreenBody>
      </>
    );
  }
  return (
    <>
      <PageHeader title={year.year} beside={<YearButtons stats={stats} year={year.year} />} />
      <ScreenBody
        className={cn('flex flex-col gap-12 transition-opacity desktop:pt-4 desktop:pb-11', isPlaceholderData && 'opacity-60')}
      >
        <StaleNote error={error} />
        <YearBlocks year={year} />
        <div className="flex flex-wrap gap-x-16 gap-y-8 border-t pt-7">
          <BarList title="What kind of work" bars={year.byType.slice(0, 5)} />
          <BarList title="Most used tech" bars={year.byTech.slice(0, 5)} />
        </div>
      </ScreenBody>
    </>
  );
}

function YearBlocks({ year }: { year: YearStats }) {
  const projects = new Map(year.byProject.map(({ project }) => [project.id, project]));
  const isThisYear = year.year === String(new Date().getFullYear());
  const lastThree = lastMonthsWithWork(year);
  return (
    <section className="flex flex-col gap-8">
      <div>
        <h2 className="text-[clamp(38px,5vw,60px)] leading-[1.02] font-semibold tracking-[-0.04em] text-balance">
          {plural(year.items, 'piece', 'pieces')} of work {isThisYear ? 'this year' : `in ${year.year}`}
        </h2>
        {year.items > 0 && (
          <p className="mt-4 text-base text-muted-foreground">
            One block is one piece of work.
            {lastThree && ` ${lastThree}`}
          </p>
        )}
      </div>
      <MonthBlocks year={year} projects={projects} />
      {year.byProject.length > 0 && (
        <p className="flex flex-wrap gap-x-[18px] gap-y-1.5 text-sm text-muted-foreground">
          {year.byProject.map(({ project, items }) => (
            <span key={project.id} className="flex items-center gap-[7px]">
              <span aria-hidden className="size-2.5 flex-none rounded-[3px]" style={{ background: projectColor(project) }} />
              {project.name} {items}
            </span>
          ))}
        </p>
      )}
    </section>
  );
}

/** `The last three months are 82 of them.`, counted back from the last month with work. */
function lastMonthsWithWork(year: YearStats): string | undefined {
  const last = year.months.findLastIndex((m) => m.projects.length > 0);
  if (last < 2) return undefined;
  const count = year.months.slice(last - 2, last + 1).reduce((total, m) => total + m.projects.length, 0);
  if (count === year.items) return undefined;
  const first = shortMonth(year.months[last - 2]!.month);
  return last === 11 ? `The last three months are ${count} of them.` : `${first} to ${shortMonth(year.months[last]!.month)} are ${count} of them.`;
}

/** Years without work are skipped. */
function YearButtons({ stats, year }: { stats: StatsReply; year: string }) {
  const previous = stats.years.find((y) => y < year);
  const next = stats.years.findLast((y) => y > year);
  if (!previous && !next) return null;
  return (
    <>
      <YearButton label="Previous year" year={previous}>
        <ChevronLeft size={18} strokeWidth={1.7} aria-hidden />
      </YearButton>
      {next && (
        <YearButton label="Next year" year={next}>
          <ChevronRight size={18} strokeWidth={1.7} aria-hidden />
        </YearButton>
      )}
    </>
  );
}

const ICON = 'grid size-10 place-items-center rounded-[9px] text-muted-foreground transition-colors';

function YearButton({ label, year, children }: { label: string; year: string | undefined; children: React.ReactNode }) {
  if (!year) {
    return (
      <button type="button" aria-label={label} disabled className={`${ICON} opacity-40`}>
        {children}
      </button>
    );
  }
  return (
    <Link to={`/year?year=${year}`} aria-label={`${label}, ${year}`} title={year} className={`${ICON} hover:bg-secondary hover:text-foreground`}>
      {children}
    </Link>
  );
}
