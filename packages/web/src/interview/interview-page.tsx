import type { WorkItem } from '@evdnt/server/types';
import { CircleCheck } from 'lucide-react';
import { useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { FilterLinks } from '@/components/filter-links';
import { PageHeader } from '@/components/page-header';
import { EmptyState, ErrorState, Skeleton, StaleNote } from '@/components/states';
import { Button } from '@/components/ui/button';
import { useItems } from '@/lib/queries';
import { usePageTitle } from '@/lib/use-page-title';
import { useIsPhone } from '@/lib/use-phone';
import { QuestionCard, questionOf } from './question-card';

/** The skill and the open question are in the address: `/interview?skill=…&question=…`. */
export function InterviewPage() {
  usePageTitle('Interview prep');
  const stories = useItems({ star: true });
  return (
    <>
      <PageHeader title="Interview prep">Read the question, answer out loud, then check your story</PageHeader>
      {stories.data && <StaleNote error={stories.error} />}
      {stories.isPending ? (
        <div role="status" aria-label="Loading your stories" className="mt-7 flex gap-8">
          <div className="flex flex-[1_1_300px] flex-col gap-3 phone:hidden">
            {[1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-16" />
            ))}
          </div>
          <Skeleton className="h-130 flex-[2_1_460px] rounded-2xl" />
        </div>
      ) : (
        <div className="mt-7">
          {!stories.data ? (
            <ErrorState
              title="Your stories could not be loaded"
              error={stories.error!}
              onRetry={() => void stories.refetch()}
            />
          ) : stories.data.items.length === 0 ? (
            <EmptyState title="No star stories yet">
              <p className="mb-5">
                Open an entry on the Timeline that you would like to talk about, and press “Add star”. Its interview
                question then shows up here.
              </p>
              <Button asChild variant="default">
                <Link to="/">Go to the Timeline</Link>
              </Button>
            </EmptyState>
          ) : (
            <Practice stories={stories.data.items} />
          )}
        </div>
      )}
    </>
  );
}

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

function Practice({ stories }: { stories: WorkItem[] }) {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const isPhone = useIsPhone();
  const card = useRef<HTMLDivElement>(null);
  // The question whose story is visible. Any other question starts with its story hidden.
  const [shownId, setShownId] = useState<string>();

  const skill = params.get('skill') ?? undefined;
  const wanted = params.get('question') ?? undefined;
  const skills = stories
    .flatMap((story) => story.skills)
    .filter((name, i, all) => all.findIndex((other) => sameName(other, name)) === i)
    .sort((a, b) => a.localeCompare(b));
  const list = skill ? stories.filter((s) => s.skills.some((name) => sameName(name, skill))) : stories;
  const position = Math.max(0, list.findIndex((story) => story.id === wanted));
  const open = list[position];

  const urlWith = (changes: { skill?: string; question?: string }) => {
    const query = new URLSearchParams();
    for (const [name, value] of Object.entries(changes)) if (value) query.set(name, value);
    return `/interview${query.size > 0 ? `?${query}` : ''}`;
  };
  const next = list[(position + 1) % list.length];
  const goToNext = () => {
    setShownId(undefined);
    void navigate(urlWith({ skill, question: next?.id }), { preventScrollReset: true });
    card.current?.scrollIntoView({ block: 'nearest' });
  };

  const questions = (
    <ul className="-ml-3 flex min-w-0 flex-[1_1_300px] flex-col gap-0.5 phone:-mx-3 phone:w-[calc(100%+24px)] phone:flex-none">
      {list.map((story) => (
        <li key={story.id}>
          <Link
            to={urlWith({ skill, question: story.id })}
            preventScrollReset
            onClick={() => {
              setShownId(undefined);
              // On phones the list is under the card.
              card.current?.scrollIntoView({ block: 'nearest' });
            }}
            aria-current={story === open ? 'true' : undefined}
            className="flex min-h-17 items-center gap-3 rounded-xl px-3.5 py-2.5 transition-colors duration-100 hover:bg-accent aria-[current]:bg-accent"
          >
            <span className="flex min-w-0 flex-1 flex-col break-words">
              <span className="font-medium">{questionOf(story)}</span>
              <span className="text-sm text-muted-foreground">{story.title}</span>
            </span>
            {story.usedInInterview && (
              <CircleCheck
                size={18}
                strokeWidth={1.75}
                role="img"
                aria-label="Used in an interview"
                className="shrink-0 text-[var(--p2)]"
              />
            )}
          </Link>
        </li>
      ))}
    </ul>
  );

  return (
    <>
      {skills.length > 0 && (
        <div className="-mt-7 mb-5 flow-root">
          <FilterLinks
            label="Filter by skill"
            options={[{ id: undefined, name: 'All skills' }, ...skills.map((name) => ({ id: name, name }))]}
            selected={skill && (skills.find((name) => sameName(name, skill)) ?? skill)}
            to={(id) => urlWith({ skill: id })}
          />
        </div>
      )}
      {!open ? (
        <EmptyState title={`No star story with the skill “${skill}”`}>
          <Button asChild className="mt-4">
            <Link to="/interview">Show all skills</Link>
          </Button>
        </EmptyState>
      ) : (
        <>
          {wanted && open.id !== wanted && (
            <p role="status" className="mb-4 text-muted-foreground">
              The question from this link is not in the list any more. This is the first one.
            </p>
          )}
          <div className="flex items-start gap-8 phone:flex-col phone:items-stretch phone:gap-6">
            {!isPhone && questions}
            <div ref={card} className="min-w-0 flex-[2_1_460px] scroll-my-24 phone:flex-none">
              <QuestionCard
                story={open}
                position={position + 1}
                total={list.length}
                isShown={shownId === open.id}
                onToggle={() => setShownId(shownId === open.id ? undefined : open.id)}
                onNext={goToNext}
              />
            </div>
            {isPhone && questions}
          </div>
        </>
      )}
    </>
  );
}
