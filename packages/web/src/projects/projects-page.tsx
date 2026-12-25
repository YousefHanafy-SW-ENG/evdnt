import { useSearchParams } from 'react-router';
import { AddingOlder } from '@/components/adding-older';
import { PageHeader } from '@/components/page-header';
import { EmptyState, ErrorState, Skeleton, StaleNote } from '@/components/states';
import { useProjects } from '@/lib/queries';
import { usePageTitle } from '@/lib/use-page-title';
import { barMonths } from './month-bars';
import { ProjectCard } from './project-card';

export function ProjectsPage() {
  usePageTitle('Projects');
  const [params] = useSearchParams();
  const query = useProjects();
  const { month = null, projects = [] } = query.data ?? {};
  const shown = month ? barMonths(month) : [];
  // All cards share one scale, so that their bars can be compared.
  const counts = projects.flatMap((p) => p.months.filter((m) => shown.includes(m.month)).map((m) => m.items));
  const mostPerMonth = Math.max(1, ...counts);
  return (
    <>
      <PageHeader title="Projects">Each git repo is one project. Turn one off and evdnt stops reading it.</PageHeader>
      <AddingOlder />
      {query.data && <StaleNote error={query.error} />}
      <div className="mt-7">
        {query.isPending ? (
          <div role="status" aria-label="Loading your projects" className={GRID}>
            {[1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-100 rounded-2xl" />
            ))}
          </div>
        ) : !query.data ? (
          <ErrorState title="Your projects could not be loaded" error={query.error!} onRetry={() => void query.refetch()} />
        ) : projects.length === 0 ? (
          <EmptyState title="No projects yet">
            <p>
              A project appears here when you run <code className="font-mono text-foreground">evdnt</code> after
              working on it.
            </p>
          </EmptyState>
        ) : (
          <div className={GRID}>
            {projects.map((project) => (
              <ProjectCard
                key={project.id}
                project={project}
                shown={shown}
                mostPerMonth={mostPerMonth}
                isLinked={project.id === params.get('project')}
              />
            ))}
          </div>
        )}
      </div>
    </>
  );
}

const GRID = 'grid grid-cols-[repeat(auto-fit,minmax(min(280px,100%),1fr))] gap-5';
