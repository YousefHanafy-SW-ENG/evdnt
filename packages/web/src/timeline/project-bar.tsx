import { ChevronDown } from 'lucide-react';
import { useEffect } from 'react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { projectColor } from '@/lib/project-color';
import type { ProjectTab } from './month-work';

/** Five places: all work and the busiest projects. More projects than that go in a menu. */
const PLACES = 5;

interface ProjectBarProps {
  tabs: ProjectTab[];
  /** A project id, or undefined for all work. */
  selected: string | undefined;
  onPick: (project: string | undefined) => void;
}

/** All work and one tab per project, with its count and the change from last month. Keys 1 to 5 pick them. */
export function ProjectBar({ tabs, selected, onPick }: ProjectBarProps) {
  const hasMore = tabs.length > PLACES;
  const shown = hasMore ? tabs.slice(0, PLACES - 1) : tabs;
  const rest = hasMore ? tabs.slice(PLACES - 1) : [];
  const inRest = rest.find((tab) => tab.project?.id === selected);
  const places = shown.length + (hasMore ? 1 : 0);
  const index = inRest ? PLACES - 1 : Math.max(0, shown.findIndex((tab) => tab.project?.id === selected));
  const picked = inRest ?? shown[index];
  const color = picked?.project ? projectColor(picked.project) : 'var(--ac)';

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || isTyping(event.target)) return;
      const number = Number(event.key);
      if (!Number.isInteger(number) || number < 1 || number > shown.length) return;
      onPick(shown[number - 1]!.project?.id);
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [shown, onPick]);

  return (
    <div className="overflow-x-auto desktop:px-7 desktop:pt-1">
      <div
        role="group"
        aria-label="Project"
        className="relative grid min-w-[680px] rounded-[14px] bg-ground p-1 phone:min-w-0 phone:grid-flow-col phone:auto-cols-[minmax(150px,1fr)]"
        style={{ gridTemplateColumns: `repeat(${places}, minmax(0, 1fr))` }}
      >
        <span
          aria-hidden
          className="block-move absolute top-1 bottom-1 left-1 rounded-[10px] bg-nav"
          style={{
            width: `calc((100% - 8px) / ${places})`,
            transform: `translateX(${index * 100}%)`,
            boxShadow: `inset 0 -3px 0 ${color}`,
          }}
        />
        {shown.map((tab, i) => (
          <Tab key={tab.project?.id ?? 'all'} tab={tab} number={i + 1} isOn={tab === picked} onClick={() => onPick(tab.project?.id)} />
        ))}
        {hasMore && <MoreTab rest={rest} picked={inRest} onPick={onPick} />}
      </div>
    </div>
  );
}

function Tab({ tab, number, isOn, onClick }: { tab: ProjectTab; number: number; isOn: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={isOn}
      aria-keyshortcuts={String(number)}
      onClick={onClick}
      className="relative flex min-h-15 flex-col justify-center rounded-[10px] px-3.5 pt-2 pb-2.5 text-left hover:brightness-110"
    >
      <TabTitle tab={tab} />
      <span className="truncate text-[13px] text-muted-foreground">{tab.note}</span>
    </button>
  );
}

function TabTitle({ tab }: { tab: ProjectTab }) {
  return (
    <span className="flex items-center gap-2 font-semibold">
      <span
        aria-hidden
        className="size-[9px] flex-none rounded-[3px]"
        style={{ background: tab.project ? projectColor(tab.project) : 'var(--tx)' }}
      />
      <span className="min-w-0 flex-1 truncate">{tab.project?.name ?? 'All work'}</span>
      <span className="tabular-nums">{tab.count}</span>
    </span>
  );
}

function MoreTab({
  rest,
  picked,
  onPick,
}: {
  rest: ProjectTab[];
  picked: ProjectTab | undefined;
  onPick: (project: string | undefined) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="relative flex min-h-15 flex-col justify-center rounded-[10px] px-3.5 pt-2 pb-2.5 text-left hover:brightness-110">
        {picked ? (
          <TabTitle tab={picked} />
        ) : (
          <span className="flex items-center gap-2 font-semibold">
            <span className="min-w-0 flex-1">More</span>
            <span className="tabular-nums">{rest.reduce((total, tab) => total + tab.count, 0)}</span>
          </span>
        )}
        <span className="flex items-center gap-1 text-[13px] text-muted-foreground">
          {picked ? picked.note : `${rest.length} more projects`}
          <ChevronDown size={14} aria-hidden />
        </span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuRadioGroup value={picked?.project?.id ?? ''} onValueChange={(id) => onPick(id)}>
          {rest.map((tab) => (
            <DropdownMenuRadioItem key={tab.project!.id} value={tab.project!.id}>
              {tab.project!.name}
              <span className="flex-1 text-right text-sm font-normal text-muted-foreground tabular-nums">{tab.count}</span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || !!target.closest('[role=dialog]');
}
