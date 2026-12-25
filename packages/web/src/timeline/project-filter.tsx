import type { ProjectRef } from '@evdnt/server/types';
import { FilterLinks } from '@/components/filter-links';
import type { TimelineUrl } from './use-timeline-url';

/** “All work” and one button per project. */
export function ProjectFilter({ projects, month, url }: { projects: ProjectRef[]; month: string; url: TimelineUrl }) {
  return (
    <div className="mt-6">
      <FilterLinks
        label="Filter by project"
        options={[{ id: undefined, name: 'All work' }, ...projects]}
        selected={url.project}
        // The month stays, also when it was not in the address yet.
        to={(project) => url.urlWith({ month, project, item: undefined })}
      />
    </div>
  );
}
