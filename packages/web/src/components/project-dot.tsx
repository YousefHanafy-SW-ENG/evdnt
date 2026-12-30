import type { ProjectRef } from '@evdnt/server/types';
import { projectColor } from '@/lib/project-color';

export function ProjectDot({ project }: { project: ProjectRef }) {
  return (
    <span aria-hidden className="size-[9px] shrink-0 rounded-[3px]" style={{ background: projectColor(project) }} />
  );
}
