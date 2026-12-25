import { Link, useRouteError } from 'react-router';
import { PageHeader } from '@/components/page-header';
import { Button } from '@/components/ui/button';
import { usePageTitle } from '@/lib/use-page-title';

/** Stands in for a screen that a later step of docs/plan.md builds. */
export function NotBuiltPage({ title }: { title: string }) {
  usePageTitle(title);
  return (
    <PageHeader title={title}>This screen is not built yet.</PageHeader>
  );
}

export function NotFoundPage() {
  usePageTitle('Page not found');
  return (
    <>
      <PageHeader title="Page not found">There is nothing at this address.</PageHeader>
      <Button asChild className="mt-5">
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
