import type { WorkItem } from '@evdnt/server/types';
import { Dialog } from 'radix-ui';
import { useRef, type KeyboardEvent } from 'react';
import { Link } from 'react-router';
import { AddingOlder } from '@/components/adding-older';
import { EmptyState, ErrorState, Skeleton, StaleNote } from '@/components/states';
import { Button } from '@/components/ui/button';
import { ApiError } from '@/lib/api';
import { monthTitle } from '@/lib/dates';
import { useDays, useItem } from '@/lib/queries';
import { usePageTitle } from '@/lib/use-page-title';
import { useReturnFocus } from '@/lib/use-return-focus';
import { useIsPhone } from '@/lib/use-phone';
import { cn } from '@/lib/utils';
import { DayList, rowId } from './day-list';
import { ItemPanel } from './item-panel';
import { MonthHeader, previousMonth } from './month-header';
import { PreviousMonth } from './previous-month';
import { ProjectFilter } from './project-filter';
import { useTimelineUrl } from './use-timeline-url';

/** The first screen: one month of work, and one entry beside it or, on phones, over it. */
export function TimelinePage() {
  const url = useTimelineUrl();
  const isPhone = useIsPhone();
  const panel = useRef<HTMLElement>(null);
  const days = useDays({ month: url.month, project: url.project });
  usePageTitle('Timeline');

  const listed = days.data ? [...days.data.days.flatMap((day) => day.items), ...days.data.fromCommits] : [];
  // An entry from a link can be hidden or from another month. Then it is read by itself.
  const inList = listed.find((item) => item.id === url.item);
  const single = useItem(url.item ?? '', url.item !== undefined && days.isSuccess && !days.isPlaceholderData && !inList);
  const open = url.item ? (inList ?? single.data) : undefined;

  if (days.isPending) return <TimelineSkeleton />;
  if (!days.data) {
    return <ErrorState title="Your work could not be loaded" error={days.error!} onRetry={() => void days.refetch()} />;
  }
  // Without work in a filtered project there is no month to show, but the filter has to stay.
  const month = url.month ?? days.data.month ?? undefined;
  if (!month || (days.data.months.length === 0 && !url.project)) {
    return (
      <EmptyState title="Nothing logged yet">
        <p>
          Use Claude Code, Codex CLI or Antigravity on a project, then run <code className="text-foreground">evdnt</code> in your terminal at
          the end of the day. Your work shows up here.
        </p>
        <AddingOlder />
      </EmptyState>
    );
  }

  const shownMonth = days.isPlaceholderData ? (days.data.month ?? month) : month;
  // On a wide screen there is always something to read: without a choice, the newest entry.
  const beside = url.item ? open : listed[0];
  const itemError = url.item && !inList && single.error;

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
      <MonthHeader data={days.data} month={shownMonth} url={url} />
      <ProjectFilter projects={days.data.projects} month={shownMonth} url={url} />
      <StaleNote error={days.error} />
      <div
        aria-busy={days.isPlaceholderData}
        className={cn('mt-6 flex items-start gap-8 transition-opacity', days.isPlaceholderData && 'opacity-60')}
      >
        <div className="min-w-0 flex-[1_1_360px]">
          {days.data.days.length + days.data.fromCommits.length === 0 ? (
            <EmptyState title={`No work in ${monthTitle(shownMonth)}`}>
              {url.project && <p className="mb-5">The project filter can hide work from other projects.</p>}
              <Button asChild>
                <Link to="/">Show all work</Link>
              </Button>
            </EmptyState>
          ) : (
            <DayList
              days={days.data.days}
              fromCommits={days.data.fromCommits}
              month={shownMonth}
              url={url}
              selectedId={beside?.id}
              onOpenByKeyboard={() => panel.current?.focus()}
            />
          )}
          <PreviousMonth previous={previousMonth(days.data, shownMonth)} url={url} />
        </div>

        {!isPhone && (beside || url.item) && (
          // As high as fits under the month header, so that Copy and Edit are always in view.
          <article
            ref={panel}
            tabIndex={-1}
            aria-label="Open entry"
            onKeyDown={onPanelKey}
            className="sticky top-6 flex max-h-[max(420px,calc(100dvh-230px))] min-w-0 flex-[1.4_1_440px] flex-col overflow-hidden rounded-2xl border bg-card shadow-panel"
          >
            {beside ? (
              <ItemPanel key={beside.id} item={beside} {...panelProps} />
            ) : (
              <ItemPlaceholder error={itemError || undefined} onRetry={() => void single.refetch()} />
            )}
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
    <div role="status" aria-label="Loading your work">
      <Skeleton className="h-10 w-52" />
      <Skeleton className="mt-2 h-5 w-72 max-w-full" />
      <Skeleton className="mt-6 h-[46px] w-90 max-w-full rounded-xl" />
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
