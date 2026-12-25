import { Link, useRouteError } from 'react-router';
import { Button } from '@/components/ui/button';
import { usePageTitle } from '@/lib/use-page-title';

/** Stands in for a screen that a later step of docs/plan.md builds. */
export function NotBuiltPage({ title }: { title: string }) {
  usePageTitle(title);
  return (
    <>
      <h1 className="text-[34px] leading-[1.15] font-semibold tracking-[-.02em] phone:text-[28px]">{title}</h1>
      <p className="mt-1.5 text-muted-foreground">This screen is not built yet.</p>
    </>
  );
}

export function NotFoundPage() {
  usePageTitle('Page not found');
  return (
    <>
      <h1 className="text-[34px] leading-[1.15] font-semibold tracking-[-.02em] phone:text-[28px]">Page not found</h1>
      <p className="mt-1.5 mb-5 text-muted-foreground">There is nothing at this address.</p>
      <Button asChild>
        <Link to="/">Go to the Timeline</Link>
      </Button>
    </>
  );
}

/** Shown instead of a blank page when a component throws an error. */
export function CrashPage() {
  console.error(useRouteError());
  return (
    <main className="p-8">
      <h1 className="text-[28px] font-semibold">Something broke on this page</h1>
      <p className="mt-1.5 mb-5 text-muted-foreground">Your log is safe. Load the page again.</p>
      <Button onClick={() => location.reload()}>Load again</Button>
    </main>
  );
}
