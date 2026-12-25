import type { ReportPeriod, ReportReply } from '@evdnt/server/types';
import { ChevronLeft, ChevronRight, Copy, Pencil, RefreshCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { FilterLinks } from '@/components/filter-links';
import { EmptyState, ErrorState, Skeleton, StaleNote } from '@/components/states';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { ApiError } from '@/lib/api';
import { copyText } from '@/lib/clipboard';
import { useGenerateReport, useReport } from '@/lib/queries';
import { usePageTitle } from '@/lib/use-page-title';
import { ReportForm } from './report-form';
import { Headline, ProjectBar, ReportBody } from './report-body';
import { WritingNote } from './writing-note';

const PERIODS: { id: ReportPeriod; name: string }[] = [
  { id: 'week', name: 'Week' },
  { id: 'month', name: 'Month' },
  { id: 'year', name: 'Year' },
];

const urlOf = (period: string, date?: string | null) => `/reports?period=${period}${date ? `&date=${date}` : ''}`;

/** The period and a day in it are in the address: `/reports?period=week&date=2026-12-20`. */
export function ReportsPage() {
  usePageTitle('Reports');
  const [params] = useSearchParams();
  const period = PERIODS.find(({ id }) => id === params.get('period'))?.id ?? 'month';
  const { data, error, isPending, refetch } = useReport(period, params.get('date') ?? undefined);
  return (
    <div className="mx-auto max-w-[780px]">
      <div className="mb-6 flex items-center justify-between gap-3">
        <FilterLinks label="Period" options={PERIODS} selected={period} to={(id) => urlOf(id!)} />
        <nav aria-label="Other reports" className="flex">
          <Step to={data?.previous && urlOf(period, data.previous)} name={`Previous ${period}`} icon={ChevronLeft} />
          <Step to={data?.after && urlOf(period, data.after)} name={`Next ${period}`} icon={ChevronRight} />
        </nav>
      </div>
      {data && <StaleNote error={error} />}
      {isPending ? (
        <div role="status" aria-label="Loading your report">
          <Skeleton className="h-11 w-60 max-w-full" />
          <Skeleton className="mt-7 h-36" />
          <Skeleton className="mt-8 h-4" />
          <Skeleton className="mt-20 h-52 rounded-2xl" />
        </div>
      ) : !data ? (
        <ErrorState title="Your report could not be loaded" error={error!} onRetry={() => void refetch()} />
      ) : (
        // A key per report, so that nothing of one, such as an open form, shows up in another.
        <ReportView key={`${data.period}:${data.start}`} data={data} />
      )}
    </div>
  );
}

function Step({ to, name, icon: Icon }: { to: string | null | undefined; name: string; icon: typeof ChevronLeft }) {
  if (!to) {
    return (
      <Button variant="ghost" size="icon" aria-label={name} disabled>
        <Icon aria-hidden />
      </Button>
    );
  }
  return (
    <Button asChild variant="ghost" size="icon">
      <Link to={to} aria-label={name}>
        <Icon aria-hidden />
      </Link>
    </Button>
  );
}

function ReportView({ data }: { data: ReportReply }) {
  const { period, start, name, range, isCurrent, items, report, isOutdated, writing } = data;
  const [isEditing, setIsEditing] = useState(false);
  const [isAsking, setIsAsking] = useState(false);
  const generate = useGenerateReport();
  const isBusy = writing.state === 'running' || generate.isPending;

  // Says so when the report arrives while the page is open.
  const wasRunning = useRef(false);
  useEffect(() => {
    if (wasRunning.current && writing.state === 'idle') toast.success('The report is ready');
    wasRunning.current = writing.state === 'running';
  }, [writing.state]);

  const begin = (replaceEdits: boolean) =>
    generate.mutate(
      { period, date: start, replaceEdits },
      {
        onError: (error) => {
          // Edited somewhere else since this page was loaded.
          if (error instanceof ApiError && error.code === 'edited') setIsAsking(true);
          else toast.error(`Not started. ${error.message}`);
        },
      },
    );
  const regenerate = () => (report?.edited ? setIsAsking(true) : begin(false));
  const copy = () =>
    copyText(report!.markdown).then(
      () => toast.success('Report copied'),
      () => toast.error('The browser did not allow copying.'),
    );

  if (items === 0) {
    return (
      <>
        <h1 className="mb-6 text-[34px] leading-[1.15] font-semibold tracking-[-.02em] phone:text-[28px]">{name}</h1>
        <EmptyState title={isCurrent ? `No work this ${period} yet` : `No work in this ${period}`}>
          <p>
            {isCurrent
              ? 'A report is made from your entries. Run evdnt after a day of work, then come back.'
              : 'A report is made from your entries, and there are none for this time.'}
          </p>
        </EmptyState>
      </>
    );
  }

  if (report && isEditing) return <ReportForm report={report} period={period} onDone={() => setIsEditing(false)} />;

  return (
    <article>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-muted-foreground">
          Report, {range}
          {isCurrent && <span className="block text-sm">This {period} is still in progress</span>}
        </p>
        {report && (
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setIsEditing(true)} disabled={isBusy}>
              <Pencil aria-hidden />
              Edit
            </Button>
            <Button onClick={regenerate} disabled={isBusy}>
              <RefreshCw aria-hidden />
              Regenerate
            </Button>
            <Button variant="default" onClick={copy}>
              <Copy aria-hidden />
              Copy as Markdown
            </Button>
          </div>
        )}
      </div>

      <WritingNote
        writing={writing}
        isOutdated={isOutdated}
        isEdited={report?.edited ?? false}
        onRetry={regenerate}
      />

      <Headline>{report ? report.headline : name}</Headline>
      <ProjectBar data={data} />
      {report ? (
        <ReportBody report={report} period={period} />
      ) : (
        writing.state === 'idle' && (
          <div className="mt-10">
            <EmptyState title="No report yet">
              <p className="mb-5">
                Generate it from the entries of this {period}. It takes about half a minute, and you can leave the page
                meanwhile.
              </p>
              <Button variant="default" onClick={() => begin(false)} disabled={isBusy}>
                Generate report
              </Button>
            </EmptyState>
          </div>
        )
      )}

      <AlertDialog open={isAsking} onOpenChange={setIsAsking}>
        <AlertDialogContent>
          <AlertDialogTitle>Replace your edits?</AlertDialogTitle>
          <AlertDialogDescription>
            You changed this report by hand. A new one replaces all of its text, and your version cannot be brought back.
          </AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel asChild>
              <Button variant="default">Keep my text</Button>
            </AlertDialogCancel>
            <AlertDialogAction asChild>
              <Button onClick={() => begin(true)}>Replace it</Button>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </article>
  );
}
