import type { ProjectRef } from '@evdnt/server/types';
import { Link } from 'react-router';
import type { TimelineUrl } from './use-timeline-url';

/** “All work” and one button per project. */
export function ProjectFilter({ projects, month, url }: { projects: ProjectRef[]; month: string; url: TimelineUrl }) {
  const options = [{ id: undefined, name: 'All work' }, ...projects];
  return (
    <nav
      aria-label="Filter by project"
      className="mt-6 inline-flex max-w-full flex-wrap gap-0.5 rounded-xl bg-accent p-[3px] shadow-none phone:flex phone:flex-nowrap phone:overflow-x-auto"
    >
      {options.map(({ id, name }) => (
        <Link
          key={id ?? 'all'}
          // The month stays, also when it was not in the address yet.
          to={url.urlWith({ month, project: id, item: undefined })}
          aria-current={id === url.project ? 'true' : undefined}
          className="flex min-h-10 items-center justify-center rounded-[9px] px-3.5 text-[15px] font-medium whitespace-nowrap text-muted-foreground hover:text-foreground focus-visible:-outline-offset-2 aria-[current]:bg-card aria-[current]:text-foreground aria-[current]:shadow-panel phone:min-h-11 phone:flex-[1_0_auto] phone:px-3"
        >
          {name}
        </Link>
      ))}
    </nav>
  );
}
