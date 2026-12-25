import type { DaysReply } from '@evdnt/server/types';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { monthTitle, plural } from '@/lib/dates';
import { BlockStrip } from './block-strip';
import type { TimelineUrl } from './use-timeline-url';

/** The month with its totals, the buttons to other months, and the block strip. */
export function MonthHeader({ data, month, url }: { data: DaysReply; month: string; url: TimelineUrl }) {
  const { items, activeDays } = data.totals;
  // Months without work are skipped. `months` is sorted newest first.
  const previous = data.months.find((m) => m.month < month)?.month;
  const next = data.months.findLast((m) => m.month > month)?.month;
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-5">
      <div className="phone:w-full">
        <div className="flex items-center gap-3 phone:justify-between">
          <h1 aria-live="polite" className="text-[34px] leading-[1.15] font-semibold tracking-[-.02em] phone:text-[28px]">
            {monthTitle(month)}
          </h1>
          <div className="-my-2.5 flex">
            <MonthButton label="Previous month" month={previous} url={url}>
              <ChevronLeft aria-hidden />
            </MonthButton>
            <MonthButton label="Next month" month={next} url={url}>
              <ChevronRight aria-hidden />
            </MonthButton>
          </div>
        </div>
        <p className="mt-1.5 text-muted-foreground">
          {plural(items, 'piece', 'pieces')} of work across {plural(activeDays, 'day', 'days')}
        </p>
      </div>
      <BlockStrip data={data} month={month} />
    </div>
  );
}

interface MonthButtonProps {
  label: string;
  /** Undefined when there is no more work in that direction. */
  month: string | undefined;
  url: TimelineUrl;
  children: React.ReactNode;
}

function MonthButton({ label, month, url, children }: MonthButtonProps) {
  if (!month) {
    return (
      <Button variant="ghost" size="icon" aria-label={label} disabled>
        {children}
      </Button>
    );
  }
  return (
    <Button variant="ghost" size="icon" asChild>
      <Link to={url.urlWith({ month, item: undefined })} aria-label={`${label}, ${monthTitle(month)}`} title={monthTitle(month)}>
        {children}
      </Link>
    </Button>
  );
}
