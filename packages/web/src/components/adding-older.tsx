import { LoaderCircle } from 'lucide-react';
import { useIsAddingOlder } from '@/lib/queries';

/** Older months are still on their way, so the log is not complete yet. */
export function AddingOlder() {
  const isAdding = useIsAddingOlder();
  return (
    <div role="status">
      {isAdding && (
        <p className="mt-1.5 flex items-center gap-2 text-sm text-muted-foreground">
          <LoaderCircle size={16} strokeWidth={1.75} className="shrink-0 animate-spin" aria-hidden />
          Adding older months
        </p>
      )}
    </div>
  );
}
