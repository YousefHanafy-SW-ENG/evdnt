import { cn } from '@/lib/utils';

/** Both files are on the page and CSS shows one, so the right one is there from the first paint. */
export function Logo({ className }: { className: string }) {
  return (
    <>
      <img src="/logo-light.svg" alt="" className={cn('dark:hidden', className)} />
      <img src="/logo-dark.svg" alt="" className={cn('hidden dark:block', className)} />
    </>
  );
}
