import type { ProjectRef } from '@evdnt/server/types';

const COLORS = 6;

/** Work outside any one repo, which evdnt saves in a project named Other. */
export const isOther = (project: ProjectRef) => project.name === 'Other';

/**
 * The color variable of a project, `--p1` to `--p6` in index.css. After six, they start again.
 * Other is gray, `--p0`.
 */
export const projectColor = (project: ProjectRef) =>
  isOther(project) ? 'var(--p0)' : `var(--p${(project.color % COLORS) + 1})`;
