import type { ProjectRef } from '@evdnt/server/types';

const COLORS = 6;

/** The color variable of a project, `--p1` to `--p6` in index.css. After six, they start again. */
export const projectColor = ({ color }: ProjectRef) => `var(--p${(color % COLORS) + 1})`;
