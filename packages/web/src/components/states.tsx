import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Button } from './ui/button';

/** Says that there is nothing to show, and what to do about it. */
export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-2xl border bg-card p-7 shadow-panel">
      <h2 className="text-lg font-semibold">{title}</h2>
      <div className="mt-1 text-muted-foreground">{children}</div>
    </div>
  );
}

export function ErrorState({ title, error, onRetry }: { title: string; error: Error; onRetry?: () => void }) {
  return (
    <div role="alert" className="rounded-2xl border bg-card p-7 shadow-panel">
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="mt-1 text-muted-foreground">{error.message}</p>
      {onRetry && (
        <Button className="mt-5" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}

/** Reading again failed, but there is something older to show. */
export function StaleNote({ error }: { error: Error | null }) {
  if (!error) return null;
  return (
    <p role="alert" className="mt-4 text-[15px] text-destructive">
      This may be out of date. {error.message}
    </p>
  );
}

/** A grey shape in the place of something that is still loading. */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn('animate-pulse rounded-lg bg-muted', className)} />;
}
