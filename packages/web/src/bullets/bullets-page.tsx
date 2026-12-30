import type { WorkItem } from '@evdnt/server/types';
import { useState, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { PageHeader, SCREEN_BODY, ScreenBody } from '@/components/page-header';
import { ProjectDot } from '@/components/project-dot';
import { SelectField } from '@/components/select-field';
import { EmptyState, ErrorState, Skeleton, StaleNote } from '@/components/states';
import { Button } from '@/components/ui/button';
import { copyText } from '@/lib/clipboard';
import { plural } from '@/lib/dates';
import { useItems } from '@/lib/queries';
import { usePageTitle } from '@/lib/use-page-title';
import { useStoredState } from '@/lib/use-stored-state';
import { cn } from '@/lib/utils';
import { parseSection, sectionToCopy, type Section } from './section';

export function BulletsPage() {
  usePageTitle('Resume bullets');
  const items = useItems();
  const withBullet = items.data?.items.filter((item) => item.resumeBullet) ?? [];
  if (items.data && withBullet.length > 0) return <Builder items={withBullet} error={items.error} />;
  return (
    <>
      <PageHeader title="Resume bullets" />
      {items.isPending ? (
        <div role="status" aria-label="Loading your bullets" className={cn('flex gap-8', SCREEN_BODY)}>
          <Skeleton className="h-130 flex-[1.1_1_420px] rounded-xl" />
          <Skeleton className="h-140 flex-[1_1_440px] rounded-xl phone:hidden" />
        </div>
      ) : (
        <ScreenBody>
          {!items.data ? (
            <ErrorState title="Your bullets could not be loaded" error={items.error!} onRetry={() => void items.refetch()} />
          ) : (
            <EmptyState title="No resume bullets yet">
              <p>
                evdnt writes one for each piece of work. Run <code className="font-mono text-foreground">evdnt</code> at
                the end of a day and they show up here.
              </p>
            </EmptyState>
          )}
        </ScreenBody>
      )}
    </>
  );
}

/** Finds a word in the bullet or its tech, whatever its case. */
const hasWord = (item: WorkItem, word: string) =>
  `${item.resumeBullet} ${item.tech.join(' ')}`.toLowerCase().includes(word.trim().toLowerCase());

function Builder({ items, error }: { items: WorkItem[]; error: Error | null }) {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [section, setSection] = useStoredState('evdnt-resume', parseSection);
  const [word, setWord] = useState('');

  const project = params.get('project') ?? undefined;
  const projects = [...new Map(items.map((item) => [item.project.id, item.project])).values()].sort(
    (a, b) => a.color - b.color,
  );
  const shown = items.filter((item) => (!project || item.project.id === project) && hasWord(item, word));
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
    children: picked.length > 0 ? `Copy ${plural(picked.length, 'bullet', 'bullets')}` : 'Copy bullets',
  };

  return (
    <>
      <PageHeader title="Resume bullets">
        <label className="phone:w-full">
          <span className="sr-only">Find a bullet</span>
          <input
            type="search"
            value={word}
            onChange={(event) => setWord(event.target.value)}
            placeholder="Find a word, such as Flutter"
            className="min-h-10 w-[250px] rounded-[9px] bg-secondary px-3 placeholder:text-muted-foreground phone:w-full"
          />
        </label>
        <SelectField
          label="Project"
          value={project ?? ''}
          onChange={(id) => void navigate(id ? `/bullets?project=${id}` : '/bullets', { preventScrollReset: true })}
          options={[{ value: '', name: 'All projects' }, ...projects.map((p) => ({ value: p.id, name: p.name }))]}
        />
      </PageHeader>
      <StaleNote error={error} />
      <div className="flex flex-wrap items-stretch phone:flex-col phone:gap-6">
        <fieldset className="flex min-w-0 flex-[1.1_1_420px] flex-col gap-0.5 desktop:px-4 desktop:pt-1 desktop:pb-8 phone:-mx-3 phone:flex-none">
          <legend className="sr-only">Bullets</legend>
          {shown.length === 0 && (
            <p className="m-3 text-muted-foreground">
              {word.trim() ? 'No bullet has that word.' : 'No bullets in this project. Pick another project above.'}
            </p>
          )}
          {shown.map((item) => {
            const isTicked = section.ticked.includes(item.id);
            return (
              <label
                key={item.id}
                className={cn(
                  'flex cursor-pointer gap-3.5 rounded-[10px] p-3 transition-colors duration-100 hover:bg-secondary',
                  isTicked && 'bg-secondary',
                )}
              >
                <input type="checkbox" checked={isTicked} onChange={() => toggle(item.id)} className={TICK} />
                <span className="min-w-0 flex-1 break-words">
                  <span className="block font-medium">{item.resumeBullet}</span>
                  <span className="mt-0.5 flex items-center gap-[7px] text-sm text-muted-foreground">
                    <ProjectDot project={item.project} />
                    {[item.project.name, ...item.tech].join(', ')}
                  </span>
                </span>
                {item.star && <StarMark />}
              </label>
            );
          })}
        </fieldset>
        <div className="flex min-w-0 flex-[1_1_440px] flex-col gap-4 desktop:border-l desktop:px-8 desktop:pt-4 desktop:pb-10 phone:mb-16 phone:flex-none">
          <Preview
            section={section}
            onChange={(change) => setSection((old) => ({ ...old, ...change }))}
            bullets={picked}
          />
          <div className="flex flex-wrap items-center gap-3 phone:hidden">
            <Button {...copyButton} variant="default" className="min-h-12 px-5" />
            <span className="text-sm text-muted-foreground">Pastes as a real list in Word and Google Docs</span>
          </div>
          {missing.length > 0 && (
            <p className="text-sm text-muted-foreground">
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

/** A square tick in the colors of the design, with the browser's own checkbox behind it. */
const TICK =
  "mt-0.5 size-5 flex-none cursor-pointer appearance-none rounded-md shadow-[inset_0_0_0_1.5px_var(--mu)] checked:bg-primary checked:shadow-none checked:after:mt-[2.5px] checked:after:ml-[6.5px] checked:after:block checked:after:h-2.5 checked:after:w-[5px] checked:after:rotate-45 checked:after:border-r-2 checked:after:border-b-2 checked:after:border-primary-foreground checked:after:content-['']";

function StarMark() {
  return (
    <svg width="16" height="16" viewBox="0 0 20 20" role="img" aria-label="Star story" className="mt-1 shrink-0 fill-star-fill">
      <path d="M10 1.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L10 14.9l-5.2 2.8 1-5.9L1.5 7.7l5.9-.8z" />
    </svg>
  );
}

interface PreviewProps {
  section: Section;
  onChange: (change: Partial<Section>) => void;
  bullets: WorkItem[];
}

/** The section as it will look in the CV, on white paper in both themes. Role, company and dates are fields. */
function Preview({ section, onChange, bullets }: PreviewProps) {
  const field = (name: 'role' | 'company' | 'dates', label: string, placeholder: string) => ({
    'aria-label': label,
    placeholder,
    value: section[name],
    maxLength: 200,
    onChange: (event: { target: { value: string } }) => onChange({ [name]: event.target.value }),
  });
  return (
    <section
      aria-label="Preview"
      className="paper flex min-h-140 flex-col rounded-md bg-background px-11 pt-10 pb-12 text-foreground shadow-[0_1px_3px_rgb(0_0_0/0.18),0_18px_40px_rgb(0_0_0/0.16)] phone:min-h-0 phone:px-6 phone:py-7"
    >
      <input {...field('role', 'Role', 'Your role')} className={`${FIELD} text-[22px] font-[650] tracking-[-0.015em]`} />
      <div className="mt-1.5 mb-[22px] flex gap-3.5">
        <input {...field('company', 'Company', 'Company')} className={FIELD} />
        <input {...field('dates', 'Dates', 'Dates')} className={FIELD} />
      </div>
      {bullets.length === 0 ? (
        <p className="text-muted-foreground">Tick a bullet to start the section.</p>
      ) : (
        <ul className="flex list-disc flex-col gap-2.5 pl-5 text-base">
          {bullets.map((item) => (
            <li key={item.id} className="break-words">
              {item.resumeBullet}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** A text field with a dashed line, so it is clear that it can be typed in. */
const FIELD =
  '-ml-2 w-full min-w-0 rounded-[7px] border border-dashed border-[#c3c8ce] bg-transparent px-2 py-1 text-foreground placeholder:text-muted-foreground phone:min-h-11';
