import type { Project } from '@evdnt/server/types';
import { Pencil } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { toast } from 'sonner';
import { ProjectDot } from '@/components/project-dot';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { longDay, monthTitle, plural } from '@/lib/dates';
import { projectColor } from '@/lib/project-color';
import { useEditProject } from '@/lib/queries';
import { cn } from '@/lib/utils';
import { ProjectForm } from './project-form';

interface ProjectCardProps {
  project: Project;
  month: string | null;
  mostPerWeek: number;
  /** The address points to this project, for example after a search. */
  isLinked: boolean;
}

export function ProjectCard({ project, month, mostPerWeek, isLinked }: ProjectCardProps) {
  const [isEditing, setIsEditing] = useState(false);
  const card = useRef<HTMLElement>(null);
  const location = useLocation();
  const id = useId();
  const { name, latest, hidden, thisMonth, totals } = project;

  // `location.key` is new for every visit, so finding the same project twice works too.
  useEffect(() => {
    if (!isLinked) return;
    card.current?.scrollIntoView({ block: 'nearest' });
    card.current?.focus({ preventScroll: true });
  }, [isLinked, location.key]);

  return (
    <article
      ref={card}
      tabIndex={-1}
      aria-labelledby={`${id}name`}
      className={cn('flex scroll-my-24 flex-col rounded-2xl border bg-card p-6 shadow-panel', isLinked && 'border-primary')}
    >
      <div className="flex items-start justify-between gap-2">
        <h2 id={`${id}name`} className="flex min-w-0 items-center gap-2.5 text-[22px] leading-[1.55] font-semibold">
          <ProjectDot project={project} />
          <span className="min-w-0 break-words">{name}</span>
        </h2>
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Edit ${name}`}
          onClick={() => setIsEditing(true)}
          className="-my-1.5 -mr-3 shrink-0 text-muted-foreground"
        >
          <Pencil aria-hidden />
        </Button>
      </div>
      <p className="mt-1 text-sm break-words text-muted-foreground">{project.client ?? 'Personal'}</p>
      <p className="font-mono text-sm break-all text-muted-foreground">{project.repoKey}</p>

      {month ? (
        <>
          <WeekBars project={project} month={month} mostPerWeek={mostPerWeek} />
          <p className="mt-3">
            {plural(thisMonth.items, 'piece', 'pieces')} of work in {monthTitle(month)}
          </p>
        </>
      ) : (
        <p className="mt-6">{plural(totals.items, 'piece', 'pieces')} of work</p>
      )}
      <p className="my-[18px] border-t pt-[18px] text-[15px] break-words">
        <span className="text-muted-foreground">{latest ? `Latest, ${longDay(latest.date)}` : 'No entries yet'}</span>
        <br />
        {latest &&
          // The entries of a project that is off are in no list, so there is nowhere to go.
          (hidden ? (
            latest.title
          ) : (
            <Link
              to={`/?month=${latest.date.slice(0, 7)}&item=${latest.id}`}
              className="text-primary underline underline-offset-3 hover:text-foreground"
            >
              {latest.title}
            </Link>
          ))}
      </p>
      <OnOffSwitch project={project} describedBy={`${id}name`} />
      <ProjectForm project={project} isOpen={isEditing} onClose={() => setIsEditing(false)} />
    </article>
  );
}

/** One bar per week. The label says the same in words. */
function WeekBars({ project, month, mostPerWeek }: { project: Project; month: string; mostPerWeek: number }) {
  const { weeks } = project.thisMonth;
  const text = weeks.map((items, i) => `week ${i + 1}: ${items}`).join(', ');
  return (
    <div
      role="img"
      aria-label={`Pieces of work per week in ${monthTitle(month)}, ${text}`}
      className={cn('mt-6 flex h-18 items-end gap-2 transition-opacity', project.hidden && 'opacity-40')}
    >
      {weeks.map((items, i) => (
        <span
          key={i}
          className="min-w-0 flex-1 rounded-md"
          style={
            items > 0
              ? { height: `${(items / mostPerWeek) * 100}%`, background: projectColor(project) }
              : { height: 4, background: 'var(--sel)' }
          }
        />
      ))}
    </div>
  );
}

/** Turning a project on is done at once. Turning it off first says what that means. */
function OnOffSwitch({ project, describedBy }: { project: Project; describedBy: string }) {
  const [isAsking, setIsAsking] = useState(false);
  const edit = useEditProject();
  const { id, name, hidden, totals } = project;

  const setHidden = (value: boolean) =>
    edit.mutate(
      { id, patch: { hidden: value } },
      {
        onSuccess: () => toast.success(value ? `${name} is off` : `${name} is back in your log`),
        onError: (error) => toast.error(`Not saved. ${error.message}`),
      },
    );

  return (
    <>
      <button
        type="button"
        role="switch"
        aria-checked={!hidden}
        aria-describedby={describedBy}
        disabled={edit.isPending}
        onClick={() => (hidden ? setHidden(false) : setIsAsking(true))}
        className="group -mx-2.5 mt-auto flex min-h-11 items-center gap-3 rounded-xl px-2.5 text-left hover:bg-accent"
      >
        <span
          aria-hidden
          className="h-6 w-10 shrink-0 rounded-full bg-[var(--switch-off)] p-[3px] transition-colors group-aria-checked:bg-[var(--switch-on)]"
        >
          <span className="block size-[18px] rounded-full bg-white transition-transform group-aria-checked:translate-x-4" />
        </span>
        {hidden ? 'Not included' : 'Included in your log'}
      </button>
      <AlertDialog open={isAsking} onOpenChange={setIsAsking}>
        <AlertDialogContent>
          <AlertDialogTitle>Turn off {name}?</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <ul className="flex list-disc flex-col gap-1.5 pl-5">
              <li>
                {totals.items > 0 ? `Its ${plural(totals.items, 'entry is', 'entries are')}` : 'Its entries are'} hidden from
                every other screen, and evdnt stops reading this project.
              </li>
              <li>Nothing is deleted. Turn it on again here and everything is back.</li>
              <li>Days you work on it while it is off are not logged.</li>
            </ul>
          </AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel asChild>
              <Button variant="default">Keep it on</Button>
            </AlertDialogCancel>
            <AlertDialogAction asChild>
              <Button onClick={() => setHidden(true)}>Turn off</Button>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
