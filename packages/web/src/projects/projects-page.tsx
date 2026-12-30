import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { AddingOlder } from '@/components/adding-older';
import { PageHeader, ScreenBody } from '@/components/page-header';
import { EmptyState, ErrorState, Skeleton, StaleNote } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { monthName } from '@/lib/dates';
import { useProjects } from '@/lib/queries';
import { usePageTitle } from '@/lib/use-page-title';
import { useIsPhone } from '@/lib/use-phone';
import { barMonths } from './month-bars';
import { ProjectCard } from './project-card';
import { ProjectRow } from './project-row';

const HEAD = 'border-b pr-4 pb-2.5 text-left text-[13px] font-medium text-muted-foreground';

export function ProjectsPage() {
  usePageTitle('Projects');
  const [params] = useSearchParams();
  const [isAdding, setIsAdding] = useState(false);
  const isPhone = useIsPhone();
  const query = useProjects();
  const { month = null, projects = [] } = query.data ?? {};
  const shown = month ? barMonths(month) : [];
  // All projects share one scale, so that their bars can be compared.
  const counts = projects.flatMap((p) => p.months.filter((m) => shown.includes(m.month)).map((m) => m.items));
  const mostPerMonth = Math.max(1, ...counts);
  const linked = params.get('project');
  return (
    <>
      <PageHeader title="Projects">
        <Button onClick={() => setIsAdding(true)}>Add a folder</Button>
      </PageHeader>
      <AddFolder isOpen={isAdding} onClose={() => setIsAdding(false)} />
      <ScreenBody className="desktop:pt-5">
        <p className="mb-7 max-w-[60ch] text-muted-foreground">
          Each git repo is one project. Turn one off and evdnt hides its entries and stops reading it. Nothing is
          deleted.
        </p>
        <AddingOlder />
        {query.data && <StaleNote error={query.error} />}
        {query.isPending ? (
          <div role="status" aria-label="Loading your projects" className="flex flex-col gap-3">
            {[1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-24" />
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
        ) : isPhone ? (
          <div className="grid gap-5">
            {projects.map((project) => (
              <ProjectCard
                key={project.id}
                project={project}
                shown={shown}
                mostPerMonth={mostPerMonth}
                isLinked={project.id === linked}
              />
            ))}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] border-separate border-spacing-0 [&_tbody_tr:last-child>*]:border-b-0">
              <thead>
                <tr>
                  <th scope="col" className={`${HEAD} w-[24%]`}>
                    Project
                  </th>
                  <th scope="col" className={`${HEAD} w-[32%]`}>
                    {shown.length > 0 && `${monthName(shown[0]!)} to ${monthName(shown.at(-1)!)}`}
                  </th>
                  <th scope="col" className={`${HEAD} w-[10%]`}>
                    Entries
                  </th>
                  <th scope="col" className={`${HEAD} w-[26%]`}>
                    Latest work
                  </th>
                  <th scope="col" className={`${HEAD} w-[8%] pr-0`}>
                    In your log
                  </th>
                </tr>
              </thead>
              <tbody>
                {projects.map((project) => (
                  <ProjectRow
                    key={project.id}
                    project={project}
                    shown={shown}
                    mostPerMonth={mostPerMonth}
                    isLinked={project.id === linked}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </ScreenBody>
    </>
  );
}

/** Folders are added in the terminal, because the dashboard never reads files by itself. */
function AddFolder({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-115 p-6">
        <DialogTitle className="mb-2 text-lg font-semibold">Add a folder</DialogTitle>
        <p className="text-muted-foreground">
          evdnt finds the usual folders of Claude Code, Codex CLI and Antigravity by itself. To add another one, such as
          a second account, run this in your terminal:
        </p>
        <pre className="mt-4 overflow-x-auto rounded-[9px] bg-secondary px-4 py-3 font-mono text-sm">
          evdnt folder &lt;path&gt; &lt;label&gt;
        </pre>
        <p className="mt-3 text-sm text-muted-foreground">
          For example: <code className="font-mono text-foreground">evdnt folder ~/.claude-work work</code>. The next run
          reads it.
        </p>
        <Button className="mt-5" onClick={onClose}>
          Done
        </Button>
      </DialogContent>
    </Dialog>
  );
}
