import type { ReportPeriod, ReportReply } from '@evdnt/server/types';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Pencil, RefreshCw } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { PageHeader } from '@/components/page-header';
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
import { ApiError, getReport } from '@/lib/api';
import { copyText } from '@/lib/clipboard';
import { plural } from '@/lib/dates';
import { projectColor } from '@/lib/project-color';
import { useGenerateReport, useReport } from '@/lib/queries';
import { usePageTitle } from '@/lib/use-page-title';
import { cn } from '@/lib/utils';
import { Headline, ProjectBlocks, ReportBody } from './report-body';
import { ReportForm } from './report-form';
import { WritingNote } from './writing-note';

const PERIODS: { id: ReportPeriod; name: string }[] = [
  { id: 'week', name: 'Week' },
  { id: 'month', name: 'Month' },
  { id: 'year', name: 'Year' },
];

/** How many earlier periods the list beside the report shows. */
const LISTED = 12;

const urlOf = (period: string, date?: string | null) => `/reports?period=${period}${date ? `&date=${date}` : ''}`;

/** The period and a day in it are in the address: `/reports?period=week&date=2026-12-20`. */
export function ReportsPage() {
  usePageTitle('Reports');
  const [params] = useSearchParams();
  const period = PERIODS.find(({ id }) => id === params.get('period'))?.id ?? 'month';
  const { data, error, isPending, refetch } = useReport(period, params.get('date') ?? undefined);
  return (
    <>
      <PageHeader
        title="Reports"
        beside={
          <nav aria-label="Other reports" className="flex desktop:hidden">
            <Step to={data?.previous && urlOf(period, data.previous)} name={`Previous ${period}`} icon={ChevronLeft} />
            <Step to={data?.after && urlOf(period, data.after)} name={`Next ${period}`} icon={ChevronRight} />
          </nav>
        }
      >
        <PeriodSwitch selected={period} />
      </PageHeader>
      <div className="flex flex-wrap items-stretch desktop:min-h-[calc(100dvh-80px)]">
        <PeriodList period={period} selected={data?.start} />
        <div className="flex min-w-0 flex-[2.7_1_560px] flex-col gap-8 desktop:border-l desktop:px-14 desktop:pt-2 desktop:pb-12">
          {data && <StaleNote error={error} />}
          {isPending ? (
            <div role="status" aria-label="Loading your report" className="flex flex-col gap-8">
              <Skeleton className="h-5 w-60 max-w-full" />
              <Skeleton className="h-36" />
              <Skeleton className="h-[18px]" />
              <Skeleton className="h-52" />
            </div>
          ) : !data ? (
            <ErrorState title="Your report could not be loaded" error={error!} onRetry={() => void refetch()} />
          ) : (
            // A key per report, so that nothing of one, such as an open form, shows up in another.
            <ReportView key={`${data.period}:${data.start}`} data={data} />
          )}
        </div>
      </div>
    </>
  );
}

/** Week, month or year. The choice is in the address, so the back button works. */
function PeriodSwitch({ selected }: { selected: ReportPeriod }) {
  return (
    <nav aria-label="Period" className="flex gap-0.5 rounded-[9px] bg-secondary p-0.5">
      {PERIODS.map(({ id, name }) => (
        <Link
          key={id}
          to={urlOf(id)}
          aria-current={id === selected ? 'true' : undefined}
          className="flex min-h-9 items-center rounded-[7px] px-3.5 font-medium text-muted-foreground transition-colors hover:text-foreground aria-[current]:bg-background aria-[current]:text-foreground phone:min-h-10"
        >
          {name}
        </Link>
      ))}
    </nav>
  );
}

/** The newest periods with work, each with a bar of its projects, on one scale. */
function PeriodList({ period, selected }: { period: ReportPeriod; selected: string | undefined }) {
  const list = useQuery({
    queryKey: ['report-list', period],
    queryFn: async ({ signal }) => {
      const found: ReportReply[] = [];
      let date: string | undefined;
      for (let i = 0; i < LISTED; i++) {
        const reply: ReportReply = await getReport(period, date, signal);
        if (reply.items > 0) found.push(reply);
        if (!reply.previous) break;
        date = reply.previous;
      }
      return found;
    },
  });
  const periods = list.data ?? [];
  const most = Math.max(1, ...periods.map((p) => p.items));
  const thisYear = ` ${new Date().getFullYear()}`;
  return (
    <nav aria-label="Earlier reports" className="flex min-w-0 flex-[1_1_280px] flex-col gap-0.5 px-4 pt-1 pb-8 phone:hidden">
      {list.isPending &&
        Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="m-3 h-[38px]" />)}
      {periods.map((p) => (
        <Link
          key={p.start}
          to={urlOf(period, p.start)}
          aria-current={p.start === selected ? 'page' : undefined}
          className="flex flex-col gap-2 rounded-[10px] p-3 transition-colors hover:bg-secondary aria-[current]:bg-secondary"
        >
          <span className="flex justify-between gap-3">
            <span className="font-medium">{p.name.endsWith(thisYear) ? p.name.slice(0, -thisYear.length) : p.name}</span>
            <span className="text-muted-foreground">
              {plural(p.items, 'entry', 'entries')}
              {p.isCurrent && ', so far'}
            </span>
          </span>
          <span aria-hidden className="flex h-1.5">
            <span className="flex gap-0.5" style={{ flex: `0 0 ${(p.items / most) * 100}%` }}>
              {p.projects.map(({ project, items }) => (
                <span key={project.id} className="rounded-xs" style={{ flex: `${items} 1 0`, background: projectColor(project) }} />
              ))}
            </span>
          </span>
        </Link>
      ))}
    </nav>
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
  const [isCopied, setIsCopied] = useState(false);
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
      () => {
        setIsCopied(true);
        toast.success('Report copied');
      },
      () => toast.error('The browser did not allow copying.'),
    );

  if (items === 0) {
    return (
      <>
        <Headline>{name}</Headline>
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
    <article className="flex flex-col gap-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          <span className="sr-only">Report, </span>
          {range}
          {isCurrent && ', still in progress'}
        </p>
        {report && (
          <div className="flex gap-1.5">
            <IconButton label="Regenerate" title="Write it again" onClick={regenerate} disabled={isBusy}>
              <RefreshCw aria-hidden />
            </IconButton>
            <IconButton label="Edit" onClick={() => setIsEditing(true)} disabled={isBusy}>
              <Pencil aria-hidden />
            </IconButton>
            <Button variant="default" onClick={copy}>
              {isCopied ? 'Copied' : 'Copy as Markdown'}
            </Button>
          </div>
        )}
      </div>

      <WritingNote writing={writing} isOutdated={isOutdated} isEdited={report?.edited ?? false} onRetry={regenerate} />

      <Headline>{report ? report.headline : name}</Headline>
      <ProjectBlocks data={data} />
      {report ? (
        <ReportBody report={report} period={period} />
      ) : (
        writing.state === 'idle' && (
          <EmptyState title="No report yet">
            <p className="mb-5">
              Generate it from the entries of this {period}. It takes about half a minute, and you can leave the page
              meanwhile.
            </p>
            <Button variant="default" onClick={() => begin(false)} disabled={isBusy}>
              Generate report
            </Button>
          </EmptyState>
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

function IconButton({
  label,
  title,
  onClick,
  disabled,
  children,
}: {
  label: string;
  title?: string;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={title ?? label}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'grid size-10 place-items-center rounded-[9px] text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:opacity-45',
        '[&_svg]:size-[18px] [&_svg]:stroke-[1.7]',
      )}
    >
      {children}
    </button>
  );
}
