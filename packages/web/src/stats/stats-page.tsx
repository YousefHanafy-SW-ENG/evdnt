import { PageHeader } from '@/components/page-header';
import { EmptyState, ErrorState, Skeleton, StaleNote } from '@/components/states';
import { projectColor } from '@/lib/project-color';
import { useStats } from '@/lib/queries';
import { usePageTitle } from '@/lib/use-page-title';
import { BarList } from './bar-list';
import { DailyGrid, statsLine } from './daily-grid';

export function StatsPage() {
  usePageTitle('Stats');
  const { data: stats, isPending, error, refetch } = useStats();
  if (isPending) {
    return (
      <div role="status" aria-label="Loading your stats">
        <PageHeader title="Stats" />
        <Skeleton className="mt-2 h-5 w-80 max-w-full" />
        <div className="mt-7 flex gap-9 phone:flex-col">
          <Skeleton className="h-106 flex-[1.25_1_440px] rounded-2xl phone:flex-none" />
          <Skeleton className="h-106 flex-[1_1_360px] rounded-2xl phone:flex-none" />
        </div>
      </div>
    );
  }
  const isEmpty = stats?.totals.activeDays === 0;
  return (
    <>
      <PageHeader title="Stats">{stats && !isEmpty && statsLine(stats)}</PageHeader>
      {stats && <StaleNote error={error} />}
      <div className="mt-7">
        {!stats ? (
          <ErrorState title="Your stats could not be loaded" error={error!} onRetry={() => void refetch()} />
        ) : isEmpty ? (
          <EmptyState title="Nothing to count yet">
            <p>
              Run <code className="font-mono text-foreground">evdnt</code> at the end of a day of work, and your first
              numbers show up here.
            </p>
          </EmptyState>
        ) : (
          <div className="flex flex-wrap items-start gap-x-9 gap-y-6 phone:flex-col phone:flex-nowrap phone:items-stretch phone:gap-6">
            <DailyGrid stats={stats} />
            <div className="flex min-w-0 flex-[1_1_360px] flex-col gap-[30px] pt-2 phone:flex-none">
              <BarList
                title="By project"
                bars={stats.byProject.map(({ project, items }) => ({ name: project.name, items, color: projectColor(project) }))}
              />
              <BarList title="By type" bars={stats.byType} />
              <BarList title="Most used tech" bars={stats.byTech} />
            </div>
          </div>
        )}
      </div>
    </>
  );
}
