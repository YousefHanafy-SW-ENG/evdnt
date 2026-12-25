import type { MonthCount } from '@evdnt/server/types';
import { ChevronDown } from 'lucide-react';
import { useNavigate } from 'react-router';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { monthName, monthTitle, plural } from '@/lib/dates';
import type { TimelineUrl } from './use-timeline-url';

/** The name of the month, which opens a list of every month with work. */
export function MonthMenu({ months, month, url }: { months: MonthCount[]; month: string; url: TimelineUrl }) {
  const navigate = useNavigate();
  // `months` is sorted newest first, and so are the years.
  const years = [...new Set(months.map((m) => m.month.slice(0, 4)))];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="-mx-2 -my-1 flex min-h-11 items-center gap-1.5 rounded-[10px] px-2 text-left transition-colors hover:bg-accent data-[state=open]:bg-accent">
        {monthTitle(month)}
        <ChevronDown size={22} strokeWidth={1.75} className="mt-1 shrink-0 text-muted-foreground" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="max-h-(--radix-dropdown-menu-content-available-height) w-72 max-w-[calc(100vw-20px)] overflow-y-auto"
      >
        <DropdownMenuRadioGroup
          value={month}
          onValueChange={(value) => void navigate(url.urlWith({ month: value, item: undefined }))}
        >
          {years.map((year) => (
            <DropdownMenuGroup key={year} aria-label={year}>
              <DropdownMenuLabel>{year}</DropdownMenuLabel>
              {months
                .filter((m) => m.month.startsWith(year))
                .map((m) => (
                  <DropdownMenuRadioItem key={m.month} value={m.month}>
                    {monthName(m.month)}{' '}
                    <span className="flex-1 text-right text-sm font-normal text-muted-foreground tabular-nums">
                      {plural(m.items, 'entry', 'entries')}
                    </span>
                  </DropdownMenuRadioItem>
                ))}
            </DropdownMenuGroup>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
