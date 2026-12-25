import type { MonthCount } from '@evdnt/server/types';
import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router';
import { monthTitle, plural } from '@/lib/dates';
import { startAtTop } from '@/lib/start-at-top';
import type { TimelineUrl } from './use-timeline-url';

/** The way on at the end of a month. */
export function PreviousMonth({ previous, url }: { previous: MonthCount | undefined; url: TimelineUrl }) {
  if (!previous) return null;
  return (
    <Link
      to={url.urlWith({ month: previous.month, item: undefined })}
      onClick={startAtTop}
      className="mt-6 flex min-h-15 items-center justify-between gap-3 rounded-xl border bg-card px-4 py-2 shadow-panel transition-colors hover:bg-accent"
    >
      <span className="flex min-w-0 flex-col">
        <span className="font-medium">Go to {monthTitle(previous.month)}</span>{' '}
        <span className="text-sm text-muted-foreground">{plural(previous.items, 'entry', 'entries')}</span>
      </span>
      <ArrowRight size={18} strokeWidth={1.75} className="shrink-0 text-muted-foreground" aria-hidden />
    </Link>
  );
}
