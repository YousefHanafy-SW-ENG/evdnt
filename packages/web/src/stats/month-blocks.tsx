import type { ProjectRef, YearStats } from '@evdnt/server/types';
import { shortMonth } from '@/lib/dates';
import { projectColor } from '@/lib/project-color';

/** The room for each month: three blocks of 19 px side by side, eleven rows high. */
const WIDTH = 65;
const HEIGHT = 249;
const GAP = 4;
const LARGEST = 19;

/** One column per month, with one block per piece of work in the color of its project. */
export function MonthBlocks({ year, projects }: { year: YearStats; projects: Map<string, ProjectRef> }) {
  const size = blockSize(Math.max(0, ...year.months.map((m) => m.projects.length)));
  const label = year.months.map((m) => `${shortMonth(m.month)} ${m.projects.length}`).join(', ');
  return (
    <div className="overflow-x-auto">
      <div
        role="img"
        aria-label={`Pieces of work per month in ${year.year}: ${label}`}
        className="flex max-w-[1080px] min-w-[940px] justify-between"
      >
        {year.months.map(({ month, projects: ids }) => (
          <div key={month} className="flex flex-col gap-2.5" style={{ width: WIDTH }}>
            <div className="flex flex-wrap-reverse content-start" style={{ height: HEIGHT, gap: GAP }}>
              {ids.map((id, i) => {
                const project = projects.get(id);
                return (
                  <span
                    key={i}
                    style={{
                      width: size,
                      height: size,
                      borderRadius: Math.max(2, Math.round(size / 4)),
                      background: project ? projectColor(project) : 'var(--p0)',
                    }}
                  />
                );
              })}
            </div>
            <div className="flex justify-between text-[13px] text-muted-foreground">
              <span>{shortMonth(month)}</span>
              <span className="text-foreground tabular-nums">{ids.length}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** As large as the design's blocks, unless the busiest month needs smaller ones to fit. */
export function blockSize(most: number): number {
  for (let size = LARGEST; size > 3; size--) {
    const perRow = Math.floor((WIDTH + GAP) / (size + GAP));
    const rows = Math.ceil(most / perRow);
    if (rows * (size + GAP) - GAP <= HEIGHT) return size;
  }
  return 3;
}
