import type { WorkItem } from '@evdnt/server/types';
import { projectColor } from './project-color';

export function ProjectDot({ item }: { item: WorkItem }) {
  return (
    <span aria-hidden className="size-2.5 shrink-0 rounded-[3px]" style={{ background: projectColor(item.project) }} />
  );
}

/** `bookshop, bug fix` */
export const itemMeta = (item: WorkItem) => `${item.project.name}, ${item.type.toLowerCase()}`;
