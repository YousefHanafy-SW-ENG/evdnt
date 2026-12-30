import type { DaysReply, WorkItem } from '@evdnt/server/types';
import { Dialog } from 'radix-ui';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { AddingOlder } from '@/components/adding-older';
import { EmptyState, ErrorState, Skeleton, StaleNote } from '@/components/states';
import { Button } from '@/components/ui/button';
import { ApiError } from '@/lib/api';
import { monthTitle, plural } from '@/lib/dates';
import { projectColor } from '@/lib/project-color';
import { useDays, useItem, useStatus } from '@/lib/queries';
import { usePageTitle } from '@/lib/use-page-title';
import { useReturnFocus } from '@/lib/use-return-focus';
import { useIsPhone } from '@/lib/use-phone';
import { cn } from '@/lib/utils';
import { DayList, rowId } from './day-list';
import { ItemPanel } from './item-panel';
import { MonthChart, monthDates, prefersLessMotion } from './month-chart';
import { MonthHeader, previousMonth } from './month-header';
import { entriesOf, matches, projectTabs, type MonthFilter } from './month-work';
import { PreviousMonth } from './previous-month';
import { ProjectBar } from './project-bar';
import { useTimelineUrl } from './use-timeline-url';

/** How many days the list shows before “Show earlier days”. */
const FIRST_DAYS = 3;

/**
 * The first screen, from top to bottom: the projects of the month, its blocks and numbers, then
 * the list of days beside one entry or, on phones, under it.
 */
export function TimelinePage() {
  const url = useTimelineUrl();
  const isPhone = useIsPhone();
  const navigate = useNavigate();
  const panel = useRef<HTMLElement>(null);
  const days = useDays({ month: url.month });
  const { data: status } = useStatus();
  const [day, setDay] = useState<string>();
  const [isAllDays, setIsAllDays] = useState(false);
  const replay = useReplay();
  usePageTitle('Timeline');

  // Another month, project or filter starts with the newest days again.
  const view = `${url.month ?? days.data?.month}|${url.project}|${url.isStarsOnly}`;
  const [lastView, setLastView] = useState(view);
  if (view !== lastView) {
    setLastView(view);
    setDay(undefined);
    setIsAllDays(false);
  }

  const filter: MonthFilter = { project: url.project, isStarsOnly: url.isStarsOnly };
  const shown = days.data && listOf(days.data, filter, day);
  const listed = shown ? [...shown.days.flatMap((d) => d.items), ...shown.fromCommits] : [];
  // An entry from a link can be hidden or from another month. Then it is read by itself.
  const inList = listed.find((item) => item.id === url.item);
  const single = useItem(url.item ?? '', url.item !== undefined && days.isSuccess && !days.isPlaceholderData && !inList);
  const open = url.item ? (inList ?? single.data) : undefined;

  if (days.isPending) return <TimelineSkeleton />;
  if (!days.data || !shown) {
    return <ErrorState title="Your work could not be loaded" error={days.error!} onRetry={() => void days.refetch()} />;
  }
  const month = url.month ?? days.data.month ?? undefined;
  if (!month || days.data.months.length === 0) {
    return (
      <EmptyState title="Nothing logged yet" className="desktop:p-7">
        <p>
          Use Claude Code, Codex CLI or Antigravity on a project, then run <code className="text-foreground">evdnt</code> in your
          terminal at the end of the day. Your work shows up here.
        </p>
        <AddingOlder />
      </EmptyState>
    );
  }

  const data = days.data;
  const shownMonth = days.isPlaceholderData ? (data.month ?? month) : month;
  const tabs = projectTabs(data);
  const project = data.projects.find((p) => p.id === url.project);
  const color = project ? projectColor(project) : 'var(--ac)';
  const visibleDays = isAllDays || day ? shown.days : shown.days.slice(0, FIRST_DAYS);
  const hiddenDays = shown.days.length - visibleDays.length;
  const fromCommits = day ? [] : shown.fromCommits;
  const firstListed = [...visibleDays.flatMap((d) => d.items), ...fromCommits][0];
  // On a wide screen there is always something to read: without a choice, the newest entry.
  const beside = url.item ? open : firstListed;
  const itemError = url.item && !inList && single.error;
  const dates = monthDates(data, shownMonth, status?.lastRunAt ?? null);

  const pickProject = (id: string | undefined) =>
    void navigate(url.urlWith({ month: shownMonth, project: id, item: undefined }), { replace: true, preventScrollReset: true });
  const pickDay = (date: string | undefined) => {
    setDay(date);
    const first = date && entriesOf(data).find((e) => e.date === date && matches(e.item, filter));
    url.replace({ month: shownMonth, item: first ? first.item.id : undefined });
  };
  const panelProps = {
    onStartEdit: () => url.replace({ month: shownMonth, item: (open ?? beside)?.id }),
    onHidden: () => (isPhone ? url.goBack() : url.replace({ month: shownMonth, item: undefined })),
  };
  const onPanelKey = (event: KeyboardEvent) => {
    // Escape goes back to the row in the list, unless something is being typed.
    if (event.key !== 'Escape' || (event.target as HTMLElement).closest('form, [role=alertdialog]')) return;
    if (beside) document.getElementById(rowId(beside.id))?.focus();
  };

  return (
    <>
      <MonthHeader
        data={data}
        month={shownMonth}
        url={url}
        onReplay={replay.canPlay ? () => replay.play(dates.length) : undefined}
        replayDay={replay.until}
      />
      <ProjectBar tabs={tabs} selected={url.project} onPick={pickProject} />
      <MonthChart
        key={shownMonth}
        data={data}
        month={shownMonth}
        filter={filter}
        day={day}
        onPickDay={pickDay}
        until={replay.until}
        color={color}
      />
      <StaleNote error={days.error} />
      <div
        aria-busy={days.isPlaceholderData}
        className={cn('flex flex-wrap items-stretch transition-opacity', days.isPlaceholderData && 'opacity-60')}
      >
        <div className="flex min-w-0 flex-[1_1_400px] flex-col gap-[22px] desktop:px-7 desktop:pt-6 desktop:pb-8 phone:basis-full phone:pt-6">
          <AddingOlder />
          {day && (
            <Button className="self-start" onClick={() => pickDay(undefined)}>
              Show every day
            </Button>
          )}
          {visibleDays.length + fromCommits.length === 0 ? (
            <EmptyState title={`No work in ${monthTitle(shownMonth)}`}>
              <p className="mb-5">No work matches these filters.</p>
              <Button asChild>
                <Link to="/">Show all work</Link>
              </Button>
            </EmptyState>
          ) : (
            <DayList
              days={visibleDays}
              fromCommits={fromCommits}
              month={shownMonth}
              url={url}
              selectedId={beside?.id}
              onOpenByKeyboard={() => panel.current?.focus()}
            />
          )}
          {hiddenDays > 0 && (
            <Button className="self-start" onClick={() => setIsAllDays(true)}>
              Show {plural(hiddenDays, 'earlier day', 'earlier days')}
            </Button>
          )}
          {(isAllDays || hiddenDays === 0) && !day && <PreviousMonth previous={previousMonth(data, shownMonth)} url={url} />}
        </div>

        {!isPhone && (beside || url.item) && (
          // As high as the window, so that Copy and Edit are always in view.
          <article
            ref={panel}
            tabIndex={-1}
            aria-label="Open entry"
            onKeyDown={onPanelKey}
            className="min-w-0 flex-[1.45_1_460px] border-l outline-none"
          >
            <div className="sticky top-0 flex max-h-[calc(100dvh-16px)] flex-col pt-2">
              {beside ? (
                <ItemPanel key={beside.id} item={beside} {...panelProps} />
              ) : (
                <ItemPlaceholder error={itemError || undefined} onRetry={() => void single.refetch()} />
              )}
            </div>
          </article>
        )}
      </div>

      {isPhone && (
        <PhoneItem
          isOpen={url.item !== undefined}
          item={open}
          onClose={url.goBack}
          error={itemError || undefined}
          onRetry={() => void single.refetch()}
          backName={monthTitle(shownMonth)}
          panelProps={panelProps}
        />
      )}
    </>
  );
}

/** The days and entries the filters leave, newest first. A picked day is shown alone. */
function listOf(data: DaysReply, filter: MonthFilter, day: string | undefined): Pick<DaysReply, 'days' | 'fromCommits'> {
  return {
    days: data.days
      .filter((d) => !day || d.date === day)
      .map((d) => ({
        ...d,
        items: d.items.filter((item) => matches(item, filter)),
        projects: d.projects.filter((p) => !filter.project || p.project.id === filter.project),
      }))
      .filter((d) => d.items.length > 0),
    fromCommits: data.fromCommits.filter((item) => matches(item, filter)),
  };
}

/** Builds the month day by day, one day every 130 ms. Not offered with reduced motion. */
function useReplay() {
  const [until, setUntil] = useState<number>();
  const timer = useRef<ReturnType<typeof setInterval>>(undefined);
  useEffect(() => () => clearInterval(timer.current), []);
  return {
    canPlay: !prefersLessMotion(),
    until,
    play: (days: number) => {
      clearInterval(timer.current);
      let day = 0;
      setUntil(0);
      timer.current = setInterval(() => {
        day += 1;
        if (day >= days) {
          clearInterval(timer.current);
          setUntil(undefined);
        } else {
          setUntil(day);
        }
      }, 130);
    },
  };
}

interface PhoneItemProps {
  isOpen: boolean;
  item: WorkItem | undefined;
  error: Error | undefined;
  onRetry: () => void;
  onClose: () => void;
  backName: string;
  panelProps: { onStartEdit: () => void; onHidden: () => void };
}

/** The entry over the whole screen. The dialog keeps the keyboard and screen readers inside it. */
function PhoneItem({ isOpen, item, error, onRetry, onClose, backName, panelProps }: PhoneItemProps) {
  const back = { name: backName, go: onClose };
  const focus = useReturnFocus();
  return (
    <Dialog.Root open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Content
          aria-describedby={undefined}
          {...focus}
          // A tap on a message such as “Saved” is not a reason to close the entry.
          onInteractOutside={(event) => event.preventDefault()}
          className="fixed inset-0 z-[15] flex flex-col bg-background outline-none"
        >
          <Dialog.Title className="sr-only">{item?.title ?? 'Entry'}</Dialog.Title>
          {item ? (
            <ItemPanel key={item.id} item={item} back={back} {...panelProps} />
          ) : (
            <>
              <Button variant="ghost" className="m-2 self-start px-3" onClick={onClose}>
                {backName}
              </Button>
              <ItemPlaceholder error={error} onRetry={onRetry} />
            </>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function ItemPlaceholder({ error, onRetry }: { error: Error | undefined; onRetry: () => void }) {
  if (error) {
    const isGone = error instanceof ApiError && (error.status === 404 || error.status === 400);
    return (
      <div className="p-6">
        {isGone ? (
          <EmptyState title="This entry does not exist">
            <p>The link is wrong, or evdnt has written this day again since then. Pick another entry from the list.</p>
          </EmptyState>
        ) : (
          <ErrorState title="This entry could not be opened" error={error} onRetry={onRetry} />
        )}
      </div>
    );
  }
  return (
    <div role="status" aria-label="Loading the entry" className="flex flex-col gap-4 p-7">
      <Skeleton className="h-5 w-40" />
      <Skeleton className="h-8 w-4/5" />
      <Skeleton className="h-20" />
      <Skeleton className="h-20" />
    </div>
  );
}

function TimelineSkeleton() {
  return (
    <div role="status" aria-label="Loading your work" className="desktop:p-7">
      <Skeleton className="h-8 w-40" />
      <Skeleton className="mt-6 h-[62px] w-full max-w-115 rounded-xl" />
      <div className="mt-6 flex gap-8">
        <div className="flex min-w-0 flex-[1_1_360px] flex-col gap-3">
          {Array.from({ length: 7 }, (_, i) => (
            <Skeleton key={i} className="h-14" />
          ))}
        </div>
        <Skeleton className="h-150 min-w-0 flex-[1.4_1_440px] rounded-2xl phone:hidden" />
      </div>
    </div>
  );
}
