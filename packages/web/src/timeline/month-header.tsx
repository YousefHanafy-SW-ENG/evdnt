import type { DaysReply } from '@evdnt/server/types';
import { ChevronLeft, ChevronRight, Play } from 'lucide-react';
import { Link } from 'react-router';
import { PageHeader } from '@/components/page-header';
import { monthTitle } from '@/lib/dates';
import { MonthMenu } from './month-menu';
import { StarsFilter } from './project-filter';
import type { TimelineUrl } from './use-timeline-url';

/** Months without work are skipped. `months` is sorted newest first. */
export const previousMonth = ({ months }: DaysReply, month: string) => months.find((m) => m.month < month);

interface MonthHeaderProps {
  data: DaysReply;
  month: string;
  url: TimelineUrl;
  /** Undefined with reduced motion, which hides Replay. */
  onReplay: (() => void) | undefined;
  /** While replaying, the day that is shown. */
  replayDay: number | undefined;
}

/** The month, the buttons to other months, Replay and the Stars filter. */
export function MonthHeader({ data, month, url, onReplay, replayDay }: MonthHeaderProps) {
  const previous = previousMonth(data, month)?.month;
  const next = data.months.findLast((m) => m.month > month)?.month;
  // In a new log there is no other month to go to yet.
  const hasOthers = previous !== undefined || next !== undefined;
  return (
    <PageHeader
      title={<span aria-live="polite">{hasOthers ? <MonthMenu months={data.months} month={month} url={url} /> : monthTitle(month)}</span>}
      beside={
        hasOthers && (
          <>
            <MonthButton label="Previous month" month={previous} url={url}>
              <ChevronLeft size={18} strokeWidth={1.7} aria-hidden />
            </MonthButton>
            {next && (
              <MonthButton label="Next month" month={next} url={url}>
                <ChevronRight size={18} strokeWidth={1.7} aria-hidden />
              </MonthButton>
            )}
          </>
        )
      }
    >
      {onReplay && (
        <button
          type="button"
          onClick={onReplay}
          className="inline-flex min-h-10 min-w-[150px] items-center justify-center gap-2 rounded-[9px] bg-secondary px-3.5 font-medium whitespace-nowrap tabular-nums transition-[filter] hover:brightness-110"
        >
          <Play size={15} strokeWidth={1.7} aria-hidden />
          {replayDay === undefined ? 'Replay month' : `Day ${replayDay}`}
        </button>
      )}
      <StarsFilter month={month} url={url} />
    </PageHeader>
  );
}

interface MonthButtonProps {
  label: string;
  /** Undefined when there is no more work in that direction. */
  month: string | undefined;
  url: TimelineUrl;
  children: React.ReactNode;
}

const ICON = 'grid size-10 place-items-center rounded-[9px] text-muted-foreground transition-colors';

function MonthButton({ label, month, url, children }: MonthButtonProps) {
  if (!month) {
    return (
      <button type="button" aria-label={label} disabled className={`${ICON} opacity-40`}>
        {children}
      </button>
    );
  }
  return (
    <Link
      to={url.urlWith({ month, item: undefined })}
      aria-label={`${label}, ${monthTitle(month)}`}
      title={monthTitle(month)}
      className={`${ICON} hover:bg-secondary hover:text-foreground`}
    >
      {children}
    </Link>
  );
}
