import type { WorkItem } from '@evdnt/server/types';

/** `bookshop, bug fix` */
export const itemMeta = (item: WorkItem) => `${item.project.name}, ${item.type.toLowerCase()}`;
