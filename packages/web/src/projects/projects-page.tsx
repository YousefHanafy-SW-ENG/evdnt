import { useSearchParams } from 'react-router';
import { PageHeader } from '@/components/page-header';
import { EmptyState, ErrorState, Skeleton, StaleNote } from '@/components/states';
import { useProjects } from '@/lib/queries';
import { usePageTitle } from '@/lib/use-page-title';
import { ProjectCard } from './project-card';

export function ProjectsPage() {
  usePageTitle('Projects');
  const [params] = useSearchParams();
  const query = useProjects();
  return (
    <>
      <PageHeader title="Projects">Each git repo is one project. Turn one off and evdnt stops reading it.</PageHeader>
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
        ) : query.data.projects.length === 0 ? (
          <EmptyState title="No projects yet">
            <p>
              A project appears here when you run <code className="font-mono text-foreground">evdnt</code> after
              working on it.
            </p>
          </EmptyState>
        ) : (
          <div className={GRID}>
            {query.data.projects.map((project) => (
              <ProjectCard
                key={project.id}
                project={project}
                month={query.data.month}
                // All cards share one scale, so that their bars can be compared.
                mostPerWeek={Math.max(1, ...query.data.projects.flatMap((p) => p.thisMonth.weeks))}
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
