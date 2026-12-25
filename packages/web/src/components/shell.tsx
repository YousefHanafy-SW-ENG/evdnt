import {
  BookOpen,
  CalendarDays,
  ChartColumn,
  CircleCheck,
  Ellipsis,
  FileText,
  Folder,
  LogOut,
  Mic,
  Search,
  type LucideIcon,
} from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { SearchDialog, useSearchShortcut } from '@/search/search-dialog';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { AccessGate } from '@/login/access-gate';
import { setAccess } from '@/lib/access';
import { logOut } from '@/lib/api';
import { lastRunText } from '@/lib/dates';
import { useStatus } from '@/lib/queries';
import { cn } from '@/lib/utils';
import { Logo } from './logo';
import { ThemeMenu } from './theme-menu';
import { Button } from './ui/button';
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from './ui/sheet';

interface Screen {
  path: string;
  name: string;
  /** For the tabs on phones. Screens without one are in the More sheet. */
  tab?: string;
  icon: LucideIcon;
}

const SCREENS: Screen[] = [
  { path: '/', name: 'Timeline', tab: 'Timeline', icon: CalendarDays },
  { path: '/projects', name: 'Projects', icon: Folder },
  { path: '/interview', name: 'Interview prep', tab: 'Interview', icon: Mic },
  { path: '/bullets', name: 'Resume bullets', tab: 'Bullets', icon: FileText },
  { path: '/reports', name: 'Reports', tab: 'Reports', icon: BookOpen },
  { path: '/stats', name: 'Stats', icon: ChartColumn },
];

const SHORTCUT = /Mac|iPhone|iPad/.test(navigator.userAgent) ? '⌘K' : 'Ctrl K';

/** What stays around every screen: the sidebar, or the top bar and the tabs on phones. */
export function Shell() {
  return (
    <AccessGate>
      <Layout />
    </AccessGate>
  );
}

function Layout() {
  const [isSearching, setIsSearching] = useState(false);
  useSearchShortcut(() => setIsSearching(true));
  return (
    <div className="flex min-h-dvh phone:flex-col">
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-[10px] focus:border focus:bg-card focus:px-4 focus:py-2.5"
      >
        Skip to the content
      </a>
      <header className="sticky top-0 flex shrink-0 bg-background desktop:h-dvh desktop:w-58 desktop:flex-col desktop:gap-[18px] desktop:overflow-y-auto desktop:border-r desktop:px-3.5 desktop:py-5 phone:z-10 phone:border-b phone:py-2 phone:pr-3.5 phone:pl-2">
        <div className="flex flex-1 items-center justify-between desktop:flex-none">
          <Link to="/" className="flex min-h-11 items-center gap-2.5 rounded-[10px] px-2.5 text-xl font-[650]">
            <Logo className="h-[37px] w-[25px]" />
            evdnt
          </Link>
          <ThemeMenu />
        </div>
        <Button
          aria-keyshortcuts="Meta+K Control+K"
          onClick={() => setIsSearching(true)}
          className="shrink-0 justify-start font-normal text-muted-foreground phone:ml-2 phone:w-11 phone:justify-center phone:border-transparent phone:bg-transparent phone:px-0"
        >
          <Search aria-hidden />
          <span className="flex-1 text-left phone:sr-only">Search</span>
          <kbd aria-hidden className="rounded-md border px-[7px] py-px font-sans text-[13px] phone:hidden">{SHORTCUT}</kbd>
        </Button>
        <nav aria-label="Main" className="flex flex-col gap-0.5 phone:hidden">
          {SCREENS.map((screen) => (
            <MenuLink key={screen.path} screen={screen} />
          ))}
        </nav>
        <div className="mt-auto flex flex-col gap-2 phone:hidden">
          <LogOutButton />
          <LastRun className="mx-3 mb-1 flex items-center gap-2" />
        </div>
      </header>
      <main
        id="content"
        tabIndex={-1}
        className="min-w-0 flex-1 px-[clamp(18px,3vw,44px)] pt-8 pb-16 outline-none phone:px-[18px] phone:pt-[22px] phone:pb-[116px]"
      >
        <Outlet />
      </main>
      <TabBar />
      <SearchDialog isOpen={isSearching} onClose={() => setIsSearching(false)} />
    </div>
  );
}

const MENU_ITEM =
  'flex min-h-11 items-center gap-3 rounded-[10px] px-3 font-medium whitespace-nowrap text-muted-foreground transition-colors hover:bg-accent hover:text-foreground aria-[current=page]:bg-accent aria-[current=page]:text-foreground';

function MenuLink({ screen, onClick, isLarge }: { screen: Screen; onClick?: () => void; isLarge?: boolean }) {
  const { path, name, icon: Icon } = screen;
  return (
    <NavLink
      to={path}
      end
      onClick={onClick}
      className={cn(MENU_ITEM, isLarge && 'min-h-[54px]')}
    >
      <Icon size={isLarge ? 22 : 18} strokeWidth={1.75} aria-hidden />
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
          <LogOutButton isLarge />
          <LastRun className="mx-3 mt-2.5" isPlain />
        </SheetContent>
      </Sheet>
    </nav>
  );
}

/** Only on a page with a password. */
function LogOutButton({ isLarge }: { isLarge?: boolean }) {
  const { data } = useStatus();
  const client = useQueryClient();
  if (!data?.canLogOut) return null;
  const leave = async () => {
    try {
      await logOut();
    } catch (error) {
      toast.error(`Not logged out. ${(error as Error).message}`);
      return;
    }
    setAccess({ state: 'login' });
    // Nothing of the log stays in the memory of the page.
    client.clear();
  };
  return (
    <button type="button" onClick={leave} className={cn(MENU_ITEM, 'w-full cursor-pointer', isLarge && 'min-h-[54px]')}>
      <LogOut size={isLarge ? 22 : 18} strokeWidth={1.75} aria-hidden />
      Log out
    </button>
  );
}

function LastRun({ className, isPlain }: { className: string; isPlain?: boolean }) {
  const { data } = useStatus();
  if (!data?.lastRunAt) return null;
  return (
    <p className={cn('text-sm text-muted-foreground', className)}>
      {!isPlain && <CircleCheck size={16} strokeWidth={1.75} className="shrink-0" aria-hidden />}
      Last run {lastRunText(data.lastRunAt)}
    </p>
  );
}
