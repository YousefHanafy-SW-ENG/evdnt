import type { ToolStatus } from '@evdnt/server/types';
import { BookOpen, CalendarDays, ChartColumn, Ellipsis, FileText, Folder, Mic, Search, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { SearchDialog, useSearchShortcut } from '@/search/search-dialog';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { lastRunText } from '@/lib/dates';
import { useRefreshWhileAdding, useStatus } from '@/lib/queries';
import { cn } from '@/lib/utils';
import { TOOL_LABELS } from '@/timeline/item-meta';
import { ThemeMenu } from './theme-menu';
import { Button } from './ui/button';
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from './ui/sheet';

interface Screen {
  path: string;
  name: string;
  /** For the tabs on phones. Screens without one are in the More sheet. */
  tab?: string;
  icon: LucideIcon;
  /** The screens that use the work, under their own heading in the menu. */
  isToUse?: boolean;
}

const SCREENS: Screen[] = [
  { path: '/', name: 'Timeline', tab: 'Timeline', icon: CalendarDays },
  { path: '/projects', name: 'Projects', icon: Folder },
  { path: '/year', name: 'Your year', icon: ChartColumn },
  { path: '/interview', name: 'Interview prep', tab: 'Interview', icon: Mic, isToUse: true },
  { path: '/bullets', name: 'Resume bullets', tab: 'Bullets', icon: FileText, isToUse: true },
  { path: '/reports', name: 'Reports', tab: 'Reports', icon: BookOpen, isToUse: true },
];

const SHORTCUT = /Mac|iPhone|iPad/.test(navigator.userAgent) ? '⌘K' : 'Ctrl K';
const ICON_BUTTON =
  'grid size-10 place-items-center rounded-[9px] text-muted-foreground transition-colors hover:bg-nav hover:text-foreground';

/** What stays around every screen: the sidebar, or the top bar and the tabs on phones. */
export function Shell() {
  const [isSearching, setIsSearching] = useState(false);
  useSearchShortcut(() => setIsSearching(true));
  useRefreshWhileAdding();
  return (
    <div className="flex min-h-dvh bg-ground phone:flex-col phone:bg-background">
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-[9px] focus:bg-nav focus:px-4 focus:py-2.5"
      >
        Skip to the content
      </a>
      <header className="sticky top-0 flex shrink-0 desktop:h-dvh desktop:w-[236px] desktop:flex-col desktop:gap-3.5 desktop:overflow-y-auto desktop:px-3 desktop:py-4 phone:z-10 phone:border-b phone:bg-background phone:py-2 phone:pr-3.5 phone:pl-2">
        <div className="flex flex-1 items-center justify-between desktop:flex-none desktop:pl-2">
          <Link to="/" className="flex min-h-10 items-center gap-[9px] rounded-[9px] text-lg font-[650] phone:px-2.5">
            <Logo />
            evdnt
          </Link>
          <div className="flex">
            <button
              type="button"
              aria-label="Search"
              title={`Search, ${SHORTCUT}`}
              aria-keyshortcuts="Meta+K Control+K"
              onClick={() => setIsSearching(true)}
              className={ICON_BUTTON}
            >
              <Search size={17} strokeWidth={1.7} aria-hidden />
            </button>
            <ThemeMenu className={ICON_BUTTON} />
          </div>
        </div>
        <nav aria-label="Main" className="flex flex-col gap-0.5 phone:hidden">
          {SCREENS.filter((screen) => !screen.isToUse).map((screen) => (
            <MenuLink key={screen.path} screen={screen} />
          ))}
          <span className="px-2.5 pt-[18px] pb-1 text-[13px] text-muted-foreground">Put it to work</span>
          {SCREENS.filter((screen) => screen.isToUse).map((screen) => (
            <MenuLink key={screen.path} screen={screen} />
          ))}
        </nav>
        <RunStatus className="mt-auto px-2.5 pb-1.5 phone:hidden" />
      </header>
      <main
        id="content"
        tabIndex={-1}
        className="min-w-0 flex-1 bg-background outline-none desktop:m-2 desktop:ml-0 desktop:rounded-[14px] phone:px-[18px] phone:pt-[22px] phone:pb-[116px]"
      >
        <Outlet />
      </main>
      <TabBar />
      <SearchDialog isOpen={isSearching} onClose={() => setIsSearching(false)} />
    </div>
  );
}

/** Both files are on the page and CSS shows one, so the right one is there from the first paint. */
function Logo() {
  return (
    <>
      <img src="/logo-light.svg" alt="" width={21} height={31} className="h-[31px] w-[21px] dark:hidden" />
      <img src="/logo-dark.svg" alt="" width={21} height={31} className="hidden h-[31px] w-[21px] dark:block" />
    </>
  );
}

function MenuLink({ screen, onClick, isLarge }: { screen: Screen; onClick?: () => void; isLarge?: boolean }) {
  const { path, name, icon: Icon } = screen;
  return (
    <NavLink
      to={path}
      end
      onClick={onClick}
      className={cn(
        'flex min-h-10 items-center gap-[11px] rounded-[9px] px-2.5 font-medium whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground aria-[current=page]:bg-nav aria-[current=page]:text-foreground',
        isLarge && 'min-h-[54px]',
      )}
    >
      <Icon size={isLarge ? 22 : 17} strokeWidth={1.7} aria-hidden />
      {name}
    </NavLink>
  );
}

const TAB =
  'flex min-h-[52px] flex-col items-center justify-center gap-[3px] rounded-xl text-xs font-medium text-muted-foreground aria-[current=page]:text-primary';

function TabBar() {
  const [isOpen, setIsOpen] = useState(false);
  const { pathname } = useLocation();
  const isInMore = SCREENS.some((screen) => !screen.tab && screen.path === pathname);
  return (
    <nav
      aria-label="Tabs"
      className="fixed inset-x-0 bottom-0 z-[11] grid grid-cols-5 border-t bg-card px-1.5 pt-1.5 pb-[max(14px,env(safe-area-inset-bottom))] desktop:hidden"
    >
      {SCREENS.map(
        ({ path, tab, icon: Icon }) =>
          tab && (
            <NavLink key={path} to={path} end className={TAB}>
              <Icon size={22} strokeWidth={1.75} aria-hidden />
              {tab}
            </NavLink>
          ),
      )}
      <Sheet open={isOpen} onOpenChange={setIsOpen}>
        <SheetTrigger className={TAB} aria-current={isInMore ? 'page' : undefined}>
          <Ellipsis size={22} strokeWidth={1.75} aria-hidden />
          More
        </SheetTrigger>
        <SheetContent className="animate-in-up">
          <SheetTitle className="sr-only">More</SheetTitle>
          <nav aria-label="More screens">
            {SCREENS.filter((screen) => !screen.tab).map((screen) => (
              <MenuLink key={screen.path} screen={screen} isLarge onClick={() => setIsOpen(false)} />
            ))}
          </nav>
          <RunStatus className="mx-3 mt-2.5" />
        </SheetContent>
      </Sheet>
    </nav>
  );
}

/** One line per tool evdnt found, what waits and how to fix it, then the last run. */
function RunStatus({ className }: { className: string }) {
  const { data } = useStatus();
  if (!data?.lastRunAt && !data?.tools.length) return null;
  return (
    <section aria-label="Last run" className={cn('flex flex-col gap-1.5 text-[13px] text-muted-foreground', className)}>
      {data.tools.map((tool) => (
        <ToolLine key={tool.tool} status={tool} />
      ))}
      {data.lastRunAt && <span>Last run {lastRunText(data.lastRunAt)}</span>}
    </section>
  );
}

function ToolLine({ status }: { status: ToolStatus }) {
  const name = TOOL_LABELS[status.tool];
  if (status.waitingDays === 0) {
    return (
      <span className="flex items-center gap-2">
        <Square color="var(--p2)" />
        {name} is up to date
      </span>
    );
  }
  const days = status.waitingDays === 1 ? '1 day is waiting.' : `${status.waitingDays} days are waiting.`;
  return (
    <>
      <span className="flex items-center gap-2 text-star">
        <Square color="var(--sf)" />
        {name} {stateOf(status.reason)}
      </span>
      <span>
        {days} {status.reason && <Reason text={status.reason} />}
      </span>
    </>
  );
}

const Square = ({ color }: { color: string }) => (
  <span aria-hidden className="size-[7px] flex-none rounded-[3px]" style={{ background: color }} />
);

function stateOf(reason: string | null): string {
  if (!reason) return 'has days waiting';
  if (/not signed in|signed out|sign in/i.test(reason)) return 'is signed out';
  if (/not installed/i.test(reason)) return 'is not installed';
  if (/limit/i.test(reason)) return 'is at its limit';
  return 'has days waiting';
}

/** The reason as the run wrote it. Commands in backticks stand out, as in the terminal. */
function Reason({ text }: { text: string }) {
  return text.split('`').map((part, i) =>
    i % 2 === 1 ? (
      <span key={i} className="text-foreground">
        {part}
      </span>
    ) : (
      part
    ),
  );
}


