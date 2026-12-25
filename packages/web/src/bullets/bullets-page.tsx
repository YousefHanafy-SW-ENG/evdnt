import type { WorkItem } from '@evdnt/server/types';
import { Copy } from 'lucide-react';
import type { ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { FilterLinks } from '@/components/filter-links';
import { PageHeader } from '@/components/page-header';
import { EmptyState, ErrorState, Skeleton, StaleNote } from '@/components/states';
import { Button } from '@/components/ui/button';
import { copyText } from '@/lib/clipboard';
import { plural } from '@/lib/dates';
import { useItems } from '@/lib/queries';
import { usePageTitle } from '@/lib/use-page-title';
import { useStoredState } from '@/lib/use-stored-state';
import { parseSection, sectionToCopy, type Section } from './section';

export function BulletsPage() {
  usePageTitle('Resume bullets');
  const items = useItems();
  const withBullet = items.data?.items.filter((item) => item.resumeBullet) ?? [];
  return (
    <>
      <PageHeader title="Resume bullets">Tick what fits the job and watch the section build itself</PageHeader>
      {items.data && <StaleNote error={items.error} />}
      {items.isPending ? (
        <div role="status" aria-label="Loading your bullets" className="mt-6">
          <Skeleton className="h-[46px] w-90 max-w-full rounded-xl" />
          <div className="mt-5 flex gap-8">
            <Skeleton className="h-130 flex-[1.2_1_420px] rounded-2xl" />
            <Skeleton className="h-70 flex-[1_1_360px] rounded-2xl phone:hidden" />
          </div>
        </div>
      ) : !items.data ? (
        <div className="mt-6">
          <ErrorState title="Your bullets could not be loaded" error={items.error!} onRetry={() => void items.refetch()} />
        </div>
      ) : withBullet.length === 0 ? (
        <div className="mt-6">
          <EmptyState title="No resume bullets yet">
            <p>
              evdnt writes one for each piece of work. Run <code className="font-mono text-foreground">evdnt</code> at the
              end of a day and they show up here.
            </p>
          </EmptyState>
        </div>
      ) : (
        <Builder items={withBullet} />
      )}
    </>
  );
}

function Builder({ items }: { items: WorkItem[] }) {
  const [params] = useSearchParams();
  const [section, setSection] = useStoredState('evdnt-resume', parseSection);

  const project = params.get('project') ?? undefined;
  const projects = [...new Map(items.map((item) => [item.project.id, item.project])).values()].sort(
    (a, b) => a.color - b.color,
  );
  const shown = project ? items.filter((item) => item.project.id === project) : items;
  // From all entries, so the filter never takes a bullet out of the section.
  const picked = items.filter((item) => section.ticked.includes(item.id));
  const missing = section.ticked.filter((id) => !items.some((item) => item.id === id));

  const toggle = (id: string) =>
    setSection((old) => ({
      ...old,
      ticked: old.ticked.includes(id) ? old.ticked.filter((other) => other !== id) : [...old.ticked, id],
    }));
  const copy = () => {
    const { text, html } = sectionToCopy(section, picked.map((item) => item.resumeBullet));
    copyText(text, html).then(
      () => toast.success(`${plural(picked.length, 'bullet', 'bullets')} copied`),
      () => toast.error('The browser did not allow copying.'),
    );
  };
  const copyButton = {
    onClick: copy,
    disabled: picked.length === 0,
    children: (
      <>
        <Copy aria-hidden />
        {picked.length > 0 ? `Copy ${plural(picked.length, 'bullet', 'bullets')}` : 'Copy bullets'}
      </>
    ),
  };

  return (
    <>
      <div className="mt-6">
        <FilterLinks
          label="Filter by project"
          options={[{ id: undefined, name: 'All work' }, ...projects]}
          selected={project}
          to={(id) => (id ? `/bullets?project=${id}` : '/bullets')}
        />
      </div>
      <div className="mt-5 flex items-start gap-8 phone:flex-col phone:items-stretch phone:gap-6">
        {shown.length === 0 ? (
          <div className="min-w-0 flex-[1.2_1_420px]">
            <EmptyState title="No bullets in this project">Pick another project above.</EmptyState>
          </div>
        ) : (
          <fieldset className="min-w-0 flex-[1.2_1_420px] rounded-2xl border bg-card p-1.5 shadow-panel phone:flex-none">
            <legend className="sr-only">Bullets</legend>
            {shown.map((item) => (
              <label
                key={item.id}
                className="flex cursor-pointer gap-3.5 rounded-xl px-3.5 py-[13px] transition-colors duration-100 hover:bg-accent"
              >
                <input
                  type="checkbox"
                  checked={section.ticked.includes(item.id)}
                  onChange={() => toggle(item.id)}
                  className="mt-[3px] size-5 shrink-0 accent-primary"
                />
                <span className="flex min-w-0 flex-col break-words">
                  <span>{item.resumeBullet}</span>
                  <span className="text-sm text-muted-foreground">{[item.project.name, ...item.tech].join(', ')}</span>
                </span>
              </label>
            ))}
          </fieldset>
        )}
        <div className="sticky top-6 min-w-0 flex-[1_1_360px] phone:static phone:mb-16 phone:flex-none">
          <Preview
            section={section}
            onChange={(change) => setSection((old) => ({ ...old, ...change }))}
            bullets={picked}
            copyButton={<Button {...copyButton} className="mt-[26px] self-start border-foreground bg-foreground text-background hover:bg-foreground/85 phone:hidden" />}
          />
          {missing.length > 0 && (
            <p className="mt-3 text-sm text-muted-foreground">
              {plural(missing.length, 'ticked bullet is', 'ticked bullets are')} not in your log now. The entry is hidden, its
              project is off, or evdnt wrote its day again.{' '}
              <button
                type="button"
                onClick={() => setSection((old) => ({ ...old, ticked: old.ticked.filter((id) => !missing.includes(id)) }))}
                className="text-primary underline underline-offset-3 hover:text-foreground phone:min-h-11"
              >
                Untick {missing.length === 1 ? 'it' : 'them'}
              </button>
            </p>
          )}
        </div>
      </div>
      <div data-bottom-bar className="fixed inset-x-0 bottom-[calc(59px+max(14px,env(safe-area-inset-bottom)))] z-10 border-t bg-background px-[18px] py-2.5 desktop:hidden">
        <Button {...copyButton} variant="default" className="min-h-[50px] w-full" />
      </div>
    </>
  );
}

interface PreviewProps {
  section: Section;
  onChange: (change: Partial<Section>) => void;
  bullets: WorkItem[];
  copyButton: ReactNode;
}

/** The section as it will look in the CV. Its first two lines are inputs that look like text. */
function Preview({ section, onChange, bullets, copyButton }: PreviewProps) {
  const field = (name: 'role' | 'company' | 'dates', label: string) => ({
    'aria-label': label,
    placeholder: `[${label.toUpperCase()}]`,
    value: section[name],
    maxLength: 200,
    onChange: (event: { target: { value: string } }) => onChange({ [name]: event.target.value }),
  });
  return (
    <section
      aria-label="Preview"
      className="paper flex flex-col rounded-2xl border bg-card p-8 text-foreground shadow-panel"
    >
      <input {...field('role', 'Role')} className={`${INLINE} w-full text-xl font-[650]`} />
      <div className="mt-0.5 mb-[18px] flex flex-wrap items-center text-muted-foreground">
        <input {...field('company', 'Company')} className={`${INLINE} field-sizing-content`} />
        <span aria-hidden className="mr-1.5">
          ,
        </span>
        <input {...field('dates', 'Dates')} className={`${INLINE} field-sizing-content`} />
      </div>
      {bullets.length === 0 ? (
        <p className="text-muted-foreground">Tick a bullet to start the section.</p>
      ) : (
        <ul className="flex list-disc flex-col gap-2.5 pl-5">
          {bullets.map((item) => (
            <li key={item.id} className="break-words">
              {item.resumeBullet}
            </li>
          ))}
        </ul>
      )}
      {copyButton}
    </section>
  );
}

/** Lines up with the text around it; a border shows on hover, and the focus ring while typing. */
const INLINE =
  '-mx-1.5 max-w-[calc(100%+12px)] min-w-11 rounded-md border border-transparent bg-transparent px-1.5 placeholder:text-muted-foreground hover:border-border phone:min-h-11';
