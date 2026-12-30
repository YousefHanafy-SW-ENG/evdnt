import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * The bar at the top of the sheet: the title, with buttons beside it (`beside`, such as the
 * previous month) and the screen's filters and actions on the right (`children`).
 */
export function PageHeader({
  title,
  beside,
  children,
}: {
  title: ReactNode;
  beside?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="flex min-h-16 flex-wrap items-center justify-between gap-x-5 gap-y-2 desktop:py-3 desktop:pr-4 desktop:pl-7 phone:mb-4">
      <div className="flex items-center gap-0.5">
        <h1 className="text-xl leading-[1.2] font-semibold tracking-[-0.015em] phone:text-[26px]">{title}</h1>
        {beside}
      </div>
      {children && <div className="flex flex-wrap items-center gap-1.5">{children}</div>}
    </header>
  );
}

/** The padding of the work under the bar, so every screen lines up with its title. */
export const SCREEN_BODY = 'desktop:px-7 desktop:pt-2 desktop:pb-10';

/** The body of a screen, under its bar. */
export function ScreenBody({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn(SCREEN_BODY, className)}>{children}</div>;
}
