import type { Day, WorkItem } from '@evdnt/server/types';
import { useEffect, useRef, type MouseEvent } from 'react';
import { Link } from 'react-router';
import { ProjectDot } from '@/components/project-dot';
import { dayTitle, monthTitle } from '@/lib/dates';
import { useIsAddingOlder } from '@/lib/queries';
import { itemMeta } from './item-meta';
import type { TimelineUrl } from './use-timeline-url';

interface DayListProps {
  days: Day[];
  /** Entries of this month that belong to no exact day. */
  fromCommits: WorkItem[];
  month: string;
  url: TimelineUrl;
  /** The entry that is open beside the list. */
  selectedId: string | undefined;
  /** Someone opened an entry with the keyboard, so the focus should follow. */
  onOpenByKeyboard: () => void;
}

export function DayList({ days, fromCommits, ...list }: DayListProps) {
  const { month, url } = list;
  // After a refresh, or from a link or a search, the open entry can be far down the list. The list of
  // another month can come later than the address, so this waits until the row is there.
  const scrolledTo = useRef<string>(undefined);
  useEffect(() => {
    if (!url.item || url.item === scrolledTo.current) return;
    const row = document.getElementById(rowId(url.item));
    if (!row) return;
    if (!url.isFromList) row.scrollIntoView({ block: 'nearest' });
    scrolledTo.current = url.item;
  }, [url.item, url.isFromList, days, fromCommits]);

  return (
    <div className="flex flex-col gap-6">
      {days.map((day) => (
        <section key={day.date}>
          <h2 className="text-base font-semibold">{dayTitle(day.date)}</h2>
          <DaySummary day={day} />
          <ItemList items={day.items} {...list} />
        </section>
      ))}
      {fromCommits.length > 0 && (
        <section>
          <h2 className="text-base font-semibold">Earlier in {monthTitle(month)}, from commits</h2>
          <p className="mt-0.5 text-[15px] text-muted-foreground">
            There are no sessions left from this time. evdnt wrote these from a whole month of commits, so they have no
            exact day.
          </p>
          <ItemList items={fromCommits} {...list} />
        </section>
      )}
    </div>
  );
}

type ItemListProps = Omit<DayListProps, 'days' | 'fromCommits'> & { items: WorkItem[] };

function ItemList({ items, month, url, selectedId, onOpenByKeyboard }: ItemListProps) {
  return (
    <ul className="-mx-3 mt-2 flex flex-col gap-0.5">
      {items.map((item) => (
        <li key={item.id}>
          <ItemRow
            item={item}
            to={url.urlWith({ month, item: item.id })}
            isSelected={item.id === selectedId}
            // A click with the mouse has a detail of 1 or more; Enter has 0.
            onClick={(event) => event.detail === 0 && onOpenByKeyboard()}
          />
        </li>
      ))}
    </ul>
  );
}

export const rowId = (itemId: string) => `entry-${itemId}`;

function DaySummary({ day }: { day: Day }) {
  const written = day.projects.filter((p) => p.summary);
  const unfinished = day.projects.filter((p) => p.unfinished);
  const isAddingOlder = useIsAddingOlder();
  return (
    <div className="mt-0.5 text-[15px] text-muted-foreground">
      {written.map(({ project, summary }) => (
        <p key={project.id}>
          {written.length > 1 && <span className="font-medium">{project.name}: </span>}
          {summary}
        </p>
      ))}
      {unfinished.map(({ project, unfinished: reason }) => (
        <p key={project.id}>
          {project.name} has no new text yet: {reason}
          {!isAddingOlder && ' The next evdnt tries again.'}
        </p>
      ))}
      {day.items.length === 0 && written.length + unfinished.length === 0 && <p>No entries on this day.</p>}
    </div>
  );
}

interface ItemRowProps {
  item: WorkItem;
  to: string;
  isSelected: boolean;
  onClick: (event: MouseEvent) => void;
}

function ItemRow({ item, to, isSelected, onClick }: ItemRowProps) {
  return (
    <Link
      id={rowId(item.id)}
      to={to}
      state={{ fromList: true }}
      preventScrollReset
      onClick={onClick}
      aria-current={isSelected ? 'true' : undefined}
      className="flex min-h-15 scroll-my-24 items-center gap-3 rounded-xl px-3 py-2 transition-colors duration-100 hover:bg-accent desktop:aria-[current]:bg-accent"
    >
      <ProjectDot project={item.project} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-medium break-words">{item.title}</span>
        <span className="text-sm text-muted-foreground">{itemMeta(item)}</span>
      </span>
      {item.star && <StarMark />}
    </Link>
  );
}

function StarMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" role="img" aria-label="Star story" className="shrink-0 fill-star-fill">
      <path d="M10 1.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L10 14.9l-5.200 2.800 1-5.900L1.500 7.700l5.900-.8z" />
    </svg>
  );
}
