import type { Project } from '@evdnt/server/types';
import { Pencil } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { longDay, monthTitle, plural } from '@/lib/dates';
import { projectColor } from '@/lib/project-color';
import { startAtTop } from '@/lib/start-at-top';
import { cn } from '@/lib/utils';
import { OnOffSwitch } from './project-card';
import { ProjectForm } from './project-form';

interface ProjectRowProps {
  project: Project;
  /** The months of the bars, oldest first. Empty when no project has work. */
  shown: string[];
  /** The highest bar of all projects, so that they can be compared. */
  mostPerMonth: number;
  /** The address points to this project, for example after a search. */
  isLinked: boolean;
}

const CELL = 'border-b py-[22px] pr-4 text-left align-middle font-normal';

/** One project in the table: who it is for, a bar per month, its total, its latest work, and the switch. */
export function ProjectRow({ project, shown, mostPerMonth, isLinked }: ProjectRowProps) {
  const [isEditing, setIsEditing] = useState(false);
  const row = useRef<HTMLTableRowElement>(null);
  const location = useLocation();
  const id = useId();
  const { name, latest, hidden, totals } = project;

  // `location.key` is new for every visit, so finding the same project twice works too.
  useEffect(() => {
    if (!isLinked) return;
    row.current?.scrollIntoView({ block: 'nearest' });
    row.current?.focus({ preventScroll: true });
  }, [isLinked, location.key]);

  return (
    <tr ref={row} tabIndex={-1} className={cn('scroll-my-24 outline-none', isLinked && 'bg-secondary')}>
      <th scope="row" className={CELL}>
        <div className="flex items-baseline gap-3">
          <span aria-hidden className="size-[11px] flex-none rounded-[3px]" style={{ background: projectColor(project) }} />
          <div className="min-w-0">
            <div className="flex items-center gap-1">
              <span id={`${id}name`} className="text-xl font-semibold tracking-[-0.015em] break-words">
                {name}
              </span>
              <button
                type="button"
                aria-label={`Edit ${name}`}
                title={`Edit ${name}`}
                onClick={() => setIsEditing(true)}
                className="grid size-8 place-items-center rounded-[9px] text-muted-foreground hover:bg-secondary hover:text-foreground"
              >
                <Pencil size={15} strokeWidth={1.7} aria-hidden />
              </button>
            </div>
            <div className="text-sm [overflow-wrap:anywhere] text-muted-foreground">
              {project.client ?? 'Personal'}
              <br />
              {project.repoKey}
            </div>
          </div>
        </div>
        <ProjectForm project={project} isOpen={isEditing} onClose={() => setIsEditing(false)} />
      </th>
      <td className={CELL}>{shown.length > 0 && <Bars project={project} shown={shown} mostPerMonth={mostPerMonth} />}</td>
      <td className={CELL}>
        <span className="text-[26px] font-semibold tracking-[-0.02em] tabular-nums">{totals.items}</span>
        <span className="sr-only"> {plural(totals.items, 'piece', 'pieces')} of work</span>
      </td>
      <td className={CELL}>
        {latest ? (
          <div className="break-words">
            {hidden ? (
              // The entries of a project that is off are in no list, so there is nowhere to go.
              <span className="font-medium">{latest.title}</span>
            ) : (
              <Link to={`/?month=${latest.date.slice(0, 7)}&item=${latest.id}`} className="font-medium hover:underline">
                {latest.title}
              </Link>
            )}
            <div className="text-sm text-muted-foreground">{longDay(latest.date)}</div>
          </div>
        ) : (
          <span className="text-muted-foreground">No entries yet</span>
        )}
      </td>
      <td className={cn(CELL, 'pr-0')}>
        <OnOffSwitch project={project} describedBy={`${id}name`} isCompact />
      </td>
    </tr>
  );
}

/** One bar per month on the scale of all projects. Each one opens that month of this project on the Timeline. */
function Bars({ project, shown, mostPerMonth }: Omit<ProjectRowProps, 'isLinked'>) {
  const counts = new Map(project.months.map(({ month, items }) => [month, items]));
  return (
    <ul aria-label="Pieces of work per month" className={cn('flex h-16 items-end gap-1 pr-5', project.hidden && 'opacity-40')}>
      {shown.map((month) => {
        const items = counts.get(month) ?? 0;
        if (items === 0) {
          return <li key={month} aria-hidden className="h-1 flex-1 rounded bg-secondary" />;
        }
        const label = `${monthTitle(month)}: ${plural(items, 'entry', 'entries')}`;
        const bar = (
          <span
            className="block w-full rounded"
            style={{ height: Math.max(5, Math.round((items / mostPerMonth) * 64)), background: projectColor(project) }}
          />
        );
        return (
          <li key={month} className="flex h-full min-w-0 flex-1 items-end">
            {project.hidden ? (
              <span role="img" aria-label={label} title={label} className="flex h-full w-full items-end">
                {bar}
              </span>
            ) : (
              // As high as the chart, so that a low bar is easy to hit too.
              <Link
                to={`/?month=${month}&project=${project.id}`}
                onClick={startAtTop}
                aria-label={label}
                title={label}
                className="flex h-full w-full items-end rounded transition-[filter] hover:brightness-125"
              >
                {bar}
              </Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}
