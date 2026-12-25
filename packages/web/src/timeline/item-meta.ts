import type { WorkItem } from '@evdnt/server/types';

/** `bookshop, bug fix` or `bookshop, bug fix, from commits` */
export const itemMeta = ({ project, type, fromCommits }: WorkItem) =>
  [project.name, type.toLowerCase(), ...(fromCommits ? ['from commits'] : [])].join(', ');
